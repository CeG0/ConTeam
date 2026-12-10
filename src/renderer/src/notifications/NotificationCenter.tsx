import { localizeGeneratedText } from '@shared/i18n'
import { t } from "@shared/i18n"
import React from 'react'
import { BellOff, CheckCheck, Clock3, Trash2 } from 'lucide-react'
import { api, errorText } from '../lib/api'
import { useApp } from '../lib/store'
import { formatDateTime } from '../lib/format'
import { IconButton } from '../components/ui'

export function NotificationCenter({
  open,
  onClose
}: {
  open: boolean
  onClose: () => void
}): React.ReactElement | null {
  const state = useApp((store) => store.state)
  const setState = useApp((store) => store.setState)
  const setView = useApp((store) => store.setView)
  const openModal = useApp((store) => store.openModal)
  const showToast = useApp((store) => store.showToast)

  if (!open || !state) return null
  const notifications = [...state.notifications].reverse()
  const unread = notifications.filter((item) => !item.read).length

  const markAll = async (): Promise<void> => {
    try {
      const next = await api.notifications.markRead(undefined, true)
      setState(next)
    } catch (error) {
      showToast(errorText(error), 'error')
    }
  }

  const clear = async (): Promise<void> => {
    try {
      const next = await api.notifications.clear()
      setState(next)
    } catch (error) {
      showToast(errorText(error), 'error')
    }
  }

  const openItem = async (id: string, page?: string): Promise<void> => {
    const item = notifications.find((row) => row.id === id)
    try {
      const next = await api.notifications.markRead([id], false)
      setState(next)
    } catch {
      // keep navigation even if marking fails
    }
    if (page === 'economy') {
      setView('economy')
    } else if (page === 'plans' || page === 'health') {
      setView(page)
      if (item?.planId && item.date && item.dedupeKey?.startsWith('ai-work:')) {
        openModal({ kind: 'ai-work', planId: item.planId, date: item.date })
      }
    } else if (page === 'settings') {
      openModal({ kind: 'settings' })
    }
    onClose()
  }

  const snooze = async (): Promise<void> => {
    try {
      await api.reminders.snooze(15)
      showToast(t("已稍后 15 分钟提醒"), 'info')
    } catch (error) {
      showToast(errorText(error), 'error')
    }
  }

  const muteToday = async (): Promise<void> => {
    try {
      await api.reminders.muteToday()
      showToast(t("今天已静音，明天恢复"), 'info')
    } catch (error) {
      showToast(errorText(error), 'error')
    }
  }

  return (
    <div className="notification-panel">
      <div className="notification-head">
        <div>
          <strong>{t("通知")}</strong>
          <span>{unread ? t("{0} 条未读", {"0": unread}) : t("全部已读")}</span>
        </div>
        <div className="notification-tools">
          <IconButton title={t("全部标记已读")} onClick={() => void markAll()}>
            <CheckCheck size={15} />
          </IconButton>
          <IconButton title={t("清空通知")} onClick={() => void clear()}>
            <Trash2 size={15} />
          </IconButton>
        </div>
      </div>
      <div className="notification-actions">
        <button type="button" onClick={() => void snooze()}>
          <Clock3 size={13} /> {t("稍后 15 分钟")}</button>
        <button type="button" onClick={() => void muteToday()}>
          <BellOff size={13} /> {t("今天静音")}</button>
      </div>
      <div className="notification-list">
        {notifications.length === 0 ? (
          <div className="notification-empty">{t("暂无通知。提醒会在每日复盘或周期催办时出现在这里。")}</div>
        ) : (
          notifications.slice(0, 60).map((item) => (
            <button
              type="button"
              key={item.id}
              className={`notification-item ${item.read ? '' : 'unread'}`}
              onClick={() => void openItem(item.id, item.page)}
            >
              <span className={`notification-dot ${item.kind}`} />
              <span className="notification-main">
                <strong>{localizeGeneratedText(item.title)}</strong>
                <span>{localizeGeneratedText(item.body)}</span>
                <small>
                  {formatDateTime(item.createdAt)}
                  {item.snoozedUntil ? t(" · 已稍后") : ''}
                </small>
              </span>
            </button>
          ))
        )}
      </div>
    </div>
  )
}
