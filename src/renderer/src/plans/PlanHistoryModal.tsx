import { t, getLanguage } from "@shared/i18n"
import React, { useState } from 'react'
import type { PlanCheckItem } from '@shared/types'
import { planHistoryItems } from '@shared/plans'
import { planStatusLabel } from '@shared/reportData'
import { completionSummary } from '@shared/planRecords'
import { useApp } from '../lib/store'
import { Badge, Button, EmptyState, Modal } from '../components/ui'
import { PlanRecordDialog } from './PlanRecordDialog'

function statusTone(
  status: PlanCheckItem['status']
): 'success' | 'warn' | 'neutral' | 'info' {
  if (status === 'done') return 'success'
  if (status === 'pending' || status === 'postponed') return 'warn'
  return 'neutral'
}

function formatCompletedAt(value?: string): string {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleString(getLanguage(), {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit'
  })
}

export function PlanHistoryModal({
  planId,
  title,
  onClose
}: {
  planId?: string
  title?: string
  onClose: () => void
}): React.ReactElement {
  const state = useApp((store) => store.state)
  const [editing, setEditing] = useState<PlanCheckItem | null>(null)
  if (!state) return <div />

  const plan = planId ? state.plans.find((item) => item.id === planId) : undefined
  const items = planHistoryItems(state.plans, state.checkins, planId, 90)
  const heading = plan ? t("计划记录 · {0}", {"0": plan.title}) : title || t("计划记录")

  if (editing) return <PlanRecordDialog item={editing} mode="edit" onClose={() => setEditing(null)} />

  return (
    <Modal
      title={heading}
      subtitle={t("最近 90 条推进、完成、延期、跳过与取消记录；可逐条编辑推进与总结。")}
      width={640}
      onClose={onClose}
      footer={
        <Button variant="secondary" onClick={onClose}>
          {t("关闭")}</Button>
      }
    >
      {items.length === 0 ? (
        <EmptyState
          title={t("还没有计划记录")}
          description={t("推进、完成或调整计划后，会在这里保留记录，方便下次继续。")}
        />
      ) : (
        <ul className="plan-history-list">
          {items.map((item) => (
            <li key={`${item.planId}|${item.date}`}>
              <div className="plan-history-head">
                <Badge tone={statusTone(item.status)}>{planStatusLabel(item.status)}</Badge>
                <strong>{item.title}</strong>
                <Button size="sm" variant="ghost" onClick={() => setEditing(item)}>{t("编辑记录")}</Button>
                {!planId ? <span className="muted">{item.kind === 'long' ? t("长期") : t("日计划")}</span> : null}
              </div>
              <div className="plan-history-meta">
                <span>{t("原计划")}{item.date}</span>
                {item.currentDate !== item.date ? <span>{t("延期到")}{item.currentDate}</span> : null}
                {item.completedAt ? <span>{t("完成于")}{formatCompletedAt(item.completedAt)}</span> : null}
                {item.completedDate && item.completedDate !== item.date ? (
                  <span>{t("补做/延期完成")}</span>
                ) : null}
              </div>
              {completionSummary(item) ? (
                <p className="plan-history-note">
                  <span>{item.status === 'done' ? t("完成总结：") : t("推进记录：")}</span>
                  {completionSummary(item)}
                </p>
              ) : null}
              {item.reason ? (
                <p className="plan-history-reason">
                  <span>{item.status === 'postponed' ? t("延期原因：") : t("原因：")}</span>
                  {item.reason}
                </p>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </Modal>
  )
}
