import { app, BrowserWindow } from 'electron'
import { existsSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'
import { buildPath, resourcePath } from './paths'
import type { NavigatePayload } from '../shared/types'

let mainWindow: BrowserWindow | null = null
let quitting = false
export const WINDOWS_APP_ID = 'com.conteam.desktop'

export function setQuitting(value: boolean): void {
  quitting = value
}

export function isQuitting(): boolean {
  return quitting
}

export function loadRoute(window: BrowserWindow, hash: 'main' | 'pet'): void {
  const devUrl = process.env['ELECTRON_RENDERER_URL']
  if (devUrl) {
    void window.loadURL(`${devUrl}#${hash}`)
  } else {
    void window.loadFile(join(__dirname, '../renderer/index.html'), { hash })
  }
}

export function getMainWindow(): BrowserWindow | null {
  return mainWindow && !mainWindow.isDestroyed() ? mainWindow : null
}

export function createMainWindow(): BrowserWindow {
  if (mainWindow && !mainWindow.isDestroyed()) return mainWindow

  const ico = buildPath('icon.ico')
  const icon = process.platform === 'win32' && existsSync(ico) ? ico : resourcePath('app-icon.png')
  const window = new BrowserWindow({
    width: 1280,
    height: 840,
    minWidth: 1080,
    minHeight: 700,
    show: false,
    backgroundColor: '#f5f6fa',
    title: 'ConTeam',
    icon,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webviewTag: false
    }
  })

  if (process.platform === 'win32') {
    const portable = process.env.PORTABLE_EXECUTABLE_FILE
    const executable = portable && isAbsolute(portable) && existsSync(portable) ? portable : process.execPath
    window.setAppDetails({
      appId: WINDOWS_APP_ID,
      appIconPath: app.isPackaged ? executable : icon,
      relaunchCommand: app.isPackaged ? '"' + executable + '"' : undefined,
      relaunchDisplayName: 'ConTeam'
    })
  }
  window.setMenuBarVisibility(false)
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  window.webContents.on('will-navigate', (event) => event.preventDefault())
  window.once('ready-to-show', () => window.show())
  window.on('close', (event) => {
    if (!quitting) {
      event.preventDefault()
      window.hide()
    }
  })
  window.on('closed', () => {
    mainWindow = null
  })

  loadRoute(window, 'main')
  mainWindow = window
  return window
}

export function showMain(): BrowserWindow {
  const window = createMainWindow()
  if (window.isMinimized()) window.restore()
  window.show()
  window.focus()
  return window
}

export function hideMain(): void {
  const window = getMainWindow()
  if (window) window.hide()
}

export function sendToMain(channel: string, payload?: unknown): void {
  const window = getMainWindow()
  if (window && !window.isDestroyed()) {
    window.webContents.send(channel, payload)
  }
}

export function navigateMain(payload: NavigatePayload): void {
  showMain()
  sendToMain('navigate', payload)
}

export function sendToAll(channel: string, payload?: unknown): void {
  for (const window of BrowserWindow.getAllWindows()) {
    if (!window.isDestroyed()) window.webContents.send(channel, payload)
  }
}
