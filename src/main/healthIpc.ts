import { dialog, type IpcMainInvokeEvent } from 'electron'
import { readFile, stat, writeFile } from 'node:fs/promises'
import { basename, extname } from 'node:path'
import { t } from '../shared/i18n'
import { addDays, isDoneRecord, localDateKey } from '../shared/plans'
import {
  HEALTH_NOTES_LIMIT, healthDate, healthProfile, isHealthValue, normalizedHealthRecord,
  normalizeSymptomEntry, ouraRedirectUri, redactHealthText, symptomPeriod, treatmentMethodLabel, wearableEndpoint
} from '../shared/health'
import { examAnalysisMessages } from '../shared/healthPrompt'
import { healthFollowUp, sameHealthPlan } from '../shared/healthPlans'
import {
  HEALTH_METRICS, type HealthDayInput, type HealthProfile, type HealthRecord, type HealthRecordInput,
  type HealthSymptomEntryInput, type HealthState, type HealthTreatmentEntry,
  type WearableUpdate
} from '../shared/healthTypes'
import type { PublicState } from '../shared/types'
import type { StoreService } from './store'
import { AiService } from './ai'
import { fetchWearableDay } from './wearable'
import { fetchOuraDay, OuraAuthorizationError } from './oura'
import { OuraConnection } from './ouraConnection'
import { decryptSecret, encryptSecret } from './security'
import { markNotificationsRead } from './notificationCenter'
import { randomId } from './util'

interface HealthIpcDeps {
  handle: (channel: string, handler: (event: IpcMainInvokeEvent, ...args: any[]) => unknown) => void
  store: StoreService
  requireUnlocked: () => void
  isUnlocked: () => boolean
  publicState: () => PublicState
  broadcast: () => void
}

const SYNC_INTERVAL_MS = 30 * 60_000
const EXAM_FILE_BYTES = 128 * 1024
const EXAM_EXTENSIONS = ['txt', 'csv', 'json']

function symptomRecord(health: HealthState, id: string): HealthRecord {
  const record = health.records.find((item) => item.kind === 'symptom' && item.id === id)
  if (!record) throw new Error(t('身体异常记录已变更，请重新打开'))
  return record
}

function symptomCsv(record: HealthRecord): string {
  const period = symptomPeriod(record)
  const summary = [record.title, period.start, period.end, period.days, record.resolvedOn ? t('已结束') : t('跟踪中')]
  const labels = [t('身体异常'), t('开始日期'), t('统计截止日期'), t('周期天数'), t('跟踪状态'),
    t('日期'), t('事件'), t('情况描述'), t('处理方式'), t('具体处理手段')]
  const rows = [[...summary, record.date, t('异常开始'), record.notes, '', '']]
  for (const event of record.timeline || []) {
    rows.push(event.kind === 'treatment'
      ? [...summary, event.date, event.title, event.description, treatmentMethodLabel(event.method), event.details]
      : [...summary, event.date, t('状况更新'), event.description, '', ''])
  }
  const cell = (value: string | number): string => {
    const text = String(value)
    const guarded = /^[\t\r\n]|^\s*[=+\-@]/u.test(text) ? "'" + text : text
    return '"' + guarded.replaceAll('"', '""') + '"'
  }
  return '\uFEFF' + [labels, ...rows].map((row) => row.map(cell).join(',')).join('\r\n') + '\r\n'
}

