import { net } from 'electron'
import type { AiWorkArtifact } from '../shared/aiWork'
import { t } from '../shared/i18n'
import type { AgentWorkResult, AgentWorkTurn } from './aiWorkAgents'
import { workText } from './aiWorkState'
import { AgentWorkError, asText, classifyAgentError, objectRecord, WorkRpc, type JsonRecord } from './aiWorkTransport'
import { decryptSecret } from './security'

const DEFAULT_ENDPOINT = 'https://www.workbuddy.cn'
const MAX_EVENT_BYTES = 2 * 1024 * 1024

function workBuddyUrl(raw: string): URL {
  let url: URL
  try { url = new URL(raw) } catch { throw new AgentWorkError(t('WorkBuddy 接口地址无效')) }
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) {
    throw new AgentWorkError(t('WorkBuddy 接口地址无效'))
  }
  return url
}

export function workBuddyEndpoint(raw?: string): string {
  return workBuddyUrl(raw?.trim() || DEFAULT_ENDPOINT).href.replace(/\/+$/, '').replace(/\/openapi\/v2$/, '')
}

async function parseResponse(response: Response): Promise<JsonRecord> {
  if (response.status === 402) throw new AgentWorkError(t('Agent 账户额度已用完'), 'quota')
  if (!response.ok) throw new AgentWorkError(t('WorkBuddy 请求失败（HTTP {0}）', { '0': response.status }))
  const length = Number(response.headers.get('content-length'))
  if (length > MAX_EVENT_BYTES) throw new AgentWorkError(t('Agent 回执超过大小限制'))
  const body = await response.text()
  if (body.length > MAX_EVENT_BYTES) throw new AgentWorkError(t('Agent 回执超过大小限制'))
  const parsed = objectRecord(JSON.parse(body))
  if (typeof parsed.code === 'number' && parsed.code !== 0) throw classifyAgentError(asText(parsed.msg))
  return parsed
}

async function readEvents(response: Response, receive: (data: JsonRecord) => void): Promise<void> {
  const reader = response.body?.getReader()
  if (!reader) throw new AgentWorkError(t('WorkBuddy 没有返回会话事件'))
  const decoder = new TextDecoder()
  let pending = ''
  let data: string[] = []
  try {
    for (;;) {
      const next = await reader.read()
      if (next.done) break
      pending += decoder.decode(next.value, { stream: true })
      const lines = pending.split(/\r?\n/)
      pending = lines.pop() || ''
      if (pending.length > MAX_EVENT_BYTES) throw new AgentWorkError(t('Agent 回执超过大小限制'))
      for (const line of lines) {
        if (!line && data.length) {
          receive(objectRecord(JSON.parse(data.join('\n'))))
          data = []
        } else if (line.startsWith('data:')) {
          if (line.length > MAX_EVENT_BYTES || data.length > 32) throw new AgentWorkError(t('Agent 回执超过大小限制'))
          data.push(line.slice(5).trimStart())
        }
      }
    }
  } finally {
    reader.releaseLock()
  }
}

