import { describe, expect, it } from 'vitest'
import type { Asset, Checkin, Plan, Snapshot, Transaction } from '../src/shared/types'
import {
  buildReportData,
  reportFilename,
  reportRangePreset,
  validateReportOptions
} from '../src/shared/reportData'
import type { ReportOptions } from '../src/shared/reportTypes'
import { buildReportHtml } from '../src/main/reportHtml'
import { testState } from './fixtures'

const TODAY = '2026-11-27'

function asset(partial: Partial<Asset> & Pick<Asset, 'id' | 'name' | 'type'>): Asset {
  return {
    id: partial.id,
    name: partial.name,
    type: partial.type,
    amountCNY: partial.amountCNY ?? 0,
    meta: partial.meta || {
      kind: 'savings',
      bank: '测试银行',
      savingsType: '活期',
      note: '敏感备注'
    },
    updatedAt: '2026-11-27T00:00:00.000Z'
  }
}

function tx(
  id: string,
  date: string,
  type: 'expense' | 'income',
  category: string,
  amountCNY: number
): Transaction {
  return {
    id,
    date,
    type,
    category,
    amount: amountCNY,
    currency: 'CNY',
    amountCNY,
    createdAt: `${date}T10:00:00.000Z`
  }
}

function snapshot(date: string, total: number): Snapshot {
  return {
    date,
    totalCNY: total,
    byTypeCNY: { savings: total, realestate: 0, investment: 0 },
    byAssetCNY: {},
    createdAt: `${date}T23:00:00.000Z`
  }
}

function plan(id: string, title: string, kind: Plan['kind'] = 'daily'): Plan {
  return {
    id,
    kind,
    title,
    startDate: '2026-11-01',
    frequency: { type: 'daily' },
    priority: 'normal',
    createdAt: '2026-11-01T00:00:00.000Z',
    archived: false
  }
}

function checkin(planId: string, date: string, status: Checkin['status']): Checkin {
  return {
    id: `${planId}-${date}-${status}`,
    planId,
    date,
    done: status === 'done',
    status,
    completedAt: status === 'done' ? `${date}T12:00:00.000Z` : undefined,
    completedDate: status === 'done' ? date : undefined
  }
}

function economyOptions(overrides: Partial<ReportOptions> = {}): ReportOptions {
  return {
    kind: 'economy',
    from: '2026-11-01',
    to: TODAY,
    sections: ['summary', 'opening', 'assets', 'categories', 'transactions', 'trend'],
    includeNotes: false,
    maskAmounts: false,
    includeAI: false,
    landscape: false,
    ...overrides
  }
}

function planOptions(overrides: Partial<ReportOptions> = {}): ReportOptions {
  return {
    kind: 'plans',
    from: '2026-11-01',
    to: '2026-11-05',
    sections: ['summary', 'goals', 'schedule', 'completions', 'exceptions', 'trend'],
    includeNotes: false,
    maskAmounts: false,
    includeAI: false,
    landscape: false,
    dateMode: 'planned',
    ...overrides
  }
}

describe('report ranges and validation', () => {
  it('calculates inclusive presets', () => {
    expect(reportRangePreset('7d', TODAY)).toEqual({ from: '2026-11-21', to: TODAY })
    expect(reportRangePreset('week', TODAY)).toEqual({ from: '2026-11-23', to: TODAY })
    expect(reportRangePreset('month', TODAY)).toEqual({ from: '2026-11-01', to: TODAY })
    expect(reportRangePreset('last-month', TODAY)).toEqual({
      from: '2026-10-01',
      to: '2026-10-31'
    })
  })

  it('rejects inverted ranges and empty sections', () => {
    expect(validateReportOptions(economyOptions({ from: '2026-11-28', to: '2026-11-01' })).ok).toBe(false)
    expect(validateReportOptions(economyOptions({ sections: [] })).ok).toBe(false)
    expect(reportFilename('economy', '2026-11-01', TODAY)).toContain('经济Con')
  })
})

