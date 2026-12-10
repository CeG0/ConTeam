// @vitest-environment happy-dom
import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
const h = vi.hoisted(() => ({
  value: null as any,
  runtimeListener: null as any,
  bubbleListener: null as any,
  api: {
    app: { version: vi.fn(), openMain: vi.fn() },
    pet: {
      runtime: vi.fn(),
      context: vi.fn(),
      contextMenu: vi.fn(),
      action: vi.fn(),
      clearBubble: vi.fn(),
      chatSend: vi.fn(),
      chatCancel: vi.fn(),
      chatClear: vi.fn(),
      chatPreview: vi.fn(),
      update: vi.fn(),
      chooseImage: vi.fn(),
      chooseEdgeImage: vi.fn(),
      edgePreview: vi.fn(),
      updateEdge: vi.fn(),
      installSamples: vi.fn(),
      setIgnore: vi.fn(),
      dragStart: vi.fn(),
      dragMove: vi.fn(),
      dragEnd: vi.fn()
    },
    events: { onPetRuntime: vi.fn(), onPetBubble: vi.fn() }
  }
}))
vi.mock('../src/renderer/src/lib/api', () => ({ api: h.api, errorText: (e: Error) => e.message }))
vi.mock('../src/main/security', () => ({ decryptSecret: () => '', maskSecret: () => '' }))
import { PetApp } from '../src/renderer/src/pet/PetApp'
import { SettingsModal } from '../src/renderer/src/settings/SettingsModal'
import { LockScreen } from '../src/renderer/src/auth/LockScreen'
import { MainShell } from '../src/renderer/src/shell/MainShell'
import { useApp } from '../src/renderer/src/lib/store'
import { testState, testSettings } from './fixtures'
import { buildDerived } from '../src/main/portfolio'
import { setLanguage, t, type AppLanguage } from '../src/shared/i18n'
import type { PetRuntime, PublicState } from '../src/shared/types'
import { APP_VERSION } from '../src/shared/version'
const companionInput = (): string => t('对 {0} 说', { '0': 'Mimi' })
function emit(bubble: any): void {
  h.value = { ...h.value, bubble }
  act(() => h.runtimeListener?.(h.value))
}
function setup(language: AppLanguage = 'zh-CN'): PublicState {
  const state = testState()
  state.settings = testSettings({ language }) as any
  state.settings.pet.name = 'Mimi'
  state.settings.pet.builtinId = 'custom'
  state.settings.pet.customImage = 'pet-one.gif'
  const value: PublicState = {
    ...state,
    aiWork: undefined,
    username: 'User',
    settings: state.settings as any,
    derived: buildDerived(state)
  }
  useApp.setState({ state: value, modal: null, toast: null, view: 'economy' })
  setLanguage(language)
  const { systemPrompt, customImage, ...settings } = state.settings.pet
  h.value = {
    language,
    mode: 'economy',
    settings,
    loggedIn: true,
    locked: false,
    paused: false,
    hideAmounts: false,
    hideAiChat: false,
    customImageUrl: 'data:image/gif;base64,R0lGODlh',
    bubble: null
  } satisfies PetRuntime
  h.api.app.version.mockResolvedValue('1.4.4')
  h.api.pet.runtime.mockImplementation(async () => h.value)
  h.api.events.onPetRuntime.mockImplementation((callback) => {
    h.runtimeListener = callback
    return () => {
      h.runtimeListener = null
    }
  })
  h.api.events.onPetBubble.mockImplementation((callback) => {
    h.bubbleListener = callback
    return () => {
      h.bubbleListener = null
    }
  })
  h.api.pet.context.mockImplementation(async () => ({
    ...h.value,
    bubble: {
      id: 'quick',
      text: t('有什么想聊的吗？我在这里陪你。'),
      actions: [
        { id: 'chat', kind: 'ai-chat', label: t('AI 对话') },
        { id: 'menu', kind: 'context-menu', label: t('更多操作') }
      ]
    }
  }))
  h.api.pet.action.mockImplementation(async (action) => {
    if (action.kind === 'ai-chat') emit({ id: 'chat', kind: 'chat', text: 'Welcome', actions: [] })
  })
  h.api.pet.clearBubble.mockImplementation(async () => emit(null))
  h.api.pet.edgePreview.mockResolvedValue({ ok: false })
  h.api.pet.chooseEdgeImage.mockResolvedValue({ ok: true })
  h.api.pet.updateEdge.mockImplementation(async () => useApp.getState().state!)
  h.api.pet.installSamples.mockImplementation(async () => useApp.getState().state!)
  h.api.pet.chatCancel.mockImplementation(async () =>
    emit({ id: 'chat', kind: 'chat', text: t('已停止生成'), system: true, actions: [] })
  )
  h.api.pet.chatClear.mockImplementation(async () =>
    emit({
      id: 'chat',
      kind: 'chat',
      text: t('桌宠对话已清空，开始新的聊天吧。'),
      system: true,
      actions: []
    })
  )
  h.api.pet.chatPreview.mockResolvedValue({
    systemPrompt: 'SAVED PERSONA',
    historyCount: 0,
    scope: state.settings.ai.dataScope,
    warnings: []
  })
  h.api.pet.update.mockImplementation(async (partial) => {
    const current = useApp.getState().state!
    return {
      ...current,
      settings: { ...current.settings, pet: { ...current.settings.pet, ...partial } }
    }
  })
  return value
}
async function chat(): Promise<void> {
  render(<PetApp />)
  await screen.findByAltText('Mimi')
  fireEvent.contextMenu(screen.getByTitle(t('点击或右键交流 · 拖动移动 · 更多操作打开菜单')))
  fireEvent.click(await screen.findByRole('button', { name: t('AI 对话') }))
  await screen.findByLabelText(companionInput())
}
beforeEach(() => {
  vi.clearAllMocks()
  h.runtimeListener = null
  h.bubbleListener = null
})
afterEach(() => {
  cleanup()
  setLanguage('zh-CN')
})

