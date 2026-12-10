// @vitest-environment happy-dom
import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
const mocks = vi.hoisted(() => ({
  plans: { upsert: vi.fn(), saveRecord: vi.fn() },
  assets: { openPlatform: vi.fn() }
}))
vi.mock('../src/renderer/src/lib/api', () => ({ api: mocks, errorText: (error: Error) => error.message }))
vi.mock('../src/main/security', () => ({ decryptSecret: () => '', maskSecret: () => '' }))
import { PlanModal } from '../src/renderer/src/plans/PlanModal'
import { PlansPage } from '../src/renderer/src/plans/PlansPage'
import { PlanRecordDialog } from '../src/renderer/src/plans/PlanRecordDialog'
import { PlanHistoryModal } from '../src/renderer/src/plans/PlanHistoryModal'
import { AssetTable } from '../src/renderer/src/economy/AssetTable'
import { useApp } from '../src/renderer/src/lib/store'
import { buildDerived } from '../src/main/portfolio'
import { localDateKey } from '../src/shared/plans'
import { testSettings, testState } from './fixtures'
import type { Plan, PublicState } from '../src/shared/types'

const today = localDateKey()
function setup() {
  const plan: Plan = { id: 'p', title: '日计划也能编辑', kind: 'daily', startDate: today, frequency: { type: 'once' }, project: '写作', archived: false, createdAt: new Date().toISOString() }
  const state = testState({ plans: [plan] })
  const publicState: PublicState = { ...state, aiWork: undefined, username: 'qa', settings: testSettings(), derived: buildDerived(state) }
  useApp.setState({ state: publicState, modal: null, toast: null })
  mocks.plans.upsert.mockResolvedValue(publicState)
  mocks.plans.saveRecord.mockResolvedValue(publicState)
  mocks.assets.openPlatform.mockResolvedValue(undefined)
  return { plan, state: publicState }
}

beforeEach(() => vi.clearAllMocks())
afterEach(cleanup)

