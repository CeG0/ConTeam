import { net } from 'electron'
import {
  searchConnectionKey,
  type ChatSource,
  type PublicWebSearch,
  type StoredWebSearch,
  type WebSearchConfig,
  type WebSearchUpdate
} from '../shared/aiContracts'
import { t } from '../shared/i18n'
import type { AiSettings } from '../shared/types'
import { decryptSecret, encryptSecret } from './security'

const PROTOCOLS = ['glm', 'responses', 'zhipu-search', 'json-search'] as const
const PROFILE_LIMIT = 24
const RESULT_LIMIT = 8
const SEARCH_TIMEOUT_MS = 45_000
const RESPONSE_LIMIT = 2 * 1024 * 1024

type JsonObject = Record<string, unknown>
type SearchEntry = ChatSource & { snippet?: string }
export interface SearchResult {
  sources: ChatSource[]
  context: string
  searchedAt: string
}

function record(value: unknown): JsonObject {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as JsonObject : {}
}

function string(value: unknown, max = 2000): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : ''
}

function endpoint(value: unknown): string {
  const url = new URL(string(value))
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  if ((url.protocol !== 'https:' && !(loopback && url.protocol === 'http:')) ||
    url.username || url.password || url.hash || url.search) throw new Error(t('搜索接口需要 HTTPS 地址，本地回环接口可使用 HTTP'))
  return url.href
}

function field(value: unknown, fallback: string): string {
  const result = string(value, 120) || fallback
  if (!/^[\w-]+(?:\.[\w-]+)*$/.test(result) ||
    result.split('.').some((part) => ['__proto__', 'constructor', 'prototype'].includes(part))) {
    throw new Error(t('搜索结果字段配置无效'))
  }
  return result
}

function normalizeConfig(input: WebSearchConfig): WebSearchConfig {
  if (!input || !PROTOCOLS.includes(input.protocol)) throw new Error(t('请选择搜索接口协议'))
  const protocol = input.protocol
  let url: string
  try {
    url = endpoint(input.endpoint)
  } catch {
    throw new Error(t('搜索接口需要 HTTPS 地址，本地回环接口可使用 HTTP'))
  }
  const config: WebSearchConfig = {
    protocol,
    endpoint: url,
    defaultOn: input.defaultOn === true,
    useChatKey: input.useChatKey === true
  }
  if (protocol === 'responses' || protocol === 'glm') config.model = string(input.model, 120) || undefined
  if (protocol === 'glm' || protocol === 'zhipu-search') config.engine = string(input.engine, 60) || 'search_std'
  if (protocol === 'json-search') {
    config.method = input.method === 'GET' ? 'GET' : 'POST'
    config.authHeader = string(input.authHeader, 80) || 'Authorization'
    if (!/^[a-z][a-z0-9-]*$/i.test(config.authHeader)) throw new Error(t('搜索请求头名称无效'))
    config.authPrefix = input.authPrefix === undefined ? 'Bearer' : string(input.authPrefix, 40)
    if (/[\r\n]/.test(config.authPrefix)) throw new Error(t('搜索请求头名称无效'))
    config.queryField = field(input.queryField, 'query')
    if (config.queryField.includes('.')) throw new Error(t('搜索请求字段必须是单个名称'))
    config.resultsPath = field(input.resultsPath, 'results')
    config.titleField = field(input.titleField, 'title')
    config.urlField = field(input.urlField, 'url')
    config.snippetField = field(input.snippetField, 'snippet')
  }
  return config
}

export function normalizeSearchProfiles(raw: unknown): Record<string, StoredWebSearch> {
  const profiles: Record<string, StoredWebSearch> = {}
  for (const [key, rawProfile] of Object.entries(record(raw)).slice(-PROFILE_LIMIT)) {
    if (!key.startsWith('["') || key.length > 2500) continue
    const profile = record(rawProfile)
    try {
      profiles[key] = {
        ...normalizeConfig(profile as unknown as WebSearchConfig),
        keyEnc: string(profile.keyEnc, 4096) || undefined,
        verifiedAt: string(profile.verifiedAt, 32) || undefined
      }
    } catch {
      // Discard malformed profiles read from older or imported data.
    }
  }
  return profiles
}

