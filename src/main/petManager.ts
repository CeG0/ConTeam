import { t } from '../shared/i18n'
import { searchConnectionKey } from '../shared/aiContracts'
import { BrowserWindow, Menu, dialog, nativeImage, screen, app, type Display } from 'electron'
import { join } from 'node:path'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { inspectPetImage, PET_IMAGE_MAX_BYTES } from './petImage'
import { associatedPetCon, petName } from '../shared/petChat'
import { PET_MOTION_KEYWORD_LIMIT, PET_MOTION_KINDS, PET_MOTION_PROMPT_LIMIT, validatePetMotionTarget } from '../shared/petMotions'
import { stat, readFile, writeFile, rm, copyFile } from 'node:fs/promises'
import type {
  AppState,
  NavigatePayload,
  PetAction,
  PetBubble,
  PetEdgeRuntime,
  PetEdgeSide,
  PetEdgeSource,
  PetEdgeUpdate,
  PetMotionTarget,
  PetMotionUpdate,
  PetRuntime,
  PetSettings,
  Settings
} from '../shared/types'
import { buildDerived } from './portfolio'
import { localDateKey } from '../shared/plans'
import { formatCNY, formatPercent } from '../shared/money'
import { ensureDataDirs, paths, resourcePath } from './paths'
import { loadRoute } from './windows'
import { showSystemNotification } from './notifications'
import { clamp } from './util'
import {
  PET_CHAT_HEIGHT,
  PET_EDGE_SNAP_PX,
  PET_SPRITE_SIZES,
  PET_WINDOW_HEIGHT,
  PET_WINDOW_WIDTH,
  adjacentEdge,
  bubbleSafeFrame,
  clampForOffscreen,
  hiddenPosition,
  nearestEdge,
  peekPosition,
  petAnchorY,
  petSpriteRect,
  windowYFromAnchor
} from '../shared/petGeometry'
import {
  edgeMirrorForSide,
  edgeSourceForSide,
  isPetEdgeImageName,
  validatePetEdgeSource,
  validatePetEdgeUpdate
} from '../shared/petEdge'
import { PET_SAMPLE_DIR, PET_SAMPLE_FILES } from '../shared/petSamples'

const PET_SIZES_PX: Record<string, number> = PET_SPRITE_SIZES
const IDLE_TICK_MS = 1000

export interface PetManagerDeps {
  getState: () => AppState
  isLoggedIn: () => boolean
  isMainVisible: () => boolean
  updateSettings: (mutate: (settings: Settings) => void) => Promise<void>
  refreshQuotes: () => Promise<void>
  openMain: (payload?: NavigatePayload) => void
  quit: () => void
  snoozeReminders: () => Promise<void>
  muteToday: () => Promise<void>
}

function bubbleId(): string {
  return `bubble-${Date.now()}`
}

export class PetManager {
  private window: BrowserWindow | null = null
  private visible = false
  private lastBubble: PetBubble | null = null
  private dragTimer: NodeJS.Timeout | null = null
  private hoverTimer: NodeJS.Timeout | null = null
  private lastIgnore = true
  private dragging = false
  private locked = false
  private dragStartCursor = { x: 0, y: 0 }
  private dragStartPos = { x: 0, y: 0 }
  private displayListenersBound = false
  private imageCache = new Map<string, { url: string; durationMs: number }>()
  private keywordMotion: PetRuntime['keywordMotion']
  private motionTimer: NodeJS.Timeout | undefined
  private edgeSide: PetEdgeSide | null = null
  private edgePhase: 'detached' | 'attached' | 'attaching' | 'peeking' | 'retracting' | 'revealing' = 'detached'
  private edgeAnimTimer: NodeJS.Timeout | null = null
  private edgeAnimToken = 0
  private peekArmed = true
  private peekExitTicks = 0
  private hoverOverPet = false
  private idleTimer: NodeJS.Timeout | null = null
  private lastActivityAt = Date.now()
  private pendingBubble: PetBubble | null = null
  private pendingBubbleHeight = PET_WINDOW_HEIGHT

  private chatLifecycle = { cancel: () => {}, settingsChanged: () => {} }
  setChatLifecycle(handlers: typeof this.chatLifecycle): void {
    this.chatLifecycle = handlers
  }
  constructor(private readonly deps: PetManagerDeps) {}

  private displayFor(bounds: { x: number; y: number; width: number; height: number }): Display {
    const match =
      typeof screen.getDisplayMatching === 'function'
        ? screen.getDisplayMatching(bounds)
        : undefined
    if (match) return match
    const sprite = petSpriteRect(bounds, this.sizePx())
    return screen.getDisplayNearestPoint({
      x: sprite.x + sprite.width / 2,
      y: sprite.y + sprite.height / 2
    })
  }

  private sizePx(): number {
    return PET_SIZES_PX[this.petSettings().size] || 190
  }

  private resizeForBubble(clampToArea: boolean): void {
    if (!this.window || this.window.isDestroyed()) return
    const bounds = this.window.getBounds()
    const area = this.displayFor(bounds).workArea
    const targetHeight =
      this.lastBubble?.kind === 'chat' || this.pendingBubble?.kind === 'chat'
        ? PET_CHAT_HEIGHT
        : PET_WINDOW_HEIGHT
    const width = Math.min(PET_WINDOW_WIDTH, area.width)
    const height = Math.min(targetHeight, area.height)
    if (!clampToArea && bounds.height === height && bounds.width === width) return
    if (clampToArea) {
      this.window.setBounds(bubbleSafeFrame(bounds, height, area))
      return
    }
    const anchorY = petAnchorY(bounds.y, bounds.height)
    const x = Math.round(clamp(bounds.x, area.x, area.x + area.width - width))
    const y = Math.round(
      clamp(windowYFromAnchor(anchorY, height), area.y, area.y + area.height - height)
    )
    this.window.setBounds({ width, height, x, y })
  }

  private frameForBubble(): void {
    this.resizeForBubble(true)
  }

  openChat(): void {
    if (this.locked || this.dragging || !this.canShow()) return
    this.ensureRevealedImmediately(PET_CHAT_HEIGHT)
    this.markActivity()
    if (this.lastBubble?.kind === 'chat') {
      this.frameForBubble()
      this.window?.show()
      this.window?.focus()
      this.pushRuntime()
      return
    }
    const last = [...this.deps.getState().petChat]
      .reverse()
      .find((message) => message.role === 'assistant')
    this.showChat(
      last?.content || t('有什么想聊的吗？我在这里陪你。'),
      false,
      false,
      last?.truncated,
      !last,
      last?.sources?.length ? { sources: last.sources, searchedAt: last.searchedAt || '', context: '' } : undefined
    )
    this.window?.show()
    this.window?.focus()
  }

