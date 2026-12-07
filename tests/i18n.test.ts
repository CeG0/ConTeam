import { afterEach, describe, expect, it, vi } from 'vitest'
import { t, setLanguage, getLanguage, normalizeLanguage, dateLabel, localizeGeneratedText, localizePromptKeys } from '../src/shared/i18n'
vi.mock('../src/main/security', () => ({ decryptSecret: () => '', maskSecret: () => '' }))
import { buildDerived, publicSettings } from '../src/main/portfolio'
import { buildChatSystemMessage } from '../src/shared/prompts'
import { ASSET_TYPE_LABELS } from '../src/renderer/src/lib/constants'
import { completionSummary } from '../src/shared/planRecords'
import { messagesForLanguage } from '../src/shared/aiLanguage'
import { buildMemorySummaryMessages } from '../src/shared/memory'
import { migratePersistedData } from '../src/main/migrations'
import { buildReportData } from '../src/shared/reportData'
import { buildReportHtml } from '../src/main/reportHtml'
import { testState } from './fixtures'
import catalogues from '../src/shared/locales/catalogues.json'

afterEach(() => setLanguage('zh-CN'))

describe('application languages and data preservation', () => {
  it('has complete matching catalogues and no Chinese fallback in English resources', () => {
    const keys = Object.keys(catalogues['zh-CN']).sort()
    expect(keys.length).toBeGreaterThan(1400)
    for (const locale of ['zh-TW', 'en-US', 'en-GB'] as const) expect(Object.keys(catalogues[locale]).sort()).toEqual(keys)
    for (const value of Object.values(catalogues['en-US'])) expect(value).not.toMatch(/[\u3400-\u9fff]/)
  })
  it('changes labels created before switching languages without rewriting data', () => {
    setLanguage('en-US')
    expect(ASSET_TYPE_LABELS.savings).toBe('Savings')
    expect(t('已取消')).toBe('Canceled')
    setLanguage('en-GB')
    expect(t('已取消')).toBe('Cancelled')
    expect(t('重新分析')).toBe('Analyse again')
    setLanguage('zh-TW')
    expect(t('语言与地区')).toContain('語言')
    expect(t('设置')).toBe('設定')
  })
  it('keeps interpolated user content and original completion notes verbatim', () => {
    const text = '我的设置 {0} <script> & £20'
    const record = { note: text, progress: [{ id: 'step', text, createdAt: '', updatedAt: '' }] }
    const original = structuredClone(record)
    setLanguage('en-US')
    expect(completionSummary(record)).toBe(`Progress 1: ${text}\nCompletion summary: ${text}`)
    expect(record).toEqual(original)
  })
  it('relocalizes old system messages while preserving names inside them', () => {
    setLanguage('en-US')
    expect(localizeGeneratedText('任务「用户填写的计划」还没完成，记得打卡哦。')).toBe('"用户填写的计划" is not complete yet. Remember to check it off.')
    setLanguage('zh-TW')
    expect(localizeGeneratedText('Plan updated')).toBe('計劃已更新')
  })
  it('formats dates using US and UK order and falls back safely for old profiles', () => {
    const options = { year: 'numeric', month: '2-digit', day: '2-digit' } as const
    expect(dateLabel('2026-12-01', options, 'en-US')).toBe('12/01/2026')
    expect(dateLabel('2026-12-01', options, 'en-GB')).toBe('01/12/2026')
    expect(normalizeLanguage('unsupported')).toBe('zh-CN')
    for (const name of ['__proto__', 'constructor', 'toString']) expect(t(name, {}, 'en-US')).toBe(name)
    const state = testState()
    delete (state.settings as Partial<typeof state.settings>).language
    expect(migratePersistedData({ ...state, schemaVersion: 4 }).data.settings?.language).toBe('zh-CN')
    expect(getLanguage()).toBe('zh-CN')
  })
  it.each(['zh-CN', 'zh-TW', 'en-US', 'en-GB'] as const)('generates a localized PDF without changing selected user data: %s', (locale) => {
    setLanguage(locale)
    const state = testState()
    state.settings.language = locale
    state.plans.push({ id: 'p', kind: 'daily', title: '用户原文标题', description: '用户原文备注', startDate: '2026-12-01', frequency: { type: 'once' }, createdAt: '', archived: false })
    state.checkins.push({ id: 'c', planId: 'p', date: '2026-12-01', done: true, status: 'done', completedDate: '2026-12-01', note: '用户原文总结', progress: [{ id: 's', text: '用户原文推进', createdAt: '', updatedAt: '' }] })
    const original = structuredClone(state)
    const report = buildReportData(state, { kind: 'plans', from: '2026-12-01', to: '2026-12-01', sections: ['summary', 'completions'], includeNotes: true, includeAI: false, maskAmounts: false, landscape: false }, new Date('2026-12-01T12:00:00'))
    const html = buildReportHtml(report)
    expect(html).toContain(`lang="${locale}"`)
    expect(html).toContain('用户原文标题')
    expect(html).toContain('用户原文总结')
    expect(html).toContain(locale.startsWith('en') ? 'Progress 1:' : locale === 'zh-TW' ? '推進1' : '推进1')
    expect(state).toEqual(original)
  })
  it.each(['zh-CN', 'zh-TW', 'en-US', 'en-GB'] as const)('gives AI the selected response language without changing conversation contents: %s', (locale) => {
    const messages = [{ role: 'system' as const, content: 'existing instructions' }, { role: 'user' as const, content: '原始问题 £25 https://example.com' }]
    const original = structuredClone(messages)
    const result = messagesForLanguage(messages, locale)
    expect(result[0].content).toContain(locale === 'zh-CN' ? '简体中文' : locale === 'zh-TW' ? '繁體中文' : locale === 'en-GB' ? 'British English' : 'American English')
    expect(result[1]).toEqual(messages[1])
    expect(messages).toEqual(original)
  })
})

it('localizes AI context previews while retaining user text and all context fields', () => {
  setLanguage('en-US')
  const state = testState()
  state.settings.language = 'en-US'
  const ctx = { date: '2026-12-01', username: 'Example', settings: publicSettings(state), derived: buildDerived(state, new Date('2026-12-01T12:00:00')), assets: state.assets, transactions: state.transactions, snapshots: state.snapshots, plans: state.plans, checkins: state.checkins, diet: state.diet, health: state.health }
  for (const con of ['economy', 'plans', 'diet', 'health'] as const) expect(buildChatSystemMessage(ctx, con).content).not.toMatch(/[\u3400-\u9fff]/)
  const memory = buildMemorySummaryMessages('原始记忆', [])
  expect(memory[0].content).not.toMatch(/[\u3400-\u9fff]/)
  expect(JSON.parse(memory[1].content)).toEqual({ 'Previous summary': '原始记忆', 'New exchanges': [] })
  state.plans.push({ id: 'p', title: '用户原文计划', kind: 'daily', startDate: '2026-12-01', frequency: { type: 'once' }, archived: false, createdAt: '' })
  ctx.derived = buildDerived(state, new Date('2026-12-01T12:00:00'))
  expect(buildChatSystemMessage(ctx, 'plans').content).toContain('用户原文计划')
})

it('retains every projected field even if two translated labels coincide', () => {
  setLanguage('en-US')
  const source = { 新增: 'first', 添加: 'second' }
  const value = localizePromptKeys(source) as Record<string, unknown>
  expect(Object.keys(value)).toHaveLength(2)
  expect(Object.values(value).sort()).toEqual(['first', 'second'])
})
