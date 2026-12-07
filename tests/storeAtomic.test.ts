import { beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('node:fs', () => ({ existsSync: () => false }))
vi.mock('../src/main/paths', () => ({
  ensureDataDirs: async () => {},
  paths: {
    data: () => 'data.json',
    dataBackup: () => 'data.bak',
    backupsDir: () => 'backups'
  }
}))
vi.mock('../src/main/util', () => ({
  readJsonFile: async () => null,
  writeJsonAtomic: vi.fn(async () => {})
}))
vi.mock('../src/main/security', () => ({
  decryptSecret: () => '',
  maskSecret: () => ''
}))
vi.mock('../src/main/market', () => ({
  fetchFxRates: vi.fn(),
  fetchAssetQuotes: vi.fn(async () => ({ results: [], failed: [] }))
}))
import { getLanguage, setLanguage } from '../src/shared/i18n'
import { StoreService } from '../src/main/store'
import { writeJsonAtomic } from '../src/main/util'
import { refreshMarket } from '../src/main/marketOps'
import { fetchFxRates } from '../src/main/market'

describe('durable state mutations', () => {
  beforeEach(() =>
    vi.mocked(writeJsonAtomic).mockReset().mockResolvedValue(undefined)
  )
  it('does not expose a failed write as a successful balance change', async () => {
    const store = new StoreService()
    vi.mocked(writeJsonAtomic).mockRejectedValueOnce(new Error('disk full'))
    await expect(
      store.mutate((draft) => {
        draft.transactions.push({
          id: 't',
          type: 'income',
          category: '工资',
          amount: 20,
          currency: 'CNY',
          amountCNY: 20,
          date: '2026-11-29',
          createdAt: ''
        })
      })
    ).rejects.toThrow('disk full')
    expect(store.get().transactions).toHaveLength(0)
    await store.mutate((draft) => {
      draft.settings.theme = 'dark'
    })
    expect(store.get().settings.theme).toBe('dark')
  })
  it('serializes concurrent mutations and commits only after each write succeeds', async () => {
    const store = new StoreService()
    let release!: () => void
    vi.mocked(writeJsonAtomic).mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          release = resolve
        })
    )
    const first = store.mutate((draft) => {
      draft.settings.fx.rates.CNY += 1
    })
    const second = store.mutate((draft) => {
      draft.settings.fx.rates.CNY += 2
    })
    await vi.waitFor(() => expect(release).toBeTypeOf('function'))
    expect(store.get().settings.fx.rates.CNY).toBe(1)
    release()
    await Promise.all([first, second])
    expect(store.get().settings.fx.rates.CNY).toBe(4)
    expect(writeJsonAtomic).toHaveBeenCalledTimes(2)
  })
  it('preserves changes recorded while a network refresh is in flight', async () => {
    const store = new StoreService()
    let release!: (value: Awaited<ReturnType<typeof fetchFxRates>>) => void
    vi.mocked(fetchFxRates).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = resolve
        })
    )
    const refresh = refreshMarket(store)
    await vi.waitFor(() => expect(release).toBeTypeOf('function'))
    await store.mutate((draft) => {
      draft.settings.theme = 'dark'
      draft.settings.fx.rates.USD = 7
    })
    release({
      rates: { CNY: 1, USD: 6 },
      updatedAt: '2026-11-29T12:00:00Z',
      source: 'auto'
    })
    await refresh
    expect(store.get().settings.theme).toBe('dark')
    expect(store.get().settings.fx.rates.USD).toBe(7)
  })
})

it('commits the language preference only after its write succeeds', async () => {
  setLanguage('zh-CN')
  const store = new StoreService()
  vi.mocked(writeJsonAtomic).mockRejectedValueOnce(new Error('disk full'))
  await expect(store.mutate((draft) => { draft.settings.language = 'en-US' })).rejects.toThrow('disk full')
  expect(getLanguage()).toBe('zh-CN')
  expect(store.get().settings.language).toBe('zh-CN')
  await store.mutate((draft) => { draft.settings.language = 'en-GB' })
  expect(getLanguage()).toBe('en-GB')
  setLanguage('zh-CN')
})

it('preserves the privacy of older profiles while allowing new categories to be set independently', async () => {
  const store = new StoreService()
  const legacy = structuredClone(store.get()) as any
  legacy.settings.privacy = { hideAmounts: true }
  await store.replaceAll(legacy)
  expect(store.get().settings.privacy).toEqual({
    hideAmounts: true, hidePlans: false, hideAiChat: true, hideAiAnalysis: true, hideHealth: true
  })
  await store.mutate((draft) => { draft.settings.privacy.hideAiChat = false })
  await store.replaceAll(structuredClone(store.get()) as any)
  expect(store.get().settings.privacy).toMatchObject({ hideAmounts: true, hideAiChat: false })
})

it('upgrades V1.4.3 preferences with independent pet history while retaining business records', async () => {
  const store = new StoreService()
  const previous = structuredClone(store.get())
  const legacy = structuredClone(previous) as any
  legacy.schemaVersion = 5
  delete legacy.petChat; delete legacy.settings.pet.name; delete legacy.settings.pet.systemPrompt; delete legacy.settings.pet.shareContext
  await store.replaceAll(legacy)
  expect(store.get().settings.pet).toMatchObject({ name: '', systemPrompt: '', shareContext: false })
  expect(store.get().petChat).toEqual([])
  expect(store.get().assets).toEqual(previous.assets); expect(store.get().plans).toEqual(previous.plans); expect(store.get().transactions).toEqual(previous.transactions)
})
