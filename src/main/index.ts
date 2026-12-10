import { t } from "../shared/i18n"
import { app, dialog, Menu, nativeImage, powerMonitor, shell, Tray } from 'electron'

import { StoreService } from './store'
import { AuthService } from './auth'
import { AiService } from './ai'
import { PetManager } from './petManager'
import { Scheduler } from './scheduler'
import { BackupService } from './backups'
import { ReportService } from './reportService'
import { registerIpcHandlers, type IpcApi, type SessionState } from './ipc'
import { refreshMarket } from './marketOps'
import { syncPortfolio } from './portfolio'
import { resolveUserDataDir } from './migrateDir'
import { resourcePath, userDataDir } from './paths'
import {
  createMainWindow,
  getMainWindow,
  navigateMain,
  setQuitting,
  showMain,
  WINDOWS_APP_ID
} from './windows'
import type { AppState } from '../shared/types'

app.setName('ConTeam')
const userDataResolution = resolveUserDataDir()
app.setPath('userData', userDataResolution.dir)
if (userDataResolution.warning) {
  console.warn('[paths]', userDataResolution.warning)
}
app.setAppUserModelId(WINDOWS_APP_ID)

if (!app.isPackaged) {
  app.commandLine.appendSwitch('remote-debugging-port', '9222')
}

let quitting = false
let tray: Tray | null = null
let pet: PetManager
let scheduler: Scheduler
let backups: BackupService | null = null
let ipcApi: IpcApi | null = null
let store: StoreService
let auth: AuthService

const session: SessionState = { username: null, locked: false }

function broadcastState(): void {
  ipcApi?.broadcastState()
}

function quitApp(): void {
  if (quitting) return
  quitting = true
  setQuitting(true)
  scheduler?.stop()
  const finish = (): void => {
    pet?.destroy()
    app.quit()
  }
  if (backups) {
    void backups.flush().finally(finish)
  } else {
    finish()
  }
}

function stateGetter(): AppState {
  return store.get()
}

function loggedIn(): boolean {
  return Boolean(session.username)
}

async function bootstrap(): Promise<void> {
  store = new StoreService()
  auth = new AuthService()
  const ai = new AiService()

  try {
    await store.load()
    await auth.load()
  } catch (error) {
    dialog.showErrorBox(t("ConTeam 启动失败"), (error as Error).message || t("无法读取本地数据"))
    app.quit()
    return
  }

  backups = new BackupService(store)
  let currentLanguage = store.get().settings.language
  store.setOnSaved((state) => {
    backups?.onSaved()
    ipcApi?.onStateSaved()
    if (state.settings.language !== currentLanguage) {
      currentLanguage = state.settings.language
      updateTrayMenu()
      pet?.pushRuntime()
    }
  })
  const reports = new ReportService(store, ai)

  pet = new PetManager({
    getState: stateGetter,
    isLoggedIn: loggedIn,
    isMainVisible: () => {
      const window = getMainWindow()
      return Boolean(window?.isVisible() && !window.isMinimized())
    },
    updateSettings: async (mutate) => {
      await store.mutate((draft) => {
        mutate(draft.settings)
      })
      broadcastState()
    },
    refreshQuotes: async () => {
      await refreshMarket(store)
      broadcastState()
    },
    openMain: (payload) => navigateMain(payload ?? { page: 'economy' }),
    quit: quitApp,
    snoozeReminders: async () => {
      await scheduler?.snooze(15)
    },
    muteToday: async () => {
      await scheduler?.muteToday()
    }
  })

  scheduler = new Scheduler({
    getState: stateGetter,
    isLoggedIn: loggedIn,
    isLocked: () => session.locked,
    store,
    pet,
    openMain: (payload) => navigateMain(payload ?? { page: 'economy' }),
    broadcast: broadcastState
  })

  ipcApi = registerIpcHandlers({ store, auth, pet, scheduler, ai, session, backups, reports, quitApp })

  const mainWindow = createMainWindow()
  mainWindow.on('show', () => pet.pushRuntime())
  mainWindow.on('hide', () => pet.pushRuntime())
  mainWindow.on('minimize', () => pet.pushRuntime())
  mainWindow.on('restore', () => pet.pushRuntime())
  createTray()
  scheduler.start()
  await ipcApi.startAiWork()

  if (store.get().assets.length) {
    await store.mutate((draft) => {
      syncPortfolio(draft)
    })
  }

  powerMonitor.on('resume', () => {
    void scheduler.tick()
  })
  powerMonitor.on('unlock-screen', () => {
    void scheduler.tick()
  })
  powerMonitor.on('lock-screen', () => {
    ipcApi?.lockForSystem()
  })
  app.on('activate', () => {
    showMain()
  })
}

function trayIcon(): Electron.NativeImage {
  let icon = nativeImage.createFromPath(resourcePath('tray.png'))
  if (icon.isEmpty()) {
    icon = nativeImage.createFromDataURL(
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
    )
  }
  return icon
}

function createTray(): void {
  try {
    tray = new Tray(trayIcon())
    tray.setToolTip('ConTeam')
    updateTrayMenu()
    tray.on('double-click', () => showMain())
    tray.on('click', () => showMain())
  } catch (error) {
    console.error('[tray] failed:', error)
  }
}

function updateTrayMenu(): void {
  if (!tray) return
  const petEnabled = loggedIn() && store.get().settings.pet.enabled
  const menu = Menu.buildFromTemplate([
    { label: t("打开 ConTeam"), click: () => showMain() },
    {
      label: petEnabled ? t("隐藏桌宠") : t("显示桌宠"),
      enabled: loggedIn(),
      click: async () => {
        if (!loggedIn()) return
        await store.mutate((draft) => {
          draft.settings.pet.enabled = !draft.settings.pet.enabled
        })
        await pet.applySettings()
        broadcastState()
        updateTrayMenu()
      }
    },
    {
      label: t("今日计划"),
      enabled: loggedIn(),
      click: () => navigateMain({ page: 'plans' })
    },
    { type: 'separator' },
    { label: t("打开数据文件夹"), click: () => void shell.openPath(userDataDir()) },
    { type: 'separator' },
    { label: t("退出 ConTeam"), click: () => quitApp() }
  ])
  tray.setContextMenu(menu)
}

const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
} else {
  app.on('window-all-closed', () => {
    // Keep running in the tray / desktop pet on Windows.
  })

  app.on('before-quit', () => {
    quitting = true
    setQuitting(true)
    scheduler?.stop()
    ipcApi?.stopAiWork()
    pet?.destroy()
  })

  app
    .whenReady()
    .then(async () => {
      await bootstrap()
      app.on('second-instance', () => {
        showMain()
      })
    })
    .catch((error) => {
      dialog.showErrorBox(t("ConTeam 启动失败"), (error as Error)?.message || t("未知错误"))
      app.quit()
    })
}

process.on('unhandledRejection', (error) => {
  console.error('[unhandledRejection]', error)
})

setInterval(() => {
  if (tray) updateTrayMenu()
}, 60_000)

export { quitting, userDataDir }
