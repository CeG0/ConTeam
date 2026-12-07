import { t } from "./i18n"
import type { AppState, Snapshot, WeekDayStat } from './types'
import type {
  EconomyReportData,
  PlanGoalRow,
  PlanReportData,
  PlanReportEntry,
  ReportData,
  ReportOptions,
  ReportWarning
} from './reportTypes'
import { displayCode } from './money'
import { buildPortfolioHistory } from './portfolioHistory'
import { completionSummary } from './planRecords'
import { exclusionTerms, recipeMatchesExclusion } from './diet'
import {
  addDays,
  buildOccurrenceMap,
  dateRange,
  isDoneRecord,
  isValidDateStr,
  localDateKey,
  planOccurrenceDates,
  planPriority,
  planProgress,
  recordStatus
} from './plans'

export type ReportRangePreset =
  '7d' | '30d' | 'week' | 'month' | 'last-month' | 'custom'

export function reportRangePreset(
  preset: ReportRangePreset,
  today = localDateKey()
): { from: string; to: string } {
  if (preset === '7d') return { from: addDays(today, -6), to: today }
  if (preset === '30d') return { from: addDays(today, -29), to: today }
  if (preset === 'custom') return { from: today, to: today }
  const [y, m, d] = today.split('-').map(Number)
  if (preset === 'week') {
    const day = new Date(Date.UTC(y, m - 1, d)).getUTCDay() || 7
    return { from: addDays(today, -(day - 1)), to: today }
  }
  if (preset === 'month') {
    return { from: `${y}-${String(m).padStart(2, '0')}-01`, to: today }
  }
  const lastMonth = new Date(Date.UTC(y, m - 2, 1))
  const lastMonthEnd = new Date(Date.UTC(y, m - 1, 0))
  const fmt = (date: Date): string =>
    `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(
      date.getUTCDate()
    ).padStart(2, '0')}`
  return { from: fmt(lastMonth), to: fmt(lastMonthEnd) }
}

export interface ReportValidation {
  ok: boolean
  errors: string[]
  options: ReportOptions
}

export function validateReportOptions(
  options: ReportOptions
): ReportValidation {
  const errors: string[] = []
  if (!['economy', 'plans', 'diet'].includes(options.kind))
    errors.push(t("报表类型无效"))
  if (!isValidDateStr(options.from) || !isValidDateStr(options.to)) {
    errors.push(t("日期格式应为 YYYY-MM-DD"))
  } else if (options.from > options.to) {
    errors.push(t("开始日期不能晚于结束日期"))
  }
  if (!Array.isArray(options.sections) || options.sections.length === 0) {
    errors.push(t("请至少选择一个报表章节"))
  }
  if (options.kind === 'diet') {
    if (
      (options.sections || []).some(
        (section) =>
          !['recipes', 'beacons', 'revisions', 'ai'].includes(section)
      )
    )
      errors.push(t("饮食报表章节无效"))
    for (const ids of [options.recipeIds, options.beaconIds]) {
      if (
        ids !== undefined &&
        (!Array.isArray(ids) ||
          ids.length > 500 ||
          ids.some((id) => typeof id !== 'string'))
      )
        errors.push(t("选择的饮食条目无效"))
    }
    if (
      options.recipeExcludeTerms !== undefined &&
      (typeof options.recipeExcludeTerms !== 'string' ||
        options.recipeExcludeTerms.length > 1000)
    )
      errors.push(t("排除词过长或无效"))
  }
  return { ok: errors.length === 0, errors, options }
}

function effectiveAssetTypes(options: ReportOptions): Set<string> {
  return new Set(
    options.assetTypes && options.assetTypes.length
      ? options.assetTypes
      : ['savings', 'realestate', 'investment']
  )
}

function effectiveTransactionTypes(options: ReportOptions): Set<string> {
  return new Set(
    options.transactionTypes && options.transactionTypes.length
      ? options.transactionTypes
      : ['expense', 'income']
  )
}

function reportCutoff(today: string, to: string): string {
  return to < today ? to : today
}