  showChat(text: string, busy = false, error = false, truncated = false, system = false, search?: import('./aiWebSearch').SearchResult): void {
    if (this.locked || !this.canShow() || (this.dragging && this.lastBubble?.kind !== 'chat')) return
    if (!this.dragging) this.ensureRevealedImmediately(PET_CHAT_HEIGHT)
    this.markActivity()
    this.sendBubble({
      id: `pet-chat-${randomUUID()}`,
      kind: 'chat',
      title: t('AI 对话'),
      text,
      busy,
      error,
      truncated,
      system,
      sources: search?.sources,
      searchedAt: search?.searchedAt,
      actions: [],
      tone: error ? 'warn' : 'info'
    })
    if (!this.dragging) this.frameForBubble()
  }

  private reclamp(): void {
    if (!this.window || this.window.isDestroyed()) return
    const bounds = this.window.getBounds()
    const area = this.displayFor(bounds).workArea
    const size = this.sizePx()
    this.cancelEdgeAnimation()
    if (this.edgeSide) {
      const side = this.edgeSide
      const position =
        this.edgePhase === 'peeking'
          ? peekPosition(bounds, size, side, area)
          : hiddenPosition(bounds, size, side, area)
      const target = { x: position.x, y: windowYFromAnchor(position.anchorY, bounds.height) }
      this.window.setPosition(target.x, target.y)
      if (this.edgePhase !== 'peeking') this.edgePhase = 'attached'
      void this.persistPosition(target.x, position.anchorY, side)
    } else {
      const position = clampForOffscreen(bounds, size, area)
      if (position.x !== bounds.x || position.y !== bounds.y) {
        this.window.setPosition(position.x, position.y)
        void this.persistPosition(position.x, petAnchorY(position.y, bounds.height), null)
      }
    }
    this.pushRuntime()
  }

  private petSettings(): PetSettings {
    return this.deps.getState().settings.pet
  }

  private canShow(): boolean {
    return this.deps.isLoggedIn() && this.petSettings().enabled
  }

  private computePosition(): { x: number; y: number } {
    const pet = this.petSettings()
    const primary = screen.getPrimaryDisplay().workArea
    const saved =
      pet.x !== undefined && pet.y !== undefined
        ? { x: pet.x, y: pet.y }
        : {
            x: primary.x + primary.width - PET_WINDOW_WIDTH - 24,
            y: primary.y + primary.height - PET_WINDOW_HEIGHT - 24
          }
    const bounds = { x: saved.x, y: saved.y, width: PET_WINDOW_WIDTH, height: PET_WINDOW_HEIGHT }
    const size = this.sizePx()
    const area = this.displayFor(bounds).workArea
    if (pet.enabled && pet.edge.enabled && pet.edge.snappedSide) {
      const position = hiddenPosition(bounds, size, pet.edge.snappedSide, area)
      return { x: position.x, y: windowYFromAnchor(position.anchorY, PET_WINDOW_HEIGHT) }
    }
    return clampForOffscreen(bounds, size, area)
  }

  private markActivity(): void {
    this.lastActivityAt = Date.now()
  }

  private async persistPosition(
    x: number,
    anchorY: number,
    side: PetEdgeSide | null
  ): Promise<void> {
    await this.deps.updateSettings((settings) => {
      settings.pet.x = x
      settings.pet.y = anchorY
      if (side) settings.pet.edge.snappedSide = side
      else delete settings.pet.edge.snappedSide
    })
  }

  private cancelEdgeAnimation(): void {
    if (this.edgeAnimTimer) clearInterval(this.edgeAnimTimer)
    this.edgeAnimTimer = null
    this.edgeAnimToken += 1
  }

  private animateWindowTo(
    target: { x: number; y: number },
    durationMs: number,
    done?: () => void
  ): void {
    if (!this.window || this.window.isDestroyed()) {
      done?.()
      return
    }
    this.cancelEdgeAnimation()
    const token = this.edgeAnimToken
    const start = this.window.getPosition()
    const startedAt = Date.now()
    if (durationMs <= 0) {
      this.window.setPosition(target.x, target.y)
      done?.()
      return
    }
    const tick = (): void => {
      if (token !== this.edgeAnimToken) return
      if (!this.window || this.window.isDestroyed()) {
        this.cancelEdgeAnimation()
        return
      }
      const t = Math.min(1, (Date.now() - startedAt) / durationMs)
      const eased = 1 - Math.pow(1 - t, 3)
      this.window.setPosition(
        Math.round(start[0] + (target.x - start[0]) * eased),
        Math.round(start[1] + (target.y - start[1]) * eased)
      )
      if (t >= 1) {
        if (this.edgeAnimTimer) clearInterval(this.edgeAnimTimer)
        this.edgeAnimTimer = null
        done?.()
      }
    }
    this.edgeAnimTimer = setInterval(tick, 16)
    this.edgeAnimTimer.unref()
    tick()
  }

  private edgeImage(side: PetEdgeSide): { url: string; durationMs: number } | undefined {
    const source = edgeSourceForSide(side)
    const edge = this.petSettings().edge
    const filename = source === 'horizontal' ? edge.horizontalImage : edge.verticalImage
    if (!filename || !isPetEdgeImageName(filename)) return undefined
    return this.petImage(join(paths.petsDir(), filename))
  }

  private runtimeEdge(): PetEdgeRuntime | undefined {
    if (!this.edgeSide || this.edgePhase === 'detached' || this.edgePhase === 'peeking') {
      return undefined
    }
    return {
      side: this.edgeSide,
      peeking: false,
      animating:
        this.edgePhase === 'attaching' ||
        this.edgePhase === 'retracting' ||
        this.edgePhase === 'revealing',
      imageUrl: this.edgeImage(this.edgeSide)?.url,
      mirror: edgeMirrorForSide(this.edgeSide)
    }
  }

  private attachEdge(side: PetEdgeSide, animate = true, persist = true): void {
    if (!this.window || this.window.isDestroyed()) return
    const bounds = this.window.getBounds()
    const area = this.displayFor(bounds).workArea
    const position = hiddenPosition(bounds, this.sizePx(), side, area)
    const target = { x: position.x, y: windowYFromAnchor(position.anchorY, bounds.height) }
    this.cancelEdgeAnimation()
    this.edgeSide = side
    this.edgePhase = 'attaching'
    this.peekArmed = false
    this.pendingBubble = null
    this.markActivity()
    this.pushRuntime()
    if (persist) void this.persistPosition(target.x, position.anchorY, side)
    const distance = Math.hypot(target.x - bounds.x, target.y - bounds.y)
    const duration = animate ? Math.min(420, Math.max(180, 180 + distance * 0.2)) : 0
    this.animateWindowTo(target, duration, () => {
      if (this.edgeSide !== side) return
      this.edgePhase = 'attached'
      this.pushRuntime()
    })
  }

