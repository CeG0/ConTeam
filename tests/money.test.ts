import { describe, expect, it } from 'vitest'
import { defaultMemorySettings } from '../src/shared/memory'
import type { PublicSettings } from '../src/shared/types'
import {
  cnyToDisplay,
  displayCode,
  displayToCNY,
  formatCNY,
  formatPercent,
  rateToCNY
} from '../src/shared/money'

function settings(overrides: Partial<PublicSettings> = {}): PublicSettings {
  return {
    version: 2,
    language: 'zh-CN',
    displayCurrency: 'USD',
    customCurrency: undefined,
    fx: {
      rates: { CNY: 1, USD: 6.65, EUR: 7.3, GBP: 8.73, HKD: 0.85 },
      updatedAt: '2026-11-27T00:00:00.000Z',
      source: 'auto'
    },
    ai: {
      baseUrl: 'https://api.deepseek.com/v1',
      model: 'deepseek-chat',
      temperature: 0.4,
      autoDaily: true,
      hasKey: false,
      memory: defaultMemorySettings(),
      dataScope: {
        notes: false,
        transactions: true,
        snapshots: true,
        planTitles: true,
        history: false,
        health: false
      }
    },
    pet: {
      name: '', systemPrompt: '', shareContext: false,
      enabled: true,
      builtinId: 'blue',
      size: 'md',
      pinned: true,
      lockPosition: false,
      mode: 'auto',
      activeMode: 'economy',
      periodicReminder: true,
      motions: { enabled: false, prompt: '', automatic: {}, keywords: [] },
      edge: { enabled: false, peek: true, idleHide: false, idleHideSeconds: 120 }
    },
    reminders: {
      dailyCheckin: '20:00',
      periodicMinutes: 60,
      quietStart: '22:00',
      quietEnd: '08:00',
      economyReminders: true,
      minGapMinutes: 60,
      maxPerTaskPerDay: 2
    },
    privacy: { hideAmounts: false, hidePlans: false, hideAiChat: false, hideAiAnalysis: false, hideHealth: true },
    wearable: { source: 'https', enabled: false, endpoint: '', hasToken: false },
    theme: 'light',
    ...overrides
  }
}

describe('money conversion', () => {
  it('converts CNY to the display currency and back', () => {
    const s = settings()
    expect(cnyToDisplay(665, s)).toBeCloseTo(100, 6)
    expect(displayToCNY(100, s)).toBeCloseTo(665, 6)
  })

  it('switches display currency without rewriting the canonical value', () => {
    const s = settings({ displayCurrency: 'CNY' })
    expect(displayCode(s)).toBe('CNY')
    expect(cnyToDisplay(665, s)).toBeCloseTo(665, 6)
    expect(rateToCNY('USD', s)).toBe(6.65)
  })

  it('supports custom currencies', () => {
    const s = settings({
      displayCurrency: 'CUSTOM',
      customCurrency: { code: 'JPY', name: '日元', rateCNY: 0.05 }
    })
    expect(displayCode(s)).toBe('JPY')
    expect(cnyToDisplay(10, s)).toBeCloseTo(200, 6)
    expect(displayToCNY(200, s)).toBeCloseTo(10, 6)
  })

  it('formats amounts and percentages', () => {
    const s = settings()
    expect(formatCNY(665, s)).toContain('$100.00')
    expect(formatCNY(-665, s, { signed: true })).toContain('-$100.00')
    expect(formatPercent(1.234, { signed: true })).toBe('+1.23%')
    expect(formatPercent(null)).toBe('—')
  })
})
