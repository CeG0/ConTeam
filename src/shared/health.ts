import { t } from './i18n'
import { isValidDateStr, localDateKey } from './plans'
import {
  HEALTH_COVERAGE_TYPES, HEALTH_METRICS, HEALTH_RECORD_KINDS, HEALTH_SEXES, HEALTH_TREATMENT_METHODS,
  type HealthDay, type HealthMetric, type HealthProfile, type HealthRecord,
  type HealthRecordInput, type HealthState, type HealthStatusEntry, type HealthSymptomEntry, type HealthSymptomEntryInput,
  type HealthTreatmentMethod, type WearableSettings
} from './healthTypes'

export const HEALTH_NOTES_LIMIT = 24_000

// Bounds protect data entry and charts from malformed values. They are not reference ranges.
const metricBounds: Record<HealthMetric, [number, number]> = {
  heart_rate: [1, 500], resting_heart_rate: [1, 500], hrv_ms: [0, 10_000],
  sleep_minutes: [0, 1440], spo2: [0, 100], respiratory_rate: [0, 300],
  steps: [0, 1_000_000], active_minutes: [0, 1440]
}

function numeric(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max
}

export function isHealthValue(metric: HealthMetric, value: unknown): value is number {
  return numeric(value, ...metricBounds[metric]) && (metric !== 'steps' || Number.isInteger(value))
}

function text(value: unknown, max: number): string {
  return typeof value === 'string' ? value.replace(/\0/g, '').trim().slice(0, max) : ''
}

export function healthDate(value: unknown): value is string {
  return typeof value === 'string' && isValidDateStr(value)
}

export function healthProfile(raw?: HealthProfile): HealthProfile {
  return {
    weightKg: numeric(raw?.weightKg, 0.1, 1000) ? raw.weightKg : undefined,
    heightCm: numeric(raw?.heightCm, 1, 300) ? raw.heightCm : undefined,
    age: numeric(raw?.age, 0, 150) && Number.isInteger(raw.age) ? raw.age : undefined,
    sex: raw?.sex && HEALTH_SEXES.includes(raw.sex) ? raw.sex : undefined
  }
}

export function healthValues(day?: HealthDay): Partial<Record<HealthMetric, number>> {
  const values: Partial<Record<HealthMetric, number>> = {}
  for (const metric of HEALTH_METRICS) {
    const value = day?.manual[metric] ?? day?.device?.values[metric]?.value
    if (value !== undefined) values[metric] = value
  }
  return values
}

export function normalizedHealthDay(raw: HealthDay): HealthDay {
  const day: HealthDay = { date: raw.date, manual: {} }
  const source = text(raw.device?.source, 80)
  const syncedAt = text(raw.device?.syncedAt, 40)
  if (source && Number.isFinite(Date.parse(syncedAt))) day.device = { source, syncedAt, values: {} }
  for (const metric of HEALTH_METRICS) {
    const manual = raw.manual?.[metric]
    if (isHealthValue(metric, manual)) day.manual[metric] = manual
    const reading = raw.device?.values?.[metric]
    if (day.device && isHealthValue(metric, reading?.value)) {
      const measuredAt = text(reading?.measuredAt, 40)
      day.device.values[metric] = {
        value: reading!.value,
        measuredAt: Number.isFinite(Date.parse(measuredAt)) ? measuredAt : undefined,
        method: text(reading?.method, 60) || undefined
      }
    }
  }
  return day
}

export function normalizedHealthRecord(raw: HealthRecordInput): HealthRecordInput | null {
  if (!raw || !HEALTH_RECORD_KINDS.includes(raw.kind) || !healthDate(raw.date)) return null
  const title = text(raw.title, 100)
  if (!title) return null
  const coverageType = raw.kind === 'coverage' && raw.coverageType && HEALTH_COVERAGE_TYPES.includes(raw.coverageType)
    ? raw.coverageType : undefined
  if (raw.kind === 'coverage' && !coverageType) return null
  if (raw.kind === 'symptom' && raw.resolvedOn !== undefined &&
      (!healthDate(raw.resolvedOn) || raw.resolvedOn < raw.date)) return null
  const planId = text(raw.plan?.planId, 100)
  return {
    id: text(raw.id, 100) || undefined,
    kind: raw.kind,
    date: raw.date,
    title,
    notes: text(raw.notes, HEALTH_NOTES_LIMIT),
    coverageType,
    resolvedOn: raw.kind === 'symptom' ? raw.resolvedOn : undefined,
    sourceFile: raw.kind === 'exam' ? text(raw.sourceFile, 160) || undefined : undefined,
    plan: (raw.kind === 'symptom' || raw.kind === 'exam') && planId && healthDate(raw.plan?.date)
      ? { planId, date: raw.plan!.date } : undefined
  }
}

export function normalizeSymptomEntry(input: HealthSymptomEntryInput): HealthSymptomEntryInput | null {
  if (!input || !healthDate(input.date)) return null
  const id = text(input.id, 100) || undefined
  const description = text(input.description, HEALTH_NOTES_LIMIT)
  if (input.kind === 'status') return description ? { id, date: input.date, kind: 'status', description } : null
  if (input.kind !== 'treatment' || !HEALTH_TREATMENT_METHODS.includes(input.method)) return null
  const title = text(input.title, 100)
  return title ? { id, date: input.date, kind: 'treatment', title, description, method: input.method,
    details: text(input.details, HEALTH_NOTES_LIMIT) } : null
}

