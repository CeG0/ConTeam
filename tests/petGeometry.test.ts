import { describe, expect, it } from 'vitest'
import {
  adjacentEdge,
  bubbleSafeFrame,
  clampForOffscreen,
  hiddenPosition,
  nearestEdge,
  peekPosition,
  petAnchorY,
  petSpriteRect,
  windowYFromAnchor
} from '../src/shared/petGeometry'

const area = { x: 0, y: 0, width: 1920, height: 1040 }
const bounds = { x: 100, y: 500, width: 380, height: 450 }
const size = 190

describe('pet geometry', () => {
  it('computes the sprite rect inside the window', () => {
    expect(petSpriteRect(bounds, size)).toEqual({ x: 195, y: 746, width: 190, height: 190 })
    expect(petSpriteRect(bounds, size, 6)).toEqual({ x: 189, y: 740, width: 202, height: 202 })
  })

  it('keeps the bottom anchor across chat height', () => {
    expect(petAnchorY(700, 450)).toBe(700)
    expect(petAnchorY(100, 640)).toBe(290)
    expect(windowYFromAnchor(290, 640)).toBe(100)
  })

  it('detects the nearest edge, including corners and ties', () => {
    expect(nearestEdge({ x: 0, y: 500, width: 190, height: 190 }, area)).toBe('left')
    expect(nearestEdge({ x: 1730, y: 500, width: 190, height: 190 }, area)).toBe('right')
    expect(nearestEdge({ x: 800, y: 0, width: 190, height: 190 }, area)).toBe('top')
    expect(nearestEdge({ x: 800, y: 850, width: 190, height: 190 }, area)).toBe('bottom')
    expect(nearestEdge({ x: 0, y: 0, width: 190, height: 190 }, area)).toBe('left')
    expect(nearestEdge({ x: 1730, y: 850, width: 190, height: 190 }, area)).toBe('right')
  })

  it('only snaps when within the threshold or already outside', () => {
    expect(adjacentEdge({ x: 20, y: 500, width: 190, height: 190 }, area)).toBe('left')
    expect(adjacentEdge({ x: 30, y: 500, width: 190, height: 190 }, area)).toBeNull()
    expect(adjacentEdge({ x: -40, y: 500, width: 190, height: 190 }, area)).toBe('left')
  })

  it('computes hidden positions with a quarter visible on all sides', () => {
    expect(hiddenPosition(bounds, size, 'left', area)).toEqual({ side: 'left', x: -237, anchorY: 500 })
    expect(hiddenPosition(bounds, size, 'right', area)).toEqual({ side: 'right', x: 1777, anchorY: 500 })
    expect(hiddenPosition(bounds, size, 'top', area)).toEqual({ side: 'top', x: 100, anchorY: -388 })
    expect(hiddenPosition(bounds, size, 'bottom', area)).toEqual({ side: 'bottom', x: 100, anchorY: 746 })
  })

  it('computes peek positions fully inside the work area', () => {
    expect(peekPosition(bounds, size, 'left', area)).toEqual({ side: 'left', x: -91, anchorY: 500 })
    expect(peekPosition(bounds, size, 'right', area)).toEqual({ side: 'right', x: 1631, anchorY: 500 })
    expect(peekPosition(bounds, size, 'top', area)).toEqual({ side: 'top', x: 100, anchorY: -242 })
    expect(peekPosition(bounds, size, 'bottom', area)).toEqual({ side: 'bottom', x: 100, anchorY: 600 })
  })

  it('keeps exactly a quarter of the sprite visible on each hidden edge', () => {
    const visible = Math.round(size * 0.25)
    const windowFor = (side: 'left' | 'right' | 'top' | 'bottom'): any => {
      const position = hiddenPosition(bounds, size, side, area)
      return petSpriteRect(
        { x: position.x, y: position.anchorY, width: 380, height: 450 },
        size
      )
    }
    expect(windowFor('left').x + windowFor('left').width - area.x).toBe(visible)
    expect(area.x + area.width - windowFor('right').x).toBe(visible)
    expect(windowFor('top').y + windowFor('top').height - area.y).toBe(visible)
    expect(area.y + area.height - windowFor('bottom').y).toBe(visible)
  })

  it('keeps peek positions fully inside the work area', () => {
    for (const side of ['left', 'right', 'top', 'bottom'] as const) {
      const position = peekPosition(bounds, size, side, area)
      const sprite = petSpriteRect(
        { x: position.x, y: position.anchorY, width: 380, height: 450 },
        size
      )
      expect(sprite.x).toBeGreaterThanOrEqual(area.x)
      expect(sprite.y).toBeGreaterThanOrEqual(area.y)
      expect(sprite.x + sprite.width).toBeLessThanOrEqual(area.x + area.width)
      expect(sprite.y + sprite.height).toBeLessThanOrEqual(area.y + area.height)
    }
  })

  it('keeps at least a quarter of the sprite on screen while clamping', () => {
    expect(clampForOffscreen({ ...bounds, x: -1000, y: 2000 }, size, area)).toEqual({ x: -237, y: 746 })
    expect(clampForOffscreen(bounds, size, area)).toEqual({ x: 100, y: 500 })
  })

  it('puts the whole window in the work area for bubbles', () => {
    expect(
      bubbleSafeFrame({ x: -500, y: 400, width: 380, height: 450 }, 640, area)
    ).toEqual({ x: 0, y: 210, width: 380, height: 640 })
  })

  it('supports non-zero work areas and larger sizes', () => {
    const offsetArea = { x: 1920, y: -200, width: 1280, height: 1024 }
    const edge = hiddenPosition({ x: 2000, y: 100, width: 380, height: 450 }, 250, 'left', offsetArea)
    expect(edge.side).toBe('left')
    expect(edge.x).toBe(1920 - (250 - 63) - 65)
  })
})
