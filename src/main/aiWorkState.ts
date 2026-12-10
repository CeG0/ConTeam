import { createHash } from 'node:crypto'
import { AI_WORK_PROVIDERS, AI_WORK_STATUSES, type AiWorkConnection, type AiWorkRun, type AiWorkSchedule, type AiWorkSpec, type AiWorkSpecInput, type AiWorkState, type PublicAiWorkState } from '../shared/aiWork'
import { t } from '../shared/i18n'
import { addDays, checkinKey, isValidDateStr, itemsForDate } from '../shared/plans'
import type { AppState, Plan } from '../shared/types'

export const WORK_ACTIVE = new Set<AiWorkRun['status']>(['queued', 'running', 'reviewing'])

export function workState(state: AppState): AiWorkState {
  return state.aiWork ??= { connections: [], runs: [] }
}

export function normalizeAiWork(raw?: AiWorkState): AiWorkState | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  return {
    connections: Array.isArray(raw.connections) ? raw.connections.filter((row) =>
      row && typeof row.id === 'string' && typeof row.revision === 'string' && AI_WORK_PROVIDERS.includes(row.provider)) : [],
    runs: Array.isArray(raw.runs) ? raw.runs.filter((row) =>
      row && typeof row.id === 'string' && isValidDateStr(row.date) && AI_WORK_STATUSES.includes(row.status) &&
      row.spec && typeof row.spec.instructions === 'string' && Array.isArray(row.rounds)) : []
  }
}

export function publicAiWork(state: AppState): PublicAiWorkState | undefined {
  const data = state.aiWork
  if (!data) return undefined
  return {
    connections: data.connections.map(({ secretEnc, ...connection }) => ({ ...connection, hasSecret: Boolean(secretEnc) })),
    runs: data.runs
  }
}

function hash(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex')
}

export function versionOfPlan(plan: Plan): string {
  return hash([plan.id, plan.title, plan.description, plan.startDate, plan.endDate, plan.frequency, plan.cancelledFrom, plan.archived])
}

export function versionOfReviewer(state: AppState): string {
  const ai = state.settings.ai
  return hash([ai.baseUrl, ai.model, ai.apiKeyEnc, ai.consentAt])
}

export function workText(input: unknown, limit: number): string {
  return typeof input === 'string' ? input.trim().slice(0, limit) : ''
}

export function safeWorkPath(path: string): boolean {
  return path.length > 0 && path.length <= 360 && !/[\u0000-\u001f:]/.test(path) &&
    path.split(/[\\/]/).every((part) => Boolean(part) && part !== '.' && part !== '..')
}

function numberLimit(value: unknown, minimum: number, maximum: number): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < minimum || value > maximum) {
    throw new Error(t('请检查 AI 工作预算和运行时限'))
  }
  return value
}

export function authorizeAiWork(state: AppState, plan: Plan, input: AiWorkSpecInput, username: string, now = new Date()): AiWorkSpec {
  if (!input || !['review', 'managed'].includes(input.mode)) throw new Error(t('AI 工作参数无效'))
  const connection = state.aiWork?.connections.find((item) => item.id === input.connectionId)
  if (!connection?.verifiedAt) throw new Error(t('请先测试 AI 工作连接'))
  const instructions = workText(input.instructions, 5000)
  const direction = workText(input.direction, 2000)
  const criteria = workText(input.criteria, 2000)
  if (!instructions || !criteria || (input.mode === 'managed' && !direction)) {
    throw new Error(t('请填写工作任务、验收标准和托管推进方向'))
  }
  if (input.mode === 'managed' && (!state.settings.ai.apiKeyEnc || !state.settings.ai.consentAt)) {
    throw new Error(t('托管跟进需要已配置并授权的数据审阅 AI'))
  }
  if (!Array.isArray(input.outputFiles) || input.outputFiles.length > 16 ||
    input.outputFiles.some((path) => typeof path !== 'string' || !safeWorkPath(path))) {
    throw new Error(t('请填写工作目录内的相对成果路径'))
  }
  const schedule = input.schedule
  if (schedule) {
    const valid = /^([01]\d|2[0-3]):[0-5]\d$/.test(schedule.time) &&
      ['catch-up', 'ask', 'skip'].includes(schedule.missed) && typeof schedule.zone === 'string'
    if (!valid) throw new Error(t('AI 工作派发时间无效'))
    try { zonedParts(now, schedule.zone) } catch { throw new Error(t('AI 工作时区无效')) }
  }
  return {
    connectionId: connection.id, connectionRevision: connection.revision, mode: input.mode, instructions, direction, criteria,
    checkpoints: workText(input.checkpoints, 1200), outputFiles: [...new Set(input.outputFiles)],
    schedule: schedule && { time: schedule.time, zone: schedule.zone, missed: schedule.missed, allowWhileLocked: schedule.allowWhileLocked === true },
    maxRounds: numberLimit(input.maxRounds, 1, 100),
    maxMinutes: numberLimit(input.maxMinutes, 1, 720),
    maxAgentTokens: input.maxAgentTokens && numberLimit(input.maxAgentTokens, 1, 10_000_000) || undefined,
    maxReviewTokens: input.maxReviewTokens && numberLimit(input.maxReviewTokens, 1, 10_000_000) || undefined,
    authorizedAt: now.toISOString(), authorizedBy: username, planVersion: versionOfPlan(plan),
    reviewVersion: input.mode === 'managed' ? versionOfReviewer(state) : undefined
  }
}

