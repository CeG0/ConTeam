import { t } from './i18n'
import type { Checkin, Plan } from './types'
import {
  addDays,
  buildOccurrenceMap,
  countPlanOccurrences,
  diffDays,
  isDoneRecord,
  isValidDateStr,
  localDateKey,
  occursOn,
  recordStatus
} from './plans'

export type HistoryUnit = 'auto' | 'day' | 'month' | 'year'
export type CompletionBasis = 'scheduled' | 'actual'
export interface HistoryBucket {
  key: string
  from: string
  to: string
  due: number
  done: number
}
export function firstPlanDate(plans: Plan[], checkins: Checkin[], today = localDateKey()): string {
  const dates = [
    ...plans.flatMap((p) => [p.startDate, p.createdAt ? localDateKey(new Date(p.createdAt)) : '']),
    ...checkins.map((r) => r.date)
  ].filter((date) => isValidDateStr(date) && date <= today)
  return dates.length ? dates.reduce((a, b) => (a < b ? a : b)) : today
}

/** Aggregate all stored history by calendar buckets, with no silent date truncation. */
export function planCompletionHistory(
  plans: Plan[],
  checkins: Checkin[],
  from: string,
  to: string,
  unit: HistoryUnit = 'auto',
  basis: CompletionBasis = 'scheduled'
): { unit: Exclude<HistoryUnit, 'auto'>; buckets: HistoryBucket[]; done: number; due: number } {
  if (!isValidDateStr(from) || !isValidDateStr(to)) throw new Error(t('日期格式应为 YYYY-MM-DD'))
  if (from > to) throw new Error(t('开始日期不能晚于结束日期'))
  const days = diffDays(to, from) + 1
  const resolved = unit === 'auto' ? (days <= 62 ? 'day' : days <= 730 ? 'month' : 'year') : unit
  const length = resolved === 'year' ? 4 : resolved === 'month' ? 7 : 10
  const buckets: HistoryBucket[] = []
  let cursor = from
  while (cursor <= to) {
    if (buckets.length >= 3660) throw new Error(t('所选范围的柱数过多，请改为按月或按年查看'))
    const [year, month] = cursor.split('-').map(Number)
    const next =
      resolved === 'year'
        ? `${String(year + 1).padStart(4, '0')}-01-01`
        : resolved === 'month'
          ? `${String(month === 12 ? year + 1 : year).padStart(4, '0')}-${String(month === 12 ? 1 : month + 1).padStart(2, '0')}-01`
          : addDays(cursor, 1)
    const end = addDays(next, -1)
    buckets.push({
      key: cursor.slice(0, length),
      from: cursor,
      to: end < to ? end : to,
      due: 0,
      done: 0
    })
    cursor = next
  }
  const byKey = new Map(buckets.map((b) => [b.key, b]))
  for (const bucket of buckets)
    for (const plan of plans) bucket.due += countPlanOccurrences(plan, bucket.from, bucket.to)
  const byId = new Map(plans.map((p) => [p.id, p]))
  for (const record of buildOccurrenceMap(checkins).values()) {
    const plan = byId.get(record.planId)
    if (!plan || !isValidDateStr(record.date)) continue
    if (record.date >= from && record.date <= to) {
      const bucket = byKey.get(record.date.slice(0, length))!
      const scheduled = occursOn(plan, record.date)
      if (recordStatus(record) === 'cancelled') {
        if (scheduled) bucket.due -= 1
      } else if (!scheduled) bucket.due += 1 // Preserve known occurrences after a schedule edit/archive.
    }
    const completed =
      basis === 'actual'
        ? record.completedDate ||
          (record.completedAt ? localDateKey(new Date(record.completedAt)) : record.date)
        : record.date
    if (isDoneRecord(record) && isValidDateStr(completed) && completed >= from && completed <= to)
      byKey.get(completed.slice(0, length))!.done += 1
  }
  return {
    unit: resolved,
    buckets,
    done: buckets.reduce((n, b) => n + b.done, 0),
    due: buckets.reduce((n, b) => n + b.due, 0)
  }
}
