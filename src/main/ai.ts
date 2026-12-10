import { messagesForLanguage } from '../shared/aiLanguage'
import { t } from "../shared/i18n"
import { net } from 'electron'
import type { AiDiagnostic, AiModelsResult, AiTestResult, Settings } from '../shared/types'
import type { AiMessage } from '../shared/prompts'
import { decryptSecret } from './security'
import {
  buildChatPayload,
  extractReply,
  isIncompleteReply,
  isZhipuThinkingModel,
  usesOpenAiReasoningBudget,
  providerErrorFromObject,
  readSseResponse,
  type AiReply,
  type AiStreamResult,
  type ProviderErrorInfo
} from './aiParsing'

export class AiRequestError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message)
    this.name = 'AiRequestError'
  }
}

export interface AiEndpointSet {
  base: string
  chat: string
  models: string
}

/**
 * Build candidate base URLs without mutating the user's input.
 * - The user's base URL is always candidate 0.
 * - `/v1` is only added as a fallback when the path does not already end in a version segment.
 * - This keeps Zhipu `.../api/paas/v4` intact while preserving old `https://api.deepseek.com` configs.
 */
export function aiEndpointCandidates(baseUrl: string): AiEndpointSet[] {
  let base = (baseUrl || '').trim().replace(/\/+$/, '')
  if (!/^https?:\/\//i.test(base)) {
    throw new AiRequestError(t("AI 接口地址必须以 http:// 或 https:// 开头"))
  }
  base = base.replace(/\/(chat\/completions|models)$/i, '')
  const bases = [base]
  if (!/\/v\d+(?:\.\d+)?$/i.test(base)) {
    bases.push(`${base}/v1`)
  }
  return bases.map((item) => ({
    base: item,
    chat: `${item}/chat/completions`,
    models: `${item}/models`
  }))
}

export function normalizeAiEndpoints(baseUrl: string): AiEndpointSet {
  return aiEndpointCandidates(baseUrl)[0]
}

export function parseProviderError(bodyText?: string): ProviderErrorInfo | null {
  if (!bodyText) return null
  try {
    return providerErrorFromObject(JSON.parse(bodyText))
  } catch {
    return null
  }
}

function modelHint(message: string): string {
  return /模型|model|不存在|not found|not exist/i.test(message)
    ? t("。请点击「获取模型列表」选择可用模型，或手动填写正确的模型 ID。")
    : ''
}

export function errorMessageFromStatus(
  status: number,
  bodyText?: string,
  baseUrl?: string
): string {
  const provider = parseProviderError(bodyText)
  const providerMessage = provider?.message?.trim()
  if (status === 401 || status === 403) {
    return providerMessage
      ? t("API Key 无效或没有权限（HTTP {0}）：{1}", {"0": status, "1": providerMessage})
      : t("API Key 无效或没有权限")
  }
  if (status === 404) {
    if (providerMessage) {
      return t("模型或接口不可用（HTTP 404）：{0}{1}", {"0": providerMessage, "1": modelHint(providerMessage)})
    }
    const hint = /bigmodel\.cn|z\.ai/i.test(baseUrl || '')
      ? t("；智谱 Base URL 应为 https://open.bigmodel.cn/api/paas/v4，不要额外添加 /v1")
      : ''
    return t("接口路径不存在（HTTP 404），请检查 Base URL{0}", {"0": hint})
  }
  if (status === 400 && providerMessage) {
    return t("AI 请求失败（HTTP 400）：{0}{1}", {"0": providerMessage, "1": modelHint(providerMessage)})
  }
  if (status === 429) return t("请求过于频繁或额度不足，请稍后再试")
  if (status >= 500) return t("AI 服务暂时不可用（HTTP {0}）", {"0": status})
  const snippet =
    providerMessage || bodyText?.slice(0, 200)?.replace(/\s+/g, ' ').trim()
  return snippet
    ? t("AI 请求失败（HTTP {0}）：{1}", {"0": status, "1": snippet})
    : t("AI 请求失败（HTTP {0}）", {"0": status})
}

function providerErrorMessage(provider: ProviderErrorInfo, baseUrl: string): string {
  if (provider.message) {
    return t("AI 返回错误：{0}{1}", {"0": provider.message, "1": provider.code ? `（${provider.code}）` : ''})
  }
  return errorMessageFromStatus(200, JSON.stringify({ error: provider }), baseUrl)
}

