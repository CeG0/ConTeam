import { normalizePetChat, PET_NAME_LIMIT, PET_PROMPT_LIMIT } from '../shared/petChat'
import { t } from "../shared/i18n"
import { copyFile, rename } from 'node:fs/promises'
import { AsyncLocalStorage } from 'node:async_hooks'
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type {
  AppState,
  ChatArchive,
  ChatMessage,
  Checkin,
  PersistedData,
  Plan,
  Settings
} from '../shared/types'
import { defaultState, defaultSettings, SCHEMA_VERSION } from './defaults'
import { ensureDataDirs, paths } from './paths'
import { getDateTimeStamp } from './date'
import { readJsonFile, writeJsonAtomic } from './util'
import { migratePersistedData } from './migrations'
import { CON_KINDS, normalizeMemories, normalizeMemorySettings } from '../shared/memory'
import { normalizeDiet } from '../shared/diet'
import { coveragePrivacyScope, normalizeHealth, normalizeWearable } from '../shared/health'
import { normalizeLanguage, setLanguage } from '../shared/i18n'
import { PRIVACY_SETTINGS } from '../shared/types'
import { normalizePetMotions } from '../shared/petMotions'
import { normalizePetEdge } from '../shared/petEdge'
import { normalizeSearchProfiles } from './aiWebSearch'
import { normalizeAutomation } from './aiActions'
import { normalizeAiWork } from './aiWorkState'

function mergeSettings(
  base: Settings,
  raw: Partial<Settings> | undefined
): Settings {
  if (!raw || typeof raw !== 'object') return base
  const merged: Settings = {
    ...base,
    ...raw,
    fx: {
      ...base.fx,
      ...(raw.fx || {}),
      rates: { ...base.fx.rates, ...(raw.fx?.rates || {}) }
    },
    ai: {
      ...base.ai,
      ...(raw.ai || {}),
      dataScope: {
        ...base.ai.dataScope,
        ...(raw.ai?.dataScope || {})
      }
    },
    pet: { ...base.pet, ...(raw.pet || {}) },
    reminders: { ...base.reminders, ...(raw.reminders || {}) },
    privacy: { ...base.privacy, ...(raw.privacy || {}) },
    wearable: normalizeWearable(raw.wearable)
  }
  merged.pet.name = typeof merged.pet.name === 'string' ? merged.pet.name.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, PET_NAME_LIMIT) : ''
  merged.pet.systemPrompt = typeof merged.pet.systemPrompt === 'string' ? merged.pet.systemPrompt.trim().slice(0, PET_PROMPT_LIMIT) : ''
  merged.pet.shareContext = merged.pet.shareContext === true
  merged.pet.motions = normalizePetMotions(raw.pet?.motions)
  merged.pet.edge = normalizePetEdge(raw.pet?.edge)
  merged.version = SCHEMA_VERSION
  merged.language = normalizeLanguage(raw.language)
  if (merged.displayCurrency === 'CUSTOM' && !merged.customCurrency) {
    merged.displayCurrency = 'USD'
  }
  if (
    !['USD', 'CNY', 'GBP', 'HKD', 'EUR', 'CUSTOM'].includes(
      merged.displayCurrency
    )
  ) {
    merged.displayCurrency = 'USD'
  }
  if (!['sm', 'md', 'lg'].includes(merged.pet.size)) merged.pet.size = 'md'
  if (!['auto', 'economy', 'plan'].includes(merged.pet.mode))
    merged.pet.mode = 'auto'
  if (!['economy', 'plan', 'diet', 'health'].includes(merged.pet.activeMode))
    merged.pet.activeMode = 'economy'
  if (
    merged.customCurrency &&
    (!merged.customCurrency.code || !(merged.customCurrency.rateCNY > 0))
  ) {
    merged.customCurrency = undefined
    if (merged.displayCurrency === 'CUSTOM') merged.displayCurrency = 'USD'
  }
  merged.reminders.minGapMinutes = Math.max(
    15,
    Number(merged.reminders.minGapMinutes) || 60
  )
  merged.reminders.maxPerTaskPerDay = Math.min(
    10,
    Math.max(1, Math.round(Number(merged.reminders.maxPerTaskPerDay) || 2))
  )
  // Keep existing AI content hidden when upgrading a profile that used the old global switch.
  const legacyHideAmounts = Boolean(raw.privacy?.hideAmounts)
  merged.privacy.hideAiChat = raw.privacy?.hideAiChat ?? legacyHideAmounts
  merged.privacy.hideAiAnalysis = raw.privacy?.hideAiAnalysis ?? legacyHideAmounts
  for (const key of PRIVACY_SETTINGS) merged.privacy[key] = Boolean(merged.privacy[key])
  merged.privacyHidden = {}
  for (const key of PRIVACY_SETTINGS) {
    const scopes = raw.privacyHidden?.[key]
    if (Array.isArray(scopes)) {
      merged.privacyHidden[key] = [...new Set(scopes.filter((id) => typeof id === 'string' && id.length > 0 && id.length <= 240))]
    }
  }
  merged.ai.directPlanActions = merged.ai.directPlanActions === true
  merged.ai.webSearchProfiles = normalizeSearchProfiles(raw.ai?.webSearchProfiles)
  for (const key of [
    'notes',
    'transactions',
    'snapshots',
    'planTitles',
    'history',
    'health'
  ] as const) {
    merged.ai.dataScope[key] = Boolean(merged.ai.dataScope[key])
  }
  // Upgraded profiles without an explicit history key keep the old private default.
  if (raw?.ai?.dataScope && raw.ai.dataScope.history === undefined) {
    merged.ai.dataScope.history = false
  }
  if (merged.ai.thinkingMode !== 'auto') merged.ai.thinkingMode = 'disabled'
  merged.ai.memory = normalizeMemorySettings(raw.ai?.memory)
  return merged
}

