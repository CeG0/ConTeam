import dayjs from 'dayjs'
import { dateLabel, weekdayLabel } from '@shared/i18n'
import type { CustomCurrency, PublicSettings } from '@shared/types'
import {
  cnyToDisplay,
  displayCode,
  formatCNY as baseFormatCNY,
  formatCurrency as baseFormatCurrency,
  formatPercent as baseFormatPercent
} from '@shared/money'

let moneyHidden = false

/** Called by the app shell whenever settings.privacy.hideAmounts changes. */
export function setMoneyHidden(value: boolean): void {
  moneyHidden = value
}

export function isMoneyHidden(): boolean {
  return moneyHidden
}

export { cnyToDisplay, displayCode }

export function formatCNY(
  cny: number,
  settings: PublicSettings,
  options: { signed?: boolean; decimals?: number } = {}
): string {
  if (moneyHidden) return '••••'
  return baseFormatCNY(cny, settings, options)
}

export function formatCurrency(
  value: number,
  code: string,
  custom?: CustomCurrency,
  signed = false
): string {
  if (moneyHidden) return '••••'
  return baseFormatCurrency(value, code, custom, signed)
}

export function formatPercent(
  value: number | null | undefined,
  options: { signed?: boolean } = {}
): string {
  if (moneyHidden) return '••••'
  return baseFormatPercent(value, options)
}

export function money(cny: number, settings: PublicSettings): string {
  return formatCNY(cny, settings)
}

export function moneySigned(cny: number, settings: PublicSettings): string {
  return formatCNY(cny, settings, { signed: true })
}

export function todayKey(): string {
  return dayjs().format('YYYY-MM-DD')
}

export function formatDateCn(date: string): string {
  const parsed = dayjs(date)
  return parsed.isValid() ? dateLabel(date, { month: 'short', day: 'numeric' }) : date
}

export function formatDateFull(date: string): string {
  const parsed = dayjs(date)
  return parsed.isValid() ? dateLabel(date, { year: 'numeric', month: 'long', day: 'numeric' }) : date
}

export function formatDateTime(iso: string | undefined): string {
  if (!iso) return '—'
  const parsed = dayjs(iso)
  return parsed.isValid() ? dateLabel(iso, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : iso
}

export function formatTime(iso: string | undefined): string {
  if (!iso) return '—'
  const parsed = dayjs(iso)
  return parsed.isValid() ? dateLabel(iso, { hour: 'numeric', minute: '2-digit' }) : iso
}

export function weekdayCn(date: string): string {
  const parsed = dayjs(date)
  if (!parsed.isValid()) return ''
  return weekdayLabel(parsed.day())
}

export function todayLongCn(): string {
  return dateLabel(new Date().toISOString(), { year: 'numeric', month: 'long', day: 'numeric', weekday: 'long' })
}

export function percent(value: number | null | undefined, signed = false): string {
  return formatPercent(value, { signed })
}

/** Masks all digits in free text (AI/analysis output) when amounts are hidden. */
export function maskTextAmounts(value: string): string {
  return moneyHidden ? value.replace(/\d/g, '•') : value
}
