import { localizeGeneratedText } from '@shared/i18n'
import { t } from "@shared/i18n"
import type { ConTeamApi } from '@shared/api'

export const api: ConTeamApi = window.conteam

export function errorText(error: unknown): string {
  let message = error instanceof Error ? error.message : String(error ?? '')
  message = message
    .replace(/^Error invoking remote method '[^']+':\s*/i, '')
    .replace(/^Error:\s*/i, '')
    .trim()
  return localizeGeneratedText(message) || t("操作失败，请稍后重试")
}

export async function attempt<T>(task: () => Promise<T>): Promise<T> {
  try {
    return await task()
  } catch (error) {
    throw new Error(errorText(error))
  }
}
