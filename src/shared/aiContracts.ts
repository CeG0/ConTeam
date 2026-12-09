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
}

export interface ChatSource {
  title: string
  url: string
  publishedAt?: string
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