const MODEL_PRESETS: Array<{ test: RegExp; models: string[] }> = [
  {
    test: /bigmodel\.cn|z\.ai/i,
    models: [
      'glm-4.7-flash',
      'glm-4.6',
      'glm-4.6-flash',
      'glm-4.5',
      'glm-4.5-flash',
      'glm-4.5-air',
      'glm-4-plus',
      'glm-4-flash'
    ]
  },
  { test: /deepseek/i, models: ['deepseek-chat', 'deepseek-reasoner'] },
  { test: /openai\.com/i, models: ['gpt-4o-mini', 'gpt-4.1-mini', 'gpt-4o'] },
  {
    test: /dashscope|aliyuncs/i,
    models: ['qwen-plus', 'qwen-turbo', 'qwen-max']
  },
  { test: /moonshot/i, models: ['moonshot-v1-8k', 'moonshot-v1-32k'] }
]

export function curatedModelsFor(baseUrl: string): string[] {
  const found = MODEL_PRESETS.find((item) => item.test.test(baseUrl))
  return found ? [...found.models] : []
}

function parseModelIds(data: unknown): string[] {
  if (!data || typeof data !== 'object') return []
  const rows = (data as { data?: unknown }).data
  if (!Array.isArray(rows)) return []
  const ids: string[] = []
  for (const row of rows) {
    if (typeof row === 'string') {
      ids.push(row)
    } else if (row && typeof row === 'object') {
      const id = (row as { id?: unknown }).id
      if (typeof id === 'string') ids.push(id)
    }
  }
  return ids.map((id) => id.trim()).filter(Boolean)
}

export function mergeModels(
  remote: string[],
  curated: string[]
): { models: string[]; source: AiModelsResult['source'] } {
  const seen = new Set<string>()
  const models: string[] = []
  for (const item of [...remote, ...curated]) {
    const id = item.trim()
    if (!id || seen.has(id)) continue
    seen.add(id)
    models.push(id)
  }
  return {
    models: models.slice(0, 100),
    source: remote.length ? (models.length > remote.length ? 'merged' : 'remote') : 'curated'
  }
}

function apiKeyOf(settings: Settings): string {
  if (!settings.ai.apiKeyEnc) throw new AiRequestError(t("尚未配置 AI API Key，请先在设置中填写"))
  const key = decryptSecret(settings.ai.apiKeyEnc)
  if (!key) throw new AiRequestError(t("API Key 无法解密（可能更换了 Windows 用户或机器），请重新填写"))
  return key
}

function linkedSignal(external: AbortSignal | undefined, timeoutMs: number): {
  signal: AbortSignal
  cleanup: () => void
} {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(new Error('timeout')), timeoutMs)
  const onAbort = () => controller.abort(new Error('aborted'))
  if (external) {
    if (external.aborted) controller.abort(new Error('aborted'))
    else external.addEventListener('abort', onAbort, { once: true })
  }
  return {
    signal: controller.signal,
    cleanup: () => {
      clearTimeout(timer)
      external?.removeEventListener('abort', onAbort)
    }
  }
}

function sanitizeBaseUrl(baseUrl: string): string {
  try {
    const parsed = new URL(baseUrl)
    return `${parsed.origin}${parsed.pathname}`
  } catch {
    return baseUrl.replace(/\?.*$/, '')
  }
}

export function effectiveMaxTokens(
  settings: Settings,
  requested: number | undefined,
  kind: AiDiagnostic['kind'],
  disableThinking = false
): number {
  const base = requested ?? 900
  const fullAnswer = kind === 'chat' || kind === 'analysis'
  if (fullAnswer && usesOpenAiReasoningBudget(settings.ai.baseUrl, settings.ai.model)) return Math.max(base, 4096)
  if (
    fullAnswer &&
    !disableThinking &&
    isZhipuThinkingModel(settings.ai.baseUrl, settings.ai.model) &&
    (settings.ai.thinkingMode || 'disabled') === 'auto'
  ) {
    return Math.max(base, 3000)
  }
  return base
}

