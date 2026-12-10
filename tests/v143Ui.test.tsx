// @vitest-environment happy-dom
import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
const mock = vi.hoisted(() => ({
  charts: [] as any[],
  api: {
    assets: { upsert: vi.fn() },
    finance: { addTransaction: vi.fn() },
    state: { updateSettings: vi.fn(), setPrivacyScope: vi.fn() },
    market: { search: vi.fn() },
    ai: { diagnostics: vi.fn(), send: vi.fn(), chooseAttachment: vi.fn() }
  }
}))
vi.mock('../src/renderer/src/lib/api', () => ({
  api: mock.api,
  errorText: (e: Error) => e.message
}))
vi.mock('../src/main/security', () => ({ decryptSecret: () => '', maskSecret: () => '' }))
vi.mock('../src/renderer/src/components/EChart', () => ({
  EChart: ({ option }: { option: unknown }) => {
    mock.charts.push(option)
    return <div data-testid="chart" />
  }
}))
import { useApp } from '../src/renderer/src/lib/store'
import { AssetTable } from '../src/renderer/src/economy/AssetTable'
import { AiChat } from '../src/renderer/src/economy/AiChat'
import { OverviewTab } from '../src/renderer/src/economy/OverviewTab'
import { TransactionModal } from '../src/renderer/src/economy/TransactionModal'
import { AssetModal } from '../src/renderer/src/economy/AssetModal'
import ChartsTab from '../src/renderer/src/economy/ChartsTab'
import { PlansPage } from '../src/renderer/src/plans/PlansPage'
import { PlanStatsModal } from '../src/renderer/src/plans/PlanStatsModal'
import { setMoneyHidden } from '../src/renderer/src/lib/format'
import { setLanguage, t, type AppLanguage } from '../src/shared/i18n'
import { localDateKey, addDays } from '../src/shared/plans'
import { buildDerived } from '../src/main/portfolio'
import { testState, testSettings } from './fixtures'
import type { PublicState } from '../src/shared/types'
function setup(hidden = false, language: AppLanguage = 'zh-CN'): PublicState {
  const state = testState()
  state.settings = testSettings({
    displayCurrency: 'CNY',
    language,
    privacy: { ...testSettings().privacy, hideAmounts: hidden }
  }) as any
  const value: PublicState = {
    ...state,
    settings: state.settings as any,
    aiWork: undefined,
    username: 'User',
    derived: buildDerived(state)
  }
  setLanguage(language)
  setMoneyHidden(hidden)
  useApp.setState({ state: value, modal: null, toast: null, privacyOverrides: {} })
  mock.api.assets.upsert.mockResolvedValue(value)
  mock.api.market.search.mockResolvedValue([])
  mock.api.state.setPrivacyScope.mockImplementation(async () => useApp.getState().state)
  return value
}
function assets(state: PublicState): void {
  state.assets = [1000, 2000].map((amountCNY, i) => ({
    id: `a${i}`,
    name: `Account ${i + 1}`,
    type: 'savings',
    amountCNY,
    createdAt: '',
    updatedAt: '',
    meta: { kind: 'savings', bank: '工商银行', savingsType: '活期' }
  }))
  state.derived = buildDerived(state as any)
}
beforeEach(() => {
  vi.clearAllMocks()
  mock.charts.length = 0
})
afterEach(() => {
  cleanup()
  setLanguage('zh-CN')
  setMoneyHidden(false)
})

