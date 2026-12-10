import { describe, expect, it } from 'vitest'
import {
  assertAccountCanChange,
  recordTransaction,
  removeTransaction
} from '../src/shared/ledger'
import { migratePersistedData } from '../src/main/migrations'
import { SCHEMA_VERSION } from '../src/main/defaults'
import type { Asset, Transaction } from '../src/shared/types'
import { testState } from './fixtures'

const account = (): Asset => ({
  id: 'bank',
  name: '工资卡',
  type: 'savings',
  amountCNY: 1000,
  meta: { kind: 'savings', bank: '测试银行', savingsType: '活期' },
  updatedAt: '2026-11-29T00:00:00Z'
})
const tx = (overrides: Partial<Transaction> = {}): Transaction => ({
  id: 't1',
  date: '2026-11-29',
  type: 'expense',
  category: '餐饮',
  amount: 10,
  currency: 'USD',
  amountCNY: 66.5,
  createdAt: '2026-11-29T12:00:00Z',
  accountId: 'bank',
  ...overrides
})

describe('linked savings transactions', () => {
  it('debits expenses and credits income with the recorded CNY amount', () => {
    const state = testState({ assets: [account()] })
    recordTransaction(state, tx())
    expect(state.assets[0].amountCNY).toBe(933.5)
    expect(state.transactions[0].accountName).toBe('工资卡')
    recordTransaction(
      state,
      tx({ id: 't2', type: 'income', amountCNY: 123.45 })
    )
    expect(state.assets[0].amountCNY).toBe(1056.95)
  })
  it('reverses the original amount after rates change and the account is renamed', () => {
    const state = testState({ assets: [account()] })
    recordTransaction(state, tx())
    state.settings.fx.rates.USD = 100
    state.assets[0].name = '新名称'
    removeTransaction(state, 't1')
    expect(state.assets[0].amountCNY).toBe(1000)
    expect(state.transactions).toHaveLength(0)
  })
  it('rejects overdrafts without changing balance or adding a transaction', () => {
    const state = testState({ assets: [account()] })
    expect(() => recordTransaction(state, tx({ amountCNY: 1000.01 }))).toThrow(
      '余额不足'
    )
    expect(state.assets[0].amountCNY).toBe(1000)
    expect(state.transactions).toHaveLength(0)
  })
  it('cannot undo an income already spent, leaving both balance and income intact', () => {
    const state = testState({ assets: [account()] })
    recordTransaction(state, tx({ type: 'income', amountCNY: 200 }))
    recordTransaction(state, tx({ id: 't2', amountCNY: 1100 }))
    expect(() => removeTransaction(state, 't1')).toThrow('余额不足')
    expect(state.assets[0].amountCNY).toBe(100)
    expect(state.transactions).toHaveLength(2)
  })
  it('keeps bookkeeping-only records independent of assets', () => {
    const state = testState({ assets: [account()] })
    recordTransaction(state, tx({ accountId: undefined }))
    expect(state.assets[0].amountCNY).toBe(1000)
    removeTransaction(state, 't1')
    expect(state.assets[0].amountCNY).toBe(1000)
  })
  it('prevents removing or changing the type of a linked account', () => {
    const state = testState({ assets: [account()] })
    recordTransaction(state, tx())
    expect(() => assertAccountCanChange(state, 'bank')).toThrow('关联流水')
    expect(() => assertAccountCanChange(state, 'bank', 'investment')).toThrow()
    expect(() => assertAccountCanChange(state, 'bank', 'savings')).not.toThrow()
    removeTransaction(state, 't1')
    expect(() => assertAccountCanChange(state, 'bank')).not.toThrow()
  })
  it('rejects duplicate or missing records and invalid/missing accounts', () => {
    const state = testState({ assets: [account()] })
    expect(() =>
      recordTransaction(state, tx({ accountId: 'missing' }))
    ).toThrow()
    expect(() => recordTransaction(state, tx({ amountCNY: NaN }))).toThrow()
    recordTransaction(state, tx())
    expect(() => recordTransaction(state, tx())).toThrow('已存在')
    expect(() => removeTransaction(state, 'missing')).toThrow()
  })
  it('migrates legacy records without linking or replaying old amounts', () => {
    const state = testState({
      assets: [account()],
      transactions: [tx({ accountId: undefined })]
    })
    const migrated = migratePersistedData({ ...state, schemaVersion: 2 })
    expect(migrated.data.assets?.[0].amountCNY).toBe(1000)
    expect(migrated.data.transactions?.[0].accountId).toBeUndefined()
    expect(migrated.data.schemaVersion).toBe(SCHEMA_VERSION)
    expect(migrated.data.diet?.recipes).toEqual([])
  })
})