function buildEconomyReport(
  state: AppState,
  options: ReportOptions,
  now: Date
): EconomyReportData {
  const warnings: ReportWarning[] = []
  const typeFilter = effectiveAssetTypes(options)
  const allTypes = typeFilter.size === 3
  const assets = state.assets.filter((asset) => typeFilter.has(asset.type))
  const currentTotalCNY = assets.reduce(
    (sum, asset) => sum + asset.amountCNY,
    0
  )

  const snapshotValueFor = (snapshot: Snapshot): number => {
    if (allTypes) return snapshot.totalCNY
    return assets.reduce(
      (sum, asset) => sum + (snapshot.byAssetCNY[asset.id] || 0),
      0
    )
  }

  const openingSnapshot = [...state.snapshots]
    .filter((snapshot) => snapshot.date < options.from)
    .sort((a, b) => b.date.localeCompare(a.date))[0]
  const closingSnapshot = [...state.snapshots]
    .filter((snapshot) => snapshot.date <= options.to)
    .sort((a, b) => b.date.localeCompare(a.date))[0]
  const opening = openingSnapshot
    ? {
        date: openingSnapshot.date,
        totalCNY: snapshotValueFor(openingSnapshot)
      }
    : null
  const closing = closingSnapshot
    ? {
        date: closingSnapshot.date,
        totalCNY: snapshotValueFor(closingSnapshot)
      }
    : null

  if (!opening)
    warnings.push({
      code: 'opening-missing',
      message: t("缺少开始日前的资产快照，期初资产无法计算。")
    })
  if (!closing)
    warnings.push({
      code: 'closing-missing',
      message: t("缺少结束日前资产快照，期末资产无法计算。")
    })
  if (state.settings.fx.source === 'fallback') {
    warnings.push({
      code: 'fx-fallback',
      message: t("当前汇率为估算值，跨币种金额仅供参考。")
    })
  }
  if (!assets.length)
    warnings.push({ code: 'no-assets', message: t("当前筛选范围内没有资产。") })

  const categoryFilter = new Set(options.categories || [])
  const transactionTypes = effectiveTransactionTypes(options)
  const transactions = state.transactions
    .filter((item) => item.date >= options.from && item.date <= options.to)
    .filter((item) => transactionTypes.has(item.type))
    .filter((item) => !categoryFilter.size || categoryFilter.has(item.category))
    .sort(
      (a, b) =>
        a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt)
    )
  if (!transactions.length)
    warnings.push({
      code: 'no-transactions',
      message: t("期间没有符合筛选条件的流水。")
    })

  const categoryMap = new Map<
    string,
    {
      type: 'expense' | 'income'
      category: string
      amountCNY: number
      count: number
    }
  >()
  for (const item of transactions) {
    const key = `${item.type}|${item.category}`
    const current = categoryMap.get(key) || {
      type: item.type,
      category: item.category,
      amountCNY: 0,
      count: 0
    }
    current.amountCNY += item.amountCNY
    current.count += 1
    categoryMap.set(key, current)
  }
  const categories = [...categoryMap.values()].sort(
    (a, b) => b.amountCNY - a.amountCNY
  )
  const periodIncomeCNY = transactions
    .filter((item) => item.type === 'income')
    .reduce((sum, item) => sum + item.amountCNY, 0)
  const periodExpenseCNY = transactions
    .filter((item) => item.type === 'expense')
    .reduce((sum, item) => sum + item.amountCNY, 0)
  const periodDeltaCNY =
    opening && closing ? closing.totalCNY - opening.totalCNY : null

  const snapshots = state.snapshots
    .filter(
      (snapshot) => snapshot.date >= options.from && snapshot.date <= options.to
    )
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((snapshot) => ({
      ...snapshot,
      totalCNY: snapshotValueFor(snapshot)
    }))
  if (snapshots.length < 2) {
    warnings.push({
      code: 'few-snapshots',
      message: t("期间快照不足两条，趋势图参考价值有限。")
    })
  }

  const investments = assets.filter((asset) => asset.type === 'investment')
  warnings.push({
    code: 'model-limitation',
    message:
      t("关联账户的收支已调整当前储蓄余额，旧版及仅记账流水不回放余额；补记流水只改变当前余额与今日快照，不重写历史快照。尚未启用持仓成本、已实现收益与负债章节。")
  })

  return {
    currentTotalCNY,
    opening,
    closing,
    periodIncomeCNY,
    periodExpenseCNY,
    periodDeltaCNY,
    assets,
    categories,
    transactions,
    snapshots,
    investments,
    warnings
  }
}

