import { PetChatService } from './petChatService'
import { AiWorkService } from './aiWorkService'
import { authorizeAiWork } from './aiWorkState'
import type { AiWorkAdoption, AiWorkConnectionInput, AiWorkDecision } from '../shared/aiWork'
import { applyApprovedPlanCommand, applyReplyActions, canControlPlans, replyActionPrompt } from './aiReplyActions'
import {
  actionsPrompt, AI_BUSINESS_CHANNELS, approvalVersion, approvedCall, checkUnchangedLocks,
  getApproval, setAiRecordLock, snapshotLockedRecords, validateApproval
} from './aiActions'
import { searchConnectionKey, type ChatOptions, type WebSearchUpdate } from '../shared/aiContracts'
import { addTurnMaterial, ChatAttachments, searchChatTurn } from './aiTurn'
import { currentSearch, saveSearchConfig, searchForTurn, setSearchProfile, testWebSearch } from './aiWebSearch'
import { PRIVACY_SETTINGS } from '../shared/types'
import { APP_VERSION } from '../shared/version'
import { associatedPetCon, petSettingText } from '../shared/petChat'
import { cleanCategory } from '../shared/categories'
import { t } from "../shared/i18n"
import {
  app,
  dialog,
  ipcMain,
  nativeImage,
  shell,
  type IpcMainInvokeEvent
} from 'electron'
import { copyFile, readFile, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import type {
  AnalysisKind,
  AppState,
  Asset,
  AssetMeta,
  AssetUpsertInput,
  AuthStatus,
  ChangePasswordInput,
  ConKind,
  RecipeInput,
  FoodBeaconInput,
  InvestmentMeta,
  LoginInput,
  NavigatePayload,
  PetAction,
  PetEdgeSource,
  PetEdgeUpdate,
  PetMotionTarget,
  PetMotionUpdate,
  PetSettings,
  Plan,
  PlanUpsertInput,
  PublicState,
  RegisterInput,
  ResetPasswordInput,
  Settings,
  SettingsUpdate,
  TransactionInput,
  UpdateSecurityInput
} from '../shared/types'
import {
  buildLocalAnalysis,
  buildChatSystemMessage,
  buildChartsAnalysisMessages,
  buildDailyAnalysisMessages,
  buildDetailsAnalysisMessages,
  type PromptContext
} from '../shared/prompts'
import {
  localDateKey,
  occursOn,
  isValidDateStr,
  addDays,
  isDoneRecord
} from '../shared/plans'
import {
  archiveCurrentChat,
  CHAT_INPUT_CHARS,
  CHAT_REPLY_TOKENS,
  deleteChatArchive,
  restoreChatArchive,
  selectChatHistory
} from '../shared/chat'
import type { OccurrenceUpdateInput, PlanRecordInput } from '../shared/api'
import { MAX_PLAN_NOTE_LENGTH } from '../shared/planRecords'
import { applyOccurrenceStatus, nextRecordTime, savePlanRecord } from './planOperations'
import { platformWebUrl } from '../shared/platformLinks'
import { isAppLanguage } from '../shared/i18n'
import { displayCode, displayToCNY, rateToCNY } from '../shared/money'
import { isPetBuiltinId } from '../shared/pets'
import { normalizeCodeForMarket } from '../shared/quotes'
import {
  buildDerived,
  buildPublicState,
  publicSettings,
  syncPortfolio
} from './portfolio'
import { SCHEMA_VERSION } from './defaults'
import type { StoreService } from './store'
import type { AuthService } from './auth'
import type { PetManager } from './petManager'
import type { Scheduler } from './scheduler'
import { AiService } from './ai'
import type { BackupService } from './backups'
import type { ReportService } from './reportService'
import type { ReportOptions } from '../shared/reportTypes'
import { fetchAssetQuotes, searchTickers } from './market'
import { refreshFxOnly, refreshMarket } from './marketOps'
import { encryptSecret } from './security'
import { clearNotifications, markNotificationsRead } from './notificationCenter'
import { userDataDir, paths } from './paths'
import { asErrorMessage, randomId } from './util'
import {
  assertAccountCanChange,
  recordTransaction,
  removeTransaction
} from '../shared/ledger'
import { DIET_IMAGE_MAX_BYTES, saveRecipe, saveBeacon } from '../shared/diet'
import { buildPortfolioHistory } from '../shared/portfolioHistory'
import { registerHealthIpc } from './healthIpc'
import { normalizeHealth, normalizeWearable } from '../shared/health'
import { sanitizeImportedAiWork, sanitizeStateForBackup } from '../shared/backup'
import {
  CON_KINDS,
  chatContextKey,
  buildMemorySummaryMessages,
  emptyMemories,
  memoryMessages,
  normalizeMemorySettings,
  rememberExchange
} from '../shared/memory'
import { getMainWindow, sendToAll, navigateMain, showMain } from './windows'

export interface SessionState {
  username: string | null
  locked: boolean
}

export interface IpcDeps {
  store: StoreService
  auth: AuthService
  pet: PetManager
  scheduler: Scheduler
  ai: AiService
  backups: BackupService
  reports: ReportService
  session: SessionState
  quitApp: () => void
}

export interface IpcApi {
  broadcastState: () => void
  broadcastAuth: () => void
  lockForSystem: () => void
  startAiWork: () => Promise<void>
  stopAiWork: () => void
  onStateSaved: () => void
}

interface ChatRequest {
  controller: AbortController
  senderId: number
}

function requireAuth(session: SessionState): string {
  if (!session.username) throw new Error(t("请先登录"))
  return session.username
}

function requireUnlocked(session: SessionState): void {
  requireAuth(session)
  if (session.locked) throw new Error(t("应用已锁定，请先解锁"))
}

function currentPublicState(
  store: StoreService,
  session: SessionState
): PublicState {
  const username = requireAuth(session)
  return buildPublicState(store.get(), username)
}

function buildPromptContext(
  store: StoreService,
  session: SessionState
): PromptContext {
  const state = store.get()
  const username = requireAuth(session)
  const history = buildPortfolioHistory(state.snapshots, state.transactions)
  return {
    date: localDateKey(),
    username,
    settings: publicSettings(state),
    derived: buildDerived(state, new Date(), history),
    assets: state.assets,
    transactions: state.transactions,
    snapshots: history,
    plans: state.plans,
    checkins: state.checkins,
    diet: state.diet,
    health: state.health
  }
}

function isTrustedSender(event: IpcMainInvokeEvent): boolean {
  const url = event.senderFrame?.url || ''
  const devUrl = process.env['ELECTRON_RENDERER_URL']
  if (devUrl) return url.startsWith(devUrl)
  return url.startsWith('file://')
}

function cleanText(value: unknown, max: number): string {
  if (typeof value !== 'string') return ''
  return value.trim().slice(0, max)
}

function validCon(value: unknown): ConKind {
  if (value === undefined) return 'economy'
  if (!CON_KINDS.includes(value as ConKind)) throw new Error(t("Con 类型无效"))
  return value as ConKind
}

function trimConChat(draft: AppState, con: ConKind): void {
  const messages = draft.chat
    .filter((item) => (item.con || 'economy') === con)
    .slice(-200)
  draft.chat = draft.chat
    .filter((item) => (item.con || 'economy') !== con)
    .concat(messages)
}

function validNumber(value: unknown, min = 0, max = 1e15): number {
  const number = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(number) || number < min || number > max) {
    throw new Error(t("金额或数值无效"))
  }
  return number
}

function validateCurrency(value: unknown): void {
  const allowed = ['USD', 'CNY', 'GBP', 'HKD', 'EUR', 'CUSTOM']
  if (typeof value !== 'string' || !allowed.includes(value)) {
    throw new Error(t("币种无效"))
  }
}

function validateTime(value: unknown, label: string): string {
  if (typeof value !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) {
    throw new Error(t("{0}格式应为 HH:mm", {"0": label}))
  }
  return value
}

