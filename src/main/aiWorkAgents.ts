import { open, realpath } from 'node:fs/promises'
import { extname, relative, resolve } from 'node:path'
import type { AiWorkArtifact, AiWorkConnection, AiWorkRun } from '../shared/aiWork'
import { t } from '../shared/i18n'
import { APP_VERSION } from '../shared/version'
import { safeWorkPath, workText } from './aiWorkState'
import {
  AgentWorkError, asText, classifyAgentError, insideDirectory, objectRecord, onJsonLines, resolveDirectory,
  startAgentProcess, stopAgentProcess, WorkRpc, type JsonRecord
} from './aiWorkTransport'
import { runWorkBuddy } from './aiWorkBuddy'

export interface AgentWorkResult {
  output: string
  artifacts: AiWorkArtifact[]
  tokens?: number
  confirmation?: string
}

export interface AgentWorkTurn {
  profile: AiWorkConnection
  run: Pick<AiWorkRun, 'id' | 'sessionId' | 'spec' | 'title'>
  prompt: string
  signal: AbortSignal
  session: (id: string) => Promise<void>
}

const SUMMARY_LIMIT = 12_000
const READABLE_EXTENSIONS = new Set(['.txt', '.md', '.json', '.csv', '.log', '.diff', '.patch'])

function tokenCount(value: unknown): number | undefined {
  const usage = objectRecord(value)
  const total = usage.total_tokens ?? usage.totalTokens
  if (typeof total === 'number' && Number.isFinite(total) && total >= 0) return total
  const input = usage.input_tokens ?? usage.inputTokens
  const output = usage.output_tokens ?? usage.outputTokens
  if (typeof input === 'number' && typeof output === 'number' && Number.isFinite(input + output)) return Math.max(0, input + output)
  return undefined
}

function cliArguments(provider: AiWorkConnection['provider'], prompt: string, id?: string): { args: string[]; stdin?: string } {
  switch (provider) {
    case 'claude':
      return {
        args: ['-p', '--restricted', '--output-format', 'stream-json', '--verbose',
          '--tools', 'Read,Glob,Grep', '--disallowedTools', 'mcp__*',
          ...(id ? ['--resume', id] : [])],
        stdin: prompt
      }
    case 'copilot':
      return { args: ['--output-format', 'json', '--disable-builtin-mcps',
        '--available-tools', 'view,glob,grep', '--allow-tool', 'read', '--deny-tool', 'write,shell,url',
        ...(id ? ['--resume', id] : []), '-p', prompt] }
    case 'antigravity':
      return { args: ['--output-format', 'stream-json',
        ...(id ? ['--conversation', id] : []), '-p', prompt] }
    case 'gemini':
      return { args: ['--output-format', 'stream-json', '--approval-mode', 'plan',
        '--allowed-mcp-server-names', 'conteam-disabled',
        ...(id ? ['--resume', id] : []), '-p', prompt] }
    default:
      throw new AgentWorkError(t('AI 工作连接类型无效'))
  }
}

