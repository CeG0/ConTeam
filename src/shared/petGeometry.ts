import type { PetEdgeSide, PetSize } from './types'

export interface PetRect {
  x: number
  y: number
  width: number
  height: number
}

export const PET_WINDOW_WIDTH = 380
export const PET_WINDOW_HEIGHT = 450
export const PET_CHAT_HEIGHT = 640
export const PET_SPRITE_BOTTOM_PADDING = 14
export const PET_EDGE_VISIBLE_RATIO = 0.25
export const PET_EDGE_SNAP_PX = 24
export const PET_EDGE_PEEK_GAP_PX = 4
export const PET_SPRITE_SIZES: Record<PetSize, number> = { sm: 140, md: 190, lg: 250 }
export const PET_EDGE_ORDER: readonly PetEdgeSide[] = ['left', 'right', 'top', 'bottom']

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

/** 精灵在窗口内的屏幕矩形；hitPadding 只用于命中区域。 */
export function petSpriteRect(bounds: PetRect, size: number, hitPadding = 0): PetRect {
  return {
    x: bounds.x + (bounds.width - size) / 2 - hitPadding,
    y: bounds.y + bounds.height - PET_SPRITE_BOTTOM_PADDING - size - hitPadding,
    width: size + hitPadding * 2,
    height: size + hitPadding * 2
  }
}

/** savedY 是 450 高窗口的逻辑坐标；聊天窗口 640 高时精灵底部仍锚定。 */
export function petAnchorY(windowY: number, windowHeight: number): number {
  return windowY + Math.max(0, windowHeight - PET_WINDOW_HEIGHT)
}

export function windowYFromAnchor(anchorY: number, windowHeight: number): number {
  return anchorY - Math.max(0, windowHeight - PET_WINDOW_HEIGHT)
}

export function edgeGap(sprite: PetRect, area: PetRect, side: PetEdgeSide): number {
  switch (side) {
    case 'left':
      return sprite.x - area.x
    case 'right':
      return area.x + area.width - (sprite.x + sprite.width)
    case 'top':
      return sprite.y - area.y
    case 'bottom':
      return area.y + area.height - (sprite.y + sprite.height)
  }
}

/** 距离最近的边；平局按 left→right→top→bottom。 */
export function nearestEdge(sprite: PetRect, area: PetRect): PetEdgeSide {
  let side: PetEdgeSide = 'left'
  let best = Number.POSITIVE_INFINITY
  for (const candidate of PET_EDGE_ORDER) {
    const gap = edgeGap(sprite, area, candidate)
    if (gap < best) {
      best = gap
      side = candidate
    }
  }
  return side
}

/** 在阈值内（含部分越界）返回最近的边，否则 null。 */
export function adjacentEdge(
  sprite: PetRect,
  area: PetRect,
  threshold = PET_EDGE_SNAP_PX
): PetEdgeSide | null {
  let side: PetEdgeSide | null = null
  let best = threshold
  for (const candidate of PET_EDGE_ORDER) {
    const gap = edgeGap(sprite, area, candidate)
    if (gap <= best) {
      best = gap
      side = candidate
    }
  }
  return side
}

function perpendicularBounds(size: number): { dx: number; topOffset: number; spriteBottomOffset: number } {
  const dx = (PET_WINDOW_WIDTH - size) / 2
  const topOffset = PET_WINDOW_HEIGHT - PET_SPRITE_BOTTOM_PADDING - size
  return { dx, topOffset, spriteBottomOffset: PET_WINDOW_HEIGHT - PET_SPRITE_BOTTOM_PADDING }
}

function clampPerpendicularX(x: number, size: number, area: PetRect): number {
  const { dx } = perpendicularBounds(size)
  return clamp(x, area.x - dx, area.x + area.width - dx - size)
}

function clampPerpendicularAnchor(anchorY: number, size: number, area: PetRect): number {
  const { topOffset, spriteBottomOffset } = perpendicularBounds(size)
  return clamp(anchorY, area.y - topOffset, area.y + area.height - spriteBottomOffset)
}