function looksHtml(text: string): boolean {
  const value = text.trimStart().toLowerCase()
  return (
    value.startsWith('<!doctype') ||
    value.startsWith('<html') ||
    value.startsWith('<') ||
    value.startsWith('<?xml')
  )
}

function isHtmlContentType(contentType: string): boolean {
  return /text\/html|application\/xhtml/i.test(contentType)
}

function isCrossOrigin(baseUrl: string, responseUrl: string): boolean {
  if (!responseUrl) return false
  try {
    return new URL(baseUrl).origin !== new URL(responseUrl).origin
  } catch {
    return false
  }
}

async function peekResponse(response: Response): Promise<string> {
  if (!response.body) return ''
  const reader = response.clone().body?.getReader()
  if (!reader) return ''
  try {
    const { value } = await reader.read()
    return value ? new TextDecoder('utf-8').decode(value.slice(0, 512)) : ''
  } finally {
    await reader.cancel().catch(() => undefined)
  }
}

interface ChatAttempt {
  endpoints: AiEndpointSet
  status: number
  contentType: string
  responseUrl: string
  redirected: boolean
  data?: unknown
  response?: Response
}

interface ChatRequestOptions {
  stream: boolean
  maxTokens?: number
  disableThinking?: boolean
  signal?: AbortSignal
}

async function postChatWithMeta(
  settings: Settings,
  messages: AiMessage[],
  options: ChatRequestOptions
): Promise<ChatAttempt> {
  messages = messagesForLanguage(messages, settings.language)
  const key = apiKeyOf(settings)
  const candidates = aiEndpointCandidates(settings.ai.baseUrl)
  let routeError: AiRequestError | null = null
  let providerError: AiRequestError | null = null

  for (const endpoints of candidates) {
    let response: Response
    try {
      response = await net.fetch(endpoints.chat, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: options.stream ? 'text/event-stream' : 'application/json',
          Authorization: `Bearer ${key}`
        },
        body: JSON.stringify(
          buildChatPayload(settings, messages, endpoints.base, {
            stream: options.stream,
            maxTokens: options.maxTokens,
            disableThinking: options.disableThinking
          })
        ),
        signal: options.signal
      })
    } catch (error) {
      if (error instanceof AiRequestError) throw error
      const err = error as Error
      if (err.name === 'AbortError' || /aborted|timeout/i.test(err.message)) {
        throw new AiRequestError(t("AI 请求超时或已取消"))
      }
      throw new AiRequestError(t("无法连接 AI 服务：{0}", {"0": err.message || t("网络错误")}))
    }

    const status = response.status
    const contentType = response.headers.get('content-type') || ''
    const responseUrl = response.url || ''
    const redirected = response.redirected

    if (!response.ok) {
      const text = await response.text().catch(() => '')
      const error = new AiRequestError(
        errorMessageFromStatus(status, text, endpoints.base),
        status
      )
      if (parseProviderError(text)) providerError = error
      if (status === 404 || status === 405) {
        routeError = routeError || error
        continue
      }
      throw error
    }

    if (redirected && isCrossOrigin(endpoints.base, responseUrl)) {
      await response.text().catch(() => '')
      routeError = new AiRequestError(
        t("接口返回了跨域重定向（HTTP 200，端点 {0}，最终地址 {1}）；请检查 Base URL 是否指向 API 根路径。", {"0": sanitizeBaseUrl(endpoints.base), "1": sanitizeBaseUrl(responseUrl)}),
        200
      )
      continue
    }

    if (options.stream) {
      if (contentType.includes('application/json')) {
        const text = await response.text().catch(() => '')
        if (looksHtml(text)) {
          routeError = new AiRequestError(
            t("接口返回网页而不是 JSON（HTTP 200，端点 {0}）；请检查 Base URL。", {"0": sanitizeBaseUrl(endpoints.base)}),
            200
          )
          continue
        }
        let data: unknown
        try {
          data = JSON.parse(text)
        } catch {
          routeError = new AiRequestError(
            t("AI 流式接口返回了非 JSON 内容（HTTP 200，Content-Type {0}）；请检查 Base URL。", {"0": contentType || t("未知")}),
            200
          )
          continue
        }
        const provider = providerErrorFromObject(data)
        if (provider) {
          throw new AiRequestError(providerErrorMessage(provider, endpoints.base), 200)
        }
        return {
          endpoints,
          status,
          contentType,
          responseUrl,
          redirected,
          data
        }
      }

      if (!contentType.includes('text/event-stream') && !contentType.includes('ndjson')) {
        const preview = await peekResponse(response)
        if (looksHtml(preview)) {
          await response.text().catch(() => '')
          routeError = new AiRequestError(
            t("接口返回网页而不是 JSON/SSE（HTTP 200，端点 {0}）；请检查 Base URL。", {"0": sanitizeBaseUrl(endpoints.base)}),
            200
          )
          continue
        }
      }

      return {
        endpoints,
        status,
        contentType,
        responseUrl,
        redirected,
        response
      }
    }

    const text = await response.text().catch(() => '')
    if (looksHtml(text)) {
      routeError = new AiRequestError(
        t("接口返回网页而不是 JSON（HTTP 200，Content-Type {0}，端点 {1}）；请检查 Base URL 是否指向 API 根路径。", {"0": contentType || t("未知"), "1": sanitizeBaseUrl(endpoints.base)}),
        200
      )
      continue
    }
    let data: unknown
    try {
      data = JSON.parse(text)
    } catch {
      routeError = new AiRequestError(
        t("AI 响应不是有效 JSON（HTTP 200，Content-Type {0}，端点 {1}）。", {"0": contentType || t("未知"), "1": sanitizeBaseUrl(endpoints.base)}),
        200
      )
      continue
    }
    const provider = providerErrorFromObject(data)
    if (provider) {
      throw new AiRequestError(providerErrorMessage(provider, endpoints.base), 200)
    }
    return {
      endpoints,
      status,
      contentType,
      responseUrl,
      redirected,
      data
    }
  }

  throw providerError || routeError || new AiRequestError(t("AI 请求失败"))
}

