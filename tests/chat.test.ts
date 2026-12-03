import { describe, expect, it } from 'vitest'
import type { ChatMessage } from '../src/shared/types'
import {
  archiveCurrentChat,
  deleteChatArchive,
  restoreChatArchive,
  selectChatHistory
} from '../src/shared/chat'
import { testState } from './fixtures'

function message(id: string, role: ChatMessage['role'], content: string): ChatMessage {
  return {
    id,
    role,
    content,
    createdAt: '2026-11-29T00:00:00.000Z'
  }
}

describe('chat archives and memory', () => {
  it('archives the active chat and starts empty', () => {
    const state = testState({
      chat: [message('u1', 'user', '第一个问题'), message('a1', 'assistant', '回答')]
    })
    const archive = archiveCurrentChat(state, new Date('2026-11-29T01:00:00.000Z'))
    expect(archive?.title).toBe('第一个问题')
    expect(state.chat).toHaveLength(0)
    expect(state.chatArchives).toHaveLength(1)
    expect(state.chatArchives[0].messages).toHaveLength(2)
  })

  it('does not create an empty archive', () => {
    const state = testState()
    expect(archiveCurrentChat(state)).toBeNull()
    expect(state.chatArchives).toHaveLength(0)
  })

  it('restores an archive and archives the current chat first', () => {
    const state = testState({
      chat: [message('u2', 'user', '当前问题')],
      chatArchives: [
        {
          id: 'old',
          title: '旧对话',
          messages: [message('u1', 'user', '旧问题'), message('a1', 'assistant', '旧回答')],
          archivedAt: '2026-11-28T00:00:00.000Z'
        }
      ]
    })
    expect(restoreChatArchive(state, 'old')).toBe(true)
    expect(state.chat.map((item) => item.content)).toEqual(['旧问题', '旧回答'])
    expect(state.chatArchives).toHaveLength(1)
    expect(state.chatArchives[0].title).toBe('当前问题')
  })

  it('restores at the archive limit without dropping another archive', () => {
    const archives = Array.from({ length: 20 }, (_, index) => ({
      id: `a${index}`,
      title: `归档 ${index}`,
      messages: [message(`old${index}`, 'user' as const, `旧问题 ${index}`)],
      archivedAt: '2026-11-28T00:00:00.000Z'
    }))
    const state = testState({
      chat: [message('now', 'user', '当前问题')],
      chatArchives: archives
    })
    expect(restoreChatArchive(state, 'a0')).toBe(true)
    expect(state.chat.map((item) => item.content)).toEqual(['旧问题 0'])
    expect(state.chatArchives).toHaveLength(20)
    expect(state.chatArchives.some((item) => item.id === 'a1')).toBe(true)
    expect(state.chatArchives.some((item) => item.id === 'a0')).toBe(false)
    expect(state.chatArchives.at(-1)?.title).toBe('当前问题')
  })

  it('deletes an archive', () => {
    const state = testState({
      chatArchives: [
        {
          id: 'a',
          title: 'A',
          messages: [],
          archivedAt: '2026-11-28T00:00:00.000Z'
        }
      ]
    })
    expect(deleteChatArchive(state, 'a')).toBe(true)
    expect(state.chatArchives).toHaveLength(0)
  })

  it('selects only current-session history and respects the toggle', () => {
    const chat = Array.from({ length: 13 }, (_, index) =>
      message(`m${index}`, index % 2 === 0 ? 'user' : 'assistant', `消息 ${index}`)
    )
    expect(selectChatHistory(chat, false).map((item) => item.id)).toEqual(['m12'])
    expect(selectChatHistory(chat, true)).toHaveLength(12)
    expect(selectChatHistory(chat, true)[0].id).toBe('m1')
    expect(selectChatHistory(chat, true).at(-1)?.id).toBe('m12')
  })
})