export function activeWorkConnection(state: AppState, plan: Plan | undefined, spec: AiWorkSpec, username: string): AiWorkConnection | undefined {
  if (!plan || plan.archived || !plan.aiWork || username !== spec.authorizedBy ||
    plan.aiWork.authorizedAt !== spec.authorizedAt || spec.planVersion !== versionOfPlan(plan) ||
    (spec.mode === 'managed' && spec.reviewVersion !== versionOfReviewer(state))) return undefined
  const connection = state.aiWork?.connections.find(({ id }) => id === spec.connectionId)
  return connection?.verifiedAt && connection.revision === spec.connectionRevision ? connection : undefined
}

const zonedFormatters = new Map<string, Intl.DateTimeFormat>()

function zonedParts(date: Date, zone: string): { day: string; hour: string; minute: string } {
  let formatter = zonedFormatters.get(zone)
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
    })
    if (zonedFormatters.size >= 32) zonedFormatters.clear()
    zonedFormatters.set(zone, formatter)
  }
  const parts = Object.fromEntries(formatter.formatToParts(date).map(({ type, value }) => [type, value]))
  return { day: parts.year + '-' + parts.month + '-' + parts.day, hour: parts.hour, minute: parts.minute }
}

function timestampAt(date: string, schedule: AiWorkSchedule): number {
  const target = Date.parse(date + 'T' + schedule.time + ':00Z')
  const candidate = (value: number): number => {
    const local = zonedParts(new Date(value), schedule.zone)
    const read = Date.parse(local.day + 'T' + local.hour + ':' + local.minute + ':00Z')
    return target + value - read
  }
  const first = candidate(target)
  const second = candidate(first)
  const third = candidate(second)
  // A clock change can remove a local time. Pick the first valid time after the gap.
  return third === second ? second : Math.max(second, third)
}

export interface DueAiWork {
  plan: Plan
  date: string
  timestamp: number
  status: 'queued' | 'missed' | 'skipped'
}

export function nextDueAiWork(state: AppState, now: Date, username: string, locked: boolean): DueAiWork | undefined {
  const runs = state.aiWork?.runs || []
  const covered = new Set(runs.map((run) => checkinKey(run.planId, run.date)))
  let chosen: DueAiWork | undefined
  for (const plan of state.plans) {
    const spec = plan.aiWork
    const schedule = spec?.schedule
    if (!spec || !schedule || (locked && !schedule.allowWhileLocked) || !activeWorkConnection(state, plan, spec, username)) continue
    const authorized = Date.parse(spec.authorizedAt)
    if (!Number.isFinite(authorized)) continue
    const since = zonedParts(new Date(authorized), schedule.zone).day
    const today = zonedParts(now, schedule.zone).day
    const previous = runs.reduce((last, run) => run.planId === plan.id && run.source === 'scheduled' && run.scheduledAt
      ? Math.max(last, Date.parse(run.scheduledAt) || 0) : last, 0)
    const priorDay = previous ? zonedParts(new Date(previous), schedule.zone).day : since
    const from = [priorDay, since, plan.startDate].sort().at(-1)!
    for (let day = from; day <= today; day = addDays(day, 1)) {
      const items = itemsForDate([plan], state.checkins, day)
        .filter((item) => item.status === 'pending' && !covered.has(checkinKey(plan.id, item.date)))
      if (!items.length) continue
      const timestamp = timestampAt(day, schedule)
      if (timestamp > now.getTime()) continue
      if (chosen && chosen.timestamp <= timestamp) break
      const late = now.getTime() - timestamp > 120_000
      chosen = {
        plan, date: items[0].date, timestamp,
        status: !late || schedule.missed === 'catch-up' ? 'queued' : schedule.missed === 'ask' ? 'missed' : 'skipped'
      }
      break
    }
  }
  return chosen
}
