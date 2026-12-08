import { describe, expect, it } from 'vitest'
import {
  defaultPetEdgeSettings,
  edgeMirrorForSide,
  edgeSourceForSide,
  isPetEdgeImageName,
  normalizePetEdge,
  validatePetEdgeSource,
  validatePetEdgeUpdate
} from '../src/shared/petEdge'

const validHorizontal = 'edge-horizontal-123e4567-e89b-12d3-a456-426614174000.png'
const validVertical = 'edge-vertical-123e4567-e89b-12d3-a456-426614174000.webp'

describe('petEdge settings', () => {
  it('provides safe defaults', () => {
    expect(defaultPetEdgeSettings()).toEqual({
      enabled: false,
      peek: true,
      idleHide: false,
      idleHideSeconds: 120
    })
  })

  it('normalizes additive settings and drops invalid filenames', () => {
    const edge = normalizePetEdge({
      enabled: true,
      horizontalImage: validHorizontal,
      verticalImage: '../evil.png',
      peek: false,
      idleHide: true,
      idleHideSeconds: 2,
      snappedSide: 'right'
    })
    expect(edge).toEqual({
      enabled: true,
      horizontalImage: validHorizontal,
      verticalImage: undefined,
      peek: false,
      idleHide: true,
      idleHideSeconds: 10,
      snappedSide: 'right'
    })
    expect(normalizePetEdge({ idleHideSeconds: 9999 }).idleHideSeconds).toBe(3600)
    expect(normalizePetEdge({ idleHideSeconds: Number.NaN }).idleHideSeconds).toBe(120)
  })

  it('maps sides to sources and mirrors', () => {
    expect(edgeSourceForSide('left')).toBe('horizontal')
    expect(edgeSourceForSide('right')).toBe('horizontal')
    expect(edgeSourceForSide('top')).toBe('vertical')
    expect(edgeSourceForSide('bottom')).toBe('vertical')
    expect(edgeMirrorForSide('left')).toBe('none')
    expect(edgeMirrorForSide('right')).toBe('x')
    expect(edgeMirrorForSide('top')).toBe('none')
    expect(edgeMirrorForSide('bottom')).toBe('y')
  })

  it('validates image names, sources and updates', () => {
    expect(isPetEdgeImageName(validHorizontal)).toBe(true)
    expect(isPetEdgeImageName(validVertical)).toBe(true)
    expect(isPetEdgeImageName('edge-horizontal-bad.png')).toBe(false)
    expect(validatePetEdgeSource('horizontal')).toBe('horizontal')
    expect(() => validatePetEdgeSource('diagonal')).toThrow()
    expect(validatePetEdgeUpdate({ kind: 'enabled', enabled: true })).toEqual({
      kind: 'enabled',
      enabled: true
    })
    expect(validatePetEdgeUpdate({ kind: 'idle-seconds', seconds: 1 })).toEqual({
      kind: 'idle-seconds',
      seconds: 10
    })
    expect(() => validatePetEdgeUpdate({ kind: 'remove', source: 'diagonal' })).toThrow()
    expect(() => validatePetEdgeUpdate({ kind: 'enabled', enabled: 'yes' })).toThrow()
  })
})
