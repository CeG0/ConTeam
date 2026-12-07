import type { AppState } from './types'

/** Reuse for portable backups and exports. */
export function sanitizeStateForBackup(state: AppState): AppState {
  const copy = structuredClone(state)
  if (copy.settings?.ai) delete copy.settings.ai.apiKeyEnc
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