function cloudArtifacts(body: JsonRecord): AiWorkArtifact[] {
  const entries = objectRecord(body.data).artifacts ?? body.artifacts
  if (!Array.isArray(entries)) return []
  return entries.slice(0, 32).flatMap((value) => {
    const row = objectRecord(value)
    const artifact = objectRecord(row.artifact)
    const path = asText(artifact.uri).replace(/^agent:\/\/\/artifacts\//, '')
    const name = workText(artifact.name || path || artifact.title || artifact.type, 180)
    if (!name || row.event === 'deleted') return []
    const url = workText(row.url, 2000)
    if (!url) return [{ name }]
    try {
      const parsed = new URL(url)
      return [{ name, url: parsed.protocol === 'https:' && !parsed.username && !parsed.password && !parsed.search ? parsed.href : undefined }]
    } catch {
      return [{ name }]
    }
  })
}

export async function runWorkBuddy(input: AgentWorkTurn): Promise<AgentWorkResult> {
  const credential = decryptSecret(input.profile.secretEnc)
  if (!credential) throw new AgentWorkError(t('请配置已授权的 WorkBuddy 访问令牌'))
  const root = workBuddyEndpoint(input.profile.endpoint) + '/openapi/v2/tasks'
  const headers = { Authorization: 'Bearer ' + credential, 'Content-Type': 'application/json' }
  const signal = input.signal
  let id = input.run.sessionId
  let task: JsonRecord
  if (!id) {
    const created = await net.fetch(root, {
      method: 'POST', redirect: 'error', headers, signal,
      body: JSON.stringify({ name: input.run.title.slice(0, 80), prompt: 'Initialize this work session and wait for the assigned task.' })
    })
    task = await parseResponse(created)
    id = asText(task.task_id)
    if (!id) throw new AgentWorkError(t('Agent 未返回可续接的会话'))
    await input.session(id)
  } else {
    task = await parseResponse(await net.fetch(root + '/' + encodeURIComponent(id), { headers, signal, redirect: 'error' }))
  }
  // Once a task ID has been allocated, only query it while its ACP endpoint is starting.
  for (let attempt = 0; attempt < 6 && (!task.link || !task.token); attempt += 1) {
    task = await parseResponse(await net.fetch(root + '/' + encodeURIComponent(id), { headers, signal, redirect: 'error' }))
    if (!task.link || !task.token) {
      const { setTimeout } = await import('node:timers/promises')
      await setTimeout(1000, undefined, { signal })
    }
  }
  const link = workBuddyUrl(asText(task.link))
  const ticket = asText(task.token)
  if (!ticket || !/(^|\.)(workbuddy\.cn|agentos-run\.net)$/.test(link.hostname)) {
    throw new AgentWorkError(t('WorkBuddy 没有返回可验证的会话凭据'))
  }
  const transport = new AbortController()
  const exchange = AbortSignal.any([signal, transport.signal])
  const authorization = { Authorization: 'Bearer ' + ticket }
  let endpointHeaders: Record<string, string> | undefined
  let working = false
  let output = ''
  let confirmation: string | undefined
  const artifactEvents = new Map<string, JsonRecord>()
  try {
    const incoming = await net.fetch(link.href, {
      signal: exchange, redirect: 'error', headers: { ...authorization, Accept: 'text/event-stream' }
    })
    const connectionId = incoming.headers.get('acp-connection-id')
    if (!incoming.ok || !connectionId) throw new AgentWorkError(t('WorkBuddy 没有返回会话事件'))
    const rpcHeaders = { ...authorization, 'Content-Type': 'application/json', 'Acp-Connection-Id': connectionId }
    endpointHeaders = rpcHeaders
    const rpc = new WorkRpc(async (message) => {
      const response = await net.fetch(link.href, {
        method: 'POST', redirect: 'error', signal: exchange, headers: rpcHeaders, body: JSON.stringify(message)
      })
      if (!response.ok) throw new AgentWorkError(t('WorkBuddy 请求失败（HTTP {0}）', { '0': response.status }))
      if (response.body) await response.body.cancel()
    }, (message) => {
      const params = objectRecord(message.params)
      const update = objectRecord(params.update)
      if (params.sessionId && params.sessionId !== id) return
      if (working && update.sessionUpdate === 'agent_message_chunk') {
        output = (output + asText(objectRecord(update.content).text)).slice(-16_000)
      }
      if (message.method === '_codebuddy.ai/artifact') {
        const uri = asText(objectRecord(params.artifact).uri)
        if (uri && artifactEvents.size < 64) artifactEvents.set(uri, params)
      }
      if ('id' in message) {
        confirmation = t('Agent 请求了需要人工确认的操作')
        void rpc.notify({ jsonrpc: '2.0', id: message.id, result: { outcome: { outcome: 'cancelled' } } }).catch(() => undefined)
      }
    }, exchange)
    void readEvents(incoming, (message) => rpc.ingest(message)).then(
      () => rpc.close(new AgentWorkError(t('WorkBuddy 会话已断开，请核对执行状态'))),
      (error) => rpc.close(classifyAgentError((error as Error).message))
    )
    await rpc.call('initialize', { protocolVersion: 1, clientCapabilities: { fs: { readTextFile: false, writeTextFile: false } } })
    await rpc.call('session/load', { sessionId: id, cwd: '/workspace', mcpServers: [] })
    working = true
    const result = await rpc.call('session/prompt', { sessionId: id, prompt: [{ type: 'text', text: input.prompt }] })
    if (result.stopReason !== 'end_turn' && !confirmation) {
      const details = objectRecord(objectRecord(result._meta)['codebuddy.ai/errorMessage'])
      throw classifyAgentError(asText(details.message) || asText(result.stopReason))
    }
    if (!output.trim() && !confirmation) throw new AgentWorkError(t('Agent 未提供有效的完成回执'))
    if (/\/acp\/?$/.test(link.pathname)) {
      const artifactUrl = new URL(link.pathname.replace(/\/acp\/?$/, '') + '/api/session/artifacts', link.origin)
      artifactUrl.searchParams.set('sessionId', id)
      artifactUrl.searchParams.set('limit', '32')
      await net.fetch(artifactUrl.href, { headers: authorization, signal: exchange, redirect: 'error' })
        .then(parseResponse).then((body) => {
          const rows = objectRecord(body.data).artifacts ?? body.artifacts
          if (Array.isArray(rows)) {
            for (const row of rows.map(objectRecord)) {
              const uri = asText(objectRecord(row.artifact).uri)
              if (uri) artifactEvents.set(uri, row)
            }
          }
        }).catch(() => undefined)
    }
    const artifacts = cloudArtifacts({ artifacts: [...artifactEvents.values()] })
    const usage = objectRecord(result.usage)
    const tokens = usage.totalTokens ?? usage.total_tokens
    const summaries = [...artifactEvents.values()].flatMap((row) => {
      if (row.event === 'deleted') return []
      const artifact = objectRecord(row.artifact)
      const text = workText(artifact.text ?? artifact.summary, 1400)
      return text ? [text] : []
    }).slice(0, 5)
    return { output: [output.trim(), ...summaries].filter(Boolean).join('\n\n'), artifacts, confirmation,
      tokens: typeof tokens === 'number' ? tokens : undefined }
  } finally {
    if (signal.aborted && working && endpointHeaders) {
      const request = { jsonrpc: '2.0', method: 'session/cancel', params: { sessionId: id } }
      await net.fetch(link.href, { method: 'POST', headers: endpointHeaders, body: JSON.stringify(request),
        redirect: 'error', signal: AbortSignal.timeout(4000) }).catch(() => undefined)
    }
    transport.abort()
  }
}
