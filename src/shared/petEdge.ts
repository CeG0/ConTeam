import { t } from './i18n'
import type { PetEdgeSettings, PetEdgeSide, PetEdgeSource, PetEdgeUpdate } from './types'

export const PET_EDGE_SIDES: readonly PetEdgeSide[] = ['left', 'right', 'top', 'bottom']
export const PET_EDGE_SOURCES: readonly PetEdgeSource[] = ['horizontal', 'vertical']
export const PET_EDGE_MIN_IDLE_SECONDS = 10
export const PET_EDGE_MAX_IDLE_SECONDS = 3600
export const PET_EDGE_DEFAULT_IDLE_SECONDS = 120

const edgeImagePattern = /^edge-(horizontal|vertical)-[a-f0-9-]{36}\.(?:png|jpg|jpeg|gif|webp|apng)$/

export function defaultPetEdgeSettings(): PetEdgeSettings {
  return {
    enabled: false,
    peek: true,
    idleHide: false,
    idleHideSeconds: PET_EDGE_DEFAULT_IDLE_SECONDS
  }
}

export function isPetEdgeImageName(value: unknown): value is string {
  return typeof value === 'string' && edgeImagePattern.test(value)
}

export function isPetEdgeSide(value: unknown): value is PetEdgeSide {
  return typeof value === 'string' && (PET_EDGE_SIDES as readonly string[]).includes(value)
}

export function isPetEdgeSource(value: unknown): value is PetEdgeSource {
  return typeof value === 'string' && (PET_EDGE_SOURCES as readonly string[]).includes(value)
}

export function normalizePetEdge(input?: Partial<PetEdgeSettings> | null): PetEdgeSettings {
  const base = defaultPetEdgeSettings()
  if (!input || typeof input !== 'object') return base
  const seconds = Number(input.idleHideSeconds)
  return {
    enabled: input.enabled === true,
    horizontalImage: isPetEdgeImageName(input.horizontalImage) ? input.horizontalImage : undefined,
    verticalImage: isPetEdgeImageName(input.verticalImage) ? input.verticalImage : undefined,
    peek: input.peek !== false,
    idleHide: input.idleHide === true,
    idleHideSeconds: Number.isFinite(seconds)
      ? Math.min(PET_EDGE_MAX_IDLE_SECONDS, Math.max(PET_EDGE_MIN_IDLE_SECONDS, Math.round(seconds)))
      : base.idleHideSeconds,
    snappedSide: isPetEdgeSide(input.snappedSide) ? input.snappedSide : undefined
  }
}

export function edgeSourceForSide(side: PetEdgeSide): PetEdgeSource {
  return side === 'left' || side === 'right' ? 'horizontal' : 'vertical'
}

export function edgeMirrorForSide(side: PetEdgeSide): 'none' | 'x' | 'y' {
  if (side === 'right') return 'x'
  if (side === 'bottom') return 'y'
  return 'none'
}

export function validatePetEdgeSource(value: unknown): PetEdgeSource {
  if (isPetEdgeSource(value)) return value
  throw new Error(t('边缘图片来源无效'))
}

export function validatePetEdgeUpdate(input: unknown): PetEdgeUpdate {
  const update = input as PetEdgeUpdate | null
  if (!update || typeof update !== 'object') throw new Error(t('边缘隐藏设置无效'))
  switch (update.kind) {
    case 'enabled':
    case 'peek':
    case 'idle-hide':
      if (typeof update.enabled === 'boolean') {
        return { kind: update.kind, enabled: update.enabled }
      }
      break
    case 'idle-seconds': {
      const seconds = Number(update.seconds)
      if (Number.isFinite(seconds)) {
        return {
          kind: 'idle-seconds',
          seconds: Math.min(PET_EDGE_MAX_IDLE_SECONDS, Math.max(PET_EDGE_MIN_IDLE_SECONDS, Math.round(seconds)))
        }
      }
      break
    }
    case 'remove':
      if (isPetEdgeSource(update.source)) return { kind: 'remove', source: update.source }
      break
  }
  throw new Error(t('边缘隐藏设置无效'))
}
