import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({
  net: { fetch: vi.fn() }
}))
vi.mock('../src/main/security', () => ({
  decryptSecret: () => 'test-key',
  encryptSecret: () => 'encrypted'
}))

import { net } from 'electron'
import { AiService } from '../src/main/ai'
import type { Settings } from '../src/shared/types'

function settings(): Settings {
  return {
    ai: {
      baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
      model: 'glm-4.5',
      apiKeyEnc: 'encrypted',
      temperature: 0.4,
      autoDaily: false,
      thinkingMode: 'auto',
      dataScope: {
        notes: false,
        transactions: true,
        snapshots: true,
        planTitles: true,
        history: true
      }
    }
  } as unknown as Settings
}

function sseResponse(body: string): Response {
  return new Response(body, {
    headers: { 'content-type': 'text/event-stream' }
  })
}

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    headers: { 'content-type': 'application/json' }
  })
}

describe('AI stream truncation recovery', () => {
  it('replaces a one-character truncated stream with the complete fallback', async () => {
    const oneChar =
      `data: ${JSON.stringify({ choices: [{ delta: { content: '一' } }] })}\n\n` +
      `data: ${JSON.stringify({
        choices: [{ delta: {}, finish_reason: 'length' }],
        usage: {
          prompt_tokens: 10,
          completion_tokens: 900,
          total_tokens: 910,
          completion_tokens_details: { reasoning_tokens: 899 }
        }
      })}\n\n` +
      `data: [DONE]\n\n`
    const full = '这是完整的回退回答。'
    vi.mocked(net.fetch)
      .mockResolvedValueOnce(sseResponse(oneChar))
      .mockResolvedValueOnce(
        jsonResponse({
          id: 'fallback-1',
          model: 'glm-4.5',
          choices: [
            {
              message: { role: 'assistant', content: full },
              finish_reason: 'stop'
            }
          ],
          usage: { prompt_tokens: 10, completion_tokens: 8, total_tokens: 18 }
        })
      )

    const deltas: string[] = []
    const replaces: string[] = []
    const service = new AiService()
    const text = await service.stream(
      settings(),
      [{ role: 'user', content: '测试' }],
      (delta) => deltas.push(delta),
      {
        kind: 'chat',
        onReplace: (value) => replaces.push(value)
      }
    )

    expect(text).toBe(full)
    expect(deltas).toEqual(['一'])
    expect(replaces).toEqual([full])
    expect(service.wasLastStreamIncomplete()).toBe(false)
    expect(service.getDiagnostics()[0].incomplete).toBe(false)
  })

  it('keeps the partial text when the fallback also fails', async () => {
    const oneChar =
      `data: ${JSON.stringify({ choices: [{ delta: { content: '一' } }] })}\n\n` +
      `data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'length' }] })}\n\n`
    vi.mocked(net.fetch)
      .mockResolvedValueOnce(sseResponse(oneChar))
      .mockRejectedValueOnce(new Error('fallback network failure'))

    const service = new AiService()
    const text = await service.stream(
      settings(),
      [{ role: 'user', content: '测试' }],
      () => undefined,
      { kind: 'chat' }
    )
    expect(text).toBe('一')
    expect(service.wasLastStreamIncomplete()).toBe(true)
  })
})