export interface PetHiddenPosition {
  side: PetEdgeSide
  x: number
  anchorY: number
}

/** 贴边隐藏位置：精灵只保留 visibleRatio 可见，另一条轴完整在屏内。 */
export function hiddenPosition(
  bounds: PetRect,
  size: number,
  side: PetEdgeSide,
  area: PetRect,
  visibleRatio = PET_EDGE_VISIBLE_RATIO
): PetHiddenPosition {
  const visible = Math.max(1, Math.round(size * visibleRatio))
  const { dx, topOffset } = perpendicularBounds(size)
  let x = bounds.x
  let anchorY = petAnchorY(bounds.y, bounds.height)

  if (side === 'left') x = area.x - (size - visible) - dx
  else if (side === 'right') x = area.x + area.width - visible - dx
  else if (side === 'top') anchorY = area.y - (size - visible) - topOffset
  else anchorY = area.y + area.height - visible - topOffset

  if (side === 'left' || side === 'right') {
    anchorY = clampPerpendicularAnchor(anchorY, size, area)
  } else {
    x = clampPerpendicularX(x, size, area)
  }

  return { side, x: Math.round(x), anchorY: Math.round(anchorY) }
}

/** 探出位置：精灵完整进入工作区并留 gap，窗口仍可能部分在屏外。 */
export function peekPosition(
  bounds: PetRect,
  size: number,
  side: PetEdgeSide,
  area: PetRect,
  gap = PET_EDGE_PEEK_GAP_PX
): PetHiddenPosition {
  const { dx, topOffset } = perpendicularBounds(size)
  const spriteBottomOffset = PET_WINDOW_HEIGHT - PET_SPRITE_BOTTOM_PADDING
  let x = bounds.x
  let anchorY = petAnchorY(bounds.y, bounds.height)

  if (side === 'left') x = area.x + gap - dx
  else if (side === 'right') x = area.x + area.width - gap - dx - size
  else if (side === 'top') anchorY = area.y + gap - topOffset
  else anchorY = area.y + area.height - gap - spriteBottomOffset

  if (side === 'left' || side === 'right') {
    anchorY = clampPerpendicularAnchor(anchorY, size, area)
  } else {
    x = clampPerpendicularX(x, size, area)
  }

  return { side, x: Math.round(x), anchorY: Math.round(anchorY) }
}

/** 把整个窗口放进工作区，底部锚定；用于气泡/聊天探出。 */
export function bubbleSafeFrame(
  bounds: PetRect,
  targetHeight: number,
  area: PetRect
): PetRect {
  const width = Math.min(PET_WINDOW_WIDTH, area.width)
  const height = Math.min(targetHeight, area.height)
  const anchorY = petAnchorY(bounds.y, bounds.height)
  const x = clamp(bounds.x, area.x, area.x + area.width - width)
  const y = clamp(
    windowYFromAnchor(anchorY, height),
    area.y,
    area.y + area.height - height
  )
  return { x: Math.round(x), y: Math.round(y), width: Math.round(width), height: Math.round(height) }
}

/** 拖动/恢复位置：精灵最多移出 maxOffscreen 比例，至少保留 (1-maxOffscreen) 可见。 */
export function clampForOffscreen(
  bounds: PetRect,
  size: number,
  area: PetRect,
  maxOffscreen = 1 - PET_EDGE_VISIBLE_RATIO
): { x: number; y: number } {
  const xOffset = (bounds.width - size) / 2
  const yOffset = bounds.height - PET_SPRITE_BOTTOM_PADDING - size
  const xMin = area.x - maxOffscreen * size - xOffset
  const xMax = area.x + area.width - (1 - maxOffscreen) * size - xOffset
  const yMin = area.y - maxOffscreen * size - yOffset
  const yMax = area.y + area.height - (1 - maxOffscreen) * size - yOffset
  return {
    x: Math.round(clamp(bounds.x, Math.ceil(xMin), Math.floor(xMax))),
    y: Math.round(clamp(bounds.y, Math.ceil(yMin), Math.floor(yMax)))
  }
}
