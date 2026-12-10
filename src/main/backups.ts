import { t } from "../shared/i18n"
import { readdir, rm, stat } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import type { AppState, BackupEntry, PersistedData } from '../shared/types'
import { sanitizeImportedAiWork, sanitizeStateForBackup } from '../shared/backup'
import { SCHEMA_VERSION } from './defaults'
import { ensureDataDirs, paths } from './paths'
import { migratePersistedData } from './migrations'
import { readJsonFileStrict, writeJsonAtomic } from './util'
import type { StoreService } from './store'

const DAILY_RE = /^data-(\d{8})\.json$/
const WEEKLY_RE = /^data-week-(\d{4}-W\d{2})\.json$/
const CHANGE_DELAY_MS = 5_000
const MIN_INTERVAL_MS = 30 * 60_000

function dateStamp(date = new Date()): string {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}${m}${d}`
}

function isoWeek(date = new Date()): string {
  const copy = new Date(
    Date.UTC(date.getFullYear(), date.getMonth(), date.getDate())
  )
  const day = copy.getUTCDay() || 7
  copy.setUTCDate(copy.getUTCDate() + 4 - day)
  const yearStart = new Date(Date.UTC(copy.getUTCFullYear(), 0, 1))
  const week = Math.ceil(
    ((copy.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7
  )
  return `${copy.getUTCFullYear()}-W${String(week).padStart(2, '0')}`
}

export function sanitizeForBackup(state: AppState): AppState {
  return sanitizeStateForBackup(state)
}

export class BackupService {
  private dirty = false
  private timer: NodeJS.Timeout | null = null
  private lastBackupAt = 0
  private creating = false

  constructor(private readonly store: StoreService) {}

  /** Called by StoreService after every successful atomic write. */
  onSaved(): void {
    this.dirty = true
    if (this.timer) return
    const wait =
      this.lastBackupAt === 0
        ? CHANGE_DELAY_MS
        : Math.max(
            CHANGE_DELAY_MS,
            MIN_INTERVAL_MS - (Date.now() - this.lastBackupAt)
          )
    this.timer = setTimeout(() => {
      this.timer = null
      void this.runScheduledBackup()
    }, wait)
  }

  private async runScheduledBackup(): Promise<void> {
    if (!this.dirty || this.creating) return
    this.creating = true
    try {
      await this.createDailyBackup()
      this.lastBackupAt = Date.now()
      this.dirty = false
      await this.createWeeklyBackupIfNeeded()
    } catch (error) {
      console.error('[backup] scheduled backup failed:', error)
    } finally {
      this.creating = false
      if (this.dirty) {
        const wait = Math.max(MIN_INTERVAL_MS, 0)
        if (!this.timer) {
          this.timer = setTimeout(() => {
            this.timer = null
            void this.runScheduledBackup()
          }, wait)
        }
      }
    }
  }

  async flush(): Promise<void> {
    if (this.timer) {
      clearTimeout(this.timer)
      this.timer = null
    }
    if (!this.dirty) return
    try {
      await this.createDailyBackup()
      await this.createWeeklyBackupIfNeeded()
      this.dirty = false
    } catch (error) {
      console.error('[backup] flush failed:', error)
    }
  }

  async createNow(): Promise<void> {
    await this.createDailyBackup()
    await this.createWeeklyBackupIfNeeded()
    this.dirty = false
    this.lastBackupAt = Date.now()
  }

  private async writeBackup(file: string): Promise<void> {
    const payload: PersistedData = {
      schemaVersion: SCHEMA_VERSION,
      ...sanitizeForBackup(this.store.get())
    }
    await writeJsonAtomic(file, payload)
  }

  private async createDailyBackup(): Promise<void> {
    await ensureDataDirs()
    await this.writeBackup(join(paths.backupsDir(), `data-${dateStamp()}.json`))
    await this.prune(DAILY_RE, 7)
  }

  private async createWeeklyBackupIfNeeded(): Promise<void> {
    await ensureDataDirs()
    const target = join(paths.backupsDir(), `data-week-${isoWeek()}.json`)
    if (!existsSync(target)) {
      await this.writeBackup(target)
      await this.prune(WEEKLY_RE, 4)
    }
  }

  private async prune(pattern: RegExp, keep: number): Promise<void> {
    try {
      const files = (await readdir(paths.backupsDir()))
        .filter((name) => pattern.test(name))
        .sort()
      const excess = files.slice(0, Math.max(0, files.length - keep))
      for (const name of excess) {
        await rm(join(paths.backupsDir(), name), { force: true })
      }
    } catch (error) {
      console.error('[backup] prune failed:', error)
    }
  }

  async list(): Promise<BackupEntry[]> {
    await ensureDataDirs()
    let names: string[] = []
    try {
      names = await readdir(paths.backupsDir())
    } catch {
      return []
    }
    const entries: BackupEntry[] = []
    for (const name of names) {
      const daily = DAILY_RE.test(name)
      const weekly = WEEKLY_RE.test(name)
      if (!daily && !weekly) continue
      const full = join(paths.backupsDir(), name)
      try {
        const info = await stat(full)
        const raw = await readJsonFileStrict<PersistedData>(full)
        entries.push({
          name,
          kind: daily ? 'daily' : 'weekly',
          date: daily ? name.slice(5, 13) : name.slice(10, 18),
          size: info.size,
          schemaVersion: raw.schemaVersion || 1,
          counts: {
            assets: raw.assets?.length || 0,
            transactions: raw.transactions?.length || 0,
            snapshots: raw.snapshots?.length || 0,
            plans: raw.plans?.length || 0,
            checkins: raw.checkins?.length || 0,
            chat: raw.chat?.length || 0,
            recipes: raw.diet?.recipes?.length || 0,
            beacons: raw.diet?.beacons?.length || 0
          }
        })
      } catch {
        // ignore corrupt backup entries
      }
    }
    return entries.sort(
      (a, b) => b.date.localeCompare(a.date) || b.name.localeCompare(a.name)
    )
  }

  async restore(name: string): Promise<AppState> {
    if (!DAILY_RE.test(name) && !WEEKLY_RE.test(name)) {
      throw new Error(t("备份文件名无效"))
    }
    const file = join(paths.backupsDir(), name)
    const raw = await readJsonFileStrict<PersistedData>(file)
    if (!raw || typeof raw !== 'object') throw new Error(t("备份文件无法读取"))
    const version =
      typeof raw.schemaVersion === 'number' ? raw.schemaVersion : 1
    if (version > SCHEMA_VERSION) throw new Error(t("备份版本高于当前应用版本"))

    const current = this.store.get()
    const currentKey = current.settings.ai.apiKeyEnc
    const currentImage = current.settings.pet.customImage
    await this.writeBeforeRestore(current)

    const migrated = migratePersistedData(raw).data
    if (!migrated.settings) migrated.settings = current.settings
    migrated.settings.ai = {
      ...migrated.settings.ai,
      apiKeyEnc: currentKey,
      directPlanActions: false,
      webSearchProfiles: Object.fromEntries(Object.entries(migrated.settings.ai.webSearchProfiles || {}).map(([key, profile]) => [
        key, { ...profile, keyEnc: undefined, verifiedAt: undefined, defaultOn: false }
      ]))
    }
    if (migrated.aiAutomation) migrated.aiAutomation.proposals = []
    migrated.aiWork = sanitizeImportedAiWork(migrated.aiWork)
    if (
      !migrated.settings.pet.customImage ||
      !existsSync(migrated.settings.pet.customImage)
    ) {
      if (currentImage) migrated.settings.pet.customImage = currentImage
      else {
        delete migrated.settings.pet.customImage
        if (migrated.settings.pet.builtinId === 'custom')
          migrated.settings.pet.builtinId = 'blue'
      }
    }
    await this.store.replaceAll(migrated as AppState)
    return this.store.get()
  }

  private async writeBeforeRestore(state: AppState): Promise<void> {
    try {
      const stamp = new Date().toISOString().replace(/[:.]/g, '-')
      await this.writeNamed(
        `before-restore-${stamp}.json`,
        sanitizeForBackup(state)
      )
    } catch (error) {
      console.error('[backup] before-restore backup failed:', error)
    }
  }

  private async writeNamed(name: string, state: AppState): Promise<void> {
    await ensureDataDirs()
    const payload: PersistedData = { schemaVersion: SCHEMA_VERSION, ...state }
    await writeJsonAtomic(join(paths.backupsDir(), name), payload)
  }
}
