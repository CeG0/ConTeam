import { describe, expect, it } from 'vitest'
import { migratePersistedData } from '../src/main/migrations'
import { sanitizeStateForBackup } from '../src/shared/backup'
import { testSettings, testState } from './fixtures'

describe('legacy -> v6 migration', () => {
  it('migrates legacy done checkins, plans and new arrays', () => {
    const result = migratePersistedData({
      schemaVersion: 1,
      settings: { ...testSettings(), version: 1 },
      assets: [],
      transactions: [],
      snapshots: [],
      plans: [
        {
          id: 'p1',
          kind: 'daily',
          title: '旧计划',
          startDate: '2026-11-01',
          frequency: { type: 'daily' },
          createdAt: '2026-11-01T00:00:00.000Z',
          archived: false
        }
      ],
      checkins: [
        {
          id: 'c1',
          planId: 'p1',
          date: '2026-11-02',
          done: true
        },
        {
          id: 'c2',
          planId: 'p1',
          date: '2026-11-03',
          done: false
        }
      ],
      analyses: [],
      chat: []
    })
    expect(result.fromVersion).toBe(1)
    expect(result.data.schemaVersion).toBe(6)
    expect(result.data.plans?.[0].priority).toBe('normal')
    expect(result.data.checkins).toHaveLength(1)
    expect(result.data.checkins?.[0]).toMatchObject({
      status: 'done',
      done: true,
      completedDate: '2026-11-02'
    })
    expect(Array.isArray(result.data.notifications)).toBe(true)
    expect(Array.isArray(result.data.reminderLog)).toBe(true)
  })

  it('is idempotent for v6 and rejects newer data', () => {
    const v2 = migratePersistedData({
      schemaVersion: 6,
      settings: testSettings(),
      assets: [],
      transactions: [],
      snapshots: [],
      plans: [],
      checkins: [],
      analyses: [],
      chat: [],
      notifications: [],
      reminderLog: []
    })
    expect(v2.migrated).toBe(false)
    expect(() => migratePersistedData({ schemaVersion: 99 })).toThrow()
  })
})

describe('backup sanitizer', () => {
  it('removes the encrypted API key without mutating the source', () => {
    const state = testState()
    ;(state.settings.ai as unknown as { apiKeyEnc: string }).apiKeyEnc = 'enc:secret'
    const sanitized = sanitizeStateForBackup(state)
    expect((sanitized.settings.ai as unknown as { apiKeyEnc?: string }).apiKeyEnc).toBeUndefined()
    expect((state.settings.ai as unknown as { apiKeyEnc?: string }).apiKeyEnc).toBe('enc:secret')
    expect(sanitized.assets).toEqual(state.assets)
  })
})
