import { t } from "../shared/i18n"
import type { AppState, Quote } from '../shared/types'
import { fetchAssetQuotes, fetchFxRates } from './market'
import { syncPortfolio } from './portfolio'
import type { StoreService } from './store'
import { asErrorMessage } from './util'

export interface RefreshOutcome {
  updated: number
  failed: string[]
  fxUpdated: boolean
  message?: string
}

function applyQuote(state: AppState, assetId: string, quote: Quote): boolean {
  const asset = state.assets.find((item) => item.id === assetId)
  if (!asset || asset.meta.kind !== 'investment') return false
  asset.meta.quote = quote
  asset.meta.nativeCurrency = quote.currency
  asset.updatedAt = new Date().toISOString()
  return true
}

export async function refreshMarket(
  store: StoreService
): Promise<RefreshOutcome> {
  const state = structuredClone(store.get())
  const messages: string[] = []
  let fxUpdated = false
  let fetchedFx: AppState['settings']['fx'] | undefined

  const customCodes = state.settings.customCurrency
    ? [state.settings.customCurrency.code]
    : []
  try {
    const fx = await fetchFxRates(state.settings.fx.rates, customCodes)
    fetchedFx = {
      rates: fx.rates,
      updatedAt: fx.updatedAt,
      source: fx.source
    }
    fxUpdated = true
  } catch (error) {
    messages.push(t("汇率刷新失败：{0}", {"0": asErrorMessage(error)}))
  }

  let updated = 0
  let quotes: Array<{ assetId: string; quote: Quote }> = []
  let failed: string[] = []
  try {
    const batch = await fetchAssetQuotes(state.assets)
    quotes = batch.results
    failed = batch.failed
    if (failed.length) messages.push(t("部分行情不可用：{0}", {"0": failed.join('、')}))
  } catch (error) {
    messages.push(t("行情刷新失败：{0}", {"0": asErrorMessage(error)}))
    failed = state.assets
      .filter((asset) => asset.meta.kind === 'investment')
      .map((asset) =>
        asset.meta.kind === 'investment' ? asset.meta.code : asset.name
      )
  }

  await store.mutate((draft) => {
    if (
      fetchedFx &&
      JSON.stringify(draft.settings.fx) === JSON.stringify(state.settings.fx)
    )
      draft.settings.fx = fetchedFx
    for (const result of quotes) {
      const before = state.assets.find(
        (asset) => asset.id === result.assetId
      )?.meta
      const current = draft.assets.find(
        (asset) => asset.id === result.assetId
      )?.meta
      if (
        before?.kind === 'investment' &&
        current?.kind === 'investment' &&
        before.market === current.market &&
        before.code === current.code &&
        applyQuote(draft, result.assetId, result.quote)
      )
        updated += 1
    }
    syncPortfolio(draft)
  })

  return {
    updated,
    failed,
    fxUpdated,
    message: messages.length ? messages.join('；') : undefined
  }
}

export async function refreshFxOnly(store: StoreService): Promise<void> {
  const state = structuredClone(store.get())
  const customCodes = state.settings.customCurrency
    ? [state.settings.customCurrency.code]
    : []
  const fx = await fetchFxRates(state.settings.fx.rates, customCodes)
  await store.mutate((draft) => {
    if (JSON.stringify(draft.settings.fx) === JSON.stringify(state.settings.fx))
      draft.settings.fx = {
        rates: fx.rates,
        updatedAt: fx.updatedAt,
        source: fx.source
      }
    syncPortfolio(draft)
  })
}

export async function refreshSingleAsset(
  store: StoreService,
  assetId: string
): Promise<boolean> {
  const state = structuredClone(store.get())
  const asset = state.assets.find((item) => item.id === assetId)
  if (!asset || asset.meta.kind !== 'investment') return false
  try {
    const batch = await fetchAssetQuotes([asset])
    const result = batch.results[0]
    if (!result) return false
    return await store.mutate((draft) => {
      const current = draft.assets.find((entry) => entry.id === assetId)
      if (
        current?.meta.kind !== 'investment' ||
        asset.meta.kind !== 'investment' ||
        current.meta.code !== asset.meta.code ||
        current.meta.market !== asset.meta.market
      )
        return false
      applyQuote(draft, assetId, result.quote)
      syncPortfolio(draft)
      return true
    })
  } catch {
    return false
  }
}
