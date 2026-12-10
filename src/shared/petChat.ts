import { t } from './i18n'
import { PET_BUILTINS } from './pets'
import { normalizeChatSources } from './aiContracts'
import type { ChatMessage, ConKind, PetSettings } from './types'

export const PET_NAME_LIMIT = 24
export const PET_PROMPT_LIMIT = 4000
export const PET_MESSAGE_LIMIT = 1000
export const PET_REPLY_LIMIT = 32_000
export const PET_REPLY_TOKENS = 3072
export const PET_HISTORY_LIMIT = 60

export function associatedPetCon(pet: Pick<PetSettings, 'mode' | 'activeMode'>): ConKind {
  const mode = pet.mode === 'auto' ? pet.activeMode : pet.mode
  return mode === 'plan' ? 'plans' : mode
}

export function petName(pet: Pick<PetSettings, 'name' | 'builtinId'>): string {
  return (
    pet.name?.trim() || PET_BUILTINS.find((item) => item.id === pet.builtinId)?.label || t('桌宠')
  )
}
export function petSettingText(value: unknown, field: 'name' | 'systemPrompt'): string {
  if (typeof value !== 'string') throw new Error(t('桌宠设定格式无效'))
  const text = value.trim()
  if (field === 'name' && /[\u0000-\u001f\u007f]/.test(text))
    throw new Error(t('桌宠名称不能包含换行或控制字符'))
  if (text.length > (field === 'name' ? PET_NAME_LIMIT : PET_PROMPT_LIMIT))
    throw new Error(
      field === 'name' ? t('桌宠名称最多 24 个字符') : t('前置提示词最多 4000 个字符')
    )
  return text
}
export function normalizePetChat(raw: unknown): ChatMessage[] {
  if (!Array.isArray(raw)) return []
  return raw
    .filter(
      (item) =>
        item &&
        typeof item.id === 'string' &&
        ['user', 'assistant'].includes(item.role) &&
        typeof item.content === 'string'
    )
    .slice(-PET_HISTORY_LIMIT)
    .map((item) => ({
      id: item.id,
      role: item.role,
      content: item.content.slice(0, item.role === 'user' ? PET_MESSAGE_LIMIT : PET_REPLY_LIMIT),
      createdAt: typeof item.createdAt === 'string' ? item.createdAt : '',
      contextKey: typeof item.contextKey === 'string' ? item.contextKey : undefined,
      truncated: item.truncated === true || undefined,
      attachmentName: typeof item.attachmentName === 'string' ? item.attachmentName.slice(0, 160) : undefined,
      sources: normalizeChatSources(item.sources),
      searchedAt: typeof item.searchedAt === 'string' ? item.searchedAt : undefined
    }))
}
