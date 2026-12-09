import { t } from "../shared/i18n"
import { BrowserWindow, app, dialog } from 'electron'
import { randomBytes } from 'node:crypto'
import { mkdir, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type {
  ReportData,
  ReportOptions,
  ReportPrepareResult,
  ReportSaveResult
} from '../shared/reportTypes'
import {
  buildReportData,
  reportFilename,
  validateReportOptions
} from '../shared/reportData'
import { buildReportAnalysisMessages } from '../shared/prompts'
import type { AiService } from './ai'
import type { StoreService } from './store'
import { paths } from './paths'
import { buildReportHtml } from './reportHtml'
import type { AppLanguage } from '../shared/i18n'

interface CachedReport {
  language: AppLanguage
  html: string
  filename: string
  data: ReportData
  createdAt: number
}

const CACHE_TTL_MS = 10 * 60_000
const CACHE_LIMIT = 5

export class ReportService {
  private cache = new Map<string, CachedReport>()

  constructor(
    private readonly store: StoreService,
    private readonly ai: AiService
  ) {}

  clear(): void {
    this.cache.clear()
  }

  private prune(): void {
    const now = Date.now()
    for (const [token, entry] of this.cache) {
      if (now - entry.createdAt > CACHE_TTL_MS) this.cache.delete(token)
    }
    while (this.cache.size > CACHE_LIMIT) {
      const oldest = [...this.cache.entries()].sort(
        (a, b) => a[1].createdAt - b[1].createdAt
      )[0]
      if (!oldest) break
      this.cache.delete(oldest[0])
    }
  }

  async prepare(options: ReportOptions): Promise<ReportPrepareResult> {
    const validation = validateReportOptions(options)
    if (!validation.ok) {
      return { ok: false, error: validation.errors.join('；') }
    }
    const state = this.store.get()
    const language = state.settings.language
    const data = buildReportData(state, options, new Date())

    if (options.includeAI && options.sections.includes('ai')) {
      if (options.maskAmounts) {
        data.warnings.push({
          code: 'ai-masked',
          message: t("隐藏金额时未生成 AI 分析，避免 AI 文本泄露金额。")
        })
      } else if (
        options.kind === 'diet' &&
        !state.settings.ai.memory.dataAccess.diet.diet
      ) {
        data.warnings.push({
          code: 'diet-scope',
          message: t("饮食 Con 读取饮食数据的权限已关闭，已跳过 AI 章节。")
        })
      } else if (!state.settings.ai.consentAt) {
        data.warnings.push({
          code: 'ai-consent',
          message: t("尚未确认 AI 数据范围，报告已跳过 AI 分析。")
        })
      } else if (!state.settings.ai.apiKeyEnc) {
        data.warnings.push({
          code: 'ai-key',
          message: t("尚未配置 AI API Key，报告已跳过 AI 分析。")
        })
      } else {
        try {
          const messages = buildReportAnalysisMessages(
            data,
            state.settings.ai.dataScope
          )
          data.aiText = await this.ai.complete(state.settings, messages, {
            maxTokens: 800,
            timeoutMs: 30_000,
            kind: 'report'
          })
        } catch (error) {
          data.warnings.push({
            code: 'ai-failed',
            message: t("AI 分析失败，已跳过该章节：{0}", {"0": (error as Error).message})
          })
        }
      }
    }

    if (this.store.get().settings.language !== language) return { ok: false, error: t('语言已变化，请重新生成预览') }
    const token = randomBytes(16).toString('hex')
    const filename = reportFilename(options.kind, options.from, options.to)
    const html = buildReportHtml(data)
    this.cache.set(token, { html, filename, data, language, createdAt: Date.now() })
    this.prune()
    return {
      ok: true,
      token,
      html,
      filename,
      warnings: data.warnings
    }
  }

  async save(token: string, verify?: () => void): Promise<ReportSaveResult> {
    verify?.()
    this.prune()
    const entry = this.cache.get(token)
    if (!entry || entry.language !== this.store.get().settings.language) return { ok: false, error: t("预览已过期，请重新生成报表") }
    const result = await dialog.showSaveDialog({
      title: t("保存 ConTeam PDF 报表"),
      buttonLabel: t("保存"),
      defaultPath: join(app.getPath('documents'), entry.filename),
      filters: [{ name: 'PDF', extensions: ['pdf'] }]
    })
    if (result.canceled || !result.filePath) return { ok: false }
    if (entry.language !== this.store.get().settings.language) return { ok: false, error: t('预览已过期，请重新生成报表') }

    const tempDir = paths.reportsTmpDir()
    await mkdir(tempDir, { recursive: true })
    const base = join(tempDir, `report-${token}`)
    const htmlFile = `${base}.html`
    let window: BrowserWindow | null = null
    try {
      await writeFile(htmlFile, entry.html, 'utf8')
      window = new BrowserWindow({
        show: false,
        width: 1000,
        height: 1400,
        webPreferences: {
          sandbox: true,
          contextIsolation: true,
          nodeIntegration: false,
          backgroundThrottling: false
        }
      })
      await window.loadFile(htmlFile)
      await window.webContents.executeJavaScript(
        'document.fonts.ready.then(() => true)'
      )
      await new Promise((resolve) => setTimeout(resolve, 180))
      const pdf = await window.webContents.printToPDF({
        pageSize: 'A4',
        printBackground: true,
        landscape: Boolean(entry.data.options.landscape),
        displayHeaderFooter: true,
        headerTemplate: '<div></div>',
        footerTemplate:
          `<div style="font-size:8px;width:100%;text-align:center;color:#888">${t('第 {0} 页 / 共 {1} 页', { '0': '<span class="pageNumber"></span>', '1': '<span class="totalPages"></span>' }, entry.language)}</div>`,
        margins: { top: 0.5, bottom: 0.55, left: 0.4, right: 0.4 }
      })
      const targetTmp = `${result.filePath}.tmp`
      verify?.()
      await writeFile(targetTmp, pdf)
      await rename(targetTmp, result.filePath)
      return { ok: true, path: result.filePath }
    } catch (error) {
      return { ok: false, error: (error as Error).message || t("PDF 生成失败") }
    } finally {
      if (window && !window.isDestroyed()) window.destroy()
      await rm(htmlFile, { force: true }).catch(() => undefined)
    }
  }

  discard(token: string): void {
    this.cache.delete(token)
  }
}
