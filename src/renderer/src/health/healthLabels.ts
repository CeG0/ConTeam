import { getLanguage, t } from '@shared/i18n'
import type { HealthCoverageType, HealthMetric, HealthProfile, HealthRecordKind } from '@shared/healthTypes'

export const HEALTH_LABELS: Record<HealthMetric, string> = {
  get heart_rate() { return t('最新心率') },
  get resting_heart_rate() { return t('静息心率') },
  get hrv_ms() { return t('心率变异性（HRV）') },
  get sleep_minutes() { return t('睡眠时长') },
  get spo2() { return t('夜间血氧') },
  get respiratory_rate() { return t('呼吸频率') },
  get steps() { return t('每日步数') },
  get active_minutes() { return t('中高强度活动') }
}

export const HEALTH_UNITS: Record<HealthMetric, string> = {
  heart_rate: 'bpm', resting_heart_rate: 'bpm', hrv_ms: 'ms', sleep_minutes: 'min',
  spo2: '%', get respiratory_rate() { return t('次/分钟') },
  get steps() { return t('步') }, active_minutes: 'min'
}

export const HEALTH_RECORD_LABELS: Record<HealthRecordKind, string> = {
  get visit() { return t('就医记录') },
  get exam() { return t('体检记录') },
  get symptom() { return t('身体异常') },
  get coverage() { return t('健康方案') }
}

export const HEALTH_COVERAGE_LABELS: Record<HealthCoverageType, string> = {
  get employee() { return t('职工医保') },
  get resident() { return t('居民医保') },
  get commercial() { return t('商业医疗险') },
  get supplemental() { return t('补充医疗保障') },
  get 'self-pay'() { return t('自费') },
  get other() { return t('其他') }
}

export const SEX_LABELS: Record<NonNullable<HealthProfile['sex']>, string> = {
  get female() { return t('女') },
  get male() { return t('男') },
  get other() { return t('其他') },
  get unspecified() { return t('未说明') }
}

export function formatHealthNumber(value: number): string {
  return new Intl.NumberFormat(getLanguage(), { maximumFractionDigits: 2 }).format(value)
}