  private startPeek(): void {
    if (!this.window || !this.edgeSide || this.edgePhase !== 'attached') return
    const side = this.edgeSide
    const bounds = this.window.getBounds()
    const area = this.displayFor(bounds).workArea
    const position = peekPosition(bounds, this.sizePx(), side, area)
    const target = { x: position.x, y: windowYFromAnchor(position.anchorY, bounds.height) }
    this.edgePhase = 'revealing'
    this.peekExitTicks = 0
    this.markActivity()
    this.pushRuntime()
    void this.persistPosition(target.x, position.anchorY, side)
    this.animateWindowTo(target, 180, () => {
      if (this.edgeSide !== side) return
      this.edgePhase = 'peeking'
      this.pushRuntime()
    })
  }

  private retractToEdge(): void {
    if (!this.window || !this.edgeSide) return
    const side = this.edgeSide
    const bounds = this.window.getBounds()
    const area = this.displayFor(bounds).workArea
    const position = hiddenPosition(bounds, this.sizePx(), side, area)
    const target = { x: position.x, y: windowYFromAnchor(position.anchorY, bounds.height) }
    this.edgePhase = 'retracting'
    this.peekExitTicks = 0
    this.pushRuntime()
    void this.persistPosition(target.x, position.anchorY, side)
    this.animateWindowTo(target, 180, () => {
      if (this.edgeSide !== side) return
      this.edgePhase = 'attached'
      this.peekArmed = true
      this.pushRuntime()
    })
  }

  private ensureRevealedImmediately(height: number): void {
    if (!this.window || this.window.isDestroyed() || !this.edgeSide) return
    const bounds = this.window.getBounds()
    const area = this.displayFor(bounds).workArea
    const frame = bubbleSafeFrame(bounds, height, area)
    this.cancelEdgeAnimation()
    this.window.setBounds(frame)
    this.edgeSide = null
    this.edgePhase = 'detached'
    this.pendingBubble = null
    this.peekArmed = true
    this.markActivity()
    void this.persistPosition(frame.x, petAnchorY(frame.y, frame.height), null)
    this.pushRuntime()
  }

  private startIdleWatch(): void {
    this.stopIdleWatch()
    this.idleTimer = setInterval(() => this.checkIdleHide(), IDLE_TICK_MS)
    this.idleTimer.unref()
  }

  private stopIdleWatch(): void {
    if (this.idleTimer) clearInterval(this.idleTimer)
    this.idleTimer = null
  }

  private canPeek(): boolean {
    return (
      this.visible &&
      !this.locked &&
      !this.dragging &&
      !this.lastBubble &&
      !this.pendingBubble &&
      this.petSettings().edge.enabled &&
      this.petSettings().edge.peek
    )
  }

  private checkIdleHide(): void {
    if (!this.window || this.window.isDestroyed() || !this.visible || this.locked || this.dragging) {
      return
    }
    if (this.edgeSide || this.hoverOverPet || this.lastBubble || this.pendingBubble) return
    if (this.deps.isMainVisible()) return
    const edge = this.petSettings().edge
    if (!edge.enabled || !edge.idleHide) return
    if (Date.now() - this.lastActivityAt < edge.idleHideSeconds * 1000) return
    const bounds = this.window.getBounds()
    const area = this.displayFor(bounds).workArea
    const side = nearestEdge(petSpriteRect(bounds, this.sizePx()), area)
    this.attachEdge(side, true, true)
  }