export function symptomPeriod(record: HealthRecord, today = localDateKey()): { start: string; end: string; days: number } {
  const end = record.resolvedOn || today
  const days = Math.max(0, (Date.parse(end) - Date.parse(record.date)) / 86_400_000 + 1)
  return { start: record.date, end, days }
}

export function currentSymptomStatus(record: HealthRecord): HealthStatusEntry | undefined {
  return record.timeline?.filter((entry) => entry.kind === 'status').at(-1)
}

export function treatmentMethodLabel(method: HealthTreatmentMethod): string {
  if (method === 'visit') return t('就医')
  if (method === 'self-medication') return t('自行服药')
  return t('其他')
}

export function coveragePrivacyScope(recordId: string, field: 'title' | 'content'): string {
  return `health:record:${recordId}:${field}`
}

type LegacyHealthState = Omit<HealthState, 'records'> & {
  records: Array<HealthRecord | (Omit<HealthRecord, 'kind'> & { kind: 'visit' })>
}

export function normalizeHealth(raw?: LegacyHealthState): HealthState {
  const days = new Map<string, HealthDay>()
  for (const day of Array.isArray(raw?.days) ? raw.days : []) {
    if (day && healthDate(day.date)) days.set(day.date, normalizedHealthDay(day))
  }
  const records = new Map<string, HealthRecord>()
  for (const entry of Array.isArray(raw?.records) ? raw.records : []) {
    const visit = entry?.kind === 'visit'
    const record = entry && normalizedHealthRecord({ ...entry, kind: entry.kind === 'visit' ? 'symptom' : entry.kind })
    if (!record?.id) continue
    const timeline = new Map<string, HealthSymptomEntry>()
    if (visit) {
      const id = 'legacy-visit'
      timeline.set(id, { id, kind: 'treatment', date: record.date, title: record.title,
        description: record.notes, method: 'visit', details: '' })
      record.notes = ''
    }
    if (record.kind === 'symptom' && Array.isArray(entry.timeline)) {
      for (const item of entry.timeline) {
        const normalized = normalizeSymptomEntry(item)
        if (normalized?.id) timeline.set(normalized.id, { ...normalized, id: normalized.id })
      }
    }
    const analysis = text(entry.analysis?.text, 12_000)
    const at = text(entry.analysis?.at, 40)
    records.set(record.id, {
      ...record,
      id: record.id,
      timeline: record.kind === 'symptom' ? [...timeline.values()].sort((a, b) => a.date.localeCompare(b.date)) : undefined,
      updatedAt: text(entry.updatedAt, 40),
      analysis: analysis && at ? { text: analysis, at } : undefined
    })
  }
  return { profile: healthProfile(raw?.profile), days: [...days.values()], records: [...records.values()] }
}

export function wearableEndpoint(value: unknown): string | undefined {
  if (typeof value !== 'string' || value.length > 500) return undefined
  try {
    const url = new URL(value.trim())
    if (url.protocol === 'https:' && !url.username && !url.password && !url.search && !url.hash) {
      return url.href.replace(/\/+$/, '')
    }
  } catch {
    // Treat invalid saved endpoints as unconfigured.
  }
  return undefined
}

export function normalizeWearable(raw?: WearableSettings): WearableSettings {
  const endpoint = wearableEndpoint(raw?.endpoint) || ''
  const source = raw?.source === 'oura' ? 'oura' : 'https'
  const clientId = typeof raw?.oura?.clientId === 'string' ? raw.oura.clientId.trim() : ''
  const redirectUri = ouraRedirectUri(raw?.oura?.redirectUri)
  const oura = clientId && clientId.length <= 128 && redirectUri ? {
    clientId,
    redirectUri,
    clientSecretEnc: encrypted(raw?.oura?.clientSecretEnc),
    tokensEnc: encrypted(raw?.oura?.tokensEnc)
  } : undefined
  return {
    source,
    enabled: raw?.enabled === true && Boolean(source === 'oura' ? oura?.tokensEnc : endpoint),
    endpoint,
    tokenEnc: endpoint ? encrypted(raw?.tokenEnc) : undefined,
    oura
  }
}

function encrypted(value: unknown): string | undefined {
  return typeof value === 'string' && value.startsWith('enc:') ? value : undefined
}

export function ouraRedirectUri(raw: unknown): string | undefined {
  if (typeof raw !== 'string' || raw.length > 500) return undefined
  const value = raw.trim()
  try {
    const url = new URL(value)
    const loopback = url.protocol === 'http:' && url.hostname === '127.0.0.1' && Number(url.port) >= 1024
    if ((url.protocol === 'https:' || loopback) && !url.username && !url.password && !url.search && !url.hash) return value
  } catch {
    // Treat malformed or insecure callbacks as unconfigured.
  }
  return undefined
}

export function redactHealthText(value: string): string {
  return value
    .replace(/((?:姓名|患者姓名|身份证(?:号|号码)?|住址|地址|联系方式|手机号|电话|病例号|病历号|就诊卡号|医保卡号|报告编号|patient name|name|address|phone|patient id|record number)\s*[:：]\s*)[^\r\n,，;；]+/gi, (_, label: string) => label + t('已隐去'))
    .replace(/\b(?:\d{17}[\dXx]|1[3-9]\d{9})\b/g, t('已隐去'))
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, t('已隐去'))
}
