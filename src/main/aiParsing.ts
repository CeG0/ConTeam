import { t } from "../shared/i18n"
import type { AiUsage } from '../shared/types'

export interface ProviderErrorInfo {
  code?: string
  message?: string
  type?: string
}

export interface AiReply {
  content: string
  reasoning: string
  refusal?: string
  finishReason?: string
  usage?: AiUsage
  responseId?: string
  serverModel?: string
  created?: number
  error?: ProviderErrorInfo | null
}

export interface AiDelta {
  content: string
  reasoning: string
  finishReason?: string
  usage?: AiUsage
  responseId?: string
  serverModel?: string
  created?: number
  error?: ProviderErrorInfo | null
}

export interface AiStreamResult {
  content: string
  reasoning: string
  frames: number
  sawDone: boolean
  sawUsage: boolean
  byteCount: number
  finishReason?: string
  usage?: AiUsage
  responseId?: string
  serverModel?: string
  created?: number
  error?: ProviderErrorInfo | null
}

export interface ChatMessageLike {
  role: string
  content: string
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object'
}

function numberOf(value: unknown): number | undefined {
  if (value === null || value === undefined || value === '') return undefined
  const n = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(n) ? n : undefined
}

/** Normalize strings or OpenAI-style content part arrays. */
export function textOf(value: unknown): string {
  if (typeof value === 'string') return value
  if (Array.isArray(value)) {
    return value
      .map((part) => {
        if (isRecord(part) && (part.type === 'reasoning' || part.type === 'thinking')) {
          return ''
        }
        return textOf(part)
      })
      .join('')
  }
  if (isRecord(value)) {
    if (typeof value.text === 'string') return value.text
    if (typeof value.content === 'string') return value.content
  }
  return ''
}

export function normalizeFinishReason(value?: string): string | undefined {
  if (value === 'max_tokens') return 'length'
  return value
}

/**
 * Detect a response that looks complete but is actually truncated/incomplete.
 * Empty content is handled separately by callers.
 */
export function isIncompleteReply(
  reply: {
    content: string
    reasoning?: string
    finishReason?: string
    usage?: AiUsage
  },
  maxTokens?: number,
  stream?: { sawDone?: boolean; error?: unknown }
): boolean {
  const finish = normalizeFinishReason(reply.finishReason)
  if (finish === 'content_filter' || finish === 'sensitive') return false
  if (finish === 'length') return true

  const content = reply.content || ''
  const reasoning = reply.reasoning || ''
  const completionTokens = reply.usage?.completionTokens
  const reasoningTokens = reply.usage?.reasoningTokens ?? 0

  if (stream && stream.error && !finish) return true
  if (stream && stream.sawDone === false && !finish) return true

  if (
    maxTokens &&
    completionTokens !== undefined &&
    completionTokens >= maxTokens &&
    (reasoningTokens > 0 || !finish)
  ) {
    return true
  }

  if (
    !finish &&
    maxTokens &&
    reasoning.length > 0 &&
    content.length > 0 &&
    content.length <= 3 &&
    content.length + reasoning.length >= maxTokens * 0.8
  ) {
    return true
  }

  return false
}

export function usageOf(value: unknown): AiUsage | undefined {
  if (!isRecord(value)) return undefined
  const details = isRecord(value.completion_tokens_details)
    ? value.completion_tokens_details
    : isRecord(value.completionTokensDetails)
      ? value.completionTokensDetails
      : undefined
  const promptTokens = numberOf(value.prompt_tokens ?? value.promptTokens)
  const completionTokens = numberOf(value.completion_tokens ?? value.completionTokens)
  const totalTokens = numberOf(value.total_tokens ?? value.totalTokens)
  const reasoningTokens =
    numberOf(details?.reasoning_tokens ?? details?.reasoningTokens) ?? undefined
  if (
    promptTokens === undefined &&
    completionTokens === undefined &&
    totalTokens === undefined &&
    reasoningTokens === undefined
  ) {
    return undefined
  }
  return { promptTokens, completionTokens, totalTokens, reasoningTokens }
}

