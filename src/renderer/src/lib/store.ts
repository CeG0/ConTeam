import { create } from 'zustand'
import { setLanguage } from '@shared/i18n'
import type {
  Asset,
  AuthStatus,
  ConKind,
  Plan,
  PublicState
} from '@shared/types'

export type EconomyTab = 'overview' | 'charts' | 'details'
export type SettingsTab =
  | 'language'
  | 'account'
  | 'ai'
  | 'privacy'
  | 'currency'
  | 'pet'
  | 'reminders'
  | 'data'
  | 'about'

export type ModalState =
  | { kind: 'asset'; asset?: Asset }
  | { kind: 'transaction' }
  | { kind: 'plan'; plan?: Plan }
  | { kind: 'settings'; tab?: SettingsTab }
  | { kind: 'confirm'; title: string; message: string; onConfirm: () => void }
  | null

export interface ToastState {
  id: number
  text: string
  tone: 'info' | 'success' | 'error'
}

interface AppStore {
  auth: AuthStatus | null
  state: PublicState | null
  ready: boolean
  view: ConKind
  economyTab: EconomyTab
  modal: ModalState
  toast: ToastState | null
  chartRange: 7 | 30 | 90
  streaming: { requestId: string; text: string; con: ConKind } | null
  detailsText: string | null
  detailsBusy: boolean
  setAuth: (auth: AuthStatus | null) => void
  setState: (state: PublicState | null) => void
  setReady: (ready: boolean) => void
  setView: (view: ConKind) => void
  setEconomyTab: (tab: EconomyTab) => void
  openModal: (modal: ModalState) => void
  closeModal: () => void
  showToast: (text: string, tone?: ToastState['tone']) => void
  clearToast: () => void
  setChartRange: (range: 7 | 30 | 90) => void
  startStreaming: (requestId: string, con?: ConKind) => void
  appendStreaming: (requestId: string, delta: string, replace?: boolean) => void
  stopStreaming: (requestId?: string) => void
  setDetailsText: (text: string | null) => void
  setDetailsBusy: (busy: boolean) => void
}

let toastCounter = 0
const finishedRequests = new Set<string>()

export const useApp = create<AppStore>((set) => ({
  auth: null,
  state: null,
  ready: false,
  view: 'economy',
  economyTab: 'overview',
  modal: null,
  toast: null,
  chartRange: 30,
  streaming: null,
  detailsText: null,
  detailsBusy: false,
  setAuth: (auth) => set({ auth }),
  setState: (state) => {
    if (state) setLanguage(state.settings.language)
    set({ state })
  },
  setReady: (ready) => set({ ready }),
  setView: (view) => set({ view }),
  setEconomyTab: (tab) => set({ economyTab: tab }),
  openModal: (modal) => set({ modal }),
  closeModal: () => set({ modal: null }),
  showToast: (text, tone = 'info') => {
    toastCounter += 1
    set({ toast: { id: toastCounter, text, tone } })
  },
  clearToast: () => set({ toast: null }),
  setChartRange: (range) => set({ chartRange: range }),
  startStreaming: (requestId, con = 'economy') => {
    if (!finishedRequests.has(requestId))
      set({ streaming: { requestId, text: '', con } })
  },
  appendStreaming: (requestId, delta, replace = false) =>
    set((state) => {
      if (!state.streaming || state.streaming.requestId !== requestId)
        return state
      return {
        streaming: {
          ...state.streaming,
          text: replace ? delta : state.streaming.text + delta
        }
      }
    }),
  stopStreaming: (requestId) => {
    if (requestId) {
      finishedRequests.add(requestId)
      if (finishedRequests.size > 100)
        finishedRequests.delete(finishedRequests.values().next().value!)
    }
    set((state) =>
      !requestId || state.streaming?.requestId === requestId
        ? { streaming: null }
        : {}
    )
  },
  setDetailsText: (text) => set({ detailsText: text }),
  setDetailsBusy: (busy) => set({ detailsBusy: busy })
}))