  private ensureWindow(): BrowserWindow {
    if (this.window && !this.window.isDestroyed()) return this.window
    const pet = this.petSettings()
    const position = this.computePosition()
    const window = new BrowserWindow({
      width: PET_WINDOW_WIDTH,
      height: PET_WINDOW_HEIGHT,
      x: position.x,
      y: position.y,
      transparent: true,
      frame: false,
      hasShadow: false,
      resizable: false,
      movable: true,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      alwaysOnTop: pet.pinned,
      show: false,
      backgroundColor: '#00000000',
      icon: resourcePath('app-icon.png'),
      webPreferences: {
        preload: join(__dirname, '../preload/index.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        backgroundThrottling: false,
        imageAnimationPolicy: 'animate',
        devTools: !app.isPackaged
      }
    })
    window.setMenuBarVisibility(false)
    window.setSkipTaskbar(true)
    window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    window.webContents.on('will-navigate', (event) => event.preventDefault())
    window.setAlwaysOnTop(pet.pinned, 'screen-saver')
    window.setIgnoreMouseEvents(true, { forward: true })
    window.once('ready-to-show', () => {
      if (this.visible) {
        if (this.lastBubble?.kind === 'chat') {
          window.show()
          window.focus()
        } else window.showInactive()
      }
    })
    window.on('closed', () => {
      this.window = null
    })
    loadRoute(window, 'pet')
    this.window = window
    if (pet.edge.enabled && pet.edge.snappedSide) {
      this.edgeSide = pet.edge.snappedSide
      this.edgePhase = 'attached'
      this.peekArmed = false
    }
    if (!this.displayListenersBound) {
      this.displayListenersBound = true
      screen.on('display-metrics-changed', () => this.reclamp())
      screen.on('display-added', () => this.reclamp())
      screen.on('display-removed', () => this.reclamp())
    }
    return window
  }

  show(): void {
    if (!this.canShow()) return
    const window = this.ensureWindow()
    this.visible = true
    this.lastIgnore = true
    this.hoverOverPet = false
    this.markActivity()
    window.setIgnoreMouseEvents(true, { forward: true })
    window.showInactive()
    window.setAlwaysOnTop(this.petSettings().pinned, 'screen-saver')
    this.startHoverWatch()
    this.startIdleWatch()
    this.pushRuntime()
  }

  hide(): void {
    this.chatLifecycle.cancel()
    this.clearKeywordMotion()
    this.stopDrag()
    this.stopIdleWatch()
    this.cancelEdgeAnimation()
    this.dragging = false
    this.pendingBubble = null
    this.edgeSide = null
    this.edgePhase = 'detached'
    this.peekArmed = true
    if (this.lastBubble?.kind === 'chat') this.lastBubble = null
    if (this.window && !this.window.isDestroyed()) {
      const bounds = this.window.getBounds()
      const area = this.displayFor(bounds).workArea
      const frame = bubbleSafeFrame(bounds, PET_WINDOW_HEIGHT, area)
      this.window.setBounds(frame)
      void this.persistPosition(frame.x, petAnchorY(frame.y, frame.height), null)
    } else {
      this.resizeForBubble(false)
    }
    this.visible = false
    this.stopHoverWatch()
    if (this.window && !this.window.isDestroyed()) this.window.hide()
    this.pushRuntime()
  }

  destroy(): void {
    this.chatLifecycle.cancel()
    this.clearKeywordMotion()
    this.stopDrag()
    this.stopHoverWatch()
    this.stopIdleWatch()
    this.cancelEdgeAnimation()
    this.pendingBubble = null
    this.edgeSide = null
    this.edgePhase = 'detached'
    this.lastBubble = null
    this.visible = false
    if (this.window && !this.window.isDestroyed()) this.window.destroy()
    this.window = null
  }

  /**
   * The transparent window would otherwise block the desktop, while
   * setIgnoreMouseEvents(true, { forward: true }) does not reliably deliver
   * mousemove events on Windows. Poll the cursor and toggle the OS-level
   * hit-test based on the pet / bubble rectangles instead.
   */
  private startHoverWatch(): void {
    this.stopHoverWatch()
    this.hoverTimer = setInterval(() => this.updateHoverState(), 90)
    this.updateHoverState()
  }

  private stopHoverWatch(): void {
    if (this.hoverTimer) clearInterval(this.hoverTimer)
    this.hoverTimer = null
  }

  private updateHoverState(): void {
    if (!this.window || this.window.isDestroyed() || !this.visible) return
    if (this.dragging) {
      this.hoverOverPet = true
      this.markActivity()
      this.applyIgnore(false)
      return
    }
    const bounds = this.window.getBounds()
    const cursor = screen.getCursorScreenPoint()
    const size = this.sizePx()
    const currentSprite = petSpriteRect(bounds, size, 6)
    const over = (rect: { x: number; y: number; width: number; height: number }, pad = 0): boolean =>
      cursor.x >= rect.x - pad &&
      cursor.x <= rect.x + rect.width + pad &&
      cursor.y >= rect.y - pad &&
      cursor.y <= rect.y + rect.height + pad
    const overBubble =
      Boolean(this.lastBubble) &&
      cursor.x >= bounds.x + 8 &&
      cursor.x <= bounds.x + bounds.width - 8 &&
      cursor.y >= bounds.y &&
      cursor.y <= currentSprite.y - 2
    const overPet = over(currentSprite)
    this.hoverOverPet = overPet || overBubble
    if (this.hoverOverPet) this.markActivity()

    if (
      this.edgePhase === 'attaching' ||
      this.edgePhase === 'retracting' ||
      this.edgePhase === 'revealing'
    ) {
      this.applyIgnore(!overPet)
      return
    }

    if (this.edgePhase === 'attached' && this.edgeSide) {
      if (overPet) {
        this.applyIgnore(false)
        if (this.peekArmed && this.canPeek()) this.startPeek()
      } else {
        this.peekArmed = true
        this.applyIgnore(true)
      }
      return
    }

    if (this.edgePhase === 'peeking' && this.edgeSide) {
      const area = this.displayFor(bounds).workArea
      const target = peekPosition(bounds, size, this.edgeSide, area)
      const targetSprite = petSpriteRect(
        {
          x: target.x,
          y: windowYFromAnchor(target.anchorY, bounds.height),
          width: bounds.width,
          height: bounds.height
        },
        size,
        24
      )
      if (overPet || overBubble || over(targetSprite)) {
        this.peekExitTicks = 0
        this.applyIgnore(false)
      } else {
        this.peekExitTicks += 1
        this.applyIgnore(true)
        if (this.peekExitTicks >= 2) this.retractToEdge()
      }
      return
    }

    this.applyIgnore(!(overPet || overBubble))
  }

  private applyIgnore(ignore: boolean): void {
    if (this.lastIgnore === ignore) return
    this.lastIgnore = ignore
    if (this.window && !this.window.isDestroyed()) {
      try {
        this.window.setIgnoreMouseEvents(ignore, { forward: true })
      } catch {
        // ignore
      }
    }
  }

  async applySettings(): Promise<void> {
    this.chatLifecycle.settingsChanged()
    const pet = this.petSettings()
    if (!this.motionsActive()) this.clearKeywordMotion()
    if (this.window && !this.window.isDestroyed()) {
      this.window.setAlwaysOnTop(pet.pinned, 'screen-saver')
    }
    if (!pet.enabled) {
      this.hide()
      return
    }
    if (this.edgeSide) {
      const source = edgeSourceForSide(this.edgeSide)
      const filename =
        source === 'horizontal' ? pet.edge.horizontalImage : pet.edge.verticalImage
      if (!pet.edge.enabled || !filename) {
        this.ensureRevealedImmediately(PET_WINDOW_HEIGHT)
      } else if (!pet.edge.peek && this.edgePhase === 'peeking') {
        this.retractToEdge()
      } else if (this.edgePhase === 'attached' || this.edgePhase === 'attaching') {
        this.attachEdge(this.edgeSide, false, false)
      }
    }
    if (this.canShow()) this.show()
    else this.pushRuntime()
    this.markActivity()
  }

  async setActiveMode(mode: PetSettings['activeMode']): Promise<void> {
    if (this.petSettings().activeMode === mode) return
    await this.deps.updateSettings((settings) => {
      settings.pet.activeMode = mode
    })
    this.pushRuntime()
  }

  private async updatePet(mutate: (pet: PetSettings) => void): Promise<void> {
    await this.deps.updateSettings((settings) => mutate(settings.pet))
    await this.applySettings()
  }

  setLocked(locked: boolean): void {
    this.locked = locked
    if (locked) {
      this.chatLifecycle.cancel()
      this.clearKeywordMotion()
      this.stopDrag()
      this.stopIdleWatch()
      this.dragging = false
      this.lastBubble = null
      this.pendingBubble = null
      this.cancelEdgeAnimation()
      if (this.edgeSide) this.ensureRevealedImmediately(PET_WINDOW_HEIGHT)
      this.edgeSide = null
      this.edgePhase = 'detached'
      this.peekArmed = true
      this.resizeForBubble(false)
    } else {
      this.markActivity()
      this.startIdleWatch()
    }
    this.pushRuntime()
  }

  private petImage(imagePath?: string): { url: string; durationMs: number } | undefined {
    if (!imagePath) return undefined
    if (this.imageCache.has(imagePath)) return this.imageCache.get(imagePath)
    try {
      if (!existsSync(imagePath)) return undefined
      if (statSync(imagePath).size > PET_IMAGE_MAX_BYTES) return undefined
      const bytes = readFileSync(imagePath)
      const { mime, durationMs } = inspectPetImage(bytes)
      const image = { url: `data:${mime};base64,${bytes.toString('base64')}`, durationMs }
      this.imageCache.set(imagePath, image)
      return image
    } catch {
      return undefined
    }
  }

  private clearKeywordMotion(): void {
    clearTimeout(this.motionTimer)
    this.motionTimer = undefined
    this.keywordMotion = undefined
  }

  private motionsActive(): boolean {
    return !this.locked && !this.edgeSide && this.canShow() && this.petSettings().motions.enabled
  }

  motionCues(): { keywords: string[]; prompt: string } | undefined {
    if (!this.motionsActive()) return undefined
    const { keywords, prompt } = this.petSettings().motions
    const available = keywords.filter(({ image }) => existsSync(join(paths.petsDir(), image)))
    return available.length ? { keywords: available.map(({ keyword }) => keyword), prompt } : undefined
  }

  playKeywordMotion(keyword: string): void {
    if (!this.visible || this.dragging || !this.motionsActive()) return
    const match = this.petSettings().motions.keywords.find((entry) => entry.keyword === keyword)
    const image = match && this.petImage(join(paths.petsDir(), match.image))
    if (!image) return
    this.clearKeywordMotion()
    this.keywordMotion = { id: randomUUID(), imageUrl: image.url }
    this.motionTimer = setTimeout(() => {
      this.clearKeywordMotion()
      this.pushRuntime()
    }, Math.max(1800, image.durationMs))
    this.motionTimer.unref()
    this.pushRuntime()
  }

  runtime(): PetRuntime {
    const {
      systemPrompt: _prompt,
      customImage,
      motions,
      edge: _edgeSettings,
      ...pet
    } = this.petSettings()
    const settings = this.deps.getState().settings
    const privacy = settings.privacy
    const search = settings.ai.webSearchProfiles?.[searchConnectionKey(settings.ai)]
    const loggedIn = this.deps.isLoggedIn()
    const image = loggedIn && pet.builtinId === 'custom' ? this.petImage(customImage) : undefined
    const enabled = this.visible && this.motionsActive()
    const automaticMotionImages: PetRuntime['automaticMotionImages'] = {}
    let clickMotionMs: number | undefined
    if (enabled && !this.deps.isMainVisible()) {
      for (const kind of PET_MOTION_KINDS) {
        const filename = motions.automatic[kind]
        const motion = filename && this.petImage(join(paths.petsDir(), filename))
        if (!motion) continue
        automaticMotionImages[kind] = motion.url
        if (kind === 'click') clickMotionMs = motion.durationMs
      }
    }
    return {
      bubble: this.lastBubble,
      language: this.deps.getState().settings.language,
      mode: pet.mode === 'auto' ? pet.activeMode : pet.mode,
      settings: { ...pet, name: this.locked || !loggedIn ? '' : pet.name },
      customImageUrl: image?.url,
      automaticMotionImages,
      clickMotionMs,
      keywordMotion: enabled ? this.keywordMotion : undefined,
      edge: this.runtimeEdge(),
      loggedIn,
      locked: this.locked,
      paused: this.locked || !this.visible,
      hideAmounts: privacy.hideAmounts,
      hideAiChat: privacy.hideAiChat || (associatedPetCon(pet) === 'health' && privacy.hideHealth),
      webSearch: loggedIn && !this.locked && search?.verifiedAt
        ? { verifiedAt: search.verifiedAt, defaultOn: search.defaultOn, endpoint: search.endpoint } : undefined,
      aiPending: loggedIn && !this.locked
        ? this.deps.getState().aiAutomation?.proposals.filter((item) => item.status === 'pending').length : undefined
    }
  }

  context(): PetRuntime {
    if (this.locked || this.dragging || this.lastBubble?.kind === 'chat') return this.runtime()
    this.ensureRevealedImmediately(PET_WINDOW_HEIGHT)
    this.markActivity()
    const state = this.deps.getState()
    const settings = state.settings
    const derived = buildDerived(state)
    const today = localDateKey()
    const con = associatedPetCon(settings.pet)
    let bubble: PetBubble

    if (con === 'plans') {
      const summary = derived.planSummary
      if (summary.todayDue === 0) {
        bubble = {
          id: bubbleId(),
          title: t('计划Con'),
          text: t('今天没有到期的计划，休息一下吧。想添加新计划吗？'),
          actions: [
            { id: 'open-plans', label: t('打开计划'), kind: 'open-plans' },
            { id: 'dismiss', label: t('知道啦'), kind: 'dismiss' }
          ],
          autoHideMs: 12_000,
          tone: 'info'
        }
      } else if (summary.todayDue > summary.todayDone) {
        const names = summary.todayUnfinished
          .slice(0, 2)
          .map((item) => `「${item.title}」`)
          .join('、')
        bubble = {
          id: bubbleId(),
          title: t('计划Con'),
          text: t('今天的计划完成得怎么样？还有 {0} 项未完成：{1}。有已完成但忘记勾选的吗？', {
            '0': summary.todayDue - summary.todayDone,
            '1': names
          }),
          actions: [
            { id: 'open-plans', label: t('去勾选'), kind: 'open-plans' },
            { id: 'dismiss', label: t('稍后'), kind: 'dismiss' }
          ],
          autoHideMs: 20_000,
          tone: 'warn'
        }
      } else {
        bubble = {
          id: bubbleId(),
          title: t('计划Con'),
          text: t('太好了，今天 {0}/{1} 项计划全部完成！要保持哦。', {
            '0': summary.todayDone,
            '1': summary.todayDue
          }),
          actions: [
            { id: 'open-plans', label: t('查看计划'), kind: 'open-plans' },
            { id: 'dismiss', label: t('关闭'), kind: 'dismiss' }
          ],
          autoHideMs: 10_000,
          tone: 'success'
        }
      }
    } else if (con === 'diet' || con === 'health') {
      bubble = {
        id: bubbleId(),
        title: con === 'diet' ? t('饮食Con') : t('健康Con'),
        text: con === 'diet' ? t('看看食谱和美食信标，或聊聊今天吃什么。') : t('打开健康 Con 查看个人指标与记录。'),
        actions: [{ id: 'open-main', label: con === 'diet' ? t('饮食Con') : t('健康Con'), kind: 'open-main' }],
        autoHideMs: 12_000,
        tone: 'info'
      }
    } else {
      const hasTransactions = state.transactions.some((item) => item.date === today)
      const hasInvestments = state.assets.some((asset) => asset.type === 'investment')
      if (!hasTransactions) {
        bubble = {
          id: bubbleId(),
          title: t('经济Con'),
          text: t('今天还没有记录消费/收入哦，要记一笔吗？顺便看看今天的涨跌情况。'),
          actions: [
            { id: 'add-transaction', label: t('记一笔'), kind: 'add-transaction' },
            { id: 'refresh-quotes', label: t('看涨跌'), kind: 'refresh-quotes' },
            { id: 'open-economy', label: t('打开经济'), kind: 'open-economy' }
          ],
          autoHideMs: 20_000,
          tone: 'info'
        }
      } else {
        const change = derived.delta.hasBaseline
          ? t('资产较 {0} {1}（{2}）', {
              '0': derived.delta.baselineDate,
              '1': formatCNY(derived.delta.changeCNY, settings, { signed: true }),
              '2': formatPercent(derived.delta.changePct, { signed: true })
            })
          : t('还没有历史资产基准')
        bubble = {
          id: bubbleId(),
          title: t('经济Con'),
          text: t('今日支出 {0}，收入 {1}；{2}。{3}', {
            '0': formatCNY(derived.today.expenseCNY, settings),
            '1': formatCNY(derived.today.incomeCNY, settings),
            '2': change,
            '3': hasInvestments ? t('要刷新一下今天的行情吗？') : ''
          }),
          actions: [
            ...(hasInvestments
              ? [{ id: 'refresh-quotes', label: t('刷新行情'), kind: 'refresh-quotes' as const }]
              : []),
            { id: 'open-economy', label: t('打开经济'), kind: 'open-economy' },
            { id: 'dismiss', label: t('关闭'), kind: 'dismiss' }
          ],
          autoHideMs: 15_000,
          tone: 'info'
        }
      }
    }

    bubble.actions.unshift({ id: 'ai-chat', label: t('AI 对话'), kind: 'ai-chat' })
    bubble.actions.push({ id: 'pet-menu', label: t('更多操作'), kind: 'context-menu' })
    this.lastBubble = bubble
    this.frameForBubble()
    return this.runtime()
  }

  sendBubble(bubble: PetBubble): void {
    if (this.locked) return
    if (this.lastBubble?.kind === 'chat' && bubble.kind !== 'chat') return
    if (this.dragging) {
      if (bubble.kind === 'chat' && this.lastBubble?.kind === 'chat' && this.window && !this.window.isDestroyed()) {
        this.lastBubble = bubble
        this.window.webContents.send('pet:bubble', { bubble })
        this.pushRuntime()
      }
      return
    }
    if (!this.canShow()) {
      showSystemNotification(bubble.title || 'ConTeam', bubble.text, () => this.deps.openMain())
      return
    }
    if (this.edgeSide) {
      this.pendingBubble = bubble
      this.pendingBubbleHeight = bubble.kind === 'chat' ? PET_CHAT_HEIGHT : PET_WINDOW_HEIGHT
      this.beginBubbleReveal()
      return
    }
    this.showBubbleNow(bubble)
  }

  private showBubbleNow(bubble: PetBubble): void {
    this.lastBubble = bubble
    const window = this.ensureWindow()
    this.visible = true
    this.frameForBubble()
    window.showInactive()
    this.startHoverWatch()
    this.startIdleWatch()
    window.webContents.send('pet:bubble', { bubble })
    this.markActivity()
    this.pushRuntime()
  }

  private beginBubbleReveal(): void {
    if (!this.window || this.window.isDestroyed() || !this.edgeSide) return
    const side = this.edgeSide
    const bounds = this.window.getBounds()
    const area = this.displayFor(bounds).workArea
    const frame = bubbleSafeFrame(bounds, this.pendingBubbleHeight, area)
    this.edgePhase = 'revealing'
    this.pushRuntime()
    this.animateWindowTo({ x: frame.x, y: frame.y }, 200, () => {
      if (!this.window || this.window.isDestroyed()) return
      this.window.setBounds(frame)
      this.edgeSide = null
      this.edgePhase = 'detached'
      this.peekArmed = true
      void this.persistPosition(frame.x, petAnchorY(frame.y, frame.height), null)
      const bubble = this.pendingBubble
      this.pendingBubble = null
      if (!bubble) {
        if (side) this.attachEdge(side, true, true)
        return
      }
      this.showBubbleNow(bubble)
    })
  }

  clearBubble(): void {
    this.chatLifecycle.cancel()
    const wasRevealing = this.edgePhase === 'revealing' && this.edgeSide
    const side = this.edgeSide
    this.pendingBubble = null
    this.lastBubble = null
    if (wasRevealing && side) {
      this.attachEdge(side, true, true)
    } else if (!this.edgeSide) {
      this.frameForBubble()
    }
    if (this.window && !this.window.isDestroyed()) {
      this.window.webContents.send('pet:bubble', { bubble: null })
    }
    this.pushRuntime()
  }

  pushRuntime(): void {
    if (this.window && !this.window.isDestroyed() && !this.window.webContents.isDestroyed()) {
      this.window.webContents.send('pet:runtime', this.runtime())
    }
  }

  async handleAction(action: PetAction): Promise<void> {
    if (this.locked) return
    if (action.kind === 'ai-chat') {
      this.openChat()
      return
    }
    if (action.kind === 'context-menu') {
      this.contextMenu()
      return
    }
    if (action.kind === 'open-settings') {
      this.clearBubble()
      this.deps.openMain({ page: 'settings', tab: action.payload === 'pet' ? 'pet' : 'ai' })
      return
    }
    if (action.kind === 'snooze') {
      this.clearBubble()
      await this.deps.snoozeReminders()
      return
    }
    if (action.kind === 'mute-today') {
      this.clearBubble()
      await this.deps.muteToday()
      return
    }
    if (action.kind === 'dismiss') {
      this.clearBubble()
      return
    }
    if (action.kind === 'open-economy') {
      this.clearBubble()
      this.deps.openMain({ page: 'economy' })
      return
    }
    if (action.kind === 'open-plans') {
      this.clearBubble()
      this.deps.openMain({ page: 'plans' })
      return
    }
    if (action.kind === 'open-main') {
      this.clearBubble()
      this.deps.openMain({ page: associatedPetCon(this.petSettings()) })
      return
    }
    if (action.kind === 'add-transaction') {
      this.clearBubble()
      this.deps.openMain({ page: 'economy', dialog: 'transaction' })
      return
    }
    if (action.kind === 'refresh-quotes') {
      this.sendBubble({
        id: bubbleId(),
        title: t('经济Con'),
        text: t('正在刷新行情与汇率，稍等一下…'),
        actions: [],
        autoHideMs: 3000,
        tone: 'info'
      })
      try {
        await this.deps.refreshQuotes()
        const runtime = this.context()
        this.pushRuntime()
        if (runtime.bubble) {
          this.sendBubble({
            ...runtime.bubble,
            text: t('行情已刷新。') + runtime.bubble.text
          })
        }
      } catch (error) {
        this.sendBubble({
          id: bubbleId(),
          title: t('行情刷新失败'),
          text: (error as Error).message || t('请检查网络后重试'),
          actions: [{ id: 'dismiss', label: t('知道了'), kind: 'dismiss' }],
          tone: 'warn'
        })
      }
    }
  }

  setIgnore(ignore: boolean): void {
    if (this.window && !this.window.isDestroyed()) {
      try {
        this.window.setIgnoreMouseEvents(ignore, { forward: true })
      } catch {
        // ignore
      }
    }
  }

  dragStart(): void {
    if (
      this.locked || !this.visible || this.dragging || !this.window ||
      this.window.isDestroyed() || this.petSettings().lockPosition
    ) return
    this.dragging = true
    const hadKeywordMotion = Boolean(this.keywordMotion)
    this.clearKeywordMotion()
    this.stopIdleWatch()
    this.cancelEdgeAnimation()
    this.pendingBubble = null
    const hadEdge = Boolean(this.edgeSide)
    this.edgeSide = null
    this.edgePhase = 'detached'
    this.peekArmed = true
    if (this.lastBubble && this.lastBubble.kind !== 'chat') this.clearBubble()
    else if (hadKeywordMotion || hadEdge) this.pushRuntime()
    this.dragStartCursor = screen.getCursorScreenPoint()
    const [x, y] = this.window.getPosition()
    this.dragStartPos = { x, y }
    this.applyIgnore(false)
    this.dragTimer = setInterval(() => {
      if (!this.window || this.window.isDestroyed()) return
      const cursor = screen.getCursorScreenPoint()
      const bounds = this.window.getBounds()
      const proposed = {
        x: Math.round(this.dragStartPos.x + cursor.x - this.dragStartCursor.x),
        y: Math.round(this.dragStartPos.y + cursor.y - this.dragStartCursor.y)
      }
      const area = this.displayFor({ ...bounds, x: proposed.x, y: proposed.y }).workArea
      const position = { ...bounds, ...proposed }
      const clamped = this.lastBubble?.kind === 'chat'
        ? bubbleSafeFrame(position, bounds.height, area)
        : clampForOffscreen(position, this.sizePx(), area)
      this.window.setPosition(clamped.x, clamped.y)
      this.markActivity()
    }, 16)
  }

  dragMove(): void {
    // Movement is polled in the main process while dragging.
  }

  async dragEnd(): Promise<void> {
    this.stopDrag()
    this.dragging = false
    if (!this.window || this.window.isDestroyed()) return
    const chatting = this.lastBubble?.kind === 'chat'
    if (chatting) this.frameForBubble()
    const bounds = this.window.getBounds()
    const area = this.displayFor(bounds).workArea
    const size = this.sizePx()
    const clamped = chatting ? bounds : clampForOffscreen(bounds, size, area)
    this.window.setPosition(clamped.x, clamped.y)
    const sprite = petSpriteRect({ ...bounds, x: clamped.x, y: clamped.y }, size)
    const adjacent = !chatting && this.petSettings().edge.enabled
      ? adjacentEdge(sprite, area, PET_EDGE_SNAP_PX)
      : null
    if (adjacent) {
      this.attachEdge(adjacent, true, true)
    } else {
      this.edgeSide = null
      this.edgePhase = 'detached'
      this.peekArmed = true
      await this.persistPosition(clamped.x, petAnchorY(clamped.y, bounds.height), null)
      this.pushRuntime()
    }
    this.updateHoverState()
    this.markActivity()
  }

  private stopDrag(): void {
    if (this.dragTimer) {
      clearInterval(this.dragTimer)
      this.dragTimer = null
    }
  }

  async updateMotions(update: PetMotionUpdate): Promise<void> {
    await this.deps.updateSettings(({ pet }) => {
      if (this.locked || !this.deps.isLoggedIn()) throw new Error(t('应用已锁定，请先解锁'))
      switch (update?.kind) {
        case 'enabled':
          if (typeof update.enabled !== 'boolean') throw new Error(t('桌宠动作设置无效'))
          pet.motions.enabled = update.enabled
          break
        case 'prompt':
          if (typeof update.prompt !== 'string' || update.prompt.trim().length > PET_MOTION_PROMPT_LIMIT) {
            throw new Error(t('动作提示词最多 {0} 个字符', { '0': PET_MOTION_PROMPT_LIMIT }))
          }
          pet.motions.prompt = update.prompt.trim()
          break
        case 'remove': {
          const target = validatePetMotionTarget(update.target)
          if (target.kind === 'keyword') {
            pet.motions.keywords = pet.motions.keywords.filter(({ keyword }) => keyword !== target.keyword)
          } else {
            delete pet.motions.automatic[target.kind]
          }
          break
        }
        default:
          throw new Error(t('桌宠动作设置无效'))
      }
    })
    this.clearKeywordMotion()
    this.imageCache.clear()
    await this.applySettings()
  }

  chooseImage(): Promise<{ ok: boolean; error?: string; imageUrl?: string }> {
    return this.selectImage()
  }

  async chooseMotion(target: PetMotionTarget): Promise<{ ok: boolean; error?: string; imageUrl?: string }> {
    try {
      return await this.selectImage(validatePetMotionTarget(target))
    } catch (error) {
      return { ok: false, error: (error as Error).message }
    }
  }

  async chooseEdgeImage(source: PetEdgeSource): Promise<{ ok: boolean; error?: string; imageUrl?: string }> {
    try {
      return await this.selectImage(undefined, validatePetEdgeSource(source))
    } catch (error) {
      return { ok: false, error: (error as Error).message }
    }
  }

  async edgePreview(source: PetEdgeSource): Promise<{ ok: boolean; error?: string; imageUrl?: string }> {
    try {
      const valid = validatePetEdgeSource(source)
      const edge = this.petSettings().edge
      const filename = valid === 'horizontal' ? edge.horizontalImage : edge.verticalImage
      if (!filename || !isPetEdgeImageName(filename)) return { ok: false }
      const image = this.petImage(join(paths.petsDir(), filename))
      return image ? { ok: true, imageUrl: image.url } : { ok: false }
    } catch (error) {
      return { ok: false, error: (error as Error).message }
    }
  }

  async updateEdge(input: PetEdgeUpdate): Promise<void> {
    const update = validatePetEdgeUpdate(input)
    let removed: string | null = null
    await this.deps.updateSettings((settings) => {
      if (this.locked || !this.deps.isLoggedIn()) throw new Error(t('应用已锁定，请先解锁'))
      const edge = settings.pet.edge
      switch (update.kind) {
        case 'enabled':
          edge.enabled = update.enabled
          if (!edge.enabled) delete edge.snappedSide
          break
        case 'peek':
          edge.peek = update.enabled
          break
        case 'idle-hide':
          edge.idleHide = update.enabled
          break
        case 'idle-seconds':
          edge.idleHideSeconds = update.seconds
          break
        case 'remove': {
          const filename =
            update.source === 'horizontal' ? edge.horizontalImage : edge.verticalImage
          if (update.source === 'horizontal') delete edge.horizontalImage
          else delete edge.verticalImage
          if (!edge.horizontalImage && !edge.verticalImage) {
            edge.enabled = false
            delete edge.snappedSide
          }
          if (filename) removed = join(paths.petsDir(), filename)
          break
        }
      }
    })
    if (removed) await rm(removed, { force: true }).catch(() => {})
    this.imageCache.clear()
    await this.applySettings()
  }

  async installSamples(): Promise<void> {
    if (this.locked || !this.deps.isLoggedIn()) throw new Error(t('应用已锁定，请先解锁'))
    await ensureDataDirs()
    for (const filename of Object.values(PET_SAMPLE_FILES)) {
      await copyFile(
        resourcePath(PET_SAMPLE_DIR, filename),
        join(paths.petsDir(), filename)
      )
    }
    await this.deps.updateSettings((settings) => {
      if (this.locked || !this.deps.isLoggedIn()) throw new Error(t('应用已锁定，请先解锁'))
      const pet = settings.pet
      pet.edge.horizontalImage = PET_SAMPLE_FILES.horizontal
      pet.edge.verticalImage = PET_SAMPLE_FILES.vertical
      pet.edge.enabled = true
      pet.edge.peek = true
      pet.edge.idleHide = true
      pet.edge.idleHideSeconds = 60
      pet.motions.enabled = true
      pet.motions.automatic.idle = PET_SAMPLE_FILES.idle
      pet.motions.automatic.drag = PET_SAMPLE_FILES.drag
      pet.motions.automatic.click = PET_SAMPLE_FILES.click
    })
    this.imageCache.clear()
    this.clearKeywordMotion()
    await this.applySettings()
  }

  private async selectImage(
    motion?: PetMotionTarget,
    edgeSource?: PetEdgeSource
  ): Promise<{ ok: boolean; error?: string; imageUrl?: string }> {
    if (this.locked || !this.deps.isLoggedIn())
      return { ok: false, error: t('应用已锁定，请先解锁') }
    let target: string | undefined,
      saved = false
    try {
      const result = await dialog.showOpenDialog({
        title: edgeSource
          ? t('选择边缘隐藏图片')
          : motion
            ? t('选择桌宠动作图片')
            : t('选择桌宠图片'),
        properties: ['openFile'],
        filters: [
          { name: t('图片与动图'), extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'apng'] }
        ]
      })
      if (result.canceled || !result.filePaths[0]) return { ok: false }
      if (this.locked || !this.deps.isLoggedIn()) throw new Error(t('应用已锁定，请先解锁'))
      const file = result.filePaths[0],
        info = await stat(file)
      if (info.size > PET_IMAGE_MAX_BYTES) return { ok: false, error: t('图片不能超过 10MB') }
      const original = await readFile(file),
        metadata = inspectPetImage(original)
      let output: Buffer = original,
        extension = metadata.extension
      if (!metadata.preserve) {
        const image = nativeImage.createFromBuffer(original)
        if (image.isEmpty())
          throw new Error(t('无法读取该图片，请选择有效的 PNG/JPG/GIF/WebP/APNG'))
        const size = image.getSize(),
          scale = Math.min(1, 512 / Math.max(size.width, size.height))
        output = (
          scale < 1
            ? image.resize({
                width: Math.max(1, Math.round(size.width * scale)),
                height: Math.max(1, Math.round(size.height * scale)),
                quality: 'best'
              })
            : image
        ).toPNG()
        extension = 'png'
      }
      await ensureDataDirs()
      const filename = `${edgeSource ? `edge-${edgeSource}` : motion ? 'motion' : 'pet'}-${randomUUID()}.${extension}`
      target = join(paths.petsDir(), filename)
      await writeFile(target, output, { flag: 'wx' })
      await this.deps.updateSettings((settings) => {
        if (this.locked || !this.deps.isLoggedIn()) throw new Error(t('应用已锁定，请先解锁'))
        const pet = settings.pet
        if (edgeSource) {
          if (edgeSource === 'horizontal') pet.edge.horizontalImage = filename
          else pet.edge.verticalImage = filename
          pet.edge.enabled = true
        } else if (!motion) {
          pet.customImage = target
          pet.builtinId = 'custom'
        } else if (motion.kind === 'keyword') {
          const entry = pet.motions.keywords.find(({ keyword }) => keyword === motion.keyword)
          if (entry) entry.image = filename
          else {
            if (pet.motions.keywords.length >= PET_MOTION_KEYWORD_LIMIT) {
              throw new Error(t('最多可以添加 {0} 个动作词条', { '0': PET_MOTION_KEYWORD_LIMIT }))
            }
            pet.motions.keywords.push({ keyword: motion.keyword, image: filename })
          }
        } else {
          pet.motions.automatic[motion.kind] = filename
        }
      })
      saved = true
      this.imageCache.clear()
      this.clearKeywordMotion()
      await this.applySettings()
      return { ok: true, imageUrl: this.petImage(target)?.url }
    } catch (error) {
      if (target && !saved) await rm(target, { force: true }).catch(() => {})
      return { ok: false, error: (error as Error).message || t('选择图片失败') }
    }
  }

