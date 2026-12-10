import React, { useState } from 'react'
import type { AiWorkStatus } from '@shared/aiWork'
import { t } from '@shared/i18n'
import { itemsForDate, localDateKey } from '@shared/plans'
import { PrivacyEye, PrivacyScope } from '../components/Privacy'
import { Badge, Button, Card, TextInput } from '../components/ui'
import { useApp } from '../lib/store'
import { PlanRowTitle } from './PlanPrivacyRow'

export function AiWorkBadge({ status }: { status?: AiWorkStatus }): React.ReactElement {
  const labels: Record<AiWorkStatus, string> = {
    missed: t('错过派发，待处理'), queued: t('等待派发'), running: t('Agent 执行中'),
    reviewing: t('ConTeam AI 审阅中'), confirmation: t('等待用户确认'), quota: t('预算或额度已到上限'),
    ready: t('AI 已交付，待验收'), accepted: t('已验收'), failed: t('执行失败'),
    paused: t('已暂停'), cancelled: t('已取消'), skipped: t('已跳过')
  }
  return <Badge tone={status === 'accepted' ? 'success' : status === 'failed' ? 'down' :
    status === 'confirmation' || status === 'quota' || status === 'missed' ? 'warn' : status ? 'info' : 'neutral'}>
    {status ? labels[status] : t('未派发')}
  </Badge>
}

export function AiWorkBoard(): React.ReactElement | null {
  const state = useApp((store) => store.state)
  const openModal = useApp((store) => store.openModal)
  const [date, setDate] = useState(localDateKey)
  if (!state) return null
  const plans = state.plans.filter((plan) => plan.aiWork && !plan.archived)
  const runs = state.aiWork?.runs || []
  if (!plans.length && !runs.length) return null
  const selected = date || localDateKey()
  const items = itemsForDate(plans, state.checkins, selected)
    .filter((item) => item.status === 'pending' || runs.some((run) => run.planId === item.planId && run.date === item.date))
  const rows = new Map(items.map((item) => [
    `${item.planId}|${item.date}`,
    { planId: item.planId, date: item.date, title: item.title, status: undefined as AiWorkStatus | undefined }
  ]))
  for (const run of runs) {
    const key = `${run.planId}|${run.date}`
    if (rows.has(key) || run.date === selected || (selected === localDateKey() &&
      ['confirmation', 'quota', 'missed', 'ready', 'paused', 'failed'].includes(run.status))) {
      rows.set(key, { planId: run.planId, date: run.date, title: run.title, status: run.status })
    }
  }
  return (
    <Card title={t('AI 工作')} className="ai-work-board" actions={
      <label className="ai-work-date">
        <span>{t('执行日期')}</span>
        <TextInput type="date" value={date} onChange={setDate} />
      </label>
    }>
      {rows.size === 0 ? <p className="card-subtitle">{t('这一天没有 AI 工作执行项')}</p> :
        <ul className="ai-work-list">
          {[...rows].map(([key, row]) => (
            <PrivacyScope key={key} setting="hidePlans" scopeId={row.planId}>
              <li>
                <div className="ai-work-item-title">
                  <strong><PlanRowTitle title={row.title} /></strong>
                  <PrivacyEye label={t('计划标题')} />
                </div>
                <span>{row.date}</span>
                <AiWorkBadge status={row.status} />
                <Button size="sm" variant="secondary" onClick={() => openModal({ kind: 'ai-work', planId: row.planId, date: row.date })}>
                  {t('查看工作')}
                </Button>
              </li>
            </PrivacyScope>
          ))}
        </ul>}
    </Card>
  )
}
