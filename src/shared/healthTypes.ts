export const HEALTH_METRICS = [
  'heart_rate', 'resting_heart_rate', 'hrv_ms', 'sleep_minutes',
  'spo2', 'respiratory_rate', 'steps', 'active_minutes'
] as const
export type HealthMetric = (typeof HEALTH_METRICS)[number]

export const HEALTH_SEXES = ['female', 'male', 'other', 'unspecified'] as const

export interface HealthProfile {
  weightKg?: number
  heightCm?: number
  age?: number
  sex?: (typeof HEALTH_SEXES)[number]
}

export interface HealthReading {
  value: number
  measuredAt?: string
  method?: string
}

export interface HealthDeviceDay {
  source: string
  syncedAt: string
  values: Partial<Record<HealthMetric, HealthReading>>
}

export interface HealthDay {
  date: string
  device?: HealthDeviceDay
  manual: Partial<Record<HealthMetric, number>>
}

export const HEALTH_RECORD_KINDS = ['exam', 'symptom', 'coverage'] as const
export type HealthRecordKind = (typeof HEALTH_RECORD_KINDS)[number]
export type HealthFollowUp = 'visit' | 'exam'

export const HEALTH_COVERAGE_TYPES = ['employee', 'resident', 'commercial', 'supplemental', 'self-pay', 'other'] as const
export type HealthCoverageType = (typeof HEALTH_COVERAGE_TYPES)[number]

export const HEALTH_TREATMENT_METHODS = ['visit', 'self-medication', 'other'] as const
export type HealthTreatmentMethod = (typeof HEALTH_TREATMENT_METHODS)[number]

export interface HealthStatusEntry {
  id: string
  kind: 'status'
  date: string
  description: string
}

export interface HealthTreatmentEntry {
  id: string
  kind: 'treatment'
  date: string
  title: string
  description: string
  method: HealthTreatmentMethod
  details: string
}

export type HealthSymptomEntry = HealthStatusEntry | HealthTreatmentEntry
export type HealthSymptomEntryInput = (Omit<HealthStatusEntry, 'id'> | Omit<HealthTreatmentEntry, 'id'>) & { id?: string }

export interface HealthPlanLink {
  planId: string
  date: string
}

export interface HealthRecord {
  id: string
  kind: HealthRecordKind
  title: string
  date: string
  notes: string
  coverageType?: HealthCoverageType
  sourceFile?: string
  plan?: HealthPlanLink
  resolvedOn?: string
  timeline?: HealthSymptomEntry[]
  updatedAt: string
  analysis?: { text: string; at: string }
}

export interface HealthState {
  profile: HealthProfile
  days: HealthDay[]
  records: HealthRecord[]
}

export type HealthRecordInput = Omit<HealthRecord, 'id' | 'updatedAt' | 'analysis' | 'timeline'> & { id?: string }
export type HealthDayInput = { date: string; manual: Partial<Record<HealthMetric, number | null>> }

export interface WearableSettings {
  source: 'https' | 'oura'
  enabled: boolean
  endpoint: string
  tokenEnc?: string
  oura?: OuraConnectionSettings
}

export interface OuraConnectionSettings {
  clientId: string
  redirectUri: string
  clientSecretEnc?: string
  tokensEnc?: string
}

export type PublicWearableSettings = Omit<WearableSettings, 'tokenEnc' | 'oura'> & {
  hasToken: boolean
  oura?: Pick<OuraConnectionSettings, 'clientId' | 'redirectUri'> & { hasSecret: boolean; connected: boolean }
}
export type WearableUpdate = {
  source?: WearableSettings['source']
  enabled: boolean
  endpoint: string
  token?: string
  clearToken?: boolean
  oura?: Pick<OuraConnectionSettings, 'clientId' | 'redirectUri'> & { clientSecret?: string }
}
