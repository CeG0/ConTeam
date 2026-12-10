import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { stat, realpath } from 'node:fs/promises'
import { extname, isAbsolute, join, relative, sep } from 'node:path'
import type { AiWorkConnection } from '../shared/aiWork'
import { t } from '../shared/i18n'
import { decryptSecret } from './security'

export type JsonRecord = Record<string, unknown>
const LINE_LIMIT = 2 * 1024 * 1024

export const objectRecord = (value: unknown): JsonRecord =>
  value && typeof value === 'object' && !Array.isArray(value) ? value as JsonRecord : {}

export const asText = (value: unknown): string => typeof value === 'string' ? value : ''

export class AgentWorkError extends Error {
  constructor(message: string, readonly reason: 'failed' | 'quota' | 'confirmation' = 'failed') {
    super(message)
  }
}

export async function resolveDirectory(path: string): Promise<string> {
  if (!isAbsolute(path) || !(await stat(path).catch(() => null))?.isDirectory()) {
    throw new Error(t('请选择有效的 AI 工作目录'))
  }
  return realpath(path)
}

export function insideDirectory(root: string, path: string): boolean {
  const difference = relative(root, path)
  return Boolean(difference) && difference !== '..' && !difference.startsWith('..' + sep) && !isAbsolute(difference)
}

async function resolveExecutable(path: string, extensions: string[]): Promise<string> {
  if (!isAbsolute(path) || !extensions.includes(extname(path).toLowerCase()) || !(await stat(path).catch(() => null))?.isFile()) {
    throw new Error(t('请选择有效的 Agent 可执行文件或 Node.js 入口'))
  }
  return realpath(path)
}

export async function validateAgentExecutable(profile: Pick<AiWorkConnection, 'executable' | 'nodeExecutable'>): Promise<void> {
  const entry = await resolveExecutable(profile.executable, ['.exe', '.js', '.mjs', '.cjs'])
  if (extname(entry).toLowerCase() !== '.exe') await resolveExecutable(profile.nodeExecutable || '', ['.exe'])
}

export async function startAgentProcess(profile: AiWorkConnection, workspace: string, args: string[], signal: AbortSignal): Promise<ChildProcessWithoutNullStreams> {
  const entry = await resolveExecutable(profile.executable, ['.exe', '.js', '.mjs', '.cjs'])
  const native = extname(entry).toLowerCase() === '.exe'
  const binary = native ? entry : await resolveExecutable(profile.nodeExecutable || '', ['.exe'])
  if (signal.aborted) throw signal.reason
  const env: NodeJS.ProcessEnv = {}
  for (const [key, value] of Object.entries(process.env)) {
    if (/^(path|pathext|systemroot|windir|comspec|userprofile|appdata|localappdata|homedrive|homepath|home|temp|tmp|programdata|programfiles(?:\(x86\))?|programw6432|systemdrive|lang|https?_proxy|no_proxy|ssl_cert_file|node_extra_ca_certs)$/i.test(key)) env[key] = value
  }
  if (profile.secretEnc) {
    const secret = decryptSecret(profile.secretEnc)
    if (!secret) throw new Error(t('Agent 凭据无法读取，请重新配置'))
    if (profile.provider === 'claude') env.ANTHROPIC_API_KEY = secret
    if (profile.provider === 'copilot') env.GH_TOKEN = secret
    if (profile.provider === 'gemini') env.GEMINI_API_KEY = secret
  }
  const child = spawn(binary, native ? args : [entry, ...args], {
    cwd: workspace, env, shell: false, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe']
  })
  const stop = (): void => stopAgentProcess(child)
  signal.addEventListener('abort', stop, { once: true })
  child.once('close', () => signal.removeEventListener('abort', stop))
  // A terminating peer can close its input between writes.
  child.stdin.on('error', () => undefined)
  return child
}

export function stopAgentProcess(child: ChildProcessWithoutNullStreams): void {
  if (child.exitCode !== null || child.signalCode !== null || !child.pid) return
  if (process.platform === 'win32') {
    const systemRoot = process.env.SystemRoot || process.env.WINDIR
    if (!systemRoot || !isAbsolute(systemRoot)) {
      child.kill()
      return
    }
    const killer = spawn(join(systemRoot, 'System32', 'taskkill.exe'), ['/pid', String(child.pid), '/t', '/f'], {
      windowsHide: true, stdio: 'ignore'
    })
    killer.on('error', () => child.kill())
    killer.once('exit', (code) => { if (code !== 0) child.kill() })
  } else child.kill()
}

export function onJsonLines(child: ChildProcessWithoutNullStreams, receive: (message: JsonRecord) => void, onOversize: () => void): void {
  let pending = ''
  child.stdout.setEncoding('utf8')
  child.stdout.on('data', (chunk: string) => {
    pending += chunk
    const lines = pending.split('\n')
    pending = lines.pop() || ''
    if (pending.length > LINE_LIMIT || lines.some((line) => line.length > LINE_LIMIT)) {
      pending = ''
      onOversize()
      stopAgentProcess(child)
      return
    }
    for (const line of lines) {
      try { receive(objectRecord(JSON.parse(line))) } catch { /* Non-JSON progress output. */ }
    }
  })
  child.stdout.once('end', () => {
    if (!pending.trim()) return
    try { receive(objectRecord(JSON.parse(pending))) } catch { /* Incomplete terminal event. */ }
  })
}

export function classifyAgentError(text: string): AgentWorkError {
  const detail = text.trim().slice(-1000)
  if (/credit[s]? (?:exhausted|depleted)|quota[_ ]exceeded|insufficient[_ ]quota|resource_exhausted|usage limit (?:reached|exceeded)|budget limit reached|max_turn_requests|余额不足|额度已用完/i.test(detail)) {
    return new AgentWorkError(detail, 'quota')
  }
  if (/permission (?:denied|approval|required)|approval (?:required|needed)|等待授权/i.test(detail)) {
    return new AgentWorkError(detail, 'confirmation')
  }
  return new AgentWorkError(detail || t('Agent 未提供有效的完成回执'))
}

export class WorkRpc {
  private nextId = 0
  private readonly pending = new Map<number, { resolve: (result: JsonRecord) => void; reject: (error: Error) => void }>()
  private failure?: Error

  constructor(private readonly send: (data: JsonRecord) => void | Promise<void>,
    private readonly receive: (data: JsonRecord) => void, signal: AbortSignal) {
    signal.addEventListener('abort', () => this.close(new Error(t('AI 工作已停止'))), { once: true })
    if (signal.aborted) this.close(new Error(t('AI 工作已停止')))
  }

  call(method: string, params: JsonRecord = {}): Promise<JsonRecord> {
    if (this.failure) return Promise.reject(this.failure)
    const id = ++this.nextId
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject })
      void this.notify({ jsonrpc: '2.0', id, method, params }).catch((error) => {
        this.pending.delete(id)
        reject(error)
      })
    })
  }

  async notify(data: JsonRecord): Promise<void> {
    await this.send(data)
  }

  ingest(data: JsonRecord): void {
    if (typeof data.method === 'string') {
      this.receive(data)
      return
    }
    const original = typeof data.id === 'number' ? this.pending.get(data.id) : undefined
    if (original) {
      this.pending.delete(data.id as number)
      if (data.error) original.reject(classifyAgentError(asText(objectRecord(data.error).message)))
      else original.resolve(objectRecord(data.result))
    }
  }

  close(error: Error): void {
    this.failure = error
    for (const { reject } of this.pending.values()) reject(error)
    this.pending.clear()
  }
}
