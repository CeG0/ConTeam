import { afterEach, describe, expect, it, vi } from 'vitest'
const native = vi.hoisted(() => ({ save: vi.fn(), notifications: [] as Array<{ title: string; body: string }> }))
vi.mock('electron', () => ({
  app: { getPath: () => '/unused' },
  BrowserWindow: vi.fn(),
  dialog: { showSaveDialog: native.save },
  Notification: Object.assign(vi.fn(function (value: { title: string; body: string }) { native.notifications.push(value); return { on: vi.fn(), show: vi.fn() } }), { isSupported: () => true })
}))
vi.mock('../src/main/paths', () => ({ paths: { reportsTmpDir: () => '/unused/reports' } }))
import { ReportService } from '../src/main/reportService'
import type { StoreService } from '../src/main/store'
import type { AiService } from '../src/main/ai'
import { showSystemNotification } from '../src/main/notifications'
import { setLanguage } from '../src/shared/i18n'
import { APP_VERSION } from '../src/shared/version'
import { testState } from './fixtures'
import type { ReportOptions } from '../src/shared/reportTypes'

afterEach(() => { setLanguage('zh-CN'); vi.clearAllMocks() })
const options: ReportOptions = { kind: 'economy', from: '2026-12-01', to: '2026-12-01', sections: ['summary'], includeNotes: false, includeAI: false, maskAmounts: false, landscape: false }

describe('language boundaries in native notifications and report caching', () => {
  it('rejects a cached report in a language that is no longer selected', async () => {
    const state = testState()
    const reports = new ReportService({ get: () => state } as StoreService, {} as AiService)
    const preview = await reports.prepare(options)
    expect(preview.ok).toBe(true)
    expect(preview.html).toContain(`本报告由 ConTeam V${APP_VERSION} 在本地生成。`)
    state.settings.language = 'en-US'; setLanguage('en-US')
    const result = await reports.save(preview.token!)
    expect(result.ok).toBe(false)
    expect(result.error).toBe('The preview has expired. Generate the report again.')
    expect(native.save).not.toHaveBeenCalled()
    const current = await reports.prepare(options)
    native.save.mockImplementationOnce(async () => {
      state.settings.language = 'en-GB'; setLanguage('en-GB')
      return { canceled: false, filePath: '/unused/report.pdf' }
    })
    expect(await reports.save(current.token!)).toMatchObject({ ok: false, error: 'The preview has expired. Generate the report again.' })
  })
  it('discards an AI report completed after a language switch', async () => {
    const state = testState()
    state.settings.ai.apiKeyEnc = 'enc:test'
    state.settings.ai.consentAt = '2026-12-01T00:00:00Z'
    let finish!: (text: string) => void
    const complete = vi.fn(() => new Promise<string>((resolve) => { finish = resolve }))
    const reports = new ReportService({ get: () => state } as StoreService, { complete } as unknown as AiService)
    const pending = reports.prepare({ ...options, sections: ['summary', 'ai'], includeAI: true })
    await vi.waitFor(() => expect(complete).toHaveBeenCalled())
    state.settings.language = 'en-GB'; setLanguage('en-GB')
    finish('旧语言生成的分析')
    const result = await pending
    expect(result.ok).toBe(false)
    expect(result.error).toBe('The language has changed. Generate the preview again.')
    expect(result.token).toBeUndefined()
  })
  it('localizes an old system notification at the native display boundary', () => {
    setLanguage('en-US')
    showSystemNotification('计划提醒', '任务「User title」还没完成，记得打卡哦。')
    expect(native.notifications.at(-1)).toMatchObject({ title: 'Plan reminder', body: '"User title" is not complete yet. Remember to check it off.' })
  })
})