export function registerHealthIpc(deps: HealthIpcDeps): () => void {
  const { handle, store, requireUnlocked, isUnlocked, publicState, broadcast } = deps
  const oura = new OuraConnection(store, requireUnlocked, broadcast)
  const examJobs = new Map<string, AbortController>()
  let syncJob: AbortController | undefined
  let lastAutomaticAttempt = 0

  const stateChanged = (): PublicState => {
    broadcast()
    return publicState()
  }

  const stopWork = (): void => {
    oura.cancel()
    syncJob?.abort()
    for (const controller of examJobs.values()) controller.abort()
  }

  async function syncDates(dates: string[]): Promise<number> {
    requireUnlocked()
    if (syncJob) throw new Error(t('健康数据正在同步'))
    const config = store.getSettings().wearable
    if (!config.enabled) throw new Error(t('请先启用可穿戴数据同步'))
    if (config.source === 'oura' && oura.connecting) throw new Error(t('请先完成 Oura 授权'))
    const gatewayToken = config.source === 'https' ? decryptSecret(config.tokenEnc) : null
    if (config.source === 'https' && config.tokenEnc && !gatewayToken) throw new Error(t('健康服务访问令牌无法读取，请重新设置'))
    const controller = new AbortController()
    syncJob = controller
    const check = (): void => {
      requireUnlocked()
      const current = store.getSettings().wearable
      if (controller.signal.aborted || !current.enabled || current.source !== config.source ||
          current.endpoint !== config.endpoint || current.tokenEnc !== config.tokenEnc) {
        throw new Error(t('健康数据同步已取消'))
      }
    }
    const fetchDay = async (date: string) => {
      if (config.source === 'https') return fetchWearableDay(config.endpoint, date, gatewayToken, controller.signal)
      const token = await oura.accessToken(controller.signal)
      try {
        return await fetchOuraDay(date, token, controller.signal)
      } catch (error) {
        if (!(error instanceof OuraAuthorizationError)) throw error
        check()
        return fetchOuraDay(date, await oura.accessToken(controller.signal, true), controller.signal)
      }
    }
    try {
      let count = 0
      for (const date of dates) {
        check()
        const device = await fetchDay(date)
        if (!device) continue
        check()
        await store.mutate((draft) => {
          check()
          const day = draft.health.days.find((item) => item.date === date)
          if (day) {
            day.device = device
          } else draft.health.days.push({ date, manual: {}, device })
        })
        count += 1
        broadcast()
      }
      check()
      return count
    } finally {
      if (syncJob === controller) syncJob = undefined
    }
  }

  handle('health:configure-wearable', async (_event, input: WearableUpdate) => {
    requireUnlocked()
    if (!input || typeof input.endpoint !== 'string' || typeof input.enabled !== 'boolean') {
      throw new Error(t('健康同步配置无效'))
    }
    const source = input.source === 'oura' ? 'oura' : 'https'
    const endpoint = input.endpoint.trim() ? wearableEndpoint(input.endpoint) : ''
    if (source === 'https' && (endpoint === undefined || (input.enabled && !endpoint))) {
      throw new Error(t('请填写有效的 HTTPS 健康服务地址'))
    }
    let tokenEnc: string | undefined
    if (typeof input.token === 'string' && input.token.trim()) {
      const token = input.token.trim()
      if (!endpoint || token.length > 2048 || /[^\x21-\x7e]/.test(token)) throw new Error(t('健康服务访问令牌无效'))
      tokenEnc = encryptSecret(token) || undefined
      if (!tokenEnc) throw new Error(t('系统加密不可用，无法保存健康服务访问令牌'))
    }
    syncJob?.abort()
    oura.cancel()
    await store.mutate(({ settings }) => {
      requireUnlocked()
      const previous = settings.wearable
      let ouraConfig = previous.oura
      if (source === 'oura' && input.oura) {
        const clientId = typeof input.oura.clientId === 'string' ? input.oura.clientId.trim() : ''
        const redirectUri = ouraRedirectUri(input.oura.redirectUri)
        if (!/^[A-Za-z0-9_.-]{1,128}$/.test(clientId) || !redirectUri) throw new Error(t('Oura 应用标识或回调地址无效'))
        const sameApp = ouraConfig?.clientId === clientId && ouraConfig?.redirectUri === redirectUri
        const secret = typeof input.oura.clientSecret === 'string' ? input.oura.clientSecret.trim() : ''
        let clientSecretEnc = sameApp ? ouraConfig?.clientSecretEnc : undefined
        if (secret) {
          if (!/^[\x21-\x7e]{1,512}$/.test(secret)) throw new Error(t('Oura 应用密钥格式无效'))
          clientSecretEnc = encryptSecret(secret) || undefined
          if (!clientSecretEnc) throw new Error(t('系统加密不可用，无法保存健康服务访问令牌'))
        }
        ouraConfig = { clientId, redirectUri, clientSecretEnc, tokensEnc: sameApp && !secret ? ouraConfig?.tokensEnc : undefined }
      }
      settings.wearable = {
        source,
        enabled: input.enabled && Boolean(source === 'oura' ? ouraConfig?.tokensEnc : endpoint),
        endpoint: endpoint ?? previous.endpoint,
        tokenEnc: input.clearToken ? undefined : tokenEnc || (endpoint === previous.endpoint ? previous.tokenEnc : undefined),
        oura: ouraConfig
      }
    })
    lastAutomaticAttempt = 0
    return stateChanged()
  })

  handle('health:connect-oura', async () => {
    requireUnlocked()
    syncJob?.abort()
    const callback = await oura.connect()
    lastAutomaticAttempt = 0
    return { callback }
  })

  handle('health:finish-oura', async (_event, callbackUrl: string) => {
    await oura.finish(callbackUrl)
    return publicState()
  })

  handle('health:disconnect-oura', async () => {
    requireUnlocked()
    syncJob?.abort()
    const revoked = await oura.disconnect()
    requireUnlocked()
    return { revoked, state: publicState() }
  })

  handle('health:sync-wearable', async (_event, date: string) => {
    requireUnlocked()
    if (!healthDate(date) || date > localDateKey()) throw new Error(t('请选择有效的健康记录日期'))
    const updated = await syncDates([date])
    return { updated, state: publicState() }
  })

  handle('health:clear-device-data', async () => {
    requireUnlocked()
    syncJob?.abort()
    oura.cancel()
    await store.mutate((draft) => {
      requireUnlocked()
      draft.settings.wearable.enabled = false
      delete draft.settings.wearable.tokenEnc
      if (draft.settings.wearable.oura) {
        delete draft.settings.wearable.oura.tokensEnc
        delete draft.settings.wearable.oura.clientSecretEnc
      }
      draft.health.days = draft.health.days.flatMap(({ date, manual }) =>
        Object.keys(manual).length ? [{ date, manual }] : []
      )
    })
    return stateChanged()
  })

  handle('health:save-profile', async (_event, input: HealthProfile) => {
    requireUnlocked()
    if (!input || typeof input !== 'object') throw new Error(t('健康档案值无效'))
    const normalized = healthProfile(input)
    for (const key of ['weightKg', 'heightCm', 'age', 'sex'] as const) {
      if (input[key] !== undefined && normalized[key] === undefined) throw new Error(t('健康档案值无效'))
    }
    await store.mutate((draft) => {
      requireUnlocked()
      draft.health.profile = normalized
    })
    return stateChanged()
  })

  handle('health:save-readings', async (_event, input: HealthDayInput) => {
    requireUnlocked()
    if (!healthDate(input?.date) || input.date > localDateKey() || !input.manual || typeof input.manual !== 'object') {
      throw new Error(t('请选择有效的健康记录日期'))
    }
    await store.mutate((draft) => {
      requireUnlocked()
      const day = draft.health.days.find((item) => item.date === input.date)
      const manual = { ...day?.manual }
      for (const metric of HEALTH_METRICS) {
        const value = input.manual[metric]
        if (value === undefined) continue
        if (value === null) delete manual[metric]
        else if (isHealthValue(metric, value)) manual[metric] = value
        else throw new Error(t('指标数值超出支持范围'))
      }
      if (day) day.manual = manual
      else if (Object.keys(manual).length) draft.health.days.push({ date: input.date, manual })
      draft.health.days = draft.health.days.filter((item) => item.device || Object.keys(item.manual).length)
    })
    return stateChanged()
  })

  handle('health:import-exam', async () => {
    requireUnlocked()
    const result = await dialog.showOpenDialog({
      title: t('导入体检数据'),
      properties: ['openFile'],
      filters: [{ name: t('体检数据文件'), extensions: EXAM_EXTENSIONS }]
    })
    requireUnlocked()
    const path = result.filePaths[0]
    if (result.canceled || !path) return undefined
    if (!EXAM_EXTENSIONS.includes(extname(path).slice(1).toLowerCase())) throw new Error(t('请选择 TXT、CSV 或 JSON 体检文件'))
    const info = await stat(path)
    if (!info.isFile() || info.size > EXAM_FILE_BYTES) throw new Error(t('体检文件超过大小限制'))
    const bytes = await readFile(path)
    requireUnlocked()
    if (bytes.length > EXAM_FILE_BYTES) throw new Error(t('体检文件超过大小限制'))
    let text: string
    try {
      const encoding = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le'
        : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : 'utf-8'
      text = new TextDecoder(encoding, { fatal: true }).decode(bytes).trim()
    } catch {
      throw new Error(t('无法读取体检文件文本，请使用 UTF-8 或带 BOM 的 UTF-16'))
    }
    if (!text || text.includes('\0')) throw new Error(t('体检文件没有可导入的文本'))
    text = redactHealthText(text)
    if (text.length > HEALTH_NOTES_LIMIT) throw new Error(t('体检数据最多支持 {0} 个字符', { '0': HEALTH_NOTES_LIMIT }))
    return { name: basename(path), text }
  })

  handle('health:save-record', async (_event, input: HealthRecordInput) => {
    requireUnlocked()
    const normalized = normalizedHealthRecord(input)
    const today = localDateKey()
    if (!normalized || (normalized.kind !== 'coverage' && normalized.date > today) ||
      (normalized.resolvedOn && normalized.resolvedOn > today)) {
      throw new Error(t('请检查健康记录的标题、日期和类型'))
    }
    await store.mutate((draft) => {
      requireUnlocked()
      const { records } = draft.health
      const existing = normalized.id ? records.find((item) => item.id === normalized.id) : undefined
      if (normalized.id && (!existing || existing.kind !== normalized.kind)) throw new Error(t('健康记录已变更，请重新打开'))
      const link = normalized.plan
      let linkedTreatment: HealthTreatmentEntry | undefined
      if (link && !sameHealthPlan(existing?.plan, link)) {
        const plan = draft.plans.find((item) => item.id === link.planId)
        const checkin = draft.checkins.find((item) => item.planId === link.planId && item.date === link.date)
        const followUp = normalized.kind === 'symptom' ? 'visit' : normalized.kind
        if (!plan || healthFollowUp(plan) !== followUp || !isDoneRecord(checkin) ||
            records.some((item) => sameHealthPlan(item.plan, link))) {
          throw new Error(t('关联健康计划已变更，请重新打开'))
        }
        if (followUp === 'visit') {
          linkedTreatment = { id: randomId('symptom-'), kind: 'treatment', method: 'visit',
            date: checkin?.completedDate || link.date, title: plan.title, description: '', details: '' }
        }
      }
      const record: HealthRecord = {
        ...normalized,
        id: existing?.id || randomId('health-'),
        updatedAt: new Date().toISOString(),
        timeline: normalized.kind === 'symptom'
          ? [...(existing?.timeline || []), ...(linkedTreatment ? [linkedTreatment] : [])].sort((a, b) => a.date.localeCompare(b.date))
          : undefined,
        analysis: existing && existing.title === normalized.title && existing.notes === normalized.notes && existing.date === normalized.date
          ? existing.analysis : undefined
      }
      if (existing) records[records.indexOf(existing)] = record
      else records.push(record)
      if (link) {
        const ids = draft.notifications.filter((item) => item.kind === 'health' && item.planId === link.planId && item.date === link.date)
          .map((item) => item.id)
        markNotificationsRead(draft, ids, false)
      }
    })
    return stateChanged()
  })

  handle('health:save-symptom-entry', async (_event, recordId: string, input: HealthSymptomEntryInput) => {
    requireUnlocked()
    const entry = normalizeSymptomEntry(input)
    if (!entry || entry.date > localDateKey() || (input.id !== undefined && entry.id !== input.id)) {
      throw new Error(t('请检查时间线的日期、事件或状况'))
    }
    await store.mutate((draft) => {
      requireUnlocked()
      const record = symptomRecord(draft.health, recordId)
      const timeline = record.timeline ??= []
      const existing = entry.id ? timeline.findIndex((item) => item.id === entry.id && item.kind === entry.kind) : -1
      if (entry.id && existing < 0) throw new Error(t('身体异常记录已变更，请重新打开'))
      const next = { ...entry, id: entry.id || randomId('symptom-') }
      if (existing >= 0) timeline[existing] = next
      else timeline.push(next)
      timeline.sort((a, b) => a.date.localeCompare(b.date))
      record.updatedAt = new Date().toISOString()
    })
    return stateChanged()
  })

  handle('health:delete-symptom-entry', async (_event, recordId: string, entryId: string) => {
    requireUnlocked()
    await store.mutate((draft) => {
      requireUnlocked()
      const record = symptomRecord(draft.health, recordId)
      record.timeline = (record.timeline || []).filter((item) => item.id !== entryId)
      record.updatedAt = new Date().toISOString()
    })
    return stateChanged()
  })

  handle('health:export-symptom', async (_event, recordId: string) => {
    requireUnlocked()
    const record = symptomRecord(store.get().health, recordId)
    const result = await dialog.showSaveDialog({
      title: t('导出健康统计表'),
      defaultPath: `ConTeam-${record.date}-health.csv`,
      filters: [{ name: 'CSV', extensions: ['csv'] }]
    })
    requireUnlocked()
    if (result.canceled || !result.filePath) return false
    const current = symptomRecord(store.get().health, recordId)
    await writeFile(result.filePath, symptomCsv(current), 'utf8')
    return true
  })

  handle('health:delete-record', async (_event, id: string) => {
    requireUnlocked()
    examJobs.get(id)?.abort()
    await store.mutate((draft) => {
      requireUnlocked()
      draft.health.records = draft.health.records.filter((item) => item.id !== id)
    })
    return stateChanged()
  })

  handle('health:analyze-exam', async (_event, id: string) => {
    requireUnlocked()
    const state = store.get()
    const config = state.settings.ai
    if (!config.consentAt || !config.dataScope.health || !config.memory.dataAccess.health.health) {
      throw new Error(t('请在隐私设置中授权 AI 读取健康数据'))
    }
    const exam = state.health.records.find((item) => item.id === id && item.kind === 'exam')
    if (!exam?.notes) throw new Error(t('请先填写或导入体检数据'))
    if (examJobs.has(id)) throw new Error(t('这份体检记录正在分析'))
    const controller = new AbortController()
    examJobs.set(id, controller)
    try {
      const ai = new AiService()
      const reply = await ai.complete(state.settings, examAnalysisMessages(exam), {
        signal: controller.signal,
        maxTokens: 1200,
        disableThinking: true
      })
      if (!reply.trim() || ai.latestDiagnostic()?.incomplete) throw new Error(t('体检分析返回不完整，请重试'))
      await store.mutate((draft) => {
        requireUnlocked()
        const current = draft.settings.ai
        const target = draft.health.records.find((item) => item.id === exam.id)
        if (controller.signal.aborted || !current.consentAt || !current.dataScope.health ||
          !current.memory.dataAccess.health.health || current.baseUrl !== config.baseUrl ||
          current.apiKeyEnc !== config.apiKeyEnc || current.model !== config.model || target?.updatedAt !== exam.updatedAt) {
          throw new Error(t('体检记录或授权已变更，请重试'))
        }
        target.analysis = { text: redactHealthText(reply).slice(0, 12_000), at: new Date().toISOString() }
      })
      return stateChanged()
    } finally {
      if (examJobs.get(id) === controller) examJobs.delete(id)
    }
  })

  const timer = setInterval(() => {
    if (!isUnlocked() || syncJob || oura.connecting || !store.getSettings().wearable.enabled) return
    if (Date.now() - lastAutomaticAttempt < SYNC_INTERVAL_MS) return
    lastAutomaticAttempt = Date.now()
    const today = localDateKey()
    void syncDates([today, addDays(today, -1)]).catch(() => {})
  }, 30_000)
  timer.unref()
  return stopWork
}