describe('V1.4.3 local privacy controls', () => {
  it('places the AI write lock beside edit and leaves amount visibility in its own cell', () => {
    const state = setup(true)
    assets(state)
    render(<AssetTable />)
    const row = screen.getByText('Account 1').closest('tr')!
    const lock = within(row).getByRole('button', { name: '锁定 AI 写入' })
    const edit = within(row).getByRole('button', { name: '编辑' })
    const eye = within(row).getByRole('button', { name: '显示Account 1' })
    expect(lock.nextElementSibling).toBe(edit)
    expect(lock.closest('td')).not.toBe(eye.closest('td'))
    expect(lock.classList.contains('icon-btn')).toBe(true)
  })

  it('sends an attachment by itself and preserves a draft while the request is pending', async () => {
    const state = setup()
    state.settings.ai.hasKey = true
    state.settings.ai.consentAt = '2026-12-10T00:00:00Z'
    useApp.setState({ streaming: null })
    let fail!: (result: { error: string }) => void
    mock.api.ai.chooseAttachment.mockResolvedValue({ name: 'brief.md', token: 'attachment', text: 'A brief' })
    mock.api.ai.send.mockImplementation(() => new Promise((resolve) => { fail = resolve }))
    render(<AiChat />)
    fireEvent.click(screen.getByRole('button', { name: '文本附件' }))
    expect(await screen.findByText('brief.md')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '发送' }))
    expect(mock.api.ai.send).toHaveBeenCalledWith('请阅读并概述这个文本附件。', 'economy', {
      attachment: 'attachment', webSearch: false
    })
    const input = screen.getByRole('textbox') as HTMLTextAreaElement
    fireEvent.change(input, { target: { value: 'Next question' } })
    await act(async () => fail({ error: 'Temporary failure' }))
    expect(input.value).toBe('Next question')
    expect(screen.getByText('brief.md')).toBeTruthy()
  })

  it('remembers a row across navigation and resets the override on preference changes and locking', () => {
    const state = setup(true)
    assets(state)
    const view = render(<AssetTable />)
    const row1 = screen.getByText('Account 1').closest('tr')!,
      row2 = screen.getByText('Account 2').closest('tr')!
    expect(row1.textContent).not.toContain('1,000.00')
    fireEvent.click(within(row1).getByRole('button', { name: '显示Account 1' }))
    expect(row1.textContent).toContain('1,000.00')
    expect(row2.textContent).not.toContain('2,000.00')
    expect(state.settings.privacy.hideAmounts).toBe(true)
    expect(mock.api.state.updateSettings).not.toHaveBeenCalled()
    act(() =>
      useApp
        .getState()
        .setState({ ...state, settings: { ...state.settings, privacy: { ...state.settings.privacy, hideAmounts: false } } })
    )
    act(() =>
      useApp
        .getState()
        .setState({ ...state, settings: { ...state.settings, privacy: { ...state.settings.privacy, hideAmounts: true } } })
    )
    expect(row1.textContent).not.toContain('1,000.00')
    fireEvent.click(within(row1).getByRole('button', { name: '显示Account 1' }))
    view.unmount()
    render(<AssetTable />)
    const remounted = screen.getByText('Account 1').closest('tr')!
    expect(remounted.textContent).toContain('1,000.00')
    act(() => useApp.getState().setAuth({ loggedIn: true, hasAccount: true, locked: true, username: 'User' }))
    expect(remounted.textContent).not.toContain('1,000.00')
  })
  it('lets total assets and asset changes be controlled independently', () => {
    const state = setup(true)
    assets(state)
    state.snapshots = [
      {
        date: addDays(localDateKey(), -1),
        totalCNY: 2500,
        byTypeCNY: { savings: 2500, realestate: 0, investment: 0 },
        byAssetCNY: {},
        createdAt: ''
      }
    ]
    state.derived = buildDerived(state as any)
    render(<OverviewTab />)
    const total = screen.getByRole('button', { name: '显示总资产' }).closest('.summary-card')!
    const change = screen.getByRole('button', { name: '显示资产变化' }).closest('.summary-card')!
    fireEvent.click(screen.getByRole('button', { name: '显示总资产' }))
    expect(total.textContent).toContain('3,000.00')
    expect(change.textContent).not.toContain('500.00')
    fireEvent.click(screen.getByRole('button', { name: '显示资产变化' }))
    expect(change.textContent).toContain('500.00')
  })
  it('does not mount financial chart data until its own eye is opened', () => {
    const state = setup(true)
    state.snapshots = [addDays(localDateKey(), -1), localDateKey()].map((date, i) => ({
      date,
      totalCNY: 100 + i,
      byTypeCNY: { savings: 100 + i, investment: 0, realestate: 0 },
      byAssetCNY: {},
      createdAt: ''
    }))
    render(<ChartsTab />)
    expect(screen.queryAllByTestId('chart')).toHaveLength(0)
    fireEvent.click(screen.getByRole('button', { name: '显示总资产趋势' }))
    expect(screen.getAllByTestId('chart')).toHaveLength(1)
    expect(mock.charts.at(-1).series[0].data).toEqual([100, 101])
    fireEvent.click(screen.getByRole('button', { name: '隐藏总资产趋势' }))
    expect(screen.queryAllByTestId('chart')).toHaveLength(0)
  })
  it('keeps AI chat visible when only money is hidden and applies the separate chat preference', () => {
    const state = setup(true)
    state.chat = [{ id: 'chat', role: 'assistant', content: 'A budget of 120', createdAt: '' }]
    render(<OverviewTab />)
    expect(screen.getByText('A budget of 120')).toBeTruthy()
    act(() => useApp.getState().setState({
      ...state,
      settings: { ...state.settings, privacy: { ...state.settings.privacy, hideAiChat: true } }
    }))
    expect(screen.queryByText('A budget of 120')).toBeNull()
    expect(screen.getByText('AI 内容已隐藏')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '显示AI 对话内容' }))
    expect(screen.getByText('A budget of 120')).toBeTruthy()
    expect(screen.getByRole('button', { name: '显示总资产' })).toBeTruthy()
  })
  it('remembers the title blur across Con switches and keeps plan details and controls visible', () => {
    const state = setup()
    state.plans = [{
      id: 'private-plan', kind: 'daily', title: 'Private plan', description: 'Private detail',
      project: 'Personal project', startDate: localDateKey(), frequency: { type: 'once' },
      archived: false, createdAt: ''
    }]
    state.derived = buildDerived(state as any)
    const view = render(<PlansPage />)
    const row = screen.getByText('Private detail').closest('li')!
    fireEvent.click(within(row).getByRole('button', { name: '隐藏计划标题' }))
    expect(within(row).getByText('Private plan').classList.contains('blurred')).toBe(true)
    expect(within(row).getByText('Private detail')).toBeTruthy()
    expect(within(row).getByTitle('编辑')).toBeTruthy()
    view.rerender(<OverviewTab />)
    view.rerender(<PlansPage />)
    const sameRow = screen.getByText('Private detail').closest('li')!
    expect(within(sameRow).getByText('Private plan').getAttribute('aria-hidden')).toBe('true')
    fireEvent.click(within(sameRow).getByRole('button', { name: '显示计划标题' }))
    expect(within(sameRow).getByText('Private plan').classList.contains('blurred')).toBe(false)
  })
})

