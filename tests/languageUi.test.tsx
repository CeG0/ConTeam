// @vitest-environment happy-dom
import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
const mock = vi.hoisted(() => ({
  api: {
    app: { version: vi.fn() },
    state: { updateSettings: vi.fn() },
    pet: { update: vi.fn(), runtime: vi.fn() },
    ai: { diagnostics: vi.fn(), saveConfig: vi.fn() },
    backups: { list: vi.fn() },
    auth: { logout: vi.fn() },
    market: { search: vi.fn() },
    diet: { saveRecipe: vi.fn(), saveBeacon: vi.fn() },
    report: { prepare: vi.fn(), discard: vi.fn() }
  },
  charts: [] as unknown[]
}))
vi.mock('../src/renderer/src/lib/api', () => ({ api: mock.api, errorText: (error: Error) => error.message, attempt: (task: () => unknown) => task() }))
vi.mock('../src/main/security', () => ({ decryptSecret: () => '', maskSecret: () => '' }))
vi.mock('../src/renderer/src/components/EChart', () => ({ EChart: ({ option }: { option: unknown }) => { mock.charts.push(option); return <div data-testid="chart" /> } }))
import { getLanguage, setLanguage, t, type AppLanguage } from '../src/shared/i18n'
import { SettingsModal } from '../src/renderer/src/settings/SettingsModal'
import { PlansPage } from '../src/renderer/src/plans/PlansPage'
import { PlanModal } from '../src/renderer/src/plans/PlanModal'
import { DietPage } from '../src/renderer/src/diet/DietPage'
import { AssetModal } from '../src/renderer/src/economy/AssetModal'
import { AssetTable } from '../src/renderer/src/economy/AssetTable'
import { TransactionModal } from '../src/renderer/src/economy/TransactionModal'
import { AuthScreen } from '../src/renderer/src/auth/AuthScreen'
import ChartsTab from '../src/renderer/src/economy/ChartsTab'
import { ReportModal } from '../src/renderer/src/reports/ReportModal'
import { DietReportModal } from '../src/renderer/src/diet/DietReportModal'
import { NotificationCenter } from '../src/renderer/src/notifications/NotificationCenter'
import { ToastHost } from '../src/renderer/src/components/ui'
import { useApp } from '../src/renderer/src/lib/store'
import { buildDerived } from '../src/main/portfolio'
import { testState, testSettings } from './fixtures'
import type { PublicState } from '../src/shared/types'
import type { SettingsTab } from '../src/renderer/src/lib/store'

function setup(language: AppLanguage = 'zh-CN'): PublicState {
  const state = testState()
  const value: PublicState = { ...state, aiWork: undefined, username: 'ExampleUser', settings: testSettings({ language }), derived: buildDerived(state) }
  setLanguage(language)
  useApp.setState({ state: value, modal: null, toast: null })
  mock.api.app.version.mockResolvedValue('1.4.2')
  mock.api.pet.update.mockResolvedValue(value)
  mock.api.pet.runtime.mockResolvedValue({ customImageUrl: undefined })
  mock.api.ai.diagnostics.mockResolvedValue([])
  mock.api.backups.list.mockResolvedValue([])
  mock.api.market.search.mockResolvedValue([])
  mock.api.diet.saveRecipe.mockResolvedValue(value)
  mock.api.diet.saveBeacon.mockResolvedValue(value)
  mock.api.state.updateSettings.mockImplementation(async (update) => ({ ...useApp.getState().state!, settings: { ...useApp.getState().state!.settings, ...update } }))
  return value
}
function assertEnglishUi(): void {
  let text = document.body.textContent || ''
  for (const autonym of ['简体中文', '繁體中文']) text = text.replaceAll(autonym, '')
  expect(text).not.toMatch(/[\u3400-\u9fff]/)
  for (const element of document.querySelectorAll('[placeholder], [title], [aria-label]')) {
    for (const attribute of ['placeholder', 'title', 'aria-label']) expect(element.getAttribute(attribute) || '').not.toMatch(/[\u3400-\u9fff]/)
  }
}
beforeEach(() => { vi.clearAllMocks(); mock.charts.length = 0 })
afterEach(() => { cleanup(); setLanguage('zh-CN') })

