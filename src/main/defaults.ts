import type { AppState, PersistedData, Settings } from '../shared/types'
import { defaultMemorySettings, emptyMemories } from '../shared/memory'
import { defaultPetEdgeSettings } from '../shared/petEdge'

export const SCHEMA_VERSION = 8

export const FALLBACK_FX_RATES: Record<string, number> = {
  CNY: 1,
  USD: 6.65,
  EUR: 7.3,
  GBP: 8.73,
  HKD: 0.85
}

export function defaultSettings(): Settings {
  return {
    version: SCHEMA_VERSION,
    language: 'zh-CN',
    displayCurrency: 'USD',
    fx: {
      rates: { ...FALLBACK_FX_RATES },
      updatedAt: '',
      source: 'fallback'
    },
    ai: {
      baseUrl: 'https://api.deepseek.com/v1',
      model: 'deepseek-chat',
      temperature: 0.4,
      autoDaily: true,
      thinkingMode: 'disabled',
      memory: defaultMemorySettings(),
      dataScope: {
        notes: false,
        transactions: true,
        snapshots: true,
        planTitles: true,
        history: true,
        health: false
      }
    },
    pet: {
      name: '',
      systemPrompt: '',
      shareContext: false,
      enabled: true,
      builtinId: 'blue',
      size: 'md',
      pinned: true,
      lockPosition: false,
      mode: 'auto',
      activeMode: 'economy',
      periodicReminder: true,
      motions: { enabled: false, prompt: '', automatic: {}, keywords: [] },
      edge: defaultPetEdgeSettings()
    },
    reminders: {
      dailyCheckin: '20:00',
      periodicMinutes: 60,
      quietStart: '22:00',
      quietEnd: '08:00',
      economyReminders: true,
      minGapMinutes: 60,
      maxPerTaskPerDay: 2
    },
    privacy: {
      hideAmounts: false,
      hidePlans: false,
      hideAiChat: false,
      hideAiAnalysis: false,
      hideHealth: true
    },
    wearable: { source: 'https', enabled: false, endpoint: '' },
    theme: 'light'
  }
}

export function defaultState(): AppState {
  return {
    petChat: [],
    settings: defaultSettings(),
    assets: [],
    transactions: [],
    snapshots: [],
    plans: [],
    checkins: [],
    analyses: [],
    chat: [],
    chatArchives: [],
    aiMemories: emptyMemories(),
    diet: { recipes: [], beacons: [], revisions: [] },
    health: { profile: {}, days: [], records: [] },
    notifications: [],
    reminderLog: []
  }
}

export function defaultPersistedData(): PersistedData {
  return { schemaVersion: SCHEMA_VERSION, ...defaultState() }
}
