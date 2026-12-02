import type { AppState } from './types'

/** User-facing backups never contain the encrypted AI key. */
export function sanitizeStateForBackup(state: AppState): AppState {
  const copy = structuredClone(state)
  if (copy.settings?.ai) delete copy.settings.ai.apiKeyEnc
  return copy
}
