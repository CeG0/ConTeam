import type { AppNotification, AppState, NotificationKind, ReminderLogEntry } from '../shared/types'
import { localDateKey } from '../shared/plans'
import { randomId } from './util'

export interface NewNotification {
  kind: NotificationKind
  title: string
  body: string
  page?: AppNotification['page']
  dedupeKey?: string
  planId?: string
  date?: string
  deliveredAt?: string
}

export function addNotification(state: AppState, input: NewNotification): AppNotification | null {
  if (input.dedupeKey && state.notifications.some((item) => item.dedupeKey === input.dedupeKey)) {
    return null
  }
  const now = new Date().toISOString()
  const notification: AppNotification = {
    id: randomId('notification-'),
    kind: input.kind,
    title: input.title,
    body: input.body,
    createdAt: now,
    read: false,
    deliveredAt: input.deliveredAt || now,
    page: input.page,
    dedupeKey: input.dedupeKey,
    planId: input.planId,
    date: input.date
  }
  state.notifications.push(notification)
  if (state.notifications.length > 200) {
    state.notifications = state.notifications.slice(-200)
  }
  return notification
}

export function markNotificationsRead(
  state: AppState,
  ids: string[] | undefined,
  all: boolean
): number {
  const now = new Date().toISOString()
  let changed = 0
  for (const notification of state.notifications) {
    if (all || (ids && ids.includes(notification.id))) {
      if (!notification.read) {
        notification.read = true
        notification.readAt = now
        changed += 1
      }
    }
  }
  return changed
}

export function clearNotifications(state: AppState): void {
  state.notifications = []
}

export function addReminderLog(
  state: AppState,
  kind: ReminderLogEntry['kind'],
  planId?: string
): void {
  const now = new Date()
  state.reminderLog.push({
    id: randomId('reminder-'),
    planId,
    kind,
    date: localDateKey(now),
    at: now.toISOString()
  })
  if (state.reminderLog.length > 500) {
    state.reminderLog = state.reminderLog.slice(-500)
  }
}

export function countTaskReminders(state: AppState, planId: string, date: string): number {
  return state.reminderLog.filter(
    (item) => item.kind === 'task' && item.planId === planId && item.date === date
  ).length
}

export function lastTaskReminderAt(state: AppState, planId: string): string | undefined {
  const entries = state.reminderLog
    .filter((item) => item.kind === 'task' && item.planId === planId)
    .sort((a, b) => b.at.localeCompare(a.at))
  return entries[0]?.at
}

export function findNotification(state: AppState, id?: string): AppNotification | undefined {
  if (!id) return [...state.notifications].reverse().find((item) => Boolean(item.snoozedUntil))
  return state.notifications.find((item) => item.id === id)
}
