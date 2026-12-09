import React, { useState } from 'react'
import { Activity, Droplets, Footprints, Heart, HeartPulse, Moon, Timer, Wind } from 'lucide-react'
import { t, dateLabel } from '@shared/i18n'
import { HEALTH_METRICS, HEALTH_SEXES, type HealthDay, type HealthMetric, type HealthProfile } from '@shared/healthTypes'
import { healthValues } from '@shared/health'
import { addDays, dateRange, localDateKey } from '@shared/plans'
import type { PublicState } from '@shared/types'
import { api, errorText } from '../lib/api'
import { formatDateTime } from '../lib/format'
import { useApp } from '../lib/store'
import { Button, Card, EmptyState, Field, Modal, SelectInput, TextInput } from '../components/ui'
import { PrivacyEye, PrivacyScope, PrivateRegion, PrivateValue } from '../components/Privacy'
import { AiRecordLock } from '../components/AiActionPanel'
import { EChart } from '../components/EChart'
import { formatHealthNumber, HEALTH_LABELS, HEALTH_UNITS, SEX_LABELS } from './healthLabels'

const metricIcons = {
  heart_rate: Heart, resting_heart_rate: HeartPulse, hrv_ms: Activity, sleep_minutes: Moon,
  spo2: Droplets, respiratory_rate: Wind, steps: Footprints, active_minutes: Timer
}

