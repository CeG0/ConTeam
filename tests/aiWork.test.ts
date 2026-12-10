import { afterEach, describe, expect, it, vi } from 'vitest'
import { net } from 'electron'
import type { AiWorkConnection, AiWorkSpecInput } from '../src/shared/aiWork'
import type { AppState, Plan } from '../src/shared/types'
import { addDays, localDateKey } from '../src/shared/plans'
import { sanitizeStateForBackup } from '../src/shared/backup'
import { authorizeAiWork, nextDueAiWork, publicAiWork } from '../src/main/aiWorkState'
import { AiWorkService } from '../src/main/aiWorkService'
import { runAiWorkAgent, type AgentWorkResult, type AgentWorkTurn } from '../src/main/aiWorkAgents'
import type { StoreService } from '../src/main/store'
import { testState } from './fixtures'

vi.mock('electron', () => ({ net: { fetch: vi.fn() } }))
vi.mock('../src/main/security', () => ({ decryptSecret: (value: string) => value, encryptSecret: (value: string) => value }))

const username = 'qa'
const today = localDateKey()
const connection: AiWorkConnection = {
  id: 'connection', revision: 'revision', name: 'Agent', provider: 'codex', executable: 'agent.exe',
  workspace: 'test', verifiedAt: '2026-01-01T00:00:00Z', secretEnc: 'encrypted'
}
const receipt: AgentWorkResult = { output: 'The requested evidence', artifacts: [], tokens: 400 }

function setup() {
  let state = testState({ aiWork: { connections: [{ ...connection }], runs: [] } })
  state.settings.ai.consentAt = '2026-01-01T00:00:00Z'
  state.settings.ai.apiKeyEnc = 'encrypted-review-key'
  const session = { username, locked: false }
  const mutate = async <T>(update: (value: AppState) => T): Promise<T> => {
    const draft = structuredClone(state)
    const value = update(draft)
    state = draft
    return value
  }
  const store = { get: () => state, mutate } as unknown as StoreService
  const complete = vi.fn(async () => JSON.stringify({ decision: 'ready', summary: 'Criteria met' }))
  const agent = vi.fn(async (turn: AgentWorkTurn) => {
    await turn.session(turn.run.sessionId || 'original-session')
    return receipt
  })
  const service = new AiWorkService({
    store, session: () => session, broadcast: vi.fn(), ai: { complete, getDiagnostics: () => [] }, agent
  })
  const donatePlan = (patch: Partial<AiWorkSpecInput> = {}, day = today, authorizedAt = new Date()): Plan => {
    const plan: Plan = { id: 'plan', kind: 'daily', title: 'Test AI work', archived: false,
      startDate: day, frequency: { type: 'once' }, createdAt: '' }
    plan.aiWork = authorizeAiWork(state, plan, {
      connectionId: connection.id, mode: 'managed', instructions: 'Produce a changelog',
      direction: 'Verify every entry', criteria: 'Show evidence for the entries',
      checkpoints: 'Confirm before publishing', outputFiles: [], maxRounds: 4, maxMinutes: 30, ...patch
    }, username, authorizedAt)
    state.plans = [plan]
    return plan
  }
  return { state: () => state, run: () => state.aiWork!.runs[0], service, mutate, donatePlan, session, complete, agent }
}

const jobs: AiWorkService[] = []
afterEach(() => {
  for (const service of jobs.splice(0)) service.stop()
  vi.mocked(net.fetch).mockReset()
})

