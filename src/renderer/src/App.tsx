import { t } from "@shared/i18n"
import React, { useEffect } from 'react'
import { api, errorText } from './lib/api'
import {
  useApp,
  type EconomyTab,
  type ModalState,
  type SettingsTab
} from './lib/store'
import { AuthScreen } from './auth/AuthScreen'
import { LockScreen } from './auth/LockScreen'
import { MainShell } from './shell/MainShell'
import { PetApp } from './pet/PetApp'
import { AssetModal } from './economy/AssetModal'
import { TransactionModal } from './economy/TransactionModal'
import { PlanModal } from './plans/PlanModal'
import { AiWorkModal } from './plans/AiWorkModal'
import { SettingsModal } from './settings/SettingsModal'
import { Button, Modal, ToastHost } from './components/ui'
import { setMoneyHidden } from './lib/format'
import { getLanguage } from '@shared/i18n'

function Splash({ text = t("正在加载…") }: { text?: string }): React.ReactElement {
  return (
    <div className="splash">
      <div className="brand-logo splash-logo">
        <span className="brand-mark">C</span>
        <span>ConTeam</span>
      </div>
      <div className="splash-loader">
        <span />
        <span />
        <span />
      </div>
      <p>{text}</p>
    </div>
  )
}

function ConfirmModal({
  modal,
  onClose
}: {
  modal: Extract<NonNullable<ModalState>, { kind: 'confirm' }>
  onClose: () => void
}): React.ReactElement {
  return (
    <Modal
      title={modal.title}
      width={420}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t("取消")}</Button>
          <Button
            variant="danger"
            onClick={() => {
              modal.onConfirm()
              onClose()
            }}
          >
            {t("确认")}</Button>
        </>
      }
    >
      <p className="confirm-message">{modal.message}</p>
    </Modal>
  )
}

function ModalHost(): React.ReactElement | null {
  const modal = useApp((state) => state.modal)
  const closeModal = useApp((state) => state.closeModal)
  if (!modal) return null

  if (modal.kind === 'asset') {
    return <AssetModal asset={modal.asset} onClose={closeModal} />
  }
  if (modal.kind === 'transaction') {
    return <TransactionModal onClose={closeModal} />
  }
  if (modal.kind === 'plan') {
    return <PlanModal plan={modal.plan} onClose={closeModal} />
  }
  if (modal.kind === 'ai-work') {
    return <AiWorkModal key={modal.planId + '|' + modal.date} planId={modal.planId} date={modal.date} onClose={closeModal} />
  }
  if (modal.kind === 'settings') {
    return <SettingsModal initialTab={modal.tab} onClose={closeModal} />
  }
  return <ConfirmModal modal={modal} onClose={closeModal} />
}

function MainApp(): React.ReactElement {
  const auth = useApp((state) => state.auth)
  const state = useApp((state) => state.state)
  const ready = useApp((state) => state.ready)
  const setAuth = useApp((state) => state.setAuth)
  const setState = useApp((state) => state.setState)
  const setReady = useApp((state) => state.setReady)
  const setView = useApp((state) => state.setView)
  const setEconomyTab = useApp((state) => state.setEconomyTab)
  const openModal = useApp((state) => state.openModal)
  const showToast = useApp((state) => state.showToast)
  const appendStreaming = useApp((state) => state.appendStreaming)
  const stopStreaming = useApp((state) => state.stopStreaming)

  useEffect(() => {
    let alive = true
    const offChunk = api.events.onAiChunk((event) =>
      appendStreaming(event.requestId, event.delta, event.replace)
    )
    const offDone = api.events.onAiDone((event) => {
      stopStreaming(event.requestId)
      if (event.state) setState(event.state)
    })
    const offError = api.events.onAiError((event) => {
      stopStreaming(event.requestId)
      showToast(event.error || t("AI 请求失败"), 'error')
    })
    const offState = api.events.onState((next) => {
      if (alive) setState(next)
    })
    const offAuth = api.events.onAuthChanged((status) => {
      if (!alive) return
      setAuth(status)
      if (status.loggedIn) {
        void api.state
          .get()
          .then((next) => {
            if (alive) setState(next)
          })
          .catch(() => undefined)
      } else {
        stopStreaming()
        setState(null)
        setView('economy')
      }
    })
    const offNavigate = api.events.onNavigate((payload) => {
      if (!alive) return
      if (payload.page === 'settings') {
        openModal({
          kind: 'settings',
          tab: (payload.tab as SettingsTab) || 'ai'
        })
        return
      }
      setView(payload.page)
      if (payload.tab && payload.page === 'economy') {
        setEconomyTab(payload.tab as EconomyTab)
      }
      if (payload.dialog === 'transaction') {
        openModal({ kind: 'transaction' })
      } else if (payload.dialog === 'asset') {
        openModal({ kind: 'asset' })
      } else if (payload.dialog === 'plan') {
        openModal({ kind: 'plan' })
      }
    })

    void (async () => {
      try {
        const status = await api.auth.status()
        if (!alive) return
        setAuth(status)
        if (status.loggedIn) {
          const next = await api.state.get()
          if (alive) setState(next)
        }
      } catch (error) {
        showToast(errorText(error), 'error')
      } finally {
        if (alive) setReady(true)
      }
    })()

    return () => {
      alive = false
      offState()
      offAuth()
      offNavigate()
      offChunk()
      offDone()
      offError()
    }
  }, [
    appendStreaming,
    stopStreaming,
    openModal,
    setAuth,
    setEconomyTab,
    setReady,
    setState,
    setView,
    showToast
  ])

  useEffect(() => {
    document.documentElement.lang = getLanguage()
    const theme = state?.settings.theme || 'light'
    document.documentElement.dataset.theme = theme
  }, [state?.settings.theme, state?.settings.language])

  // The formatter reads a module flag synchronously; mirror it before children render.
  setMoneyHidden(Boolean(state?.settings.privacy?.hideAmounts))

  if (!ready) return <Splash />
  if (!auth) return <Splash text={t("正在检查本地账户…")} />
  if (!auth.loggedIn) {
    return (
      <>
        <AuthScreen hasAccount={auth.hasAccount} />
        <ToastHost />
      </>
    )
  }
  if (auth.locked) return <LockScreen />
  if (!state) return <Splash text={t("正在读取本地数据…")} />

  return (
    <>
      <MainShell />
      <ModalHost />
      <ToastHost />
    </>
  )
}

export default function App(): React.ReactElement {
  const isPet = window.location.hash.includes('pet')
  return isPet ? <PetApp /> : <MainApp />
}
