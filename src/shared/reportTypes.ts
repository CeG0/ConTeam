import { t } from "./i18n"
import type {
  Asset,
  AssetType,
  PlanKind,
  PlanItemStatus,
  PlanPriority,
  Snapshot,
  Transaction,
  WeekDayStat
} from './types'
import type { FoodBeacon, Recipe, RecipeRevision } from './types'

export type ReportKind = 'economy' | 'plans' | 'diet'

export interface ReportOptions {
  kind: ReportKind
  from: string
  to: string
  sections: string[]
  includeNotes: boolean
  maskAmounts: boolean
  includeAI: boolean
  landscape: boolean
  assetTypes?: AssetType[]
  transactionTypes?: Array<'expense' | 'income'>
  categories?: string[]
  planKinds?: PlanKind[]
  planStatuses?: PlanItemStatus[]
  priorities?: PlanPriority[]
  dateMode?: 'planned' | 'actual'
  recipeIds?: string[]
  beaconIds?: string[]
  recipeExcludeTerms?: string
  includeRetired?: boolean
}

export interface ReportWarning {
  code: string
  message: string
}

export interface ReportPrepareResult {
  ok: boolean
  token?: string
  html?: string
  filename?: string
  warnings?: ReportWarning[]
  error?: string
}

export interface ReportSaveResult {
  ok: boolean
  path?: string
  error?: string
}

export const ECONOMY_SECTIONS: Array<{ id: string; label: string }> = [
  { id: 'summary', get label() { return t("期间摘要") } },
  { id: 'opening', get label() { return t("期初期末资产") } },
  { id: 'assets', get label() { return t("资产清单") } },
  { id: 'categories', get label() { return t("收支分类") } },
  { id: 'transactions', get label() { return t("流水明细") } },
  { id: 'trend', get label() { return t("资产趋势图") } },
  { id: 'investments', get label() { return t("投资观察") } },
  { id: 'ai', get label() { return t("AI 分析") } }
]

export const PLAN_SECTIONS: Array<{ id: string; label: string }> = [
  { id: 'summary', get label() { return t("期间概要") } },
  { id: 'goals', get label() { return t("长期目标") } },
  { id: 'schedule', get label() { return t("任务安排") } },
  { id: 'completions', get label() { return t("完成记录") } },
  { id: 'exceptions', get label() { return t("未完成/延期/跳过/取消") } },
  { id: 'trend', get label() { return t("完成趋势图") } },
  { id: 'ai', get label() { return t("AI 复盘") } }
]

export interface EconomyReportData {
  currentTotalCNY: number
  opening: { date: string; totalCNY: number } | null
  closing: { date: string; totalCNY: number } | null
  periodIncomeCNY: number
  periodExpenseCNY: number
  periodDeltaCNY: number | null
  assets: Asset[]
  categories: Array<{
    type: 'expense' | 'income'
    category: string
    amountCNY: number
    count: number
  }>
  transactions: Transaction[]
  snapshots: Snapshot[]
  investments: Asset[]
  warnings: ReportWarning[]
}

export interface PlanReportEntry {
  planId: string
  title: string
  kind: PlanKind
  priority: PlanPriority
  originalDate: string
  currentDate: string
  status: PlanItemStatus
  completedAt?: string
  completedDate?: string
  late: boolean
  note?: string
  reason?: string
  postponedTo?: string
}

export interface PlanGoalRow {
  planId: string
  title: string
  kind: PlanKind
  progress: number
  done: number
  total: number
}

export interface PlanReportData {
  due: number
  done: number
  onTime: number
  late: number
  skipped: number
  cancelled: number
  postponed: number
  pending: number
  completionRate: number | null
  onTimeRate: number | null
  showRates: boolean
  futureOnly: boolean
  scheduledEntries: PlanReportEntry[]
  completions: PlanReportEntry[]
  exceptions: PlanReportEntry[]
  goals: PlanGoalRow[]
  trend: WeekDayStat[]
  warnings: ReportWarning[]
}

export interface ReportData {
  kind: ReportKind
  options: ReportOptions
  from: string
  to: string
  generatedAt: string
  displayCurrency: string
  customCurrency?: { code: string; name: string; rateCNY: number }
  fx: { rates: Record<string, number>; updatedAt: string; source: string }
  warnings: ReportWarning[]
  economy?: EconomyReportData
  plans?: PlanReportData
  diet?: {
    recipes: Recipe[]
    beacons: FoodBeacon[]
    revisions: RecipeRevision[]
  }
  aiText?: string
}
