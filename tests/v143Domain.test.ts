import { afterEach, describe, expect, it } from 'vitest'
import {
  countPlanOccurrences,
  planOccurrenceDates,
  planProgress,
  localDateKey,
  addDays,
  buildPlanSummary
} from '../src/shared/plans'
import { firstPlanDate, planCompletionHistory } from '../src/shared/planStats'
import {
  categoryLabel,
  savingsTypeLabel,
  cleanCategory,
  transactionCategories,
  savingsCategories
} from '../src/shared/categories'
import { setLanguage } from '../src/shared/i18n'
import { buildReportData } from '../src/shared/reportData'
import { buildReportHtml } from '../src/main/reportHtml'
import { testState } from './fixtures'
import type { Plan, Checkin, Transaction } from '../src/shared/types'
const plan = (overrides: Partial<Plan> = {}): Plan => ({
  id: 'p',
  title: 'Goal',
  kind: 'long',
  startDate: '2018-01-01',
  frequency: { type: 'daily' },
  createdAt: '2018-01-01T12:00:00Z',
  archived: false,
  ...overrides
})
const tx = (
  id: string,
  category: string,
  amountCNY: number,
  type: Transaction['type'] = 'expense',
  date = '2026-12-03'
): Transaction => ({
  id,
  category,
  amountCNY,
  type,
  date,
  amount: amountCNY,
  currency: 'CNY',
  createdAt: ''
})
afterEach(() => setLanguage('zh-CN'))

describe('V1.4.3 custom categories and persisted report totals', () => {
  it('groups exact custom names separately, keeps transaction types separate and uses recorded CNY amounts', () => {
    const items = [
      tx('1', '学习材料', 12.34),
      tx('2', '学习材料', 3.21),
      tx('3', '宠物', 10),
      tx('4', '其他', 1),
      tx('5', '__proto__', 2),
      tx('6', '学习材料', 500, 'income'),
      tx('7', '宠物', 100, 'expense', '2026-11-01')
    ]
    expect(transactionCategories(items, 'expense', '2026-12-01', '2026-12-03')).toEqual([
      { category: '学习材料', amountCNY: 15.55, count: 2 },
      { category: '宠物', amountCNY: 10, count: 1 },
      { category: '__proto__', amountCNY: 2, count: 1 },
      { category: '其他', amountCNY: 1, count: 1 }
    ])
    const state = testState({ transactions: items })
    const report = buildReportData(state, {
      kind: 'economy',
      from: '2026-12-01',
      to: '2026-12-03',
      sections: ['categories'],
      includeNotes: false,
      includeAI: false,
      maskAmounts: false,
      landscape: false
    })
    expect(
      report.economy?.categories.find((r) => r.category === '学习材料' && r.type === 'expense')
    ).toMatchObject({ amountCNY: 15.55, count: 2 })
    expect(
      report.economy?.categories.find((r) => r.category === '学习材料' && r.type === 'income')
        ?.amountCNY
    ).toBe(500)
    expect(buildReportHtml(report)).toContain('学习材料')
  })
  it('normalizes category boundaries without truncating or translating user names', () => {
    expect(cleanCategory('  学习材料  ')).toBe('学习材料')
    expect(cleanCategory(undefined)).toBe('其他')
    expect(() => cleanCategory(' '.repeat(10))).toThrow('请填写')
    expect(() => cleanCategory('a'.repeat(31))).toThrow('30')
    expect(() => cleanCategory({})).toThrow('格式')
    setLanguage('en-US')
    expect(categoryLabel('设置')).toBe('设置')
    expect(savingsTypeLabel('设置')).toBe('设置')
    expect(categoryLabel('餐饮')).toBe('Food and dining')
  })
  it('aggregates custom savings product names separately', () => {
    const state = testState()
    const asset = (id: string, savingsType: string, amountCNY: number) => ({
      id,
      name: id,
      type: 'savings' as const,
      amountCNY,
      createdAt: '',
      updatedAt: '',
      meta: { kind: 'savings' as const, bank: '工商银行', savingsType }
    })
    state.assets = [
      asset('a', '项目保障金', 500),
      asset('b', '项目保障金', 200),
      asset('c', '其他', 100)
    ]
    expect(savingsCategories(state.assets)).toEqual([
      { category: '项目保障金', amountCNY: 700, count: 2 },
      { category: '其他', amountCNY: 100, count: 1 }
    ])
  })
})