interface ReplyOptions {
  maxTokens?: number
  timeoutMs?: number
  signal?: AbortSignal
  disableThinking?: boolean
  allowRetry?: boolean
  onIncomplete?: () => void
  kind?: AiDiagnostic['kind']
  requestId?: string
  attempt?: number
}

interface StreamOptions {
  maxTokens?: number
  signal?: AbortSignal
  kind?: AiDiagnostic['kind']
  requestId?: string
  /** 用完整回退答案替换已经流式显示的部分文本 */
  onReplace?: (text: string) => void
}

export class AiService {
  private diagnostics: AiDiagnostic[] = []
  private lastStreamIncomplete = false

  getDiagnostics(): AiDiagnostic[] {
    return [...this.diagnostics].reverse()
  }

  wasLastStreamIncomplete(): boolean {
    return this.lastStreamIncomplete
  }

  latestDiagnostic(): AiDiagnostic | undefined {
    return this.diagnostics[this.diagnostics.length - 1]
  }

  private recordDiagnostic(diagnostic: AiDiagnostic): void {
    this.diagnostics.push(diagnostic)
    if (this.diagnostics.length > 10) this.diagnostics.shift()
  }

  private makeDiagnostic(args: {
    kind: AiDiagnostic['kind']
    requestId?: string
    settings: Settings
    attempt: ChatAttempt | null
    reply: AiReply | null
    stream: AiStreamResult | null
    attemptNo: number
    started: number
    streamMode: boolean
    maxTokens?: number
    status?: number
    error?: string
  }): AiDiagnostic {
    const attempt = args.attempt
    const reply = args.reply
    const stream = args.stream
    const content = reply?.content || stream?.content || ''
    const reasoning = reply?.reasoning || stream?.reasoning || ''
    return {
      at: new Date().toISOString(),
      kind: args.kind,
      requestId: args.requestId,
      model: args.settings.ai.model,
      baseUrl: sanitizeBaseUrl(attempt?.endpoints.base || args.settings.ai.baseUrl),
      stream: args.streamMode,
      maxTokens: args.maxTokens,
      thinkingMode: args.settings.ai.thinkingMode || 'disabled',
      attempt: args.attemptNo,
      elapsedMs: Date.now() - args.started,
      status: attempt?.status ?? args.status,
      contentType: attempt?.contentType,
      responseUrl: attempt?.responseUrl ? sanitizeBaseUrl(attempt.responseUrl) : undefined,
      redirected: attempt?.redirected,
      responseId: reply?.responseId || stream?.responseId,
      serverModel: reply?.serverModel || stream?.serverModel,
      frames: stream?.frames,
      sawDone: stream?.sawDone,
      sawUsage: stream?.sawUsage,
      contentChars: content.length,
      reasoningChars: reasoning.length,
      finishReason: reply?.finishReason || stream?.finishReason,
      usage: reply?.usage || stream?.usage,
      error: args.error,
      empty: content.length === 0,
      incomplete: isIncompleteReply(
        {
          content,
          reasoning,
          finishReason: reply?.finishReason || stream?.finishReason,
          usage: reply?.usage || stream?.usage
        },
        args.maxTokens,
        stream ? { sawDone: stream.sawDone, error: stream.error } : undefined
      )
    }
  }

