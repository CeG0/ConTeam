import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({
  net: { fetch: vi.fn() }
}))

import {
  aiEndpointCandidates,
  curatedModelsFor,
  effectiveMaxTokens,
  errorMessageFromStatus,
  mergeModels,
  normalizeAiEndpoints,
  parseProviderError
} from '../src/main/ai'

describe('AI endpoint candidates', () => {
  it('keeps Zhipu /api/paas/v4 intact and never appends /v1', () => {
    const candidates = aiEndpointCandidates('https://open.bigmodel.cn/api/paas/v4')
    expect(candidates).toHaveLength(1)
    expect(candidates[0].chat).toBe('https://open.bigmodel.cn/api/paas/v4/chat/completions')
    expect(candidates[0].models).toBe('https://open.bigmodel.cn/api/paas/v4/models')
    expect(candidates[0].chat).not.toContain('/v4/v1')
  })

  it('adds /v1 only as a fallback for a bare DeepSeek base', () => {
    const candidates = aiEndpointCandidates('https://api.deepseek.com')
    expect(candidates.map((item) => item.base)).toEqual([
      'https://api.deepseek.com',
      'https://api.deepseek.com/v1'
    ])
    expect(candidates[1].chat).toBe('https://api.deepseek.com/v1/chat/completions')
  })

  it('normalizes full chat URLs and trailing slashes', () => {
    expect(
      normalizeAiEndpoints('https://open.bigmodel.cn/api/paas/v4/chat/completions/').chat
    ).toBe('https://open.bigmodel.cn/api/paas/v4/chat/completions')
    expect(normalizeAiEndpoints('https://api.deepseek.com/v1/').chat).toBe(
      'https://api.deepseek.com/v1/chat/completions'
    )
  })

  it('rejects non-http addresses', () => {
    expect(() => aiEndpointCandidates('open.bigmodel.cn/api/paas/v4')).toThrow(/http/)
  })
})

describe('AI provider errors', () => {
  it('parses Zhipu error bodies', () => {
    expect(parseProviderError('{"error":{"code":"1211","message":"模型不存在"}}')).toMatchObject({
      code: '1211',
      message: '模型不存在'
    })
  })

  it('keeps the provider message and suggests the model list', () => {
    const message = errorMessageFromStatus(
      404,
      '{"error":{"code":"1211","message":"模型不存在"}}',
      'https://open.bigmodel.cn/api/paas/v4'
    )
    expect(message).toContain('模型不存在')
    expect(message).toContain('获取模型列表')
  })

  it('explains the correct Zhipu path for a route-level 404', () => {
    const message = errorMessageFromStatus(
      404,
      '<html>not found</html>',
      'https://open.bigmodel.cn/api/paas/v4'
    )
    expect(message).toContain('/api/paas/v4')
    expect(message).toContain('不要额外添加 /v1')
  })
})

describe('AI model list merging', () => {
  it('merges remote and curated models without duplicates', () => {
    const merged = mergeModels(['glm-4.6', 'glm-4.7-flash'], ['glm-4.7-flash', 'glm-4.5'])
    expect(merged.models).toEqual(['glm-4.6', 'glm-4.7-flash', 'glm-4.5'])
    expect(merged.source).toBe('merged')
  })

  it('returns curated models when /models is unavailable', () => {
    const merged = mergeModels([], ['glm-4.7-flash'])
    expect(merged.models).toEqual(['glm-4.7-flash'])
    expect(merged.source).toBe('curated')
  })

  it('includes glm-4.7-flash for Zhipu hosts', () => {
    expect(curatedModelsFor('https://open.bigmodel.cn/api/paas/v4')).toContain('glm-4.7-flash')
  })
})

describe('auto thinking budget', () => {
  const zhipuAuto = {
    ai: {
      baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
      model: 'glm-4.5',
      thinkingMode: 'auto' as const
    }
  } as unknown as import('../src/shared/types').Settings
  const zhipuDisabled = {
    ai: { ...zhipuAuto.ai, thinkingMode: 'disabled' as const }
  } as unknown as import('../src/shared/types').Settings
  const deepseek = {
    ai: {
      baseUrl: 'https://api.deepseek.com/v1',
      model: 'deepseek-chat',
      thinkingMode: 'auto' as const
    }
  } as unknown as import('../src/shared/types').Settings

  it('raises chat and analysis budgets for Zhipu auto thinking', () => {
    expect(effectiveMaxTokens(zhipuAuto, 900, 'chat')).toBe(3000)
    expect(effectiveMaxTokens(zhipuAuto, 1000, 'analysis')).toBe(3000)
    expect(effectiveMaxTokens(zhipuAuto, 800, 'report')).toBe(800)
  })

  it('does not raise disabled or non-Zhipu budgets', () => {
    expect(effectiveMaxTokens(zhipuDisabled, 900, 'chat')).toBe(900)
    expect(effectiveMaxTokens(deepseek, 900, 'chat')).toBe(900)
    expect(effectiveMaxTokens(zhipuAuto, 900, 'chat', true)).toBe(900)
  })
})