async function runCli(input: AgentWorkTurn, workspace: string): Promise<AgentWorkResult> {
  const { args, stdin } = cliArguments(input.profile.provider, input.prompt, input.run.sessionId)
  const child = await startAgentProcess(input.profile, workspace, args, input.signal)
  let sessionId = input.run.sessionId
  let saved: Promise<void> = Promise.resolve()
  let text = ''
  let stderr = ''
  let terminal: JsonRecord | undefined
  let usage: number | undefined
  let oversize = false
  let requiresConfirmation = false
  const identify = (value: unknown): void => {
    const id = workText(value, 220)
    if (!id || id === sessionId) return
    sessionId = id
    saved = saved.then(() => input.session(id))
    void saved.catch(() => stopAgentProcess(child))
  }
  child.stderr.setEncoding('utf8').on('data', (part: string) => { stderr = (stderr + part).slice(-2400) })
  onJsonLines(child, (event) => {
    const type = event.type ?? event.event
    const details = objectRecord(event.data)
    const result = objectRecord(event.result)
    const step = objectRecord(event.step_update)
    identify(event.session_id ?? event.conversation_id ?? event.sessionId ?? details.sessionId ??
      result.conversation_id ?? result.session_id ?? step.conversation_id)
    if (input.profile.provider === 'antigravity' && type === 'init' && objectRecord(event.init).permission_mode === 'always-proceed') {
      requiresConfirmation = true
      stopAgentProcess(child)
    }
    if (type === 'assistant') {
      const message = objectRecord(event.message)
      if (Array.isArray(message.content)) {
        for (const block of message.content.map(objectRecord)) {
          if (block.type === 'text') text = (text + '\n' + asText(block.text)).slice(-SUMMARY_LIMIT)
        }
      }
    }
    if (type === 'assistant.message') text = (text + '\n' + asText(details.content)).slice(-SUMMARY_LIMIT)
    if (type === 'message' && event.role === 'assistant') text = (text + asText(event.content)).slice(-SUMMARY_LIMIT)
    if (type === 'step_update') {
      if (step.step_type === 'agent_response') text = (text + asText(step.text_delta)).slice(-SUMMARY_LIMIT)
      if (step.tool_name === 'ask_permission' && step.state === 'DONE') requiresConfirmation = true
    }
    if (type === 'assistant.usage') {
      const count = tokenCount(details.usage ?? details)
      if (count !== undefined) usage = (usage || 0) + count
    }
    if (type === 'result' || type === 'session.shutdown') terminal = Object.keys(result).length ? result : { ...event, ...details }
  }, () => { oversize = true })
  const exit = new Promise<number | null>((resolveExit, reject) => {
    child.once('error', reject)
    child.once('close', resolveExit)
  })
  child.stdin.end(stdin, 'utf8')
  const code = await exit
  await saved
  if (input.signal.aborted) throw input.signal.reason
  if (oversize) throw new AgentWorkError(t('Agent 回执超过大小限制'))
  const last = terminal || {}
  const state = asText(last.status).toLowerCase()
  const error = asText(last.error) || asText(objectRecord(last.error).message) ||
    (Array.isArray(last.errors) ? last.errors.filter((item) => typeof item === 'string').join('\n') : '')
  const denied = requiresConfirmation || (Array.isArray(last.permission_denials) && last.permission_denials.length > 0) ||
    /permission (?:denied|required)|requires? (?:user )?approval|approval (?:required|needed)/i.test(stderr)
  if (denied) return { output: text.trim(), artifacts: [], confirmation: t('Agent 请求了需要人工确认的操作') }
  if (last.is_error || ['error', 'failed', 'cancelled', 'canceled'].includes(state) || code !== 0) {
    throw classifyAgentError(error || stderr || asText(last.subtype))
  }
  const output = workText(last.result ?? last.response ?? last.content, SUMMARY_LIMIT) || text.trim()
  if ((!terminal && input.profile.provider !== 'copilot') || !sessionId || !output) throw classifyAgentError(stderr || error)
  return {
    output, artifacts: [], tokens: tokenCount(last.usage ?? last.stats) ?? usage
  }
}

