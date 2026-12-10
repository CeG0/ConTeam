import { describe, expect, it } from 'vitest'
import { migratePersistedData } from '../src/main/migrations'
import { SCHEMA_VERSION } from '../src/main/defaults'
import { normalizeHealth } from '../src/shared/health'
import { sanitizeStateForBackup } from '../src/shared/backup'
import { testSettings, testState } from './fixtures'

describe('legacy migrations', () => {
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
    expect(result.data.schemaVersion).toBe(SCHEMA_VERSION)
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

  it('is idempotent for the current schema and rejects newer data', () => {
    const v2 = migratePersistedData({
      schemaVersion: SCHEMA_VERSION,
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

  it('preserves legacy visits as treatment entries with their original metadata', () => {
    const health = normalizeHealth({ profile: {}, days: [], records: [{
      id: 'old-visit', kind: 'visit', date: '2026-11-02', updatedAt: '2026-11-04T12:00:00Z',
      title: '旧门诊记录', notes: '既往诊疗经过', plan: { planId: 'recorded-plan', date: '2026-11-01' }
    }] })
    expect(health.records).toMatchObject([{
      id: 'old-visit', kind: 'symptom', date: '2026-11-02', updatedAt: '2026-11-04T12:00:00Z',
      title: '旧门诊记录', plan: { planId: 'recorded-plan', date: '2026-11-01' },
      timeline: [{ kind: 'treatment', method: 'visit', title: '旧门诊记录', description: '既往诊疗经过', date: '2026-11-02' }]
    }])
    expect(normalizeHealth(health)).toEqual(health)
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