describe('companion bubble interactions', () => {
  it('keeps the animated data URL and opens AI chat from the right-click bubble', async () => {
    setup()
    await chat()
    expect(screen.getByAltText('Mimi').getAttribute('src')).toMatch(/^data:image\/gif/)
    expect(h.api.pet.context).toHaveBeenCalledTimes(1)
    expect(screen.getByText('Mimi：Welcome')).toBeTruthy()
    act(() => h.runtimeListener({ ...h.value, settings: { ...h.value.settings, name: 'Nova' } }))
    expect(screen.getByLabelText('对 Nova 说')).toBeTruthy()
  })
  it('sends user input and shows an AI reply using the custom name', async () => {
    setup()
    h.api.pet.chatSend.mockImplementation(async () => {
      emit({ id: 'answer', kind: 'chat', text: 'Here with you.', actions: [] })
      return { ok: true }
    })
    await chat()
    fireEvent.change(screen.getByLabelText(companionInput()), { target: { value: '  Hello  ' } })
    fireEvent.click(screen.getByRole('button', { name: '发送' }))
    await waitFor(() => expect(h.api.pet.chatSend).toHaveBeenCalledWith('Hello', { webSearch: false, attachment: undefined }))
    expect(await screen.findByText('Mimi：Here with you.')).toBeTruthy()
    await waitFor(() =>
      expect((screen.getByLabelText(companionInput()) as HTMLTextAreaElement).value).toBe('')
    )
  })
  it('preserves a new draft typed while an older reply is pending', async () => {
    setup()
    let finish!: (value: { ok: boolean }) => void
    h.api.pet.chatSend.mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = resolve
        })
    )
    await chat()
    const input = screen.getByLabelText(companionInput())
    fireEvent.change(input, { target: { value: 'First' } })
    fireEvent.click(screen.getByRole('button', { name: '发送' }))
    fireEvent.change(input, { target: { value: 'Next draft' } })
    await act(async () => finish({ ok: true }))
    expect((input as HTMLTextAreaElement).value).toBe('Next draft')
  })
  it('closing cancels the request and a late promise does not reopen the bubble', async () => {
    setup()
    let finish!: (value: { ok: boolean }) => void
    h.api.pet.chatSend.mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = resolve
        })
    )
    await chat()
    fireEvent.change(screen.getByLabelText(companionInput()), { target: { value: 'Hello' } })
    fireEvent.click(screen.getByRole('button', { name: '发送' }))
    fireEvent.click(screen.getByRole('button', { name: '关闭' }))
    expect(h.api.pet.clearBubble).toHaveBeenCalled()
    await act(async () => finish({ ok: true }))
    expect(screen.queryByLabelText(companionInput())).toBeNull()
  })
  it('requires confirmation before clearing and offers cancellation while sending', async () => {
    setup()
    h.api.pet.chatSend.mockReturnValue(new Promise(() => {}))
    await chat()
    fireEvent.change(screen.getByLabelText(companionInput()), { target: { value: 'Hello' } })
    fireEvent.click(screen.getByRole('button', { name: '发送' }))
    fireEvent.click(screen.getByRole('button', { name: '停止生成' }))
    await waitFor(() => expect(h.api.pet.chatCancel).toHaveBeenCalledTimes(1))
    fireEvent.click(screen.getByRole('button', { name: '清空对话' }))
    expect(h.api.pet.chatClear).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: '确认清空桌宠对话' }))
    await waitFor(() => expect(h.api.pet.chatClear).toHaveBeenCalledTimes(1))
  })
  it('does not send on Shift+Enter or IME composition and hides replies only when requested', async () => {
    setup()
    h.api.pet.chatSend.mockResolvedValue({ ok: true })
    await chat()
    const input = screen.getByLabelText(companionInput())
    fireEvent.change(input, { target: { value: 'Hello' } })
    fireEvent.keyDown(input, { key: 'Enter', shiftKey: true })
    fireEvent.keyDown(input, { key: 'Enter', isComposing: true })
    expect(h.api.pet.chatSend).not.toHaveBeenCalled()
    act(() =>
      h.runtimeListener({
        ...h.value,
        hideAmounts: true,
        bubble: { id: 'a', kind: 'chat', text: 'Balance 12345', actions: [] }
      })
    )
    expect(screen.getByText('Mimi：Balance 12345')).toBeTruthy()
    act(() => h.runtimeListener({
      ...h.value, hideAiChat: true,
      bubble: { id: 'a', kind: 'chat', text: 'Balance 12345', actions: [] }
    }))
    expect(screen.getByText('AI 内容已隐藏')).toBeTruthy()
    expect(screen.queryByText(/Balance/)).toBeNull()
    act(() => h.runtimeListener({ ...h.value, locked: true }))
    expect(screen.queryByLabelText(companionInput())).toBeNull()
    expect(document.body.textContent).not.toContain('Balance')
  })
  it('does not let a late startup runtime overwrite a newer locked state', async () => {
    setup()
    const original = h.value
    let finish!: (value: PetRuntime) => void
    h.api.pet.runtime.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve
        })
    )
    render(<PetApp />)
    act(() => h.runtimeListener({ ...original, locked: true, customImageUrl: undefined }))
    await act(async () => finish(original))
    expect(screen.queryByAltText('Mimi')).toBeNull()
    expect(screen.getByText('已锁定')).toBeTruthy()
  })
  it('falls back to the built-in avatar when a custom image cannot be displayed', async () => {
    setup()
    render(<PetApp />)
    const image = await screen.findByAltText('Mimi')
    fireEvent.error(image)
    expect(screen.getByRole('img', { name: t('ConTeam 桌宠') })).toBeTruthy()
  })
  it('shows the custom image in both locked windows', async () => {
    setup()
    h.value = { ...h.value, locked: true, settings: { ...h.value.settings, name: '' } }
    const view = render(<PetApp />)
    expect((await screen.findByAltText('桌宠')).getAttribute('src')).toMatch(/^data:image\/gif/)
    view.unmount()
    render(<LockScreen />)
    expect((await screen.findByAltText('ConTeam 桌宠')).getAttribute('src')).toMatch(/^data:image\/gif/)
  })
  it('preserves AI-authored text even when it equals an application translation key', async () => {
    setup('en-US')
    await chat()
    emit({ id: 'answer', kind: 'chat', text: '设置', actions: [] })
    expect(screen.getByText('Mimi：设置')).toBeTruthy()
  })
})

