import { afterEach, describe, expect, it } from 'vitest'
import {
  formatCNY,
  formatCurrency,
  formatPercent,
  maskTextAmounts,
  setMoneyHidden
} from '../src/renderer/src/lib/format'
import { testSettings } from './fixtures'

afterEach(() => setMoneyHidden(false))

describe('renderer amount privacy', () => {
  it('masks all money and percentage outputs while keeping computations intact', () => {
    const settings = testSettings()
    setMoneyHidden(true)
    expect(formatCNY(665, settings)).toBe('••••')
    expect(formatCurrency(100, 'USD')).toBe('••••')
    expect(formatPercent(1.23, { signed: true })).toBe('••••')
    expect(maskTextAmounts('今日支出 $58.50，完成 2/3')).toBe('今日支出 $••.••，完成 •/•')
    setMoneyHidden(false)
    expect(formatCNY(665, settings)).toContain('$100.00')
    expect(formatCurrency(100, 'USD')).toContain('$100.00')
  })
})
