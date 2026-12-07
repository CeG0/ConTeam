import { describe, expect, it } from 'vitest'
import { archiveCurrentChat, restoreChatArchive } from '../src/shared/chat'
import {
  buildMemorySummaryMessages,
  chatContextKey,
  defaultMemorySettings,
  memoryMessages,
  normalizeMemories,
  normalizeMemorySettings,
  rememberExchange
} from '../src/shared/memory'
import type { ChatMessage } from '../src/shared/types'
import { testState } from './fixtures'

function enabled() {
  const state = testState()
  state.settings.ai.memory.enabled = true
  state.settings.ai.dataScope.history = true
  state.settings.ai.consentAt = '2026-11-29T00:00:00Z'
  return state
}
const message = (role: ChatMessage['role'], id: string): ChatMessage => ({
  id,
  role,
  content: role === 'user' ? '我喜欢少油菜' : '可以考虑清蒸搭配',
  createdAt: '2026-11-29T00:00:00Z'
})

describe('bounded long term memory', () => {
  it('defaults to isolated data access with automatic summaries disabled', () => {
    const config = defaultMemorySettings()
    expect(config.enabled).toBe(false)
    expect(config.shareBetweenCons).toBe(false)
    expect(config.dataAccess.diet).toEqual({
      economy: false,
      plans: false,
      diet: true,
      health: false
    })
    expect(normalizeMemorySettings({ summaryEvery: 500 }).summaryEvery).toBe(50)
    expect(normalizeMemorySettings({ summaryEvery: NaN }).summaryEvery).toBe(10)
  })
  it('queues only complete, successful, explicitly enabled exchanges', () => {
    const state = enabled()
    rememberExchange(
      state,
      'diet',
      message('user', 'u1'),
      message('assistant', 'a1')
    )
    expect(state.aiMemories.diet.pending).toHaveLength(2)
    expect(state.aiMemories.economy.pending).toHaveLength(0)
    rememberExchange(state, 'diet', message('user', 'u2'), {
      ...message('assistant', 'a2'),
      truncated: true
    })
    expect(state.aiMemories.diet.pending).toHaveLength(2)
    state.settings.ai.dataScope.history = false
    rememberExchange(
      state,
      'diet',
      message('user', 'u3'),
      message('assistant', 'a3')
    )
    expect(state.aiMemories.diet.pending).toHaveLength(2)
    state.settings.ai.dataScope.history = true
    delete state.settings.ai.consentAt
    rememberExchange(
      state,
      'diet',
      message('user', 'u4'),
      message('assistant', 'a4')
    )
    expect(state.aiMemories.diet.pending).toHaveLength(2)
  })
  it('bounds the retry queue and summary text', () => {
    const state = enabled()
    for (let i = 0; i < 80; i++)
      rememberExchange(
        state,
        'plans',
        message('user', `u${i}`),
        message('assistant', `a${i}`)
      )
    expect(state.aiMemories.plans.pending).toHaveLength(100)
    expect(state.aiMemories.plans.pending[0].role).toBe('user')
    const normalized = normalizeMemories({
      plans: {
        summary: '字'.repeat(8000),
        pending: state.aiMemories.plans.pending
      }
    })
    expect(normalized.plans.summary).toHaveLength(4000)
    expect(normalized.diet.pending).toEqual([])
  })
  it('shares summaries only if both sharing and the source data permission are enabled', () => {
    const state = enabled()
    state.aiMemories.economy.summary = '财务背景'
    state.aiMemories.diet.summary = '饮食偏好'
    expect(memoryMessages(state, 'diet')[0].content).not.toContain('财务背景')
    state.settings.ai.memory.shareBetweenCons = true
    expect(memoryMessages(state, 'diet')[0].content).not.toContain('财务背景')
    state.settings.ai.memory.dataAccess.diet.economy = true
    expect(memoryMessages(state, 'diet')[0].content).toContain('财务背景')
    state.settings.ai.dataScope.history = false
    expect(memoryMessages(state, 'diet')).toEqual([])
  })
  it('changes the chat context key when permissions or memory sharing change', () => {
    const state = enabled()
    const before = chatContextKey(state, 'diet')
    state.settings.ai.memory.dataAccess.diet.economy = true
    expect(chatContextKey(state, 'diet')).not.toBe(before)
    const access = chatContextKey(state, 'diet')
    state.settings.ai.memory.shareBetweenCons = true
    expect(chatContextKey(state, 'diet')).not.toBe(access)
    const shared = chatContextKey(state, 'diet')
    state.settings.ai.dataScope.notes = true
    expect(chatContextKey(state, 'diet')).not.toBe(shared)
  })
  it('does not mix active sessions when archiving and restoring a different Con', () => {
    const state = enabled()
    state.chat = [
      { ...message('user', 'u1'), con: 'diet' },
      { ...message('user', 'u2'), con: 'plans' }
    ]
    const archive = archiveCurrentChat(state, new Date(), 'diet')!
    expect(state.chat.map((item) => item.con)).toEqual(['plans'])
    expect(archive.messages.map((item) => item.con)).toEqual(['diet'])
    expect(restoreChatArchive(state, archive.id)).toBe(true)
    expect(state.chat.map((item) => item.con)).toEqual(['plans', 'diet'])
  })
  it('prompts for compact factual summaries and preserves the prior summary as input', () => {
    const messages = buildMemorySummaryMessages('已有偏好', [
      message('user', 'u1'),
      message('assistant', 'a1')
    ])
    expect(messages[0].content).toContain('不把猜测或建议写成事实')
    expect(JSON.parse(messages[1].content).旧摘要).toBe('已有偏好')
    expect(JSON.parse(messages[1].content).新问答).toHaveLength(2)
  })
})
