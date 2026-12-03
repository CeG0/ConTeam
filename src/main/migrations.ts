import { normalizePetChat } from '../shared/petChat'
import { t } from "../shared/i18n"
import type { AppState, Checkin, PersistedData } from '../shared/types'
import { localDateKey } from '../shared/plans'
import { SCHEMA_VERSION } from './defaults'
import { emptyMemories } from '../shared/memory'
import { normalizeLanguage } from '../shared/i18n'

export interface MigrationResult {
  data: Partial<PersistedData>
  fromVersion: number
  migrated: boolean
}

function endOfDayIso(date: string): string {
  const parsed = new Date(`${date}T23:59:59`)
  return Number.isNaN(parsed.getTime()) ? new Date().toISOString() : parsed.toISOString()
}

function migrateCheckin(raw: Checkin): Checkin | null {
  if (!raw || typeof raw !== 'object' || !raw.id || !raw.planId || !raw.date) return null
  const progress = Array.isArray(raw.progress)
    ? raw.progress.filter((entry) => entry && typeof entry.id === 'string' && typeof entry.text === 'string' && entry.text.trim())
    : []
  const status = raw.status ?? (raw.done ? 'done' : undefined)
  const done = status === 'done'
  if (!done && !status && !progress.length && !raw.note) return null
  const completedAt = done
    ? raw.completedAt || endOfDayIso(raw.date)
    : undefined
  const completedDate = done
    ? raw.completedDate || (completedAt ? localDateKey(new Date(completedAt)) : raw.date)
    : undefined
  return {
    ...raw,
    done,
    status,
    progress: progress.length ? progress : undefined,
    completedAt,
    completedDate,
    updatedAt: raw.updatedAt || completedAt || endOfDayIso(raw.date)
  }
}

/**
 * Migrate persisted data to the current schema, preserving pending progress.
 * The caller is responsible for writing a pre-migration copy.
 */
export function migratePersistedData(raw: unknown): MigrationResult {
  if (!raw || typeof raw !== 'object') {
    return { data: {}, fromVersion: 0, migrated: false }
  }
  const input = raw as Partial<PersistedData>
  const fromVersion = typeof input.schemaVersion === 'number' ? input.schemaVersion : 1
  if (fromVersion > SCHEMA_VERSION) {
    throw new Error(t("数据版本高于当前应用版本，请升级 ConTeam 后再打开"))
  }

  const checkins = Array.isArray(input.checkins)
    ? input.checkins.map((item) => migrateCheckin(item)).filter((item): item is Checkin => Boolean(item))
    : []
  const plans = Array.isArray(input.plans)
    ? input.plans.map((plan) => ({
        ...plan,
        priority: plan.priority || 'normal'
      }))
    : []
  const settings = input.settings
    ? {
        ...input.settings,
        language: normalizeLanguage(input.settings.language),
        version: SCHEMA_VERSION
      }
    : undefined

  const data: Partial<PersistedData> = {
    ...input,
    schemaVersion: SCHEMA_VERSION,
    petChat: normalizePetChat(input.petChat),
    settings: settings as PersistedData['settings'] | undefined,
    plans,
    checkins,
    chatArchives: Array.isArray(input.chatArchives) ? input.chatArchives : [],
    // Historical transactions deliberately stay unlinked: never replay balances on upgrade.
    aiMemories: input.aiMemories || emptyMemories(),
    diet: input.diet || { recipes: [], beacons: [], revisions: [] },
    notifications: Array.isArray(input.notifications) ? input.notifications : [],
    reminderLog: Array.isArray(input.reminderLog) ? input.reminderLog : []
  }
  return {
    data,
    fromVersion,
    migrated: fromVersion < SCHEMA_VERSION
  }
}

export function isAppState(value: unknown): value is AppState {
  if (!value || typeof value !== 'object') return false
  const candidate = value as Partial<AppState>
  return Boolean(candidate.settings) && Array.isArray(candidate.assets)
}
