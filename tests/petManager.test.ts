import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readFile, mkdir, mkdtemp, rm } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
const h = vi.hoisted(() => ({
  dir: '',
  windows: [] as any[],
  area: { x: 0, y: 0, width: 1280, height: 800 },
  cursor: { x: 0, y: 0 },
  dialog: vi.fn(),
  menu: vi.fn(),
  decode: vi.fn()
}))
vi.mock('electron', () => ({
  app: { isPackaged: true, getAppPath: () => '/unused' },
  dialog: { showOpenDialog: h.dialog },
  nativeImage: { createFromBuffer: h.decode },
  Menu: {
    buildFromTemplate: (items: unknown) => {
      h.menu(items)
      return { popup: vi.fn() }
    }
  },
  screen: {
    getPrimaryDisplay: () => ({ workArea: h.area }),
    getDisplayNearestPoint: () => ({ workArea: h.area }),
    getDisplayMatching: () => ({ workArea: h.area }),
    getCursorScreenPoint: () => ({ ...h.cursor }),
    on: vi.fn()
  },
  BrowserWindow: class {
    destroyed = false
    bounds: any
    webContents = {
      send: vi.fn(),
      isDestroyed: () => false,
      setWindowOpenHandler: vi.fn(),
      on: vi.fn()
    }
    show = vi.fn()
    focus = vi.fn()
    showInactive = vi.fn()
    hide = vi.fn()
    setMenuBarVisibility = vi.fn()
    setSkipTaskbar = vi.fn()
    setAlwaysOnTop = vi.fn()
    setIgnoreMouseEvents = vi.fn()
    once = vi.fn()
    on = vi.fn()
    constructor(options: any) {
      this.bounds = { width: options.width, height: options.height, x: options.x, y: options.y }
      h.windows.push(this)
    }
    isDestroyed() {
      return this.destroyed
    }
    destroy() {
      this.destroyed = true
    }
    getBounds() {
      return { ...this.bounds }
    }
    setBounds(value: any) {
      Object.assign(this.bounds, value)
    }
    getPosition() {
      return [this.bounds.x, this.bounds.y]
    }
    setPosition(x: number, y: number) {
      Object.assign(this.bounds, { x, y })
    }
  }
}))
vi.mock('../src/main/paths', () => ({
  paths: { petsDir: () => join(h.dir, 'pets') },
  ensureDataDirs: async () => {
    await mkdir(join(h.dir, 'pets'), { recursive: true })
  },
  resourcePath: (...parts: string[]) => resolve('resources', ...parts)
}))
vi.mock('../src/main/windows', () => ({ loadRoute: vi.fn() }))
vi.mock('../src/main/notifications', () => ({ showSystemNotification: vi.fn() }))
vi.mock('../src/main/security', () => ({ decryptSecret: () => '', maskSecret: () => '' }))
import { PetManager } from '../src/main/petManager'
import { inspectPetImage, petImageDataUrl } from '../src/main/petImage'
import { testState } from './fixtures'
import { setLanguage } from '../src/shared/i18n'
import { PET_SAMPLE_FILES } from '../src/shared/petSamples'
let manager: PetManager,
  state = testState(),
  failedWrite = false,
  mainVisible = false
beforeEach(async () => {
  h.dir = await mkdtemp(join(process.cwd(), 'test-pet-runtime-'))
  h.windows.length = 0
  h.dialog.mockReset()
  h.menu.mockClear()
  h.decode.mockReset()
  state = testState()
  failedWrite = false
  mainVisible = false
  h.area = { x: 0, y: 0, width: 1280, height: 800 }
  h.cursor = { x: 0, y: 0 }
  manager = new PetManager({
    getState: () => state,
    isLoggedIn: () => true,
    isMainVisible: () => mainVisible,
    updateSettings: async (fn) => {
      if (failedWrite) throw new Error('disk full')
      const next = structuredClone(state)
      fn(next.settings)
      state = next
    },
    refreshQuotes: async () => {},
    openMain: vi.fn(),
    quit: vi.fn(),
    snoozeReminders: async () => {},
    muteToday: async () => {}
  })
})
afterEach(async () => {
  manager.destroy()
  await rm(h.dir, { recursive: true, force: true })
  setLanguage('zh-CN')
})