  private async requestReplyOnce(
    settings: Settings,
    messages: AiMessage[],
    options: ReplyOptions
  ): Promise<{ reply: AiReply; attempt: ChatAttempt }> {
    const started = Date.now()
    const attemptNo = options.attempt ?? 1
    const kind = options.kind || 'chat'
    const maxTokens = effectiveMaxTokens(
      settings,
      options.maxTokens,
      kind,
      options.disableThinking === true
    )
    const linked = linkedSignal(options.signal, options.timeoutMs ?? 60_000)
    let attempt: ChatAttempt | null = null
    try {
      attempt = await postChatWithMeta(settings, messages, {
        stream: false,
        maxTokens,
        disableThinking: options.disableThinking,
        signal: linked.signal
      })
      const reply = extractReply(attempt.data)
      this.recordDiagnostic(
        this.makeDiagnostic({
          kind,
          requestId: options.requestId,
          settings,
          attempt,
          reply,
          stream: null,
          attemptNo,
          started,
          streamMode: false,
          maxTokens,
          error: reply.error?.message
        })
      )
      if (reply.error) {
        throw new AiRequestError(providerErrorMessage(reply.error, attempt.endpoints.base), attempt.status)
      }
      return { reply, attempt }
    } catch (error) {
      const failure = linked.signal.aborted
        ? new AiRequestError(options.signal?.aborted ? t("已取消请求") : t("AI 请求超时或已取消"))
        : error
      if (!attempt) {
        const status = failure instanceof AiRequestError ? failure.status : undefined
        if (!options.signal?.aborted) {
          this.recordDiagnostic(
            this.makeDiagnostic({
              kind,
              requestId: options.requestId,
              settings,
              attempt: null,
              reply: null,
              stream: null,
              attemptNo,
              started,
              streamMode: false,
              maxTokens,
              status,
              error: (failure as Error).message
            })
          )
        }
      }
      throw failure
    } finally {
      linked.cleanup()
    }
  }

  async test(settings: Settings): Promise<AiTestResult> {
    const started = Date.now()
    try {
      const model = (settings.ai.model || '').trim()
      if (!model) {
        const list = await this.listModels(settings)
        if (!list.ok) return { ok: false, message: list.message }
        return {
          ok: true,
          message: t("连接成功（{0}ms），请选择模型", {"0": Date.now() - started}),
          models: list.models,
          baseUrlUsed: list.baseUrlUsed
        }
      }

      const before = this.diagnostics.length
      const text = await this.complete(
        settings,
        [{ role: 'user', content: t("只回复 OK") }],
        {
          maxTokens: 256,
          timeoutMs: 30_000,
          kind: 'test'
        }
      )
      const attempts = this.diagnostics.slice(before)
      const latest = this.latestDiagnostic()
      if (!text.trim() || latest?.incomplete) {
        return {
          ok: false,
          message: latest?.incomplete
            ? t("模型可访问，但当前思考模式下输出仍不完整；请关闭思考模式后重试")
            : t("模型可访问，但没有返回正文"),
          diagnostic: latest
        }
      }
      const recovered =
        attempts.length > 1 && Boolean(attempts[0].empty || attempts[0].incomplete)
      const list = await this.listModels(settings)
      return {
        ok: true,
        message: recovered
          ? t("连接成功（{0}ms）；当前思考模式未返回完整正文，已用关闭思考探针验证。建议保持思考模式关闭。", {"0": Date.now() - started})
          : t("连接成功（{0}ms），模型 {1} 已验证", {"0": Date.now() - started, "1": model}),
        models: list.ok && list.models.length ? list.models : undefined,
        baseUrlUsed: latest?.baseUrl,
        modelVerified: true,
        diagnostic: latest
      }
    } catch (error) {
      return {
        ok: false,
        message: (error as Error).message || t("连接失败"),
        diagnostic: this.latestDiagnostic()
      }
    }
  }

