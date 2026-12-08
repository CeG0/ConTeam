import type { AppState, PublicSettings } from '../src/shared/types'
import { defaultMemorySettings, emptyMemories } from '../src/shared/memory'
import { defaultPetEdgeSettings } from '../src/shared/petEdge'

export function testSettings(overrides: Partial<PublicSettings> = {}): PublicSettings {
  return {
    version: 2,
    language: 'zh-CN',
    displayCurrency: 'USD',
    customCurrency: undefined,
    fx: {
      rates: { CNY: 1, USD: 6.65, EUR: 7.3, GBP: 8.73, HKD: 0.85 },
      updatedAt: '2026-11-27T00:00:00.000Z',
      source: 'auto'
    },
    ai: {
      baseUrl: 'https://api.deepseek.com/v1',
      model: 'deepseek-chat',
      temperature: 0.4,
      autoDaily: true,
      thinkingMode: 'disabled',
      memory: defaultMemorySettings(),
      hasKey: false,
      dataScope: {
        notes: false,
        transactions: true,
        snapshots: true,
        planTitles: true,
        history: false,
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
    privacy: { hideAmounts: false, hidePlans: false, hideAiChat: false, hideAiAnalysis: false, hideHealth: true },
    wearable: { source: 'https', enabled: false, endpoint: '', hasToken: false },
    theme: 'light',
    ...overrides
  }
}

export function testState(overrides: Partial<AppState> = {}): AppState {
  return {
    petChat: [],
    settings: testSettings() as AppState['settings'],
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
    reminderLog: [],
    ...overrides
  }
}