function normalizePlans(raw: Plan[] | undefined): Plan[] {
  if (!Array.isArray(raw)) return []
  return raw
    .filter((plan) => plan && plan.id)
    .map((plan) => ({
      ...plan,
      priority: plan.priority || 'normal'
    }))
}

function normalizeCheckins(raw: Checkin[] | undefined): Checkin[] {
  if (!Array.isArray(raw)) return []
  return raw.filter((item) => item && item.id && item.planId && item.date)
}

function normalizeChatMessages(raw: unknown): ChatMessage[] {
  if (!Array.isArray(raw)) return []
  return raw
    .filter(
      (item): item is ChatMessage =>
        Boolean(item) &&
        typeof item === 'object' &&
        typeof (item as ChatMessage).id === 'string' &&
        ((item as ChatMessage).role === 'user' ||
          (item as ChatMessage).role === 'assistant') &&
        typeof (item as ChatMessage).content === 'string'
    )
    .slice(-600)
    .map((item) => ({
      ...item,
      con: item.con && CON_KINDS.includes(item.con)
        ? item.con
        : 'economy'
    }))
}

function normalizeChatArchives(raw: unknown): ChatArchive[] {
  if (!Array.isArray(raw)) return []
  return raw
    .filter(
      (item): item is ChatArchive =>
        Boolean(item) &&
        typeof item === 'object' &&
        typeof (item as ChatArchive).id === 'string' &&
        typeof (item as ChatArchive).title === 'string' &&
        typeof (item as ChatArchive).archivedAt === 'string'
    )
    .map((item) => ({
      ...item,
      messages: normalizeChatMessages(item.messages)
    }))
    .slice(-20)
}

function normalizeState(raw: Partial<PersistedData> | null): AppState {
  const base = defaultState()
  if (!raw || typeof raw !== 'object') return base
  const snapshots = Array.isArray(raw.snapshots)
    ? raw.snapshots
        .filter((item) => item && typeof item.date === 'string')
        .sort((a, b) => a.date.localeCompare(b.date))
    : []
  const dedupedSnapshots = snapshots.filter(
    (item, index) =>
      index === snapshots.length - 1 || item.date !== snapshots[index + 1]?.date
  )
  const settings = mergeSettings(defaultSettings(), raw.settings as Partial<Settings> | undefined)
  const health = normalizeHealth(raw.health)
  if (settings.privacyHidden?.hideHealth) {
    const scopes = new Set(settings.privacyHidden.hideHealth)
    for (const record of health.records) {
      if (record.kind === 'coverage' && scopes.delete('health:record:' + record.id)) {
        scopes.add(coveragePrivacyScope(record.id, 'title'))
        scopes.add(coveragePrivacyScope(record.id, 'content'))
      }
    }
    settings.privacyHidden.hideHealth = [...scopes]
  }
  return {
    settings,
    assets: Array.isArray(raw.assets)
      ? raw.assets.filter((item) => item && item.id)
      : [],
    transactions: Array.isArray(raw.transactions)
      ? raw.transactions.filter((item) => item && item.id)
      : [],
    snapshots: dedupedSnapshots,
    plans: normalizePlans(raw.plans),
    checkins: normalizeCheckins(raw.checkins),
    analyses: Array.isArray(raw.analyses)
      ? raw.analyses.filter((item) => item && item.id)
      : [],
    chat: normalizeChatMessages(raw.chat),
    petChat: normalizePetChat(raw.petChat),
    chatArchives: normalizeChatArchives(raw.chatArchives),
    aiMemories: normalizeMemories(raw.aiMemories),
    aiAutomation: normalizeAutomation(raw.aiAutomation),
    aiWork: normalizeAiWork(raw.aiWork),
    diet: normalizeDiet(raw.diet),
    health,
    notifications: Array.isArray(raw.notifications)
      ? raw.notifications.filter((item) => item && item.id).slice(-200)
      : [],
    reminderLog: Array.isArray(raw.reminderLog)
      ? raw.reminderLog.filter((item) => item && item.id).slice(-500)
      : []
  }
}

