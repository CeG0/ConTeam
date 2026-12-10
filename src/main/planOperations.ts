import { t } from '../shared/i18n'
import { isValidDateStr, localDateKey, occursOn, recordStatus } from '../shared/plans'
import { editProgress, MAX_PLAN_NOTE_LENGTH, MAX_PROGRESS_ENTRIES } from '../shared/planRecords'
import type { AppState, Checkin, Plan } from '../shared/types'
import type { OccurrenceUpdateInput, PlanRecordInput } from '../shared/api'
import { randomId } from './util'
import { addNotification } from './notificationCenter'
import { healthFollowUp, sameHealthPlan } from '../shared/healthPlans'

function updateHealthReminder(draft: AppState, plan: Plan, date: string, done: boolean): void {
  const dedupeKey = `health|${plan.id}|${date}`
  if (!done) {
    draft.notifications = draft.notifications.filter((item) => item.dedupeKey !== dedupeKey)
    return
  }
  const followUp = healthFollowUp(plan)
  if (!followUp || draft.health.records.some((item) => sameHealthPlan(item.plan, { planId: plan.id, date }))) return
  addNotification(draft, {
    kind: 'health',
    title: t('健康记录提醒'),
    body: followUp === 'exam' ? t('体检计划已完成，可以在健康 Con 导入体检数据。') : t('就医计划已完成，可以在健康 Con 补录身体异常和治疗经过。'),
    page: 'health',
    date,
    planId: plan.id,
    dedupeKey
  })
}

export function applyOccurrenceStatus(
  draft: AppState,
  plan: Plan,
  date: string,
  status: OccurrenceUpdateInput['status'],
  options: { note?: string; reason?: string; postponedTo?: string } = {}
): void {
  const existing = draft.checkins.find(
    (item) => item.planId === plan.id && item.date === date
  )
  if (status === 'pending') {
    if (existing && !existing.progress?.length && !existing.note) {
      draft.checkins = draft.checkins.filter((item) => item.id !== existing.id)
    } else if (existing) {
      existing.done = false
      delete existing.status
      delete existing.completedAt
      delete existing.completedDate
      delete existing.postponedTo
      existing.updatedAt = nextRecordTime(existing.updatedAt)
    }
    updateHealthReminder(draft, plan, date, false)
    return
  }
  const now = new Date(nextRecordTime(existing?.updatedAt))
  let record: Checkin
  if (existing) {
    record = existing
  } else {
    record = {
      id: randomId('checkin-'),
      planId: plan.id,
      date,
      done: false
    }
    draft.checkins.push(record)
  }
  record.status = status
  record.done = status === 'done'
  record.updatedAt = now.toISOString()
  if (status === 'done') {
    record.completedAt = now.toISOString()
    record.completedDate = localDateKey(now)
    if (options.note) record.note = options.note
  } else {
    delete record.completedAt
    delete record.completedDate
    delete record.note
  }
  if (status === 'postponed') {
    record.postponedTo = options.postponedTo
  } else {
    delete record.postponedTo
  }
  if (options.reason) record.reason = options.reason
  else if (status !== 'done' && status !== 'postponed') delete record.reason
  updateHealthReminder(draft, plan, date, status === 'done')
}

export function nextRecordTime(previous?: string): string {
  const last = Date.parse(previous || '')
  return new Date(Math.max(Date.now(), Number.isFinite(last) ? last + 1 : 0)).toISOString()
}

export function savePlanRecord(draft: AppState, input: PlanRecordInput): void {
  if (!input || typeof input !== 'object' || !['advance', 'complete', 'edit'].includes(input.mode)) {
    throw new Error(t("计划记录参数无效"))
  }
  const planId = typeof input.planId === 'string' ? input.planId.trim().slice(0, 80) : ''
  const date = typeof input.date === 'string' ? input.date.trim().slice(0, 10) : ''
  if (!isValidDateStr(date)) throw new Error(t("日期格式无效"))
  if (date > localDateKey()) throw new Error(t("不能提前操作未来计划"))
  const note = typeof input.note === 'string' ? input.note.trim() : ''
  const newProgress = typeof input.newProgress === 'string' ? input.newProgress.trim() : ''
  if (note.length > MAX_PLAN_NOTE_LENGTH || newProgress.length > MAX_PLAN_NOTE_LENGTH) {
    throw new Error(t("总结或单条推进内容不能超过 {0} 个字符", {"0": MAX_PLAN_NOTE_LENGTH}))
  }
  if (input.mode === 'advance' && !newProgress) throw new Error(t("请填写本次推进情况"))
  const plan = draft.plans.find((item) => item.id === planId)
  if (!plan) throw new Error(t("计划不存在"))
  let record = draft.checkins.find((item) => item.planId === planId && item.date === date)
  if (!record && !occursOn(plan, date)) throw new Error(t("该日期不在此计划的执行范围内"))
  if ((record?.updatedAt || undefined) !== (input.expectedUpdatedAt || undefined)) {
    throw new Error(t("记录已被更新，请关闭后重新打开，以免覆盖新内容"))
  }
  if (input.mode === 'edit' && !record) throw new Error(t("计划记录不存在"))
  if (input.mode !== 'edit' && record && ['done', 'skipped', 'cancelled'].includes(recordStatus(record))) {
    throw new Error(t("该次计划已结束，请从计划记录中编辑内容或先恢复待办"))
  }
  const now = nextRecordTime(record?.updatedAt)
  const progress = editProgress(input.progress, record?.progress || [], now)
  if (newProgress) {
    if (progress.length >= MAX_PROGRESS_ENTRIES) throw new Error(t("每次计划最多保留 {0} 条推进记录", {"0": MAX_PROGRESS_ENTRIES}))
    progress.push({ id: randomId('progress-'), text: newProgress, createdAt: now, updatedAt: now })
  }
  if (!record) {
    record = { id: randomId('checkin-'), planId, date, done: false }
    draft.checkins.push(record)
  }
  record.progress = progress
  record.note = note || undefined
  record.updatedAt = now
  if (input.mode === 'complete') {
    record.done = true
    record.status = 'done'
    record.completedAt = now
    record.completedDate = localDateKey(new Date(now))
    updateHealthReminder(draft, plan, date, true)
  }
}