describe('companion motions', () => {
  const idle = 'data:image/gif;base64,SUQ='
  const click = 'data:image/webp;base64,Q0s='
  const drag = 'data:image/png;base64,RFJBRw=='
  const start = { button: 0, pointerId: 1, screenX: 10, screenY: 10 }

  function portrait(): HTMLElement {
    const target = screen.getByTitle(t('点击或右键交流 · 拖动移动 · 更多操作打开菜单'))
    target.setPointerCapture = vi.fn()
    target.releasePointerCapture = vi.fn()
    return target
  }

  afterEach(() => vi.useRealTimers())

  it('switches from idle to click and drag without flashing the built-in portrait', async () => {
    setup()
    h.value = {
      ...h.value,
      settings: { ...h.value.settings, builtinId: 'blue' },
      customImageUrl: undefined,
      automaticMotionImages: { idle, click, drag }
    }
    let finish!: (value: PetRuntime) => void
    h.api.pet.context.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve }))
    vi.useFakeTimers()
    render(<PetApp />)
    await act(async () => {})
    const target = portrait()
    act(() => vi.advanceTimersByTime(3000))
    expect(screen.getByAltText('Mimi').getAttribute('src')).toBe(idle)
    fireEvent.pointerDown(target, start)
    expect(screen.getByAltText('Mimi').getAttribute('src')).toBe(idle)
    fireEvent.pointerUp(target, start)
    expect(screen.getByAltText('Mimi').getAttribute('src')).toBe(click)
    act(() => vi.advanceTimersByTime(1000))
    expect(h.api.pet.context).toHaveBeenCalledTimes(1)
    expect(screen.getByAltText('Mimi').getAttribute('src')).toBe(click)

    fireEvent.pointerDown(target, start)
    expect(screen.getByAltText('Mimi').getAttribute('src')).toBe(click)
    fireEvent.pointerMove(target, { ...start, screenX: 24 })
    expect(screen.getByAltText('Mimi').getAttribute('src')).toBe(drag)
    fireEvent.pointerUp(target, start)
    expect(screen.getByAltText('Mimi').getAttribute('src')).toBe(idle)
    await act(async () => finish({ ...h.value, bubble: { id: 'late', text: 'Late bubble', actions: [] } }))
    expect(screen.queryByText('Late bubble')).toBeNull()
    expect(screen.getByAltText('Mimi').getAttribute('src')).toBe(idle)
  })

  it('preserves the active reply and draft after crossing the drag threshold', async () => {
    setup()
    h.value.automaticMotionImages = { idle, click, drag }
    let finish!: (result: { ok: boolean }) => void
    h.api.pet.chatSend.mockImplementation(() => new Promise((resolve) => { finish = resolve }))
    await chat()
    const input = screen.getByLabelText(companionInput()) as HTMLTextAreaElement
    fireEvent.change(input, { target: { value: 'First question' } })
    fireEvent.click(screen.getByRole('button', { name: '发送' }))
    fireEvent.change(input, { target: { value: 'Next draft' } })
    const target = portrait()
    fireEvent.pointerDown(target, start)
    fireEvent.pointerMove(target, { ...start, screenX: 13 })
    expect(screen.getByLabelText(companionInput())).toBeTruthy()
    expect(h.api.pet.dragStart).not.toHaveBeenCalled()

    fireEvent.pointerMove(target, { ...start, screenX: 24 })
    expect(h.api.pet.dragStart).toHaveBeenCalledOnce()
    expect(screen.getByLabelText(companionInput())).toBe(input)
    emit({ id: 'reply', kind: 'chat', text: 'Reply during drag', actions: [] })
    await act(async () => finish({ ok: true }))
    expect(screen.getByText('Mimi：Reply during drag')).toBeTruthy()
    expect(input.value).toBe('Next draft')
    fireEvent.pointerUp(target, start)
    expect(screen.getByLabelText(companionInput())).toBe(input)
    expect(h.api.pet.clearBubble).not.toHaveBeenCalled()
    expect(h.api.pet.chatCancel).not.toHaveBeenCalled()
    expect(h.api.pet.context).toHaveBeenCalledTimes(1)
    expect(h.api.pet.dragEnd).toHaveBeenCalledOnce()
  })
})

