import React from 'react'
import type { AiWorkMissed, AiWorkSpecInput } from '@shared/aiWork'
import { t } from '@shared/i18n'
import { Button, Field, SelectInput, TextArea, TextInput } from '../components/ui'
import { useApp } from '../lib/store'

function defaultSchedule(): NonNullable<AiWorkSpecInput['schedule']> {
  return { time: '09:00', zone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC', missed: 'ask', allowWhileLocked: false }
}

export function AiWorkFields({ value, acknowledged, onChange, onAcknowledge }: {
  value: AiWorkSpecInput | null
  acknowledged: boolean
  onChange: (spec: AiWorkSpecInput | null) => void
  onAcknowledge: (value: boolean) => void
}): React.ReactElement {
  const connections = useApp((s) => s.state?.aiWork?.connections)
  const openModal = useApp((s) => s.openModal)
  const schedule = value?.schedule
  const tested = connections?.filter((item) => item.verifiedAt) || []
  const change = (patch: Partial<AiWorkSpecInput>): void => { if (value) onChange({ ...value, ...patch }) }
  return (
    <div className="settings-block">
      <label className="checkbox">
        <input type="checkbox" checked={Boolean(value)} onChange={(event) => onChange(event.target.checked ? {
          connectionId: tested[0]?.id || '', instructions: '', direction: '', criteria: '', checkpoints: '',
          outputFiles: [], mode: 'review', maxRounds: 4, maxMinutes: 45
        } : null)} />
        {t('设为 AI 工作')}
      </label>
      {value && <div className="form-stack">
        <Field label={t('AI 工作连接')}>
          <SelectInput value={value.connectionId} onChange={(connectionId) => change({ connectionId })}>
            <option value="">{t('选择已测试的 Agent')}</option>
            {tested.map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}
          </SelectInput>
        </Field>
        {!tested.length && <Button size="sm" variant="secondary" onClick={() => openModal({ kind: 'settings', tab: 'ai-work' })}>
          {t('配置 AI 工作连接')}
        </Button>}
        <Field label={t('任务说明')}><TextArea value={value.instructions} rows={3} onChange={(instructions) => change({ instructions })} /></Field>
        <Field label={t('验收标准')}><TextArea value={value.criteria} rows={2} onChange={(criteria) => change({ criteria })} /></Field>
        <Field label={t('交付物相对路径，每行一个')}>
          <TextArea value={value.outputFiles.join('\n')} rows={2} onChange={(text) => change({ outputFiles: text.split('\n') })} />
        </Field>
        <label className="checkbox">
          <input type="checkbox" checked={value.mode === 'managed'} onChange={(event) => change({ mode: event.target.checked ? 'managed' : 'review' })} />
          {t('允许最高托管权限，审阅成果并在原会话自动追问')}
        </label>
        {value.mode === 'managed' && <>
          <Field label={t('推进方向')}><TextArea value={value.direction} rows={2} onChange={(direction) => change({ direction })} /></Field>
          <Field label={t('必须由我确认的节点')}><TextArea value={value.checkpoints} rows={2} onChange={(checkpoints) => change({ checkpoints })} /></Field>
        </>}
        <div className="form-grid">
          <Field label={t('最多执行轮数')}><TextInput type="number" value={value.maxRounds || ''} min={1} max={100} onChange={(text) => change({ maxRounds: Number(text) })} /></Field>
          <Field label={t('运行时限（分钟）')}><TextInput type="number" value={value.maxMinutes || ''} min={1} max={720} onChange={(text) => change({ maxMinutes: Number(text) })} /></Field>
          {value.mode === 'managed' && <>
            <Field label={t('Agent 用量上限（Token）')}><TextInput type="number" value={value.maxAgentTokens || ''} min={1} onChange={(text) => change({ maxAgentTokens: Number(text) || undefined })} /></Field>
            <Field label={t('审阅用量上限（Token）')}><TextInput type="number" value={value.maxReviewTokens || ''} min={1} onChange={(text) => change({ maxReviewTokens: Number(text) || undefined })} /></Field>
          </>}
        </div>
        <label className="checkbox">
          <input type="checkbox" checked={Boolean(schedule)} onChange={(event) => change({ schedule: event.target.checked ? defaultSchedule() : undefined })} />
          {t('按计划定时派发')}
        </label>
        {schedule && <>
          <div className="form-grid">
            <Field label={t('派发时间 {0}', { '0': schedule.zone })}>
              <TextInput value={schedule.time} type="time" onChange={(time) => change({ schedule: { ...schedule, time } })} />
            </Field>
            <Field label={t('错过派发时')}>
              <SelectInput value={schedule.missed} onChange={(missed) => change({ schedule: { ...schedule, missed: missed as AiWorkMissed } })}>
                <option value="ask">{t('等待我确认')}</option>
                <option value="catch-up">{t('恢复后补发')}</option>
                <option value="skip">{t('跳过本次')}</option>
              </SelectInput>
            </Field>
          </div>
          <label className="checkbox">
            <input type="checkbox" checked={schedule.allowWhileLocked} onChange={(event) => change({ schedule: { ...schedule, allowWhileLocked: event.target.checked } })} />
            {t('允许 ConTeam 锁屏期间执行此计划')}
          </label>
        </>}
        <label className="checkbox">
          <input type="checkbox" checked={acknowledged} onChange={(event) => onAcknowledge(event.target.checked)} />
          {t('授权按上述范围派发并使用已选择的服务')}
        </label>
      </div>}
    </div>
  )
}
