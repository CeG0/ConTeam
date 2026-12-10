import { afterEach, describe, expect, it, vi } from 'vitest'
vi.mock('../src/main/security', () => ({ decryptSecret: () => '', maskSecret: () => '' }))
import { PetChatService } from '../src/main/petChatService'
import { buildDerived } from '../src/main/portfolio'
import { testState } from './fixtures'
import { setLanguage } from '../src/shared/i18n'
import { petName, petSettingText, normalizePetChat, PET_REPLY_LIMIT } from '../src/shared/petChat'
import type { AppState, Settings } from '../src/shared/types'
import type { AiMessage } from '../src/shared/prompts'
function setup() {
  let state = testState(),
    unlocked = true,
    fail = false
  state.settings.ai.apiKeyEnc = 'enc:test'
  state.settings.ai.consentAt = '2026-12-03T00:00:00Z'
  state.settings.pet.name = 'Mimi'
  state.settings.pet.systemPrompt = 'Be patient and call me friend.'
  state.assets.push({
    id: 'a',
    type: 'savings',
    name: 'SECRET_ASSET',
    amountCNY: 12345,
    updatedAt: '',
    meta: { kind: 'savings', bank: 'Bank', savingsType: '活期' }
  })
  state.chat.push({ id: 'c', role: 'user', content: 'SECRET_CON_CHAT', createdAt: '' })
  state.aiMemories.economy.summary = 'SECRET_MEMORY'
  state.plans.push({
    id: 'p',
    title: 'AUTHORIZED_PLAN',
    kind: 'daily',
    startDate: '2026-12-03',
    frequency: { type: 'daily' },
    createdAt: '',
    archived: false
  })
  const display = vi.fn(),
    complete = vi.fn(
      async (_settings: Settings, _messages: AiMessage[], _options?: unknown) => 'Nice to see you.'
    )
  const service = new PetChatService({
    getState: () => state,
    mutate: async (fn) => {
      const draft = structuredClone(state)
      fn(draft)
      if (fail) throw new Error('disk full')
      state = draft
    },
    isUnlocked: () => unlocked,
    ai: { complete },
    display,
    context: () => ({
      date: '2026-12-03',
      username: 'User',
      settings: state.settings as any,
      derived: buildDerived(state, new Date('2026-12-03T12:00:00')),
      assets: state.assets,
      transactions: state.transactions,
      snapshots: state.snapshots,
      plans: state.plans,
      checkins: state.checkins,
      diet: state.diet
    })
  })
  return {
    service,
    display,
    complete,
    get state() {
      return state
    },
    lock: () => {
      unlocked = false
    },
    fail: () => {
      fail = true
    }
  }
}
afterEach(() => setLanguage('zh-CN'))
describe('desktop companion conversations', () => {
  it('sends the saved persona and name without business data or other Con chats by default', async () => {
    const h = setup(),
      previous = structuredClone(h.state)
    expect(await h.service.send('Hello')).toEqual({ ok: true })
    const messages = h.complete.mock.calls[0][1] as any
    expect(messages[0].content).toContain('Mimi')
    expect(messages[0].content).toContain('Be patient')
    expect(JSON.stringify(messages)).not.toMatch(
      /SECRET_ASSET|12345|SECRET_CON_CHAT|SECRET_MEMORY|AUTHORIZED_PLAN/
    )
    expect(h.state.petChat.map((m) => m.role)).toEqual(['user', 'assistant'])
    expect({ ...h.state, petChat: [] }).toEqual(previous)
    expect(h.service.preview().scope.transactions).toBe(false)
  })
  it('shares only the current Con authorized projection after an explicit opt-in', async () => {
    const h = setup()
    h.state.settings.pet.shareContext = true
    h.state.settings.pet.mode = 'plan'
    await h.service.send('Next step?')
    const content = JSON.stringify(h.complete.mock.calls[0][1])
    expect(content).toContain('AUTHORIZED_PLAN')
    expect(content).not.toMatch(/SECRET_ASSET|SECRET_CON_CHAT|SECRET_MEMORY/)
  })
  it('uses compatible pet history only and honors the global history switch', async () => {
    const h = setup()
    h.state.settings.ai.dataScope.history = true
    await h.service.send('First')
    await h.service.send('Second')
    expect((h.complete.mock.calls[1][1] as any[]).map((m) => m.role)).toEqual([
      'system',
      'user',
      'assistant',
      'user'
    ])
    h.state.settings.ai.dataScope.history = false
    await h.service.send('Third')
    expect(h.complete.mock.calls[2][1]).toHaveLength(2)
    h.state.settings.pet.systemPrompt = 'A changed persona'
    h.state.settings.ai.dataScope.history = true
    await h.service.send('Fourth')
    expect(h.complete.mock.calls[3][1]).toHaveLength(2)
  })
  it('does not resend sensitive pet history after its data-sharing permission is revoked', async () => {
    const h = setup()
    h.state.settings.pet.shareContext = true
    h.state.settings.ai.dataScope.history = true
    h.complete.mockResolvedValueOnce('SECRET_OLD_FINANCE_ANSWER')
    await h.service.send('Asset question')
    h.state.settings.pet.shareContext = false
    await h.service.send('Just chat')
    const messages = JSON.stringify(h.complete.mock.calls[1][1])
    expect(messages).not.toMatch(/SECRET_ASSET|SECRET_OLD_FINANCE_ANSWER/)
  })
  it('keeps the default companion conversation independent of the finance/plan display mode', async () => {
    const h = setup()
    h.state.settings.ai.dataScope.history = true
    await h.service.send('First')
    h.state.settings.pet.mode = 'plan'
    await h.service.send('Second')
    expect(h.complete.mock.calls[1][1]).toHaveLength(4)
  })
  it('rejects missing configuration, missing consent, and invalid messages before calling AI', async () => {
    const h = setup()
    h.state.settings.ai.apiKeyEnc = undefined
    expect((await h.service.send('Hi')).ok).toBe(false)
    h.state.settings.ai.apiKeyEnc = 'enc'
    h.state.settings.ai.consentAt = undefined
    expect((await h.service.send('Hi')).ok).toBe(false)
    h.state.settings.ai.consentAt = 'yes'
    for (const text of ['', {}, 'x'.repeat(1001)])
      expect((await h.service.send(text)).ok).toBe(false)
    expect(h.complete).not.toHaveBeenCalled()
    expect(h.state.petChat).toEqual([])
  })
  it('stops an ignored-signal late reply from appending data after cancellation', async () => {
    const h = setup()
    let finish!: (v: string) => void
    h.complete.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve
        })
    )
    const pending = h.service.send('Wait')
    h.service.cancel(true)
    finish('Late reply')
    expect((await pending).ok).toBe(false)
    expect(h.state.petChat).toEqual([])
    expect(h.display.mock.calls.at(-1)?.[0]).toBe('已停止生成')
  })
  it('does not overwrite the busy bubble on a second concurrent send', async () => {
    const h = setup()
    let finish!: (v: string) => void
    h.complete.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve
        })
    )
    const pending = h.service.send('One')
    const calls = h.display.mock.calls.length
    expect((await h.service.send('Two')).error).toContain('正在回复')
    expect(h.display).toHaveBeenCalledTimes(calls)
    finish('Done')
    await pending
    expect(h.state.petChat).toHaveLength(2)
  })
  it('clear cancels an old job and cannot overwrite a new conversation with its late reply', async () => {
    const h = setup()
    let finish!: (v: string) => void
    h.complete.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve
        })
    )
    const old = h.service.send('Old')
    await h.service.clear()
    await h.service.send('New')
    finish('Late old answer')
    await old
    expect(h.state.petChat.map((m) => m.content)).toEqual(['New', 'Nice to see you.'])
    expect(h.display.mock.calls.at(-1)?.[0]).toBe('Nice to see you.')
  })
  it('does not publish or persist a reply after locking or revoking permissions', async () => {
    for (const change of ['lock', 'permission'] as const) {
      const h = setup()
      let finish!: (v: string) => void
      h.complete.mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finish = resolve
          })
      )
      const pending = h.service.send('Old')
      if (change === 'lock') h.lock()
      else {
        h.state.settings.ai.consentAt = undefined
        h.service.settingsChanged()
      }
      finish('Private late content')
      await pending
      expect(h.state.petChat).toEqual([])
      expect(h.display.mock.calls.some(([text]) => text === 'Private late content')).toBe(false)
    }
  })
  it('only saves a completed pair after a successful durable write', async () => {
    const h = setup()
    h.fail()
    expect(await h.service.send('Question')).toMatchObject({ ok: false, error: 'disk full' })
    expect(h.state.petChat).toEqual([])
  })
  it('retains bounded history and marks a shortened oversized reply', async () => {
    const h = setup()
    h.complete.mockResolvedValueOnce('x'.repeat(6100))
    await h.service.send('Long response')
    expect(h.state.petChat.at(-1)?.content).toHaveLength(6100)
    expect(h.state.petChat.at(-1)?.truncated).toBeUndefined()
    h.complete.mockResolvedValue('x'.repeat(PET_REPLY_LIMIT + 100))
    for (let i = 0; i < 32; i++) await h.service.send(String(i))
    expect(h.state.petChat).toHaveLength(60)
    expect(h.state.petChat.at(-1)?.content).toHaveLength(PET_REPLY_LIMIT)
    expect(h.state.petChat.at(-1)?.truncated).toBe(true)
  })
})

describe('companion preferences and history normalization', () => {
  it('preserves user text while enforcing boundaries and localizes only the default name', () => {
    const h = setup()
    setLanguage('en-US')
    expect(petName({ ...h.state.settings.pet, name: '设置' })).toBe('设置')
    expect(petSettingText('  Mimi  ', 'name')).toBe('Mimi')
    expect(() => petSettingText('a\nb', 'name')).toThrow()
    expect(() => petSettingText('x'.repeat(25), 'name')).toThrow()
    expect(() => petSettingText('x'.repeat(4001), 'systemPrompt')).toThrow()
    expect(normalizePetChat(undefined)).toEqual([])
    expect(normalizePetChat([{ id: 'x', role: 'system', content: 'injected' }])).toEqual([])
  })
})