function HealthEdit({ profile, day, date, onClose }: {
  profile?: HealthProfile
  day?: HealthDay
  date: string
  onClose: () => void
}): React.ReactElement {
  const setState = useApp((s) => s.setState)
  const showToast = useApp((s) => s.showToast)
  const [weight, setWeight] = useState(String(profile?.weightKg ?? ''))
  const [height, setHeight] = useState(String(profile?.heightCm ?? ''))
  const [age, setAge] = useState(String(profile?.age ?? ''))
  const [sex, setSex] = useState(profile?.sex || '')
  const [manual, setManual] = useState(() => Object.fromEntries(
    HEALTH_METRICS.map((metric) => [metric, String(day?.manual[metric] ?? '')])
  ))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const save = async (): Promise<void> => {
    setError('')
    setBusy(true)
    try {
      const next = profile ? await api.health.saveProfile({
        weightKg: weight === '' ? undefined : Number(weight),
        heightCm: height === '' ? undefined : Number(height),
        age: age === '' ? undefined : Number(age),
        sex: (sex || undefined) as HealthProfile['sex']
      }) : await api.health.saveReadings({
        date,
        manual: Object.fromEntries(HEALTH_METRICS.map((metric) => [metric, manual[metric] === '' ? null : Number(manual[metric])]))
      })
      setState(next)
      showToast(t('健康数据已保存'), 'success')
      onClose()
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal title={profile ? t('编辑个人参数') : t('编辑健康指标')} subtitle={profile ? undefined : date}
      onClose={onClose} width={570}
      footer={<><Button variant="secondary" onClick={onClose}>{t('取消')}</Button>
        <Button loading={busy} onClick={() => void save()}>{t('保存修改')}</Button></>}>
      {profile ? (
        <div className="form-grid">
          <Field label={t('体重（kg）')}><TextInput type="number" min={0.1} step={0.1} value={weight} onChange={setWeight} /></Field>
          <Field label={t('身高（cm）')}><TextInput type="number" min={1} step={0.1} value={height} onChange={setHeight} /></Field>
          <Field label={t('年龄')}><TextInput type="number" min={0} max={150} step={1} value={age} onChange={setAge} /></Field>
          <Field label={t('性别')}><SelectInput value={sex} onChange={(value) => setSex(value as typeof sex)}>
            <option value="">{t('未更新')}</option>
            {HEALTH_SEXES.map((value) => <option key={value} value={value}>{SEX_LABELS[value]}</option>)}
          </SelectInput></Field>
        </div>
      ) : (
        <div className="form-stack">
          <p className="form-tip">{t('手动值优先显示。清空手动值后恢复同一天的设备读数。')}</p>
          <div className="form-grid">
            {HEALTH_METRICS.map((metric) => (
              <Field key={metric} label={`${HEALTH_LABELS[metric]} (${HEALTH_UNITS[metric]})`}>
                <TextInput type="number" min={0} step={metric === 'steps' ? 1 : 0.1}
                  value={manual[metric]} placeholder={String(day?.device?.values[metric]?.value ?? '')}
                  onChange={(value) => setManual((previous) => ({ ...previous, [metric]: value }))} />
              </Field>
            ))}
          </div>
        </div>
      )}
      {error && <p className="form-error" role="alert">{error}</p>}
    </Modal>
  )
}

function HealthTrend({ days, date, dark }: { days: HealthDay[]; date: string; dark: boolean }): React.ReactElement {
  const [metric, setMetric] = useState<HealthMetric>('resting_heart_rate')
  const [range, setRange] = useState(30)
  const dates = dateRange(addDays(date, 1 - range), date)
  const byDate = new Map(days.map((day) => [day.date, day]))
  const values = dates.map((day) => healthValues(byDate.get(day))[metric] ?? null)
  const colors = dark ? { text: '#aeb8ce', line: '#2a3247' } : { text: '#606b80', line: '#edf0f6' }
  return (
    <PrivacyScope scopeId="health:trend" setting="hideHealth">
      <Card title={t('指标趋势')} actions={<><PrivacyEye label={t('指标趋势')} /></>}>
        <PrivateRegion hiddenText={t('健康数据已隐藏')}>
          <div className="health-controls">
            <Field label={t('指标')}><SelectInput value={metric} onChange={(value) => setMetric(value as HealthMetric)}>
              {HEALTH_METRICS.map((key) => <option key={key} value={key}>{HEALTH_LABELS[key]}</option>)}
            </SelectInput></Field>
            <Field label={t('统计范围')}><SelectInput value={String(range)} onChange={(value) => setRange(Number(value))}>
              {[7, 30, 90].map((period) => <option key={period} value={period}>{t('近 {0} 天', { '0': period })}</option>)}
            </SelectInput></Field>
          </div>
          {values.some((value) => value !== null) ? <EChart height={245} option={{
            color: ['#5274e8'],
            grid: { left: 14, right: 22, top: 42, bottom: 16, containLabel: true },
            tooltip: { trigger: 'axis', renderMode: 'richText', valueFormatter: (v: unknown) =>
              typeof v === 'number' ? `${formatHealthNumber(v)} ${HEALTH_UNITS[metric]}` : t('未更新') },
            xAxis: { type: 'category', data: dates.map((day) => dateLabel(day, { month: 'short', day: 'numeric' })),
              axisLabel: { color: colors.text }, axisLine: { lineStyle: { color: colors.line } } },
            yAxis: { type: 'value', scale: true, name: HEALTH_UNITS[metric],
              axisLabel: { color: colors.text }, nameTextStyle: { color: colors.text }, splitLine: { lineStyle: { color: colors.line } } },
            series: [{ name: HEALTH_LABELS[metric], type: 'line', data: values, connectNulls: false, showSymbol: true }]
          }} /> : <EmptyState title={t('这段时间还没有指标记录')} />}
        </PrivateRegion>
      </Card>
    </PrivacyScope>
  )
}

export function HealthOverview({ state }: { state: PublicState }): React.ReactElement {
  const setState = useApp((s) => s.setState)
  const showToast = useApp((s) => s.showToast)
  const openModal = useApp((s) => s.openModal)
  const [date, setDate] = useState(localDateKey)
  const [editing, setEditing] = useState<'profile' | 'readings'>()
  const [syncing, setSyncing] = useState(false)
  const { profile, days } = state.health
  const day = days.find((item) => item.date === date)
  const values = healthValues(day)
  const profileRows = [
    ['weight', t('体重'), profile.weightKg, 'kg'], ['height', t('身高'), profile.heightCm, 'cm'],
    ['age', t('年龄'), profile.age, t('岁')], ['sex', t('性别'), profile.sex && SEX_LABELS[profile.sex], '']
  ] as const
  const sync = async (): Promise<void> => {
    setSyncing(true)
    try {
      const result = await api.health.syncWearable(date)
      setState(result.state)
      showToast(result.updated ? t('健康数据已同步') : t('服务未返回这一天的指标'), result.updated ? 'success' : 'info')
    } catch (e) {
      showToast(errorText(e), 'error')
    } finally {
      setSyncing(false)
    }
  }
  return (
    <div className="health-stack">
      <Card title={t('个人参数')} actions={<>
        <AiRecordLock recordKey="health-profile:default" />
        <Button size="sm" variant="secondary" onClick={() => setEditing('profile')}>{t('编辑个人参数')}</Button>
      </>}>
        <div className="health-profile">
          {profileRows.map(([key, label, value, unit]) => (
            <PrivacyScope key={key} scopeId={`health:profile:${key}`} setting="hideHealth">
              <div className="health-profile-item">
                <span>{label}<PrivacyEye label={label} /></span>
                <PrivateValue>{({ hidden }) => value === undefined ? t('未更新') : hidden ? '••••' : [value, unit].filter((item) => item !== '').join(' ')}</PrivateValue>
              </div>
            </PrivacyScope>
          ))}
        </div>
      </Card>
      <Card title={t('健康总览')} subtitle={day?.device ? t('最近同步 {0}', { '0': formatDateTime(day.device.syncedAt) }) : undefined}
        actions={<>
          {day ? <AiRecordLock recordKey={'health-day:' + date} /> : null}
          <Button size="sm" variant="secondary" onClick={() => setEditing('readings')}>{t('编辑健康指标')}</Button>
          {state.settings.wearable.enabled
            ? <Button size="sm" loading={syncing} onClick={() => void sync()}>{t('同步设备数据')}</Button>
            : <Button size="sm" variant="soft" onClick={() => openModal({ kind: 'settings', tab: 'wearable' })}>{t('配置可穿戴同步')}</Button>}
        </>}>
        <div className="health-controls">
          <Field label={t('日期')}><TextInput type="date" max={localDateKey()} value={date} onChange={(value) => {
            if (value && value <= localDateKey()) setDate(value)
          }} /></Field>
        </div>
        <div className="health-metrics">
          {HEALTH_METRICS.map((metric) => {
            const Icon = metricIcons[metric]
            const value = values[metric]
            const reading = day?.device?.values[metric]
            const source = day?.device?.source
            const note = day?.manual[metric] !== undefined ? t('手动记录')
              : [source, reading?.method, reading?.measuredAt && formatDateTime(reading.measuredAt)].filter(Boolean).join(' · ')
            return (
              <PrivacyScope key={metric} scopeId={`health:metric:${metric}`} setting="hideHealth">
                <section className="health-metric">
                  <div className="health-metric-top"><Icon size={20} /><PrivacyEye label={HEALTH_LABELS[metric]} /></div>
                  <div className="health-metric-label">{HEALTH_LABELS[metric]}</div>
                  <PrivateValue>{({ hidden }) => value === undefined ? <span className="muted">{t('未更新')}</span>
                    : hidden ? <strong>••••</strong> : <>
                      <span className="health-reading"><strong>{formatHealthNumber(metric === 'sleep_minutes' ? value / 60 : value)}</strong>
                        <span>{metric === 'sleep_minutes' ? 'h' : HEALTH_UNITS[metric]}</span></span>
                      {note && <small>{note}</small>}
                    </>}</PrivateValue>
                </section>
              </PrivacyScope>
            )
          })}
        </div>
      </Card>
      <HealthTrend days={days} date={date} dark={state.settings.theme === 'dark'} />
      {editing && <HealthEdit profile={editing === 'profile' ? profile : undefined} day={day} date={date} onClose={() => setEditing(undefined)} />}
    </div>
  )
}
