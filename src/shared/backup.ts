import type { AppState } from './types'
import type { AiWorkState } from './aiWork'

export function sanitizeImportedAiWork(work?: AiWorkState): AiWorkState | undefined {
  if (!work || typeof work !== 'object') return undefined
  return {
    connections: Array.isArray(work.connections) ? work.connections.filter(Boolean).map(({ secretEnc: _secret, verifiedAt: _verified, ...item }) => item) : [],
    runs: Array.isArray(work.runs) ? work.runs.filter(Boolean).map((run) =>
      ['queued', 'running', 'reviewing'].includes(run.status) ? { ...run, status: 'paused' } : run) : []
  }
}

/** Reuse for portable backups and exports. */
export function sanitizeStateForBackup(state: AppState): AppState {
  const copy = structuredClone(state)
  if (copy.settings?.ai) delete copy.settings.ai.apiKeyEnc
  if (copy.settings?.ai) {
    copy.settings.ai.directPlanActions = false
    for (const profile of Object.values(copy.settings.ai.webSearchProfiles || {})) {
      delete profile.keyEnc
      delete profile.verifiedAt
      profile.defaultOn = false
    }
  }
  if (copy.aiAutomation) copy.aiAutomation.proposals = []
  copy.aiWork = sanitizeImportedAiWork(copy.aiWork)
  if (copy.settings?.wearable) {
    delete copy.settings.wearable.tokenEnc
    if (copy.settings.wearable.oura) {
      delete copy.settings.wearable.oura.clientSecretEnc
      delete copy.settings.wearable.oura.tokensEnc
    }
    copy.settings.wearable.enabled = false
  }
  return copy
}
