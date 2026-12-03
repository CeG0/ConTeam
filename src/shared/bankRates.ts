import { t } from "./i18n"
/**
 * Built-in reference rates for common mainland bank deposits.
 *
 * There is no unified public retail deposit-rate API in mainland China.
 * These are curated listed rates for the major banks and must be presented
 * as a reference that the user explicitly confirms; the actual branch rate
 * can differ. Other banks/products require manual input.
 */

export const BANK_RATE_AS_OF = '2026-11'
export const BANK_RATE_SOURCE = '六大行及招商/邮储挂牌利率整理'

export interface BankRateEntry {
  bank: string
  aliases: string[]
  demand: number
  terms: Record<number, number>
}

const STANDARD_TERMS: Record<number, number> = {
  3: 0.65,
  6: 0.85,
  12: 0.95,
  24: 1.05,
  36: 1.25,
  60: 1.3
}

export const BANK_RATE_TABLE: BankRateEntry[] = [
  { bank: '工商银行', aliases: ['工商', '工行'], demand: 0.05, terms: STANDARD_TERMS },
  { bank: '农业银行', aliases: ['农业', '农行'], demand: 0.05, terms: STANDARD_TERMS },
  { bank: '中国银行', aliases: ['中国', '中行'], demand: 0.05, terms: STANDARD_TERMS },
  { bank: '建设银行', aliases: ['建设', '建行'], demand: 0.05, terms: STANDARD_TERMS },
  { bank: '交通银行', aliases: ['交通', '交行'], demand: 0.05, terms: STANDARD_TERMS },
  { bank: '招商银行', aliases: ['招商', '招行'], demand: 0.05, terms: STANDARD_TERMS },
  {
    bank: '邮储银行',
    aliases: ['邮储', '邮政储蓄', '邮储银行'],
    demand: 0.05,
    terms: { ...STANDARD_TERMS, 6: 0.86, 12: 0.98 }
  }
]

export const BANK_NAMES = BANK_RATE_TABLE.map((item) => item.bank)

export const SAVINGS_TERMS: Array<{ months: number; label: string }> = [
  { months: 3, get label() { return t("3 个月") } },
  { months: 6, get label() { return t("6 个月") } },
  { months: 12, get label() { return t("1 年") } },
  { months: 24, get label() { return t("2 年") } },
  { months: 36, get label() { return t("3 年") } },
  { months: 60, get label() { return t("5 年") } }
]

function normalizeBankName(value: string): string {
  return value
    .replace(/\s+/g, '')
    .replace(/股份有限公司|有限公司/g, '')
    .replace(/(?:银行)?[^银行]{1,12}分行.*$/, '银行')
    .replace(/银行$/, '')
}

export function findBankRateEntry(bank: string): BankRateEntry | null {
  const normalized = normalizeBankName(bank)
  if (!normalized) return null
  return (
    BANK_RATE_TABLE.find((entry) => {
      if (normalizeBankName(entry.bank) === normalized) return true
      return entry.aliases.some((alias) => normalizeBankName(alias) === normalized)
    }) || null
  )
}

export interface BankRateLookup {
  rate: number
  asOf: string
  source: string
}

/** Only 活期/定期 are covered; other products must be entered manually. */
export function lookupBankRate(
  bank: string,
  savingsType: string,
  termMonths?: number
): BankRateLookup | null {
  if (savingsType !== '活期' && savingsType !== '定期') return null
  const entry = findBankRateEntry(bank)
  if (!entry) return null
  if (savingsType === '活期') {
    return { rate: entry.demand, asOf: BANK_RATE_AS_OF, source: BANK_RATE_SOURCE }
  }
  if (!termMonths) return null
  const rate = entry.terms[termMonths]
  if (rate === undefined) return null
  return { rate, asOf: BANK_RATE_AS_OF, source: BANK_RATE_SOURCE }
}

/** Simple-interest estimate: time deposit uses months/12; demand uses one year. */
export function estimateInterest(
  amountCNY: number,
  annualRate: number | undefined,
  savingsType: string,
  termMonths?: number
): number {
  if (!Number.isFinite(amountCNY) || amountCNY <= 0) return 0
  if (annualRate === undefined || !Number.isFinite(annualRate) || annualRate <= 0) return 0
  if (savingsType === '定期') {
    const months = termMonths && termMonths > 0 ? termMonths : 12
    return (amountCNY * annualRate * months) / 1200
  }
  return (amountCNY * annualRate) / 100
}

export function savingsTermLabel(termMonths?: number): string {
  if (!termMonths) return ''
  const found = SAVINGS_TERMS.find((item) => item.months === termMonths)
  return found ? found.label : t("{0} 个月", {"0": termMonths})
}