  contextMenu(): void {
    if (this.locked || !this.deps.isLoggedIn()) {
      Menu.buildFromTemplate([
        { label: t('打开 ConTeam'), click: () => this.deps.openMain() },
        { label: t('退出 ConTeam'), click: () => this.deps.quit() }
      ]).popup({ window: this.window || undefined })
      return
    }
    const pet = this.petSettings()
    const menu = Menu.buildFromTemplate([
      {
        label: t('AI 对话'),
        enabled: !this.locked && this.canShow(),
        click: () => this.openChat()
      },
      {
        label: t('桌宠设定'),
        click: () => {
          this.clearBubble()
          this.deps.openMain({ page: 'settings', tab: 'pet' })
        }
      },
      { type: 'separator' },
      {
        label: t('打开 ConTeam'),
        click: () => this.deps.openMain({ page: 'economy' })
      },
      { type: 'separator' },
      {
        label: t('桌宠模式'),
        submenu: [
          {
            label: t('跟随主界面'),
            type: 'radio',
            checked: pet.mode === 'auto',
            click: () =>
              void this.updatePet((value) => {
                value.mode = 'auto'
              })
          },
          {
            label: t('经济Con'),
            type: 'radio',
            checked: pet.mode === 'economy',
            click: () =>
              void this.updatePet((value) => {
                value.mode = 'economy'
              })
          },
          {
            label: t('计划Con'),
            type: 'radio',
            checked: pet.mode === 'plan',
            click: () =>
              void this.updatePet((value) => {
                value.mode = 'plan'
              })
          }
        ]
      },
      {
        label: t('置顶显示（固定）'),
        type: 'checkbox',
        checked: pet.pinned,
        click: (item) =>
          void this.updatePet((value) => {
            value.pinned = item.checked
          })
      },
      {
        label: t('锁定位置'),
        type: 'checkbox',
        checked: pet.lockPosition,
        click: (item) =>
          void this.updatePet((value) => {
            value.lockPosition = item.checked
          })
      },
      {
        label: t('大小'),
        submenu: [
          {
            label: t('小'),
            type: 'radio',
            checked: pet.size === 'sm',
            click: () =>
              void this.updatePet((v) => {
                v.size = 'sm'
              })
          },
          {
            label: t('中'),
            type: 'radio',
            checked: pet.size === 'md',
            click: () =>
              void this.updatePet((v) => {
                v.size = 'md'
              })
          },
          {
            label: t('大'),
            type: 'radio',
            checked: pet.size === 'lg',
            click: () =>
              void this.updatePet((v) => {
                v.size = 'lg'
              })
          }
        ]
      },
      {
        label: t('更换形象…'),
        click: () => void this.chooseImage()
      },
      { type: 'separator' },
      {
        label: t('稍后 15 分钟'),
        click: () => void this.deps.snoozeReminders()
      },
      {
        label: t('今天静音'),
        click: () => void this.deps.muteToday()
      },
      {
        label: t('隐藏桌宠'),
        click: () =>
          void this.updatePet((value) => {
            value.enabled = false
          })
      },
      {
        label: t('退出 ConTeam'),
        click: () => this.deps.quit()
      }
    ])
    menu.popup({ window: this.window || undefined })
  }

  isVisible(): boolean {
    return this.visible
  }
}
