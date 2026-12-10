import type {
  AppState,
  AssetView,
  DerivedSummary,
  PublicSettings,
  PublicState,
  Snapshot
} from '../shared/types'
import { buildPlanSummary, localDateKey } from '../shared/plans'
import { cnyToDisplay, displayCode, rateToCNY, round2 } from '../shared/money'
import { buildPortfolioHistory } from '../shared/portfolioHistory'
import { decryptSecret, maskSecret } from './security'
import { publicSearch } from './aiWebSearch'
import { publicAiWork } from './aiWorkState'

export function revaluateAssets(state: AppState): void {
  for (const asset of state.assets) {
    if (asset.meta.kind === 'investment' && asset.meta.shares && asset.meta.quote) {
      const rate = rateToCNY(asset.meta.nativeCurrency, state.settings)
      asset.amountCNY = round2(asset.meta.shares * asset.meta.quote.price * rate)
    }
    if (!Number.isFinite(asset.amountCNY) || asset.amountCNY < 0) {
      asset.amountCNY = 0
    }
  }
}

export function upsertTodaySnapshot(state: AppState, now = new Date()): Snapshot {
  const today = localDateKey(now)
  const byType = {
    savings: 0,
    realestate: 0,
    investment: 0
  }
  const byAsset: Record<string, number> = {}
  for (const asset of state.assets) {
    const value = Number.isFinite(asset.amountCNY) ? asset.amountCNY : 0
    byType[asset.type] += value
    byAsset[asset.id] = round2(value)
  }
  const totalCNY = round2(byType.savings + byType.realestate + byType.investment)
  const snapshot: Snapshot = {
    date: today,
    totalCNY,
    byTypeCNY: {
      savings: round2(byType.savings),
      realestate: round2(byType.realestate),
      investment: round2(byType.investment)
    },
    byAssetCNY: byAsset,
    createdAt: now.toISOString()
  }
  const index = state.snapshots.findIndex((item) => item.date === today)
  if (index >= 0) state.snapshots[index] = snapshot
  else state.snapshots.push(snapshot)
  state.snapshots.sort((a, b) => a.date.localeCompare(b.date))
  return snapshot
}

export function syncPortfolio(state: AppState, now = new Date()): void {
  revaluateAssets(state)
  upsertTodaySnapshot(state, now)
}

export function buildDerived(
  state: AppState,
  now = new Date(),
  history = buildPortfolioHistory(state.snapshots, state.transactions)
): DerivedSummary {
  const today = localDateKey(now)
  const settings = state.settings
  const byType = { savings: 0, realestate: 0, investment: 0 }
  const assetViews: AssetView[] = state.assets.map((asset) => {
    const value = Number.isFinite(asset.amountCNY) ? asset.amountCNY : 0
    byType[asset.type] += value
    const meta = asset.meta
    return {
      asset,
      displayAmount: cnyToDisplay(value, settings),
      changePct: meta.kind === 'investment' ? meta.quote?.changePct : undefined,
      quoteAt: meta.kind === 'investment' ? meta.quote?.at : undefined
    }
  })
  const totalCNY = round2(byType.savings + byType.realestate + byType.investment)
  const totalDisplay = cnyToDisplay(totalCNY, settings)

  const todayTransactions = state.transactions.filter((item) => item.date === today)
  const expense = todayTransactions.filter((item) => item.type === 'expense')
  const income = todayTransactions.filter((item) => item.type === 'income')
  const expenseCNY = expense.reduce((sum, item) => sum + item.amountCNY, 0)
  const incomeCNY = income.reduce((sum, item) => sum + item.amountCNY, 0)

  const baseline = history.filter((item) => item.date < today).at(-1)

  const changeCNY = baseline ? round2(totalCNY - baseline.totalCNY) : 0
  const changeDisplay = cnyToDisplay(changeCNY, settings)
  const byTypeDelta = {
    savings: buildCategoryDelta(byType.savings, baseline?.byTypeCNY.savings, settings),
    realestate: buildCategoryDelta(byType.realestate, baseline?.byTypeCNY.realestate, settings),
    investment: buildCategoryDelta(byType.investment, baseline?.byTypeCNY.investment, settings)
  }

  const planSummary = buildPlanSummary(state.plans, state.checkins, today)

  return {
    totalCNY,
    totalDisplay,
    displayCurrency: displayCode(settings),
    today: {
      expenseCNY: round2(expenseCNY),
      incomeCNY: round2(incomeCNY),
      expenseDisplay: cnyToDisplay(expenseCNY, settings),
      incomeDisplay: cnyToDisplay(incomeCNY, settings),
      expenseCount: expense.length,
      incomeCount: income.length
    },
    delta: {
      hasBaseline: Boolean(baseline),
      baselineDate: baseline?.date,
      totalCNY,
      totalDisplay,
      changeCNY,
      changeDisplay,
      changePct: baseline && baseline.totalCNY ? (changeCNY / baseline.totalCNY) * 100 : null,
      byType: byTypeDelta
    },
    assets: assetViews,
    planSummary
  }
}

function buildCategoryDelta(
  valueCNY: number,
  baselineCNY: number | undefined,
  settings: AppState['settings']
) {
  const changeCNY = baselineCNY === undefined ? 0 : round2(valueCNY - baselineCNY)
  return {
    valueCNY: round2(valueCNY),
    valueDisplay: cnyToDisplay(valueCNY, settings),
    changeCNY,
    changeDisplay: cnyToDisplay(changeCNY, settings),
    changePct:
      baselineCNY && baselineCNY > 0 ? (changeCNY / baselineCNY) * 100 : null
  }
}

export function publicSettings(state: AppState): PublicSettings {
  const { apiKeyEnc, webSearchProfiles: _searchProfiles, ...aiRest } = state.settings.ai
  const { tokenEnc, oura, ...wearable } = state.settings.wearable
  const plain = decryptSecret(apiKeyEnc)
  return {
    ...state.settings,
    wearable: {
      ...wearable,
      hasToken: Boolean(tokenEnc),
      oura: oura ? {
        clientId: oura.clientId, redirectUri: oura.redirectUri,
        hasSecret: Boolean(oura.clientSecretEnc), connected: Boolean(oura.tokensEnc)
      } : undefined
    },
    ai: {
      ...aiRest,
      hasKey: Boolean(apiKeyEnc),
      apiKeyMask: maskSecret(plain),
      webSearch: publicSearch(state.settings.ai)
    }
  }
}

export function buildPublicState(state: AppState, username: string, now = new Date()): PublicState {
  const history = buildPortfolioHistory(state.snapshots, state.transactions)
  return {
    username,
    settings: publicSettings(state),
    assets: state.assets,
    transactions: state.transactions,
    snapshots: history,
    plans: state.plans,
    checkins: state.checkins,
    analyses: state.analyses,
    chat: state.chat,
    chatArchives: state.chatArchives,
    aiMemories: state.aiMemories,
    diet: state.diet,
    health: state.health,
    notifications: state.notifications,
    aiActions: state.aiAutomation?.proposals.map(({ fingerprint: _version, contextKey: _permissions, ...proposal }) => proposal),
    aiLocks: state.aiAutomation?.locks,
    aiWork: publicAiWork(state),
    derived: buildDerived(state, now, history)
  }
}