  async complete(
    settings: Settings,
    messages: AiMessage[],
    options: ReplyOptions = {}
  ): Promise<string> {
    const kind = options.kind || 'chat'
    const firstMax = effectiveMaxTokens(
      settings,
      options.maxTokens,
      kind,
      options.disableThinking === true
    )
    const first = await this.requestReplyOnce(settings, messages, {
      ...options,
      attempt: 1
    })
    if (first.reply.refusal) {
      throw new AiRequestError(t("模型拒绝了本次请求，请调整问题内容"))
    }
    const firstText = first.reply.content.trim()
    const firstIncomplete = isIncompleteReply(first.reply, firstMax)
    const incomplete = (text: string): string => {
      if (options.onIncomplete) {
        options.onIncomplete()
        return text
      }
      return t("{0}\n\n（输出可能不完整：达到 max_tokens 上限）", {"0": text})
    }
    if (
      first.reply.finishReason === 'content_filter' ||
      first.reply.finishReason === 'sensitive'
    ) {
      throw new AiRequestError(t("模型因内容策略未返回正文，请调整问题内容"))
    }
    if (firstText && !firstIncomplete) return firstText
    if (!firstText && (options.allowRetry === false || !this.shouldRetryEmpty(first.reply))) {
      throw this.emptyError(first.reply, first.attempt)
    }
    if (options.allowRetry === false && firstText) return incomplete(firstText)

    const secondMax = Math.max(3000, (options.maxTokens ?? 900) * 3)
    let second: Awaited<ReturnType<AiService['requestReplyOnce']>>
    try {
      second = await this.requestReplyOnce(settings, messages, {
        ...options,
        maxTokens: secondMax,
        disableThinking: true,
        attempt: 2
      })
    } catch (error) {
      if (firstText && !options.signal?.aborted) return incomplete(firstText)
      throw error
    }
    if (second.reply.refusal) {
      throw new AiRequestError(t("模型拒绝了本次请求，请调整问题内容"))
    }
    const secondText = second.reply.content.trim()
    if (secondText && !isIncompleteReply(second.reply, secondMax)) {
      return secondText
    }
    if (secondText || firstText) return incomplete(secondText.length >= firstText.length ? secondText : firstText)
    throw this.emptyError(second.reply, second.attempt)
  }

