export type WebSearchProtocol = 'glm' | 'responses' | 'zhipu-search' | 'json-search'

export interface WebSearchConfig {
  protocol: WebSearchProtocol
  endpoint: string
  model?: string
  engine?: string
  method?: 'GET' | 'POST'
  authHeader?: string
  authPrefix?: string
  queryField?: string
  resultsPath?: string
  titleField?: string
  urlField?: string
  snippetField?: string
  defaultOn: boolean
  useChatKey: boolean
}

export interface StoredWebSearch extends WebSearchConfig {
  keyEnc?: string
  verifiedAt?: string
}

export interface PublicWebSearch extends WebSearchConfig {
  hasKey: boolean
  verifiedAt?: string
}

export interface WebSearchUpdate extends WebSearchConfig {
  apiKey?: string
}

export interface ChatAttachment {
  token: string
  name: string
  text: string
}

export interface ChatOptions {
  webSearch?: boolean
  attachment?: string
  healthRecordId?: string
}

export interface ChatSource {
  title: string
  url: string
  publishedAt?: string
}

export const CHAT_SOURCE_LIMIT = 15

export function normalizeChatSources(value: unknown): ChatSource[] | undefined {
  if (!Array.isArray(value)) return undefined
  const sources = new Map<string, ChatSource>()
  for (const row of value) {
    if (sources.size === CHAT_SOURCE_LIMIT) break
    if (typeof row?.url !== 'string' || row.url.length > 4000) continue
    try {
      const url = new URL(row.url)
      if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || sources.has(url.href)) continue
      sources.set(url.href, {
        url: url.href,
        title: typeof row.title === 'string' && row.title.trim() ? row.title.trim().slice(0, 200) : url.hostname,
        publishedAt: typeof row.publishedAt === 'string' ? row.publishedAt.slice(0, 50) : undefined
      })
    } catch { continue }
  }
  return sources.size ? [...sources.values()] : undefined
}

export function searchConnectionKey(ai: { baseUrl: string; model: string }): string {
  return JSON.stringify([ai.baseUrl.trim().replace(/\/+$/, ''), ai.model.trim()])
}

export const AI_ACTION_LIMIT = 100
export const AI_LOCK_LIMIT = 2000

export interface AiActionProposal {
  id: string
  con: 'economy' | 'plans' | 'diet' | 'health'
  action: string
  args: Record<string, unknown>
  title: string
  before?: string
  targets: string[]
  fingerprint: string
  contextKey: string
  createdAt: string
  status: 'pending' | 'done' | 'rejected' | 'invalid'
  outcome?: string
}

export type PublicAiAction = Omit<AiActionProposal, 'fingerprint' | 'contextKey'>

export interface AiAutomationState {
  locks: string[]
  proposals: AiActionProposal[]
}
