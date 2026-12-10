import { contextBridge, ipcRenderer } from 'electron'
import type { ConTeamApi } from '../shared/api'
import type { ConTeamApi as Api } from '../shared/api'

type Unsubscribe = () => void

function subscribe<T>(channel: string, callback: (payload: T) => void): Unsubscribe {
  const listener = (_event: Electron.IpcRendererEvent, payload: T): void => callback(payload)
  ipcRenderer.on(channel, listener)
  return () => {
    ipcRenderer.removeListener(channel, listener)
  }
}

const api: ConTeamApi = {
  auth: {
    status: () => ipcRenderer.invoke('auth:status'),
    register: (input) => ipcRenderer.invoke('auth:register', input),
    login: (input) => ipcRenderer.invoke('auth:login', input),
    logout: () => ipcRenderer.invoke('auth:logout'),
    lock: () => ipcRenderer.invoke('auth:lock'),
    unlock: (password) => ipcRenderer.invoke('auth:unlock', password),
    changePassword: (input) => ipcRenderer.invoke('auth:change-password', input),
    securityQuestion: (username) => ipcRenderer.invoke('auth:security-question', username),
    resetPassword: (input) => ipcRenderer.invoke('auth:reset-password', input),
    updateSecurity: (input) => ipcRenderer.invoke('auth:update-security', input)
  },
  state: {
    get: () => ipcRenderer.invoke('state:get'),
    updateSettings: (update) => ipcRenderer.invoke('settings:update', update),
    setPrivacyScope: (setting, scopeId, hidden) => ipcRenderer.invoke('privacy:set-scope', setting, scopeId, hidden)
  },
  assets: {
    upsert: (input) => ipcRenderer.invoke('assets:upsert', input),
    remove: (id) => ipcRenderer.invoke('assets:remove', id),
    openPlatform: (id) => ipcRenderer.invoke('assets:open-platform', id)
  },
  finance: {
    addTransaction: (input) => ipcRenderer.invoke('finance:add-transaction', input),
    deleteTransaction: (id) => ipcRenderer.invoke('finance:delete-transaction', id),
    generateAnalysis: (kind) => ipcRenderer.invoke('finance:generate-analysis', kind),
    clearChat: (con) => ipcRenderer.invoke('finance:clear-chat', con),
    newChat: (con) => ipcRenderer.invoke('chat:new', con),
    restoreArchive: (id) => ipcRenderer.invoke('chat:restore-archive', id),
    deleteArchive: (id) => ipcRenderer.invoke('chat:delete-archive', id),
    clearAnalyses: () => ipcRenderer.invoke('finance:clear-analyses')
  },
  market: {
    search: (query) => ipcRenderer.invoke('market:search', query),
    refresh: () => ipcRenderer.invoke('market:refresh'),
    refreshFx: () => ipcRenderer.invoke('market:refresh-fx')
  },
  plans: {
    upsert: (input) => ipcRenderer.invoke('plans:upsert', input),
    remove: (id) => ipcRenderer.invoke('plans:remove', id),
    toggleCheckin: (planId, date, done) =>
      ipcRenderer.invoke('plans:toggle-checkin', planId, date, done),
    setOccurrence: (input) => ipcRenderer.invoke('plans:update-occurrence', input),
    updateNote: (planId, date, note) =>
      ipcRenderer.invoke('plans:update-note', planId, date, note),
    saveRecord: (input) => ipcRenderer.invoke('plans:save-record', input),
    cancelFuture: (planId, fromDate) =>
      ipcRenderer.invoke('plans:stop-future', planId, fromDate)
  },
  reminders: {
    testDaily: () => ipcRenderer.invoke('scheduler:test-daily'),
    testPeriodic: () => ipcRenderer.invoke('scheduler:test-periodic'),
    snooze: (minutes) => ipcRenderer.invoke('reminders:snooze', minutes),
    muteToday: () => ipcRenderer.invoke('reminders:mute-today'),
    unmuteToday: () => ipcRenderer.invoke('reminders:unmute-today')
  },
  diet: {
    saveRecipe: (input) => ipcRenderer.invoke('diet:save-recipe', input),
    saveBeacon: (input) => ipcRenderer.invoke('diet:save-beacon', input),
    chooseImage: () => ipcRenderer.invoke('diet:choose-image')
  },
  health: {
    saveProfile: (input) => ipcRenderer.invoke('health:save-profile', input),
    saveReadings: (input) => ipcRenderer.invoke('health:save-readings', input),
    saveRecord: (input) => ipcRenderer.invoke('health:save-record', input),
    saveSymptomEntry: (id, input) => ipcRenderer.invoke('health:save-symptom-entry', id, input),
    deleteSymptomEntry: (id, entryId) => ipcRenderer.invoke('health:delete-symptom-entry', id, entryId),
    exportSymptom: (id) => ipcRenderer.invoke('health:export-symptom', id),
    deleteRecord: (id) => ipcRenderer.invoke('health:delete-record', id),
    importExam: () => ipcRenderer.invoke('health:import-exam'),
    analyzeExam: (id) => ipcRenderer.invoke('health:analyze-exam', id),
    configureWearable: (input) => ipcRenderer.invoke('health:configure-wearable', input),
    connectOura: () => ipcRenderer.invoke('health:connect-oura'),
    finishOura: (callbackUrl) => ipcRenderer.invoke('health:finish-oura', callbackUrl),
    disconnectOura: () => ipcRenderer.invoke('health:disconnect-oura'),
    syncWearable: (date) => ipcRenderer.invoke('health:sync-wearable', date),
    clearDeviceData: () => ipcRenderer.invoke('health:clear-device-data')
  },
  notifications: {
    markRead: (ids, all) => ipcRenderer.invoke('notifications:mark-read', ids, all),
    clear: () => ipcRenderer.invoke('notifications:clear')
  },
  backups: {
    list: () => ipcRenderer.invoke('backups:list'),
    create: () => ipcRenderer.invoke('backups:create'),
    restore: (name) => ipcRenderer.invoke('backups:restore', name)
  },
  report: {
    prepare: (options) => ipcRenderer.invoke('report:prepare', options),
    save: (token) => ipcRenderer.invoke('report:save', token),
    discard: (token) => ipcRenderer.invoke('report:discard', token)
  },
  aiWork: {
    saveConnection: (input) => ipcRenderer.invoke('work:save-connection', input),
    testConnection: (id) => ipcRenderer.invoke('work:test-connection', id),
    removeConnection: (id) => ipcRenderer.invoke('work:remove-connection', id),
    choosePath: (kind) => ipcRenderer.invoke('work:choose-path', kind),
    dispatch: (planId, date) => ipcRenderer.invoke('work:dispatch', planId, date),
    adopt: (input) => ipcRenderer.invoke('work:adopt', input),
    decide: (id, action, note) => ipcRenderer.invoke('work:decide', id, action, note),
    showArtifact: (id, path) => ipcRenderer.invoke('work:show-artifact', id, path)
  },
  ai: {
    saveConfig: (update) => ipcRenderer.invoke('ai:save-config', update),
    test: () => ipcRenderer.invoke('ai:test'),
    listModels: () => ipcRenderer.invoke('ai:list-models'),
    diagnostics: () => ipcRenderer.invoke('ai:diagnostics'),
    preview: (con) => ipcRenderer.invoke('ai:preview-context', con),
    send: (text, con, options) => ipcRenderer.invoke('ai:send', text, con, options),
    saveWebSearch: (input) => ipcRenderer.invoke('ai:save-web-search', input),
    testWebSearch: () => ipcRenderer.invoke('ai:test-web-search'),
    chooseAttachment: () => ipcRenderer.invoke('ai:choose-attachment'),
    removeAttachment: (token) => ipcRenderer.invoke('ai:remove-attachment', token),
    openSource: (url) => ipcRenderer.invoke('ai:open-source', url),
    resolveAction: (id, approve) => ipcRenderer.invoke('ai:resolve-action', id, approve),
    setRecordLock: (key, locked) => ipcRenderer.invoke('ai:set-record-lock', key, locked),
    clearMemory: (con) => ipcRenderer.invoke('ai:clear-memory', con),
    summarizeMemory: (con) => ipcRenderer.invoke('ai:summarize-memory', con),
    abort: (requestId) => ipcRenderer.invoke('ai:abort', requestId)
  },
  pet: {
    runtime: () => ipcRenderer.invoke('pet:runtime'),
    context: () => ipcRenderer.invoke('pet:context'),
    chatSend: (text, options) => ipcRenderer.invoke('pet:chat-send', text, options),
    chatCancel: () => ipcRenderer.invoke('pet:chat-cancel'),
    chatClear: () => ipcRenderer.invoke('pet:chat-clear'),
    chatPreview: () => ipcRenderer.invoke('pet:chat-preview'),
    update: (update) => ipcRenderer.invoke('pet:update', update),
    action: (action) => ipcRenderer.invoke('pet:action', action),
    clearBubble: () => ipcRenderer.invoke('pet:clear-bubble'),
    chooseImage: () => ipcRenderer.invoke('pet:choose-image'),
    chooseMotion: (target) => ipcRenderer.invoke('pet:choose-motion', target),
    chooseEdgeImage: (source) => ipcRenderer.invoke('pet:choose-edge-image', source),
    edgePreview: (source) => ipcRenderer.invoke('pet:edge-preview', source),
    updateEdge: (update) => ipcRenderer.invoke('pet:update-edge', update),
    installSamples: () => ipcRenderer.invoke('pet:install-samples'),
    updateMotions: (update) => ipcRenderer.invoke('pet:update-motions', update),
    contextMenu: () => ipcRenderer.invoke('pet:context-menu'),
    dragStart: () => ipcRenderer.invoke('pet:drag-start'),
    dragMove: () => ipcRenderer.send('pet:drag-move'),
    dragEnd: () => ipcRenderer.invoke('pet:drag-end'),
    setIgnore: (ignore) => ipcRenderer.invoke('pet:set-ignore', ignore),
    hide: () => ipcRenderer.invoke('pet:hide'),
    show: () => ipcRenderer.invoke('pet:show')
  },
  app: {
    language: () => ipcRenderer.invoke('app:language'),
    version: () => ipcRenderer.invoke('app:version'),
    openDataFolder: () => ipcRenderer.invoke('app:open-data-folder'),
    exportData: () => ipcRenderer.invoke('app:export-data'),
    importData: () => ipcRenderer.invoke('app:import-data'),
    quit: () => ipcRenderer.invoke('app:quit'),
    openMain: () => ipcRenderer.invoke('app:open-main'),
    navigate: (payload) => ipcRenderer.invoke('app:navigate', payload),
    seedDemoSnapshots: () => ipcRenderer.invoke('app:seed-demo-snapshots')
  },
  events: {
    onState: (callback) => subscribe('state:changed', callback),
    onAuthChanged: (callback) => subscribe('auth:changed', callback),
    onAiChunk: (callback) => subscribe('ai:chunk', callback),
    onAiDone: (callback) => subscribe('ai:done', callback),
    onAiError: (callback) => subscribe('ai:error', callback),
    onPetBubble: (callback) => subscribe('pet:bubble', callback),
    onPetRuntime: (callback) => subscribe('pet:runtime', callback),
    onNavigate: (callback) => subscribe('navigate', callback)
  }
}

export type PreloadApi = Api

contextBridge.exposeInMainWorld('conteam', api)
