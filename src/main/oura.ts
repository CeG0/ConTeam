import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { isHealthValue } from '../shared/health'
import type { HealthDeviceDay, HealthMetric, OuraConnectionSettings } from '../shared/healthTypes'
import { t } from '../shared/i18n'
import { addDays, localDateKey } from '../shared/plans'
import { APP_VERSION } from '../shared/version'
import { readWearablePayload } from './wearable'

const OURA_ORIGIN = 'https://api.ouraring.com'
const USER_AGENT = `ConTeam/${APP_VERSION}`

export interface OuraTokens {
  access: string
  refresh: string
  expiresAt: number
}

export class OuraAuthorizationError extends Error {
  constructor() {
    super(t('Oura 授权已失效，请重新连接'))
  }
}

export function createOuraAuthorization(config: OuraConnectionSettings) {
  const state = randomBytes(32).toString('base64url')
  const verifier = randomBytes(32).toString('base64url')
  const url = new URL('https://cloud.ouraring.com/oauth/authorize')
  url.search = new URLSearchParams({
    response_type: 'code',
    client_id: config.clientId,
    redirect_uri: config.redirectUri,
    scope: 'daily heartrate spo2',
    state,
    code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    code_challenge_method: 'S256'
  }).toString()
  return { url, state, verifier }
}

export function readOuraCallback(raw: string, redirectUri: string, state: string): string {
  const invalid = (): Error => new Error(t('Oura 回调地址或授权状态无效'))
  if (typeof raw !== 'string' || raw.length > 4000) throw invalid()
  let url: URL
  try { url = new URL(raw.trim()) } catch { throw invalid() }
  const redirect = new URL(redirectUri)
  const returned = url.searchParams.getAll('state')
  const stateBytes = Buffer.from(state)
  const returnedBytes = Buffer.from(returned[0] || '')
  if (url.origin !== redirect.origin || url.pathname !== redirect.pathname || url.username || url.password || url.hash ||
      returned.length !== 1 || stateBytes.length !== returnedBytes.length || !timingSafeEqual(stateBytes, returnedBytes)) throw invalid()
  if (url.searchParams.has('error')) throw new Error(t('Oura 未授予访问权限'))
  const codes = url.searchParams.getAll('code')
  if (codes.length !== 1 || !/^[\x21-\x7e]{1,1500}$/.test(codes[0])) throw invalid()
  return codes[0]
}

export function validOuraTokens(value: unknown): value is OuraTokens {
  if (!value || typeof value !== 'object') return false
  const { access, refresh, expiresAt } = value as Partial<OuraTokens>
  return typeof access === 'string' && /^[\x21-\x7e]{1,2048}$/.test(access) &&
    typeof refresh === 'string' && /^[\x21-\x7e]{1,2048}$/.test(refresh) && Number.isFinite(expiresAt)
}

export async function exchangeOuraTokens(
  config: OuraConnectionSettings,
  secret: string,
  grant: { code: string; verifier: string } | { refresh: string },
  signal: AbortSignal,
  fetcher: typeof fetch = fetch
): Promise<OuraTokens> {
  const body = new URLSearchParams({ client_id: config.clientId, client_secret: secret })
  if ('code' in grant) {
    body.set('grant_type', 'authorization_code')
    body.set('code', grant.code)
    body.set('redirect_uri', config.redirectUri)
    body.set('code_verifier', grant.verifier)
  } else {
    body.set('grant_type', 'refresh_token')
    body.set('refresh_token', grant.refresh)
  }
  const response = await fetcher(`${OURA_ORIGIN}/oauth/token`, {
    method: 'POST', body, redirect: 'error',
    headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
    signal: AbortSignal.any([signal, AbortSignal.timeout(12_000)])
  })
  if (!response.ok) {
    await response.body?.cancel().catch(() => {})
    if ('refresh' in grant && (response.status === 400 || response.status === 401)) throw new OuraAuthorizationError()
    throw new Error(t('Oura 授权请求失败（HTTP {0}）', { '0': response.status }))
  }
  const JSONToken = await readWearablePayload(response)
  const expiresIn = JSONToken.expires_in
  const tokens = {
    access: JSONToken.access_token,
    refresh: JSONToken.refresh_token,
    expiresAt: typeof expiresIn === 'number' && expiresIn > 0 ? Date.now() + expiresIn * 1000 : NaN
  }
  if (!validOuraTokens(tokens)) throw new Error(t('Oura 返回的授权令牌无效'))
  return tokens
}

export async function revokeOuraToken(token: string): Promise<boolean> {
  const url = new URL(`${OURA_ORIGIN}/oauth/revoke`)
  url.searchParams.set('access_token', token)
  try {
    const result = await fetch(url, { headers: { 'User-Agent': USER_AGENT }, redirect: 'error', signal: AbortSignal.timeout(10_000) })
    await result.body?.cancel().catch(() => {})
    return result.ok
  } catch {
    return false
  }
}

function object(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined
}

