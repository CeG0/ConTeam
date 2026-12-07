import { shell } from 'electron'
import { createServer, type Server } from 'node:http'
import { t } from '../shared/i18n'
import type { OuraConnectionSettings } from '../shared/healthTypes'
import {
  createOuraAuthorization, exchangeOuraTokens, OuraAuthorizationError, readOuraCallback,
  revokeOuraToken, validOuraTokens, type OuraTokens
} from './oura'
import { decryptSecret, encryptSecret } from './security'
import type { StoreService } from './store'

interface PendingAuthorization {
  config: OuraConnectionSettings
  state: string
  verifier: string
  controller: AbortController
  timer: NodeJS.Timeout
  server?: Server
  finishing?: boolean
}

export class OuraConnection {
  private pending?: PendingAuthorization

  constructor(
    private readonly store: StoreService,
    private readonly requireUnlocked: () => void,
    private readonly broadcast: () => void
  ) {}

  get connecting(): boolean {
    return Boolean(this.pending)
  }

  cancel(): void {
    const pending = this.pending
    if (!pending) return
    this.pending = undefined
    clearTimeout(pending.timer)
    pending.controller.abort()
    pending.server?.close()
  }

  async connect(): Promise<'loopback' | 'paste'> {
    this.requireUnlocked()
    this.cancel()
    const settings = this.store.getSettings().wearable
    const config = settings.oura
    if (settings.source !== 'oura' || !config || !decryptSecret(config.clientSecretEnc)) {
      throw new Error(t('请先保存 Oura 应用凭证和已注册的回调地址'))
    }
    const authorization = createOuraAuthorization(config)
    const pending: PendingAuthorization = {
      config,
      state: authorization.state,
      verifier: authorization.verifier,
      controller: new AbortController(),
      timer: setTimeout(() => this.cancel(), 5 * 60_000)
    }
    pending.timer.unref()
    this.pending = pending
    const redirect = new URL(config.redirectUri)
    try {
      if (redirect.protocol === 'http:') await this.listen(pending, redirect)
      pending.controller.signal.throwIfAborted()
      await shell.openExternal(authorization.url.href)
      return redirect.protocol === 'http:' ? 'loopback' : 'paste'
    } catch (error) {
      if (this.pending === pending) this.cancel()
      throw error
    }
  }

  private async listen(pending: PendingAuthorization, redirect: URL): Promise<void> {
    const server = createServer({ requestTimeout: 10_000, headersTimeout: 5_000, maxHeaderSize: 8192 }, (request, response) => {
      response.setHeader('Content-Type', 'text/plain; charset=utf-8')
      response.setHeader('Cache-Control', 'no-store')
      response.setHeader('Referrer-Policy', 'no-referrer')
      if (request.method !== 'GET' || request.headers.host !== redirect.host || !request.url?.startsWith('/')) {
        response.writeHead(404).end()
        return
      }
      let callback: URL
      try { callback = new URL(request.url, redirect) } catch { response.writeHead(400).end(); return }
      void this.finish(callback.href).then(() => {
        response.end(t('Oura 已连接，可以返回 ConTeam。'))
      }).catch(() => {
        response.writeHead(400).end(t('Oura 授权未完成，请在 ConTeam 检查连接状态。'))
      })
    })
    pending.server = server
    await new Promise<void>((resolve, reject) => {
      const fail = (): void => reject(new Error(t('无法打开本机 Oura 回调端口')))
      server.once('error', fail)
      server.once('close', fail)
      server.listen({ host: '127.0.0.1', port: Number(redirect.port), exclusive: true }, () => {
        server.removeListener('close', fail)
        resolve()
      })
    })
    server.unref()
  }

  async finish(callback: string): Promise<void> {
    this.requireUnlocked()
    const pending = this.pending
    if (!pending || pending.finishing) throw new Error(t('请重新开始 Oura 授权'))
    const code = readOuraCallback(callback, pending.config.redirectUri, pending.state)
    const secret = decryptSecret(pending.config.clientSecretEnc)
    if (!secret) throw new OuraAuthorizationError()
    pending.finishing = true
    try {
      const tokens = await exchangeOuraTokens(pending.config, secret, { code, verifier: pending.verifier }, pending.controller.signal)
      await this.saveTokens(pending.config, tokens, pending.controller.signal, true)
    } finally {
      if (this.pending === pending) this.cancel()
    }
  }

  async accessToken(signal: AbortSignal, forceRefresh = false): Promise<string> {
    const config = this.store.getSettings().wearable.oura
    if (!config) throw new OuraAuthorizationError()
    const tokens = this.readTokens(config)
    if (!tokens) throw new OuraAuthorizationError()
    if (!forceRefresh && tokens.expiresAt > Date.now() + 60_000) return tokens.access
    const secret = decryptSecret(config.clientSecretEnc)
    if (!secret) throw new OuraAuthorizationError()
    const refreshed = await exchangeOuraTokens(config, secret, { refresh: tokens.refresh }, signal)
    await this.saveTokens(config, refreshed, signal)
    return refreshed.access
  }

  private readTokens(config?: OuraConnectionSettings): OuraTokens | undefined {
    const plain = decryptSecret(config?.tokensEnc)
    if (!plain) return undefined
    try {
      const parsed: unknown = JSON.parse(plain)
      return validOuraTokens(parsed) ? parsed : undefined
    } catch {
      return undefined
    }
  }

  private async saveTokens(config: OuraConnectionSettings, tokens: OuraTokens, signal: AbortSignal, enable = false): Promise<void> {
    const encrypted = encryptSecret(JSON.stringify(tokens))
    if (!encrypted) throw new Error(t('系统加密不可用，无法保存健康服务访问令牌'))
    await this.store.mutate(({ settings }) => {
      this.requireUnlocked()
      signal.throwIfAborted()
      const current = settings.wearable.oura
      if (settings.wearable.source !== 'oura' || !current || current.clientId !== config.clientId ||
          current.redirectUri !== config.redirectUri || current.clientSecretEnc !== config.clientSecretEnc || current.tokensEnc !== config.tokensEnc) {
        throw new Error(t('Oura 配置已变更，请重新连接'))
      }
      current.tokensEnc = encrypted
      if (enable) settings.wearable.enabled = true
    })
    this.broadcast()
  }

  async disconnect(): Promise<boolean> {
    this.requireUnlocked()
    this.cancel()
    const tokens = this.readTokens(this.store.getSettings().wearable.oura)
    await this.store.mutate(({ settings }) => {
      this.requireUnlocked()
      if (settings.wearable.oura) delete settings.wearable.oura.tokensEnc
      if (settings.wearable.source === 'oura') settings.wearable.enabled = false
    })
    this.broadcast()
    return !tokens || revokeOuraToken(tokens.access)
  }
}