describe('animated desktop companion assets', () => {
  it.each(['gif', 'webp', 'png'])(
    'preserves every byte/frame of an animated %s upload and runtime data URL',
    async (extension) => {
      const file = resolve(`tests/fixtures/pet-animated.${extension}`),
        input = await readFile(file)
      expect(inspectPetImage(input).animated).toBe(true)
      expect(inspectPetImage(input).durationMs).toBeGreaterThan(0)
      h.dialog.mockResolvedValue({ canceled: false, filePaths: [file] })
      const result = await manager.chooseImage()
      expect(result.ok).toBe(true)
      const saved = await readFile(state.settings.pet.customImage!)
      expect(saved.equals(input)).toBe(true)
      expect(Buffer.from(result.imageUrl!.split(',')[1], 'base64').equals(input)).toBe(true)
      expect(h.decode).not.toHaveBeenCalled()
      expect(state.settings.pet.builtinId).toBe('custom')
    }
  )
  it('retains the existing static image path while resizing portrait images in both dimensions', async () => {
    const png = await readFile(resolve('tests/fixtures/pet-static.png')),
      resize = vi.fn()
    resize.mockReturnValue({ toPNG: () => png })
    h.decode.mockReturnValue({
      isEmpty: () => false,
      getSize: () => ({ width: 1000, height: 2000 }),
      resize
    })
    h.dialog.mockResolvedValue({
      canceled: false,
      filePaths: [resolve('tests/fixtures/pet-static.png')]
    })
    expect((await manager.chooseImage()).ok).toBe(true)
    expect(resize).toHaveBeenCalledWith({ width: 256, height: 512, quality: 'best' })
  })
  it('rejects corrupt containers and oversized data before changing settings', () => {
    const before = structuredClone(state.settings.pet)
    for (const bytes of [
      Buffer.from('GIF89a'),
      Buffer.from('<html>bad</html>'),
      Buffer.alloc(10 * 1024 * 1024 + 1)
    ])
      expect(() => inspectPetImage(bytes)).toThrow()
    expect(state.settings.pet).toEqual(before)
  })
  it('does not commit a new avatar when persistence fails', async () => {
    failedWrite = true
    h.dialog.mockResolvedValue({
      canceled: false,
      filePaths: [resolve('tests/fixtures/pet-animated.gif')]
    })
    expect(await manager.chooseImage()).toMatchObject({ ok: false, error: 'disk full' })
    expect(state.settings.pet.customImage).toBeUndefined()
  })
  it('returns the real GIF mime type and rejects a truncated image', async () => {
    const gif = await readFile(resolve('tests/fixtures/pet-animated.gif'))
    expect(petImageDataUrl(gif)).toMatch(/^data:image\/gif;base64,/)
    expect(() => inspectPetImage(gif.subarray(0, gif.length - 2))).toThrow()
  })
})