async function ouraCollection(
  name: string,
  query: Record<string, string>,
  token: string,
  signal: AbortSignal,
  fetcher: typeof fetch
): Promise<Array<Record<string, unknown>>> {
  const url = new URL(`${OURA_ORIGIN}/v2/usercollection/${name}`)
  url.search = new URLSearchParams(query).toString()
  const records: Array<Record<string, unknown>> = []
  const pages = new Set<string>()
  do {
    const result = await fetcher(url, {
      headers: { 'User-Agent': USER_AGENT, Authorization: `Bearer ${token}`, Accept: 'application/json' },
      redirect: 'error', signal
    })
    if (!result.ok) {
      await result.body?.cancel().catch(() => {})
      if (result.status === 401) throw new OuraAuthorizationError()
      if (result.status === 403 || result.status === 404) return records
      throw new Error(t('Oura 数据请求失败（HTTP {0}）', { '0': result.status }))
    }
    const payload = await readWearablePayload(result)
    if (!Array.isArray(payload.data)) throw new Error(t('健康同步返回了无效数据'))
    for (const item of payload.data) {
      const row = object(item)
      if (row) records.push(row)
    }
    const next = payload.next_token
    if (typeof next !== 'string' || !next) return records
    if (pages.has(next) || pages.size >= 12 || next.length > 2000) throw new Error(t('Oura 数据分页无效'))
    pages.add(next)
    url.searchParams.set('next_token', next)
  } while (!signal.aborted)
  signal.throwIfAborted()
  return records
}

function measurementTime(value: unknown): number {
  return typeof value === 'string' ? Date.parse(value) : NaN
}

function minutes(seconds: unknown): number | undefined {
  return typeof seconds === 'number' && seconds >= 0 ? Math.round(seconds / 6) / 10 : undefined
}

export async function fetchOuraDay(
  date: string, token: string, abort: AbortSignal, fetcher: typeof fetch = fetch
): Promise<HealthDeviceDay | undefined> {
  const until = addDays(date, 1)
  const dayQuery = { start_date: date, end_date: until }
  const heartQuery = {
    start_datetime: new Date(`${date}T00:00:00`).toISOString(),
    end_datetime: new Date(`${until}T00:00:00`).toISOString()
  }
  const signal = AbortSignal.any([abort, AbortSignal.timeout(18_000)])
  const results = await Promise.allSettled([
    ouraCollection('sleep', dayQuery, token, signal, fetcher),
    ouraCollection('daily_activity', dayQuery, token, signal, fetcher),
    ouraCollection('daily_spo2', dayQuery, token, signal, fetcher),
    ouraCollection('heartrate', heartQuery, token, signal, fetcher)
  ])
  const unauthorized = results.find((result) => result.status === 'rejected' && result.reason instanceof OuraAuthorizationError)
  if (unauthorized?.status === 'rejected') throw unauthorized.reason
  const [sleeps, activities, oxygen, pulses] = results.map((result) => {
    if (result.status === 'rejected') throw result.reason
    return result.value
  })
  const device: HealthDeviceDay = { source: 'Oura', syncedAt: new Date().toISOString(), values: {} }
  const save = (metric: HealthMetric, value: unknown, time?: unknown, method?: string): void => {
    if (isHealthValue(metric, value)) device.values[metric] = {
      value, measuredAt: Number.isFinite(measurementTime(time)) ? time as string : undefined, method
    }
  }
  const sleep = sleeps.filter((item) => item.day === date).sort((a, b) =>
    (minutes(b.total_sleep_duration) ?? -1) - (minutes(a.total_sleep_duration) ?? -1)
  )[0]
  const activity = activities.find((item) => item.day === date)
  const spo2 = oxygen.find((item) => item.day === date)
  const pulse = pulses.filter((item) => {
    const at = measurementTime(item.timestamp)
    return Number.isFinite(at) && localDateKey(new Date(at)) === date && isHealthValue('heart_rate', item.bpm)
  }).sort((a, b) => measurementTime(b.timestamp) - measurementTime(a.timestamp))[0]
  save('heart_rate', pulse?.bpm, pulse?.timestamp)
  save('resting_heart_rate', sleep?.lowest_heart_rate, sleep?.bedtime_end, t('夜间最低值'))
  save('hrv_ms', sleep?.average_hrv, sleep?.bedtime_end, t('夜间平均值'))
  save('respiratory_rate', sleep?.average_breath, sleep?.bedtime_end, t('夜间平均值'))
  save('sleep_minutes', minutes(sleep?.total_sleep_duration), sleep?.bedtime_end)
  save('spo2', object(spo2?.spo2_percentage)?.average, undefined, t('夜间平均值'))
  save('steps', activity?.steps, activity?.timestamp)
  const medium = minutes(activity?.medium_activity_time)
  const high = minutes(activity?.high_activity_time)
  if (medium !== undefined && high !== undefined) save('active_minutes', medium + high, activity?.timestamp)
  return Object.keys(device.values).length ? device : undefined
}
