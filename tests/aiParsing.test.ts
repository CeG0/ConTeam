import { describe, expect, it } from 'vitest'
import {
  buildChatPayload,
  extractDelta,
  extractReply,
  isIncompleteReply,
  providerErrorFromObject,
  readSseResponse,
  textOf
} from '../src/main/aiParsing'

async function readSse(text: string): Promise<{ content: string; reasoning: string; result: Awaited<ReturnType<typeof readSseResponse>>; deltas: string[] }> {
  const deltas: string[] = []
  const response = new Response(text, {
    headers: { 'content-type': 'text/event-stream' }
  })
  const result = await readSseResponse(response, (delta) => deltas.push(delta))
  return { content: result.content, reasoning: result.reasoning, result, deltas }
}

describe('AI reply parsing', () => {
  it('reads a normal OpenAI reply with usage and finish reason', () => {
    const reply = extractReply({
      id: 'resp-1',
      model: 'glm-4.7-flash',
      choices: [
        {
          message: { role: 'assistant', content: '你好' },
          finish_reason: 'stop'
        }
      ],
      usage: {
        prompt_tokens: 7,
        completion_tokens: 2,
        total_tokens: 9,
        completion_tokens_details: { reasoning_tokens: 0 }
      }
    })
    expect(reply.content).toBe('你好')
    expect(reply.finishReason).toBe('stop')
    expect(reply.usage).toMatchObject({
      promptTokens: 7,
      completionTokens: 2,
      totalTokens: 9,
      reasoningTokens: 0
    })
    expect(reply.responseId).toBe('resp-1')
    expect(reply.serverModel).toBe('glm-4.7-flash')
  })

  it('reads reasoning-only replies and content arrays', () => {
    const reasoning = extractReply({
      choices: [
        {
          message: { content: '', reasoning_content: '思考中' },
          finish_reason: 'length'
        }
      ],
      usage: { completion_tokens: 64, total_tokens: 71 }
    })
    expect(reasoning.content).toBe('')
    expect(reasoning.reasoning).toBe('思考中')
    expect(reasoning.finishReason).toBe('length')

    const parts = extractReply({
      choices: [
        {
          message: {
            content: [
              { type: 'text', text: '第一段' },
              { type: 'text', text: '第二段' }
            ]
          }
        }
      ]
    })
    expect(parts.content).toBe('第一段第二段')
  })

  it('supports legacy text and Ollama response shapes', () => {
    expect(extractReply({ choices: [{ text: 'legacy' }] }).content).toBe('legacy')
    expect(extractReply({ response: 'ollama' }).content).toBe('ollama')
  })

  it('detects 200 error envelopes', () => {
    expect(providerErrorFromObject({ error: { code: '1211', message: '模型不存在' } })).toMatchObject({
      code: '1211',
      message: '模型不存在'
    })
    expect(extractReply({ error: { message: 'boom' } }).error?.message).toBe('boom')
  })

  it('reads refusal / content policy metadata', () => {
    const reply = extractReply({
      choices: [{ message: { content: '', refusal: 'cannot help' }, finish_reason: 'content_filter' }]
    })
    expect(reply.refusal).toBe('cannot help')
    expect(reply.finishReason).toBe('content_filter')
  })

  it('skips reasoning/thinking content parts', () => {
    expect(
      textOf([
        { type: 'reasoning', text: 'hidden' },
        { type: 'text', text: 'visible' }
      ])
    ).toBe('visible')
  })
})

describe('incomplete detection', () => {
  it('flags length / max_tokens / budget exhaustion / one-char truncation', () => {
    expect(isIncompleteReply({ content: '一', finishReason: 'length' }, 900)).toBe(true)
    expect(isIncompleteReply({ content: '一', finishReason: 'max_tokens' }, 900)).toBe(true)
    expect(
      isIncompleteReply(
        {
          content: '一',
          reasoning: '很长很长的思考',
          usage: { completionTokens: 900, reasoningTokens: 899 }
        },
        900
      )
    ).toBe(true)
    expect(
      isIncompleteReply(
        { content: '一', reasoning: 'x'.repeat(100), finishReason: undefined },
        100
      )
    ).toBe(true)
  })

  it('does not flag normal short answers or content policy stops', () => {
    expect(isIncompleteReply({ content: 'OK', finishReason: 'stop' }, 900)).toBe(false)
    expect(
      isIncompleteReply({ content: '好的', reasoning: 'x'.repeat(100), finishReason: 'stop' }, 900)
    ).toBe(false)
    expect(isIncompleteReply({ content: '', finishReason: 'content_filter' }, 900)).toBe(false)
  })

  it('flags early EOF and SSE errors without a terminal finish reason', () => {
    expect(
      isIncompleteReply({ content: '部分' }, 900, { sawDone: false })
    ).toBe(true)
    expect(
      isIncompleteReply({ content: '部分' }, 900, {
        sawDone: true,
        error: { message: 'boom' }
      })
    ).toBe(true)
  })
})