/** Detect provider error envelopes that may appear even with HTTP 200. */
export function providerErrorFromObject(data: unknown): ProviderErrorInfo | null {
  if (!isRecord(data)) return null
  const rawError = data.error
  if (typeof rawError === 'string' && rawError.trim()) {
    return { message: rawError.trim() }
  }
  if (isRecord(rawError)) {
    const message =
      typeof rawError.message === 'string'
        ? rawError.message
        : typeof rawError.msg === 'string'
          ? rawError.msg
          : ''
    const code = rawError.code !== undefined ? String(rawError.code) : undefined
    const type = typeof rawError.type === 'string' ? rawError.type : undefined
    if (message || code || type) return { message, code, type }
  }
  const message =
    typeof data.message === 'string'
      ? data.message
      : typeof data.msg === 'string'
        ? data.msg
        : ''
  if (message && data.code !== undefined) {
    return { message, code: String(data.code) }
  }
  if (message && data.choices === undefined && data.data === undefined) {
    return { message }
  }
  return null
}

export function extractReply(data: unknown): AiReply {
  const error = providerErrorFromObject(data)
  if (!isRecord(data)) {
    return { content: '', reasoning: '', error }
  }
  const choices = Array.isArray(data.choices) ? data.choices : []
  const choice = isRecord(choices[0]) ? choices[0] : undefined
  const message = isRecord(choice?.message) ? choice.message : undefined
  const content =
    textOf(message?.content) ||
    textOf(choice?.text) ||
    textOf(data.output_text) ||
    textOf(data.outputText) ||
    textOf(data.response)
  const reasoning =
    textOf(message?.reasoning_content) ||
    textOf(message?.reasoningContent) ||
    textOf(message?.reasoning) ||
    textOf(choice?.reasoning_content) ||
    textOf(choice?.reasoning)
  const refusal = textOf(message?.refusal)
  const finishReason =
    typeof choice?.finish_reason === 'string'
      ? choice.finish_reason
      : typeof data.finish_reason === 'string'
        ? data.finish_reason
        : undefined
  return {
    content,
    reasoning,
    refusal: refusal || undefined,
    finishReason,
    usage: usageOf(data.usage),
    responseId: typeof data.id === 'string' ? data.id : undefined,
    serverModel: typeof data.model === 'string' ? data.model : undefined,
    created: numberOf(data.created),
    error
  }
}

export function extractDelta(data: unknown): AiDelta {
  const error = providerErrorFromObject(data)
  if (!isRecord(data)) return { content: '', reasoning: '', error }
  const choices = Array.isArray(data.choices) ? data.choices : []
  const choice = isRecord(choices[0]) ? choices[0] : undefined
  const delta = isRecord(choice?.delta)
    ? choice.delta
    : isRecord(choice?.message)
      ? choice.message
      : choice
  const content = textOf(delta?.content) || textOf(choice?.text)
  const reasoning =
    textOf(delta?.reasoning_content) ||
    textOf(delta?.reasoningContent) ||
    textOf(delta?.reasoning) ||
    textOf(choice?.reasoning_content)
  const finishReason =
    typeof choice?.finish_reason === 'string'
      ? choice.finish_reason
      : typeof data.finish_reason === 'string'
        ? data.finish_reason
        : undefined
  return {
    content,
    reasoning,
    finishReason,
    usage: usageOf(data.usage),
    responseId: typeof data.id === 'string' ? data.id : undefined,
    serverModel: typeof data.model === 'string' ? data.model : undefined,
    created: numberOf(data.created),
    error
  }
}

/**
 * Read an SSE / NDJSON stream and collect content/reasoning/usage.
 * The parser supports multi-line data frames, comments, event: error,
 * raw JSON lines, and flushes a truncated final UTF-8 sequence.
 */