describe('companion chat window and quick actions', () => {
  it('adds AI chat and the original native-menu path to the action bubble', () => {
    const runtime = manager.context()
    expect(runtime.bubble?.actions.map((a) => a.kind)).toContain('ai-chat')
    expect(runtime.bubble?.actions.map((a) => a.kind)).toContain('context-menu')
  })
  it('expands chat without moving the avatar off screen and focuses the input window', () => {
    manager.show()
    const window = h.windows[0],
      bottom = window.bounds.y + window.bounds.height
    manager.openChat()
    expect(window.bounds.height).toBe(640)
    expect(window.bounds.y + window.bounds.height).toBe(bottom)
    expect(window.focus).toHaveBeenCalled()
    expect(manager.runtime().bubble?.kind).toBe('chat')
    const reply = manager.runtime().bubble
    manager.sendBubble({ id: 'reminder', text: 'Reminder', actions: [] })
    expect(manager.runtime().bubble).toEqual(reply)
    manager.clearBubble()
    expect(window.bounds.height).toBe(450)
  })
  it('keeps a conversation and accepts its reply while blocking reminders during dragging', async () => {
    const cancel = vi.fn()
    manager.setChatLifecycle({ cancel, settingsChanged: vi.fn() })
    manager.show()
    manager.openChat()
    const window = h.windows[0],
      height = window.bounds.height,
      bottom = window.bounds.y + window.bounds.height
    manager.dragStart()
    expect(cancel).not.toHaveBeenCalled()
    expect(window.bounds.height).toBe(height)
    expect(window.bounds.y + window.bounds.height).toBe(bottom)
    expect(manager.runtime().bubble?.kind).toBe('chat')
    manager.showChat('Reply during drag')
    manager.sendBubble({ id: 'reminder', text: 'Reminder', actions: [] })
    expect(manager.runtime().bubble).toMatchObject({ kind: 'chat', text: 'Reply during drag' })
    window.setPosition(50, 100)
    await manager.dragEnd()
    expect(state.settings.pet.x).toBe(50)
    expect(manager.runtime().bubble).toMatchObject({ kind: 'chat', text: 'Reply during drag' })
    expect(cancel).not.toHaveBeenCalled()
  })
  it('does not save an avatar chosen from a dialog after the app has locked', async () => {
    let finish!: (value: any) => void
    h.dialog.mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = resolve
        })
    )
    const pending = manager.chooseImage()
    manager.setLocked(true)
    finish({ canceled: false, filePaths: [resolve('tests/fixtures/pet-animated.gif')] })
    expect((await pending).ok).toBe(false)
    expect(state.settings.pet.customImage).toBeUndefined()
  })
  it('preserves the chosen image on lock while clearing the chat and private settings', async () => {
    state.settings.pet.name = 'Private name'
    state.settings.pet.systemPrompt = 'Private instructions'
    state.settings.pet.builtinId = 'custom'
    state.settings.pet.customImage = resolve('tests/fixtures/pet-animated.gif')
    const cancel = vi.fn()
    manager.setChatLifecycle({ cancel, settingsChanged: vi.fn() })
    manager.show()
    manager.openChat()
    manager.clearBubble()
    manager.openChat()
    manager.hide()
    manager.openChat()
    manager.setLocked(true)
    expect(cancel.mock.calls.length).toBeGreaterThanOrEqual(3)
    expect(manager.runtime().bubble).toBeNull()
    expect(manager.runtime().settings.name).toBe('')
    expect(manager.runtime().settings).not.toHaveProperty('systemPrompt')
    expect(manager.runtime().customImageUrl).toMatch(/^data:image\/gif/)
    expect(manager.runtime().settings).not.toHaveProperty('motions')
    h.dialog.mockClear()
    expect((await manager.chooseImage()).ok).toBe(false)
    expect(h.dialog).not.toHaveBeenCalled()
  })
  it('uses motions with built-in and animated portraits and pauses automatic actions when the main window opens', async () => {
    const gif = resolve('tests/fixtures/pet-animated.gif')
    h.dialog.mockResolvedValue({ canceled: false, filePaths: [gif] })
    expect((await manager.chooseMotion({ kind: 'idle' })).ok).toBe(true)
    expect((await manager.chooseMotion({ kind: 'keyword', keyword: '庆祝' })).ok).toBe(true)
    await manager.updateMotions({ kind: 'enabled', enabled: true })
    const idle = petImageDataUrl(await readFile(gif))
    expect(manager.runtime().automaticMotionImages?.idle).toEqual(idle)
    expect((await manager.chooseImage()).ok).toBe(true)
    expect(state.settings.pet.motions.enabled).toBe(true)
    await manager.updateMotions({ kind: 'enabled', enabled: false })
    await manager.updateMotions({ kind: 'enabled', enabled: true })
    expect(manager.runtime().customImageUrl).toMatch(/^data:image\/gif/)
    expect(manager.runtime().automaticMotionImages?.idle).toEqual(idle)
    expect(manager.motionCues()?.keywords).toEqual(['庆祝'])
    mainVisible = true
    expect(manager.runtime().automaticMotionImages?.idle).toBeUndefined()
    manager.playKeywordMotion('庆祝')
    expect(manager.runtime().keywordMotion?.imageUrl).toMatch(/^data:image\/gif/)
    mainVisible = false
    expect(manager.context().automaticMotionImages?.idle).toEqual(idle)
    await manager.updateMotions({ kind: 'enabled', enabled: false })
    expect(manager.runtime().keywordMotion).toBeUndefined()
    expect(manager.motionCues()).toBeUndefined()
    expect(state.settings.pet.motions.keywords).toHaveLength(1)
  })
})