describe('economy report data', () => {
  const state = testState({
    assets: [asset({ id: 'a1', name: '测试<资产>', type: 'savings', amountCNY: 1000 })],
    transactions: [
      tx('t1', '2026-11-01', 'expense', '餐饮', 50),
      tx('t2', '2026-11-05', 'income', '工资', 200),
      tx('t3', '2026-10-31', 'expense', '餐饮', 999)
    ],
    snapshots: [snapshot('2026-10-31', 900), snapshot('2026-11-01', 950), snapshot(TODAY, 1100)]
  })

  it('uses inclusive dates and computes period totals', () => {
    const data = buildReportData(state, economyOptions(), new Date(`${TODAY}T12:00:00`))
    expect(data.economy?.transactions.map((item) => item.id)).toEqual(['t1', 't2'])
    expect(data.economy?.periodExpenseCNY).toBe(50)
    expect(data.economy?.periodIncomeCNY).toBe(200)
    expect(data.economy?.opening).toMatchObject({ date: '2026-10-31', totalCNY: 900 })
    expect(data.economy?.closing).toMatchObject({ date: TODAY, totalCNY: 1100 })
    expect(data.economy?.periodDeltaCNY).toBe(200)
    expect(data.economy?.categories.find((item) => item.category === '餐饮')?.amountCNY).toBe(50)
  })

  it('applies category filters and reports missing data', () => {
    const filtered = buildReportData(
      state,
      economyOptions({ categories: ['餐饮'], from: '2026-11-02' }),
      new Date(`${TODAY}T12:00:00`)
    )
    expect(filtered.economy?.transactions).toHaveLength(0)
    expect(filtered.economy?.periodIncomeCNY).toBe(0)
    expect(filtered.warnings.some((item) => item.code === 'no-transactions')).toBe(true)
  })

  it('renders searchable Chinese HTML and escapes user content', () => {
    const data = buildReportData(state, economyOptions(), new Date(`${TODAY}T12:00:00`))
    const html = buildReportHtml(data)
    expect(html).toContain('经济Con')
    expect(html).toContain('测试&lt;资产&gt;')
    expect(html).toContain('期间摘要')
    expect(html).toContain('仅关联的收支会调整储蓄余额')
    expect(html).not.toContain('<script>')
  })
})

describe('plan report data', () => {
  const p = plan('p1', '每日阅读')
  const state = testState({
    plans: [p],
    checkins: [checkin('p1', '2026-11-02', 'done'), checkin('p1', '2026-11-03', 'skipped')]
  })
  const now = new Date(`${TODAY}T12:00:00`)

  it('computes planned-date completion and status counts', () => {
    const data = buildReportData(state, planOptions(), now)
    expect(data.plans?.due).toBe(5)
    expect(data.plans?.done).toBe(1)
    expect(data.plans?.skipped).toBe(1)
    expect(data.plans?.pending).toBe(3)
    expect(data.plans?.completionRate).toBeCloseTo(0.2, 6)
    expect(data.plans?.showRates).toBe(true)
  })

  it('supports actual completion date mode without a completion rate', () => {
    const data = buildReportData(state, planOptions({ dateMode: 'actual' }), now)
    expect(data.plans?.completions).toHaveLength(1)
    expect(data.plans?.showRates).toBe(false)
    expect(data.plans?.due).toBe(1)
  })

  it('includes completion notes only when includeNotes is enabled', () => {
    const withNote = testState({
      plans: [p],
      checkins: [
        {
          ...checkin('p1', '2026-11-02', 'done'),
          note: '完成了第一章',
          reason: '延期原因'
        }
      ]
    })
    const withNotes = buildReportData(withNote, planOptions({ includeNotes: true }), now)
    const withoutNotes = buildReportData(withNote, planOptions({ includeNotes: false }), now)
    expect(withNotes.plans?.completions[0].note).toBe('完成了第一章')
    expect(withNotes.plans?.completions[0].reason).toBe('延期原因')
    expect(withoutNotes.plans?.completions[0].note).toBeUndefined()
    expect(withoutNotes.plans?.completions[0].reason).toBeUndefined()
  })

  it('handles future ranges and status filters', () => {
    const future = buildReportData(
      state,
      planOptions({ from: '2026-11-28', to: '2026-12-05' }),
      now
    )
    expect(future.plans?.futureOnly).toBe(true)
    expect(future.plans?.showRates).toBe(false)
    const filtered = buildReportData(
      state,
      planOptions({ planStatuses: ['done'] }),
      now
    )
    expect(filtered.plans?.done).toBe(1)
    expect(filtered.plans?.showRates).toBe(false)
    expect(filtered.warnings.some((item) => item.code === 'subset-filter')).toBe(true)
  })
})

describe('V1.4.1 progress summaries in reports', () => {
  it('keeps historical completions after schedule changes and respects the notes switch', () => {
    const p = plan('edited', '修订了频次的计划')
    p.startDate = '2026-12-01'
    p.frequency = { type: 'once' }
    const record = checkin(p.id, '2026-11-03', 'done')
    record.note = '私有最终总结'
    record.progress = [{ id: 'step', text: '私有推进内容', createdAt: '', updatedAt: '' }]
    const state = testState({ plans: [p], checkins: [record] })
    const data = buildReportData(state, planOptions({ includeNotes: true }), new Date(`${TODAY}T12:00:00`))
    expect(data.plans?.completions).toHaveLength(1)
    expect(data.plans?.completions[0].note).toBe('推进1：私有推进内容\n完成总结：私有最终总结')
    expect(buildReportHtml(data)).toContain('推进1：私有推进内容')
    const privateData = buildReportData(state, planOptions({ includeNotes: false }), new Date(`${TODAY}T12:00:00`))
    expect(privateData.plans?.completions[0].note).toBeUndefined()
    expect(buildReportHtml(privateData)).not.toContain('私有推进内容')
  })
})
