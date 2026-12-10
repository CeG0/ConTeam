import React, { useEffect, useRef, useState } from 'react'
import { X, Send, Square, Trash2, Settings2 } from 'lucide-react'
import type { PetAction, PetBubble, PetRuntime } from '@shared/types'
import { t, setLanguage, localizeGeneratedText } from '@shared/i18n'
import { petName, PET_MESSAGE_LIMIT } from '@shared/petChat'
import { api, errorText } from '../lib/api'
import { PetAvatar } from '../components/Mascot'
import { AttachmentPreview, ChatSources, ChatToolButtons, useChatTools } from '../components/AiChatTools'

const SIZE_PX: Record<string, number> = { sm: 140, md: 190, lg: 250 }
const IDLE_MOTION_DELAY = 3000
const CLICK_MOTION_DURATION = 1000
type RestMotion = { kind: 'idle' | 'click'; play: number }

export function PetApp(): React.ReactElement {
  const [runtime, setRuntime] = useState<PetRuntime | null>(null),
    [bubble, setBubble] = useState<PetBubble | null>(null)
  const [paused, setPaused] = useState(false),
    [dragging, setDragging] = useState(false)
  const [pointerDown, setPointerDown] = useState(false)
  const [restMotion, setRestMotion] = useState<RestMotion>()
  const clickTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const clickPlay = useRef(0)
  const contextRequest = useRef(0)
  const [draft, setDraftValue] = useState(''),
    [error, setError] = useState(''),
    [submitting, setSubmitting] = useState(false),
    [confirmClear, setConfirmClear] = useState(false)
  const pointer = useRef({ x: 0, y: 0, moved: false, dragged: false, active: false })
  const runtimeRef = useRef<PetRuntime | null>(null),
    request = useRef(0),
    sending = useRef(false),
    draftRef = useRef(''),
    composer = useRef<HTMLTextAreaElement>(null)
  const draftVersion = useRef(0)
  const setDraft = (value: string): void => {
    draftVersion.current += 1
    draftRef.current = value
    setDraftValue(value)
  }
  const tools = useChatTools(runtime?.webSearch, setError)
  useEffect(() => {
    if (runtime?.locked || runtime?.loggedIn === false) tools.reset()
  }, [runtime?.locked, runtime?.loggedIn])
  draftRef.current = draft
  const apply = (value: PetRuntime): void => {
    runtimeRef.current = value
    setLanguage(value.language)
    document.documentElement.lang = value.language
    setRuntime(value)
    setBubble(value.locked || !value.loggedIn || (pointer.current.dragged && value.bubble?.kind !== 'chat') ? null : value.bubble)
  }
  useEffect(() => {
    let alive = true,
      received = false
    document.body.classList.add('pet-window')
    void api.pet
      .runtime()
      .then((value) => {
        if (alive && !received) apply(value)
      })
      .catch((e) => {
        if (alive) setError(errorText(e))
      })
    const offRuntime = api.events.onPetRuntime((value) => {
      received = true
      if (alive) apply(value)
    })
    const offBubble = api.events.onPetBubble((value) => {
      if (alive && !runtimeRef.current?.locked &&
          (!pointer.current.dragged || !value.bubble || value.bubble.kind === 'chat')) setBubble(value.bubble)
    })
    return () => {
      alive = false
      clearTimeout(clickTimer.current)
      contextRequest.current += 1
      request.current += 1
      document.body.classList.remove('pet-window')
      offRuntime()
      offBubble()
    }
  }, [])
  useEffect(() => {
    if (!bubble?.autoHideMs || paused || bubble.kind === 'chat') return
    const timer = setTimeout(() => {
      setBubble(null)
      void api.pet.clearBubble()
    }, bubble.autoHideMs)
    return () => clearTimeout(timer)
  }, [bubble, paused])
  useEffect(() => {
    if (runtime?.locked || runtime?.loggedIn === false) {
      contextRequest.current += 1
      request.current += 1
      sending.current = false
      setSubmitting(false)
      setBubble(null)
      setDraft('')
      setError('')
      pointer.current.active = false
      pointer.current.dragged = false
      setPointerDown(false)
      setDragging(false)
    }
  }, [runtime?.locked, runtime?.loggedIn])
  useEffect(() => {
    if (bubble?.kind === 'chat' && !runtime?.locked) composer.current?.focus()
  }, [bubble?.kind])

  const actionImages = runtime?.automaticMotionImages
  const availableImages = runtime?.loggedIn && !runtime.locked && !runtime.paused && !runtime.edge && !bubble ? actionImages : undefined
  const idleImage = availableImages?.idle
  const clickImage = availableImages?.click
  useEffect(() => {
    if (!idleImage || pointerDown || dragging || restMotion) return
    const idleTimer = setTimeout(() => setRestMotion({ kind: 'idle', play: 0 }), IDLE_MOTION_DELAY)
    return () => clearTimeout(idleTimer)
  }, [idleImage, pointerDown, dragging, restMotion])
  useEffect(() => {
    if (!clickImage) clearTimeout(clickTimer.current)
    if (restMotion && !availableImages?.[restMotion.kind]) setRestMotion(undefined)
  }, [availableImages, clickImage, restMotion])

  if (!runtime || !runtime.loggedIn) return <div className="pet-root" />
  const size = SIZE_PX[runtime.settings.size] || 190,
    name = petName(runtime.settings)
  const edge = runtime.edge,
    edgeMode = Boolean(edge)
  const visible = runtime.locked || edgeMode ? null : bubble,
    chat = visible?.kind === 'chat',
    busy = Boolean(visible?.busy || submitting)
  const ownedText =
    visible?.system || visible?.error || visible?.busy || !chat
      ? localizeGeneratedText(visible?.text)
      : visible?.text || ''
  const chatHidden = chat && runtime.hideAiChat && !visible.system && !visible.error && !visible.busy
  const text = !chat && runtime.hideAmounts ? ownedText.replace(/\d/g, '•') : ownedText
  const modeLabel = runtime.locked ? t('已锁定') : runtime.mode === 'plan' ? t('计划') : runtime.mode === 'diet' ? t('饮食') : runtime.mode === 'health' ? t('健康') : t('经济')
  const returnToIdle = (): void => {
    setRestMotion(actionImages?.idle ? { kind: 'idle', play: 0 } : undefined)
  }
  const quickActions = async (): Promise<void> => {
    const token = ++contextRequest.current
    try {
      const next = await api.pet.context()
      if (contextRequest.current !== token || runtimeRef.current?.locked || pointer.current.dragged) return
      apply(next)
      if (!next.bubble) returnToIdle()
    } catch (e) {
      if (contextRequest.current === token) {
        returnToIdle()
        setError(errorText(e))
      }
    }
  }
  const cancelClickDelay = (): void => {
    clearTimeout(clickTimer.current)
    clickTimer.current = undefined
  }
  const dismissBubble = (): void => {
    contextRequest.current += 1
    request.current += 1
    sending.current = false
    setSubmitting(false)
    setBubble(null)
    setPaused(false)
    setError('')
    setConfirmClear(false)
  }
  const close = (): void => {
    dismissBubble()
    void api.pet.clearBubble()
  }
  const act = async (action: PetAction): Promise<void> => {
    if (action.kind === 'dismiss') {
      close()
      return
    }
    try {
      await api.pet.action(action)
    } catch (e) {
      setError(errorText(e))
    }
  }
  const submit = async (): Promise<void> => {
    if (busy || sending.current || tools.choosing) return
    const original = draftRef.current,
      text = original.trim() || (tools.attachment ? t('请阅读并概述这个文本附件。') : '')
    if (!text) return setError(t('请输入聊天内容'))
    if (text.length > PET_MESSAGE_LIMIT) return setError(t('桌宠消息最多 1000 个字符'))
    const token = ++request.current
    sending.current = true
    setSubmitting(true)
    setError('')
    setConfirmClear(false)
    const { options, restore } = tools.take()
    setDraft('')
    const version = draftVersion.current
    let accepted = false
    try {
      const result = await api.pet.chatSend(text, options)
      if (request.current !== token || runtimeRef.current?.locked || !runtimeRef.current?.loggedIn)
        return
      accepted = result.ok
      if (result.error) setError(result.error)
    } catch (e) {
      if (request.current === token) setError(errorText(e))
    } finally {
      if (request.current === token) {
        if (!accepted) {
          if (draftVersion.current === version) setDraft(original)
          restore()
        }
        sending.current = false
        setSubmitting(false)
      }
    }
  }
  const cancel = async (): Promise<void> => {
    request.current += 1
    sending.current = false
    setSubmitting(false)
    try {
      await api.pet.chatCancel()
    } catch (e) {
      setError(errorText(e))
    }
  }
  const clear = async (): Promise<void> => {
    if (!confirmClear) return setConfirmClear(true)
    request.current += 1
    sending.current = false
    setSubmitting(false)
    try {
      await api.pet.chatClear()
      setConfirmClear(false)
      setError('')
    } catch (e) {
      setError(errorText(e))
    }
  }
  const endPointer = (event: React.PointerEvent<HTMLDivElement>): void => {
    if (runtime.locked || !pointer.current.active) return
    pointer.current.active = false
    setPointerDown(false)
    try {
      event.currentTarget.releasePointerCapture(event.pointerId)
    } catch {}
    if (pointer.current.dragged) {
      pointer.current.dragged = false
      setDragging(false)
      returnToIdle()
      void api.pet.dragEnd()
    } else if (!pointer.current.moved && event.type === 'pointerup') {
      if (!clickImage) void quickActions()
      else {
        setRestMotion({ kind: 'click', play: ++clickPlay.current })
        clickTimer.current = setTimeout(() => {
          clickTimer.current = undefined
          void quickActions()
        }, Math.max(CLICK_MOTION_DURATION, runtime.clickMotionMs || 0))
      }
    } else returnToIdle()
  }
  const dragImage = dragging ? availableImages?.drag : undefined
  const restImage = restMotion ? availableImages?.[restMotion.kind] : undefined
  const motion = runtime.locked || dragging ? undefined : runtime.keywordMotion
  const edgeImage = edge?.imageUrl
  const imageUrl = motion?.imageUrl || dragImage || restImage || edgeImage || runtime.customImageUrl
  const mirrorClass =
    edgeImage && edge?.mirror === 'x' ? 'mirror-x' : edgeImage && edge?.mirror === 'y' ? 'mirror-y' : ''
  const motionKey =
    motion?.id ||
    (dragImage
      ? 'drag'
      : restImage
        ? `${restMotion?.kind}-${restMotion?.play}`
        : edge
          ? `edge-${edge.side}`
          : 'portrait')
  return (
    <div
      className={`pet-root ${dragging ? 'dragging' : ''} ${runtime.locked ? 'locked' : ''} ${runtime.paused ? 'paused' : ''}`}
      style={{ '--pet-size': `${size}px` } as React.CSSProperties}
    >
      {visible ? (
        <div
          className={`pet-bubble bubble-hit ${chat ? 'pet-chat-bubble' : ''} tone-${visible.tone || 'info'}`}
          onMouseEnter={() => setPaused(true)}
          onMouseLeave={() => setPaused(false)}
        >
          <div className="pet-bubble-head">
            <strong>
              {chat ? t('与 {0} 聊天', { '0': name }) : localizeGeneratedText(visible.title)}
            </strong>
            <button type="button" aria-label={t('关闭')} onClick={close}>
              <X size={13} />
            </button>
          </div>
          <p aria-live={visible.busy ? 'off' : 'polite'} className="pet-reply">
            {chatHidden ? t('AI 内容已隐藏') : chat && !visible.error ? `${name}：${text}` : text}
          </p>
          {visible.truncated ? (
            <small>{t('服务返回的回复可能不完整。你可以要求继续。')}</small>
          ) : null}
          {chat ? (
            <>
              <label className="pet-chat-label">
                <span>{t('对 {0} 说', { '0': name })}</span>
                <textarea
                  ref={composer}
                  value={draft}
                  maxLength={PET_MESSAGE_LIMIT}
                  rows={2}
                  placeholder={t('输入消息，Enter 发送，Shift+Enter 换行')}
                  onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                      e.preventDefault()
                      void submit()
                    }
                  }}
                />
              </label>
              <AttachmentPreview tools={tools} />
              {!chatHidden ? <ChatSources sources={visible.sources} searchedAt={visible.searchedAt} onError={setError} /> : null}
              <div className="pet-chat-tools">
                <ChatToolButtons tools={tools} />
                {busy ? (
                  <button type="button" onClick={() => void cancel()}>
                    <Square size={12} />
                    {t('停止生成')}
                  </button>
                ) : (
                  <button type="button" disabled={tools.choosing || (!draft.trim() && !tools.attachment)} onClick={() => void submit()}>
                    <Send size={12} />
                    {t('发送')}
                  </button>
                )}
                <button type="button" onClick={() => void clear()}>
                  <Trash2 size={12} />
                  {confirmClear ? t('确认清空桌宠对话') : t('清空对话')}
                </button>
                <button
                  type="button"
                  title={t('桌宠设定')}
                  onClick={() =>
                    void api.pet.action({
                      id: 'settings',
                      label: '',
                      kind: 'open-settings',
                      payload: 'pet'
                    })
                  }
                >
                  <Settings2 size={12} />
                </button>
              </div>
              {runtime.aiPending ? (
                <button type="button" className="ai-tool-button" onClick={() => void api.pet.action({
                  id: 'approve-ai', label: '', kind: 'open-settings', payload: 'ai'
                }).catch((error) => setError(errorText(error)))}>
                  {t('{0} 项待确认', { '0': runtime.aiPending })}
                </button>
              ) : null}
              {confirmClear ? (
                <small>
                  {t('确认后删除本机桌宠记录，其他 Con 的对话保留。')}
                  <button
                    type="button"
                    className="pet-inline-cancel"
                    onClick={() => setConfirmClear(false)}
                  >
                    {t('取消')}
                  </button>
                </small>
              ) : (
                <small className="pet-chat-hint">
                  {runtime.settings.shareContext
                    ? t('使用当前模式已授权的数据')
                    : t('仅陪伴聊天，不附带业务数据')}
                  {t(' · 使用已配置的 AI 接口')}
                </small>
              )}
              {error || visible.error ? (
                <div className="pet-chat-error" role="alert">
                  {error || localizeGeneratedText(visible.text)}
                  <button
                    type="button"
                    onClick={() =>
                      void api.pet.action({ id: 'ai-settings', label: '', kind: 'open-settings' })
                    }
                  >
                    {t('AI 设置')}
                  </button>
                </div>
              ) : null}
            </>
          ) : null}
          {!chat && visible.actions.length ? (
            <div className="pet-bubble-actions">
              {visible.actions.map((action) => (
                <button
                  key={action.id}
                  type="button"
                  className={action.kind === 'dismiss' ? 'ghost' : ''}
                  onClick={() => void act(action)}
                >
                  {localizeGeneratedText(action.label)}
                </button>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
      <div className="pet-stage">
        <div
          className={`pet-hit pet-sprite ${dragging ? 'dragging' : ''} ${runtime.locked ? 'locked' : ''} ${edgeMode ? `edge-mode edge-${edge?.side}` : ''}`}
          style={{ width: size, height: size }}
          onPointerDown={(e) => {
            if (runtime.locked || e.button !== 0) return
            cancelClickDelay()
            e.currentTarget.setPointerCapture(e.pointerId)
            pointer.current = { x: e.screenX, y: e.screenY, moved: false, dragged: false, active: true }
            setPointerDown(true)
            void api.pet.setIgnore(false)
          }}
          onPointerMove={(e) => {
            if (runtime.locked || !pointer.current.active) return
            if (
              !pointer.current.moved &&
              Math.hypot(e.screenX - pointer.current.x, e.screenY - pointer.current.y) > 5
            ) {
              pointer.current.moved = true
              if (!runtime.settings.lockPosition) {
                pointer.current.dragged = true
                if (bubble?.kind !== 'chat') dismissBubble()
                setDragging(true)
                void api.pet.dragStart()
              }
            }
            if (pointer.current.dragged) api.pet.dragMove()
          }}
          onPointerUp={endPointer}
          onPointerCancel={endPointer}
          onLostPointerCapture={endPointer}
          onContextMenu={(e) => {
            e.preventDefault()
            cancelClickDelay()
            if (runtime.locked) void api.pet.contextMenu()
            else void quickActions()
          }}
          onDoubleClick={() => {
            cancelClickDelay()
            contextRequest.current += 1
            void api.app.openMain()
          }}
          title={
            runtime.locked
              ? t('应用已锁定 · 右键菜单')
              : t('点击或右键交流 · 拖动移动 · 更多操作打开菜单')
          }
        >
          <div className={`pet-edge-mirror ${mirrorClass}`}>
            <PetAvatar
              key={motionKey}
              variant={runtime.settings.builtinId}
              imageUrl={imageUrl}
              name={name}
              mood={runtime.locked ? 'sleepy' : 'happy'}
            />
          </div>
          <span className={`pet-mode-chip ${runtime.locked ? 'locked' : ''}`}>
            {runtime.locked ? modeLabel : `${name} · ${modeLabel}`}
          </span>
        </div>
      </div>
    </div>
  )
}
