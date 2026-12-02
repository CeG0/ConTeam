import { t } from "@shared/i18n"
import React, { useEffect, useRef, useState } from 'react'
import { X } from 'lucide-react'
import type { PetAction, PetBubble, PetRuntime } from '@shared/types'
import { api } from '../lib/api'
import { Mascot } from '../components/Mascot'
import { setLanguage, localizeGeneratedText } from '@shared/i18n'

const SIZE_PX: Record<string, number> = { sm: 140, md: 190, lg: 250 }

export function PetApp(): React.ReactElement {
  const [runtime, setRuntime] = useState<PetRuntime | null>(null)
  const [bubble, setBubble] = useState<PetBubble | null>(null)
  const [paused, setPaused] = useState(false)
  const [dragging, setDragging] = useState(false)
  const pointer = useRef({ x: 0, y: 0, moved: false, active: false })

  useEffect(() => {
    document.body.classList.add('pet-window')
    return () => document.body.classList.remove('pet-window')
  }, [])

  useEffect(() => {
    void api.pet.runtime().then((value) => {
      setLanguage(value.language)
      document.documentElement.lang = value.language
      setRuntime(value)
      if (value.bubble) setBubble(value.bubble)
    })
    const offRuntime = api.events.onPetRuntime((value) => {
      setLanguage(value.language)
      document.documentElement.lang = value.language
      setRuntime(value)
      if (value.bubble !== undefined) setBubble(value.bubble)
    })
    const offBubble = api.events.onPetBubble((event) => {
      setBubble(event.bubble)
    })
    return () => {
      offRuntime()
      offBubble()
    }
  }, [])

  useEffect(() => {
    if (!bubble || !bubble.autoHideMs || paused) return
    const timer = setTimeout(() => {
      setBubble(null)
      void api.pet.clearBubble()
    }, bubble.autoHideMs)
    return () => clearTimeout(timer)
  }, [bubble, paused])

  useEffect(() => {
    if (runtime?.locked) setBubble(null)
  }, [runtime?.locked])

  if (!runtime || !runtime.loggedIn) return <div className="pet-root" />

  const size = SIZE_PX[runtime.settings.size] || 190
  const builtin = runtime.settings.builtinId === 'custom' ? 'blue' : runtime.settings.builtinId
  const custom = runtime.customImageUrl
  const showCustom = !runtime.locked && runtime.settings.builtinId === 'custom' && custom
  const modeLabel = runtime.locked ? t("已锁定") : runtime.mode === 'plan' ? t("计划") : t("经济")
  const visibleBubble = runtime.locked ? null : bubble
  const bubbleText =
    visibleBubble && runtime.hideAmounts
      ? visibleBubble.text.replace(/\d/g, '•')
      : visibleBubble?.text

  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>): void => {
    if (runtime.locked || event.button !== 0) return
    event.currentTarget.setPointerCapture(event.pointerId)
    pointer.current = {
      x: event.screenX,
      y: event.screenY,
      moved: false,
      active: true
    }
    void api.pet.setIgnore(false)
  }

  const onPointerMove = (event: React.PointerEvent<HTMLDivElement>): void => {
    if (runtime.locked || !pointer.current.active) return
    const dx = event.screenX - pointer.current.x
    const dy = event.screenY - pointer.current.y
    if (!pointer.current.moved && Math.hypot(dx, dy) > 5) {
      pointer.current.moved = true
      setDragging(true)
      void api.pet.dragStart()
    }
    if (pointer.current.moved) api.pet.dragMove()
  }

  const endPointer = (event: React.PointerEvent<HTMLDivElement>): void => {
    if (runtime.locked) return
    if (!pointer.current.active) return
    pointer.current.active = false
    try {
      event.currentTarget.releasePointerCapture(event.pointerId)
    } catch {
      // ignore
    }
    if (pointer.current.moved) {
      setDragging(false)
      void api.pet.dragEnd()
    } else {
      void api.pet.context().then((value) => {
        setRuntime(value)
        if (value.bubble) setBubble(value.bubble)
      })
    }
  }

  const act = async (action: PetAction): Promise<void> => {
    if (action.kind === 'dismiss') {
      setBubble(null)
      void api.pet.clearBubble()
      return
    }
    if (action.kind !== 'refresh-quotes') setBubble(null)
    try {
      await api.pet.action(action)
    } catch {
      // Main process will surface errors in the bubble; ignore here.
    }
  }

  const closeBubble = (): void => {
    setBubble(null)
    void api.pet.clearBubble()
  }

  return (
    <div
      className={`pet-root ${dragging ? 'dragging' : ''} ${runtime.locked ? 'locked' : ''} ${
        runtime.hideAmounts ? 'hide-amounts' : ''
      } ${runtime.paused ? 'paused' : ''}`}
    >
      {visibleBubble ? (
        <div
          className={`pet-bubble bubble-hit tone-${visibleBubble.tone || 'info'}`}
          onMouseEnter={() => setPaused(true)}
          onMouseLeave={() => setPaused(false)}
        >
          <div className="pet-bubble-head">
            {visibleBubble.title ? <strong>{localizeGeneratedText(visibleBubble.title)}</strong> : <span />}
            <button type="button" aria-label={t("关闭")} onClick={closeBubble}>
              <X size={13} />
            </button>
          </div>
          <p>{localizeGeneratedText(bubbleText)}</p>
          {visibleBubble.actions.length ? (
            <div className="pet-bubble-actions">
              {visibleBubble.actions.map((action) => (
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
          className={`pet-hit pet-sprite ${dragging ? 'dragging' : ''} ${runtime.locked ? 'locked' : ''}`}
          style={{ width: size, height: size }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={endPointer}
          onPointerCancel={endPointer}
          onContextMenu={(event) => {
            event.preventDefault()
            void api.pet.contextMenu()
          }}
          onDoubleClick={() => void api.app.openMain()}
          title={runtime.locked ? t("应用已锁定 · 右键菜单") : t("点击交流 · 拖动移动 · 右键菜单")}
        >
          {showCustom ? (
            <img src={custom} alt={t("桌宠")} draggable={false} />
          ) : (
            <Mascot variant={builtin} mood={runtime.locked ? 'sleepy' : 'happy'} />
          )}
          <span className={`pet-mode-chip ${runtime.locked ? 'locked' : ''}`}>{modeLabel}</span>
        </div>
      </div>
    </div>
  )
}
