import { t } from './i18n'
import type { PetMotionKind, PetMotionTarget, PetMotions } from './types'

export const PET_MOTION_KINDS: readonly PetMotionKind[] = ['idle', 'drag', 'click']
export const PET_MOTION_KEYWORD_LIMIT = 12
export const PET_MOTION_PROMPT_LIMIT = 2000

const motionImagePattern = /^motion-[a-f0-9-]{36}\.(?:png|jpg|jpeg|gif|webp|apng)$/

export function petMotionKeyword(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const keyword = value.trim()
  if (!keyword || keyword.length > 24 || /[【】\[\]\u0000-\u001f\u007f]/.test(keyword)) return undefined
  return keyword
}

export function validatePetMotionTarget(target: PetMotionTarget): PetMotionTarget {
  if (target?.kind === 'keyword') {
    const keyword = petMotionKeyword(target.keyword)
    if (!keyword) throw new Error(t('动作词条须为 1–24 个字符，且不能包含括号或换行'))
    return { kind: 'keyword', keyword }
  }
  if (target && PET_MOTION_KINDS.includes(target.kind)) return { kind: target.kind }
  throw new Error(t('桌宠动作类型无效'))
}

export function normalizePetMotions(input?: Partial<PetMotions>): PetMotions {
  const automatic: PetMotions['automatic'] = {}
  for (const kind of PET_MOTION_KINDS) {
    const image = input?.automatic?.[kind]
    if (typeof image === 'string' && motionImagePattern.test(image)) automatic[kind] = image
  }
  const keywords: PetMotions['keywords'] = []
  const seen = new Set<string>()
  if (Array.isArray(input?.keywords)) {
    for (const entry of input.keywords) {
      if (keywords.length >= PET_MOTION_KEYWORD_LIMIT) break
      const keyword = petMotionKeyword(entry?.keyword)
      if (!keyword || seen.has(keyword) || typeof entry.image !== 'string' || !motionImagePattern.test(entry.image)) continue
      seen.add(keyword)
      keywords.push({ keyword, image: entry.image })
    }
  }
  return {
    enabled: input?.enabled === true,
    prompt: typeof input?.prompt === 'string' ? input.prompt.trim().slice(0, PET_MOTION_PROMPT_LIMIT) : '',
    automatic,
    keywords
  }
}