describe('companion settings and languages', () => {
  it('updates the sidebar avatar and name when the saved pet changes and shows the package version', async () => {
    const state = setup()
    render(<MainShell />)
    expect(screen.getByText(`V${APP_VERSION}`)).toBeTruthy()
    expect((await screen.findByAltText('Mimi')).getAttribute('src')).toMatch(/^data:image\/gif/)
    h.value = { ...h.value, customImageUrl: 'data:image/webp;base64,V0VCUA==' }
    act(() => useApp.getState().setState({
      ...state, settings: { ...state.settings, pet: { ...state.settings.pet, customImage: 'pet-two.webp', name: 'Nova' } }
    }))
    expect((await screen.findByAltText('Nova')).getAttribute('src')).toMatch(/^data:image\/webp/)
    expect(screen.getByText('Nova')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '饮食Con' }))
    expect(h.api.pet.update).toHaveBeenLastCalledWith({ activeMode: 'diet' })
  })
  it('saves names/prompts, preserves a draft on privacy toggles, and previews saved data only', async () => {
    setup()
    render(<SettingsModal initialTab="pet" onClose={() => {}} />)
    fireEvent.change(screen.getByLabelText(/^桌宠名称/), { target: { value: 'New name' } })
    fireEvent.change(screen.getByLabelText(/^桌宠前置提示词/), { target: { value: 'Be gentle.' } })
    fireEvent.click(screen.getByRole('button', { name: '向桌宠提供当前 Con 数据' }))
    await waitFor(() => expect(h.api.pet.update).toHaveBeenCalledWith({ shareContext: true }))
    expect((screen.getByLabelText(/^桌宠名称/) as HTMLInputElement).value).toBe('New name')
    fireEvent.click(screen.getByRole('button', { name: '预览桌宠发送内容' }))
    expect(await screen.findByText('SAVED PERSONA')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '保存桌宠设定' }))
    await waitFor(() =>
      expect(h.api.pet.update).toHaveBeenCalledWith({
        name: 'New name',
        systemPrompt: 'Be gentle.'
      })
    )
  })
  it('retains an unsaved persona when the settings write fails', async () => {
    setup()
    h.api.pet.update.mockRejectedValueOnce(new Error('disk full'))
    render(<SettingsModal initialTab="pet" onClose={() => {}} />)
    fireEvent.change(screen.getByLabelText(/^桌宠名称/), { target: { value: 'Unsaved name' } })
    fireEvent.click(screen.getByRole('button', { name: '保存桌宠设定' }))
    await waitFor(() => expect(useApp.getState().toast?.text).toBe('disk full'))
    expect((screen.getByLabelText(/^桌宠名称/) as HTMLInputElement).value).toBe('Unsaved name')
  })
  it.each(['zh-CN', 'zh-TW', 'en-US', 'en-GB'] as const)(
    'localizes new settings and chat controls in %s',
    async (language) => {
      setup(language)
      const settings = render(<SettingsModal initialTab="pet" onClose={() => {}} />)
      if (language.startsWith('en'))
        expect(document.body.textContent).not.toMatch(/[\u3400-\u9fff]/)
      settings.unmount()
      await chat()
      if (language.startsWith('en'))
        expect(document.body.textContent).not.toMatch(/[\u3400-\u9fff]/)
      expect(screen.getByRole('button', { name: t('发送') })).toBeTruthy()
    }
  )
})