describe('Plan Con AI work', () => {
  it('queues one due occurrence across concurrent scheduler ticks and waits for human acceptance', async () => {
    const h = setup()
    jobs.push(h.service)
    const day = addDays(today, -1)
    h.donatePlan({ schedule: { time: '09:00', zone: 'UTC', missed: 'catch-up', allowWhileLocked: false } },
      day, new Date(day + 'T00:00:00Z'))
    await Promise.all([h.service.tick(), h.service.tick(), h.service.tick()])
    await vi.waitFor(() => expect(h.run().status).toBe('ready'))
    expect(h.state().aiWork?.runs).toHaveLength(1)
    expect(h.agent).toHaveBeenCalledTimes(1)
    expect(h.state().checkins).toHaveLength(0)
    await h.service.decide(h.run().id, 'accept', 'Reviewed by the user')
    expect(h.run().status).toBe('accepted')
    expect(h.state().checkins[0]).toMatchObject({ date: day, status: 'done', note: 'Reviewed by the user' })
    await expect(h.service.decide(h.run().id, 'accept')).rejects.toThrow()
    await h.service.tick()
    expect(h.agent).toHaveBeenCalledTimes(1)
  })

  it('respects the lock opt-in, time zone and missed policies', () => {
    const h = setup()
    const day = '2026-05-04'
    const plan = h.donatePlan({ schedule: { time: '09:00', zone: 'Asia/Shanghai', missed: 'ask', allowWhileLocked: false } },
      day, new Date('2026-05-03T18:00:00Z'))
    const early = new Date('2026-05-04T00:59:59Z')
    const due = new Date('2026-05-04T01:00:00Z')
    const late = new Date('2026-05-04T01:10:00Z')
    expect(nextDueAiWork(h.state(), early, username, false)).toBeUndefined()
    expect(nextDueAiWork(h.state(), due, username, true)).toBeUndefined()
    expect(nextDueAiWork(h.state(), due, username, false)).toMatchObject({ date: day, status: 'queued' })
    expect(nextDueAiWork(h.state(), late, username, false)).toMatchObject({ status: 'missed' })
    plan.aiWork!.schedule!.missed = 'skip'
    plan.aiWork!.schedule!.allowWhileLocked = true
    expect(nextDueAiWork(h.state(), late, username, true)).toMatchObject({ status: 'skipped' })
  })

  it('resumes the same Agent and stops at a confirmation point until the user acts', async () => {
    const h = setup()
    jobs.push(h.service)
    h.donatePlan()
    h.complete.mockResolvedValueOnce(JSON.stringify({ decision: 'follow', question: 'Which facts did you verify?', summary: 'Needs evidence' }))
      .mockResolvedValueOnce(JSON.stringify({ decision: 'confirm', question: 'Should we publish?', summary: 'Publishing requires confirmation' }))
    const id = await h.service.dispatch('plan', today)
    await vi.waitFor(() => expect(h.run().status).toBe('confirmation'))
    expect(h.agent.mock.calls[1][0]).toMatchObject({ prompt: 'Which facts did you verify?', run: { sessionId: 'original-session' } })
    expect(h.state().checkins).toHaveLength(0)
    await expect(h.service.decide(id, 'continue')).rejects.toThrow()
    expect(h.agent).toHaveBeenCalledTimes(2)
    await h.service.decide(id, 'continue', 'Verify draft only')
    await vi.waitFor(() => expect(h.run().status).toBe('ready'))
    expect(h.agent.mock.calls[2][0]).toMatchObject({ prompt: 'Verify draft only', run: { sessionId: 'original-session' } })
  })

  it('uses an imported receipt once and stops when the Agent reaches the task budget', async () => {
    const h = setup()
    jobs.push(h.service)
    h.donatePlan({ maxAgentTokens: 400 })
    h.complete.mockResolvedValueOnce(JSON.stringify({ decision: 'follow', question: 'Verify a fact', summary: 'Needs evidence' }))
    const id = await h.service.adopt({ planId: 'plan', date: today, sessionId: 'imported-session', result: 'Existing work' })
    await vi.waitFor(() => expect(h.run().status).toBe('quota'))
    expect(h.agent).toHaveBeenCalledTimes(1)
    expect(h.agent.mock.calls[0][0].run.sessionId).toBe('imported-session')
    await expect(h.service.decide(id, 'continue')).rejects.toThrow()
    await h.service.decide(id, 'accept', 'Accepted after reviewing the current output')
    expect(h.run().status).toBe('accepted')
  })

  it('aborts the active Agent on lock and persists the session for explicit continuation', async () => {
    const h = setup()
    jobs.push(h.service)
    h.donatePlan()
    h.agent.mockImplementationOnce(async (turn) => {
      await turn.session('in-progress')
      turn.signal.throwIfAborted()
      return new Promise((_, reject) => turn.signal.addEventListener('abort', () => reject(turn.signal.reason), { once: true }))
    })
    const id = await h.service.dispatch('plan', today)
    await vi.waitFor(() => expect(h.run().sessionId).toBe('in-progress'))
    h.session.locked = true
    h.service.onLock()
    await vi.waitFor(() => expect(h.run().status).toBe('paused'))
    expect(h.state().checkins).toHaveLength(0)
    h.session.locked = false
    await expect(h.service.decide(id, 'continue')).rejects.toThrow()
    await h.service.decide(id, 'continue', 'Continue after checking the prior result')
    await vi.waitFor(() => expect(h.run().status).toBe('ready'))
    expect(h.agent.mock.calls[1][0].run.sessionId).toBe('in-progress')
  })

  it('keeps credentials out of the renderer and restores interrupted work as paused', async () => {
    const h = setup()
    jobs.push(h.service)
    h.donatePlan()
    const id = await h.service.adopt({ planId: 'plan', date: today, result: 'User-supplied evidence' })
    await h.mutate((state) => { state.aiWork!.runs[0].status = 'running' })
    const portable = sanitizeStateForBackup(h.state())
    expect(portable.aiWork?.connections[0]).not.toHaveProperty('verifiedAt')
    expect(portable.aiWork?.connections[0]).not.toHaveProperty('secretEnc')
    expect(portable.aiWork?.runs[0]).toMatchObject({ id, status: 'paused' })
    expect(publicAiWork(h.state())?.connections[0]).toHaveProperty('hasSecret', true)
    expect(publicAiWork(h.state())?.connections[0]).not.toHaveProperty('secretEnc')
    await h.service.start()
    expect(h.run()).toMatchObject({ id, status: 'paused' })
    expect(h.agent).not.toHaveBeenCalled()
  })

  it('creates one WorkBuddy task and uses its ACP session for both Agent turns', async () => {
    const h = setup()
    const spec = h.donatePlan().aiWork!
    const root = 'https://www.workbuddy.cn/openapi/v2/tasks'
    const link = 'https://example.agentos-run.net/acp'
    const id = '12345'
    let stream: ReadableStreamDefaultController<Uint8Array>
    const encoder = new TextEncoder()
    const calls: { url: string; method: string; headers: Headers; body?: { method: string; params: { sessionId: string } } }[] = []
    const deliver = (message: unknown): void => stream.enqueue(encoder.encode('data: ' + JSON.stringify(message) + '\n\n'))
    vi.mocked(net.fetch).mockImplementation(async (input, options) => {
      const url = String(input)
      const method = options?.method || 'GET'
      const headers = new Headers(options?.headers)
      const body = typeof options?.body === 'string' ? JSON.parse(options.body) : undefined
      calls.push({ url, method, headers, body })
      if (url === root || url === root + '/' + id) {
        return Response.json({ task_id: id, link, token: 'task-ticket' })
      }
      if (url === link && method === 'GET') {
        return new Response(new ReadableStream<Uint8Array>({ start: (controller) => {
          stream = controller
          options?.signal?.addEventListener('abort', () => controller.close(), { once: true })
        } }), {
          headers: { 'acp-connection-id': 'connection-id' }
        })
      }
      if (url === link && method === 'POST') {
        if (body.method === 'session/prompt') {
          deliver({ method: 'session/update', params: { sessionId: id, update: {
            sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'Cloud work completed' }
          } } })
          deliver({ method: '_codebuddy.ai/artifact', params: { sessionId: id, event: 'created',
            artifact: { uri: 'agent:///artifacts/summary.md', type: 'plan', text: 'Cloud evidence' } } })
        }
        deliver({ id: body.id, result: body.method === 'session/prompt'
          ? { stopReason: 'end_turn', usage: { totalTokens: 100 } } : {} })
        return new Response(null, { status: 202 })
      }
      return Response.json({ code: 0, data: { artifacts: [] } })
    })
    const run: AgentWorkTurn['run'] = { id: 'run', spec, title: 'Cloud test' }
    const turn = (prompt: string): Promise<AgentWorkResult> => runAiWorkAgent({
      profile: { ...connection, endpoint: 'https://www.workbuddy.cn', provider: 'workbuddy' },
      run, prompt, signal: AbortSignal.timeout(5000),
      session: async (sessionId) => { run.sessionId = sessionId }
    })
    const first = await turn('First request')
    const next = await turn('Follow-up')
    expect(first).toMatchObject({ output: 'Cloud work completed\n\nCloud evidence', artifacts: [{ name: 'summary.md' }] })
    expect(next.tokens).toBe(100)
    expect(calls.filter((call) => call.url === root)).toHaveLength(1)
    const prompts = calls.filter((call) => call.body?.method === 'session/prompt')
    expect(prompts.map((call) => call.body?.params.sessionId)).toEqual([id, id])
    expect(prompts.every((call) => call.headers.get('authorization') === 'Bearer task-ticket')).toBe(true)
    expect(calls.filter((call) => call.url.startsWith(root)).every((call) =>
      call.headers.get('authorization') === 'Bearer encrypted')).toBe(true)
  })
})
