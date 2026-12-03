import { describe, expect, it } from 'vitest'
import type { Checkin, Plan } from '../src/shared/types'
import {
  buildPlanSummary,
  itemsForDate,
  occursOn,
  planHistoryItems,
  planProgress
} from '../src/shared/plans'

const TODAY = '2026-11-27'
const TOMORROW = '2026-11-28'
const YESTERDAY = '2026-11-26'

function plan(partial: Partial<Plan> & Pick<Plan, 'frequency' | 'title'>): Plan {
  return {
    id: partial.id || partial.title,
    kind: partial.kind || 'daily',
    title: partial.title,
    description: partial.description,
    startDate: partial.startDate || TODAY,
    endDate: partial.endDate,
    frequency: partial.frequency,
    priority: partial.priority || 'normal',
    cancelledFrom: partial.cancelledFrom,
    createdAt: '2026-11-26T00:00:00.000Z',
    archived: false
  }
}

function record(
  planId: string,
  date: string,
  status: Checkin['status'],
  extra: Partial<Checkin> = {}
): Checkin {
  return {
    id: `${planId}-${date}-${status}`,
    planId,
    date,
    done: status === 'done',
    status,
    completedAt: status === 'done' ? `${date}T10:00:00.000Z` : undefined,
    completedDate: status === 'done' ? date : undefined,
    ...extra
  }
}

describe('plan occurrence statuses', () => {
  it('counts done, skipped and postponed-out separately', () => {
    const donePlan = plan({ id: 'done', title: '完成', frequency: { type: 'daily' } })
    const skipPlan = plan({ id: 'skip', title: '跳过', frequency: { type: 'weekly', weekdays: [5] } })
    const postponePlan = plan({ id: 'post', title: '延期', frequency: { type: 'daily' } })
    const cancelPlan = plan({ id: 'cancel', title: '取消', frequency: { type: 'daily' } })
    const checkins = [
      record('done', TODAY, 'done'),
      record('skip', TODAY, 'skipped', { reason: '临时加班' }),
      record('post', TODAY, 'postponed', { postponedTo: TOMORROW }),
      record('cancel', TODAY, 'cancelled')
    ]
    const summary = buildPlanSummary(
      [donePlan, skipPlan, postponePlan, cancelPlan],
      checkins,
      TODAY
    )
    expect(summary.todayDue).toBe(3) // cancelled excluded
    expect(summary.todayDone).toBe(1)
    expect(summary.todaySkipped).toHaveLength(1)
    expect(summary.todayPostponedOut).toHaveLength(1)
    expect(summary.todayCancelled).toHaveLength(1)
    expect(summary.todayUnfinished).toHaveLength(0)
    expect(summary.todayActualDone).toHaveLength(1)
  })

  it('moves a postponed item to its target date without duplicating it', () => {
    const p = plan({ id: 'post', title: '延期', frequency: { type: 'daily' } })
    const postponed = record('post', TODAY, 'postponed', { postponedTo: TOMORROW })
    expect(itemsForDate([p], [postponed], TODAY).some((item) => item.status === 'pending')).toBe(false)
    const tomorrow = itemsForDate([p], [postponed], TOMORROW)
    const moved = tomorrow.find((item) => item.date === TODAY)
    expect(moved).toMatchObject({
      planId: 'post',
      date: TODAY,
      currentDate: TOMORROW,
      status: 'pending'
    })
  })

  it('keeps a completion note and a separate postpone reason', () => {
    const donePlan = plan({ id: 'done-note', title: '完成总结', frequency: { type: 'daily' } })
    const postPlan = plan({ id: 'post-note', title: '延期原因', frequency: { type: 'daily' } })
    const checkins = [
      record('done-note', TODAY, 'done', {
        note: '完成了初稿',
        reason: '之前的延期原因'
      }),
      record('post-note', TODAY, 'postponed', {
        postponedTo: TOMORROW,
        reason: '今天时间不够'
      })
    ]
    const summary = buildPlanSummary([donePlan, postPlan], checkins, TODAY)
    expect(summary.todayActualDone[0].note).toBe('完成了初稿')
    expect(summary.todayActualDone[0].reason).toBe('之前的延期原因')
    const moved = itemsForDate([postPlan], checkins, TOMORROW).find(
      (item) => item.date === TODAY
    )
    expect(moved?.reason).toBe('今天时间不够')
  })

  it('builds a review history with notes and reasons', () => {
    const p = plan({ id: 'history', title: '历史', frequency: { type: 'daily' } })
    const history = planHistoryItems(
      [p],
      [record('history', TODAY, 'done', { note: '完成总结' })],
      'history'
    )
    expect(history).toHaveLength(1)
    expect(history[0]).toMatchObject({
      planId: 'history',
      status: 'done',
      note: '完成总结'
    })
  })

  it('does not treat skipped/cancelled items as overdue or missed', () => {
    const p = plan({ id: 'p', title: '计划', startDate: YESTERDAY, frequency: { type: 'daily' } })
    const checkins = [record('p', YESTERDAY, 'skipped')]
    const summary = buildPlanSummary([p], checkins, TODAY)
    expect(summary.overdue.some((item) => item.date === YESTERDAY)).toBe(false)
    expect(summary.recentMissed.some((item) => item.date === YESTERDAY)).toBe(false)
  })

  it('excludes cancelled instances from progress and stops future occurrences', () => {
    const p = plan({
      id: 'p',
      title: '长期',
      kind: 'long',
      startDate: TODAY,
      frequency: { type: 'daily' },
      cancelledFrom: TOMORROW
    })
    const checkins = [record('p', TODAY, 'cancelled')]
    const progress = planProgress(p, checkins, TODAY)
    expect(progress.total).toBe(0)
    expect(occursOn(p, TOMORROW)).toBe(false)
    const future = plan({
      id: 'future',
      title: '未来',
      frequency: { type: 'daily' },
      cancelledFrom: TODAY
    })
    expect(occursOn(future, TODAY)).toBe(false)
  })

  it('sorts high-priority items first', () => {
    const low = plan({ id: 'low', title: '低优先', priority: 'low', frequency: { type: 'daily' } })
    const high = plan({ id: 'high', title: '高优先', priority: 'high', frequency: { type: 'daily' } })
    const items = itemsForDate([low, high], [], TODAY)
    expect(items[0].planId).toBe('high')
  })

  it('tracks actual completion date separately from the planned date', () => {
    const p = plan({ id: 'p', title: '补做', startDate: TOMORROW, frequency: { type: 'daily' } })
    const done = record('p', TOMORROW, 'done', {
      completedAt: `${TODAY}T23:00:00.000Z`,
      completedDate: TODAY
    })
    const todaySummary = buildPlanSummary([p], [done], TODAY)
    expect(todaySummary.todayActualDone[0]).toMatchObject({
      planId: 'p',
      date: TOMORROW,
      completedDate: TODAY
    })
    const report = buildPlanSummary([p], [done], TOMORROW)
    expect(report.todayDone).toBe(1)
  })
})
