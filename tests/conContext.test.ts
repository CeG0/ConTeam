import { describe, expect, it, vi } from 'vitest'
vi.mock('../src/main/security', () => ({
  decryptSecret: () => '',
  maskSecret: () => ''
}))
import {
  buildChatSystemMessage,
  buildReportAnalysisMessages
} from '../src/shared/prompts'
import { buildDerived } from '../src/main/portfolio'
import { buildReportData } from '../src/shared/reportData'
import { saveRecipe, saveBeacon } from '../src/shared/diet'
import { testSettings, testState } from './fixtures'

function context() {
  const state = testState()
  state.assets.push({
    id: 'a',
    name: '私有财务标记',
    type: 'savings',
    amountCNY: 90000,
    meta: { kind: 'savings', bank: '银行', savingsType: '活期' },
    updatedAt: '2026-11-29T00:00:00Z'
  })
  state.plans.push({
    id: 'p',
    title: '私有计划标记',
    kind: 'daily',
    startDate: '2026-11-29',
    frequency: { type: 'daily' },
    archived: false,
    createdAt: '2026-11-29T00:00:00Z'
  })
  saveRecipe(
    state.diet,
    {
      name: '私有食谱标记',
      tags: ['中国菜'],
      ingredients: '鸡蛋',
      method: '清蒸',
      notes: '私有备注标记',
      status: 'active',
      image: 'data:image/png;base64,AAAA'
    },
    'r'
  )
  saveBeacon(
    state.diet,
    {
      name: '面馆',
      address: '私有详细住址标记',
      notes: '',
      rating: 5,
      status: 'active'
    },
    'b'
  )
  const settings = testSettings()
  const ctx = {
    date: '2026-11-29',
    username: 'test',
    settings,
    derived: buildDerived(state, new Date('2026-11-29T12:00:00Z')),
    assets: state.assets,
    transactions: [],
    snapshots: [],
    plans: state.plans,
    checkins: [],
    diet: state.diet
  }
  return { state, ctx }
}

describe('Con data permission boundaries', () => {
  it('sends only the current Con by default', () => {
    const { ctx } = context()
    const diet = buildChatSystemMessage(ctx, 'diet').content
    expect(diet).toContain('私有食谱标记')
    expect(diet).not.toContain('私有财务标记')
    expect(diet).not.toContain('私有计划标记')
    const plans = buildChatSystemMessage(ctx, 'plans').content
    expect(plans).toContain('私有计划标记')
    expect(plans).not.toContain('私有食谱标记')
    expect(plans).not.toContain('私有财务标记')
  })
  it('honors explicit cross Con access and own-data opt-out', () => {
    const { ctx } = context()
    ctx.settings.ai.memory.dataAccess.diet.economy = true
    expect(buildChatSystemMessage(ctx, 'diet').content).toContain(
      '私有财务标记'
    )
    ctx.settings.ai.memory.dataAccess.diet.diet = false
    expect(buildChatSystemMessage(ctx, 'diet').content).not.toContain(
      '私有食谱标记'
    )
  })
  it('excludes photos and detailed addresses/notes unless notes are enabled', () => {
    const { ctx } = context()
    const before = buildChatSystemMessage(ctx, 'diet').content
    expect(before).not.toContain('私有详细住址标记')
    expect(before).not.toContain('私有备注标记')
    expect(before).not.toContain('data:image')
    ctx.settings.ai.dataScope.notes = true
    const after = buildChatSystemMessage(ctx, 'diet').content
    expect(after).toContain('私有详细住址标记')
    expect(after).not.toContain('data:image')
  })
  it('limits diet report AI to selected sections and never includes photo/address', () => {
    const { state } = context()
    const data = buildReportData(state, {
      kind: 'diet',
      from: '2026-11-01',
      to: '2026-11-30',
      sections: ['beacons', 'ai'],
      includeNotes: false,
      maskAmounts: false,
      includeAI: true,
      landscape: false
    })
    const sent = JSON.stringify(
      buildReportAnalysisMessages(data, state.settings.ai.dataScope)
    )
    expect(sent).toContain('面馆')
    expect(sent).not.toContain('私有食谱标记')
    expect(sent).not.toContain('私有详细住址标记')
    expect(sent).not.toContain('data:image')
  })
})

describe('V1.4.1 plan progress privacy', () => {
  it('includes progress only with the notes and plan-title permissions', () => {
    const { ctx } = context()
    ctx.plans[0].project = '项目分类标记'
    ctx.checkins.push({ id: 'c', planId: 'p', date: '2026-11-29', done: false, progress: [{ id: 's', text: '推进私有标记', createdAt: '', updatedAt: '' }] } as never)
    expect(buildChatSystemMessage(ctx, 'plans').content).not.toContain('推进私有标记')
    ctx.settings.ai.dataScope.notes = true
    expect(buildChatSystemMessage(ctx, 'plans').content).toContain('推进私有标记')
    expect(buildChatSystemMessage(ctx, 'plans').content).toContain('项目分类标记')
    ctx.settings.ai.dataScope.planTitles = false
    expect(buildChatSystemMessage(ctx, 'plans').content).not.toContain('推进私有标记')
    expect(buildChatSystemMessage(ctx, 'plans').content).not.toContain('项目分类标记')
  })
})
