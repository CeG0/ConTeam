import { t } from "../shared/i18n"
import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { existsSync } from 'node:fs'
import type { AuthStatus } from '../shared/types'
import { paths } from './paths'
import { readJsonFile, writeJsonAtomic } from './util'

const SCRYPT_N = 32768
const SCRYPT_R = 8
const SCRYPT_P = 1
const SCRYPT_KEYLEN = 64
const SCRYPT_MAXMEM = 64 * 1024 * 1024
const MAX_FAILURES = 5
const LOCK_MS = 30_000

export interface AccountRecord {
  version: number
  username: string
  displayName: string
  passwordHash: string
  securityQuestion: string
  securityAnswerHash: string
  createdAt: string
  failedAttempts: number
  lockedUntil: string | null
  lastLoginAt?: string | null
}

export interface RegisterPayload {
  username: string
  password: string
  confirmPassword: string
  securityQuestion: string
  securityAnswer: string
}

export interface ChangePasswordPayload {
  username: string
  oldPassword: string
  newPassword: string
}

export interface ResetPasswordPayload {
  username: string
  securityAnswer: string
  newPassword: string
}

export interface UpdateSecurityPayload {
  password: string
  securityQuestion: string
  securityAnswer: string
}

function scryptAsync(secret: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(
      secret,
      salt,
      SCRYPT_KEYLEN,
      { N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P, maxmem: SCRYPT_MAXMEM },
      (error, derivedKey) => {
        if (error) reject(error)
        else resolve(Buffer.from(derivedKey as Buffer))
      }
    )
  })
}

export async function hashSecret(secret: string): Promise<string> {
  const salt = randomBytes(16)
  const derived = await scryptAsync(secret, salt)
  return `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt.toString('base64')}$${derived.toString('base64')}`
}

export async function verifySecret(secret: string, stored: string): Promise<boolean> {
  try {
    const [scheme, nRaw, rRaw, pRaw, saltB64, hashB64] = stored.split('$')
    if (scheme !== 'scrypt') return false
    const salt = Buffer.from(saltB64, 'base64')
    const expected = Buffer.from(hashB64, 'base64')
    const N = Number(nRaw)
    const r = Number(rRaw)
    const p = Number(pRaw)
    if (!Number.isFinite(N) || !Number.isFinite(r) || !Number.isFinite(p)) return false
    const derived = await new Promise<Buffer>((resolve, reject) => {
      scrypt(
        secret,
        salt,
        expected.length,
        { N, r, p, maxmem: SCRYPT_MAXMEM },
        (error, key) => {
          if (error) reject(error)
          else resolve(Buffer.from(key as Buffer))
        }
      )
    })
    return derived.length === expected.length && timingSafeEqual(derived, expected)
  } catch {
    return false
  }
}

export function normalizeUsername(value: string): string {
  return value.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase()
}

export function normalizeAnswer(value: string): string {
  return value.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase()
}

function validateUsername(username: string): string | null {
  if (!username) return t("请输入用户名")
  if (username.length < 2 || username.length > 24) return t("用户名需为 2–24 个字符")
  if (/[<>/\\|]/.test(username)) return t("用户名包含非法字符")
  return null
}

function validatePassword(password: string): string | null {
  if (!password) return t("请输入密码")
  if (password.length < 8) return t("密码至少 8 位")
  if (password.length > 64) return t("密码不能超过 64 位")
  return null
}

export class AuthService {
  private account: AccountRecord | null = null
  private loaded = false

  async load(): Promise<void> {
    if (this.loaded) return
    this.loaded = true
    if (!existsSync(paths.account())) {
      this.account = null
      return
    }
    const record = await readJsonFile<AccountRecord>(paths.account())
    this.account = record && record.username && record.passwordHash ? record : null
  }

  hasAccount(): boolean {
    return Boolean(this.account)
  }

  username(): string | undefined {
    return this.account?.displayName
  }

  status(loggedIn: boolean, locked = false): AuthStatus {
    return {
      hasAccount: Boolean(this.account),
      loggedIn,
      locked,
      username: this.account?.displayName
    }
  }

  private async persist(): Promise<void> {
    if (!this.account) return
    await writeJsonAtomic(paths.account(), this.account)
  }