describe('AI streaming deltas', () => {
  it('extracts content, reasoning and usage-only chunks', () => {
    expect(
      extractDelta({ choices: [{ delta: { content: 'a' }, finish_reason: 'stop' }] }).content
    ).toBe('a')
    expect(
      extractDelta({ choices: [{ delta: { reasoning_content: 'think' } }] }).reasoning
    ).toBe('think')
    const usageOnly = extractDelta({
      choices: [],
      usage: { prompt_tokens: 1, completion_tokens: 2, total_tokens: 3 }
    })
    expect(usageOnly.content).toBe('')
    expect(usageOnly.usage?.totalTokens).toBe(3)
  })

  it('extracts SSE error frames', () => {
    const delta = extractDelta({ error: { code: 'mock', message: 'sse failed' } })
    expect(delta.error?.message).toBe('sse failed')
  })
})

describe('SSE reader', () => {
  it('joins multi-line data frames and handles comments and [DONE]', async () => {
    const json = JSON.stringify({
      choices: [{ delta: { content: 'hello' }, finish_reason: 'stop' }]
    })
    const sse = `: keep-alive\n\ndata: ${json.slice(0, 12)}\ndata: ${json.slice(12)}\n\ndata: [DONE]\n\n`
    const { content, result } = await readSse(sse)
    expect(content).toBe('hello')
    expect(result.sawDone).toBe(true)
    expect(result.frames).toBe(1)
  })

  it('reads raw NDJSON lines', async () => {
    const sse = `${JSON.stringify({ choices: [{ delta: { content: 'nd' } }] })}\n`
    const { content } = await readSse(sse)
    expect(content).toBe('nd')
  })

  it('handles CRLF and usage-only frames', async () => {
    const sse =
      `data: ${JSON.stringify({ choices: [{ delta: { content: 'a' } }] })}\r\n\r\n` +
      `data: ${JSON.stringify({ choices: [], usage: { total_tokens: 4 } })}\r\n\r\n` +
      `data: [DONE]\r\n\r\n`
    const { content, result } = await readSse(sse)
    expect(content).toBe('a')
    expect(result.sawUsage).toBe(true)
    expect(result.usage?.totalTokens).toBe(4)
  })

  it('stops on an SSE error frame', async () => {
    const sse = `data: ${JSON.stringify({ error: { message: 'quota' } })}\n\n`
    const { content, result } = await readSse(sse)
    expect(content).toBe('')
    expect(result.error?.message).toBe('quota')
  })

  it('keeps a one-character content fragment with finish_reason length', async () => {
    const sse =
      `data: ${JSON.stringify({ choices: [{ delta: { content: '一' } }] })}\n\n` +
      `data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'length' }], usage: { completion_tokens: 900, total_tokens: 910, completion_tokens_details: { reasoning_tokens: 899 } } })}\n\n` +
      `data: [DONE]\n\n`
    const { content, result } = await readSse(sse)
    expect(content).toBe('一')
    expect(result.finishReason).toBe('length')
    expect(result.sawDone).toBe(true)
    expect(result.usage?.reasoningTokens).toBe(899)
  })
})

describe('AI chat payload', () => {
  const zhipu = {
    ai: { model: 'glm-4.7-flash', temperature: 0.4, thinkingMode: 'disabled' as const }
  }
  const deepseek = {
    ai: { model: 'deepseek-chat', temperature: 0.4, thinkingMode: 'disabled' as const }
  }

  it('disables thinking for Zhipu GLM-4.5/4.6/4.7 when configured', () => {
    const payload = buildChatPayload(
      zhipu,
      [{ role: 'user', content: 'hi' }],
      'https://open.bigmodel.cn/api/paas/v4',
      { stream: false }
    )
    expect(payload.thinking).toEqual({ type: 'disabled' })
  })

  it('keeps provider default when thinkingMode is auto', () => {
    const payload = buildChatPayload(
      { ai: { ...zhipu.ai, thinkingMode: 'auto' as const } },
      [{ role: 'user', content: 'hi' }],
      'https://open.bigmodel.cn/api/paas/v4',
      { stream: false }
    )
    expect(payload.thinking).toBeUndefined()
  })

  it('does not inject thinking for non-Zhipu providers', () => {
    const payload = buildChatPayload(
      deepseek,
      [{ role: 'user', content: 'hi' }],
      'https://api.deepseek.com/v1',
      { stream: true }
    )
    expect(payload.thinking).toBeUndefined()
  })
})
