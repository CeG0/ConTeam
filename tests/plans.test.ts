import { describe, expect, it } from 'vitest'
import type { Checkin, Plan } from '../src/shared/types'
import {
  addDays,
  buildPlanSummary,
  frequencyLabel,
  localDateKey,
  occursOn,
  planProgress,
  recentMissedItems,
  weekdayIso
} from '../src/shared/plans'

const TODAY = '2026-11-27' // Friday

function plan(partial: Partial<Plan> & Pick<Plan, 'frequency'>): Plan {
  return {
    id: partial.id || 'plan-1',
    kind: partial.kind || 'daily',
    title: partial.title || '测试计划',
    description: partial.description,
    startDate: partial.startDate || '2026-11-25',
    endDate: partial.endDate,
    frequency: partial.frequency,
    createdAt: '2026-11-25T00:00:00.000Z',
    archived: partial.archived || false
  }
}

function checkin(planId: string, date: string): Checkin {
  return { id: `${planId}-${date}`, planId, date, done: true, completedAt: '2026-11-27T12:00:00.000Z' }
}

describe('plan frequency semantics', () => {
  it('handles once / daily / weekly / interval', () => {
    expect(occursOn(plan({ frequency: { type: 'once' }, startDate: TODAY }), TODAY)).toBe(true)
    expect(occursOn(plan({ frequency: { type: 'once' }, startDate: '2026-11-26' }), TODAY)).toBe(false)
    expect(occursOn(plan({ frequency: { type: 'daily' } }), TODAY)).toBe(true)
    expect(occursOn(plan({ frequency: { type: 'weekly', weekdays: [1, 3, 5] } }), TODAY)).toBe(true)
    expect(occursOn(plan({ frequency: { type: 'weekly', weekdays: [1, 3] } }), TODAY)).toBe(false)
    expect(occursOn(plan({ frequency: { type: 'interval', intervalDays: 2 } }), TODAY)).toBe(true)
    expect(occursOn(plan({ frequency: { type: 'interval', intervalDays: 2 } }), '2026-11-26')).toBe(false)
  })

  it('respects start and end dates', () => {
    const p = plan({ frequency: { type: 'daily' }, startDate: '2026-11-26', endDate: '2026-11-26' })
    expect(occursOn(p, '2026-11-25')).toBe(false)
    expect(occursOn(p, '2026-11-26')).toBe(true)
    expect(occursOn(p, '2026-11-27')).toBe(false)
  })

  it('uses Monday-first ISO weekdays', () => {
    expect(weekdayIso('2026-11-27')).toBe(5)
    expect(weekdayIso('2026-11-30')).toBe(1)
  })

  it('formats frequency labels', () => {
    expect(frequencyLabel({ type: 'daily' })).toBe('每天')
    expect(frequencyLabel({ type: 'weekly', weekdays: [1, 3, 5] })).toBe('每周一、周三、周五')
    expect(frequencyLabel({ type: 'interval', intervalDays: 3 })).toBe('每 3 天')
  })
})

describe('plan summary and progress', () => {
  const daily = plan({ id: 'p1', title: '每日复盘', frequency: { type: 'daily' } })
  const weekly = plan({
    id: 'p2',
    title: '健身',
    kind: 'long',
    frequency: { type: 'weekly', weekdays: [1, 3, 5] }
  })

  it('computes today and progress from check-ins', () => {
    const checkins = [checkin('p1', TODAY), checkin('p2', '2026-11-25')]
    const summary = buildPlanSummary([daily, weekly], checkins, TODAY)
    expect(summary.todayDue).toBe(2)
    expect(summary.todayDone).toBe(1)
    expect(summary.todayUnfinished).toHaveLength(1)
    const progress = planProgress(weekly, checkins, TODAY)
    expect(progress.total).toBe(2)
    expect(progress.done).toBe(1)
    expect(progress.rate).toBeCloseTo(0.5, 6)
  })

  it('finds recent missed items for the evening prompt', () => {
    const missed = recentMissedItems([daily], [], TODAY, 3)
    expect(missed.map((item) => item.date)).toContain('2026-11-26')
    expect(missed.every((item) => item.date < TODAY)).toBe(true)
  })

  it('supports date arithmetic across month boundaries', () => {
    expect(addDays('2026-11-30', 1)).toBe('2026-12-01')
    expect(localDateKey(new Date(2026, 10, 27))).toBe('2026-11-27')
  })
})
