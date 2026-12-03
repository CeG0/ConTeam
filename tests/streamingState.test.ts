import { describe, expect, it } from 'vitest'
import { useApp } from '../src/renderer/src/lib/store'

describe('cross-page AI stream state', () => {
  it('does not restart a request whose completion arrived before the start result', () => {
    const store = useApp.getState()
    store.stopStreaming('already-finished')
    store.startStreaming('already-finished', 'diet')
    expect(useApp.getState().streaming).toBeNull()
  })
  it('ignores stale completion/chunks while another Con request is running', () => {
    const store = useApp.getState()
    store.startStreaming('new-request', 'plans')
    store.appendStreaming('old-request', 'old text')
    store.stopStreaming('old-request')
    expect(useApp.getState().streaming?.requestId).toBe('new-request')
    store.appendStreaming('new-request', 'new text')
    expect(useApp.getState().streaming?.text).toBe('new text')
    store.stopStreaming('new-request')
    expect(useApp.getState().streaming).toBeNull()
  })
})
