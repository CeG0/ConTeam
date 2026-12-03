import { t } from "../shared/i18n"
import { net } from 'electron'
import type { Asset, Market, Quote, TickerSearchResult } from '../shared/types'
import {
  buildSymbol,
  inferMarket,
  isMarket,
  marketCurrency,
  normalizeCodeForMarket,
  parseErApiRate,
  parseFxPayload,
  parseFundNavPayload,
  parseQuoteResponse,
  parseSearchHint,
  parseTencentFundQuotes,
  quoteSymbolOf
} from '../shared/quotes'

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0 Safari/537.36'
const HEADERS = {
  'User-Agent': UA,
  Referer: 'https://finance.qq.com/',
  Accept: '*/*'
}

async function fetchWithTimeout(
  url: string,
  timeoutMs = 9000,
  headers: Record<string, string> = HEADERS
): Promise<Response> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    return await net.fetch(url, { method: 'GET', headers, signal: controller.signal })
  } finally {
    clearTimeout(timer)
  }
}

function decodeGbk(buffer: ArrayBuffer): string {
  try {
    return new TextDecoder('gbk').decode(buffer)
  } catch {
    return new TextDecoder('utf-8').decode(buffer)
  }
}

export async function searchTickers(query: string): Promise<TickerSearchResult[]> {
  const text = query.trim().slice(0, 40)
  if (!text) return []
  const url = `https://smartbox.gtimg.cn/s3/?v=2&q=${encodeURIComponent(text)}&t=all`
  const response = await fetchWithTimeout(url)
  if (!response.ok) throw new Error(t("搜索失败（HTTP {0}）", {"0": response.status}))
  const buffer = await response.arrayBuffer()
  const raw = new TextDecoder('utf-8').decode(buffer)
  const results = parseSearchHint(raw)
  if (results.length) return results

  const market = inferMarket(text)
  if (market) {
    const code = normalizeCodeForMarket(market, text)
    return [
      {
        market,
        code,
        rawCode: text,
        name: text,
        type: 'MANUAL',
        currency: marketCurrency(market)
      }
    ]
  }
  return []
}

export interface AssetQuoteResult {
  assetId: string
  quote: Quote
}

export interface AssetQuoteBatch {
  results: AssetQuoteResult[]
  failed: string[]
}

async function fetchFundQuotes(codes: string[]): Promise<Map<string, Quote>> {
  const result = new Map<string, Quote>()
  const unique = Array.from(new Set(codes.filter((code) => /^\d{6}$/.test(code))))
  if (!unique.length) return result
  const fundHeaders = { ...HEADERS, Referer: 'https://fund.eastmoney.com/' }

  for (let index = 0; index < unique.length; index += 50) {
    const chunk = unique.slice(index, index + 50)
    try {
      const url =
        `https://fundmobapi.eastmoney.com/FundMNewApi/FundMNFInfo?Fcodes=${chunk.join(',')}` +
        `&pageIndex=1&pageSize=${chunk.length}&plat=Android&appType=ttjj&product=EFund&Version=1&deviceid=1`
      const response = await fetchWithTimeout(url, 12_000, fundHeaders)
      if (response.ok) {
        const data = await response.json().catch(() => null)
        for (const entry of parseFundNavPayload(data)) {
          result.set(entry.code, entry.quote)
        }
      }
    } catch {
      // Fall through to the Tencent fund quote endpoint.
    }

    const missing = chunk.filter((code) => !result.has(code))
    if (!missing.length) continue
    try {
      const url = `https://qt.gtimg.cn/q=${missing.map((code) => `jj${code}`).join(',')}`
      const response = await fetchWithTimeout(url)
      if (!response.ok) continue
      const buffer = await response.arrayBuffer()
      for (const entry of parseTencentFundQuotes(decodeGbk(buffer))) {
        if (!result.has(entry.code)) result.set(entry.code, entry.quote)
      }
    } catch {
      // Keep whatever Eastmoney returned.
    }
  }
  return result
}

