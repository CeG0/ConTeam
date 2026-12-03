import { t } from "./i18n"
import type { Market, NativeCurrency, Quote, TickerSearchResult } from './types'

export const MARKET_LABELS: Record<Market, string> = {
  get sh() { return t("沪") },
  get sz() { return t("深") },
  get bj() { return t("北") },
  get hk() { return t("港") },
  get us() { return t("美") },
  get of() { return t("场外") }
}

export const MARKET_CURRENCY: Record<Market, NativeCurrency> = {
  sh: 'CNY',
  sz: 'CNY',
  bj: 'CNY',
  hk: 'HKD',
  us: 'USD',
  of: 'CNY'
}

const ALLOWED_TYPES = /(GP|ETF|LOF)/i
const BLOCKED_TYPES = /(KJ|JJ|QZ|ZS|ZQ|FJ)/i

export function isMarket(value: string): value is Market {
  return (
    value === 'sh' ||
    value === 'sz' ||
    value === 'bj' ||
    value === 'hk' ||
    value === 'us' ||
    value === 'of'
  )
}

export function marketCurrency(market: Market): NativeCurrency {
  return MARKET_CURRENCY[market]
}

export function buildSymbol(market: Market, code: string): string {
  return `${market}${code}`
}

export function normalizeUsCode(rawCode: string): string {
  return rawCode.replace(/\.(oq|n|am|ps|pk|ob)$/i, '').toUpperCase()
}

export function inferMarket(input: string): Market | null {
  const value = input.trim()
  if (!value) return null
  if (/^\d{5}$/.test(value)) return 'hk'
  if (/^\d{6}$/.test(value)) {
    if (/^(6|9)/.test(value)) return 'sh'
    if (/^(0|3)/.test(value)) return 'sz'
    if (/^(4|8)/.test(value)) return 'bj'
    return 'sh'
  }
  if (/^[A-Za-z][A-Za-z0-9.]*$/.test(value)) return 'us'
  return null
}

export function normalizeCodeForMarket(market: Market, rawCode: string): string {
  if (market === 'us') return normalizeUsCode(rawCode)
  if (market === 'hk') return rawCode.padStart(5, '0')
  return rawCode
}

function decodeUnicodeEscapes(value: string): string {
  return value.replace(/\\u([0-9a-fA-F]{4})/g, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)))
}

function parseNumber(value: string | undefined): number {
  if (!value) return NaN
  const n = Number(value)
  return Number.isFinite(n) ? n : NaN
}

/**
 * Parse Tencent smartbox search result.
 * Example: v_hint="us~aapl.oq~苹果~pg~GP^sh~600519~..."
 */
export function parseSearchHint(raw: string): TickerSearchResult[] {
  const match = /v_hint="([^"]*)"/.exec(raw)
  if (!match) return []
  const payload = match[1]
  if (!payload || payload === 'N') return []

  const results: TickerSearchResult[] = []
  const seen = new Set<string>()
  for (const entry of payload.split('^')) {
    const parts = entry.split('~')
    if (parts.length < 5) continue
    const rawMarket = parts[0]
    const isFund = rawMarket.toLowerCase() === 'jj'
    let market: Market
    if (isFund) {
      market = 'of'
    } else if (isMarket(rawMarket)) {
      market = rawMarket
    } else {
      continue
    }
    const type = isFund ? 'FUND' : parts[4] || ''
    if (!isFund) {
      if (BLOCKED_TYPES.test(type) && !ALLOWED_TYPES.test(type)) continue
      if (!ALLOWED_TYPES.test(type)) continue
    }
    const rawCode = parts[1]
    const name = decodeUnicodeEscapes(parts[2] || '').trim()
    const code = normalizeCodeForMarket(market, rawCode)
    if (!code) continue
    const key = `${market}:${code}`
    if (seen.has(key)) continue
    seen.add(key)
    results.push({
      market,
      code,
      rawCode,
      name: name || code,
      type,
      currency: marketCurrency(market),
      fundType: isFund && /货币|现金|理财/i.test(name) ? 'money' : undefined
    })
    if (results.length >= 12) break
  }
  return results
}

export interface ParsedQuote {
  symbol: string
  market: Market
  quote: Quote
}

/**
 * Parse a Tencent quote payload (already GBK-decoded).
 * Fields: [1] name, [3] price, [4] prev close, [30] time, [31] change, [32] change pct
 */
export function parseQuoteResponse(raw: string): ParsedQuote[] {
  const results: ParsedQuote[] = []
  const re = /v_([A-Za-z0-9_.]+)="([^"]*)"/g
  let match: RegExpExecArray | null
  while ((match = re.exec(raw))) {
    const symbol = match[1]
    if (symbol.startsWith('wh') || symbol === 'pv_none_match') continue
    const marketRaw = symbol.slice(0, 2)
    if (!isMarket(marketRaw)) continue
    const fields = match[2].split('~')
    const price = parseNumber(fields[3])
    const prevClose = parseNumber(fields[4])
    if (!Number.isFinite(price) || price <= 0) continue
    const change = parseNumber(fields[31])
    const changePct = parseNumber(fields[32])
    results.push({
      symbol,
      market: marketRaw,
      quote: {
        price,
        prevClose: Number.isFinite(prevClose) ? prevClose : price,
        change: Number.isFinite(change) ? change : 0,
        changePct: Number.isFinite(changePct) ? changePct : 0,
        at: fields[30] || '',
        currency: marketCurrency(marketRaw)
      }
    })
  }
  return results
}