describe('V1.4.1 renderer interactions', () => {
  it('starts with no frequency and submits only after a deliberate selection', async () => {
    setup()
    render(<PlanModal onClose={() => {}} />)
    const frequency = screen.getByLabelText('执行频次') as HTMLSelectElement
    const create = screen.getByRole('button', { name: '创建计划' }) as HTMLButtonElement
    expect(frequency.value).toBe('')
    expect(create.disabled).toBe(true)
    fireEvent.change(screen.getByLabelText('标题'), { target: { value: '新增计划' } })
    fireEvent.click(create)
    expect(mocks.plans.upsert).not.toHaveBeenCalled()
    fireEvent.change(screen.getByLabelText(/^所属项目/), { target: { value: '新项目' } })
    fireEvent.change(frequency, { target: { value: 'weekly' } })
    expect(create.disabled).toBe(false)
    fireEvent.click(create)
    await waitFor(() => expect(mocks.plans.upsert).toHaveBeenCalledWith(expect.objectContaining({ title: '新增计划', project: '新项目', frequency: { type: 'weekly', weekdays: [1, 3, 5] } })))
  })

  it('preserves an existing frequency and saves project reassignment on the original id', async () => {
    const { plan } = setup()
    render(<PlanModal plan={plan} onClose={() => {}} />)
    expect((screen.getByLabelText('执行频次') as HTMLSelectElement).value).toBe('once')
    fireEvent.change(screen.getByLabelText('标题'), { target: { value: '已修正标题' } })
    fireEvent.change(screen.getByLabelText(/^所属项目/), { target: { value: '' } })
    fireEvent.click(screen.getByRole('button', { name: '保存修改' }))
    await waitFor(() => expect(mocks.plans.upsert).toHaveBeenCalledWith(expect.objectContaining({ id: plan.id, project: undefined, title: '已修正标题', frequency: { type: 'once' } })))
  })

  it('offers editing for a future daily plan through the complete plan list', () => {
    const { state } = setup()
    state.plans[0].startDate = '2099-01-01'
    state.derived.planSummary = buildDerived({ ...testState(), plans: state.plans }).planSummary
    render(<PlansPage />)
    expect(screen.getByText('全部计划')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '编辑' }))
    expect(useApp.getState().modal).toMatchObject({ kind: 'plan', plan: { id: 'p', kind: 'daily' } })
    fireEvent.change(screen.getByLabelText('按项目查看'), { target: { value: 'none' } })
    expect(screen.getByText('没有匹配的计划')).toBeTruthy()
  })

  it('previews all advances and allows editing each entry while keeping the original revision', async () => {
    const { state } = setup()
    state.checkins = [{ id: 'c', planId: 'p', date: today, done: true, status: 'done', note: '原总结', updatedAt: 'revision-1', progress: [
      { id: 's1', text: '第一步', createdAt: '', updatedAt: '' }, { id: 's2', text: '第二步', createdAt: '', updatedAt: '' }
    ] }]
    const item = { planId: 'p', date: today, currentDate: today, title: '日计划也能编辑', kind: 'daily' as const, priority: 'normal' as const, status: 'done' as const }
    render(<PlanRecordDialog item={item} mode="edit" onClose={() => {}} />)
    expect(screen.getByText(/推进1：第一步/)).toBeTruthy()
    fireEvent.change(screen.getByLabelText('推进1'), { target: { value: '修正第一步' } })
    fireEvent.change(screen.getByLabelText(/^补充总结/), { target: { value: '修正总结' } })
    fireEvent.click(screen.getByRole('button', { name: '保存记录' }))
    await waitFor(() => expect(mocks.plans.saveRecord).toHaveBeenCalledWith(expect.objectContaining({ mode: 'edit', expectedUpdatedAt: 'revision-1', progress: [{ id: 's1', text: '修正第一步' }, { id: 's2', text: '第二步' }], note: '修正总结' })))
  })

  it('requires content before saving an advance and exposes the history editor', async () => {
    const { state } = setup()
    const item = { planId: 'p', date: today, currentDate: today, title: '日计划也能编辑', kind: 'daily' as const, priority: 'normal' as const, status: 'pending' as const }
    const view = render(<PlanRecordDialog item={item} mode="advance" onClose={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: '保存推进' }))
    expect(screen.getByRole('alert').textContent).toContain('请填写本次推进情况')
    expect(mocks.plans.saveRecord).not.toHaveBeenCalled()
    fireEvent.change(screen.getByLabelText('本次推进情况（必填）'), { target: { value: '完成初稿' } })
    fireEvent.click(screen.getByRole('button', { name: '保存推进' }))
    await waitFor(() => expect(mocks.plans.saveRecord).toHaveBeenCalledWith(expect.objectContaining({ mode: 'advance', newProgress: '完成初稿' })))
    view.unmount()
    state.checkins = [{ id: 'c', planId: 'p', date: today, done: false, progress: [{ id: 's', text: '完成初稿', createdAt: '', updatedAt: '' }] }]
    render(<PlanHistoryModal onClose={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: '编辑记录' }))
    expect(screen.getByRole('heading', { name: '编辑计划记录' })).toBeTruthy()
  })

  it('calls the platform opening API only when the button is clicked', async () => {
    const { state } = setup()
    const asset = { id: 'a', name: '基金', type: 'investment' as const, amountCNY: 100, updatedAt: '', meta: { kind: 'investment' as const, market: 'of' as const, code: '000001', name: '基金', nativeCurrency: 'CNY' as const, platformName: '基金官网', platformUrl: 'https://example.com/fund' } }
    state.assets = [asset]
    state.derived = buildDerived(testState({ assets: [asset] }))
    render(<AssetTable />)
    expect(mocks.assets.openPlatform).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: '打开平台' }))
    await waitFor(() => expect(mocks.assets.openPlatform).toHaveBeenCalledWith('a'))
  })
})