export async function fetchAssetQuotes(assets: Asset[]): Promise<AssetQuoteBatch> {
  const items = assets
    .filter((asset) => asset.meta.kind === 'investment')
    .map((asset) => {
      const meta = asset.meta
      if (meta.kind !== 'investment') throw new Error('unreachable')
      return {
        asset,
        meta,
        symbol: quoteSymbolOf(meta.market, meta.code)
      }
    })
  if (!items.length) return { results: [], failed: [] }

  const stockItems = items.filter((item) => item.meta.market !== 'of')
  const fundItems = items.filter((item) => item.meta.market === 'of')
  const symbols = Array.from(new Set(stockItems.map((item) => item.symbol)))
  const parsed = new Map<string, Quote>()
  const failedSymbols = new Set<string>()

  for (let index = 0; index < symbols.length; index += 50) {
    const chunk = symbols.slice(index, index + 50)
    const url = `https://qt.gtimg.cn/q=${chunk.join(',')}`
    try {
      const response = await fetchWithTimeout(url)
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      const buffer = await response.arrayBuffer()
      const raw = decodeGbk(buffer)
      for (const entry of parseQuoteResponse(raw)) {
        parsed.set(entry.symbol.toLowerCase(), entry.quote)
      }
      for (const symbol of chunk) {
        if (!parsed.has(symbol.toLowerCase())) failedSymbols.add(symbol)
      }
    } catch {
      for (const symbol of chunk) failedSymbols.add(symbol)
    }
  }

  if (fundItems.length) {
    const fundQuotes = await fetchFundQuotes(fundItems.map((item) => item.meta.code))
    for (const item of fundItems) {
      const quote = fundQuotes.get(item.meta.code)
      if (quote) parsed.set(item.symbol.toLowerCase(), quote)
    }
  }

  const results: AssetQuoteResult[] = []
  const failed: string[] = []
  for (const item of items) {
    const quote = parsed.get(item.symbol.toLowerCase())
    if (quote) results.push({ assetId: item.asset.id, quote })
    else failed.push(item.meta.code || item.symbol)
  }
  return { results, failed }
}

export interface FxFetchResult {
  rates: Record<string, number>
  source: 'auto' | 'manual' | 'fallback'
  updatedAt: string
}

export async function fetchFxRates(
  existingRates: Record<string, number>,
  customCodes: string[]
): Promise<FxFetchResult> {
  const codes = Array.from(
    new Set(['USD', 'EUR', 'GBP', 'HKD', ...customCodes.map((code) => code.toUpperCase())])
  ).filter((code) => code && code !== 'CNY')

  const fetched: Record<string, number> = {}

  if (codes.length) {
    const url = `https://qt.gtimg.cn/q=${codes.map((code) => `wh${code}CNY`).join(',')}`
    try {
      const response = await fetchWithTimeout(url)
      if (response.ok) {
        const raw = decodeGbk(await response.arrayBuffer())
        for (const code of codes) {
          const rate = parseFxPayload(raw, code)
          if (rate) fetched[code] = rate
        }
      }
    } catch {
      // fall through to ER API
    }
  }

  const missing = codes.filter((code) => !fetched[code])
  if (missing.length) {
    try {
      const response = await fetchWithTimeout('https://open.er-api.com/v6/latest/USD', 9000)
      if (response.ok) {
        const data = await response.json()
        for (const code of missing) {
          const rate = parseErApiRate(data, code)
          if (rate) {
            fetched[code] = rate
          }
        }
      }
    } catch {
      // keep fallback
    }
  }

  const rates: Record<string, number> = { ...existingRates, CNY: 1, ...fetched }
  const autoCount = Object.keys(fetched).length
  return {
    rates,
    source: autoCount ? 'auto' : existingRates && Object.keys(existingRates).length ? 'manual' : 'fallback',
    updatedAt: new Date().toISOString()
  }
}

export function quoteForAsset(asset: Asset): Quote | undefined {
  if (asset.meta.kind !== 'investment') return undefined
  return asset.meta.quote
}

export function marketLabel(market: Market): string {
  if (market === 'sh') return t("沪")
  if (market === 'sz') return t("深")
  if (market === 'bj') return t("北")
  if (market === 'hk') return t("港")
  return t("美")
}

export function symbolOfAsset(asset: Asset): string | null {
  if (asset.meta.kind !== 'investment') return null
  return buildSymbol(asset.meta.market, asset.meta.code)
}

export function isValidMarket(value: string): value is Market {
  return isMarket(value)
}
