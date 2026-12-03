import { describe, expect, it } from 'vitest'
import {
  BANK_RATE_AS_OF,
  estimateInterest,
  findBankRateEntry,
  lookupBankRate,
  savingsTermLabel
} from '../src/shared/bankRates'

describe('bank deposit reference rates', () => {
  it('matches common bank names and aliases', () => {
    expect(findBankRateEntry('工商银行')?.bank).toBe('工商银行')
    expect(findBankRateEntry('工行')?.bank).toBe('工商银行')
    expect(findBankRateEntry('招商银行上海分行')?.bank).toBe('招商银行')
  })

  it('returns demand and time-deposit reference rates', () => {
    expect(lookupBankRate('工商银行', '活期')).toMatchObject({
      rate: 0.05,
      asOf: BANK_RATE_AS_OF
    })
    expect(lookupBankRate('工商银行', '定期', 12)).toMatchObject({ rate: 0.95 })
    expect(lookupBankRate('邮储银行', '定期', 12)).toMatchObject({ rate: 0.98 })
    expect(lookupBankRate('邮储银行', '定期', 6)).toMatchObject({ rate: 0.86 })
  })

  it('requires manual input for unsupported banks or products', () => {
    expect(lookupBankRate('某城商行', '定期', 12)).toBeNull()
    expect(lookupBankRate('工商银行', '大额存单', 12)).toBeNull()
    expect(lookupBankRate('工商银行', '定期')).toBeNull()
  })

  it('estimates simple interest', () => {
    expect(estimateInterest(100000, 0.95, '定期', 12)).toBeCloseTo(950)
    expect(estimateInterest(100000, 0.95, '定期', 36)).toBeCloseTo(2850)
    expect(estimateInterest(100000, 0.05, '活期')).toBeCloseTo(50)
    expect(estimateInterest(100000, undefined, '活期')).toBe(0)
  })

  it('labels terms for display', () => {
    expect(savingsTermLabel(12)).toBe('1 年')
    expect(savingsTermLabel(36)).toBe('3 年')
    expect(savingsTermLabel(7)).toBe('7 个月')
  })
})
