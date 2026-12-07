import { describe, expect, it } from 'vitest'
import type { Asset, DerivedSummary, Plan, PublicSettings, Transaction } from '../src/shared/types'
import { buildContextObject, type PromptContext } from '../src/shared/prompts'
import { buildPlanSummary } from '../src/shared/plans'
import { testSettings } from './fixtures'

const plan: Plan = {
  id: 'p1',
  kind: 'daily',
  title: '敏感任务标题',
  startDate: '2026-11-27',
  frequency: { type: 'daily' },
  priority: 'normal',
  createdAt: '2026-11-01T00:00:00.000Z',
  archived: false
}
const asset: Asset = {
  id: 'a1',
  name: '测试资产',
  type: 'savings',
  amountCNY: 1000,
  meta: { kind: 'savings', bank: '测试银行', savingsType: '活期', note: '资产敏感备注' },
  updatedAt: '2026-11-27T00:00:00.000Z'
}
const transaction: Transaction = {
  id: 't1',
  date: '2026-11-27',
  type: 'expense',
  category: '餐饮',
  amount: 20,
  currency: 'CNY',
  amountCNY: 20,
  note: '交易敏感备注',
  createdAt: '2026-11-27T10:00:00.000Z'
}
const snapshots = [
  {
    date: '2026-11-27',
    totalCNY: 1000,
    byTypeCNY: { savings: 1000, realestate: 0, investment: 0 },
    byAssetCNY: { a1: 1000 },
    createdAt: '2026-11-27T12:00:00.000Z'
  }
]
const checkins = [
  {
    id: 'c1',
    planId: 'p1',
    date: '2026-11-26',
    done: false,
    status: 'skipped' as const
  }
]
const derived: DerivedSummary = {
  totalCNY: 1000,
  totalDisplay: 150,
  displayCurrency: 'USD',
  today: {
    expenseCNY: 20,
    incomeCNY: 0,
    expenseDisplay: 3,
    incomeDisplay: 0,
    expenseCount: 1,
    incomeCount: 1
  },
  delta: {
    hasBaseline: false,
    totalCNY: 1000,
    totalDisplay: 150,
    changeCNY: 0,
    changeDisplay: 0,
    changePct: null,
    byType: {
      savings: { valueCNY: 1000, valueDisplay: 150, changeCNY: 0, changeDisplay: 0, changePct: null },
      realestate: { valueCNY: 0, valueDisplay: 0, changeCNY: 0, changeDisplay: 0, changePct: null },
      investment: { valueCNY: 0, valueDisplay: 0, changeCNY: 0, changeDisplay: 0, changePct: null }
    }
  },
  assets: [{ asset, displayAmount: 150 }],
  planSummary: buildPlanSummary([plan], checkins, '2026-11-27')
}

function context(settings: PublicSettings): PromptContext {
  return {
    date: '2026-11-27',
    username: 'tester',
    settings,
    derived,
    assets: [asset],
    transactions: [transaction],
    snapshots,
    plans: [plan],
    checkins
  }
}

function serialize(settings: PublicSettings): string {
  return JSON.stringify(buildContextObject(context(settings)))
}

describe('AI data scope', () => {
  it('omits notes and transaction details when disabled', () => {
    const text = serialize(
      testSettings({
        ai: {
          ...testSettings().ai,
          dataScope: {
            notes: false,
            transactions: false,
            snapshots: true,
            planTitles: true,
            history: false,
            health: false
          }
        }
      })
    )
    expect(text).not.toContain('资产敏感备注')
    expect(text).not.toContain('交易敏感备注')
    expect(text).not.toContain('今日交易')
    expect(text).toContain('近期快照')
  })

  it('omits snapshots and plan titles when disabled', () => {
    const text = serialize(
      testSettings({
        ai: {
          ...testSettings().ai,
          dataScope: {
            notes: false,
            transactions: true,
            snapshots: false,
            planTitles: false,
            history: false,
            health: false
          }
        }
      })
    )
    expect(text).not.toContain('近期快照')
    expect(text).not.toContain('敏感任务标题')
    expect(text).toContain('今日未完成')
  })

  it('includes notes only when both consent scope and notes are enabled', () => {
    const text = serialize(
      testSettings({
        ai: {
          ...testSettings().ai,
          dataScope: {
            notes: true,
            transactions: true,
            snapshots: true,
            planTitles: true,
            history: true,
            health: false
          }
        }
      })
    )
    expect(text).toContain('资产敏感备注')
    expect(text).toContain('交易敏感备注')
    expect(text).toContain('近期快照')
    expect(text).toContain('敏感任务标题')
  })
})