export async function readSseResponse(
  response: Response,
  onDelta: (delta: string) => void
): Promise<AiStreamResult> {
  if (!response.body) throw new Error(t("AI 服务未返回可读取的响应体"))
  const result: AiStreamResult = {
    content: '',
    reasoning: '',
    frames: 0,
    sawDone: false,
    sawUsage: false,
    byteCount: 0
  }
  const reader = response.body.getReader()
  const decoder = new TextDecoder('utf-8')
  let buffer = ''
  let dataLines: string[] = []
  let eventName = ''
  let stopped = false

  const flush = (): void => {
    if (!dataLines.length) {
      eventName = ''
      return
    }
    const payload = dataLines.join('\n').trim()
    dataLines = []
    const event = eventName
    eventName = ''
    if (!payload) return
    if (payload === '[DONE]') {
      result.sawDone = true
      return
    }
    let data: unknown
    try {
      data = JSON.parse(payload)
    } catch {
      return
    }
    result.frames += 1
    const delta = extractDelta(data)
    if (delta.error || event === 'error') {
      result.error = delta.error || { message: payload.slice(0, 200) }
      stopped = true
      return
    }
    if (delta.content) {
      result.content += delta.content
      onDelta(delta.content)
    }
    if (delta.reasoning) result.reasoning += delta.reasoning
    if (delta.finishReason) result.finishReason = delta.finishReason
    if (delta.usage) {
      result.usage = delta.usage
      result.sawUsage = true
    }
    if (delta.responseId) result.responseId = delta.responseId
    if (delta.serverModel) result.serverModel = delta.serverModel
    if (delta.created !== undefined) result.created = delta.created
  }

  const processLine = (rawLine: string): void => {
    const line = rawLine.replace(/\r$/, '')
    if (!line) {
      flush()
      return
    }
    if (line.startsWith(':')) return
    if (line.startsWith('event:')) {
      eventName = line.slice(6).trim()
      return
    }
    if (line.startsWith('data:')) {
      dataLines.push(line.slice(5).trimStart())
      return
    }
    const trimmed = line.trim()
    if (trimmed.startsWith('{')) {
      dataLines.push(trimmed)
      flush()
    }
  }

  try {
    while (!stopped) {
      const { done, value } = await reader.read()
      if (done) break
      if (value) result.byteCount += value.byteLength
      buffer += decoder.decode(value, { stream: true })
      let newlineIndex = buffer.indexOf('\n')
      while (newlineIndex >= 0) {
        processLine(buffer.slice(0, newlineIndex))
        buffer = buffer.slice(newlineIndex + 1)
        if (stopped) break
        newlineIndex = buffer.indexOf('\n')
      }
    }
    buffer += decoder.decode()
    if (!stopped && buffer) processLine(buffer)
    flush()
    return result
  } finally {
    try {
      await reader.cancel()
    } catch {
      // ignore
    }
  }
}

export function isZhipuThinkingModel(baseUrl: string, model: string): boolean {
  return (
    /bigmodel\.cn|z\.ai/i.test(baseUrl) &&
    /^glm-4\.(7|6|5)(?:-|$)/i.test(model.trim())
  )
}

export function usesOpenAiReasoningBudget(baseUrl: string, model: string): boolean {
  return /^https:\/\/api\.openai\.com(?:\/|$)/i.test(baseUrl) &&
    /^(?:gpt-[56]|o[1-9])(?:[.-]|$)/i.test(model.trim())
}

export function buildChatPayload(
  settings: { ai: { model: string; temperature: number; thinkingMode?: 'auto' | 'disabled' } },
  messages: ChatMessageLike[],
  baseUrl: string,
  options: { stream: boolean; maxTokens?: number; disableThinking?: boolean }
): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    model: settings.ai.model,
    messages,
    stream: options.stream
  }
  const maxTokens = options.maxTokens ?? 900
  if (usesOpenAiReasoningBudget(baseUrl, settings.ai.model)) {
    payload.max_completion_tokens = maxTokens
  } else {
    payload.temperature = settings.ai.temperature
    payload.max_tokens = maxTokens
  }
  const mode = settings.ai.thinkingMode || 'disabled'
  const disableThinking = options.disableThinking ?? mode !== 'auto'
  if (disableThinking && isZhipuThinkingModel(baseUrl, settings.ai.model)) {
    payload.thinking = { type: 'disabled' }
  }
  return payload
}