const STATUS_LABELS: Record<string, string> = {
  get pending() { return t("待完成") },
  get done() { return t("已完成") },
  get skipped() { return t("已跳过") },
  get cancelled() { return t("已取消") },
  get postponed() { return t("已延期") }
}

export function planStatusLabel(status: string): string {
  return STATUS_LABELS[status] || status
}

function buildPlanReport(
  state: AppState,
  options: ReportOptions,
  now: Date
): PlanReportData {
  const today = localDateKey(now)
  const warnings: ReportWarning[] = []
  const kindFilter = new Set(
    options.planKinds && options.planKinds.length
      ? options.planKinds
      : ['long', 'daily']
  )
  const plans = state.plans.filter(
    (plan) => !plan.archived && kindFilter.has(plan.kind)
  )
  if (!plans.length)
    warnings.push({ code: 'no-plans', message: t("所选范围内没有计划。") })
  if (options.from > today) {
    warnings.push({
      code: 'future-range',
      message: t("所选时段尚未开始，只列出已有安排，不计算实际完成率。")
    })
  }
  if (!state.snapshots.length) {
    warnings.push({
      code: 'no-snapshots',
      message: t("尚无资产快照；计划报表不依赖资产趋势。")
    })
  }
  const map = buildOccurrenceMap(state.checkins)
  const statusFilter = new Set(options.planStatuses || [])
  const priorityFilter = new Set(options.priorities || [])
  const dateMode = options.dateMode || 'planned'
  const cutoff = reportCutoff(today, options.to)

  const entries: PlanReportEntry[] = []
  if (dateMode === 'actual') {
    for (const record of state.checkins) {
      if (!isDoneRecord(record) || !record.completedDate) continue
      if (
        record.completedDate < options.from ||
        record.completedDate > options.to
      )
        continue
      const plan = plans.find((item) => item.id === record.planId)
      if (!plan) continue
      if (statusFilter.size && !statusFilter.has('done')) continue
      if (priorityFilter.size && !priorityFilter.has(planPriority(plan)))
        continue
      entries.push({
        planId: plan.id,
        title: plan.title,
        kind: plan.kind,
        priority: planPriority(plan),
        originalDate: record.date,
        currentDate: record.postponedTo || record.date,
        status: 'done',
        completedAt: record.completedAt,
        completedDate: record.completedDate,
        late: Boolean(record.completedDate > record.date),
        note: options.includeNotes ? completionSummary(record) || undefined : undefined,
        reason: options.includeNotes ? record.reason : undefined,
        postponedTo: record.postponedTo
      })
    }
  } else {
    const dates = dateRange(options.from, options.to, 1000)
    for (const plan of plans) {
      // Editing a schedule must not erase recorded historical occurrences from exports.
      const planDates = Array.from(new Set([
        ...planOccurrenceDates(plan, options.from, options.to),
        ...state.checkins.filter((item) => item.planId === plan.id && item.date >= options.from && item.date <= options.to).map((item) => item.date)
      ])).sort()
      void dates
      for (const date of planDates) {
        const record = map.get(`${plan.id}|${date}`)
        const status = recordStatus(record)
        if (statusFilter.size && !statusFilter.has(status)) continue
        if (priorityFilter.size && !priorityFilter.has(planPriority(plan)))
          continue
        const currentDate =
          status === 'postponed' && record?.postponedTo
            ? record.postponedTo
            : date
        entries.push({
          planId: plan.id,
          title: plan.title,
          kind: plan.kind,
          priority: planPriority(plan),
          originalDate: date,
          currentDate,
          status,
          completedAt: record?.completedAt,
          completedDate: record?.completedDate,
          late:
            status === 'done' &&
            Boolean(record?.completedDate && record.completedDate > date),
          note: options.includeNotes && record ? completionSummary(record) || undefined : undefined,
          reason: options.includeNotes ? record?.reason : undefined,
          postponedTo: record?.postponedTo
        })
      }
    }
  }

  const futureOnly = options.from > today
  const statEntries =
    dateMode === 'planned'
      ? entries.filter((item) => item.originalDate <= cutoff)
      : entries
  const futureEntries =
    dateMode === 'planned'
      ? entries.filter((item) => item.originalDate > today)
      : []
  const due = statEntries.filter((item) => item.status !== 'cancelled').length
  const done = statEntries.filter((item) => item.status === 'done').length
  const onTime = statEntries.filter(
    (item) => item.status === 'done' && !item.late
  ).length
  const late = statEntries.filter(
    (item) => item.status === 'done' && item.late
  ).length
  const skipped = statEntries.filter((item) => item.status === 'skipped').length
  const cancelled = statEntries.filter(
    (item) => item.status === 'cancelled'
  ).length
  const postponed = statEntries.filter(
    (item) => item.status === 'postponed'
  ).length
  const pending = statEntries.filter((item) => item.status === 'pending').length
  const showRates =
    dateMode === 'planned' &&
    !futureOnly &&
    !statusFilter.size &&
    !priorityFilter.size
  const completionRate = dateMode === 'planned' && due > 0 ? done / due : null
  const onTimeRate = dateMode === 'planned' && due > 0 ? onTime / due : null
  if (futureEntries.length) {
    warnings.push({
      code: 'future-entries',
      message: t("所选时段包含 {0} 条未来安排，未计入完成率，仅在任务安排中列出。", {"0": futureEntries.length})
    })
  }

  const scheduledEntries = entries
    .filter((item) => item.status === 'pending' || item.status === 'postponed')
    .sort(
      (a, b) =>
        a.originalDate.localeCompare(b.originalDate) ||
        priorityWeight(a.priority) - priorityWeight(b.priority)
    )
  const completions = entries
    .filter((item) => item.status === 'done')
    .sort((a, b) =>
      (b.completedDate || b.originalDate).localeCompare(
        a.completedDate || a.originalDate
      )
    )
  const exceptions = entries
    .filter((item) => item.status === 'skipped' || item.status === 'cancelled')
    .sort((a, b) => b.originalDate.localeCompare(a.originalDate))

  const goals: PlanGoalRow[] = plans
    .filter((plan) => plan.kind === 'long')
    .map((plan) => {
      const progress = planProgress(plan, state.checkins, cutoff)
      return {
        planId: plan.id,
        title: plan.title,
        kind: plan.kind,
        progress: progress.rate,
        done: progress.done,
        total: progress.total
      }
    })
    .filter((goal) => goal.total > 0)

  const trend: WeekDayStat[] = []
  if (options.from <= today) {
    const trendDates = dateRange(
      options.from,
      options.to < today ? options.to : today,
      120
    )
    if (
      dateRange(options.from, options.to < today ? options.to : today, 5000)
        .length > trendDates.length
    ) {
      warnings.push({
        code: 'trend-truncated',
        message: t("完成趋势图仅显示前 120 天，明细仍按完整范围统计。")
      })
    }
    for (const date of trendDates) {
      const duePlans = plans.filter(
        (plan) => planOccurrenceDates(plan, date, date).length > 0
      )
      const donePlans = duePlans.filter((plan) => {
        const record = map.get(`${plan.id}|${date}`)
        return isDoneRecord(record)
      })
      trend.push({ date, due: duePlans.length, done: donePlans.length })
    }
  }

  if (statusFilter.size || priorityFilter.size) {
    warnings.push({
      code: 'subset-filter',
      message: t("已按状态或优先级筛选，报告仅代表所选子集，不输出整体完成率。")
    })
  }
  if (dateMode === 'actual') {
    warnings.push({
      code: 'actual-mode',
      message: t("按实际完成日统计，仅列出实际完成记录，不计算计划完成率。")
    })
  }
  warnings.push({
    code: 'model-limitation',
    message:
      t("当前版本尚未启用子任务、目标量化和多级模板；长期计划进度按有效执行实例计算。")
  })

  return {
    due,
    done,
    onTime,
    late,
    skipped,
    cancelled,
    postponed,
    pending,
    completionRate,
    onTimeRate,
    showRates,
    futureOnly,
    scheduledEntries,
    completions,
    exceptions,
    goals,
    trend,
    warnings
  }
}

