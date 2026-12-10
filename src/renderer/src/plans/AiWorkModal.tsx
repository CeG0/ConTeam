import React, { useState } from 'react'
import { AI_WORK_PROVIDER_NAMES, canAcceptAiWork, type AiWorkDecision, type AiWorkRun } from '@shared/aiWork'
import { localizeGeneratedText, t } from '@shared/i18n'
import { itemsForDate, localDateKey } from '@shared/plans'
import type { PublicState } from '@shared/types'
import { PrivacyEye, PrivacyScope, PrivateRegion } from '../components/Privacy'
import { Button, Field, Modal, TextArea, TextInput } from '../components/ui'
import { api, errorText } from '../lib/api'
import { formatDateTime } from '../lib/format'
import { useApp } from '../lib/store'
import { AiWorkBadge } from './AiWorkBoard'
import { PlanRecordDialog } from './PlanRecordDialog'

function WorkRounds({ run, openArtifact }: {
  run: AiWorkRun
  openArtifact: (target: string) => void
}): React.ReactElement {
  return (
    <div className="form-stack">
      {run.rounds.map((round, index) => (
        <details key={index} className="ai-work-round" open={index === run.rounds.length - 1}>
          <summary>{t('第 {0} 轮', { '0': index + 1 })} · {formatDateTime(round.finishedAt || round.sentAt)}</summary>
          <p className="ai-work-text">{round.output || t('尚无交付回执')}</p>
          {round.review && <p className="ai-work-text"><strong>{t('审阅结论')} </strong>{round.review}</p>}
          <p className="field-hint">
            {t('Agent 用量 {0} · 审阅用量 {1}', { '0': round.agentTokens ?? '—', '1': round.reviewTokens ?? '—' })}
          </p>
          {round.artifacts?.length ? <ul className="ai-work-artifacts">
            {round.artifacts.map((file) => {
              const target = file.path || file.url
              return <li key={target || file.name}>
                {target ? <Button size="sm" variant="ghost" onClick={() => openArtifact(target)}>{file.name}</Button> : file.name}
              </li>
            })}
          </ul> : null}
        </details>
      ))}
    </div>
  )
}

