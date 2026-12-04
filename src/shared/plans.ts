import { t, getLanguage, weekdayLabel } from './i18n'
import type {
  Checkin,
  Plan,
  PlanCheckItem,
  PlanFrequency,
  PlanItemStatus,
  PlanPriority,
  PlanSummary,
  WeekDayStat
} from './types'

export const DATE_FORMAT_HINT = 'YYYY-MM-DD'

export function localDateKey(date = new Date()): string {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

export function isValidDateStr(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const [y, m, d] = value.split('-').map(Number)
  const date = new Date(Date.UTC(y, m - 1, d))
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d
}

function dateParts(value: string): [number, number, number] {
  const [y, m, d] = value.split('-').map(Number)
  return [y, m, d]
}

export function addDays(value: string, days: number): string {
  const [y, m, d] = dateParts(value)
  const date = new Date(Date.UTC(y, m - 1, d + days))
  const yy = date.getUTCFullYear()
  const mm = String(date.getUTCMonth() + 1).padStart(2, '0')
  const dd = String(date.getUTCDate()).padStart(2, '0')
  return `${yy}-${mm}-${dd}`
}

export function diffDays(a: string, b: string): number {
  const [ay, am, ad] = dateParts(a)
  const [by, bm, bd] = dateParts(b)
  return Math.round((Date.UTC(ay, am - 1, ad) - Date.UTC(by, bm - 1, bd)) / 86_400_000)
}

export function weekdayIso(value: string): number {
  const [y, m, d] = dateParts(value)
  const day = new Date(Date.UTC(y, m - 1, d)).getUTCDay()
  return day === 0 ? 7 : day
}

export function dateRange(from: string, to: string, cap = 1000): string[] {
  if (!isValidDateStr(from) || !isValidDateStr(to) || from > to) return []
  const dates: string[] = []
  let cursor = from
  let guard = 0
  while (cursor <= to && guard < cap) {
    dates.push(cursor)
    cursor = addDays(cursor, 1)
    guard += 1
  }
  return dates
}

export function occursOn(plan: Plan, date: string): boolean {
  if (plan.archived) return false
  if (!isValidDateStr(date)) return false
  if (date < plan.startDate) return false
  if (plan.endDate && date > plan.endDate) return false
  if (plan.cancelledFrom && date >= plan.cancelledFrom) return false
  const freq = plan.frequency
  if (freq.type === 'once') return date === plan.startDate
  if (freq.type === 'daily') return true
  if (freq.type === 'weekly') {
    const weekdays = freq.weekdays && freq.weekdays.length ? freq.weekdays : [1]
    return weekdays.includes(weekdayIso(date))
  }
  if (freq.type === 'interval') {
    const interval = Math.max(1, Math.floor(freq.intervalDays || 1))
    const delta = diffDays(date, plan.startDate)
    return delta >= 0 && delta % interval === 0
  }
  return false
}

export function planOccurrenceDates(plan: Plan, from: string, to: string, cap = 2000): string[] {
  const end = plan.endDate && plan.endDate < to ? plan.endDate : to
  return dateRange(from, end, cap).filter((date) => occursOn(plan, date))
}

export function occurrenceKey(plan: Plan, date: string): string {
  return plan.frequency.type === 'once' ? 'once' : date
}

export function checkinKey(planId: string, date: string): string {
  return `${planId}|${date}`
}

export function planPriority(plan: Plan): PlanPriority {
  return plan.priority || 'normal'
}

export function recordStatus(record?: Checkin | null): PlanItemStatus {
  if (!record) return 'pending'
  if (record.done || record.status === 'done') return 'done'
  return record.status || 'pending'
}

export function isDoneRecord(record?: Checkin | null): boolean {
  return recordStatus(record) === 'done'
}

export function buildOccurrenceMap(checkins: Checkin[]): Map<string, Checkin> {
  const map = new Map<string, Checkin>()
  for (const checkin of checkins) {
    if (!checkin?.planId || !checkin.date) continue
    map.set(checkinKey(checkin.planId, checkin.date), checkin)
  }
  return map
}

export function buildDoneSet(checkins: Checkin[]): Set<string> {
  const set = new Set<string>()
  for (const checkin of checkins) {
    if (isDoneRecord(checkin)) set.add(checkinKey(checkin.planId, checkin.date))
  }
  return set
}

export function isChecked(doneSet: Set<string>, planId: string, date: string): boolean {
  return doneSet.has(checkinKey(planId, date))
}

const PRIORITY_WEIGHT: Record<PlanPriority, number> = { high: 0, normal: 1, low: 2 }

function sortItems(items: PlanCheckItem[]): PlanCheckItem[] {
  return items.sort((a, b) => {
    const priority = PRIORITY_WEIGHT[a.priority] - PRIORITY_WEIGHT[b.priority]
    if (priority !== 0) return priority
    if (a.currentDate !== b.currentDate) return a.currentDate.localeCompare(b.currentDate)
    return a.title.localeCompare(b.title)
  })
}

function makeItem(
  plan: Plan,
  originalDate: string,
  currentDate: string,
  status: PlanItemStatus,
  record?: Checkin
): PlanCheckItem {
  return {
    planId: plan.id,
    title: plan.title,
    date: originalDate,
    currentDate,
    kind: plan.kind,
    priority: planPriority(plan),
    status,
    postponedFrom: currentDate !== originalDate ? originalDate : undefined,
    completedAt: record?.completedAt,
    completedDate: record?.completedDate,
    note: record?.note,
    reason: record?.reason,
    progress: record?.progress,
    updatedAt: record?.updatedAt
  }
}

/** Recent plan records for the review/history dialog (newest first). */
export function planHistoryItems(
  plans: Plan[],
  checkins: Checkin[],
  planId?: string,
  limit = 90
): PlanCheckItem[] {
  const byId = new Map(plans.map((plan) => [plan.id, plan]))
  const items: PlanCheckItem[] = []
  for (const record of checkins) {
    if (planId && record.planId !== planId) continue
    const plan = byId.get(record.planId)
    if (!plan) continue
    items.push({
      planId: plan.id,
      title: plan.title,
      date: record.date,
      currentDate: record.postponedTo || record.date,
      kind: plan.kind,
      priority: planPriority(plan),
      status: recordStatus(record),
      postponedFrom: record.postponedTo ? record.date : undefined,
      completedAt: record.completedAt,
      completedDate: record.completedDate,
      note: record.note,
      reason: record.reason,
      progress: record.progress,
      updatedAt: record.updatedAt
    })
  }
  return items
    .sort((a, b) =>
      (b.updatedAt || b.completedAt || b.currentDate || b.date).localeCompare(
        a.updatedAt || a.completedAt || a.currentDate || a.date
      )
    )
    .slice(0, limit)
}

function isPlanActive(plan: Plan): boolean {
  return !plan.archived
}

export interface PlanProgress {
  total: number
  done: number
  rate: number
}

/** Count a schedule without the old 2,000-date enumeration limit. */
export function countPlanOccurrences(plan: Plan, from: string, to: string): number {
  if (plan.archived || !isValidDateStr(from) || !isValidDateStr(to)) return 0
  const start = from > plan.startDate ? from : plan.startDate
  let end = plan.endDate && plan.endDate < to ? plan.endDate : to
  if (plan.cancelledFrom && plan.cancelledFrom <= end) end = addDays(plan.cancelledFrom, -1)
  if (start > end) return 0
  const span = diffDays(end, start) + 1
  if (plan.frequency.type === 'once')
    return plan.startDate >= start && plan.startDate <= end ? 1 : 0
  if (plan.frequency.type === 'daily') return span
  if (plan.frequency.type === 'weekly') {
    const days = [
      ...new Set(plan.frequency.weekdays?.length ? plan.frequency.weekdays : [1])
    ].filter((d) => d >= 1 && d <= 7)
    return days.reduce((sum, day) => {
      const offset = (day - weekdayIso(start) + 7) % 7
      return sum + (offset < span ? Math.floor((span - 1 - offset) / 7) + 1 : 0)
    }, 0)
  }
  const interval = Math.max(1, Math.floor(plan.frequency.intervalDays || 1))
  const offset = (interval - (diffDays(start, plan.startDate) % interval)) % interval
  return offset < span ? Math.floor((span - 1 - offset) / interval) + 1 : 0
}

export function planProgress(plan: Plan, checkins: Checkin[], today: string): PlanProgress {
  let total = countPlanOccurrences(plan, plan.startDate, today),
    done = 0
  for (const record of buildOccurrenceMap(checkins).values()) {
    if (record.planId !== plan.id || record.date > today || !occursOn(plan, record.date)) continue
    if (recordStatus(record) === 'cancelled') total -= 1
    else if (isDoneRecord(record)) done += 1
  }
  return { total, done, rate: total ? done / total : 0 }
}

/**
 * All items visible on a given date: original occurrences + postponed items
 * arriving on this date. Postponed-out items are not shown on their original
 * date. Skipped/cancelled/done original items are included so the UI can show
 * them in adjustment/history sections.
 */
export function itemsForDate(plans: Plan[], checkins: Checkin[], date: string): PlanCheckItem[] {
  const map = buildOccurrenceMap(checkins)
  const byId = new Map(plans.filter(isPlanActive).map((plan) => [plan.id, plan]))
  const items: PlanCheckItem[] = []

  for (const plan of plans) {
    if (!isPlanActive(plan) || !occursOn(plan, date)) continue
    const record = map.get(checkinKey(plan.id, date))
    const status = recordStatus(record)
    if (status === 'postponed') {
      const target = record?.postponedTo
      if (target && target !== date) continue
      items.push(makeItem(plan, date, date, 'pending', record))
      continue
    }
    items.push(makeItem(plan, date, date, status, record))
  }

  for (const record of checkins) {
    if (recordStatus(record) !== 'postponed' || !record.postponedTo) continue
    if (record.postponedTo !== date || record.date === date) continue
    const plan = byId.get(record.planId)
    if (!plan) continue
    items.push(makeItem(plan, record.date, date, 'pending', record))
  }

  return sortItems(items)
}

export function todayDueItems(plans: Plan[], checkins: Checkin[], today: string): PlanCheckItem[] {
  return itemsForDate(plans, checkins, today).filter(
    (item) => item.status === 'pending' && item.currentDate === today
  )
}

export function todayAllItems(plans: Plan[], today: string): PlanCheckItem[] {
  return sortItems(
    plans
      .filter((plan) => isPlanActive(plan) && occursOn(plan, today))
      .map((plan) => makeItem(plan, today, today, 'pending'))
  )
}

export function overdueItems(
  plans: Plan[],
  checkins: Checkin[],
  today: string,
  backDays = 7
): PlanCheckItem[] {
  const map = buildOccurrenceMap(checkins)
  const byId = new Map(plans.filter(isPlanActive).map((plan) => [plan.id, plan]))
  const items: PlanCheckItem[] = []
  const seen = new Set<string>()
  const from = addDays(today, -backDays)

  for (let offset = backDays; offset >= 1; offset -= 1) {
    const date = addDays(today, -offset)
    for (const plan of plans) {
      if (!isPlanActive(plan) || !occursOn(plan, date)) continue
      const record = map.get(checkinKey(plan.id, date))
      const status = recordStatus(record)
      if (status === 'done' || status === 'skipped' || status === 'cancelled') continue
      if (status === 'postponed') {
        const target = record?.postponedTo
        if (target && target >= today) continue
        if (target && target < today) {
          const key = checkinKey(plan.id, date)
          if (!seen.has(key)) {
            seen.add(key)
            items.push(makeItem(plan, date, target, 'pending', record))
          }
        }
        continue
      }
      const key = checkinKey(plan.id, date)
      if (!seen.has(key)) {
        seen.add(key)
        items.push(makeItem(plan, date, date, 'pending', record))
      }
    }
  }

  // Postponed items whose original date is older than backDays but whose
  // target date is still inside the overdue window.
  for (const record of checkins) {
    if (recordStatus(record) !== 'postponed' || !record.postponedTo) continue
    if (record.postponedTo >= today || record.postponedTo < from) continue
    const plan = byId.get(record.planId)
    if (!plan) continue
    const key = checkinKey(plan.id, record.date)
    if (seen.has(key)) continue
    seen.add(key)
    items.push(makeItem(plan, record.date, record.postponedTo, 'pending', record))
  }

  return sortItems(items)
}

export function recentMissedItems(
  plans: Plan[],
  checkins: Checkin[],
  today: string,
  backDays = 3
): PlanCheckItem[] {
  const map = buildOccurrenceMap(checkins)
  const items: PlanCheckItem[] = []
  for (let offset = backDays; offset >= 1; offset -= 1) {
    const date = addDays(today, -offset)
    for (const plan of plans) {
      if (!isPlanActive(plan) || !occursOn(plan, date)) continue
      const record = map.get(checkinKey(plan.id, date))
      if (recordStatus(record) !== 'pending') continue
      items.push(makeItem(plan, date, date, 'pending', record))
    }
  }
  return sortItems(items).slice(0, 30)
}

export function buildPlanSummary(plans: Plan[], checkins: Checkin[], today: string): PlanSummary {
  const active = plans.filter(isPlanActive)
  const map = buildOccurrenceMap(checkins)
  const baseToday: PlanCheckItem[] = []
  const skipped: PlanCheckItem[] = []
  const cancelled: PlanCheckItem[] = []
  const postponedOut: PlanCheckItem[] = []

  for (const plan of active) {
    if (!occursOn(plan, today)) continue
    const record = map.get(checkinKey(plan.id, today))
    const status = recordStatus(record)
    if (status === 'skipped') {
      skipped.push(makeItem(plan, today, today, 'skipped', record))
      continue
    }
    if (status === 'cancelled') {
      cancelled.push(makeItem(plan, today, today, 'cancelled', record))
      continue
    }
    if (status === 'postponed' && record?.postponedTo && record.postponedTo !== today) {
      postponedOut.push(makeItem(plan, today, record.postponedTo, 'postponed', record))
      continue
    }
    baseToday.push(makeItem(plan, today, today, status, record))
  }

  const movedIn: PlanCheckItem[] = []
  for (const record of checkins) {
    if (recordStatus(record) !== 'postponed' || !record.postponedTo) continue
    if (record.postponedTo !== today || record.date === today) continue
    const plan = active.find((entry) => entry.id === record.planId)
    if (!plan) continue
    movedIn.push(makeItem(plan, record.date, today, 'pending', record))
  }

  const todayUnfinished = sortItems([
    ...baseToday.filter((item) => item.status === 'pending'),
    ...movedIn
  ])
  const todayActualDone = sortItems(
    checkins
      .filter((record) => isDoneRecord(record) && record.completedDate === today)
      .map((record) => {
        const plan = active.find((entry) => entry.id === record.planId)
        if (!plan) return null
        return makeItem(plan, record.date, record.postponedTo || record.date, 'done', record)
      })
      .filter((item): item is PlanCheckItem => Boolean(item))
  )

  const dueCount = baseToday.length + skipped.length + cancelled.length + postponedOut.length
  const todayDue = dueCount - cancelled.length
  const todayDone = baseToday.filter((item) => item.status === 'done').length

  const longTerm = active.filter((plan) => plan.kind === 'long')
  const progresses = longTerm
    .map((plan) => planProgress(plan, checkins, today))
    .filter((progress) => progress.total > 0)
  const longTermAvgProgress = progresses.length
    ? progresses.reduce((sum, progress) => sum + progress.rate, 0) / progresses.length
    : 0

  const week: WeekDayStat[] = []
  for (let offset = 6; offset >= 0; offset -= 1) {
    const date = addDays(today, -offset)
    const due = active.filter((plan) => {
      if (!occursOn(plan, date)) return false
      return recordStatus(map.get(checkinKey(plan.id, date))) !== 'cancelled'
    })
    const done = due.filter((plan) => isDoneRecord(map.get(checkinKey(plan.id, date)))).length
    week.push({ date, due: due.length, done })
  }

  return {
    todayDue,
    todayDone,
    todayUnfinished,
    todayMovedIn: movedIn,
    todaySkipped: skipped,
    todayCancelled: cancelled,
    todayPostponedOut: postponedOut,
    todayActualDone,
    overdue: overdueItems(active, checkins, today, 7),
    recentMissed: recentMissedItems(active, checkins, today, 3),
    longTermAvgProgress,
    week
  }
}

export function frequencyLabel(freq: PlanFrequency): string {
  if (freq.type === 'once') return t('仅一次')
  if (freq.type === 'daily') return t('每天')
  if (freq.type === 'weekly') {
    const days = (freq.weekdays && freq.weekdays.length ? freq.weekdays : [1])
      .slice()
      .sort((a, b) => a - b)
      .map((day) => weekdayLabel(day === 7 ? 0 : day))
      .join(getLanguage().startsWith('zh') ? '、' : ', ')
    return t('每{0}', { '0': days })
  }
  return t('每 {0} 天', { '0': Math.max(1, Math.floor(freq.intervalDays || 1)) })
}

export function planKindLabel(kind: Plan['kind']): string {
  return kind === 'long' ? t('长期计划') : t('日计划')
}

export function isTimeString(value: string): boolean {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(value)
}

export function minutesOfDay(time: string): number {
  if (!isTimeString(time)) return 0
  const [h, m] = time.split(':').map(Number)
  return h * 60 + m
}

export function isInQuietHours(now: Date, start: string, end: string): boolean {
  if (!isTimeString(start) || !isTimeString(end)) return false
  const current = now.getHours() * 60 + now.getMinutes()
  const s = minutesOfDay(start)
  const e = minutesOfDay(end)
  if (s === e) return false
  if (s < e) return current >= s && current < e
  return current >= s || current < e
}
