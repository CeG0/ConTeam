import { t, getLanguage } from "./i18n"
import type { CustomCurrency, CurrencyCode, Settings } from './types'

export const CURRENCY_LABELS: Record<string, string> = {
  get CNY() { return t("人民币") },
  get USD() { return t("美元") },
  get GBP() { return t("英镑") },
  get HKD() { return t("港元") },
  get EUR() { return t("欧元") }
}

const CURRENCY_SYMBOLS: Record<string, string> = {
  CNY: '¥',
  USD: '$',
  GBP: '£',
  HKD: 'HK$',
  EUR: '€'
}

export interface RateContext {
  displayCurrency: CurrencyCode
  customCurrency?: CustomCurrency
  fx: { rates: Record<string, number> }
}

export type DisplaySettings = Pick<Settings, 'displayCurrency' | 'customCurrency' | 'fx'>

export function displayCode(settings: RateContext): string {
  if (settings.displayCurrency === 'CUSTOM') {
    return settings.customCurrency?.code || 'CNY'
  }
  return settings.displayCurrency
}

export function displayName(settings: RateContext): string {
  const code = displayCode(settings)
  if (settings.displayCurrency === 'CUSTOM' && settings.customCurrency) {
    return settings.customCurrency.name || code
  }
  return CURRENCY_LABELS[code] || code
}

export function currencySymbol(code: string, custom?: CustomCurrency): string {
  if (custom && code === custom.code) return code
  return CURRENCY_SYMBOLS[code] || code
}

export function rateToCNY(code: string, settings: RateContext): number {
  if (code === 'CNY') return 1
  if (settings.customCurrency && code === settings.customCurrency.code) {
    return settings.customCurrency.rateCNY || 1
  }
  const rate = settings.fx.rates[code]
  return Number.isFinite(rate) && rate > 0 ? rate : 1
}

export function amountToCNY(amount: number, code: string, settings: RateContext): number {
  return amount * rateToCNY(code, settings)
}

export function cnyToCurrency(cny: number, code: string, settings: RateContext): number {
  return cny / rateToCNY(code, settings)
}

export function cnyToDisplay(cny: number, settings: RateContext): number {
  return cnyToCurrency(cny, displayCode(settings), settings)
}

export function displayToCNY(amount: number, settings: RateContext): number {
  return amountToCNY(amount, displayCode(settings), settings)
}

export function round2(value: number): number {
  if (!Number.isFinite(value)) return 0
  return Math.round((value + Number.EPSILON) * 100) / 100
}

function numberFormatter() { return new Intl.NumberFormat(getLanguage(), {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2
}) }

function integerFormatter() { return new Intl.NumberFormat(getLanguage(), {
  maximumFractionDigits: 0
}) }

export function formatNumber(value: number, decimals = 2): string {
  if (!Number.isFinite(value)) return '—'
  if (decimals === 0) return integerFormatter().format(value)
  return numberFormatter().format(value)
}

export function formatAmount(
  value: number,
  code: string,
  options: { custom?: CustomCurrency; decimals?: number; signed?: boolean } = {}
): string {
  if (!Number.isFinite(value)) return '—'
  const { custom, decimals = 2, signed = false } = options
  const sign = value < 0 ? '-' : signed && value > 0 ? '+' : ''
  const symbol = currencySymbol(code, custom)
  return `${sign}${symbol}${formatNumber(Math.abs(value), decimals)}`
}

export function formatCNY(cny: number, settings: RateContext, options: { signed?: boolean; decimals?: number } = {}): string {
  const code = displayCode(settings)
  return formatAmount(cnyToDisplay(cny, settings), code, {
    custom: settings.customCurrency,
    ...options
  })
}

export function formatCurrency(value: number, code: string, custom?: CustomCurrency, signed = false): string {
  return formatAmount(value, code, { custom, signed })
}

export function formatPercent(value: number | null | undefined, options: { signed?: boolean } = {}): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—'
  const sign = options.signed && value > 0 ? '+' : ''
  return `${sign}${value.toFixed(2)}%`
}

export function formatRateSource(source: string): string {
  if (source === 'auto') return t("自动")
  if (source === 'manual') return t("手动")
  return t("估算")
}

export function convertSnapshotValue(cny: number, settings: RateContext): number {
  return cnyToDisplay(cny, settings)
}