export function AiWorkModal({ planId, date, onClose }: {
  planId: string
  date: string
  onClose: () => void
}): React.ReactElement {
  const state = useApp((store) => store.state)
  const setState = useApp((store) => store.setState)
  const openModal = useApp((store) => store.openModal)
  const showToast = useApp((store) => store.showToast)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')
  const [result, setResult] = useState('')
  const [sessionId, setSessionId] = useState('')
  const [adopting, setAdopting] = useState(false)
  const [manual, setManual] = useState(false)
  const plan = state?.plans.find((entry) => entry.id === planId)
  const run = state?.aiWork?.runs.find((entry) => entry.planId === planId && entry.date === date)
  const spec = plan?.aiWork || run?.spec
  const connection = state?.aiWork?.connections.find((entry) => entry.id === spec?.connectionId)
  const record = state?.checkins.find((entry) => entry.planId === planId && entry.date === date)
  const currentDate = record?.status === 'postponed' && record.postponedTo ? record.postponedTo : date
  const occurrence = plan && state && itemsForDate([plan], state.checkins, currentDate).find((entry) => entry.date === date)
  const eligible = Boolean(plan?.aiWork && occurrence?.status === 'pending' && currentDate <= localDateKey())
  const active = run && ['queued', 'running', 'reviewing'].includes(run.status)
  const ended = run && ['accepted', 'cancelled', 'skipped'].includes(run.status)
  const requiresNote = run?.status === 'confirmation' || run?.rounds.some((round) => !round.finishedAt)
  const accepting = run && canAcceptAiWork(run)
  const execute = async (task: () => Promise<PublicState>): Promise<void> => {
    setBusy(true)
    try {
      const next = await task()
      if (!useApp.getState().auth?.locked && useApp.getState().state?.username === next.username) setState(next)
      setNote('')
    } catch (error) { showToast(errorText(error), 'error') }
    finally { setBusy(false) }
  }
  const decide = (action: AiWorkDecision, message?: string): void => {
    if (run) void execute(() => api.aiWork.decide(run.id, action, message))
  }
  if (manual && occurrence) return (
    <PlanRecordDialog key={occurrence.date} item={occurrence} mode="complete" onClose={onClose} />
  )
  return (
    <Modal title={t('AI 工作')} subtitle={date} width={720} onClose={onClose}>
      <PrivacyScope setting="hidePlans" scopeId={planId}>
        <div className="ai-work-actions">
          <AiWorkBadge status={run?.status} />
          <PrivacyEye label={t('计划与交付记录')} />
        </div>
        <PrivateRegion hiddenText={t('计划与交付记录已隐藏')} className="form-stack">
          <strong>{plan?.title || run?.title || t('计划已移除')}</strong>
          {connection && <span>{connection.name} · {AI_WORK_PROVIDER_NAMES[connection.provider]}</span>}
          {spec?.schedule && <span>{t('定时派发 {0}（{1}）', { '0': spec.schedule.time, '1': spec.schedule.zone })}</span>}
          {run?.reason && <p className="ai-work-text">{localizeGeneratedText(run.reason)}</p>}
          {run?.sessionId && <span className="field-hint">{t('会话 ID')} <code>{run.sessionId}</code></span>}
          {run?.acceptedAt && <span>{t('验收时间 {0}', { '0': formatDateTime(run.acceptedAt) })}</span>}
          {run && <WorkRounds run={run} openArtifact={(target) => {
            void api.aiWork.showArtifact(run.id, target).catch((error) => showToast(errorText(error), 'error'))
          }} />}
          {!run && eligible && adopting && <>
            <Field label={t('已有 Agent 交付记录')}>
              <TextArea value={result} rows={6} maxLength={16000} onChange={setResult} />
            </Field>
            <Field label={t('原会话 ID（可选）')} hint={t('已授权托管且提供会话 ID 时，ConTeam 会审阅记录并可在该会话跟进。')}>
              <TextInput value={sessionId} maxLength={220} onChange={setSessionId} />
            </Field>
          </>}
          {run && !active && !ended && eligible && (
            <Field label={accepting ? t('验收意见或推进说明') : t('发给 Agent 的确认与推进说明')}>
              <TextArea value={note} maxLength={2000} rows={3} onChange={setNote} />
            </Field>
          )}
          <div className="ai-work-actions">
            {!run && eligible && (adopting ? <>
              <Button loading={busy} disabled={!result.trim()} onClick={() => void execute(() =>
                api.aiWork.adopt({ planId, date, sessionId: sessionId.trim() || undefined, result }))}>{t('导入交付')}</Button>
              <Button variant="ghost" disabled={busy} onClick={() => setAdopting(false)}>{t('返回')}</Button>
            </> : <>
              <Button loading={busy} onClick={() => void execute(() => api.aiWork.dispatch(planId, date))}>{t('立即派发')}</Button>
              <Button variant="secondary" disabled={busy} onClick={() => setAdopting(true)}>{t('导入已有交付')}</Button>
            </>)}
            {run && active && <Button variant="secondary" disabled={busy} onClick={() => decide('pause')}>{t('暂停 AI 工作')}</Button>}
            {accepting && eligible && (
              <Button loading={busy} onClick={() => decide('accept', note)}>{t('验收通过并完成计划')}</Button>
            )}
            {run?.status === 'ready' && eligible && (
              <Button variant="secondary" disabled={busy || !note.trim()} onClick={() => decide('continue', note)}>{t('退回并继续推进')}</Button>
            )}
            {run && !active && !ended && run.status !== 'ready' && eligible && (
              <Button loading={busy} disabled={Boolean(requiresNote && !note.trim())} onClick={() => decide('continue', note)}>
                {run.status === 'missed' ? t('确认补发') : t('继续 AI 工作')}
              </Button>
            )}
            {run?.status === 'missed' && <Button variant="secondary" disabled={busy} onClick={() => decide('skip')}>{t('跳过本次派发')}</Button>}
            {run && !ended && <Button variant="ghost" disabled={busy} onClick={() => decide('cancel')}>{t('取消 AI 工作')}</Button>}
            {eligible && (!run || ended) && !adopting && (
              <Button variant="ghost" disabled={busy} onClick={() => setManual(true)}>{t('由我自己完成')}</Button>
            )}
            {plan && <Button variant="ghost" disabled={busy} onClick={() => openModal({ kind: 'plan', plan })}>{t('编辑计划')}</Button>}
          </div>
        </PrivateRegion>
      </PrivacyScope>
    </Modal>
  )
}