  async register(payload: RegisterPayload): Promise<AccountRecord> {
    if (this.account) throw new Error(t("本地账户已存在，请直接登录"))
    const displayName = payload.username.trim()
    const username = normalizeUsername(displayName)
    const usernameError = validateUsername(displayName)
    if (usernameError) throw new Error(usernameError)
    if (payload.password !== payload.confirmPassword) throw new Error(t("两次输入的密码不一致"))
    const passwordError = validatePassword(payload.password)
    if (passwordError) throw new Error(passwordError)
    const question = payload.securityQuestion.trim()
    if (question.length < 2 || question.length > 200) throw new Error(t("密保问题需为 2–200 个字符"))
    const answer = normalizeAnswer(payload.securityAnswer)
    if (answer.length < 1 || answer.length > 120) throw new Error(t("请输入密保答案（不超过 120 字）"))

    const record: AccountRecord = {
      version: 1,
      username,
      displayName,
      passwordHash: await hashSecret(payload.password),
      securityQuestion: question,
      securityAnswerHash: await hashSecret(answer),
      createdAt: new Date().toISOString(),
      failedAttempts: 0,
      lockedUntil: null,
      lastLoginAt: new Date().toISOString()
    }
    this.account = record
    await this.persist()
    return record
  }

  private async checkLock(): Promise<void> {
    if (!this.account?.lockedUntil) return
    const until = Date.parse(this.account.lockedUntil)
    if (Number.isFinite(until) && until > Date.now()) {
      const seconds = Math.ceil((until - Date.now()) / 1000)
      throw new Error(t("尝试次数过多，请 {0} 秒后再试", {"0": seconds}))
    }
    this.account.lockedUntil = null
  }

  private async registerFailure(): Promise<void> {
    if (!this.account) return
    this.account.failedAttempts = (this.account.failedAttempts || 0) + 1
    if (this.account.failedAttempts >= MAX_FAILURES) {
      this.account.failedAttempts = 0
      this.account.lockedUntil = new Date(Date.now() + LOCK_MS).toISOString()
    }
    await this.persist()
  }

  async login(usernameInput: string, password: string): Promise<AccountRecord> {
    if (!this.account) throw new Error(t("尚未注册本地账户"))
    await this.checkLock()
    const username = normalizeUsername(usernameInput)
    const ok =
      username === this.account.username &&
      (await verifySecret(password, this.account.passwordHash))
    if (!ok) {
      await this.registerFailure()
      throw new Error(t("用户名或密码不正确"))
    }
    this.account.failedAttempts = 0
    this.account.lockedUntil = null
    this.account.lastLoginAt = new Date().toISOString()
    await this.persist()
    return this.account
  }

  async verifyPassword(password: string): Promise<boolean> {
    if (!this.account) return false
    return verifySecret(password, this.account.passwordHash)
  }

  async getSecurityQuestion(usernameInput: string): Promise<string> {
    if (!this.account) throw new Error(t("尚未注册本地账户"))
    if (normalizeUsername(usernameInput) !== this.account.username) {
      throw new Error(t("用户名不存在"))
    }
    return this.account.securityQuestion
  }

  async resetPassword(payload: ResetPasswordPayload): Promise<AccountRecord> {
    if (!this.account) throw new Error(t("尚未注册本地账户"))
    if (normalizeUsername(payload.username) !== this.account.username) {
      throw new Error(t("用户名不存在"))
    }
    const answer = normalizeAnswer(payload.securityAnswer)
    const ok = await verifySecret(answer, this.account.securityAnswerHash)
    if (!ok) throw new Error(t("密保答案不正确"))
    const passwordError = validatePassword(payload.newPassword)
    if (passwordError) throw new Error(passwordError)
    this.account.passwordHash = await hashSecret(payload.newPassword)
    this.account.failedAttempts = 0
    this.account.lockedUntil = null
    await this.persist()
    return this.account
  }

  async changePassword(payload: ChangePasswordPayload): Promise<void> {
    if (!this.account) throw new Error(t("尚未注册本地账户"))
    if (normalizeUsername(payload.username) !== this.account.username) {
      throw new Error(t("用户名不存在"))
    }
    const ok = await verifySecret(payload.oldPassword, this.account.passwordHash)
    if (!ok) throw new Error(t("旧密码不正确"))
    const passwordError = validatePassword(payload.newPassword)
    if (passwordError) throw new Error(passwordError)
    if (payload.oldPassword === payload.newPassword) throw new Error(t("新密码不能与旧密码相同"))
    this.account.passwordHash = await hashSecret(payload.newPassword)
    await this.persist()
  }

  async updateSecurity(payload: UpdateSecurityPayload): Promise<void> {
    if (!this.account) throw new Error(t("尚未注册本地账户"))
    const ok = await verifySecret(payload.password, this.account.passwordHash)
    if (!ok) throw new Error(t("密码不正确"))
    const question = payload.securityQuestion.trim()
    if (question.length < 2 || question.length > 200) throw new Error(t("密保问题需为 2–200 个字符"))
    const answer = normalizeAnswer(payload.securityAnswer)
    if (answer.length < 1 || answer.length > 120) throw new Error(t("请输入密保答案（不超过 120 字）"))
    this.account.securityQuestion = question
    this.account.securityAnswerHash = await hashSecret(answer)
    await this.persist()
  }
}