describe('edge hiding', () => {
  const gif = resolve('tests/fixtures/pet-animated.gif')

  it('uploads edge images, previews them, and auto-enables edge hiding', async () => {
    h.dialog.mockResolvedValue({ canceled: false, filePaths: [gif] })
    expect((await manager.chooseEdgeImage('horizontal')).ok).toBe(true)
    expect((await manager.chooseEdgeImage('vertical')).ok).toBe(true)
    expect(state.settings.pet.edge.enabled).toBe(true)
    expect(state.settings.pet.edge.horizontalImage).toMatch(
      /^edge-horizontal-[a-f0-9-]{36}\.gif$/
    )
    expect(state.settings.pet.edge.verticalImage).toMatch(/^edge-vertical-[a-f0-9-]{36}\.gif$/)
    expect((await manager.edgePreview('horizontal')).ok).toBe(true)
    await manager.updateEdge({ kind: 'remove', source: 'horizontal' })
    expect(state.settings.pet.edge.horizontalImage).toBeUndefined()
    expect(state.settings.pet.edge.enabled).toBe(true)
    await manager.updateEdge({ kind: 'remove', source: 'vertical' })
    expect(state.settings.pet.edge.verticalImage).toBeUndefined()
    expect(state.settings.pet.edge.enabled).toBe(false)
  })

  it('snaps to the nearest edge on drag end with a quarter visible', async () => {
    vi.useFakeTimers()
    try {
      state.settings.pet.edge.enabled = true
      manager.show()
      const window = h.windows[0]
      h.cursor = { x: 600, y: 600 }
      window.setPosition(-100, 326)
      await manager.dragEnd()
      expect(state.settings.pet.edge.snappedSide).toBe('left')
      expect(state.settings.pet.x).toBe(-237)
      await vi.advanceTimersByTimeAsync(300)
      expect(manager.runtime().edge?.side).toBe('left')
      expect(manager.runtime().edge?.mirror).toBe('none')
    } finally {
      vi.useRealTimers()
    }
  })

  it('peeks out on hover and retracts after the cursor leaves', async () => {
    vi.useFakeTimers()
    try {
      state.settings.pet.edge.enabled = true
      manager.show()
      const window = h.windows[0]
      h.cursor = { x: 600, y: 600 }
      window.setPosition(-100, 326)
      await manager.dragEnd()
      await vi.advanceTimersByTimeAsync(300)
      h.cursor = { x: 20, y: 650 }
      await vi.advanceTimersByTimeAsync(90)
      await vi.advanceTimersByTimeAsync(200)
      expect(manager.runtime().edge).toBeUndefined()
      h.cursor = { x: 600, y: 600 }
      await vi.advanceTimersByTimeAsync(180)
      await vi.advanceTimersByTimeAsync(250)
      expect(manager.runtime().edge?.side).toBe('left')
    } finally {
      vi.useRealTimers()
    }
  })

  it('auto-hides to the nearest edge when idle', async () => {
    vi.useFakeTimers()
    try {
      state.settings.pet.edge.enabled = true
      state.settings.pet.edge.idleHide = true
      state.settings.pet.edge.idleHideSeconds = 10
      h.cursor = { x: 600, y: 600 }
      manager.show()
      await vi.advanceTimersByTimeAsync(11_000)
      expect(state.settings.pet.edge.snappedSide).toBeTruthy()
      await vi.advanceTimersByTimeAsync(300)
      expect(manager.runtime().edge).toBeDefined()
    } finally {
      vi.useRealTimers()
    }
  })

  it('reveals fully before showing a bubble while attached', async () => {
    vi.useFakeTimers()
    try {
      state.settings.pet.edge.enabled = true
      manager.show()
      const window = h.windows[0]
      h.cursor = { x: 600, y: 600 }
      window.setPosition(-100, 326)
      await manager.dragEnd()
      await vi.advanceTimersByTimeAsync(300)
      manager.sendBubble({ id: 'reminder', text: 'Reminder', actions: [] })
      expect(manager.runtime().bubble).toBeNull()
      await vi.advanceTimersByTimeAsync(250)
      expect(manager.runtime().bubble?.id).toBe('reminder')
      expect(window.bounds.x).toBeGreaterThanOrEqual(0)
      expect(window.bounds.y + window.bounds.height).toBeLessThanOrEqual(800)
      expect(state.settings.pet.edge.snappedSide).toBeUndefined()
    } finally {
      vi.useRealTimers()
    }
  })

  it('restores a snapped side and mirrors the right edge', () => {
    state.settings.pet.edge.enabled = true
    state.settings.pet.edge.snappedSide = 'right'
    state.settings.pet.edge.horizontalImage =
      'edge-horizontal-123e4567-e89b-12d3-a456-426614174000.png'
    manager.show()
    expect(manager.runtime().edge?.side).toBe('right')
    expect(manager.runtime().edge?.mirror).toBe('x')
    expect(manager.runtime().edge?.imageUrl).toBeUndefined()
  })

  it('installs built-in samples and enables edge/motion demos', async () => {
    await manager.installSamples()
    expect(state.settings.pet.edge).toMatchObject({
      enabled: true,
      peek: true,
      idleHide: true,
      idleHideSeconds: 60,
      horizontalImage: PET_SAMPLE_FILES.horizontal,
      verticalImage: PET_SAMPLE_FILES.vertical
    })
    expect(state.settings.pet.motions).toMatchObject({
      enabled: true,
      automatic: {
        idle: PET_SAMPLE_FILES.idle,
        drag: PET_SAMPLE_FILES.drag,
        click: PET_SAMPLE_FILES.click
      }
    })
    for (const filename of Object.values(PET_SAMPLE_FILES)) {
      expect(existsSync(join(h.dir, 'pets', filename))).toBe(true)
    }
    expect((await manager.edgePreview('horizontal')).ok).toBe(true)
  })
})
