import { t } from '../shared/i18n'
import { BrowserWindow, Menu, dialog, nativeImage, screen, app } from 'electron'
import { join } from 'node:path'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { inspectPetImage, PET_IMAGE_MAX_BYTES } from './petImage'
import { associatedPetCon, petName } from '../shared/petChat'
import { PET_MOTION_KEYWORD_LIMIT, PET_MOTION_KINDS, PET_MOTION_PROMPT_LIMIT, validatePetMotionTarget } from '../shared/petMotions'
import { stat, readFile, writeFile, rm } from 'node:fs/promises'
import type {
  AppState,
  NavigatePayload,
  PetAction,
  PetBubble,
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

const PET_WINDOW_WIDTH = 380
const PET_WINDOW_HEIGHT = 450
const PET_CHAT_HEIGHT = 640
const PET_SIZES_PX: Record<string, number> = { sm: 140, md: 190, lg: 250 }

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
  private imageCache = new Map<string, { url: string; animated: boolean; durationMs: number }>()
  private keywordMotion: PetRuntime['keywordMotion']
  private motionTimer: NodeJS.Timeout | undefined

  private chatLifecycle = { cancel: () => {}, settingsChanged: () => {} }
  setChatLifecycle(handlers: typeof this.chatLifecycle): void {
    this.chatLifecycle = handlers
  }
  constructor(private readonly deps: PetManagerDeps) {}

  private frameForBubble(): void {
    if (!this.window || this.window.isDestroyed()) return
    const bounds = this.window.getBounds()
    const area = screen.getDisplayNearestPoint({
      x: bounds.x + bounds.width / 2,
      y: bounds.y + bounds.height / 2
    }).workArea
    const height = Math.min(
      this.lastBubble?.kind === 'chat' ? PET_CHAT_HEIGHT : PET_WINDOW_HEIGHT,
      area.height
    )
    const width = Math.min(PET_WINDOW_WIDTH, area.width)
    if (bounds.height === height && bounds.width === width) return
    this.window.setBounds({
      width,
      height,
      x: Math.round(clamp(bounds.x, area.x, area.x + area.width - width)),
      y: Math.round(clamp(bounds.y + bounds.height - height, area.y, area.y + area.height - height))
    })
  }

  openChat(): void {
    if (this.locked || !this.canShow()) return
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
      !last
    )
    this.window?.show()
    this.window?.focus()
  }

  showChat(text: string, busy = false, error = false, truncated = false, system = false): void {
    if (this.locked || !this.canShow()) return
    this.sendBubble({
      id: `pet-chat-${randomUUID()}`,
      kind: 'chat',
      title: t('AI 对话'),
      text,
      busy,
      error,
      truncated,
      system,
      actions: [],
      tone: error ? 'warn' : 'info'
    })
    this.frameForBubble()
  }

  private reclamp(): void {
    if (!this.window || this.window.isDestroyed()) return
    const [x, y] = this.window.getPosition()
    const position = this.clampPosition(x, y)
    if (position.x !== x || position.y !== y) {
      this.window.setPosition(position.x, position.y)
      const savedY = position.y + Math.max(0, this.window.getBounds().height - PET_WINDOW_HEIGHT)
      void this.deps.updateSettings((settings) => {
        settings.pet.x = position.x
        settings.pet.y = savedY
      })
    }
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
    return this.clampPosition(saved.x, saved.y)
  }

  private clampPosition(x: number, y: number): { x: number; y: number } {
    const point = { x: x + PET_WINDOW_WIDTH / 2, y: y + PET_WINDOW_HEIGHT / 2 }
    const display = screen.getDisplayNearestPoint(point)
    const area = display.workArea
    return {
      x: Math.round(clamp(x, area.x, area.x + area.width - PET_WINDOW_WIDTH)),
      y: Math.round(
        clamp(
          y,
          area.y,
          area.y + area.height - (this.window?.getBounds().height || PET_WINDOW_HEIGHT)
        )
      )
    }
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
    window.setIgnoreMouseEvents(true, { forward: true })
    window.showInactive()
    window.setAlwaysOnTop(this.petSettings().pinned, 'screen-saver')
    this.startHoverWatch()
    this.pushRuntime()
  }

  hide(): void {
    this.chatLifecycle.cancel()
    this.clearKeywordMotion()
    if (this.lastBubble?.kind === 'chat') this.lastBubble = null
    this.frameForBubble()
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
      this.applyIgnore(false)
      return
    }
    const bounds = this.window.getBounds()
    const cursor = screen.getCursorScreenPoint()
    const relX = cursor.x - bounds.x
    const relY = cursor.y - bounds.y
    if (relX < -20 || relY < -20 || relX > bounds.width + 20 || relY > bounds.height + 20) {
      this.applyIgnore(true)
      return
    }
    const size = PET_SIZES_PX[this.petSettings().size] || 190
    const petLeft = (bounds.width - size) / 2 - 6
    const petTop = bounds.height - 14 - size - 6
    const petRight = (bounds.width + size) / 2 + 6
    const petBottom = bounds.height - 8
    const overPet = relX >= petLeft && relX <= petRight && relY >= petTop && relY <= petBottom
    const overBubble =
      Boolean(this.lastBubble) &&
      relX >= 8 &&
      relX <= bounds.width - 8 &&
      relY >= 0 &&
      relY <= petTop - 2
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
    if (this.canShow()) this.show()
    else this.pushRuntime()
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
      this.dragging = false
      this.lastBubble = null
      this.frameForBubble()
    }
    this.pushRuntime()
  }

  private petImage(imagePath?: string): { url: string; animated: boolean; durationMs: number } | undefined {
    if (!imagePath) return undefined
    if (this.imageCache.has(imagePath)) return this.imageCache.get(imagePath)
    try {
      if (!existsSync(imagePath)) return undefined
      if (statSync(imagePath).size > PET_IMAGE_MAX_BYTES) return undefined
      const bytes = readFileSync(imagePath)
      const { mime, animated, durationMs } = inspectPetImage(bytes)
      const image = { url: `data:${mime};base64,${bytes.toString('base64')}`, animated, durationMs }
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
    const pet = this.petSettings()
    return !this.locked && this.canShow() && pet.motions.enabled &&
      pet.builtinId === 'custom' && this.petImage(pet.customImage)?.animated === false
  }

  motionCues(): { keywords: string[]; prompt: string } | undefined {
    if (!this.motionsActive()) return undefined
    const { keywords, prompt } = this.petSettings().motions
    const available = keywords.filter(({ image }) => existsSync(join(paths.petsDir(), image)))
    return available.length ? { keywords: available.map(({ keyword }) => keyword), prompt } : undefined
  }

  playKeywordMotion(keyword: string): void {
    if (!this.visible || !this.motionsActive()) return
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
    const { systemPrompt: _prompt, customImage, motions, ...pet } = this.petSettings()
    const privacy = this.deps.getState().settings.privacy
    const loggedIn = this.deps.isLoggedIn()
    const image = loggedIn && pet.builtinId === 'custom' ? this.petImage(customImage) : undefined
    const canEnableMotions = image?.animated === false
    const enabled = canEnableMotions && motions.enabled && !this.locked && this.visible && pet.enabled
    const automaticMotionImages: PetRuntime['automaticMotionImages'] = {}
    let clickMotionMs: number | undefined
    if (enabled && !this.deps.isMainVisible() && !this.lastBubble) {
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
      canEnableMotions,
      automaticMotionImages,
      clickMotionMs,
      keywordMotion: enabled ? this.keywordMotion : undefined,
      loggedIn,
      locked: this.locked,
      paused: this.locked || !this.visible,
      hideAmounts: privacy.hideAmounts,
      hideAiChat: privacy.hideAiChat
    }
  }

  context(): PetRuntime {
    if (this.locked || this.lastBubble?.kind === 'chat') return this.runtime()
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
    } else if (con === 'diet') {
      bubble = {
        id: bubbleId(),
        title: t('饮食Con'),
        text: t('看看食谱和美食信标，或聊聊今天吃什么。'),
        actions: [{ id: 'open-main', label: t('饮食Con'), kind: 'open-main' }],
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
    this.lastBubble = bubble
    if (!this.canShow()) {
      showSystemNotification(bubble.title || 'ConTeam', bubble.text, () => this.deps.openMain())
      return
    }
    const window = this.ensureWindow()
    this.visible = true
    this.frameForBubble()
    window.showInactive()
    this.startHoverWatch()
    window.webContents.send('pet:bubble', { bubble })
  }

  clearBubble(): void {
    this.chatLifecycle.cancel()
    this.lastBubble = null
    this.frameForBubble()
    this.pushRuntime()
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
    if (!this.window || this.window.isDestroyed()) return
    if (this.petSettings().lockPosition) return
    this.stopDrag()
    this.dragging = true
    this.dragStartCursor = screen.getCursorScreenPoint()
    const [x, y] = this.window.getPosition()
    this.dragStartPos = { x, y }
    this.applyIgnore(false)
    this.dragTimer = setInterval(() => {
      if (!this.window || this.window.isDestroyed()) return
      const cursor = screen.getCursorScreenPoint()
      this.window.setPosition(
        Math.round(this.dragStartPos.x + cursor.x - this.dragStartCursor.x),
        Math.round(this.dragStartPos.y + cursor.y - this.dragStartCursor.y)
      )
    }, 16)
  }

  dragMove(): void {
    // Movement is polled in the main process while dragging.
  }

  async dragEnd(): Promise<void> {
    this.stopDrag()
    this.dragging = false
    if (!this.window || this.window.isDestroyed()) return
    const [x, y] = this.window.getPosition()
    const position = this.clampPosition(x, y)
    this.window.setPosition(position.x, position.y)
    const savedY = position.y + Math.max(0, this.window.getBounds().height - PET_WINDOW_HEIGHT)
    await this.deps.updateSettings((settings) => {
      settings.pet.x = position.x
      settings.pet.y = savedY
    })
    this.updateHoverState()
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
          if (update.enabled && (pet.builtinId !== 'custom' || this.petImage(pet.customImage)?.animated !== false)) {
            throw new Error(t('请先上传静态桌宠形象，再启用动作'))
          }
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

  private async selectImage(motion?: PetMotionTarget): Promise<{ ok: boolean; error?: string; imageUrl?: string }> {
    if (this.locked || !this.deps.isLoggedIn())
      return { ok: false, error: t('应用已锁定，请先解锁') }
    let target: string | undefined,
      saved = false
    try {
      const result = await dialog.showOpenDialog({
        title: motion ? t('选择桌宠动作图片') : t('选择桌宠图片'),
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
      const filename = `${motion ? 'motion' : 'pet'}-${randomUUID()}.${extension}`
      target = join(paths.petsDir(), filename)
      await writeFile(target, output, { flag: 'wx' })
      await this.deps.updateSettings((settings) => {
        if (this.locked || !this.deps.isLoggedIn()) throw new Error(t('应用已锁定，请先解锁'))
        const pet = settings.pet
        if (!motion) {
          pet.customImage = target
          pet.builtinId = 'custom'
          if (metadata.animated) pet.motions.enabled = false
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