async function runCodex(input: AgentWorkTurn, workspace: string): Promise<AgentWorkResult> {
  const args = ['-c', 'mcp_servers={}', '-c', 'sandbox_workspace_write.network_access=false', 'app-server']
  const child = await startAgentProcess(input.profile, workspace, args, input.signal)
  let threadId = ''
  let message = ''
  let confirmation: string | undefined
  let tokens: number | undefined
  let stderr = ''
  let complete!: (result: JsonRecord) => void
  let fail!: (error: Error) => void
  const done = new Promise<JsonRecord>((resolveDone, rejectDone) => { complete = resolveDone; fail = rejectDone })
  void done.catch(() => undefined)
  const rpc = new WorkRpc((request) => { child.stdin.write(JSON.stringify(request) + '\n') }, (event) => {
    const params = objectRecord(event.params)
    if (params.threadId && threadId && params.threadId !== threadId) return
    if (event.method === 'item/completed') {
      const item = objectRecord(params.item)
      if (item.type === 'agentMessage') message = (message + '\n' + asText(item.text)).slice(-SUMMARY_LIMIT)
    }
    if (event.method === 'thread/tokenUsage/updated') tokens = tokenCount(objectRecord(params.tokenUsage).last) ?? tokens
    if (event.method === 'turn/completed') complete(objectRecord(params.turn))
    if ('id' in event) {
      confirmation = t('Agent 请求了需要人工确认的操作') + ' ' +
        workText(params.reason ?? params.command ?? event.method, 500)
      const decision = event.method === 'item/permissions/requestApproval' ? { permissions: {}, scope: 'turn' }
        : event.method === 'item/tool/requestUserInput' ? { answers: {} } : { decision: 'decline' }
      void rpc.notify({ jsonrpc: '2.0', id: event.id, result: decision }).catch(fail)
    }
  }, input.signal)
  const closed = (error: Error): void => { rpc.close(error); fail(error) }
  child.stderr.setEncoding('utf8').on('data', (part: string) => { stderr = (stderr + part).slice(-1800) })
  child.once('error', closed)
  child.once('close', () => closed(classifyAgentError(stderr)))
  input.signal.addEventListener('abort', () => closed(new AgentWorkError(t('AI 工作已停止'))), { once: true })
  onJsonLines(child, (event) => rpc.ingest(event), () => closed(new AgentWorkError(t('Agent 回执超过大小限制'))))
  try {
    await rpc.call('initialize', { clientInfo: { name: 'conteam', version: APP_VERSION }, capabilities: null })
    await rpc.notify({ jsonrpc: '2.0', method: 'initialized' })
    const limits = await rpc.call('account/rateLimits/read').catch(() => ({} as JsonRecord))
    const window = objectRecord(objectRecord(limits.rateLimits).primary)
    const remaining = objectRecord(objectRecord(limits.rateLimits).credits)
    if (typeof window.usedPercent === 'number' && window.usedPercent >= 100 && remaining.hasCredits !== true) {
      throw new AgentWorkError(t('Agent 账户额度已用完'), 'quota')
    }
    const sandbox = input.profile.workspaceWrite ? 'workspace-write' : 'read-only'
    const initialized = await rpc.call(input.run.sessionId ? 'thread/resume' : 'thread/start', {
      ...(input.run.sessionId ? { threadId: input.run.sessionId } : {}),
      cwd: workspace, approvalPolicy: 'on-request', sandbox
    })
    const thread = objectRecord(initialized.thread)
    threadId = asText(thread.id)
    if (!threadId) throw new AgentWorkError(t('Agent 未返回可续接的会话'))
    if (typeof thread.cwd === 'string' && relative(workspace, await resolveDirectory(thread.cwd))) {
      throw new AgentWorkError(t('原 Agent 会话与授权工作目录不一致'), 'confirmation')
    }
    await input.session(threadId)
    await rpc.call('turn/start', {
      threadId, cwd: workspace, approvalPolicy: 'on-request',
      sandboxPolicy: input.profile.workspaceWrite
        ? { type: 'workspaceWrite', networkAccess: false, writableRoots: [workspace], excludeTmpdirEnvVar: true, excludeSlashTmp: true }
        : { type: 'readOnly', networkAccess: false },
      input: [{ type: 'text', text: input.prompt, text_elements: [] }]
    })
    const turn = await done
    if (input.signal.aborted) throw input.signal.reason
    if (turn.status !== 'completed' && !confirmation) throw classifyAgentError(asText(objectRecord(turn.error).message) || stderr)
    const output = message.trim()
    if (!output && !confirmation) throw new AgentWorkError(t('Agent 未提供有效的完成回执'))
    return { output, artifacts: [], tokens, confirmation }
  } finally {
    child.stdin.end()
    stopAgentProcess(child)
  }
}

async function collectFiles(workspace: string, files: string[]): Promise<{ snippets: string[]; artifacts: AiWorkArtifact[] }> {
  const artifacts: AiWorkArtifact[] = []
  const snippets: string[] = []
  for (const path of files) {
    if (!safeWorkPath(path)) continue
    const file = await realpath(resolve(workspace, path)).catch(() => '')
    if (!file || !insideDirectory(workspace, file)) continue
    const handle = await open(file, 'r').catch(() => null)
    if (!handle) continue
    try {
      if (!(await handle.stat()).isFile()) continue
      artifacts.push({ name: path, path })
      if (READABLE_EXTENSIONS.has(extname(file).toLowerCase())) {
        const data = Buffer.alloc(1800)
        const { bytesRead } = await handle.read(data)
        snippets.push(path + '\n' + data.subarray(0, bytesRead).toString('utf8'))
      }
    } finally {
      await handle.close()
    }
  }
  return { artifacts, snippets }
}

export async function runAiWorkAgent(input: AgentWorkTurn): Promise<AgentWorkResult> {
  if (input.profile.provider === 'workbuddy') return runWorkBuddy(input)
  const workspace = await resolveDirectory(input.profile.workspace)
  const result = input.profile.provider === 'codex' ? await runCodex(input, workspace) : await runCli(input, workspace)
  const files = await collectFiles(workspace, input.run.spec.outputFiles)
  return {
    ...result, artifacts: files.artifacts,
    output: [result.output, ...files.snippets].join('\n\n').slice(0, 24_000)
  }
}
