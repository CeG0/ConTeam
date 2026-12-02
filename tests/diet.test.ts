import { describe, expect, it } from 'vitest'
import {
  exclusionTerms,
  normalizeDiet,
  recipeMatchesExclusion,
  saveBeacon,
  saveRecipe,
  validDietImage
} from '../src/shared/diet'
import {
  buildReportData,
  validateReportOptions
} from '../src/shared/reportData'
import { buildReportHtml } from '../src/main/reportHtml'
import type { DietState, RecipeInput } from '../src/shared/types'
import type { ReportOptions } from '../src/shared/reportTypes'
import { testState } from './fixtures'

const now = new Date('2026-11-29T12:00:00Z')
const recipe = (overrides: Partial<RecipeInput> = {}): RecipeInput => ({
  name: '番茄炒蛋',
  tags: ['素菜', '中国菜'],
  ingredients: '番茄 200 g，鸡蛋 2 个',
  method: '番茄切块，炒熟鸡蛋后合炒。',
  notes: '少盐',
  status: 'active',
  ...overrides
})
const empty = (): DietState => ({ recipes: [], beacons: [], revisions: [] })
const options = (overrides: Partial<ReportOptions> = {}): ReportOptions => ({
  kind: 'diet',
  from: '2026-11-01',
  to: '2026-11-30',
  sections: ['recipes', 'beacons', 'revisions'],
  includeNotes: true,
  maskAmounts: false,
  includeAI: false,
  landscape: false,
  ...overrides
})

describe('diet records and history', () => {
  it('keeps immutable text revisions across editing, retiring and restoring without duplicating photos', () => {
    const diet = empty()
    const first = saveRecipe(
      diet,
      recipe({ image: 'data:image/png;base64,AAAA' }),
      'r1',
      now
    )
    saveRecipe(diet, { ...first, method: '新做法' }, 'r1', now)
    saveRecipe(diet, { ...diet.recipes[0], status: 'retired' }, 'r1', now)
    saveRecipe(diet, { ...diet.recipes[0], status: 'active' }, 'r1', now)
    expect(diet.revisions.map((item) => item.action)).toEqual([
      'create',
      'update',
      'retire',
      'restore'
    ])
    expect(diet.revisions[0].snapshot.method).not.toBe('新做法')
    expect(diet.revisions[0].snapshot).not.toHaveProperty('image')
    expect(diet.recipes[0].image).toBe('data:image/png;base64,AAAA')
  })
  it('validates required fields, status and image URLs', () => {
    const diet = empty()
    expect(() => saveRecipe(diet, recipe({ name: '' }), 'r1')).toThrow()
    expect(() => saveRecipe(diet, recipe({ method: '' }), 'r1')).toThrow()
    expect(() =>
      saveRecipe(diet, recipe({ image: 'https://tracker/image.png' }), 'r1')
    ).toThrow()
    expect(validDietImage('data:image/svg+xml;base64,AAAA')).toBe(false)
    expect(validDietImage('data:image/png;base64,' + 'A'.repeat(1400000))).toBe(
      false
    )
    expect(diet.recipes).toHaveLength(0)
  })
  it('persists beacon rating and invalid status and rejects invalid ratings', () => {
    const diet = empty()
    const input = {
      name: '心动餐厅',
      address: '测试地址',
      rating: 5,
      status: 'active' as const,
      notes: '推荐汤面'
    }
    const item = saveBeacon(diet, input, 'b1', now)
    saveBeacon(diet, { ...item, status: 'invalid' }, 'b1', now)
    expect(diet.beacons).toHaveLength(1)
    expect(diet.beacons[0].status).toBe('invalid')
    expect(() => saveBeacon(diet, { ...input, rating: 6 }, 'b2')).toThrow()
    expect(() => saveBeacon(diet, { ...input, rating: 1.5 }, 'b2')).toThrow()
  })
  it('deduplicates tags and bounds text revision storage', () => {
    const diet = empty()
    saveRecipe(diet, recipe({ tags: ['素菜', '素菜', ''] }), 'r1', now)
    expect(diet.recipes[0].tags).toEqual(['素菜'])
    for (let i = 0; i < 1005; i++)
      saveRecipe(diet, { ...diet.recipes[0], notes: String(i) }, 'r1', now)
    expect(diet.revisions).toHaveLength(1000)
  })
  it('normalizes imports and preserves valid embedded images', () => {
    const diet = empty()
    saveRecipe(
      diet,
      recipe({ image: 'data:image/jpeg;base64,AAAA' }),
      'r1',
      now
    )
    const imported = normalizeDiet({
      ...diet,
      beacons: [null],
      recipes: [...diet.recipes, null, { id: 'invalid' }]
    })
    expect(imported.recipes).toHaveLength(1)
    expect(imported.recipes[0]).toEqual(diet.recipes[0])
    expect(imported.revisions).toEqual(diet.revisions)
  })
})

describe('selected diet PDF content', () => {
  it('excludes matching recipes and their revisions on the backend too', () => {
    const state = testState()
    saveRecipe(state.diet, recipe(), 'r1', now)
    saveRecipe(
      state.diet,
      recipe({ name: '宫保鸡丁', ingredients: '鸡肉、花生' }),
      'r2',
      now
    )
    const data = buildReportData(
      state,
      options({ recipeIds: ['r1', 'r2'], recipeExcludeTerms: '花生，香菜' }),
      now
    )
    expect(data.diet?.recipes.map((item) => item.id)).toEqual(['r1'])
    expect(data.diet?.revisions.map((item) => item.recipeId)).toEqual(['r1'])
    expect(exclusionTerms(' 花生，香菜;花生 ')).toEqual(['花生', '香菜'])
    expect(recipeMatchesExclusion(state.diet.recipes[0], ['少盐'])).toBe(true)
  })
  it('treats an explicitly empty selection as no items, not all items', () => {
    const state = testState()
    saveRecipe(state.diet, recipe(), 'r1', now)
    const data = buildReportData(
      state,
      options({ recipeIds: [], beaconIds: [] }),
      now
    )
    expect(data.diet).toEqual({ recipes: [], beacons: [], revisions: [] })
  })
  it('filters retired content and revision dates; exports revision-only reports', () => {
    const state = testState()
    saveRecipe(state.diet, recipe(), 'r1', new Date('2026-10-01T12:00:00Z'))
    saveRecipe(
      state.diet,
      { ...state.diet.recipes[0], status: 'retired' },
      'r1',
      now
    )
    expect(buildReportData(state, options(), now).diet?.recipes).toEqual([])
    const data = buildReportData(
      state,
      options({ sections: ['revisions'], includeRetired: true }),
      now
    )
    expect(data.diet?.recipes).toEqual([])
    expect(data.diet?.revisions).toHaveLength(1)
    expect(data.diet?.revisions[0].action).toBe('retire')
  })
  it('escapes user text and uses embedded photos in report HTML', () => {
    const state = testState()
    saveRecipe(
      state.diet,
      recipe({
        name: '<script>alert(1)</script>',
        image: 'data:image/png;base64,AAAA'
      }),
      'r1',
      now
    )
    const html = buildReportHtml(buildReportData(state, options(), now))
    expect(html).toContain('&lt;script&gt;')
    expect(html).not.toContain('<script>')
    expect(html).toContain('data:image/png;base64,AAAA')
    expect(html).toContain('制作方法')
    expect(validateReportOptions(options()).ok).toBe(true)
    expect(validateReportOptions(options({ sections: ['assets'] })).ok).toBe(
      false
    )
  })
})