export function currentSearch(ai: AiSettings): StoredWebSearch | undefined {
  return ai.webSearchProfiles?.[searchConnectionKey(ai)]
}

export function publicSearch(ai: AiSettings): PublicWebSearch | undefined {
  const current = currentSearch(ai)
  if (!current) return undefined
  const { keyEnc, ...profile } = current
  return { ...profile, hasKey: Boolean(current.useChatKey ? ai.apiKeyEnc : keyEnc) }
}

export function setSearchProfile(ai: AiSettings, profile: StoredWebSearch): void {
  const profiles = { ...ai.webSearchProfiles }
  const key = searchConnectionKey(ai)
  delete profiles[key]
  profiles[key] = profile
  ai.webSearchProfiles = Object.fromEntries(Object.entries(profiles).slice(-PROFILE_LIMIT))
}

export function saveSearchConfig(ai: AiSettings, input: WebSearchUpdate): void {
  const config = normalizeConfig(input)
  const previous = currentSearch(ai)
  const sameEndpoint = previous?.endpoint === config.endpoint
  const apiKey = string(input.apiKey, 2000)
  const keyEnc = apiKey ? encryptSecret(apiKey) : sameEndpoint ? previous.keyEnc : undefined
  if (apiKey && !keyEnc) throw new Error(t('无法安全保存搜索 API Key'))
  if (config.useChatKey) {
    let compatible = false
    try { compatible = new URL(ai.baseUrl).origin === new URL(config.endpoint).origin } catch { /* Invalid chat URL. */ }
    if (!compatible) throw new Error(t('复用聊天密钥时，搜索接口和聊天接口必须使用同一站点'))
  }
  const same = previous && JSON.stringify({ ...previous, defaultOn: false, verifiedAt: undefined }) ===
    JSON.stringify({ ...config, defaultOn: false, keyEnc })
  setSearchProfile(ai, { ...config, keyEnc: keyEnc || undefined, verifiedAt: same ? previous.verifiedAt : undefined })
}

export function searchForTurn(ai: AiSettings, enabled?: boolean): StoredWebSearch | undefined {
  const profile = currentSearch(ai)
  if (enabled !== true && (enabled === false || profile?.defaultOn !== true)) return undefined
  if (!profile?.verifiedAt) throw new Error(t('请先在设置中配置并测试联网搜索'))
  return profile
}

function getField(value: unknown, path: string): unknown {
  return path.split('.').reduce<unknown>((node, key) => {
    const fields = record(node)
    return Object.hasOwn(fields, key) ? fields[key] : undefined
  }, value)
}

function source(value: unknown, title: unknown, snippet: unknown, publishedAt?: unknown): SearchEntry | undefined {
  try {
    const url = new URL(string(value))
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) return undefined
    return { url: url.href, title: string(title, 200) || url.hostname, snippet: string(snippet, 1400) || undefined,
      publishedAt: string(publishedAt, 50) || undefined }
  } catch {
    return undefined
  }
}

async function responseBody(response: Response): Promise<JsonObject> {
  const reader = response.body?.getReader()
  if (!reader) throw new Error(t('搜索服务没有返回内容'))
  const decoder = new TextDecoder()
  let size = 0
  let json = ''
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > RESPONSE_LIMIT) {
        await reader.cancel()
        throw new Error(t('搜索结果超过大小限制'))
      }
      json += decoder.decode(value, { stream: true })
    }
    json += decoder.decode()
    return record(JSON.parse(json))
  } finally {
    reader.releaseLock()
  }
}

function responseSearch(data: JsonObject): { entries: (SearchEntry | undefined)[]; answer: string } {
  const output = Array.isArray(data.output) ? data.output.map(record) : []
  const calls = output.filter((item) => item.type === 'web_search_call' && item.status === 'completed')
  if (!calls.length) throw new Error(t('搜索服务未完成本轮检索'))
  const content = output.flatMap((item) => Array.isArray(item.content) ? item.content.map(record) : [])
  const annotations = content.flatMap((item) => Array.isArray(item.annotations) ? item.annotations.map(record) : [])
  const sources = calls.flatMap((call) => {
    const action = record(call.action)
    return Array.isArray(action.sources) ? action.sources.map(record) : []
  })
  return {
    entries: [...annotations, ...sources].map((item) => source(item.url, item.title, undefined)),
    answer: content.map((item) => string(item.text, 5000)).filter(Boolean).join('\n')
  }
}