describe('V1.4.3 full plan history', () => {
  it.each([
    { type: 'once' },
    { type: 'daily' },
    { type: 'weekly', weekdays: [1, 3, 7] },
    { type: 'interval', intervalDays: 9 }
  ] as Plan['frequency'][])(
    'counts clipped occurrences without enumerating every date: %j',
    (frequency) => {
      const p = plan({
        startDate: '2024-02-01',
        frequency,
        endDate: '2024-08-15',
        cancelledFrom: '2024-07-13'
      })
      for (const [from, to] of [
        ['2024-01-01', '2024-12-31'],
        ['2024-03-04', '2024-04-23'],
        ['2025-01-01', '2025-02-01']
      ])
        expect(countPlanOccurrences(p, from, to)).toBe(planOccurrenceDates(p, from, to).length)
    }
  )
  it('keeps long-term progress beyond 2,000 days and deduplicates records', () => {
    const p = plan()
    const done: Checkin = { id: 'c', planId: p.id, date: '2026-12-01', done: true }
    const canceled: Checkin = {
      id: 'd',
      planId: p.id,
      date: '2026-12-02',
      done: false,
      status: 'cancelled'
    }
    const progress = planProgress(p, [done, { ...done, id: 'duplicate' }, canceled], '2026-12-03')
    expect(progress.total).toBe(3258)
    expect(progress.done).toBe(1)
    expect(progress.rate).toBeCloseTo(1 / 3258)
  })
  it('groups years of history and distinguishes scheduled and actual completion dates', () => {
    const p = plan()
    const records: Checkin[] = [
      { id: '1', planId: 'p', date: '2018-01-01', done: true, completedDate: '2018-01-02' },
      { id: '2', planId: 'p', date: '2026-11-30', done: true, completedDate: '2026-12-02' },
      {
        id: '3',
        planId: 'p',
        date: '2026-12-01',
        done: false,
        progress: [{ id: 's', text: 'Progress only', createdAt: '', updatedAt: '' }]
      },
      { id: '4', planId: 'p', date: '2026-12-02', done: false, status: 'cancelled' }
    ]
    const all = planCompletionHistory([p], records, '2018-01-01', '2026-12-03')
    expect(all.unit).toBe('year')
    expect(all.buckets).toHaveLength(9)
    expect(all.done).toBe(2)
    expect(all.due).toBe(3258)
    expect(
      planCompletionHistory([p], records, '2026-12-01', '2026-12-03', 'day', 'scheduled').done
    ).toBe(0)
    expect(
      planCompletionHistory([p], records, '2026-12-01', '2026-12-03', 'day', 'actual').buckets.map(
        (b) => b.done
      )
    ).toEqual([0, 1, 0])
    expect(firstPlanDate([p], records, '2026-12-03')).toBe('2018-01-01')
  })
  it('retains recorded completions after editing a schedule and never invents progress completions', () => {
    const p = plan({ startDate: '2027-01-01' })
    const done: Checkin = { id: 'c', planId: 'p', date: '2026-12-01', done: true }
    expect(
      planCompletionHistory([p], [done, { ...done, id: 'same' }], '2026-12-01', '2026-12-03')
    ).toMatchObject({ due: 1, done: 1 })
  })
  it('rejects invalid ranges and excessive daily columns instead of truncating history', () => {
    expect(() => planCompletionHistory([], [], '2026-02-30', '2026-03-01')).toThrow('日期')
    expect(() => planCompletionHistory([], [], '2026-12-03', '2026-01-01')).toThrow('开始')
    expect(() => planCompletionHistory([], [], '2000-01-01', '2026-12-03', 'day')).toThrow('柱数')
    expect(
      planCompletionHistory([], [], '2024-02-28', '2024-03-01', 'month').buckets.map((b) => [
        b.from,
        b.to
      ])
    ).toEqual([
      ['2024-02-28', '2024-02-29'],
      ['2024-03-01', '2024-03-01']
    ])
  })
  it('keeps every overdue occurrence visible to the pending card and its paginated details', () => {
    const today = localDateKey()
    const plans = Array.from({ length: 60 }, (_, i) =>
      plan({ id: String(i), startDate: addDays(today, -1), frequency: { type: 'once' } })
    )
    expect(buildPlanSummary(plans, [], today).overdue).toHaveLength(60)
  })
})