describe('V1.4.2 language switching in the interface', () => {
  it('switches the settings dialog immediately and sends a stable locale id', async () => {
    setup()
    render(<SettingsModal initialTab="language" onClose={() => {}} />)
    fireEvent.change(screen.getByLabelText(/^界面语言/), { target: { value: 'en-GB' } })
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Settings' })).toBeTruthy())
    expect(mock.api.state.updateSettings).toHaveBeenCalledWith({ language: 'en-GB' })
    expect(getLanguage()).toBe('en-GB')
    assertEnglishUi()
    fireEvent.change(screen.getByLabelText(/^Interface language/), { target: { value: 'zh-TW' } })
    await waitFor(() => expect(screen.getByRole('heading', { name: '設定' })).toBeTruthy())
    expect(useApp.getState().state?.settings.language).toBe('zh-TW')
  })
  it.each(['zh-CN', 'zh-TW', 'en-US', 'en-GB'] as const)('renders the three Cons and creation dialogs in %s', async (locale) => {
    setup(locale)
    const views = [<PlansPage />, <DietPage />, <AssetTable />, <PlanModal onClose={() => {}} />, <AssetModal onClose={() => {}} />, <TransactionModal onClose={() => {}} />, <AuthScreen hasAccount />]
    for (const component of views) {
      const view = render(component)
      if (locale.startsWith('en')) assertEnglishUi()
      view.unmount()
    }
    const view = render(<DietPage />)
    fireEvent.click(screen.getByRole('button', { name: t('新增食谱') }))
    expect(screen.getByLabelText(t('菜品名称'))).toBeTruthy()
    if (locale.startsWith('en')) assertEnglishUi()
    view.unmount()
  })
  it.each(['en-US', 'en-GB'] as const)('renders every settings tab without Chinese system labels in %s', async (locale) => {
    setup(locale)
    for (const tab of ['language', 'account', 'ai', 'privacy', 'currency', 'pet', 'reminders', 'data', 'about'] as SettingsTab[]) {
      const view = render(<SettingsModal initialTab={tab} onClose={() => {}} />)
      await waitFor(() => expect(screen.getByRole('heading', { name: 'Settings' })).toBeTruthy())
      assertEnglishUi()
      view.unmount()
    }
  })
  it('keeps a selected bank and savings data in canonical form while labels are English', async () => {
    setup('en-US')
    render(<AssetModal onClose={() => {}} />)
    fireEvent.change(screen.getByLabelText('Bank'), { target: { value: '工商银行' } })
    expect((screen.getByLabelText('Bank') as HTMLSelectElement).value).toBe('工商银行')
    expect((screen.getByLabelText('Savings type') as HTMLSelectElement).value).toBe('活期')
    assertEnglishUi()
  })
  it('does not translate user-entered plan names, projects, or descriptions', () => {
    const state = setup('en-US')
    state.plans.push({ id: 'p', title: '设置', project: '用户项目', description: '原文描述', kind: 'daily', startDate: '2026-12-01', frequency: { type: 'once' }, createdAt: '', archived: false })
    render(<PlansPage />)
    expect(screen.getAllByText('设置', { exact: true }).length).toBeGreaterThan(0)
    expect(screen.getByText('原文描述', { exact: true })).toBeTruthy()
  })
  it('updates existing chart series labels when the locale changes', () => {
    const state = setup()
    state.snapshots = [{ date: '2026-11-30', totalCNY: 100, byTypeCNY: { savings: 100, investment: 0, realestate: 0 }, byAssetCNY: {}, createdAt: '' }, { date: '2026-12-01', totalCNY: 120, byTypeCNY: { savings: 120, investment: 0, realestate: 0 }, byAssetCNY: {}, createdAt: '' }]
    render(<ChartsTab />)
    expect(JSON.stringify(mock.charts)).toContain('总资产')
    mock.charts.length = 0
    act(() => useApp.getState().setState({ ...state, settings: { ...state.settings, language: 'en-US' } }))
    expect(JSON.stringify(mock.charts)).toContain('Total assets')
    expect(JSON.stringify(mock.charts)).not.toContain('总资产')
  })
  it('relocalizes stored notifications and toast messages', () => {
    const state = setup('en-US')
    state.notifications.push({ id: 'n', kind: 'task', title: '计划提醒', body: '任务「Original name」还没完成，记得打卡哦。', createdAt: '', read: false })
    useApp.setState({ toast: { id: 1, text: '语言已更新', tone: 'success' } })
    render(<><NotificationCenter open onClose={() => {}} /><ToastHost /></>)
    expect(screen.getByText('Plan reminder')).toBeTruthy()
    expect(screen.getByText('Language updated')).toBeTruthy()
    assertEnglishUi()
  })
  it.each(['en-US', 'en-GB'] as const)('localizes both report option dialogs in %s', (locale) => {
    setup(locale)
    const view = render(<ReportModal kind="plans" onClose={() => {}} />)
    assertEnglishUi()
    view.unmount()
    render(<DietReportModal onClose={() => {}} />)
    assertEnglishUi()
  })
})