export async function runWebSearch(
  ai: AiSettings,
  profile: StoredWebSearch,
  text: string,
  signal?: AbortSignal
): Promise<SearchResult> {
  const key = decryptSecret(profile.useChatKey ? ai.apiKeyEnc : profile.keyEnc)
  if (profile.useChatKey && new URL(ai.baseUrl).origin !== new URL(profile.endpoint).origin) throw new Error(t('搜索接口与聊天接口站点不一致'))
  if (!key && profile.protocol !== 'json-search') throw new Error(t('请先配置搜索 API Key'))
  const query = string(text, 2000)
  if (!query) throw new Error(t('请输入搜索问题'))
  const model = profile.model || ai.model
  let body: JsonObject
  switch (profile.protocol) {
    case 'glm':
      body = {
        model, stream: false, max_tokens: 1200,
        messages: [{ role: 'user', content: query }],
        tools: [{ type: 'web_search', web_search: {
          enable: true, search_result: true, search_engine: profile.engine, search_query: query, count: RESULT_LIMIT
        } }]
      }
      break
    case 'responses':
      body = {
        model, input: query, tools: [{ type: 'web_search' }], tool_choice: 'required',
        include: ['web_search_call.action.sources'], max_output_tokens: 1600, store: false
      }
      break
    case 'zhipu-search':
      body = { search_engine: profile.engine, search_query: query, search_intent: false, count: RESULT_LIMIT }
      break
    case 'json-search':
      body = { [profile.queryField || 'query']: query }
  }
  const deadline = AbortSignal.timeout(SEARCH_TIMEOUT_MS)
  const url = new URL(profile.endpoint)
  const method = profile.protocol === 'json-search' && profile.method === 'GET' ? 'GET' : 'POST'
  if (method === 'GET') url.searchParams.set(profile.queryField || 'query', query)
  const headers: Record<string, string> = method === 'POST' ? { 'Content-Type': 'application/json' } : {}
  if (key) {
    const prefix = profile.protocol === 'json-search' ? profile.authPrefix ?? 'Bearer' : 'Bearer'
    headers[profile.protocol === 'json-search' ? profile.authHeader || 'Authorization' : 'Authorization'] =
      prefix ? prefix + ' ' + key : key
  }
  const response = await net.fetch(url.href, {
    method, redirect: 'error', signal: signal ? AbortSignal.any([signal, deadline]) : deadline,
    headers, body: method === 'POST' ? JSON.stringify(body) : undefined
  })
  if (!response.ok) throw new Error(t('联网搜索请求失败（HTTP {0}）', { '0': response.status }))
  const data = await responseBody(response)
  let entries: (SearchEntry | undefined)[]
  let answer = ''
  if (profile.protocol === 'responses') {
    const result = responseSearch(data)
    entries = result.entries
    answer = result.answer
  } else {
    const raw = profile.protocol === 'glm' ? data.web_search
      : profile.protocol === 'zhipu-search' ? data.search_result : getField(data, profile.resultsPath || 'results')
    entries = (Array.isArray(raw) ? raw : []).map((item) => {
      const row = record(item)
      return profile.protocol === 'json-search'
        ? source(getField(row, profile.urlField || 'url'), getField(row, profile.titleField || 'title'), getField(row, profile.snippetField || 'snippet'))
        : source(row.link, row.title, row.content, row.publish_date)
    })
    if (profile.protocol === 'glm' && Array.isArray(data.choices)) {
      answer = string(record(record(data.choices[0]).message).content, 5000)
    }
  }
  const unique = new Map<string, SearchEntry>()
  for (const item of entries) if (item && !unique.has(item.url)) unique.set(item.url, item)
  const results = [...unique.values()].slice(0, RESULT_LIMIT)
  if (!results.length) throw new Error(t('搜索服务没有返回可验证的网页来源'))
  return {
    sources: results.map(({ title, url, publishedAt }) => ({ title, url, publishedAt })),
    context: JSON.stringify({ answer, results }).slice(0, 18_000),
    searchedAt: new Date().toISOString()
  }
}