export class StoreService {
  private readonly mutationGuard = new AsyncLocalStorage<(draft: AppState) => () => void>()

  withMutationGuard<T>(guard: (draft: AppState) => () => void, operation: () => Promise<T>): Promise<T> {
    return this.mutationGuard.run(guard, operation)
  }
  private state: AppState = defaultState()
  private loaded = false
  private writeChain: Promise<void> = Promise.resolve()
  private mutationChain: Promise<unknown> = Promise.resolve()
  private onSaved: ((state: AppState) => void) | null = null

  setOnSaved(callback: ((state: AppState) => void) | null): void {
    this.onSaved = callback
  }

  async load(): Promise<void> {
    if (this.loaded) return
    await ensureDataDirs()

    let raw: Partial<PersistedData> | null = null
    if (existsSync(paths.data())) {
      raw = await readJsonFile<PersistedData>(paths.data())
      if (!raw) {
        const backup = await readJsonFile<PersistedData>(paths.dataBackup())
        if (backup) {
          raw = backup
        } else {
          const corruptName = join(
            dirname(paths.data()),
            `data.corrupt-${Date.now()}.json`
          )
          try {
            await rename(paths.data(), corruptName)
          } catch {
            // ignore
          }
        }
      }
    }

    if (raw) {
      const version =
        typeof raw.schemaVersion === 'number' ? raw.schemaVersion : 1
      if (version > SCHEMA_VERSION) {
        throw new Error(t("数据版本高于当前应用版本，请升级 ConTeam 后再打开"))
      }
      if (version < SCHEMA_VERSION && existsSync(paths.data())) {
        try {
          await copyFile(
            paths.data(),
            join(paths.backupsDir(), `pre-migration-${getDateTimeStamp()}.json`)
          )
        } catch {
          throw new Error(
            t("升级前数据备份失败，已停止迁移。请检查磁盘空间与数据目录权限后重试。")
          )
        }
      }
    }

    const migrated = migratePersistedData(raw)
    this.state = normalizeState(migrated.data)
    this.loaded = true
    await this.persist()
  }

  get(): AppState {
    return this.state
  }

  getSettings(): Settings {
    return this.state.settings
  }

  mutate<T>(mutator: (draft: AppState) => T): Promise<T> {
    const guard = this.mutationGuard.getStore()
    const task = this.mutationChain
      .catch(() => undefined)
      .then(async () => {
        const draft = structuredClone(this.state)
        const finish = guard?.(draft)
        const result = mutator(draft)
        finish?.()
        await this.persist(draft)
        return result
      })
    this.mutationChain = task
    return task
  }

  async replaceAll(next: AppState): Promise<void> {
    const task = this.mutationChain
      .catch(() => undefined)
      .then(async () => {
        const migrated = migratePersistedData(
          next as unknown as Partial<PersistedData>
        )
        await this.persist(normalizeState(migrated.data))
      })
    this.mutationChain = task
    await task
  }

  async save(): Promise<void> {
    await this.mutate(() => undefined)
  }

  private persist(nextState = this.state): Promise<void> {
    const task = this.writeChain
      .catch(() => undefined)
      .then(async () => {
        const payload: PersistedData = {
          schemaVersion: SCHEMA_VERSION,
          ...nextState
        }
        if (existsSync(paths.data())) {
          try {
            await copyFile(paths.data(), paths.dataBackup())
          } catch {
            // ignore backup failures
          }
        }
        await writeJsonAtomic(paths.data(), payload)
        this.state = nextState
        setLanguage(nextState.settings.language)
        try {
          this.onSaved?.(this.state)
        } catch (error) {
          console.error('[store] onSaved failed:', error)
        }
      })
    this.writeChain = task.catch(() => undefined)
    return task
  }
}