function priorityWeight(priority: string): number {
  return priority === 'high' ? 0 : priority === 'low' ? 2 : 1
}

export function buildReportData(
  state: AppState,
  options: ReportOptions,
  now = new Date()
): ReportData {
  const today = localDateKey(now)
  const warnings: ReportWarning[] = []
  warnings.push({
    code: 'local-first',
    message:
      t("本报告由本地数据生成，金额按生成时的显示币种与汇率计算；不包含导出后被修改的数据。")
  })
  const displayCurrency = displayCode(state.settings)
  const data: ReportData = {
    kind: options.kind,
    options,
    from: options.from,
    to: options.to,
    generatedAt: now.toISOString(),
    displayCurrency,
    customCurrency: state.settings.customCurrency,
    fx: {
      rates: { ...state.settings.fx.rates },
      updatedAt: state.settings.fx.updatedAt,
      source: state.settings.fx.source
    },
    warnings
  }
  if (options.kind === 'economy') {
    data.economy = buildEconomyReport({
      ...state,
      snapshots: buildPortfolioHistory(state.snapshots, state.transactions)
    }, options, now)
    warnings.push(...data.economy.warnings)
  } else if (options.kind === 'plans') {
    data.plans = buildPlanReport(state, options, now)
    warnings.push(...data.plans.warnings)
  } else {
    const terms = exclusionTerms(options.recipeExcludeTerms || '')
    const recipeIds =
      options.recipeIds === undefined ? null : new Set(options.recipeIds)
    const beaconIds =
      options.beaconIds === undefined ? null : new Set(options.beaconIds)
    const recipes = state.diet.recipes.filter(
      (item) =>
        (!recipeIds || recipeIds.has(item.id)) &&
        (options.includeRetired || item.status === 'active') &&
        !recipeMatchesExclusion(item, terms)
    )
    const selected = new Set(recipes.map((item) => item.id))
    data.diet = {
      recipes: options.sections.includes('recipes') ? recipes : [],
      beacons: options.sections.includes('beacons')
        ? state.diet.beacons.filter(
            (item) =>
              (!beaconIds || beaconIds.has(item.id)) &&
              (options.includeRetired || item.status === 'active')
          )
        : [],
      revisions: options.sections.includes('revisions')
        ? state.diet.revisions.filter(
            (item) =>
              selected.has(item.recipeId) &&
              !recipeMatchesExclusion(item.snapshot, terms) &&
              localDateKey(new Date(item.at)) >= options.from &&
              localDateKey(new Date(item.at)) <= options.to
          )
        : []
    }
    warnings.push({
      code: 'diet-selection',
      message:
        t("食谱与信标按当前所选内容导出；日期范围只限制食谱修改记录。排除词匹配名称、标签、食材、制作方法与备注，不代表过敏原检测。")
    })
  }
  if (options.from > today) {
    warnings.push({
      code: 'future',
      message: t("时段开始日晚于今天，实际财务与完成率不会计算，只保留已有安排。")
    })
  }
  if (options.maskAmounts) {
    warnings.push({ code: 'masked', message: t("报告已按隐私选项隐藏金额。") })
  }
  return data
}

export function reportFilename(
  kind: ReportOptions['kind'],
  from: string,
  to: string
): string {
  const label =
    kind === 'economy' ? t("经济Con") : kind === 'plans' ? t("计划Con") : t("饮食Con")
  return `ConTeam_${label}_${from}_${to}.pdf`
}
