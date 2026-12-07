import { t } from "@shared/i18n"
import { petName } from '@shared/petChat'
import { APP_VERSION } from '@shared/version'
import React, { lazy, Suspense, useEffect, useState } from 'react'
import {
  Bell,
  Cat,
  Utensils,
  Eye,
  EyeOff,
  HeartPulse,
  ListChecks,
  LockKeyhole,
  LogOut,
  Moon,
  Settings,
  Sun,
  Wallet
} from 'lucide-react'
import { api, errorText } from '../lib/api'
import { useApp } from '../lib/store'
import { todayLongCn } from '../lib/format'
import { PetAvatar } from '../components/Mascot'
import { EconomyPage } from '../economy/EconomyPage'
import { PlansPage } from '../plans/PlansPage'
import { DietPage } from '../diet/DietPage'
import type { ConKind } from '@shared/types'
import { IconButton } from '../components/ui'
import { NotificationCenter } from '../notifications/NotificationCenter'
import { CON_LABELS } from '@shared/memory'

const HealthPage = lazy(() => import('../health/HealthPage'))

export function MainShell(): React.ReactElement {
  const state = useApp((store) => store.state)
  const view = useApp((store) => store.view)
  const setView = useApp((store) => store.setView)
  const openModal = useApp((store) => store.openModal)
  const showToast = useApp((store) => store.showToast)
  const setAuth = useApp((store) => store.setAuth)
  const setState = useApp((store) => store.setState)
  const [busy, setBusy] = useState(false)
  const [notificationsOpen, setNotificationsOpen] = useState(false)
  const [petImage, setPetImage] = useState<{ path: string; url?: string }>()
  const customImage = state?.settings.pet.builtinId === 'custom' ? state.settings.pet.customImage : undefined

  useEffect(() => {
    if (!customImage) return
    let current = true
    void api.pet.runtime().then((runtime) => {
      if (current) setPetImage({ path: customImage, url: runtime.customImageUrl })
    }).catch(() => undefined)
    return () => { current = false }
  }, [customImage])

  useEffect(() => {
    void api.pet
      .update({ activeMode: view === 'plans' ? 'plan' : view })
      .catch(() => undefined)
  }, [view])

  const hideAmounts = state?.settings.privacy.hideAmounts ?? false

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'l') {
        event.preventDefault()
        void api.auth.lock()
      }
      if (
        (event.ctrlKey || event.metaKey) &&
        event.shiftKey &&
        event.key.toLowerCase() === 'h'
      ) {
        event.preventDefault()
        void toggleHideAmounts()
      }
      if (event.key === 'Escape') setNotificationsOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  if (!state) return <div />

  const pet = state.settings.pet
  const petEnabled = pet.enabled
  const name = petName(pet)
  const theme = state.settings.theme
  const unread = state.notifications.filter((item) => !item.read).length

  const toggleHideAmounts = async (): Promise<void> => {
    try {
      await api.state.updateSettings({
        privacy: { hideAmounts: !hideAmounts }
      })
    } catch (error) {
      showToast(errorText(error), 'error')
    }
  }

  const lockApp = async (): Promise<void> => {
    try {
      await api.auth.lock()
      setNotificationsOpen(false)
    } catch (error) {
      showToast(errorText(error), 'error')
    }
  }

  const switchView = (next: ConKind): void => {
    setView(next)
  }

  const toggleTheme = async (): Promise<void> => {
    try {
      await api.state.updateSettings({
        theme: theme === 'light' ? 'dark' : 'light'
      })
    } catch (error) {
      showToast(errorText(error), 'error')
    }
  }

  const togglePet = async (): Promise<void> => {
    try {
      if (petEnabled) {
        await api.pet.hide()
        showToast(t("桌宠已隐藏，可从托盘重新显示"), 'info')
      } else {
        await api.pet.show()
        showToast(t("桌宠已显示"), 'success')
      }
    } catch (error) {
      showToast(errorText(error), 'error')
    }
  }

  const logout = async (): Promise<void> => {
    setBusy(true)
    try {
      await api.auth.logout()
      setState(null)
      setAuth({
        hasAccount: true,
        loggedIn: false,
        locked: false,
        username: state.username
      })
      showToast(t("已退出登录"), 'info')
    } catch (error) {
      showToast(errorText(error), 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="sidebar-brand">
          <span className="brand-mark">C</span>
          <div>
            <strong>ConTeam</strong>
            <span>V{APP_VERSION}</span>
          </div>
        </div>

        <nav className="side-nav">
          <button
            type="button"
            className={view === 'economy' ? 'active' : ''}
            onClick={() => switchView('economy')}
          >
            <Wallet size={18} />
            <span>{t("经济Con")}</span>
          </button>
          <button
            type="button"
            className={view === 'plans' ? 'active' : ''}
            onClick={() => switchView('plans')}
          >
            <ListChecks size={18} />
            <span>{t("计划Con")}</span>
          </button>
          <button
            type="button"
            className={view === 'diet' ? 'active' : ''}
            onClick={() => switchView('diet')}
          >
            <Utensils size={18} />
            <span>{t("饮食Con")}</span>
          </button>
          <button type="button" className={view === 'health' ? 'active' : ''} onClick={() => switchView('health')}>
            <HeartPulse size={18} />
            <span>{t('健康Con')}</span>
          </button>
        </nav>

        <div className="sidebar-pet-card">
          <PetAvatar
            variant={pet.builtinId}
            name={name}
            imageUrl={petImage?.path === customImage ? petImage?.url : undefined}
          />
          <div>
            <strong>{name}</strong>
            <p>{petEnabled ? t("正在陪你工作") : t("桌宠已隐藏")}</p>
          </div>
          <button type="button" onClick={() => void togglePet()}>
            {petEnabled ? t("隐藏") : t("显示")}
          </button>
        </div>

        <div className="sidebar-foot">
          <button
            type="button"
            className="side-link"
            onClick={() => openModal({ kind: 'settings' })}
          >
            <Settings size={18} />
            <span>{t("设置")}</span>
          </button>
          <button
            type="button"
            className="side-link"
            disabled={busy}
            onClick={() => void logout()}
          >
            <LogOut size={18} />
            <span>{t("退出登录")}</span>
          </button>
        </div>
      </aside>

      <div className="main-area">
        <header className="topbar">
          <div className="topbar-title">
            <div>
              <h1>{CON_LABELS[view]}</h1>
              <p>
                {view === 'economy'
                  ? t("资产、收支与市场观察")
                  : view === 'plans'
                    ? t("长期目标与每日执行复盘")
                    : view === 'diet' ? t("私藏食谱、美食信标与每日营养搭配") : t('健康指标、就医记录与健康方案')}
              </p>
            </div>
            <span className="topbar-date">{todayLongCn()}</span>
          </div>
          <div className="topbar-actions">
            <button
              type="button"
              className="pet-toggle"
              onClick={() => void togglePet()}
            >
              <Cat size={16} />
              <span>{petEnabled ? t("桌宠运行中") : t("桌宠已隐藏")}</span>
            </button>
            <IconButton
              title={theme === 'light' ? t("切换到深色主题") : t("切换到浅色主题")}
              onClick={() => void toggleTheme()}
            >
              {theme === 'light' ? <Moon size={18} /> : <Sun size={18} />}
            </IconButton>
            <IconButton
              title={
                hideAmounts
                  ? t("显示金额（Ctrl+Shift+H）")
                  : t("隐藏金额（Ctrl+Shift+H）")
              }
              onClick={() => void toggleHideAmounts()}
            >
              {hideAmounts ? <EyeOff size={18} /> : <Eye size={18} />}
            </IconButton>
            <div className="notification-wrap">
              <button
                type="button"
                className={`notification-bell ${notificationsOpen ? 'active' : ''}`}
                title={t("通知中心")}
                onClick={() => setNotificationsOpen((value) => !value)}
              >
                <Bell size={18} />
                {unread ? (
                  <span className="notification-badge">
                    {unread > 99 ? '99+' : unread}
                  </span>
                ) : null}
              </button>
              <NotificationCenter
                open={notificationsOpen}
                onClose={() => setNotificationsOpen(false)}
              />
            </div>
            <IconButton
              title={t("锁定应用（Ctrl+L）")}
              onClick={() => void lockApp()}
            >
              <LockKeyhole size={18} />
            </IconButton>
            <IconButton
              title={t("设置")}
              onClick={() => openModal({ kind: 'settings' })}
            >
              <Settings size={18} />
            </IconButton>
            <div className="user-chip">
              <span className="avatar">
                {state.username.slice(0, 1).toUpperCase()}
              </span>
              <div>
                <strong>{state.username}</strong>
                <span>{t("本地账户")}</span>
              </div>
            </div>
          </div>
        </header>

        <main className="content">
          {view === 'economy' ? (
            <EconomyPage />
          ) : view === 'plans' ? (
            <PlansPage />
          ) : view === 'diet' ? (
            <DietPage />
          ) : (
            <Suspense fallback={<p className="muted">{t('正在加载…')}</p>}><HealthPage /></Suspense>
          )}
        </main>
      </div>
    </div>
  )
}