export function registerIpcHandlers(deps: IpcDeps): IpcApi {
  const {
    store,
    auth,
    pet,
    scheduler,
    ai,
    session,
    backups,
    reports,
    quitApp
  } = deps
  const chatAttachments = new ChatAttachments()
  const petChat = new PetChatService({
    getState: () => store.get(),
    mutate: (update) => store.mutate(update),
    isUnlocked: () => Boolean(session.username) && !session.locked,
    context: () => buildPromptContext(store, session),
    ai,
    display: (text, busy, error, truncated, system, search) => {
      if (search) pet.showChat(text, busy, error, truncated, system, search)
      else pet.showChat(text, busy, error, truncated, system)
    },
    motionCues: () => pet.motionCues(),
    playMotion: (keyword) => pet.playKeywordMotion(keyword)
  })
  pet.setChatLifecycle?.({ cancel: () => petChat.cancel(), settingsChanged: () => petChat.settingsChanged() })
  const activeChats = new Map<string, ChatRequest>()
  const memoryJobs = new Map<ConKind, AbortController>()
  const analysisJobs = new Map<AnalysisKind, { key: string; controller: AbortController; response: Promise<AnalysisResponse> }>()
  let dailyTimer: ReturnType<typeof setTimeout> | undefined

  type AnalysisResponse = { ok: boolean; text?: string; error?: string; state?: PublicState }
  const analysisConnection = (settings: Settings): string =>
    createHash('sha256').update(searchConnectionKey(settings.ai)).digest('hex')
  const analysisKey = (settings: Settings): string => {
    const { ai } = settings
    return JSON.stringify([session.username, analysisConnection(settings), ai.apiKeyEnc, ai.consentAt,
      ai.temperature, ai.thinkingMode, ai.dataScope, ai.memory.dataAccess.economy, settings.language, settings.displayCurrency])
  }
  const stopAnalyses = (): void => {
    clearTimeout(dailyTimer)
    for (const job of analysisJobs.values()) job.controller.abort()
    analysisJobs.clear()
  }

  const summarizeMemory = async (
    con: ConKind,
    force: boolean
  ): Promise<{ ok: boolean; error?: string }> => {
    if (memoryJobs.has(con))
      return { ok: false, error: t("该 Con 的记忆正在总结中") }
    const snapshot = structuredClone(store.get())
    const settings = snapshot.settings
    const memory = snapshot.aiMemories[con]
    if (
      !settings.ai.memory.enabled ||
      !settings.ai.dataScope.history ||
      (con === 'health' && !settings.ai.dataScope.health) ||
      !settings.ai.consentAt ||
      !settings.ai.apiKeyEnc
    ) {
      return {
        ok: false,
        error: t("请开启长期记忆、聊天历史并确认 AI 数据范围及接口配置")
      }
    }
    const pairs = Math.floor(memory.pending.length / 2)
    if (!pairs || (!force && pairs < settings.ai.memory.summaryEvery))
      return { ok: false, error: t("尚未达到总结频次或没有待总结问答") }
    const controller = new AbortController()
    memoryJobs.set(con, controller)
    const ids = memory.pending.map((item) => item.id).join('|')
    const signature = JSON.stringify({
      scope: settings.ai.dataScope,
      access: settings.ai.memory.dataAccess,
      shared: settings.ai.memory.shareBetweenCons
    })
    try {
      const summarizer = new AiService()
      settings.ai.thinkingMode = 'disabled'
      const summary = (
        await summarizer.complete(
          settings,
          buildMemorySummaryMessages(memory.summary, memory.pending),
          {
            maxTokens: 2400,
            timeoutMs: 45_000,
            kind: 'analysis',
            signal: controller.signal
          }
        )
      ).trim()
      if (!summary || summarizer.latestDiagnostic()?.incomplete)
        throw new Error(t("记忆摘要不完整，保留旧摘要与待总结记录供重试"))
      if (controller.signal.aborted || !session.username || session.locked)
        return { ok: false, error: t("总结已取消") }
      await store.mutate((draft) => {
        const current = draft.aiMemories[con]
        if (
          !draft.settings.ai.memory.enabled ||
          !draft.settings.ai.dataScope.history ||
          !draft.settings.ai.consentAt ||
          JSON.stringify({
            scope: draft.settings.ai.dataScope,
            access: draft.settings.ai.memory.dataAccess,
            shared: draft.settings.ai.memory.shareBetweenCons
          }) !== signature ||
          current.summary !== memory.summary ||
          current.pending
            .slice(0, memory.pending.length)
            .map((item) => item.id)
            .join('|') !== ids
        )
          return
        current.summary = summary.slice(0, 4000)
        current.pending = current.pending.slice(memory.pending.length)
        current.updatedAt = new Date().toISOString()
        delete current.lastError
      })
      broadcastState()
      return { ok: true }
    } catch (error) {
      if (!controller.signal.aborted) {
        await store.mutate((draft) => {
          if (
            draft.aiMemories[con].summary === memory.summary &&
            draft.aiMemories[con].pending.some(
              (item) => item.id === memory.pending[0]?.id
            )
          ) {
            draft.aiMemories[con].lastError = asErrorMessage(error).slice(
              0,
              300
            )
          }
        })
        broadcastState()
      }
      return { ok: false, error: asErrorMessage(error) }
    } finally {
      if (memoryJobs.get(con) === controller) memoryJobs.delete(con)
    }
  }

  const broadcastState = (): void => {
    if (!session.username || session.locked) return
    try {
      const window = getMainWindow()
      if (window) window.webContents.send('state:changed', buildPublicState(store.get(), session.username))
      pet.pushRuntime()
    } catch (error) {
      console.error('[ipc] broadcast state failed:', error)
    }
  }

  const broadcastAuth = (): void => {
    const status: AuthStatus = auth.status(
      Boolean(session.username),
      session.locked
    )
    sendToAll('auth:changed', status)
    if (!session.username) pet.destroy()
  }

  const aiWork = new AiWorkService({ store, ai, session: () => session, broadcast: broadcastState })

  const lockSession = (): void => {
    if (!session.username || session.locked) return
    session.locked = true
    aiWork.onLock()
    chatAttachments.clear()
    stopHealthWork()
    petChat.cancel()
    for (const request of activeChats.values()) request.controller.abort()
    for (const controller of memoryJobs.values()) controller.abort()
    stopAnalyses()
    activeChats.clear()
    reports.clear()
    pet.setLocked(true)
    broadcastAuth()
  }

  const approvedHandlers = new Map<string, (event: IpcMainInvokeEvent, ...args: any[]) => unknown>()
  const resolvingApprovals = new Set<string>()
  const handle = (
    channel: string,
    handler: (event: IpcMainInvokeEvent, ...args: any[]) => unknown
  ): void => {
    if (AI_BUSINESS_CHANNELS.has(channel)) approvedHandlers.set(channel, handler)
    ipcMain.handle(channel, async (event, ...args) => {
      if (!isTrustedSender(event)) throw new Error(t("非法请求来源"))
      return handler(event, ...args)
    })
  }

  const stopHealthWork = registerHealthIpc({
    handle,
    store,
    requireUnlocked: () => requireUnlocked(session),
    isUnlocked: () => Boolean(session.username) && !session.locked,
    publicState: () => currentPublicState(store, session),
    broadcast: broadcastState
  })

  const canStartDailyAnalysis = (): boolean => {
    const state = store.get()
    const config = state.settings.ai
    if (!session.username || session.locked || !config.autoDaily || !config.apiKeyEnc ||
      !config.model || !config.consentAt || !state.assets.length || analysisJobs.has('daily')) return false
    const today = localDateKey()
    const connection = analysisConnection(state.settings)
    return !state.analyses.some((item) => item.kind === 'daily' && item.date === today &&
      item.model === config.model && (!item.connection || item.connection === connection))
  }

  const ensureDailyAnalysis = (): void => {
    clearTimeout(dailyTimer)
    if (!canStartDailyAnalysis()) return
    dailyTimer = setTimeout(() => {
      if (!canStartDailyAnalysis()) return
      void generateAnalysis('daily').catch((error) =>
        console.error('[ai] auto daily failed:', error)
      )
    }, 1500)
    dailyTimer.unref()
  }

  const refreshAfterLogin = (): void => {
    setTimeout(() => {
      if (!session.username) return
      void refreshMarket(store)
        .then(() => {
          if (session.username) broadcastState()
        })
        .catch(() => undefined)
    }, 1200)
  }

  function generateAnalysis(kind: AnalysisKind): Promise<AnalysisResponse> {
    requireAuth(session)
    requireUnlocked(session)
    const state = store.get()
    const key = analysisKey(state.settings)
    const previous = analysisJobs.get(kind)
    if (previous?.key === key && !previous.controller.signal.aborted) return previous.response
    previous?.controller.abort()
    const controller = new AbortController()
    const response = runAnalysis(kind, state, key, controller.signal).finally(() => {
      if (analysisJobs.get(kind)?.controller === controller) analysisJobs.delete(kind)
    })
    analysisJobs.set(kind, { key, controller, response })
    return response
  }

  async function runAnalysis(kind: AnalysisKind, state: AppState, key: string, signal: AbortSignal): Promise<AnalysisResponse> {
    const stillCurrent = (settings: Settings): boolean => !signal.aborted && !session.locked && analysisKey(settings) === key
    syncPortfolio(state)
    const ctx = buildPromptContext(store, session)
    const localText = buildLocalAnalysis(kind, ctx)
    let text = localText
    let model = 'local'
    let connection: string | undefined
    let ok = true
    let error: string | undefined

    if (state.settings.ai.apiKeyEnc && state.settings.ai.consentAt && state.settings.ai.model) {
      try {
        const messages =
          kind === 'daily'
            ? buildDailyAnalysisMessages(ctx)
            : kind === 'charts'
              ? buildChartsAnalysisMessages(ctx, 30)
              : buildDetailsAnalysisMessages(ctx)
        let incomplete = false
        text = await ai.complete(state.settings, messages, {
          maxTokens: 1800,
          timeoutMs: 90_000,
          kind: 'analysis',
          signal,
          onIncomplete: () => { incomplete = true }
        })
        if (incomplete) throw new Error(t('AI 分析返回不完整，请重试'))
        model = state.settings.ai.model
        connection = analysisConnection(state.settings)
      } catch (aiError) {
        ok = false
        error = asErrorMessage(aiError, t("AI 分析失败"))
        text = t("{0}\n\n（AI 调用失败：{1}）", {"0": localText, "1": error})
        model = 'local-fallback'
      }
    } else {
      ok = false
      error = state.settings.ai.apiKeyEnc && state.settings.ai.model
        ? t("尚未确认 AI 数据范围，已生成本地规则分析")
        : t("未配置 AI，已生成本地规则分析")
      model = 'local'
    }

    const now = new Date()
    if (!stillCurrent(store.getSettings())) return { ok: false, error: t('AI 分析设置已变更，请重新生成') }
    await store.mutate((draft) => {
      if (!stillCurrent(draft.settings)) throw new Error(t('AI 分析设置已变更，请重新生成'))
      draft.analyses.push({
        id: randomId('analysis-'),
        date: localDateKey(now),
        kind,
        text,
        model,
        connection,
        metrics: {
          totalCNY: ctx.derived.totalCNY,
          changeCNY: ctx.derived.delta.changeCNY,
          changePct: ctx.derived.delta.changePct ?? 0,
          plansDue: ctx.derived.planSummary.todayDue,
          plansDone: ctx.derived.planSummary.todayDone
        },
        createdAt: now.toISOString()
      })
      if (draft.analyses.length > 60) draft.analyses = draft.analyses.slice(-60)
    })
    broadcastState()
    return { ok, text, error, state: currentPublicState(store, session) }
  }

  const applySettingsUpdate = async (
    update: SettingsUpdate
  ): Promise<PublicState> => {
    requireUnlocked(session)
    if (!update || typeof update !== 'object') throw new Error(t("设置参数无效"))
    if (update.language !== undefined && !isAppLanguage(update.language)) throw new Error(t("不支持的软件语言"))
    if (update.displayCurrency) validateCurrency(update.displayCurrency)
    if (update.customCurrency !== undefined && update.customCurrency !== null) {
      const code = cleanText(update.customCurrency.code, 8).toUpperCase()
      const name = cleanText(update.customCurrency.name, 20)
      const rate = validNumber(update.customCurrency.rateCNY, 0.000001, 1e9)
      if (!/^[A-Z]{2,6}$/.test(code))
        throw new Error(t("自定义币种代码应为 2–6 个大写字母"))
      if (['CNY', 'USD', 'EUR', 'GBP', 'HKD', 'CUSTOM'].includes(code)) {
        throw new Error(t("自定义币种代码不能与内置币种重复"))
      }
      if (!name) throw new Error(t("请填写自定义币种名称"))
      update.customCurrency = { code, name, rateCNY: rate }
    }

    await store.mutate((draft) => {
      const settings = draft.settings
      if (update.language !== undefined) {
        settings.language = update.language
        reports.clear()
      }
      if (update.customCurrency !== undefined) {
        if (update.customCurrency === null) {
          if (settings.customCurrency) {
            delete settings.fx.rates[settings.customCurrency.code]
          }
          settings.customCurrency = undefined
          if (settings.displayCurrency === 'CUSTOM')
            settings.displayCurrency = 'USD'
        } else {
          settings.customCurrency = update.customCurrency
          settings.fx.rates[update.customCurrency.code] =
            update.customCurrency.rateCNY
        }
      }
      if (update.displayCurrency) {
        if (update.displayCurrency === 'CUSTOM' && !settings.customCurrency) {
          throw new Error(t("请先设置自定义币种"))
        }
        settings.displayCurrency = update.displayCurrency
      }
      if (update.fxRates) {
        for (const [code, value] of Object.entries(update.fxRates)) {
          const rate = validNumber(value, 0.000001, 1e9)
          settings.fx.rates[code.toUpperCase()] = rate
        }
        settings.fx.source = 'manual'
        settings.fx.updatedAt = new Date().toISOString()
      }
      if (update.theme) settings.theme = update.theme
      if (update.ai) {
        const previousPrivacy = JSON.stringify({
          scope: settings.ai.dataScope,
          access: settings.ai.memory.dataAccess,
          shared: settings.ai.memory.shareBetweenCons
        })
        if (update.ai.baseUrl !== undefined) {
          const base = cleanText(update.ai.baseUrl, 500)
          if (!/^https?:\/\//i.test(base))
            throw new Error(t("AI 接口地址必须以 http:// 或 https:// 开头"))
          settings.ai.baseUrl = base
        }
        if (update.ai.model !== undefined)
          settings.ai.model = cleanText(update.ai.model, 80)
        if (update.ai.temperature !== undefined) {
          settings.ai.temperature = validNumber(update.ai.temperature, 0, 2)
        }
        if (update.ai.autoDaily !== undefined)
          settings.ai.autoDaily = Boolean(update.ai.autoDaily)
        if (typeof update.ai.directPlanActions === 'boolean') settings.ai.directPlanActions = update.ai.directPlanActions
        if (update.ai.thinkingMode !== undefined) {
          if (!['auto', 'disabled'].includes(update.ai.thinkingMode)) {
            throw new Error(t("思考模式无效"))
          }
          settings.ai.thinkingMode = update.ai.thinkingMode
        }
        if (update.ai.clearKey) delete settings.ai.apiKeyEnc
        if (update.ai.apiKey !== undefined && update.ai.apiKey !== '') {
          if (update.ai.apiKey.length > 500) throw new Error(t("API Key 过长"))
          const encrypted = encryptSecret(update.ai.apiKey.trim())
          if (!encrypted)
            throw new Error(t("系统加密不可用，无法安全保存 API Key"))
          settings.ai.apiKeyEnc = encrypted
        }
        if (update.ai.dataScope) {
          for (const key of [
            'notes',
            'transactions',
            'snapshots',
            'planTitles',
            'history',
            'health'
          ] as const) {
            if (update.ai.dataScope[key] !== undefined) {
              settings.ai.dataScope[key] = Boolean(update.ai.dataScope[key])
            }
          }
        }
        if (update.ai.consent === true)
          settings.ai.consentAt = new Date().toISOString()
        if (update.ai.consent === false) delete settings.ai.consentAt
        if (update.ai.memory) {
          const value = update.ai.memory
          if (
            value.summaryEvery !== undefined &&
            (!Number.isInteger(value.summaryEvery) ||
              value.summaryEvery < 2 ||
              value.summaryEvery > 50)
          ) {
            throw new Error(t("记忆总结频次应为 2 至 50 轮"))
          }
          const dataAccess = structuredClone(settings.ai.memory.dataAccess)
          for (const target of CON_KINDS)
            for (const source of CON_KINDS) {
              const entry = value.dataAccess?.[target]?.[source]
              if (entry !== undefined)
                dataAccess[target][source] = Boolean(entry)
            }
          settings.ai.memory = normalizeMemorySettings({
            ...settings.ai.memory,
            ...value,
            dataAccess
          })
        }
        const privacyChanged =
          previousPrivacy !==
          JSON.stringify({
            scope: settings.ai.dataScope,
            access: settings.ai.memory.dataAccess,
            shared: settings.ai.memory.shareBetweenCons
          })
        if (privacyChanged || update.ai.consent === false)
          draft.aiMemories = emptyMemories()
        if (privacyChanged || update.ai.consent === false || update.ai.baseUrl !== undefined ||
            update.ai.model !== undefined || update.ai.apiKey !== undefined || update.ai.clearKey) {
          stopHealthWork()
        }
        if (
          privacyChanged ||
          update.ai.consent === false ||
          update.ai.memory?.enabled === false ||
          update.ai.memory?.shareBetweenCons !== undefined
        ) {
          for (const controller of memoryJobs.values()) controller.abort()
          for (const request of activeChats.values()) request.controller.abort()
        }
      }
      if (update.pet) {
        const petUpdate = update.pet
        if (petUpdate.name !== undefined) settings.pet.name = petSettingText(petUpdate.name, 'name')
        if (petUpdate.systemPrompt !== undefined) settings.pet.systemPrompt = petSettingText(petUpdate.systemPrompt, 'systemPrompt')
        if (petUpdate.shareContext !== undefined) {
          if (typeof petUpdate.shareContext !== 'boolean') throw new Error(t('桌宠数据共享选项无效'))
          settings.pet.shareContext = petUpdate.shareContext
        }
        if (petUpdate.builtinId !== undefined) {
          const builtinId = cleanText(petUpdate.builtinId, 20) || 'blue'
          settings.pet.builtinId =
            builtinId === 'custom' || isPetBuiltinId(builtinId)
              ? builtinId
              : 'blue'
        }
        if (petUpdate.size !== undefined) {
          if (!['sm', 'md', 'lg'].includes(petUpdate.size))
            throw new Error(t("桌宠尺寸无效"))
          settings.pet.size = petUpdate.size
        }
        if (petUpdate.mode !== undefined) {
          if (!['auto', 'economy', 'plan'].includes(petUpdate.mode))
            throw new Error(t("桌宠模式无效"))
          settings.pet.mode = petUpdate.mode
        }
        if (petUpdate.activeMode !== undefined) {
          if (!['economy', 'plan', 'diet', 'health'].includes(petUpdate.activeMode))
            throw new Error(t("桌宠模式无效"))
          settings.pet.activeMode = petUpdate.activeMode
        }
        if (petUpdate.enabled !== undefined)
          settings.pet.enabled = Boolean(petUpdate.enabled)
        if (petUpdate.pinned !== undefined)
          settings.pet.pinned = Boolean(petUpdate.pinned)
        if (petUpdate.lockPosition !== undefined) {
          settings.pet.lockPosition = Boolean(petUpdate.lockPosition)
        }
        if (petUpdate.periodicReminder !== undefined) {
          settings.pet.periodicReminder = Boolean(petUpdate.periodicReminder)
        }
      }
      if (update.reminders) {
        const reminders = update.reminders
        if (reminders.dailyCheckin !== undefined) {
          settings.reminders.dailyCheckin = validateTime(
            reminders.dailyCheckin,
            t("打卡时间")
          )
        }
        if (reminders.quietStart !== undefined) {
          settings.reminders.quietStart = validateTime(
            reminders.quietStart,
            t("免打扰开始时间")
          )
        }
        if (reminders.quietEnd !== undefined) {
          settings.reminders.quietEnd = validateTime(
            reminders.quietEnd,
            t("免打扰结束时间")
          )
        }
        if (reminders.periodicMinutes !== undefined) {
          settings.reminders.periodicMinutes = Math.max(
            15,
            Math.min(
              240,
              Math.round(validNumber(reminders.periodicMinutes, 1, 1000))
            )
          )
        }
        if (reminders.economyReminders !== undefined) {
          settings.reminders.economyReminders = Boolean(
            reminders.economyReminders
          )
        }
        if (reminders.minGapMinutes !== undefined) {
          settings.reminders.minGapMinutes = Math.max(
            15,
            Math.min(
              240,
              Math.round(validNumber(reminders.minGapMinutes, 1, 1000))
            )
          )
        }
        if (reminders.maxPerTaskPerDay !== undefined) {
          settings.reminders.maxPerTaskPerDay = Math.max(
            1,
            Math.min(
              10,
              Math.round(validNumber(reminders.maxPerTaskPerDay, 1, 20))
            )
          )
        }
      }
      if (update.privacy) {
        for (const key of PRIVACY_SETTINGS) {
          const value = update.privacy[key]
          if (value !== undefined) settings.privacy[key] = Boolean(value)
        }
      }
      syncPortfolio(draft)
    })
    petChat.settingsChanged()
    await pet.applySettings()
    broadcastState()
    if (update.ai) {
      const key = analysisKey(store.getSettings())
      for (const [kind, job] of analysisJobs) {
        if (job.key !== key) {
          job.controller.abort()
          analysisJobs.delete(kind)
        }
      }
      ensureDailyAnalysis()
    }
    return currentPublicState(store, session)
  }

  // ---------- auth ----------
  handle('auth:status', () =>
    auth.status(Boolean(session.username), session.locked)
  )

  handle('auth:register', async (_event, input: RegisterInput) => {
    try {
      const account = await auth.register(input)
      session.username = account.displayName
      session.locked = false
      pet.setLocked(false)
      await store.mutate((draft) => syncPortfolio(draft))
      pet.show()
      broadcastAuth()
      broadcastState()
      setTimeout(() => void scheduler.tick(), 600)
      ensureDailyAnalysis()
      refreshAfterLogin()
      return { ok: true, state: currentPublicState(store, session) }
    } catch (error) {
      return { ok: false, error: asErrorMessage(error) }
    }
  })

  handle('auth:login', async (_event, input: LoginInput) => {
    try {
      const account = await auth.login(input.username, input.password)
      session.username = account.displayName
      session.locked = false
      pet.setLocked(false)
      await store.mutate((draft) => syncPortfolio(draft))
      pet.show()
      broadcastAuth()
      broadcastState()
      setTimeout(() => void scheduler.tick(), 600)
      ensureDailyAnalysis()
      refreshAfterLogin()
      return { ok: true, state: currentPublicState(store, session) }
    } catch (error) {
      return { ok: false, error: asErrorMessage(error) }
    }
  })

  handle('auth:logout', async () => {
    stopAnalyses()
    aiWork.interrupt()
    chatAttachments.clear()
    stopHealthWork()
    petChat.cancel()
    for (const controller of memoryJobs.values()) controller.abort()
    for (const request of activeChats.values()) request.controller.abort()
    activeChats.clear()
    reports.clear()
    session.username = null
    session.locked = false
    pet.setLocked(false)
    pet.destroy()
    broadcastAuth()
  })

  handle('auth:lock', () => {
    requireAuth(session)
    lockSession()
  })

  handle('auth:unlock', async (_event, password: string) => {
    try {
      requireAuth(session)
      const ok = await auth.verifyPassword(cleanText(password, 200))
      if (!ok) return { ok: false, error: t("密码不正确") }
      session.locked = false
      pet.setLocked(false)
      broadcastAuth()
      ensureDailyAnalysis()
      setTimeout(() => void scheduler.tick(), 300)
      return { ok: true, state: currentPublicState(store, session) }
    } catch (error) {
      return { ok: false, error: asErrorMessage(error) }
    }
  })

  handle('auth:change-password', async (_event, input: ChangePasswordInput) => {
    try {
      await auth.changePassword(input)
      return { ok: true }
    } catch (error) {
      return { ok: false, error: asErrorMessage(error) }
    }
  })

  handle('auth:security-question', async (_event, username: string) => {
    try {
      const question = await auth.getSecurityQuestion(cleanText(username, 60))
      return { ok: true, question }
    } catch (error) {
      return { ok: false, error: asErrorMessage(error) }
    }
  })

  handle('auth:reset-password', async (_event, input: ResetPasswordInput) => {
    try {
      const account = await auth.resetPassword(input)
      session.username = account.displayName
      session.locked = false
      pet.setLocked(false)
      await store.mutate((draft) => syncPortfolio(draft))
      pet.show()
      broadcastAuth()
      broadcastState()
      setTimeout(() => void scheduler.tick(), 600)
      return { ok: true, state: currentPublicState(store, session) }
    } catch (error) {
      return { ok: false, error: asErrorMessage(error) }
    }
  })

  handle('auth:update-security', async (_event, input: UpdateSecurityInput) => {
    try {
      requireAuth(session)
      await auth.updateSecurity(input)
      return { ok: true }
    } catch (error) {
      return { ok: false, error: asErrorMessage(error) }
    }
  })

  // ---------- state ----------
  handle('state:get', () => {
    if (!session.username || session.locked) return null
    return currentPublicState(store, session)
  })

  handle('settings:update', (_event, update: SettingsUpdate) =>
    applySettingsUpdate(update)
  )

  handle('privacy:set-scope', async (_event, setting: import('../shared/types').PrivacySetting, scopeId: string, hidden: boolean) => {
    requireUnlocked(session)
    if (!PRIVACY_SETTINGS.includes(setting) || typeof scopeId !== 'string' || !scopeId.trim() ||
      scopeId.length > 240 || typeof hidden !== 'boolean') throw new Error(t('隐私设置无效'))
    await store.mutate((draft) => {
      requireUnlocked(session)
      const settings = draft.settings
      const scopes = new Set(settings.privacyHidden?.[setting])
      if (hidden) scopes.add(scopeId)
      else scopes.delete(scopeId)
      settings.privacyHidden = { ...settings.privacyHidden, [setting]: [...scopes] }
    })
    broadcastState()
    return currentPublicState(store, session)
  })

  // ---------- assets ----------
  handle('assets:upsert', async (_event, input: AssetUpsertInput) => {
    requireUnlocked(session)
    const state = store.get()
    if (
      !input ||
      typeof input !== 'object' ||
      !input.meta ||
      typeof input.meta !== 'object'
    ) {
      throw new Error(t("资产参数无效"))
    }
    if (input.meta.kind !== input.type) {
      throw new Error(t("资产类型与详情不一致"))
    }
    const name = cleanText(input.name, 50)
    if (!name) throw new Error(t("请填写资产名称"))
    if (!['savings', 'realestate', 'investment'].includes(input.type)) {
      throw new Error(t("资产类型无效"))
    }
    const existing = input.id
      ? state.assets.find((item) => item.id === input.id)
      : undefined
    const id = existing?.id || randomId('asset-')
    let meta: AssetMeta
    let amountCNY = 0

    if (input.meta.kind === 'savings') {
      const bank = cleanText(input.meta.bank, 40)
      const savingsType = cleanCategory(input.meta.savingsType, '活期')
      if (!bank) throw new Error(t("请填写银行名称"))
      const amount = validNumber(input.amount, 0)
      amountCNY = displayToCNY(amount, state.settings)
      const termMonths =
        input.meta.termMonths === undefined ||
        input.meta.termMonths === null ||
        input.meta.termMonths === 0
          ? undefined
          : Math.round(validNumber(input.meta.termMonths, 1, 600))
      const rateSource =
        input.meta.rateSource === 'reference' ||
        input.meta.rateSource === 'manual'
          ? input.meta.rateSource
          : undefined
      meta = {
        kind: 'savings',
        bank,
        savingsType,
        termMonths,
        annualRate:
          input.meta.annualRate === undefined || input.meta.annualRate === null
            ? undefined
            : validNumber(input.meta.annualRate, 0, 100),
        rateSource,
        rateAsOf: cleanText(input.meta.rateAsOf, 20) || undefined,
        rateConfirmedAt: cleanText(input.meta.rateConfirmedAt, 40) || undefined,
        note: cleanText(input.meta.note, 200) || undefined
      }
    } else if (input.meta.kind === 'realestate') {
      const amount = validNumber(input.amount, 0)
      amountCNY = displayToCNY(amount, state.settings)
      meta = {
        kind: 'realestate',
        location: cleanText(input.meta.location, 120) || undefined,
        note: cleanText(input.meta.note, 200) || undefined
      }
    } else {
      if (!['sh', 'sz', 'bj', 'hk', 'us', 'of'].includes(input.meta.market)) {
        throw new Error(t("证券市场无效"))
      }
      const platformUrl = platformWebUrl(input.meta.platformUrl)
      const market = input.meta.market
      const rawCode = cleanText(input.meta.code, 20)
      if (!rawCode) throw new Error(t("请选择或填写理财代码"))
      if (market === 'of' && !/^\d{6}$/.test(rawCode)) {
        throw new Error(t("场外基金代码应为 6 位数字"))
      }
      const code = normalizeCodeForMarket(market, rawCode)
      const shares =
        input.meta.shares === undefined ||
        input.meta.shares === null ||
        input.meta.shares === 0
          ? undefined
          : validNumber(input.meta.shares, 0.0001)
      const previousQuote =
        existing?.meta.kind === 'investment' &&
        existing.meta.market === market &&
        existing.meta.code === code
          ? existing.meta.quote
          : undefined

      const investmentMeta: InvestmentMeta = {
        kind: 'investment',
        platformName: cleanText(input.meta.platformName, 50) || undefined,
        platformUrl,
        market,
        code,
        name: input.meta.name || name,
        nativeCurrency:
          market === 'us' ? 'USD' : market === 'hk' ? 'HKD' : 'CNY',
        shares,
        costCNY:
          input.meta.cost === undefined || input.meta.cost === null
            ? undefined
            : displayToCNY(validNumber(input.meta.cost, 0), state.settings),
        quote: previousQuote
      }
      const tempAsset: Asset = {
        id,
        name,
        type: 'investment',
        amountCNY: 0,
        meta: investmentMeta,
        updatedAt: new Date().toISOString()
      }

      if (!investmentMeta.quote) {
        try {
          const batch = await fetchAssetQuotes([tempAsset])
          if (batch.results[0]) {
            investmentMeta.quote = batch.results[0].quote
            investmentMeta.nativeCurrency = batch.results[0].quote.currency
          }
        } catch {
          // offline / unavailable; fall back to manual value below
        }
      }

      const manualSource = input.meta.manualAmount ?? input.amount
      if (shares && investmentMeta.quote) {
        amountCNY =
          shares *
          investmentMeta.quote.price *
          rateToCNY(investmentMeta.nativeCurrency, state.settings)
      } else if (manualSource !== undefined && manualSource !== null) {
        amountCNY = displayToCNY(validNumber(manualSource, 0), state.settings)
      } else if (shares) {
        throw new Error(
          market === 'of'
            ? t("暂未获取到基金净值，请填写手动市值或稍后重试")
            : t("暂未获取到行情，请填写手动市值或稍后重试")
        )
      } else {
        throw new Error(t("请填写持有份额或手动市值"))
      }
      meta = investmentMeta
    }

    const asset: Asset = {
      id,
      name,
      type: input.type,
      amountCNY,
      meta,
      updatedAt: new Date().toISOString()
    }

    await store.mutate((draft) => {
      assertAccountCanChange(draft, id, asset.type)
      const index = draft.assets.findIndex((item) => item.id === id)
      if (index >= 0) draft.assets[index] = asset
      else draft.assets.push(asset)
      syncPortfolio(draft)
    })
    broadcastState()
    return currentPublicState(store, session)
  })

  handle('assets:open-platform', async (_event, id: string) => {
    requireUnlocked(session)
    const asset = store.get().assets.find((item) => item.id === id)
    if (!asset || asset.meta.kind !== 'investment') throw new Error(t("理财资产不存在"))
    const url = platformWebUrl(asset.meta.platformUrl)
    if (!url) throw new Error(t("请先编辑该理财资产，填写平台网页链接"))
    await shell.openExternal(url)
  })

  handle('assets:remove', async (_event, id: string) => {
    requireUnlocked(session)
    await store.mutate((draft) => {
      assertAccountCanChange(draft, id)
      draft.assets = draft.assets.filter((item) => item.id !== id)
      syncPortfolio(draft)
    })
    broadcastState()
    return currentPublicState(store, session)
  })

  // ---------- transactions ----------
  handle('finance:add-transaction', async (_event, input: TransactionInput) => {
    requireUnlocked(session)
    if (!isValidDateStr(input.date)) throw new Error(t("日期格式应为 YYYY-MM-DD"))
    if (!['expense', 'income'].includes(input.type))
      throw new Error(t("交易类型无效"))
    const amount = validNumber(input.amount, 0.01)
    const state = store.get()
    const now = new Date()
    const transaction = {
      id: randomId('tx-'),
      date: input.date,
      type: input.type,
      category: cleanCategory(input.category),
      note: cleanText(input.note, 120) || undefined,
      amount,
      currency: displayCode(state.settings),
      amountCNY: displayToCNY(amount, state.settings),
      accountId: cleanText(input.accountId, 100) || undefined,
      createdAt: now.toISOString(),
      postedDate: localDateKey(now)
    }
    await store.mutate((draft) => {
      recordTransaction(draft, transaction)
      syncPortfolio(draft, now)
    })
    broadcastState()
    return currentPublicState(store, session)
  })

  handle('finance:delete-transaction', async (_event, id: string) => {
    requireUnlocked(session)
    await store.mutate((draft) => {
      removeTransaction(draft, id)
      syncPortfolio(draft)
    })
    broadcastState()
    return currentPublicState(store, session)
  })

  handle('finance:generate-analysis', (_event, kind: AnalysisKind) => {
    if (!['daily', 'charts', 'details'].includes(kind))
      throw new Error(t("分析类型无效"))
    return generateAnalysis(kind)
  })

  handle('finance:clear-chat', async (_event, conRaw?: ConKind) => {
    const con = validCon(conRaw)
    if (
      [...activeChats.values()].some(
        (request) => !request.controller.signal.aborted
      )
    )
      throw new Error(t("请先停止正在进行的对话"))
    requireAuth(session)
    await store.mutate((draft) => {
      archiveCurrentChat(draft, new Date(), con)
    })
    broadcastState()
    return currentPublicState(store, session)
  })

  handle('chat:new', async (_event, conRaw?: ConKind) => {
    const con = validCon(conRaw)
    if (
      [...activeChats.values()].some(
        (request) => !request.controller.signal.aborted
      )
    )
      throw new Error(t("请先停止正在进行的对话"))
    requireAuth(session)
    await store.mutate((draft) => {
      archiveCurrentChat(draft, new Date(), con)
    })
    broadcastState()
    return currentPublicState(store, session)
  })

  handle('chat:restore-archive', async (_event, idRaw: string) => {
    if (
      [...activeChats.values()].some(
        (request) => !request.controller.signal.aborted
      )
    )
      throw new Error(t("请先停止正在进行的对话"))
    requireAuth(session)
    const id = cleanText(idRaw, 80)
    await store.mutate((draft) => {
      if (!restoreChatArchive(draft, id)) throw new Error(t("归档对话不存在"))
    })
    broadcastState()
    return currentPublicState(store, session)
  })

  handle('chat:delete-archive', async (_event, idRaw: string) => {
    requireAuth(session)
    const id = cleanText(idRaw, 80)
    await store.mutate((draft) => {
      deleteChatArchive(draft, id)
    })
    broadcastState()
    return currentPublicState(store, session)
  })

  handle('finance:clear-analyses', async () => {
    requireAuth(session)
    await store.mutate((draft) => {
      draft.analyses = []
    })
    broadcastState()
    return currentPublicState(store, session)
  })

  // ---------- market ----------
  handle('diet:save-recipe', async (_event, input: RecipeInput) => {
    requireUnlocked(session)
    if (!input || typeof input !== 'object') throw new Error(t("食谱参数无效"))
    const id = cleanText(input.id, 100) || randomId('recipe-')
    await store.mutate((draft) => {
      saveRecipe(draft.diet, input, id)
    })
    broadcastState()
    return currentPublicState(store, session)
  })

  handle('diet:save-beacon', async (_event, input: FoodBeaconInput) => {
    requireUnlocked(session)
    if (!input || typeof input !== 'object') throw new Error(t("信标参数无效"))
    const id = cleanText(input.id, 100) || randomId('beacon-')
    await store.mutate((draft) => {
      saveBeacon(draft.diet, input, id)
    })
    broadcastState()
    return currentPublicState(store, session)
  })

  handle('diet:choose-image', async () => {
    requireUnlocked(session)
    try {
      const result = await dialog.showOpenDialog({
        title: t("选择菜品或美食图片"),
        properties: ['openFile'],
        filters: [{ name: t("图片"), extensions: ['png', 'jpg', 'jpeg', 'webp'] }]
      })
      if (result.canceled || !result.filePaths[0]) return { ok: false }
      const bytes = await readFile(result.filePaths[0])
      if (bytes.length > 15 * 1024 * 1024)
        throw new Error(t("原始图片请控制在 15 MB 以内"))
      const original = nativeImage.createFromBuffer(bytes)
      if (original.isEmpty())
        throw new Error(t("无法读取此图片，请选择 PNG、JPG 或 WebP"))
      const size = original.getSize()
      const ratio = Math.min(1, 1200 / size.width, 1200 / size.height)
      const resized = original.resize({
        width: Math.max(1, Math.round(size.width * ratio)),
        height: Math.max(1, Math.round(size.height * ratio)),
        quality: 'good'
      })
      const encoded = resized.toJPEG(80)
      if (encoded.length > DIET_IMAGE_MAX_BYTES)
        throw new Error(t("压缩后图片仍超过 1 MB，请裁剪后重新选择"))
      requireUnlocked(session)
      return {
        ok: true,
        imageUrl: `data:image/jpeg;base64,${encoded.toString('base64')}`
      }
    } catch (error) {
      return { ok: false, error: asErrorMessage(error) }
    }
  })

  handle('market:search', async (_event, query: string) => {
    requireAuth(session)
    return searchTickers(cleanText(query, 40))
  })

  handle('market:refresh', async () => {
    requireAuth(session)
    const outcome = await refreshMarket(store)
    broadcastState()
    return {
      state: currentPublicState(store, session),
      updated: outcome.updated,
      failed: outcome.failed,
      message: outcome.message
    }
  })

  handle('market:refresh-fx', async () => {
    requireAuth(session)
    await refreshFxOnly(store)
    broadcastState()
    return currentPublicState(store, session)
  })

  // ---------- plans ----------
  handle('plans:upsert', async (_event, input: PlanUpsertInput) => {
    requireUnlocked(session)
    if (!input || typeof input !== 'object') throw new Error(t("计划参数无效"))
    const title = cleanText(input.title, 80)
    if (!title) throw new Error(t("请填写计划标题"))
    if (!['long', 'daily'].includes(input.kind)) throw new Error(t("计划类型无效"))
    if (!isValidDateStr(input.startDate))
      throw new Error(t("开始日期格式应为 YYYY-MM-DD"))
    if (input.endDate && !isValidDateStr(input.endDate))
      throw new Error(t("结束日期格式无效"))
    if (input.endDate && input.endDate < input.startDate)
      throw new Error(t("结束日期不能早于开始日期"))
    const frequency = { ...input.frequency }
    if (!['once', 'daily', 'weekly', 'interval'].includes(frequency.type)) {
      throw new Error(t("请选择执行频次"))
    }
    if (frequency.type === 'weekly') {
      const weekdays = Array.from(
        new Set(
          (frequency.weekdays || []).map((day) => Math.round(Number(day)))
        )
      ).filter((day) => day >= 1 && day <= 7)
      if (!weekdays.length) throw new Error(t("每周计划请至少选择一个星期"))
      frequency.weekdays = weekdays.sort((a, b) => a - b)
    }
    if (frequency.type === 'interval') {
      frequency.intervalDays = Math.max(
        1,
        Math.round(validNumber(frequency.intervalDays, 1, 365))
      )
    }
    await store.mutate((draft) => {
      const existing = input.id
        ? draft.plans.find((item) => item.id === input.id)
        : undefined
      if (input.id && !existing) throw new Error(t("计划已被删除，请刷新后重试"))
      const plan: Plan = {
        id: existing?.id || randomId('plan-'),
        kind: input.kind,
        title,
        description: cleanText(input.description, 500) || undefined,
        project: cleanText(input.project, 50) || undefined,
        startDate: input.startDate,
        endDate: input.endDate || undefined,
        frequency,
        priority:
          input.priority === 'low' ||
          input.priority === 'high' ||
          input.priority === 'normal'
            ? input.priority
            : existing?.priority || 'normal',
        healthFollowUp: input.healthFollowUp === 'auto' ? undefined
          : input.healthFollowUp === 'visit' || input.healthFollowUp === 'exam' || input.healthFollowUp === 'none'
          ? input.healthFollowUp : existing?.healthFollowUp,
        cancelledFrom: existing?.cancelledFrom,
        createdAt: existing?.createdAt || new Date().toISOString(),
        archived: existing?.archived || false,
        aiWork: existing?.aiWork
      }
      if (input.aiWork === null) delete plan.aiWork
      else if (input.aiWork !== undefined) plan.aiWork = authorizeAiWork(draft, plan, input.aiWork, requireAuth(session))
      const index = draft.plans.findIndex((item) => item.id === plan.id)
      if (index >= 0) draft.plans[index] = plan
      else draft.plans.push(plan)
    })
    broadcastState()
    return currentPublicState(store, session)
  })

  handle('plans:remove', async (_event, id: string) => {
    requireAuth(session)
    await store.mutate((draft) => {
      draft.plans = draft.plans.filter((item) => item.id !== id)
      draft.checkins = draft.checkins.filter((item) => item.planId !== id)
      draft.notifications = draft.notifications.filter((item) => item.kind !== 'health' || item.planId !== id)
    })
    aiWork.onPlanRemoved(id)
    broadcastState()
    return currentPublicState(store, session)
  })

  handle(
    'plans:toggle-checkin',
    async (_event, planId: string, date: string, done: boolean) => {
      requireAuth(session)
      const state = store.get()
      const plan = state.plans.find((item) => item.id === planId)
      if (!plan) throw new Error(t("计划不存在"))
      if (!isValidDateStr(date)) throw new Error(t("日期格式无效"))
      const today = localDateKey()
      if (date > today) throw new Error(t("不能提前打卡"))
      if (!occursOn(plan, date) && !store.get().checkins.some((item) => item.planId === planId && item.date === date)) throw new Error(t("该日期不在此计划的执行范围内"))
      await store.mutate((draft) => {
        const target = draft.plans.find((item) => item.id === planId)
        if (!target) throw new Error(t("计划不存在"))
        applyOccurrenceStatus(draft, target, date, done ? 'done' : 'pending')
      })
      broadcastState()
      return currentPublicState(store, session)
    }
  )

  handle(
    'plans:update-occurrence',
    async (_event, input: OccurrenceUpdateInput) => {
      requireAuth(session)
      if (!input || typeof input !== 'object') throw new Error(t("计划参数无效"))
      const planId = cleanText(input.planId, 80)
      const date = cleanText(input.date, 10)
      const status = input.status
      if (
        !['pending', 'done', 'skipped', 'cancelled', 'postponed'].includes(
          status
        )
      ) {
        throw new Error(t("计划状态无效"))
      }
      if (!isValidDateStr(date)) throw new Error(t("日期格式无效"))
      const today = localDateKey()
      if (date > today) throw new Error(t("不能提前操作未来计划"))
      const plan = store.get().plans.find((item) => item.id === planId)
      if (!plan) throw new Error(t("计划不存在"))
      if (!occursOn(plan, date) && !store.get().checkins.some((item) => item.planId === planId && item.date === date)) throw new Error(t("该日期不在此计划的执行范围内"))
      const note = cleanText(input.note, MAX_PLAN_NOTE_LENGTH) || undefined
      const reason = cleanText(input.reason, 500) || undefined
      let postponedTo = cleanText(input.postponedTo, 10) || undefined
      if (status === 'postponed') {
        if (!postponedTo || !isValidDateStr(postponedTo))
          throw new Error(t("请选择延期日期"))
        if (postponedTo < today) throw new Error(t("延期日期不能早于今天"))
        if (postponedTo === date)
          throw new Error(t("延期日期不能与原计划日期相同"))
      } else {
        postponedTo = undefined
      }
      await store.mutate((draft) => {
        const target = draft.plans.find((item) => item.id === planId)
        if (!target) throw new Error(t("计划不存在"))
        applyOccurrenceStatus(draft, target, date, status, {
          note,
          reason,
          postponedTo
        })
      })
      broadcastState()
      return currentPublicState(store, session)
    }
  )

  handle('plans:save-record', async (_event, input: PlanRecordInput) => {
    requireUnlocked(session)
    await store.mutate((draft) => savePlanRecord(draft, input))
    broadcastState()
    return currentPublicState(store, session)
  })

  handle(
    'plans:update-note',
    async (_event, planIdRaw: string, dateRaw: string, noteRaw: string) => {
      requireAuth(session)
      const planId = cleanText(planIdRaw, 80)
      const date = cleanText(dateRaw, 10)
      if (!isValidDateStr(date)) throw new Error(t("日期格式无效"))
      const note = cleanText(noteRaw, MAX_PLAN_NOTE_LENGTH) || undefined
      await store.mutate((draft) => {
        const record = draft.checkins.find(
          (item) => item.planId === planId && item.date === date
        )
        if (!record || !isDoneRecord(record)) {
          throw new Error(t("只能为已完成的计划填写总结"))
        }
        record.note = note
        record.updatedAt = nextRecordTime(record.updatedAt)
      })
      broadcastState()
      return currentPublicState(store, session)
    }
  )

  handle(
    'plans:stop-future',
    async (_event, planId: string, fromDate?: string) => {
      requireAuth(session)
      const id = cleanText(planId, 80)
      const plan = store.get().plans.find((item) => item.id === id)
      if (!plan) throw new Error(t("计划不存在"))
      const today = localDateKey()
      const from = fromDate ? cleanText(fromDate, 10) : addDays(today, 1)
      if (!isValidDateStr(from)) throw new Error(t("日期格式无效"))
      if (from < today) throw new Error(t("停止日期不能早于今天"))
      await store.mutate((draft) => {
        const target = draft.plans.find((item) => item.id === id)
        if (!target) throw new Error(t("计划不存在"))
        target.cancelledFrom = from
        for (const record of draft.checkins) {
          if (record.planId !== id || record.done) continue
          const affected =
            record.date >= from ||
            (record.postponedTo ? record.postponedTo >= from : false)
          if (!affected) continue
          record.status = 'cancelled'
          record.done = false
          record.reason = t("停止未来重复")
          record.updatedAt = new Date().toISOString()
          delete record.completedAt
          delete record.completedDate
          delete record.postponedTo
        }
      })
      broadcastState()
      return currentPublicState(store, session)
    }
  )

  // ---------- AI ----------
  handle(
    'ai:save-config',
    (_event, update: NonNullable<SettingsUpdate['ai']>) =>
      applySettingsUpdate({ ai: update })
  )

  handle('ai:test', async () => {
    requireAuth(session)
    return ai.test(store.getSettings())
  })

  handle('ai:list-models', async () => {
    requireAuth(session)
    return ai.listModels(store.getSettings())
  })

  handle('ai:diagnostics', () => {
    requireAuth(session)
    return ai.getDiagnostics()
  })

  handle('work:save-connection', async (_event, input: AiWorkConnectionInput) => {
    await aiWork.saveConnection(input)
    return currentPublicState(store, session)
  })
  handle('work:test-connection', async (_event, id: string) => {
    await aiWork.testConnection(id)
    return currentPublicState(store, session)
  })
  handle('work:remove-connection', async (_event, id: string) => {
    await aiWork.removeConnection(id)
    return currentPublicState(store, session)
  })
  handle('work:choose-path', async (_event, kind: 'executable' | 'workspace') => {
    const username = requireAuth(session)
    requireUnlocked(session)
    if (kind !== 'workspace' && kind !== 'executable') throw new Error(t('AI 工作参数无效'))
    const result = await dialog.showOpenDialog(kind === 'workspace' ? { properties: ['openDirectory'] } : {
      properties: ['openFile'], filters: [{ name: t('Agent 程序'), extensions: ['exe', 'js', 'mjs', 'cjs'] }]
    })
    requireUnlocked(session)
    if (session.username !== username) throw new Error(t('AI 工作授权已变更'))
    return result.canceled ? undefined : result.filePaths[0]
  })
  handle('work:dispatch', async (_event, planId: string, date: string) => {
    await aiWork.dispatch(planId, date)
    return currentPublicState(store, session)
  })
  handle('work:adopt', async (_event, input: AiWorkAdoption) => {
    await aiWork.adopt(input)
    return currentPublicState(store, session)
  })
  handle('work:decide', async (_event, id: string, action: AiWorkDecision, note?: string) => {
    await aiWork.decide(id, action, note)
    return currentPublicState(store, session)
  })
  handle('work:show-artifact', async (_event, id: string, path: string) => {
    const target = await aiWork.artifactTarget(id, path)
    if ('url' in target) await shell.openExternal(target.url)
    else shell.showItemInFolder(target.path)
  })

  approvedHandlers.set('ai:plan-occurrence', (_event, input: unknown) =>
    store.mutate((draft) => applyApprovedPlanCommand(draft, input)))
  approvedHandlers.set('ai:export-report', async (_event, options: ReportOptions, verify: () => void) => {
    const preview = await reports.prepare(options)
    if (!preview.ok || !preview.token) throw new Error(preview.error || t('无法生成报表'))
    try {
      return await reports.save(preview.token, verify)
    } finally {
      reports.discard(preview.token)
    }
  })

  handle('ai:set-record-lock', async (_event, key: string, locked: boolean) => {
    requireUnlocked(session)
    if (typeof key !== 'string' || key.length > 200 || typeof locked !== 'boolean') throw new Error(t('AI 操作参数无效'))
    await store.mutate((draft) => {
      requireUnlocked(session)
      setAiRecordLock(draft, key, locked)
    })
    broadcastState()
    return currentPublicState(store, session)
  })

  handle('ai:resolve-action', async (event, id: string, approve: boolean) => {
    requireUnlocked(session)
    const username = requireAuth(session)
    if (typeof id !== 'string' || id.length > 80 || typeof approve !== 'boolean') throw new Error(t('AI 操作参数无效'))
    if (resolvingApprovals.has(id)) throw new Error(t('操作正在处理'))
    resolvingApprovals.add(id)
    try {
      const action = getApproval(store.get(), id)
      if (!approve) {
        await store.mutate((draft) => {
          requireUnlocked(session)
          getApproval(draft, id).status = 'rejected'
        })
      } else {
        let executed = false
        let version = action.fingerprint
        const verify = (state = store.get()): void => {
          requireUnlocked(session)
          if (session.username !== username) throw new Error(t('AI 操作授权已变更，请重新提议'))
          validateApproval(state, getApproval(state, id, executed), version)
        }
        let outcome: string | undefined
        let failure: string | undefined
        try {
          verify()
          const call = approvedCall(store.get(), action)
          const handler = approvedHandlers.get(call.channel)
          if (!handler) throw new Error(t('AI 操作类型无效'))
          const result = await store.withMutationGuard((draft) => {
            verify(draft)
            const locks = snapshotLockedRecords(draft)
            return () => {
              checkUnchangedLocks(draft, locks)
              getApproval(draft, id, executed).status = 'done'
              executed = true
              version = approvalVersion(draft, action)
            }
          }, async () => handler(event, ...call.args, ...(call.channel === 'ai:export-report' ? [verify] : [])))
          if (typeof result === 'string') outcome = result
          else if (Array.isArray(result)) outcome = JSON.stringify(result.slice(0, 10), null, 2).slice(0, 4000)
          else if (result && typeof result === 'object' && 'ok' in result && result.ok === false) {
            const reason = 'error' in result && typeof result.error === 'string' ? result.error : t('操作已取消或未完成')
            throw new Error(reason)
          } else if (result && typeof result === 'object') {
            if ('message' in result && typeof result.message === 'string') outcome = result.message
            else if ('path' in result && typeof result.path === 'string') outcome = result.path
          }
        } catch (error) {
          failure = asErrorMessage(error, t('操作失败，请稍后重试'))
        }
        await store.mutate((draft) => {
          const row = draft.aiAutomation?.proposals.find((item) => item.id === id)
          if (!row || !['pending', 'done'].includes(row.status)) return
          row.status = failure && row.status !== 'done' ? 'invalid' : 'done'
          row.outcome = failure || outcome || t('操作已执行')
        })
      }
      broadcastState()
      requireUnlocked(session)
      return currentPublicState(store, session)
    } finally {
      resolvingApprovals.delete(id)
    }
  })

  handle('ai:save-web-search', async (_event, config: WebSearchUpdate) => {
    requireUnlocked(session)
    await store.mutate((draft) => {
      requireUnlocked(session)
      saveSearchConfig(draft.settings.ai, config)
    })
    broadcastState()
    return currentPublicState(store, session)
  })

  handle('ai:test-web-search', async () => {
    requireUnlocked(session)
    const username = session.username
    const settings = store.getSettings().ai
    const profile = currentSearch(settings)
    if (!profile) throw new Error(t('请先保存联网搜索设置'))
    await testWebSearch(settings, profile)
    await store.mutate((draft) => {
      requireUnlocked(session)
      const current = draft.settings.ai
      if (session.username !== username || JSON.stringify(currentSearch(current)) !== JSON.stringify(profile) ||
        current.apiKeyEnc !== settings.apiKeyEnc || current.model !== settings.model || current.baseUrl !== settings.baseUrl) {
        throw new Error(t('搜索设置已变更，请重新测试'))
      }
      setSearchProfile(current, { ...profile, verifiedAt: new Date().toISOString() })
    })
    broadcastState()
    return currentPublicState(store, session)
  })

  handle('ai:choose-attachment', async (event) => {
    requireUnlocked(session)
    const username = requireAuth(session)
    return chatAttachments.choose(event.sender.id, username, () => {
      requireUnlocked(session)
      if (session.username !== username) throw new Error(t('对话附件已失效，请重新选择'))
    })
  })

  handle('ai:remove-attachment', (event, token: string) => {
    requireUnlocked(session)
    chatAttachments.remove(event.sender.id, token)
  })

  handle('ai:open-source', async (_event, input: string) => {
    requireUnlocked(session)
    const url = new URL(input)
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) throw new Error(t('搜索来源链接无效'))
    await shell.openExternal(url.href)
  })

  handle('ai:preview-context', (_event, conRaw?: ConKind) => {
    const con = validCon(conRaw)
    requireUnlocked(session)
    const ctx = buildPromptContext(store, session)
    const scope = store.get().settings.ai.dataScope
    const system = buildChatSystemMessage(ctx, con)
    const controls = [replyActionPrompt({ plans: canControlPlans(ctx.settings, con), motions: pet.motionCues() }), actionsPrompt(store.get(), con)].filter(Boolean).join('\n\n')
    const messages = [
      { ...system, content: [system.content, controls].filter(Boolean).join('\n\n') },
      ...memoryMessages(store.get(), con)
    ]
    const chat = store
      .get()
      .chat.filter(
        (item) =>
          (item.con || 'economy') === con &&
          item.contextKey === chatContextKey(store.get(), con)
      )
    const historyCount = scope.history ? Math.min(12, chat.length) : 0
    const warnings: string[] = []
    if (!store.get().settings.ai.apiKeyEnc) warnings.push(t("尚未配置 API Key"))
    if (!store.get().settings.ai.consentAt)
      warnings.push(t("尚未确认数据范围，AI 调用会被阻止"))
    return {
      systemPrompt: messages.map((item) => item.content).join('\n\n'),
      scope,
      historyCount,
      warnings
    }
  })

  handle('ai:clear-memory', async (_event, conRaw: ConKind) => {
    requireUnlocked(session)
    const con = validCon(conRaw)
    memoryJobs.get(con)?.abort()
    await store.mutate((draft) => {
      draft.aiMemories[con] = { summary: '', pending: [] }
    })
    broadcastState()
    return currentPublicState(store, session)
  })

  handle('ai:summarize-memory', async (_event, conRaw: ConKind) => {
    requireUnlocked(session)
    const result = await summarizeMemory(validCon(conRaw), true)
    return { ...result, state: currentPublicState(store, session) }
  })

  handle('ai:send', async (event, textRaw: string, conRaw?: ConKind, options?: ChatOptions) => {
    const con = validCon(conRaw)
    if (activeChats.size)
      return { error: t("已有对话正在生成，请等待或停止后再试") }
    const username = requireAuth(session)
    requireUnlocked(session)
    const text = typeof textRaw === 'string' ? textRaw.trim() : ''
    if (!text) return { error: t("请输入问题") }
    if (text.length > CHAT_INPUT_CHARS) return { error: t('对话消息最多 4000 个字符') }
    const state = store.get()
    if (!state.settings.ai.apiKeyEnc) {
      return { error: t("请先在设置中配置 AI API Key") }
    }
    if (!state.settings.ai.consentAt) {
      return { error: t("请先在设置中确认 AI 发送的数据范围") }
    }
    let symptom: import('../shared/healthTypes').HealthRecord | undefined
    if (options?.healthRecordId !== undefined) {
      if (con !== 'health' || !state.settings.ai.dataScope.health || !state.settings.ai.memory.dataAccess.health.health) {
        return { error: t('请在隐私设置中授权 AI 读取健康数据') }
      }
      symptom = state.health.records.find(({ id, kind }) => id === options.healthRecordId && kind === 'symptom')
      if (!symptom) return { error: t('身体异常记录已变更，请重新打开') }
    }
    const searchProfile = searchForTurn(state.settings.ai, options?.webSearch)
    const attachment = chatAttachments.get(event.sender.id, username, options?.attachment)
    const userMessage = {
      id: randomId('chat-'),
      role: 'user' as const,
      con,
      contextKey: chatContextKey(state, con),
      healthRecordId: symptom?.id,
      content: text,
      attachmentName: attachment?.name,
      createdAt: new Date().toISOString()
    }
    const requestId = randomId('ai-')
    const controller = new AbortController()
    activeChats.set(requestId, { controller, senderId: event.sender.id })
    try {
      await store.mutate((draft) => {
        if (controller.signal.aborted) throw new Error(t("对话已取消"))
        draft.chat.push(userMessage)
        trimConChat(draft, con)
      })
    } catch (error) {
      activeChats.delete(requestId)
      throw error
    }
    if (attachment) chatAttachments.remove(event.sender.id, attachment.token)
    broadcastState()

    const ctx = buildPromptContext(store, session)
    const chat = store
      .get()
      .chat.filter(
        (item) =>
          (item.con || 'economy') === con &&
          item.contextKey === chatContextKey(store.get(), con) &&
          item.healthRecordId === symptom?.id &&
          (!item.attachmentName || item.id === userMessage.id)
      )
    const scope = store.get().settings.ai.dataScope
    const historyItems = selectChatHistory(chat, scope.history)
    const history = historyItems.map((item) => ({
      role: item.role,
      content: item.content
    }))
    const system = buildChatSystemMessage(ctx, con, symptom)
    const controls = { plans: canControlPlans(ctx.settings, con), motions: pet.motionCues() }
    const actionState = symptom ? { ...state, health: { ...state.health, records: [symptom] } } : state
    const messages = [
      { ...system, content: [system.content, t('优先完整回答核心问题。详细回复请分段，在输出预算内写完步骤和结论。'), replyActionPrompt(controls), actionsPrompt(actionState, con)].filter(Boolean).join('\n\n') },
      ...(symptom ? [] : memoryMessages(store.get(), con)),
      ...history
    ]
    void (async () => {
      try {
        const search = searchProfile
          ? await searchChatTurn(ai, state.settings, searchProfile, text,
            history.slice(0, -1).filter((message) => message.role === 'user').map((message) => message.content), controller.signal)
          : undefined
        const stillActive = (): boolean => {
          if (controller.signal.aborted || session.username !== username || session.locked) return false
          if (!symptom) return true
          const current = store.get()
          return Boolean(current.settings.ai.consentAt && current.settings.ai.dataScope.health &&
            current.settings.ai.memory.dataAccess.health.health && current.health.records.some((record) =>
              record.id === symptom.id && record.updatedAt === symptom.updatedAt))
        }
        if (!stillActive()) throw new Error(t('对话已停止'))
        const reply = await ai.stream(
          state.settings,
          addTurnMaterial(messages, search, attachment),
          (delta) => {
            if (!event.sender.isDestroyed()) {
              event.sender.send('ai:chunk', { requestId, delta })
            }
          },
          {
            signal: controller.signal,
            kind: 'chat',
            maxTokens: CHAT_REPLY_TOKENS,
            requestId,
            onReplace: (text) => {
              if (!event.sender.isDestroyed()) {
                event.sender.send('ai:chunk', {
                  requestId,
                  delta: text,
                  replace: true
                })
              }
            }
          }
        )
        if (!stillActive())
          throw new Error(t("对话已停止"))
        const incomplete = ai.wasLastStreamIncomplete()
        let result: { content: string; motion?: string } = { content: reply }
        await store.mutate((draft) => {
          if (!stillActive()) throw new Error(t("对话已停止"))
          if (!incomplete) {
            const motionCues = pet.motionCues()
            result = applyReplyActions(draft, reply, {
              plans: controls.plans && canControlPlans(draft.settings, con) && chatContextKey(draft, con) === userMessage.contextKey,
              motions: JSON.stringify(controls.motions) === JSON.stringify(motionCues) ? motionCues : undefined,
              automation: { before: state, con, request: text, direct: state.settings.ai.directPlanActions === true && !search && !attachment }
            }, ctx.date)
          }
          const replyMessage = {
            id: randomId('chat-'),
            role: 'assistant' as const,
            con,
            contextKey: userMessage.contextKey,
            healthRecordId: symptom?.id,
            content: result.content,
            createdAt: new Date().toISOString(),
            attachmentName: attachment?.name,
            sources: search?.sources,
            searchedAt: search?.searchedAt,
            truncated: incomplete || undefined
          }
          draft.chat.push(replyMessage)
          if (!attachment && !symptom) rememberExchange(draft, con, userMessage, replyMessage)
          trimConChat(draft, con)
        })
        if (!stillActive()) throw new Error(t("对话已停止"))
        if (result.motion) pet.playKeywordMotion(result.motion)
        broadcastState()
        void summarizeMemory(con, false)
        if (!event.sender.isDestroyed()) {
          event.sender.send('ai:done', {
            requestId,
            text: result.content,
            state: currentPublicState(store, session)
          })
        }
      } catch (error) {
        const diagnostic = ai.latestDiagnostic()
        console.warn('[ai] request failed', diagnostic)
        if (!event.sender.isDestroyed()) {
          event.sender.send('ai:error', {
            requestId,
            error: asErrorMessage(error, t("AI 请求失败")),
            diagnostic
          })
        }
      } finally {
        activeChats.delete(requestId)
      }
    })()

    return { requestId }
  })

  handle('ai:abort', (_event, requestId: string) => {
    const request = activeChats.get(requestId)
    if (request) {
      request.controller.abort()
      activeChats.delete(requestId)
    }
  })

  // ---------- pet ----------
  handle('pet:runtime', () => pet.runtime())
  handle('pet:chat-preview', () => { requireUnlocked(session); return petChat.preview() })
  handle('pet:chat-send', async (event, text: string, options?: ChatOptions) => {
    requireUnlocked(session)
    const attachment = chatAttachments.get(event.sender.id, requireAuth(session), options?.attachment)
    const result = await petChat.send(text, options?.webSearch, attachment)
    if (result.ok) {
      if (attachment) chatAttachments.remove(event.sender.id, attachment.token)
      broadcastState()
    }
    return result
  })
  handle('pet:chat-cancel', () => { requireUnlocked(session); petChat.cancel(true) })
  handle('pet:chat-clear', async () => { requireUnlocked(session); await petChat.clear(); broadcastState() })
  handle('pet:context', () => {
    requireUnlocked(session)
    return pet.context()
  })
  handle('pet:update', async (_event, update: Partial<PetSettings>) => {
    requireUnlocked(session)
    return applySettingsUpdate({ pet: update })
  })
  handle('pet:action', async (_event, action: PetAction) => {
    requireUnlocked(session)
    if (!action || typeof action !== 'object' || typeof action.kind !== 'string') throw new Error(t('桌宠操作无效'))
    await pet.handleAction(action)
  })
  handle('pet:clear-bubble', () => {
    pet.clearBubble()
  })
  handle('pet:choose-image', async () => {
    requireUnlocked(session)
    const result = await pet.chooseImage()
    if (result.ok) broadcastState()
    return result
  })
  handle('pet:choose-motion', async (_event, target: PetMotionTarget) => {
    requireUnlocked(session)
    const result = await pet.chooseMotion(target)
    if (result.ok) broadcastState()
    return result
  })
  handle('pet:choose-edge-image', async (_event, source: PetEdgeSource) => {
    requireUnlocked(session)
    const result = await pet.chooseEdgeImage(source)
    if (result.ok) broadcastState()
    return result
  })
  handle('pet:edge-preview', async (_event, source: PetEdgeSource) => {
    requireUnlocked(session)
    return pet.edgePreview(source)
  })
  handle('pet:update-edge', async (_event, update: PetEdgeUpdate) => {
    requireUnlocked(session)
    await pet.updateEdge(update)
    broadcastState()
    return currentPublicState(store, session)
  })
  handle('pet:install-samples', async () => {
    requireUnlocked(session)
    await pet.installSamples()
    broadcastState()
    return currentPublicState(store, session)
  })
  handle('pet:update-motions', async (_event, update: PetMotionUpdate) => {
    requireUnlocked(session)
    await pet.updateMotions(update)
    return currentPublicState(store, session)
  })
  handle('pet:context-menu', () => pet.contextMenu())
  handle('pet:drag-start', () => pet.dragStart())
  handle('pet:drag-end', () => pet.dragEnd())
  handle('pet:set-ignore', (_event, ignore: boolean) =>
    pet.setIgnore(Boolean(ignore))
  )
  handle('pet:hide', async () => {
    requireAuth(session)
    await store.mutate((draft) => {
      draft.settings.pet.enabled = false
    })
    pet.hide()
    broadcastState()
  })
  handle('pet:show', async () => {
    requireAuth(session)
    await store.mutate((draft) => {
      draft.settings.pet.enabled = true
    })
    pet.show()
    broadcastState()
  })

  ipcMain.on('pet:drag-move', (event) => {
    if (!isTrustedSender(event as unknown as IpcMainInvokeEvent)) return
    pet.dragMove()
  })

  // ---------- app ----------
  handle('app:version', () => APP_VERSION)
  handle('app:language', () => store.get().settings.language)
  handle('app:open-data-folder', () => shell.openPath(userDataDir()))
  handle('app:quit', () => {
    quitApp()
  })
  handle('app:open-main', () => {
    if (session.username && !session.locked) {
      navigateMain({ page: associatedPetCon(store.get().settings.pet) })
    } else {
      showMain()
    }
  })
  handle('app:navigate', async (_event, payload: NavigatePayload) => {
    if (
      !payload ||
      ![...CON_KINDS, 'settings'].includes(payload.page)
    ) {
      throw new Error(t("页面参数无效"))
    }
    if (payload.page !== 'settings') {
      await pet.setActiveMode(payload.page === 'plans' ? 'plan' : payload.page)
    }
    navigateMain(payload)
  })

  handle('app:seed-demo-snapshots', async () => {
    requireAuth(session)
    if (app.isPackaged) throw new Error(t("演示数据仅开发模式可用"))
    const state = store.get()
    if (!state.assets.length) throw new Error(t("请先添加至少一项资产"))
    const typeTotals = { savings: 0, realestate: 0, investment: 0 }
    for (const asset of state.assets) typeTotals[asset.type] += asset.amountCNY
    await store.mutate((draft) => {
      for (let offset = 14; offset >= 1; offset -= 1) {
        const date = localDateKey(new Date(Date.now() - offset * 86_400_000))
        const savingsFactor = 1 + Math.sin(offset * 0.7) * 0.002
        const investmentFactor =
          1 + Math.sin(offset * 1.3) * 0.035 + ((offset % 4) - 2) * 0.002
        const byType = {
          savings: Math.round(typeTotals.savings * savingsFactor * 100) / 100,
          realestate: typeTotals.realestate,
          investment:
            Math.round(typeTotals.investment * investmentFactor * 100) / 100
        }
        const byAsset: Record<string, number> = {}
        for (const asset of draft.assets) {
          const factor =
            asset.type === 'investment'
              ? investmentFactor
              : asset.type === 'savings'
                ? savingsFactor
                : 1
          byAsset[asset.id] = Math.round(asset.amountCNY * factor * 100) / 100
        }
        const snapshot = {
          date,
          totalCNY:
            Math.round(
              (byType.savings + byType.realestate + byType.investment) * 100
            ) / 100,
          byTypeCNY: byType,
          byAssetCNY: byAsset,
          createdAt: new Date().toISOString()
        }
        const index = draft.snapshots.findIndex((item) => item.date === date)
        if (index >= 0) draft.snapshots[index] = snapshot
        else draft.snapshots.push(snapshot)
      }
      draft.snapshots.sort((a, b) => a.date.localeCompare(b.date))
    })
    broadcastState()
    return currentPublicState(store, session)
  })

  handle('app:export-data', async () => {
    requireUnlocked(session)
    try {
      const payload = {
        schemaVersion: SCHEMA_VERSION,
        exportedAt: new Date().toISOString(),
        app: 'ConTeam',
        version: APP_VERSION,
        data: sanitizeStateForBackup(store.get())
      }
      const result = await dialog.showSaveDialog({
        title: t("导出 ConTeam 数据"),
        defaultPath: join(
          app.getPath('documents'),
          `ConTeam-backup-${localDateKey()}.json`
        ),
        filters: [{ name: 'JSON', extensions: ['json'] }]
      })
      if (result.canceled || !result.filePath) return { ok: false }
      await writeFile(result.filePath, JSON.stringify(payload, null, 2), 'utf8')
      return { ok: true, path: result.filePath }
    } catch (error) {
      return { ok: false, error: asErrorMessage(error) }
    }
  })

  handle('app:import-data', async () => {
    requireUnlocked(session)
    try {
      const result = await dialog.showOpenDialog({
        title: t("导入 ConTeam 数据"),
        properties: ['openFile'],
        filters: [{ name: 'JSON', extensions: ['json'] }]
      })
      if (result.canceled || !result.filePaths[0]) return { ok: false }
      const raw = JSON.parse(
        await readFile(result.filePaths[0], 'utf8')
      ) as Record<string, unknown>
      const data = (raw.data || raw) as Record<string, unknown>
      if (!data || typeof data !== 'object')
        throw new Error(t("备份文件格式不正确"))
      const current = store.get()
      const currentKey = current.settings.ai.apiKeyEnc
      const currentImage = current.settings.pet.customImage
      if (existsSync(paths.data())) {
        await copyFile(
          paths.data(),
          join(userDataDir(), `data.before-import-${Date.now()}.json`)
        )
      }
      const importedVersion = Number(
        raw.schemaVersion || data.schemaVersion || 1
      )
      if (
        !Number.isInteger(importedVersion) ||
        importedVersion > SCHEMA_VERSION
      )
        throw new Error(t("备份数据版本不受当前应用支持"))
      for (const controller of memoryJobs.values()) controller.abort()
      for (const request of activeChats.values()) request.controller.abort()
      stopHealthWork()
      stopAnalyses()
      reports.clear()
      petChat.cancel(); pet.clearBubble()
      aiWork.interrupt()
      const imported = data as unknown as Partial<AppState>
      const importedAi = imported.settings?.ai
      const importedSettings: Settings = {
        ...current.settings,
        ...(imported.settings || {}),
        fx: {
          ...current.settings.fx,
          ...(imported.settings?.fx || {}),
          rates: {
            ...current.settings.fx.rates,
            ...(imported.settings?.fx?.rates || {})
          }
        },
        ai: {
          ...current.settings.ai,
          ...(importedAi || {}),
          apiKeyEnc: currentKey,
          directPlanActions: false,
          webSearchProfiles: Object.fromEntries(Object.entries(importedAi?.webSearchProfiles || {}).map(([key, profile]) => [
            key, { ...profile, keyEnc: undefined, verifiedAt: undefined, defaultOn: false }
          ]))
        },
        pet: {
          ...current.settings.pet,
          ...(imported.settings?.pet || {})
        },
        reminders: {
          ...current.settings.reminders,
          ...(imported.settings?.reminders || {})
        },
        wearable: normalizeWearable({
          source: imported.settings?.wearable?.source || 'https',
          endpoint: imported.settings?.wearable?.endpoint || '',
          enabled: false,
          oura: imported.settings?.wearable?.oura ? {
            clientId: imported.settings.wearable.oura.clientId,
            redirectUri: imported.settings.wearable.oura.redirectUri
          } : undefined
        })
      }
      if (!importedSettings.ai.apiKeyEnc && currentKey) {
        importedSettings.ai.apiKeyEnc = currentKey
      }
      if (
        !importedSettings.pet.customImage ||
        !existsSync(importedSettings.pet.customImage)
      ) {
        if (currentImage) {
          importedSettings.pet.customImage = currentImage
        } else {
          delete importedSettings.pet.customImage
          if (importedSettings.pet.builtinId === 'custom') {
            importedSettings.pet.builtinId = 'blue'
          }
        }
      }
      await store.replaceAll({
        settings: importedSettings,
        assets: (imported.assets || []) as Asset[],
        transactions: (imported.transactions || []) as AppState['transactions'],
        snapshots: (imported.snapshots || []) as AppState['snapshots'],
        plans: (imported.plans || []) as Plan[],
        checkins: (imported.checkins || []) as AppState['checkins'],
        analyses: (imported.analyses || []) as AppState['analyses'],
        chat: (imported.chat || []) as AppState['chat'],
        petChat: imported.petChat || [],
        chatArchives: (imported.chatArchives || []) as AppState['chatArchives'],
        aiMemories: imported.aiMemories || emptyMemories(),
        aiAutomation: imported.aiAutomation ? { locks: imported.aiAutomation.locks, proposals: [] } : undefined,
        aiWork: sanitizeImportedAiWork(imported.aiWork),
        diet: imported.diet || { recipes: [], beacons: [], revisions: [] },
        health: normalizeHealth(imported.health),
        notifications: (imported.notifications ||
          []) as AppState['notifications'],
        reminderLog: (imported.reminderLog || []) as AppState['reminderLog']
      })
      await store.mutate((draft) => syncPortfolio(draft))
      await pet.applySettings()
      broadcastState()
      return { ok: true, state: currentPublicState(store, session) }
    } catch (error) {
      return { ok: false, error: asErrorMessage(error) }
    }
  })

  // ---------- reminders test ----------
  handle('scheduler:test-daily', () => scheduler.testDaily())
  handle('scheduler:test-periodic', () => scheduler.testPeriodic())

  // ---------- notifications / reminders ----------
  handle(
    'notifications:mark-read',
    async (_event, ids?: string[], all?: boolean) => {
      requireAuth(session)
      await store.mutate((draft) => {
        markNotificationsRead(
          draft,
          Array.isArray(ids) ? ids : undefined,
          Boolean(all)
        )
      })
      broadcastState()
      return currentPublicState(store, session)
    }
  )

  handle('notifications:clear', async () => {
    requireAuth(session)
    await store.mutate((draft) => {
      clearNotifications(draft)
    })
    broadcastState()
    return currentPublicState(store, session)
  })

  handle('reminders:snooze', async (_event, minutes?: number) => {
    requireAuth(session)
    const safeMinutes = Number.isFinite(minutes)
      ? Math.max(1, Math.min(120, Number(minutes)))
      : 15
    await scheduler.snooze(safeMinutes)
  })

  handle('reminders:mute-today', async () => {
    requireAuth(session)
    await scheduler.muteToday()
  })

  handle('reminders:unmute-today', async () => {
    requireAuth(session)
    await scheduler.unmuteToday()
  })

  // ---------- backups ----------
  handle('backups:list', async () => {
    requireAuth(session)
    return backups.list()
  })

  handle('backups:create', async () => {
    requireUnlocked(session)
    await backups.createNow()
    return backups.list()
  })

  handle('backups:restore', async (_event, name: string) => {
    requireUnlocked(session)
    try {
      for (const controller of memoryJobs.values()) controller.abort()
      for (const request of activeChats.values()) request.controller.abort()
      aiWork.interrupt()
      stopHealthWork()
      stopAnalyses()
      reports.clear()
      petChat.cancel(); pet.clearBubble()
      await backups.restore(cleanText(name, 80))
      await pet.applySettings()
      broadcastState()
      return { ok: true, state: currentPublicState(store, session) }
    } catch (error) {
      return { ok: false, error: asErrorMessage(error) }
    }
  })

  // ---------- reports ----------
  handle('report:prepare', async (_event, options: ReportOptions) => {
    requireUnlocked(session)
    return reports.prepare(options)
  })

  handle('report:save', async (_event, token: string) => {
    requireUnlocked(session)
    return reports.save(cleanText(token, 80))
  })

  handle('report:discard', (_event, token: string) => {
    requireAuth(session)
    reports.discard(cleanText(token, 80))
  })

  return {
    broadcastState, broadcastAuth, lockForSystem: lockSession, onStateSaved: () => petChat.settingsChanged(),
    startAiWork: () => aiWork.start(), stopAiWork: () => aiWork.stop()
  }
}