describe('edge hiding UI', () => {
  it('renders the edge image, mirror class, and suppresses bubbles', async () => {
    setup()
    h.value = {
      ...h.value,
      bubble: { id: 'bubble', text: 'Bubble text', actions: [] },
      automaticMotionImages: { idle: 'data:image/gif;base64,SURMRQ==' },
      edge: {
        side: 'right',
        peeking: false,
        animating: false,
        imageUrl: 'data:image/png;base64,RUVER0U=',
        mirror: 'x'
      }
    }
    const view = render(<PetApp />)
    const image = await screen.findByAltText('Mimi')
    expect(image.getAttribute('src')).toBe('data:image/png;base64,RUVER0U=')
    expect(view.container.querySelector('.pet-edge-mirror.mirror-x')).toBeTruthy()
    expect(view.container.querySelector('.pet-sprite.edge-mode.edge-right')).toBeTruthy()
    expect(screen.queryByText('Bubble text')).toBeNull()
  })

  it('uploads edge images and saves edge toggles', async () => {
    setup()
    h.api.pet.chooseEdgeImage.mockResolvedValue({
      ok: true,
      imageUrl: 'data:image/png;base64,RUVER0U='
    })
    h.api.pet.updateEdge.mockImplementation(async () => useApp.getState().state!)
    render(<SettingsModal initialTab="pet" onClose={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: t('启用贴边隐藏') }))
    await waitFor(() =>
      expect(h.api.pet.updateEdge).toHaveBeenCalledWith({ kind: 'enabled', enabled: true })
    )
    fireEvent.click(screen.getAllByRole('button', { name: t('上传边缘图片') })[0])
    await waitFor(() => expect(h.api.pet.chooseEdgeImage).toHaveBeenCalledWith('horizontal'))
    fireEvent.click(screen.getByRole('button', { name: t('悬停时探出') }))
    await waitFor(() =>
      expect(h.api.pet.updateEdge).toHaveBeenCalledWith({ kind: 'peek', enabled: false })
    )
    fireEvent.click(screen.getByRole('button', { name: t('无操作时自动隐藏') }))
    await waitFor(() =>
      expect(h.api.pet.updateEdge).toHaveBeenCalledWith({ kind: 'idle-hide', enabled: true })
    )
    fireEvent.change(screen.getByLabelText(new RegExp(`^${t('空闲时间（秒）')}`)), {
      target: { value: '30' }
    })
    fireEvent.click(screen.getByRole('button', { name: t('保存空闲时间') }))
    await waitFor(() =>
      expect(h.api.pet.updateEdge).toHaveBeenCalledWith({ kind: 'idle-seconds', seconds: 30 })
    )
    fireEvent.click(screen.getByRole('button', { name: t('加载内置示例') }))
    await waitFor(() => expect(h.api.pet.installSamples).toHaveBeenCalledTimes(1))
  })
})
