import { t } from "./i18n"
import type { AppState, ChatArchive, ChatMessage, ConKind } from './types'

export const CHAT_ARCHIVE_LIMIT = 20
export const CHAT_MESSAGE_LIMIT = 200
export const CHAT_INPUT_CHARS = 4000
export const CHAT_REPLY_TOKENS = 4096

function archiveId(): string {
  return `chat-archive-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`
}

/** Move the active chat into archives and clear it. Returns the new archive, if any. */
export function archiveCurrentChat(
  state: AppState,
  now = new Date(),
  con: ConKind = 'economy'
): ChatArchive | null {
  const messages = state.chat.filter((item) => (item.con || 'economy') === con)
  if (!messages.length) return null
  const firstUser = messages.find((item) => item.role === 'user')
  const title = (firstUser?.content || t("对话")).trim().slice(0, 40) || t("对话")
  const archive: ChatArchive = {
    id: archiveId(),
    title,
    messages: messages
      .slice(-CHAT_MESSAGE_LIMIT)
      .map((item) => ({ ...item, con })),
    archivedAt: now.toISOString(),
    con
  }
  state.chatArchives.push(archive)
  if (state.chatArchives.length > CHAT_ARCHIVE_LIMIT) {
    state.chatArchives = state.chatArchives.slice(-CHAT_ARCHIVE_LIMIT)
  }
  state.chat = state.chat.filter((item) => (item.con || 'economy') !== con)
  return archive
}

/** Restore an archive into the active chat, archiving the current chat first. */
export function restoreChatArchive(
  state: AppState,
  id: string,
  now = new Date()
): boolean {
  const index = state.chatArchives.findIndex((item) => item.id === id)
  if (index < 0) return false
  const archive = state.chatArchives[index]
  // Remove the target first: archiving the current chat can trim the list to
  // the limit, which would shift indexes and delete the wrong archive.
  state.chatArchives.splice(index, 1)
  const con = archive.con || 'economy'
  archiveCurrentChat(state, now, con)
  state.chat.push(
    ...archive.messages
      .slice(-CHAT_MESSAGE_LIMIT)
      .map((item) => ({ ...item, con }))
  )
  return true
}

export function deleteChatArchive(state: AppState, id: string): boolean {
  const before = state.chatArchives.length
  state.chatArchives = state.chatArchives.filter((item) => item.id !== id)
  return state.chatArchives.length !== before
}

/** Current-session messages that may be sent to the AI. Archived chats are excluded. */
export function selectChatHistory(
  chat: ChatMessage[],
  historyEnabled: boolean,
  limit = 12
): ChatMessage[] {
  if (!chat.length) return []
  return historyEnabled ? chat.slice(-limit) : chat.slice(-1)
}