  async stream(
    settings: Settings,
    messages: AiMessage[],
    onDelta: (delta: string) => void,
    options: StreamOptions = {}
  ): Promise<string> {
    const linked = linkedSignal(options.signal, 120_000)
    const started = Date.now()
    const kind = options.kind || 'chat'
    const maxTokens = effectiveMaxTokens(
      settings,
      options.maxTokens ?? 900,
      kind
    )
    this.lastStreamIncomplete = false
    let streamResult: AiStreamResult | null = null
    let streamError: Error | null = null
    let emitted = false

    const push = (text: string): void => {
      if (!text) return
      if (emitted && options.onReplace) options.onReplace(text)
      else onDelta(text)
      emitted = true
    }

    try {
      let attempt: ChatAttempt | null = null
      try {
        attempt = await postChatWithMeta(settings, messages, {
          stream: true,
          maxTokens,
          signal: linked.signal
        })
      } catch (error) {
        streamError = error as Error
        if (options.signal?.aborted) throw new AiRequestError(t("已取消请求"))
        const status = error instanceof AiRequestError ? error.status : undefined
        this.recordDiagnostic(
          this.makeDiagnostic({
            kind,
            requestId: options.requestId,
            settings,
            attempt: null,
            reply: null,
            stream: null,
            attemptNo: 1,
            started,
            streamMode: true,
            maxTokens,
            status,
            error: (error as Error).message
          })
        )
        if (status !== undefined && ![200, 404, 405].includes(status)) throw error
      }

      if (attempt) {
        if (attempt.data !== undefined) {
          const reply = extractReply(attempt.data)
          this.recordDiagnostic(
            this.makeDiagnostic({
              kind,
              requestId: options.requestId,
              settings,
              attempt,
              reply,
              stream: null,
              attemptNo: 1,
              started,
              streamMode: true,
              maxTokens,
              error: reply.error?.message
            })
          )
          if (reply.error) {
            throw new AiRequestError(providerErrorMessage(reply.error, attempt.endpoints.base), attempt.status)
          }
          streamResult = {
            content: reply.content,
            reasoning: reply.reasoning,
            frames: 0,
            sawDone: true,
            sawUsage: Boolean(reply.usage),
            byteCount: 0,
            finishReason: reply.finishReason,
            usage: reply.usage,
            responseId: reply.responseId,
            serverModel: reply.serverModel,
            created: reply.created
          }
          if (reply.content.trim()) {
            onDelta(reply.content)
            emitted = true
            if (!isIncompleteReply(reply, maxTokens)) {
              return reply.content.trim()
            }
          }
        } else if (attempt.response) {
          try {
            streamResult = await readSseResponse(attempt.response, onDelta)
          } catch (error) {
            streamError = error as Error
            if (options.signal?.aborted) throw new AiRequestError(t("已取消请求"))
            this.recordDiagnostic(
              this.makeDiagnostic({
                kind,
                requestId: options.requestId,
                settings,
                attempt,
                reply: null,
                stream: null,
                attemptNo: 1,
                started,
                streamMode: true,
                maxTokens,
                error: (error as Error).message
              })
            )
            streamResult = null
          }
          if (streamResult) {
            this.recordDiagnostic(
              this.makeDiagnostic({
                kind,
                requestId: options.requestId,
                settings,
                attempt,
                reply: null,
                stream: streamResult,
                attemptNo: 1,
                started,
                streamMode: true,
                maxTokens,
                error: streamResult.error?.message
              })
            )
            if (streamResult.content) emitted = true
            if (
              streamResult.content.trim() &&
              !isIncompleteReply(streamResult, maxTokens, {
                sawDone: streamResult.sawDone,
                error: streamResult.error
              })
            ) {
              return streamResult.content.trim()
            }
            if (streamResult.content.trim() && streamResult.error) {
              console.warn('[ai] stream ended with error after partial content', {
                message: streamResult.error.message,
                contentChars: streamResult.content.length,
                reasoningChars: streamResult.reasoning.length
              })
            }
            if (streamResult.error) {
              streamError = new AiRequestError(
                providerErrorMessage(streamResult.error, attempt.endpoints.base),
                attempt.status
              )
            }
          }
        }
      }

      if (options.signal?.aborted) throw new AiRequestError(t("已取消请求"))

      const fallbackMax = Math.max(3000, (options.maxTokens ?? 900) * 3)
      try {
        const fallback = await this.requestReplyOnce(settings, messages, {
          maxTokens: fallbackMax,
          disableThinking: true,
          signal: linked.signal,
          kind,
          requestId: options.requestId,
          attempt: 2
        })
        const fallbackText = fallback.reply.content.trim()
        if (fallbackText) {
          const fallbackIncomplete = isIncompleteReply(fallback.reply, fallbackMax)
          const partial = streamResult?.content.trim() || ''
          if (fallbackIncomplete && partial.length > fallbackText.length) {
            this.lastStreamIncomplete = true
            return partial
          }
          push(fallbackText)
          this.lastStreamIncomplete = fallbackIncomplete
          return fallbackText
        }
        const partial = streamResult?.content.trim() || ''
        if (partial) {
          this.lastStreamIncomplete = true
          return partial
        }
        throw this.emptyError(fallback.reply, fallback.attempt)
      } catch (fallbackError) {
        const partial = streamResult?.content.trim() || ''
        if (partial) {
          this.lastStreamIncomplete = true
          return partial
        }
        const fallbackStatus =
          fallbackError instanceof AiRequestError ? fallbackError.status : undefined
        if (fallbackStatus !== undefined && ![200, 404, 405].includes(fallbackStatus)) {
          throw fallbackError
        }
        if (streamError) throw streamError
        throw fallbackError
      }
    } finally {
      linked.cleanup()
    }
  }