export interface ParsedFundQuote {
  code: string
  quote: Quote
}

/**
 * Parse Eastmoney FundMNFInfo payload.
 * Money funds expose `NAV` as 万份收益 and `NAVCHGRT` as `--`; value them at 1 CNY/share.
 */
export function parseFundNavPayload(data: unknown): ParsedFundQuote[] {
  if (!data || typeof data !== 'object') return []
  const rows = (data as { Datas?: unknown }).Datas
  if (!Array.isArray(rows)) return []
  const results: ParsedFundQuote[] = []
  for (const row of rows) {
    if (!row || typeof row !== 'object') continue
    const item = row as Record<string, unknown>
    const code = String(item.FCODE || '').trim()
    if (!/^\d{6}$/.test(code)) continue
    const nav = parseNumber(typeof item.NAV === 'string' ? item.NAV : String(item.NAV ?? ''))
    const gsz = parseNumber(typeof item.GSZ === 'string' ? item.GSZ : String(item.GSZ ?? ''))
    const navChange = parseNumber(
      typeof item.NAVCHGRT === 'string' ? item.NAVCHGRT : String(item.NAVCHGRT ?? '')
    )
    const estimateChange = parseNumber(
      typeof item.GSZZL === 'string' ? item.GSZZL : String(item.GSZZL ?? '')
    )
    const navDate = String(item.PDATE || '').trim()
    const gzTime = String(item.GZTIME || '').trim()
    const moneyFlag = String(item.NAVCHGRT ?? '').trim() === '--'
    if (moneyFlag && nav > 0 && nav < 1) {
      results.push({
        code,
        quote: {
          price: 1,
          prevClose: 1,
          change: 0,
          changePct: 0,
          at: navDate || gzTime,
          currency: 'CNY',
          kind: 'fund',
          fundType: 'money',
          yield: nav,
          navDate: navDate || undefined
        }
      })
      continue
    }
    const estimated = Number.isFinite(gsz) && gsz > 0
    const price = estimated ? gsz : nav
    if (!Number.isFinite(price) || price <= 0) continue
    const prevClose = Number.isFinite(nav) && nav > 0 ? nav : price
    const changePct = Number.isFinite(estimateChange)
      ? estimateChange
      : Number.isFinite(navChange)
        ? navChange
        : 0
    results.push({
      code,
      quote: {
        price,
        prevClose,
        change: price - prevClose,
        changePct,
        at: gzTime || navDate,
        currency: 'CNY',
        kind: 'fund',
        fundType: 'other',
        navDate: navDate || undefined,
        estimated
      }
    })
  }
  return results
}

/** Fallback parser for Tencent `v_jj000001="..."` fund quotes. */
export function parseTencentFundQuotes(raw: string): ParsedFundQuote[] {
  const results: ParsedFundQuote[] = []
  const re = /v_jj(\d{6})="([^"]*)"/g
  let match: RegExpExecArray | null
  while ((match = re.exec(raw))) {
    const code = match[1]
    const fields = match[2].split('~')
    const nav = parseNumber(fields[5])
    if (!Number.isFinite(nav) || nav <= 0) continue
    const changePct = parseNumber(fields[7])
    const date = fields[8] || ''
    results.push({
      code,
      quote: {
        price: nav,
        prevClose: nav,
        change: 0,
        changePct: Number.isFinite(changePct) ? changePct : 0,
        at: date,
        currency: 'CNY',
        kind: 'fund',
        fundType: 'other',
        navDate: date || undefined
      }
    })
  }
  return results
}

/** Parse v_whUSDCNY="310~美元人民币~USDCNY~6.6543~..." */
export function parseFxPayload(raw: string, code: string): number | null {
  const upper = code.toUpperCase()
  const re = new RegExp(`v_wh${upper}CNY="([^"]*)"`)
  const match = re.exec(raw)
  if (!match) return null
  const fields = match[1].split('~')
  const rate = parseNumber(fields[3])
  return Number.isFinite(rate) && rate > 0 ? rate : null
}

/** open.er-api.com/v6/latest/USD → CNY per unit of `code` */
export function parseErApiRate(data: unknown, code: string): number | null {
  if (!data || typeof data !== 'object') return null
  const result = (data as { result?: string; rates?: Record<string, number> })
  if (result.result !== 'success' || !result.rates) return null
  const cny = result.rates.CNY
  const rate = result.rates[code.toUpperCase()]
  if (!Number.isFinite(cny) || !Number.isFinite(rate) || !rate) return null
  return cny / rate
}

export function quoteSymbolOf(market: Market, code: string): string {
  return buildSymbol(market, market === 'us' ? normalizeUsCode(code) : code)
}

export function formatQuoteTime(at: string): string {
  if (!at) return '—'
  return at
}