describe('V1.4.3 category input and chart workflows', () => {
  it('filters transactions and totals by inclusive dates and returns to today', () => {
    const state = setup()
    const today = localDateKey()
    const firstDate = addDays(today, -2)
    const lastDate = addDays(today, -1)
    state.transactions = [
      { id: 'start', date: firstDate, type: 'expense', category: 'Test', note: 'Old expense', amount: 30, amountCNY: 30, currency: 'CNY', createdAt: '' },
      { id: 'end', date: lastDate, type: 'income', category: 'Test', note: 'Old income', amount: 80, amountCNY: 80, currency: 'CNY', createdAt: '' },
      { id: 'today', date: today, type: 'expense', category: 'Test', note: 'Current expense', amount: 10, amountCNY: 10, currency: 'CNY', createdAt: '' }
    ]
    const { container } = render(<OverviewTab />)
    const card = within(container.querySelector('.today-tx-card') as HTMLElement)
    expect(card.getByText(/Current expense/)).toBeTruthy()
    expect(card.queryByText(/Old expense/)).toBeNull()
    fireEvent.change(card.getByLabelText('开始日期'), { target: { value: firstDate } })
    fireEvent.change(card.getByLabelText('结束日期'), { target: { value: lastDate } })
    expect(card.getByText(/Old expense/)).toBeTruthy()
    expect(card.getByText(/Old income/)).toBeTruthy()
    expect(card.queryByText(/Current expense/)).toBeNull()
    expect(card.getByText(/支出.*30\.00.*收入.*80\.00/)).toBeTruthy()
    fireEvent.click(card.getByRole('button', { name: '今天' }))
    expect(card.getByText(/Current expense/)).toBeTruthy()
    expect(card.queryByText(/Old income/)).toBeNull()
  })
  it('requires an Other label, sends the actual name, and offers it for reuse', async () => {
    const state = setup()
    mock.api.finance.addTransaction.mockImplementation(async (input) => ({
      ...state,
      transactions: [
        { ...input, id: 'tx', amountCNY: input.amount, currency: 'CNY', createdAt: '' }
      ]
    }))
    const view = render(<TransactionModal onClose={() => {}} />)
    fireEvent.change(screen.getByLabelText(/^金额/), { target: { value: '25' } })
    fireEvent.change(screen.getByLabelText('类别'), { target: { value: '其他' } })
    fireEvent.click(screen.getByRole('button', { name: '保存记录' }))
    expect(mock.api.finance.addTransaction).not.toHaveBeenCalled()
    expect(screen.getByText('请填写自定义类别')).toBeTruthy()
    fireEvent.change(screen.getByLabelText('自定义类别'), { target: { value: '学习材料' } })
    fireEvent.click(screen.getByRole('button', { name: '保存记录' }))
    await waitFor(() =>
      expect(mock.api.finance.addTransaction).toHaveBeenCalledWith(
        expect.objectContaining({ category: '学习材料', amount: 25 })
      )
    )
    await waitFor(() => expect(useApp.getState().state?.transactions).toHaveLength(1))
    view.unmount()
    render(<TransactionModal onClose={() => {}} />)
    expect(screen.getByRole('option', { name: '学习材料' })).toBeTruthy()
  })
  it('prefills and saves a custom savings type when editing an existing asset', async () => {
    const state = setup()
    assets(state)
    state.assets[0].meta = { kind: 'savings', bank: '工商银行', savingsType: '项目保障金' }
    render(<AssetModal asset={state.assets[0]} onClose={() => {}} />)
    expect((screen.getByLabelText('自定义储蓄类型') as HTMLInputElement).value).toBe('项目保障金')
    fireEvent.change(screen.getByLabelText('自定义储蓄类型'), { target: { value: '备用保障金' } })
    fireEvent.click(screen.getByRole('button', { name: '保存修改' }))
    await waitFor(() =>
      expect(mock.api.assets.upsert).toHaveBeenCalledWith(
        expect.objectContaining({ meta: expect.objectContaining({ savingsType: '备用保障金' }) })
      )
    )
  })
  it('uses lines/points/bars for trends and the last snapshot only for the allocation pie', () => {
    const state = setup()
    state.snapshots = [addDays(localDateKey(), -1), localDateKey()].map((date, i) => ({
      date,
      totalCNY: 1000 + i * 100,
      byTypeCNY: { savings: 600 + i * 100, investment: 300, realestate: 100 },
      byAssetCNY: {},
      createdAt: ''
    }))
    render(<ChartsTab />)
    fireEvent.change(screen.getByLabelText('总资产图表'), { target: { value: 'points' } })
    expect(
      mock.charts.some((o) => o.series[0].type === 'line' && o.series[0].showSymbol === true)
    ).toBe(true)
    fireEvent.change(screen.getByLabelText('总资产图表'), { target: { value: 'bar' } })
    expect(
      mock.charts.some((o) => o.series[0].type === 'bar' && o.series[0].data[0] === 1000)
    ).toBe(true)
    fireEvent.change(screen.getByLabelText('分类资产图表'), { target: { value: 'pie' } })
    const pie = [...mock.charts].reverse().find((o) => o.series[0].type === 'pie')
    expect(pie.series[0].data.map((r: any) => r.value)).toEqual([700, 100, 300])
    expect(screen.getByText(`资产构成 · ${localDateKey()}`)).toBeTruthy()
    mock.charts.length = 0
    const usd = { ...state, settings: { ...state.settings, displayCurrency: 'USD' as const } }
    act(() => useApp.getState().setState({ ...usd, derived: buildDerived(usd as any) }))
    const totalOption = mock.charts.find(
      (option) => option.series[0].type === 'bar' && option.series[0].name === t('总资产')
    )
    expect(totalOption.series[0].data[0]).toBeCloseTo(1000 / 6.65)
    expect(totalOption.tooltip.valueFormatter(1000 / 6.65)).toContain('150.38')
    const current = useApp.getState().state!
    act(() =>
      useApp
        .getState()
        .setState({
          ...current,
          snapshots: current.snapshots.map((snapshot, index) =>
            index ? { ...snapshot, byTypeCNY: { ...snapshot.byTypeCNY, savings: -1 } } : snapshot
          )
        })
    )
    expect(screen.getByText('饼图需要非负且合计大于零的数据')).toBeTruthy()
  })
})

