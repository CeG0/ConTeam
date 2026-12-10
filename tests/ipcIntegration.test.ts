import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createHash } from 'node:crypto'
import { mkdtemp, readFile, rm, rmdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const harness = vi.hoisted(() => ({
  handlers: new Map<string, (...args: any[]) => any>(),
  sequence: 0
}))
vi.mock('electron', () => ({
  app: { getPath: () => '/unused', getVersion: () => '1.4.0' },
  ipcMain: {
    on: vi.fn(),
    handle: (channel: string, handler: (...args: any[]) => any) =>
      harness.handlers.set(channel, handler)
  },
  net: { fetch: vi.fn() },
  dialog: { showOpenDialog: vi.fn(), showSaveDialog: vi.fn() },
  nativeImage: {},
  shell: { openExternal: vi.fn(async () => {}) }
}))
vi.mock('../src/main/paths', () => ({
  userDataDir: () => '/unused',
  paths: {
    data: () => '/unused/data.json',
    dataBackup: () => '/unused/data.bak',
    backupsDir: () => '/unused/backups'
  },
  ensureDataDirs: async () => {}
}))
vi.mock('../src/main/util', () => ({
  readJsonFile: async () => null,
  writeJsonAtomic: async () => {},
  randomId: (prefix = '') => `${prefix}${++harness.sequence}`,
  asErrorMessage: (error: Error) => error.message
}))
vi.mock('../src/main/security', () => ({
  encryptSecret: (plain: string) => `enc:mock:${Buffer.from(plain).toString('base64')}`,
  decryptSecret: (value?: string) => value?.startsWith('enc:mock:')
    ? Buffer.from(value.slice(9), 'base64').toString('utf8') : value ? 'test-key' : null,
  maskSecret: () => '****'
}))
vi.mock('../src/main/windows', () => ({
  getMainWindow: () => null,
  sendToAll: vi.fn(),
  navigateMain: vi.fn(),
  showMain: vi.fn()
}))
import { dialog, net, shell } from 'electron'
import { addDays, localDateKey, buildPlanSummary } from '../src/shared/plans'
import { completionSummary } from '../src/shared/planRecords'
import { migratePersistedData } from '../src/main/migrations'
import { sanitizeStateForBackup } from '../src/shared/backup'
import { registerIpcHandlers, type IpcDeps } from '../src/main/ipc'
import { StoreService } from '../src/main/store'
import { AiService } from '../src/main/ai'
import { chatContextKey } from '../src/shared/memory'
import { navigateMain, showMain } from '../src/main/windows'
import type { MotionCues } from '../src/main/aiReplyActions'
import { healthValues } from '../src/shared/health'
import { pendingHealthPlans } from '../src/shared/healthPlans'

const response = (text: string) =>
  new Response(
    JSON.stringify({
      choices: [{ message: { content: text }, finish_reason: 'stop' }]
    }),
    { status: 200, headers: { 'Content-Type': 'application/json' } }
  )
const summaryReply =
  '用户明确偏好少油、少盐；希望通过保存的食谱安排每日营养搭配。'

function setup() {
  const store = new StoreService()
  const session = { username: 'qa', locked: false }
  const event = {
    senderFrame: { url: 'file:///app/index.html' },
    sender: { id: 1, send: vi.fn(), isDestroyed: () => false }
  }
  const pet = {
    pushRuntime: vi.fn(),
    applySettings: async () => {},
    showChat: vi.fn(),
    clearBubble: vi.fn(),
    chooseEdgeImage: vi.fn(),
    edgePreview: vi.fn(),
    updateEdge: vi.fn(),
    installSamples: vi.fn(),
    setLocked: vi.fn(),
    destroy: vi.fn(),
    setChatLifecycle: vi.fn(),
    motionCues: vi.fn<() => MotionCues | undefined>(),
    playKeywordMotion: vi.fn()
  }
  registerIpcHandlers({
    store,
    session,
    ai: new AiService(),
    pet,
    auth: { status: (loggedIn: boolean, locked: boolean) => ({ loggedIn, locked, hasAccount: true, username: 'qa' }) },
    scheduler: {},
    backups: {},
    reports: { clear: vi.fn() },
    quitApp: vi.fn()
  } as unknown as IpcDeps)
  const invoke = (channel: string, ...args: unknown[]): Promise<any> =>
    Promise.resolve(harness.handlers.get(channel)!(event, ...args))
  const send = async (text: string, con = 'diet', options?: import('../src/shared/aiContracts').ChatOptions) => {
    const result = await invoke('ai:send', text, con, options)
    if (result.error) throw new Error(result.error)
    await vi.waitFor(() =>
      expect(
        event.sender.send.mock.calls.some(
          ([channel, payload]) =>
            channel === 'ai:done' && payload.requestId === result.requestId
        )
      ).toBe(true)
    )
  }
  return { store, session, event, invoke, send, pet }
}

beforeEach(() => {
  harness.handlers.clear()
  vi.clearAllMocks()
  vi.mocked(net.fetch).mockImplementation(async (_url, init) => {
    const request = JSON.parse(init?.body as string)
    const summary = request.messages[0]?.content.includes('记忆整理器')
    return response(
      summary
        ? summaryReply
        : '这是一段完整的离线模拟顾问回复，用于验证真实的 IPC、AI 解析和本地保存流程。'
    )
  })
})
afterEach(() => vi.unstubAllGlobals())

describe('real IPC and service integration with a simulated AI transport', () => {
  it('opens the Con associated with the desktop pet, including the dietary view', async () => {
    const { invoke, session } = setup()
    await invoke('pet:update', { activeMode: 'diet' })
    await invoke('app:open-main')
    expect(navigateMain).toHaveBeenLastCalledWith({ page: 'diet' })
    await invoke('pet:update', { mode: 'plan' })
    await invoke('app:open-main')
    expect(navigateMain).toHaveBeenLastCalledWith({ page: 'plans' })
    await invoke('pet:update', { mode: 'auto' })
    await invoke('app:open-main')
    expect(navigateMain).toHaveBeenLastCalledWith({ page: 'diet' })
    session.locked = true
    await invoke('app:open-main')
    expect(showMain).toHaveBeenCalledTimes(1)
    expect(navigateMain).toHaveBeenCalledTimes(3)
  })
  it('updates display privacy independently without changing the AI data scope', async () => {
    const { invoke, store } = setup()
    const scope = store.get().settings.ai.dataScope
    await invoke('settings:update', { privacy: { hideAmounts: true, hidePlans: true } })
    await invoke('settings:update', { privacy: { hideAiChat: true } })
    expect(store.get().settings.privacy).toEqual({
      hideAmounts: true, hidePlans: true, hideAiChat: true, hideAiAnalysis: false, hideHealth: true
    })
    expect(store.get().settings.ai.dataScope).toEqual(scope)
  })
  it('executes structured plan replies through the existing plan record workflow', async () => {
    const { invoke, store, send } = setup()
    const date = localDateKey()
    await invoke('settings:update', { ai: { apiKey: 'test', consent: true, directPlanActions: true } })
    await invoke('plans:upsert', { title: '评审方案', kind: 'daily', startDate: date, frequency: { type: 'once' } })
    const plan = store.get().plans[0]
    const request = async (user: string, reply: string) => {
      vi.mocked(net.fetch).mockResolvedValueOnce(response(reply))
      await send(user, 'plans')
    }
    await request('推进评审方案，已准备材料', '（计划：评审方案；操作：【推进】；内容：已准备材料）')
    expect(store.get().checkins[0]).toMatchObject({ planId: plan.id, date, done: false, progress: [{ text: '已准备材料' }] })
    const tomorrow = addDays(date, 1)
    await request('把评审方案改到明天，会议延期', '（计划：评审方案；操作：【延期】；延期至：' + tomorrow + '；内容：会议延期）')
    expect(store.get().checkins[0]).toMatchObject({ status: 'postponed', postponedTo: tomorrow, reason: '会议延期' })
    await request('已提前完成评审方案，定稿已通过', '（计划：评审方案；操作：【完成】；原计划日：' + date + '；内容：定稿已通过）')
    expect(store.get().checkins[0]).toMatchObject({ done: true, completedDate: date, note: '定稿已通过' })
    expect(completionSummary(store.get().checkins[0])).toContain('已准备材料')
    expect(store.get().chat.at(-1)?.content).toContain('计划操作已执行')
    expect((await invoke('ai:preview-context', 'plans')).systemPrompt).toContain('（计划：完整名称；操作：【推进】')
  })
  it('keeps proposed plans out of the schedule until one approval and blocks AI writes after locking', async () => {
    const { invoke, store, send } = setup()
    const date = localDateKey()
    await invoke('settings:update', { ai: { apiKey: 'test', consent: true } })
    const action = 'CONTEAM_ACTION ' + JSON.stringify({
      action: 'plan.save', args: { title: '准备材料', kind: 'daily', startDate: date, frequency: { type: 'once' } }
    })
    vi.mocked(net.fetch).mockResolvedValueOnce(response(action + '\n' + action))
    await send('新增准备材料计划', 'plans')
    expect(store.get().plans).toEqual([])
    expect(store.get().aiAutomation?.proposals).toHaveLength(1)
    const first = store.get().aiAutomation!.proposals[0]
    await invoke('ai:resolve-action', first.id, true)
    expect(store.get().plans).toHaveLength(1)
    expect(store.get().aiAutomation?.proposals[0].status).toBe('done')
    await expect(invoke('ai:resolve-action', first.id, true)).rejects.toThrow('操作提议已处理或失效')
    const plan = store.get().plans[0]
    vi.mocked(net.fetch).mockResolvedValueOnce(response('（计划：准备材料；操作：【完成】）'))
    await send('完成准备材料', 'plans')
    expect(store.get().checkins).toEqual([])
    const second = store.get().aiAutomation!.proposals.at(-1)!
    expect(second.status).toBe('pending')
    await invoke('ai:set-record-lock', 'plan:' + plan.id, true)
    await expect(invoke('ai:resolve-action', second.id, true)).rejects.toThrow('操作提议已处理或失效')
    await invoke('ai:save-config', { directPlanActions: true })
    vi.mocked(net.fetch).mockResolvedValueOnce(response('（计划：准备材料；操作：【完成】）'))
    await send('完成准备材料', 'plans')
    expect(store.get().chat.at(-1)?.content).toContain('目标记录已锁定 AI 写入')
    expect(store.get().checkins).toEqual([])
    await invoke('plans:toggle-checkin', plan.id, date, true)
    expect(store.get().checkins[0].status).toBe('done')
  })

  it('uses the chosen verified search for this turn and keeps credentials out of public state and backups', async () => {
    const { invoke, store, send } = setup()
    const endpoint = 'https://search.example.test/api'
    const found = () => Response.json({ results: [{ title: 'Exchange announcement', url: 'https://example.test/news', snippet: 'Public notice' }] })
    await invoke('ai:save-config', { apiKey: 'chat-key', consent: true })
    await invoke('ai:save-web-search', {
      protocol: 'json-search', endpoint, defaultOn: true, useChatKey: false, apiKey: 'search-key'
    })
    await expect(invoke('ai:send', '请联网分析', 'economy', { webSearch: true })).rejects.toThrow('请先在设置中配置并测试联网搜索')
    vi.mocked(net.fetch).mockResolvedValueOnce(found())
    const publicState = await invoke('ai:test-web-search')
    expect(publicState.settings.ai.webSearch).toMatchObject({ verifiedAt: expect.any(String), defaultOn: true, hasKey: true })
    expect(publicState.settings.ai.webSearchProfiles).toBeUndefined()
    expect(publicState.settings.ai.webSearch.keyEnc).toBeUndefined()
    const backupProfiles = Object.values(sanitizeStateForBackup(store.get()).settings.ai.webSearchProfiles || {})
    expect(backupProfiles[0]).toMatchObject({ defaultOn: false })
    expect(backupProfiles[0].keyEnc).toBeUndefined()
    expect(backupProfiles[0].verifiedAt).toBeUndefined()

    vi.mocked(net.fetch).mockResolvedValueOnce(found())
    await send('查这家公司的公告', 'economy', { webSearch: true })
    expect(store.get().chat.at(-1)?.sources?.[0].url).toBe('https://example.test/news')
    const searchRequest = vi.mocked(net.fetch).mock.calls.filter(([url]) => url === endpoint).at(-1)![1]
    expect(JSON.parse(searchRequest!.body as string)).toEqual({ query: '查这家公司的公告' })
    expect(searchRequest!.headers).toMatchObject({ Authorization: 'Bearer search-key' })
    const before = vi.mocked(net.fetch).mock.calls.filter(([url]) => url === endpoint).length
    await send('只做普通对话', 'economy', { webSearch: false })
    await invoke('pet:chat-send', '只问候', { webSearch: false })
    expect(vi.mocked(net.fetch).mock.calls.filter(([url]) => url === endpoint)).toHaveLength(before)
    vi.mocked(net.fetch).mockResolvedValueOnce(response('Default search terms')).mockResolvedValueOnce(found())
    expect((await invoke('pet:chat-send', '问候并联网', { webSearch: true })).ok).toBe(true)
    expect(store.get().petChat.at(-1)?.sources?.[0].url).toBe('https://example.test/news')
  })

  it('requests GLM and Responses native search with the provider-specific controls', async () => {
    const { invoke, send, store } = setup()
    const glmBase = 'https://open.bigmodel.cn/api/paas/v4'
    const glmEndpoint = glmBase + '/chat/completions'
    const openAiBase = 'https://api.openai.com/v1'
    const openAiEndpoint = openAiBase + '/responses'
    const source = { title: 'Public filing', url: 'https://example.test/filing' }
    const glm = () => Response.json({ web_search: [{ title: source.title, link: source.url }] })
    const responses = () => Response.json({ output: [
      { type: 'web_search_call', status: 'completed', action: { type: 'search', sources: [source] } },
      { type: 'message', content: [{ type: 'output_text', text: 'Public filing', annotations: [source] }] }
    ] })

    await invoke('ai:save-config', { baseUrl: glmBase, model: 'glm-test', apiKey: 'test', consent: true })
    await invoke('ai:save-web-search', { protocol: 'glm', endpoint: glmEndpoint, defaultOn: true, useChatKey: true })
    vi.mocked(net.fetch).mockResolvedValueOnce(glm())
    await invoke('ai:test-web-search')
    const glmProbe = JSON.parse(vi.mocked(net.fetch).mock.calls[0][1]!.body as string)
    expect(glmProbe).toMatchObject({ model: 'glm-test', max_tokens: 768,
      tools: [{ web_search: { count: 3, search_result: true } }] })
    expect(glmProbe.tools[0].web_search.content_size).toBeUndefined()
    vi.mocked(net.fetch).mockClear()
    vi.mocked(net.fetch).mockResolvedValueOnce(glm())
    await send('你好', 'economy')
    expect(JSON.parse(vi.mocked(net.fetch).mock.calls[0][1]!.body as string)).toMatchObject({
      tools: [{ type: 'web_search', web_search: { enable: true, search_query: '你好' } }]
    })

    await invoke('ai:save-config', { baseUrl: openAiBase, model: 'gpt-test' })
    await invoke('ai:save-web-search', { protocol: 'responses', endpoint: openAiEndpoint, defaultOn: true, useChatKey: true })
    vi.mocked(net.fetch).mockResolvedValueOnce(responses())
    await invoke('ai:test-web-search')
    expect(JSON.parse(vi.mocked(net.fetch).mock.calls.at(-1)![1]!.body as string)).toMatchObject({
      model: 'gpt-test', tools: [{ type: 'web_search', search_context_size: 'low' }]
    })
    vi.mocked(net.fetch).mockClear()
    vi.mocked(net.fetch).mockResolvedValueOnce(response('Default search terms')).mockResolvedValueOnce(responses())
    await send('仍然查公告', 'economy')
    const nativeSearch = vi.mocked(net.fetch).mock.calls.find(([url]) => url === openAiEndpoint)
    expect(nativeSearch).toBeDefined()
    expect(JSON.parse(nativeSearch![1]!.body as string)).toMatchObject({
      input: '仍然查公告', tools: [{ type: 'web_search', search_context_size: 'high' }], tool_choice: 'required'
    })
    expect(store.get().chat.at(-1)?.sources).toMatchObject([source])
    const prior = await invoke('ai:save-config', { baseUrl: glmBase, model: 'glm-test' })
    expect(prior.settings.ai.webSearch).toMatchObject({ protocol: 'glm', defaultOn: true, verifiedAt: expect.any(String) })
  })

  it('reports a search test timeout while keeping the connection unverified', async () => {
    const { invoke } = setup()
    await invoke('ai:save-config', { apiKey: 'test', consent: true })
    await invoke('ai:save-web-search', {
      protocol: 'json-search', endpoint: 'https://search.example.test/api', defaultOn: true, useChatKey: false
    })
    vi.mocked(net.fetch).mockRejectedValueOnce(new DOMException('The operation timed out', 'TimeoutError'))
    await expect(invoke('ai:test-web-search')).rejects.toThrow('联网搜索测试超时')
    expect((await invoke('state:get')).settings.ai.webSearch.verifiedAt).toBeUndefined()
  })

  it('runs the daily analysis using the latest configured model after a local fallback', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      const { invoke, store } = setup()
      await invoke('assets:upsert', { name: '分析测试', type: 'savings', amount: 100,
        meta: { kind: 'savings', bank: '测试银行', savingsType: '活期' } })
      const local = await invoke('finance:generate-analysis', 'daily')
      expect(local.ok).toBe(false)
      expect(store.get().analyses.at(-1)?.model).toBe('local')
      await invoke('ai:save-config', { baseUrl: 'https://old.example.test/v1', model: 'old-model',
        apiKey: 'test', consent: true, autoDaily: true })
      await invoke('ai:save-config', { baseUrl: 'https://api.openai.com/v1', model: 'gpt-5' })
      vi.mocked(net.fetch).mockResolvedValueOnce(response('每日分析已完成'))
      await vi.advanceTimersByTimeAsync(1600)
      await vi.waitFor(() => expect(store.get().analyses.at(-1)).toMatchObject({ model: 'gpt-5', text: '每日分析已完成' }))
      expect(net.fetch).toHaveBeenCalledTimes(1)
      const [url, init] = vi.mocked(net.fetch).mock.calls[0]
      expect(url).toBe('https://api.openai.com/v1/chat/completions')
      const payload = JSON.parse(init!.body as string)
      expect(payload).toMatchObject({ model: 'gpt-5', max_completion_tokens: 4096 })
      expect(payload).not.toHaveProperty('temperature')
      expect(payload).not.toHaveProperty('max_tokens')
    } finally {
      vi.useRealTimers()
    }
  })

  it('grounds a follow-up search in user history and preserves distinct sources in a long reply', async () => {
    const { invoke, send, store } = setup()
    const endpoint = 'https://search.example.test/research'
    const found = (count: number, start = 0) => Response.json({
      results: Array.from({ length: count }, (_, index) => ({
        title: 'Filing ' + (index + start), url: 'https://example.test/filing/' + (index + start),
        snippet: 'Issuer filing on 2026-12-01'
      }))
    })
    await invoke('ai:save-config', { apiKey: 'chat-key', consent: true, dataScope: { history: true } })
    await invoke('ai:save-web-search', { protocol: 'json-search', endpoint, defaultOn: true, useChatKey: false })
    vi.mocked(net.fetch).mockResolvedValueOnce(found(1))
    await invoke('ai:test-web-search')
    await send('Check the Example Electric filing', 'economy', { webSearch: false })
    const answer = 'A sourced answer. '.repeat(500).trim()
    vi.mocked(net.fetch)
      .mockResolvedValueOnce(response(JSON.stringify({ query: 'Example Electric latest filing', alternative: 'Example Electric exchange filings' })))
      .mockResolvedValueOnce(found(2))
      .mockResolvedValueOnce(found(18, 1))
      .mockResolvedValueOnce(response(answer))
    await send('What about the latest one?', 'economy')
    const requests = vi.mocked(net.fetch).mock.calls.filter(([url]) => url === endpoint)
    expect(requests.slice(-2).map(([, init]) => JSON.parse(init!.body as string).query)).toEqual([
      'Example Electric latest filing', 'Example Electric exchange filings'
    ])
    expect(store.get().chat.at(-1)).toMatchObject({ content: answer, sources: expect.any(Array) })
    expect(store.get().chat.at(-1)?.sources).toHaveLength(15)
    const chat = JSON.parse(vi.mocked(net.fetch).mock.calls.at(-1)![1]!.body as string)
    expect(chat.max_tokens).toBe(4096)
    expect(chat.messages.at(-1).content).toContain('https://example.test/filing/14')
  })

  it('routes approved changes across finance, diet and health through their normal business handlers', async () => {
    const { invoke, send, store } = setup()
    const date = localDateKey()
    await invoke('settings:update', { displayCurrency: 'CNY', ai: { apiKey: 'test', consent: true, dataScope: { health: true } } })
    await invoke('assets:upsert', {
      name: '工资卡', type: 'savings', amount: 100, meta: { kind: 'savings', bank: '测试银行', savingsType: '活期' }
    })
    const account = store.get().assets[0]
    const propose = async (con: string, action: string, args: Record<string, unknown>) => {
      vi.mocked(net.fetch).mockResolvedValueOnce(response('CONTEAM_ACTION ' + JSON.stringify({ action, args })))
      await send(action, con)
      return store.get().aiAutomation!.proposals.at(-1)!
    }
    const transaction = await propose('economy', 'transaction.add', { date, type: 'expense', category: '餐饮', amount: 30, accountId: account.id })
    expect(store.get().assets[0].amountCNY).toBe(100)
    await invoke('ai:resolve-action', transaction.id, true)
    expect(store.get().assets[0].amountCNY).toBe(70)
    const recipe = await propose('diet', 'diet.recipe', { name: '清蒸鱼', method: '清蒸' })
    await invoke('ai:resolve-action', recipe.id, true)
    expect(store.get().diet.recipes[0]).toMatchObject({ name: '清蒸鱼', method: '清蒸' })
    const metric = await propose('health', 'health.readings', { date, manual: { steps: 4000 } })
    await invoke('ai:resolve-action', metric.id, true)
    expect(store.get().health.days[0]).toMatchObject({ date, manual: { steps: 4000 } })
  })

  it('sends an explicitly selected attachment once and persists only its name separately from the chat text', async () => {
    const { invoke, store, send } = setup()
    await invoke('ai:save-config', { apiKey: 'test', consent: true })
    const dir = await mkdtemp(join(tmpdir(), 'conteam-chat-attachment-'))
    try {
      const file = join(dir, 'notes.txt')
      await writeFile(file, 'Attachment-only note')
      vi.mocked(dialog.showOpenDialog).mockResolvedValueOnce({ canceled: false, filePaths: [file] })
      const selected = await invoke('ai:choose-attachment')
      await send('整理附件', 'plans', { attachment: selected.token })
      let request = JSON.parse(vi.mocked(net.fetch).mock.lastCall![1]!.body as string)
      expect(request.messages.at(-1).content).toContain('Attachment-only note')
      expect(store.get().chat.at(-2)).toMatchObject({ content: '整理附件', attachmentName: 'notes.txt' })
      await expect(invoke('ai:send', '再读附件', 'plans', { attachment: selected.token })).rejects.toThrow('对话附件已失效')
      await send('继续普通聊天', 'plans')
      request = JSON.parse(vi.mocked(net.fetch).mock.lastCall![1]!.body as string)
      expect(JSON.stringify(request.messages)).not.toContain('Attachment-only note')
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
  it('keeps quoted and ambiguous plan commands inert and respects Con data permissions', async () => {
    const { invoke, store, send } = setup()
    await invoke('settings:update', { ai: { apiKey: 'test', consent: true } })
    const planInput = { title: '同名计划', kind: 'daily', startDate: localDateKey(), frequency: { type: 'once' } }
    await invoke('plans:upsert', planInput)
    vi.mocked(net.fetch).mockResolvedValueOnce(response('（计划：同名计划；操作：【完成】）'))
    await send('完成同名计划', 'economy')
    expect(store.get().chat.at(-1)?.content).toContain('无权使用计划数据')
    const fence = String.fromCharCode(96).repeat(3)
    vi.mocked(net.fetch).mockResolvedValueOnce(response(fence + '\n（计划：同名计划；操作：【完成】）\n' + fence))
    await send('举一个格式示例', 'plans')
    expect(store.get().checkins).toEqual([])
    await invoke('plans:upsert', { ...planInput, project: '第二个项目' })
    vi.mocked(net.fetch).mockResolvedValueOnce(response('（计划：同名计划；操作：【完成】）'))
    await send('完成同名计划', 'plans')
    expect(store.get().checkins).toEqual([])
    expect(store.get().chat.at(-1)?.content).toContain('存在同名计划')
  })
  it('updates motion prompts with the switch and plays only an exact configured keyword', async () => {
    const { invoke, send, pet } = setup()
    await invoke('settings:update', { ai: { apiKey: 'test', consent: true } })
    pet.motionCues.mockReturnValue({ keywords: ['庆祝'], prompt: '庆祝好消息' })
    expect((await invoke('ai:preview-context', 'economy')).systemPrompt).toContain('【庆祝】')
    vi.mocked(net.fetch).mockResolvedValueOnce(response('做得很好，今天值得庆祝。\n【其他】\n【庆祝】'))
    await send('我完成了挑战', 'economy')
    expect(pet.playKeywordMotion).toHaveBeenCalledExactlyOnceWith('庆祝')
    pet.motionCues.mockReturnValue(undefined)
    expect((await invoke('pet:chat-preview')).systemPrompt).not.toContain('【庆祝】')
    vi.mocked(net.fetch).mockResolvedValueOnce(response('保持加油。\n【庆祝】'))
    expect((await invoke('pet:chat-send', '加油')).ok).toBe(true)
    expect(pet.playKeywordMotion).toHaveBeenCalledTimes(1)
  })
  it('links a transaction, rejects an overdraft, reverses it and protects the account', async () => {
    const { invoke, store } = setup()
    await invoke('settings:update', { displayCurrency: 'CNY' })
    let state = await invoke('assets:upsert', {
      name: '工资卡',
      type: 'savings',
      amount: 1000,
      meta: { kind: 'savings', bank: '测试银行', savingsType: '活期' }
    })
    const accountId = state.assets[0].id
    state = await invoke('finance:add-transaction', {
      date: '2026-11-29',
      type: 'expense',
      category: '餐饮',
      amount: 60,
      accountId
    })
    expect(state.assets[0].amountCNY).toBe(940)
    expect(state.derived.totalCNY).toBe(940)
    await expect(
      invoke('finance:add-transaction', {
        date: '2026-11-29',
        type: 'expense',
        amount: 2000,
        accountId
      })
    ).rejects.toThrow('余额不足')
    await expect(invoke('assets:remove', accountId)).rejects.toThrow('关联流水')
    expect(store.get().assets[0].amountCNY).toBe(940)
    state = await invoke('finance:delete-transaction', state.transactions[0].id)
    expect(state.assets[0].amountCNY).toBe(1000)
  })
  it('persists diet records and enforces the application lock on diet writes', async () => {
    const { invoke, session } = setup()
    let state = await invoke('diet:save-recipe', {
      name: '清蒸鱼',
      tags: ['荤菜'],
      ingredients: '鱼',
      method: '清蒸',
      notes: '',
      status: 'active'
    })
    state = await invoke('diet:save-recipe', {
      ...state.diet.recipes[0],
      status: 'retired'
    })
    expect(state.diet.revisions.map((item: any) => item.action)).toEqual([
      'create',
      'retire'
    ])
    session.locked = true
    await expect(
      invoke('diet:save-beacon', {
        name: '店',
        address: '地址',
        rating: 5,
        notes: '',
        status: 'active'
      })
    ).rejects.toThrow('锁定')
  })
  it('summarizes exactly after the configured number of successful exchanges', async () => {
    const { invoke, send, store } = setup()
    await invoke('ai:save-config', {
      apiKey: 'dummy',
      consent: true,
      autoDaily: false,
      dataScope: { history: true },
      memory: { enabled: true, summaryEvery: 2 }
    })
    await send('我喜欢少油的菜')
    expect(store.get().aiMemories.diet.summary).toBe('')
    expect(store.get().aiMemories.diet.pending).toHaveLength(2)
    await send('我也希望少盐')
    await vi.waitFor(() =>
      expect(store.get().aiMemories.diet.summary).toBe(summaryReply)
    )
    expect(store.get().aiMemories.diet.pending).toHaveLength(0)
    expect(store.get().chat.every((item) => item.con === 'diet')).toBe(true)
    expect((await invoke('ai:preview-context', 'diet')).systemPrompt).toContain(
      summaryReply
    )
  })
  it('clears memory on permission changes and does not resend incompatible old conversations', async () => {
    const { invoke, send, store } = setup()
    await invoke('ai:save-config', {
      apiKey: 'dummy',
      consent: true,
      dataScope: { history: true },
      memory: { enabled: true, summaryEvery: 2 }
    })
    await send('第一轮')
    await send('第二轮')
    await vi.waitFor(() =>
      expect(store.get().aiMemories.diet.summary).toBe(summaryReply)
    )
    await invoke('ai:save-config', {
      memory: { dataAccess: { diet: { economy: true } } }
    })
    expect(store.get().aiMemories.diet.summary).toBe('')
    expect(store.get().chat).toHaveLength(4)
    expect((await invoke('ai:preview-context', 'diet')).historyCount).toBe(0)
    expect(store.get().chat[0].contextKey).not.toBe(
      chatContextKey(store.get(), 'diet')
    )
    await send('改权限后的新问题')
    expect((await invoke('ai:preview-context', 'diet')).historyCount).toBe(2)
  })
  it('retains the old summary and pending exchanges when the summary service fails', async () => {
    const { invoke, send, store } = setup()
    await invoke('ai:save-config', {
      apiKey: 'dummy',
      consent: true,
      dataScope: { history: true },
      memory: { enabled: true, summaryEvery: 2 }
    })
    vi.mocked(net.fetch).mockImplementation(async (_url, init) => {
      const request = JSON.parse(init?.body as string)
      if (request.messages[0]?.content.includes('记忆整理器'))
        throw new Error('模拟总结接口故障')
      return response(
        '这是完整的模拟回复，用于验证总结接口失败后仍保留会话与待总结问答。'
      )
    })
    await store.mutate((draft) => {
      draft.aiMemories.diet.summary = '旧摘要'
    })
    await send('第一轮')
    await send('第二轮')
    await vi.waitFor(() =>
      expect(store.get().aiMemories.diet.lastError).toContain(
        '模拟总结接口故障'
      )
    )
    expect(store.get().aiMemories.diet.summary).toBe('旧摘要')
    expect(store.get().aiMemories.diet.pending).toHaveLength(4)
  })
  it('does not restore a memory cleared while summarization is in flight', async () => {
    const { invoke, send, store } = setup()
    await invoke('ai:save-config', {
      apiKey: 'dummy',
      consent: true,
      dataScope: { history: true },
      memory: { enabled: true, summaryEvery: 2 }
    })
    let finish!: (value: Response) => void
    vi.mocked(net.fetch).mockImplementation(async (_url, init) => {
      const request = JSON.parse(init?.body as string)
      if (request.messages[0]?.content.includes('记忆整理器'))
        return await new Promise<Response>((resolve) => {
          finish = resolve
        })
      return response(
        '这是完整的模拟回复，验证用户清除记忆后迟到的总结结果不会写回。'
      )
    })
    await send('第一轮')
    await send('第二轮')
    await vi.waitFor(() => expect(finish).toBeTypeOf('function'))
    await invoke('ai:clear-memory', 'diet')
    finish(response(summaryReply))
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(store.get().aiMemories.diet).toEqual({ summary: '', pending: [] })
  })
})

describe('V1.4.7 transaction dates and health integrations', () => {
  it('attributes a backdated linked expense to the selected day and reverses it on deletion', async () => {
    const { store, invoke } = setup()
    const today = localDateKey(), yesterday = addDays(today, -1), before = addDays(today, -2)
    await store.mutate((draft) => {
      draft.settings.displayCurrency = 'CNY'
      draft.assets.push({ id: 'bank', name: 'Bank', type: 'savings', amountCNY: 1000,
        updatedAt: new Date().toISOString(), meta: { kind: 'savings', bank: 'Bank', savingsType: '活期' } })
      draft.snapshots.push({ date: before, totalCNY: 1000, byTypeCNY: { savings: 1000, realestate: 0, investment: 0 }, byAssetCNY: { bank: 1000 }, createdAt: `${before}T12:00:00Z` })
    })
    const saved = await invoke('finance:add-transaction', { date: yesterday, type: 'expense', category: '餐饮', amount: 30, accountId: 'bank' })
    expect(saved.transactions[0].date).toBe(yesterday)
    expect(saved.snapshots.map((snapshot: any) => [snapshot.date, snapshot.totalCNY])).toEqual([[before, 1000], [yesterday, 970], [today, 970]])
    expect(saved.derived.today.expenseCNY).toBe(0)
    expect(saved.derived.delta.changeCNY).toBe(0)
    const next = await invoke('finance:delete-transaction', saved.transactions[0].id)
    expect(next.derived.totalCNY).toBe(1000)
    expect(next.snapshots.map((snapshot: any) => snapshot.totalCNY)).toEqual([1000, 1000])
    expect(next.derived.delta.changeCNY).toBe(0)
  })

  it('syncs HTTPS readings without exposing credentials, preserves manual overrides, and clears just device data', async () => {
    const { store, invoke } = setup()
    const date = localDateKey()
    await expect(invoke('health:configure-wearable', { endpoint: 'http://health.invalid', enabled: true })).rejects.toThrow('HTTPS')
    const configured = await invoke('health:configure-wearable', {
      endpoint: 'https://health.example.test', enabled: true, token: 'fixture-access-token'
    })
    expect(configured.settings.wearable).toMatchObject({ enabled: true, hasToken: true })
    expect(configured.settings.wearable).not.toHaveProperty('tokenEnc')
    expect(store.getSettings().wearable.tokenEnc).toMatch(/^enc:/)
    const fetcher = vi.fn(async () => Response.json({ source: 'fixture', date, steps: 5210, spo2: null, hrv_ms: { value: 60, method: 'RMSSD' }, sleep_minutes: 0 }))
    vi.stubGlobal('fetch', fetcher)
    await invoke('health:save-readings', { date, manual: { steps: 123 } })
    await invoke('health:sync-wearable', date)
    await invoke('health:sync-wearable', date)
    const [request, options] = (fetcher.mock.calls as unknown as Array<[URL, RequestInit]>)[0]
    expect(request.href).toBe(`https://health.example.test/api/v1/health/daily?date=${date}`)
    expect(new Headers(options.headers).get('Authorization')).toBe('Bearer fixture-access-token')
    expect(store.get().health.days).toHaveLength(1)
    expect(healthValues(store.get().health.days[0])).toEqual({ steps: 123, hrv_ms: 60, sleep_minutes: 0 })
    await invoke('health:save-readings', { date, manual: { steps: null } })
    expect(healthValues(store.get().health.days[0]).steps).toBe(5210)
    await invoke('health:save-readings', { date, manual: { steps: 0 } })
    await invoke('health:clear-device-data')
    expect(healthValues(store.get().health.days[0])).toEqual({ steps: 0 })
    expect(store.getSettings().wearable.enabled).toBe(false)
    expect(store.getSettings().wearable).not.toHaveProperty('tokenEnc')
    await invoke('auth:lock')
    expect(await invoke('state:get')).toBeNull()
    await expect(invoke('health:save-readings', { date, manual: { steps: 123 } })).rejects.toThrow('已锁定')
  })

  it('links a completed exam to its record, masks import identifiers, and sends exam data only after consent', async () => {
    const { store, invoke } = setup()
    const date = localDateKey()
    const created = await invoke('plans:upsert', { title: '年度体检', kind: 'daily', startDate: date, frequency: { type: 'once' } })
    const planId = created.plans[0].id
    await invoke('plans:toggle-checkin', planId, date, true)
    await invoke('plans:toggle-checkin', planId, date, true)
    expect(store.get().notifications.filter(({ kind }) => kind === 'health')).toHaveLength(1)
    expect(pendingHealthPlans(store.get(), date)).toMatchObject([{ planId, date, kind: 'exam' }])
    const directory = await mkdtemp(join(tmpdir(), 'conteam-exam-test-'))
    try {
      const file = join(directory, 'exam.txt')
      await writeFile(file, '姓名：测试姓名\n指标示例 12 units', 'utf8')
      vi.mocked(dialog.showOpenDialog).mockResolvedValueOnce({ canceled: false, filePaths: [file] })
      const imported = await invoke('health:import-exam')
      expect(imported.text).not.toContain('测试姓名')
      const saved = await invoke('health:save-record', { kind: 'exam', title: '年度检查', date, notes: imported.text,
        sourceFile: imported.name, plan: { planId, date } })
      const id = saved.health.records[0].id
      expect(saved.notifications[0]).toMatchObject({ kind: 'health', page: 'health', read: true })
      expect(pendingHealthPlans(store.get(), date)).toEqual([])
      await expect(invoke('health:analyze-exam', id)).rejects.toThrow('授权')
      expect(net.fetch).not.toHaveBeenCalled()
      await invoke('settings:update', { ai: { apiKey: 'fixture-ai-key', consent: true, dataScope: { health: true } } })
      const preview = await invoke('ai:preview-context', 'health')
      expect(preview.systemPrompt).toContain('指标示例 12 units')
      expect((await invoke('ai:preview-context', 'economy')).systemPrompt).not.toContain('指标示例 12 units')
      vi.mocked(net.fetch).mockResolvedValueOnce(response('报告列出一项示例指标。可向医生确认该指标的参考区间。'))
      const analyzed = await invoke('health:analyze-exam', id)
      expect(analyzed.health.records[0].analysis.text).toContain('参考区间')
      const request = vi.mocked(net.fetch).mock.lastCall?.[1]
      expect(String(request?.body)).toContain('指标示例 12 units')
      expect(String(request?.body)).not.toContain('测试姓名')
      expect(sanitizeStateForBackup(store.get()).health.records[0].analysis).toBeDefined()
    } finally {
      await rm(directory, { recursive: true, force: true })
    }
  })

  it('uses Oura PKCE, rotates tokens, normalizes daily fields and keeps credentials out of backups', async () => {
    const { store, invoke } = setup()
    const date = localDateKey()
    const callback = 'https://example.test/conteam/oura'
    const requests: Array<{ url: URL; body?: URLSearchParams; authorization: string | null }> = []
    vi.stubGlobal('fetch', vi.fn(async (value: URL | string, init?: RequestInit) => {
      const url = new URL(value)
      const body = init?.body instanceof URLSearchParams ? init.body : undefined
      requests.push({ url, body, authorization: new Headers(init?.headers).get('Authorization') })
      if (url.pathname === '/oauth/token') {
        return Response.json(body?.get('grant_type') === 'refresh_token'
          ? { access_token: 'second-access', refresh_token: 'second-refresh', expires_in: 3600 }
          : { access_token: 'first-access', refresh_token: 'first-refresh', expires_in: 3 })
      }
      if (url.pathname.endsWith('/sleep')) return Response.json({ data: [{ day: date,
        lowest_heart_rate: 55, total_sleep_duration: 27_000, average_hrv: 61, average_breath: 14 }] })
      if (url.pathname.endsWith('/daily_activity')) return Response.json({ data: [{ day: date, steps: 7654, medium_activity_time: 900, high_activity_time: 600 }] })
      if (url.pathname.endsWith('/heartrate')) return Response.json({ data: [{ timestamp: new Date(`${date}T12:00:00`).toISOString(), bpm: 73 }] })
      if (url.pathname.endsWith('/daily_spo2')) return new Response(null, { status: 403 })
      return new Response(null, { status: 200 })
    }))
    await invoke('health:configure-wearable', {
      source: 'oura', endpoint: '', enabled: false,
      oura: { clientId: 'fixture-client', clientSecret: 'fixture-secret', redirectUri: callback }
    })
    expect(await invoke('health:connect-oura')).toEqual({ callback: 'paste' })
    const auth = new URL(vi.mocked(shell.openExternal).mock.lastCall![0])
    expect(auth.host).toBe('cloud.ouraring.com')
    const state = auth.searchParams.get('state')!
    const challenge = auth.searchParams.get('code_challenge')
    expect(auth.searchParams.get('code_challenge_method')).toBe('S256')
    await expect(invoke('health:finish-oura', `${callback}?code=test&state=wrong`)).rejects.toThrow('无效')
    expect(requests).toHaveLength(0)
    const connected = await invoke('health:finish-oura', `${callback}?code=test&state=${state}`)
    expect(connected.settings.wearable.oura).toMatchObject({ connected: true, hasSecret: true })
    expect(connected.settings.wearable.oura).not.toHaveProperty('tokensEnc')
    expect(createHash('sha256').update(requests[0].body!.get('code_verifier')!).digest('base64url')).toBe(challenge)
    const synced = await invoke('health:sync-wearable', date)
    expect(synced.updated).toBe(1)
    expect(requests[1].body?.get('refresh_token')).toBe('first-refresh')
    expect(requests.filter(({ url }) => url.pathname.startsWith('/v2/')).every(({ authorization }) => authorization === 'Bearer second-access')).toBe(true)
    expect(healthValues(store.get().health.days[0])).toEqual({ heart_rate: 73, resting_heart_rate: 55, hrv_ms: 61,
      sleep_minutes: 450, respiratory_rate: 14, steps: 7654, active_minutes: 25 })
    const backup = sanitizeStateForBackup(store.get())
    expect(backup.settings.wearable.enabled).toBe(false)
    expect(backup.settings.wearable.oura).not.toHaveProperty('clientSecretEnc')
    expect(backup.settings.wearable.oura).not.toHaveProperty('tokensEnc')
    const disconnected = await invoke('health:disconnect-oura')
    expect(disconnected.revoked).toBe(true)
    expect(disconnected.state.settings.wearable.oura.connected).toBe(false)
    expect(disconnected.state.health.days).toHaveLength(1)
  })
})


describe('symptom tracking through real IPC', () => {
  it('saves a timeline, exports the case duration, and sends only the authorized selected case', async () => {
    const { invoke, send, store } = setup()
    const today = localDateKey()
    const start = addDays(today, -4)
    const resolvedOn = addDays(today, -1)
    const input = { kind: 'symptom', title: 'Focused case', date: start, notes: 'Recorded onset', resolvedOn }
    const saved = await invoke('health:save-record', input)
    const id = saved.health.records[0].id
    await invoke('health:save-record', { kind: 'symptom', title: 'Unrelated case', date: today, notes: 'UNRELATED_HEALTH' })
    await invoke('health:save-symptom-entry', id, { kind: 'status', description: 'Current condition', date: resolvedOn })
    const next = await invoke('health:save-symptom-entry', id, {
      kind: 'treatment', title: 'Past visit', date: start, method: 'visit', description: 'Reported symptoms', details: 'Treatment details'
    })
    expect(next.health.records[0].timeline.map((entry: { kind: string }) => entry.kind)).toEqual(['treatment', 'status'])
    const edited = await invoke('health:save-record', { ...input, id, notes: 'Updated onset' })
    expect(edited.health.records[0].timeline).toHaveLength(2)
    const dir = await mkdtemp(join(tmpdir(), 'conteam-health-statistics-'))
    const file = join(dir, 'case.csv')
    try {
      vi.mocked(dialog.showSaveDialog).mockResolvedValueOnce({ canceled: false, filePath: file })
      expect(await invoke('health:export-symptom', id)).toBe(true)
      const csv = await readFile(file, 'utf8')
      expect(csv).toContain('"Focused case","' + start + '","' + resolvedOn + '","4"')
      expect(csv).toContain('"Past visit","Reported symptoms","就医","Treatment details"')
      expect(csv).toContain('"状况更新","Current condition"')
    } finally {
      await rm(file, { force: true })
      await rmdir(dir)
    }
    await invoke('ai:save-config', { apiKey: 'test', consent: true })
    expect((await invoke('ai:send', 'Review this case', 'health', { healthRecordId: id })).error).toContain('授权')
    await invoke('ai:save-config', { dataScope: { health: true } })
    vi.mocked(net.fetch).mockResolvedValueOnce(response('The timeline was reviewed'))
    await send('Review this case', 'health', { healthRecordId: id, webSearch: false })
    const body = vi.mocked(net.fetch).mock.calls.at(-1)![1]!.body as string
    expect(body).toContain('Treatment details')
    expect(body).toContain('Current condition')
    expect(body).not.toContain('UNRELATED_HEALTH')
    expect(body).not.toContain('Unrelated case')
    expect(store.get().chat.at(-1)).toMatchObject({ healthRecordId: id })
  })

  it('upgrades the coverage privacy scope to two independently saved choices', async () => {
    const { invoke, store } = setup()
    await store.mutate((draft) => {
      draft.settings.privacyHidden = { hideHealth: ['health:record:coverage'] }
      draft.health.records = [{ id: 'coverage', kind: 'coverage', title: 'Policy', date: localDateKey(),
        notes: 'Terms', coverageType: 'commercial', updatedAt: '' }]
    })
    await store.replaceAll(store.get())
    expect(store.get().settings.privacyHidden?.hideHealth).toEqual(['health:record:coverage:title', 'health:record:coverage:content'])
    await invoke('privacy:set-scope', 'hideHealth', 'health:record:coverage:title', false)
    expect(store.get().settings.privacyHidden?.hideHealth).toEqual(['health:record:coverage:content'])
  })
})

describe('V1.4.1 plan and platform workflows', () => {
  const today = localDateKey()
  const planInput = () => ({ kind: 'daily', title: '项目初稿', startDate: today, frequency: { type: 'daily' }, priority: 'normal', project: '写作' })
  const create = async (invoke: ReturnType<typeof setup>['invoke']) => {
    const state = await invoke('plans:upsert', planInput())
    return state.plans[0].id as string
  }
  const recordInput = (store: StoreService, planId: string, mode: 'advance' | 'complete' | 'edit', text?: string) => {
    const record = store.get().checkins.find((item) => item.planId === planId && item.date === today)
    return { planId, date: today, mode, expectedUpdatedAt: record?.updatedAt, progress: (record?.progress || []).map(({ id, text }) => ({ id, text })), note: record?.note || '', newProgress: text }
  }

  it('requires an explicit frequency and never silently creates a daily plan', async () => {
    const { invoke, store } = setup()
    for (const frequency of [undefined, {}, { type: '' }]) {
      await expect(invoke('plans:upsert', { ...planInput(), frequency })).rejects.toThrow('请选择执行频次')
    }
    expect(store.get().plans).toHaveLength(0)
  })

  it('edits an existing daily plan and reassigns or clears its project without creating a duplicate', async () => {
    const { invoke, store } = setup()
    const id = await create(invoke)
    const createdAt = store.get().plans[0].createdAt
    await invoke('plans:upsert', { ...planInput(), id, title: '修正后的计划', startDate: addDays(today, 1), frequency: { type: 'once' }, project: '学习' })
    expect(store.get().plans).toHaveLength(1)
    expect(store.get().plans[0]).toMatchObject({ id, title: '修正后的计划', project: '学习', createdAt, frequency: { type: 'once' } })
    await invoke('plans:upsert', { ...planInput(), id, project: '' })
    expect(store.get().plans[0].project).toBeUndefined()
    await expect(invoke('plans:upsert', { ...planInput(), id: 'deleted' })).rejects.toThrow('已被删除')
    expect(store.get().plans).toHaveLength(1)
  })

  it('records repeated advances, completes once, edits the entire summary and preserves work after undo', async () => {
    const { invoke, store } = setup()
    const id = await create(invoke)
    await invoke('plans:save-record', recordInput(store, id, 'advance', '完成提纲'))
    await invoke('plans:save-record', recordInput(store, id, 'advance', '完成第一稿'))
    expect(store.get().checkins[0].done).toBe(false)
    expect(buildPlanSummary(store.get().plans, store.get().checkins, today).todayDone).toBe(0)
    await invoke('plans:save-record', { ...recordInput(store, id, 'complete'), note: '核对后交付' })
    const completedAt = store.get().checkins[0].completedAt
    expect(buildPlanSummary(store.get().plans, store.get().checkins, today).todayDone).toBe(1)
    expect(completionSummary(store.get().checkins[0])).toBe('推进1：完成提纲\n推进2：完成第一稿\n完成总结：核对后交付')
    const edit = recordInput(store, id, 'edit')
    edit.progress[0].text = '完成修订后的提纲'
    await invoke('plans:save-record', { ...edit, note: '已交付', newProgress: '补齐附录' })
    expect(store.get().checkins[0].progress).toHaveLength(3)
    expect(store.get().checkins[0].completedAt).toBe(completedAt)
    expect(completionSummary(store.get().checkins[0])).toContain('推进1：完成修订后的提纲')
    await invoke('plans:update-occurrence', { planId: id, date: today, status: 'pending' })
    expect(store.get().checkins[0].progress).toHaveLength(3)
    expect(store.get().checkins[0].done).toBe(false)
    await invoke('plans:save-record', recordInput(store, id, 'advance', '重新检查'))
    expect(store.get().checkins[0].progress).toHaveLength(4)
  })

  it('keeps each recurring occurrence separate and retains history after editing the schedule', async () => {
    const { invoke, store } = setup()
    const id = await create(invoke)
    await invoke('plans:save-record', recordInput(store, id, 'advance', '今日推进'))
    const checkinId = store.get().checkins[0].id
    await invoke('plans:upsert', { ...planInput(), id, startDate: addDays(today, 1), frequency: { type: 'once' } })
    await invoke('plans:save-record', { ...recordInput(store, id, 'edit'), note: '修正频次前的工作' })
    expect(store.get().checkins[0].id).toBe(checkinId)
    expect(completionSummary(store.get().checkins[0])).toContain('今日推进')
    await expect(invoke('plans:save-record', { ...recordInput(store, id, 'advance', '未来推进'), date: addDays(today, 1), expectedUpdatedAt: undefined, progress: [] })).rejects.toThrow('未来计划')
  })

  it('rejects stale editors instead of overwriting a newer progress entry', async () => {
    const { invoke, store } = setup()
    const id = await create(invoke)
    const first = recordInput(store, id, 'advance', '第一份提交')
    const second = recordInput(store, id, 'advance', '过期提交')
    const results = await Promise.allSettled([invoke('plans:save-record', first), invoke('plans:save-record', second)])
    expect(results.map((item) => item.status)).toEqual(['fulfilled', 'rejected'])
    expect(store.get().checkins[0].progress?.map((item) => item.text)).toEqual(['第一份提交'])
  })

  it('preserves progress and postponement reasons across completion, backup and schema migration', async () => {
    const { invoke, store } = setup()
    const id = await create(invoke)
    await invoke('plans:save-record', recordInput(store, id, 'advance', '完成第一步'))
    await invoke('plans:update-occurrence', { planId: id, date: today, status: 'postponed', postponedTo: addDays(today, 1), reason: '等待资料' })
    await invoke('plans:save-record', { ...recordInput(store, id, 'complete'), note: '已收齐资料' })
    const backup = sanitizeStateForBackup(store.get())
    const migrated = migratePersistedData({ ...backup, schemaVersion: 3 })
    expect(migrated.data.checkins?.[0]).toMatchObject({ done: true, reason: '等待资料', note: '已收齐资料' })
    expect(migrated.data.checkins?.[0].progress?.[0].text).toBe('完成第一步')
    expect(migrated.data.plans?.[0].project).toBe('写作')
    await invoke('plans:update-occurrence', { planId: id, date: today, status: 'pending' })
    expect(migratePersistedData({ ...store.get(), schemaVersion: 4 }).data.checkins?.[0].progress).toHaveLength(1)
  })

  it('rejects empty advances, forged entries and changes to a finished occurrence', async () => {
    const { invoke, store } = setup()
    const id = await create(invoke)
    await expect(invoke('plans:save-record', recordInput(store, id, 'advance', ' '))).rejects.toThrow('推进情况')
    await invoke('plans:save-record', recordInput(store, id, 'advance', '第一步'))
    await expect(invoke('plans:save-record', { ...recordInput(store, id, 'edit'), progress: [{ id: 'forged', text: '替换' }] })).rejects.toThrow('已变化')
    await invoke('plans:save-record', recordInput(store, id, 'complete'))
    await expect(invoke('plans:save-record', recordInput(store, id, 'advance', '不应追加'))).rejects.toThrow('已结束')
  })

  const assetInput = (platformUrl?: string) => ({ type: 'investment', name: '测试基金', amount: 100, meta: { kind: 'investment', market: 'of', code: '000001', name: '测试基金', manualAmount: 100, platformName: '基金平台', platformUrl } })

  it('stores and edits a web link, opens only after a click, and allows removing it', async () => {
    const { invoke, store } = setup()
    let state = await invoke('assets:upsert', assetInput('https://example.com/fund?id=1'))
    const id = state.assets[0].id
    expect(state.assets[0].meta.platformName).toBe('基金平台')
    expect(shell.openExternal).not.toHaveBeenCalled()
    await invoke('assets:open-platform', id)
    expect(shell.openExternal).toHaveBeenCalledWith('https://example.com/fund?id=1')
    state = await invoke('assets:upsert', { ...assetInput('https://example.com/new'), id })
    expect(state.assets).toHaveLength(1)
    expect(sanitizeStateForBackup(store.get()).assets[0].meta).toMatchObject({ platformUrl: 'https://example.com/new' })
    await invoke('assets:upsert', { ...assetInput(''), id })
    await expect(invoke('assets:open-platform', id)).rejects.toThrow('填写平台')
  })

  it('validates web URLs again at opening, including values imported from backups', async () => {
    const { invoke, store } = setup()
    for (const url of ['javascript:alert(1)', 'file:///C:/Windows/notepad.exe', 'data:text/html,test', 'alipay://test', 'https://user:password@example.com', 'example.com']) {
      await expect(invoke('assets:upsert', assetInput(url))).rejects.toThrow()
      await store.mutate((draft) => { draft.assets = [{ id: 'bad-link', name: '导入的资产', type: 'investment', amountCNY: 0, updatedAt: '', meta: { kind: 'investment', market: 'of', code: '000001', name: '基金', nativeCurrency: 'CNY', platformUrl: url } }] })
      await expect(invoke('assets:open-platform', 'bad-link')).rejects.toThrow()
    }
    expect(shell.openExternal).not.toHaveBeenCalled()
  })

  it('blocks writes and external opening while locked', async () => {
    const { invoke, session, store } = setup()
    const id = await create(invoke)
    session.locked = true
    await expect(invoke('plans:upsert', planInput())).rejects.toThrow('锁定')
    await expect(invoke('plans:save-record', recordInput(store, id, 'advance', '测试'))).rejects.toThrow('锁定')
    await expect(invoke('assets:open-platform', 'any')).rejects.toThrow('锁定')
  })
})

describe('V1.4.2 language settings through real IPC', () => {
  it('persists supported preferences, exposes only the language before login, and preserves business data', async () => {
    const { invoke, store, session } = setup()
    await invoke('plans:upsert', { kind: 'daily', title: '用户原文', project: '原文项目', startDate: '2026-12-01', frequency: { type: 'once' } })
    const plans = structuredClone(store.get().plans)
    for (const language of ['en-US', 'en-GB', 'zh-TW', 'zh-CN']) {
      const result = await invoke('settings:update', { language })
      expect(result.settings.language).toBe(language)
      expect(store.get().settings.language).toBe(language)
      expect(store.get().plans).toEqual(plans)
      expect(sanitizeStateForBackup(store.get()).settings.language).toBe(language)
    }
    await expect(invoke('settings:update', { language: 'invalid-language' })).rejects.toThrow()
    expect(store.get().settings.language).toBe('zh-CN')
    session.username = null as any
    expect(await invoke('app:language')).toBe('zh-CN')
    await expect(invoke('settings:update', { language: 'en-US' })).rejects.toThrow()
  })
})

describe('V1.4.3 custom categories through real IPC', () => {
  it('saves user category names and custom savings types verbatim across language, backup and reload', async () => {
    const { invoke, store } = setup()
    await invoke('settings:update', { language: 'en-US' })
    const result = await invoke('assets:upsert', { name: 'Account', type: 'savings', amount: 1000, meta: { kind: 'savings', bank: 'Custom Bank', savingsType: '项目保障金', annualRate: 0.5 } })
    const account = result.assets[0]
    await invoke('finance:add-transaction', { type: 'expense', date: localDateKey(), category: ' 学习材料 ', amount: 5, accountId: account.id })
    await invoke('finance:add-transaction', { type: 'income', date: localDateKey(), category: '学习材料', amount: 10, accountId: account.id })
    expect(store.get().transactions.map((tx) => tx.category)).toEqual(['学习材料', '学习材料'])
    expect(store.get().assets[0].meta).toMatchObject({ savingsType: '项目保障金' })
    const restored = new StoreService()
    await restored.replaceAll(sanitizeStateForBackup(store.get()) as any)
    expect(restored.get().transactions).toEqual(store.get().transactions)
    expect(restored.get().assets[0].meta).toMatchObject({ savingsType: '项目保障金' })
    const before = structuredClone(store.get())
    await expect(invoke('finance:add-transaction', { type: 'expense', date: localDateKey(), category: 'x'.repeat(31), amount: 5 })).rejects.toThrow('30')
    expect(store.get()).toEqual(before)
  })
})


describe('V1.4.4 companion IPC and persistence', () => {
  it('validates and saves names, persona and opt-in atomically', async () => {
    const { invoke, store } = setup()
    await invoke('pet:update', { name: '  Mimi  ', systemPrompt: 'Be friendly.', shareContext: true })
    expect(store.get().settings.pet).toMatchObject({ name: 'Mimi', systemPrompt: 'Be friendly.', shareContext: true })
    const previous = structuredClone(store.get())
    for (const update of [{ name: 'x'.repeat(25) }, { systemPrompt: 'x'.repeat(4001) }, { shareContext: 'false' }, { name: 'a\nb' }]) await expect(invoke('pet:update', update)).rejects.toThrow()
    expect(store.get()).toEqual(previous)
  })
  it('delegates edge image selection, preview and settings to the pet manager', async () => {
    const { invoke, pet } = setup()
    vi.mocked(pet.chooseEdgeImage).mockResolvedValue({ ok: true, imageUrl: 'data:image/png;base64,AA==' })
    vi.mocked(pet.edgePreview).mockResolvedValue({ ok: false })
    vi.mocked(pet.updateEdge).mockResolvedValue(undefined)
    vi.mocked(pet.installSamples).mockResolvedValue(undefined)
    expect(await invoke('pet:choose-edge-image', 'horizontal')).toEqual({
      ok: true,
      imageUrl: 'data:image/png;base64,AA=='
    })
    expect(await invoke('pet:edge-preview', 'vertical')).toEqual({ ok: false })
    expect(await invoke('pet:update-edge', { kind: 'enabled', enabled: true })).toBeTruthy()
    expect(pet.chooseEdgeImage).toHaveBeenCalledWith('horizontal')
    expect(pet.edgePreview).toHaveBeenCalledWith('vertical')
    expect(pet.updateEdge).toHaveBeenCalledWith({ kind: 'enabled', enabled: true })
    expect(await invoke('pet:install-samples')).toBeTruthy()
    expect(pet.installSamples).toHaveBeenCalledTimes(1)
  })
  it('stores pet replies separately and includes them in backup/restore without exposing the API key', async () => {
    const { invoke, store } = setup()
    store.get().settings.ai.apiKeyEnc = 'enc'; store.get().settings.ai.consentAt = 'yes'
    vi.mocked(net.fetch).mockResolvedValue(response('A friendly pet answer.'))
    expect(await invoke('pet:chat-send', 'Hello')).toEqual({ ok: true })
    expect(store.get().petChat.map((message) => message.role)).toEqual(['user', 'assistant'])
    expect(store.get().chat).toEqual([])
    const backup = sanitizeStateForBackup(store.get()), restored = new StoreService()
    expect(backup.settings.ai.apiKeyEnc).toBeUndefined(); await restored.replaceAll(backup)
    expect(restored.get().petChat).toEqual(store.get().petChat)
    await invoke('pet:chat-clear'); expect(store.get().petChat).toEqual([])
  })
  it('stops a pending pet request on app lock and rejects locked pet operations', async () => {
    const { invoke, store } = setup()
    store.get().settings.ai.apiKeyEnc = 'enc'; store.get().settings.ai.consentAt = 'yes'
    let finish!: (value: Response) => void
    vi.mocked(net.fetch).mockImplementationOnce(() => new Promise((resolve) => { finish = resolve }))
    const pending = invoke('pet:chat-send', 'Wait')
    await vi.waitFor(() => expect(finish).toBeTypeOf('function'))
    await invoke('auth:lock'); finish(response('Late pet answer'))
    expect((await pending).ok).toBe(false); expect(store.get().petChat).toEqual([])
    await expect(invoke('pet:chat-preview')).rejects.toThrow()
    await expect(invoke('pet:update', { name: 'Changed' })).rejects.toThrow()
  })
})