  async listModels(settings: Settings, preferred?: AiEndpointSet): Promise<AiModelsResult> {
    const started = Date.now()
    try {
      const key = apiKeyOf(settings)
      const candidates = aiEndpointCandidates(settings.ai.baseUrl)
      const ordered = preferred
        ? [preferred, ...candidates.filter((item) => item.base !== preferred.base)]
        : candidates

      for (const endpoints of ordered) {
        const linked = linkedSignal(undefined, 12_000)
        try {
          const response = await net.fetch(endpoints.models, {
            headers: {
              Accept: 'application/json',
              Authorization: `Bearer ${key}`
            },
            signal: linked.signal
          })
          if (response.ok) {
            const text = await response.text().catch(() => '')
            if (looksHtml(text) || isHtmlContentType(response.headers.get('content-type') || '')) {
              continue
            }
            let data: unknown
            try {
              data = JSON.parse(text)
            } catch {
              continue
            }
            const merged = mergeModels(parseModelIds(data), curatedModelsFor(endpoints.base))
            return {
              ok: true,
              message:
                merged.source === 'curated'
                  ? t("服务端未返回模型列表，已提供推荐模型，也可手动输入")
                  : t("已获取 {0} 个模型（{1}ms）", {"0": merged.models.length, "1": Date.now() - started}),
              models: merged.models,
              baseUrlUsed: endpoints.base,
              source: merged.source
            }
          }
          if (response.status !== 404 && response.status !== 405) {
            const text = await response.text().catch(() => '')
            return {
              ok: false,
              message: errorMessageFromStatus(response.status, text, endpoints.base),
              models: [],
              baseUrlUsed: endpoints.base
            }
          }
        } catch (error) {
          if ((error as Error).name === 'AbortError') {
            return { ok: false, message: t("获取模型列表超时"), models: [] }
          }
          return {
            ok: false,
            message: t("无法连接 AI 服务：{0}", {"0": (error as Error).message || t("网络错误")}),
            models: []
          }
        } finally {
          linked.cleanup()
        }
      }

      const curated = curatedModelsFor(settings.ai.baseUrl)
      if (curated.length) {
        return {
          ok: true,
          message: t("服务商未提供模型列表，已提供推荐模型，也可手动输入"),
          models: curated,
          source: 'curated'
        }
      }
      return { ok: false, message: t("无法获取模型列表，请检查 Base URL 与 API Key"), models: [] }
    } catch (error) {
      return { ok: false, message: (error as Error).message || t("获取模型列表失败"), models: [] }
    }
  }

  private shouldRetryEmpty(reply: AiReply): boolean {
    return (
      Boolean(reply.reasoning.trim()) ||
      reply.finishReason === 'length' ||
      (reply.usage?.completionTokens ?? 0) > 0
    )
  }

  private emptyError(reply: AiReply, attempt: ChatAttempt): AiRequestError {
    const usage = reply.usage
    const usageText = usage
      ? `usage prompt=${usage.promptTokens ?? '?'}, completion=${usage.completionTokens ?? '?'}, total=${usage.totalTokens ?? '?'}`
      : t("服务商未提供 usage")
    const parts = [
      t("模型没有返回正文"),
      `finish_reason=${reply.finishReason || t("未知")}`,
      t("思考内容 {0} 字", {"0": reply.reasoning.length}),
      usageText,
      t("端点 {0}", {"0": sanitizeBaseUrl(attempt.endpoints.base)})
    ]
    if (reply.reasoning.trim()) {
      parts.push(
        t("已尝试提高 max_tokens（智谱模型同时关闭思考）重试，仍为空；请保持「思考模式：关闭」或更换模型")
      )
    } else if (reply.finishReason === 'length') {
      parts.push(t("输出达到 max_tokens 上限，请提高预算或关闭思考模式"))
    } else {
      parts.push(t("未收到正文、思考内容或可判断的用量；请求可能未到达模型或被网关拦截"))
    }
    return new AiRequestError(parts.join('；'), attempt.status)
  }
}