describe('V1.4.3 statistics navigation', () => {
  it('opens all three statistic cards and expands all-time history with date validation', async () => {
    const state = setup()
    state.plans = [
      {
        id: 'p',
        title: 'Long goal',
        kind: 'long',
        startDate: '2018-01-01',
        frequency: { type: 'daily' },
        archived: false,
        createdAt: '2018-01-01T12:00:00Z'
      }
    ]
    state.checkins = [{ id: 'r', planId: 'p', date: '2018-01-01', done: true }]
    state.derived = buildDerived(state as any)
    render(<PlansPage />)
    for (const label of ['查看待完成计划', '查看长期计划进度', '查看完成历史']) {
      fireEvent.click(screen.getByRole('button', { name: label }))
      await waitFor(() => expect(screen.getByRole('heading', { name: '计划统计' })).toBeTruthy())
      if (label === '查看长期计划进度')
        expect(screen.getAllByText('Long goal').length).toBeGreaterThan(1)
      if (label === '查看完成历史') {
        fireEvent.click(screen.getByRole('button', { name: '自使用以来' }))
        expect((screen.getByLabelText('开始日期') as HTMLInputElement).value).toBe('2018-01-01')
        expect(screen.getByText(/累计完成 1 次/)).toBeTruthy()
        expect(mock.charts.at(-1).xAxis.data[0]).toBe('2018')
        fireEvent.change(screen.getByLabelText('开始日期'), { target: { value: '2027-01-01' } })
        expect(screen.getByRole('alert').textContent).toContain('开始日期不能晚于结束日期')
      }
      fireEvent.click(screen.getByRole('button', { name: '关闭' }))
    }
  })
  it.each(['zh-CN', 'zh-TW', 'en-US', 'en-GB'] as const)(
    'keeps new statistics controls localized in %s',
    (language) => {
      setup(false, language)
      render(
        <PlanStatsModal
          initialView="history"
          pending={[]}
          onClose={() => {}}
          onHistory={() => {}}
        />
      )
      expect(screen.getByRole('heading', { name: t('计划统计') })).toBeTruthy()
      if (language.startsWith('en'))
        expect(document.body.textContent).not.toMatch(/[\u3400-\u9fff]/)
    }
  )
})
