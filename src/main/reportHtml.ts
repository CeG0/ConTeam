import { categoryLabel, savingsTypeLabel } from '../shared/categories'
import { t, getLanguage, localizeGeneratedText } from "../shared/i18n"
import type { ReportData } from '../shared/reportTypes'
import type { AssetType, PublicSettings } from '../shared/types'
import { formatCNY, formatPercent } from '../shared/money'
import { planStatusLabel } from '../shared/reportData'
import { validDietImage } from '../shared/diet'
import { APP_VERSION } from '../shared/version'

function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function typeLabel(type: AssetType): string {
  return type === 'savings' ? t("储蓄") : type === 'realestate' ? t("不动产") : t("理财")
}

function dateTimeLabel(iso: string): string {
  const date = new Date(iso)
  return Number.isNaN(date.getTime())
    ? iso
    : date.toLocaleString(getLanguage(), {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit'
      })
}

function rateContext(data: ReportData): PublicSettings {
  return {
    displayCurrency:
      data.customCurrency && data.displayCurrency === data.customCurrency.code
        ? 'CUSTOM'
        : data.displayCurrency,
    customCurrency: data.customCurrency,
    fx: data.fx
  } as unknown as PublicSettings
}

function money(
  data: ReportData,
  value: number | null | undefined,
  signed = false
): string {
  if (data.options.maskAmounts) return '••••'
  if (value === null || value === undefined || !Number.isFinite(value))
    return '—'
  return formatCNY(value, rateContext(data), { signed })
}

function percent(value: number | null | undefined): string {
  if (value === null || value === undefined) return '—'
  return formatPercent(value * 100, {})
}

function warningHtml(data: ReportData): string {
  if (!data.warnings.length) return ''
  return `<div class="warnings"><strong>${t("数据说明与限制")}</strong><ul>${data.warnings
    .map((item) => `<li>${escapeHtml(item.message)}</li>`)
    .join('')}</ul></div>`
}

function lineChart(
  data: ReportData,
  points: Array<{ label: string; value: number }>,
  color = '#5b7cfa'
): string {
  if (points.length < 2) {
    return `<div class="empty">${t("快照不足，无法绘制趋势图。")}</div>`
  }
  const width = 980
  const height = 250
  const padding = { left: 64, right: 24, top: 18, bottom: 38 }
  const innerW = width - padding.left - padding.right
  const innerH = height - padding.top - padding.bottom
  const min = Math.min(...points.map((point) => point.value))
  const max = Math.max(...points.map((point) => point.value))
  const range = max - min || 1
  const x = (index: number): number =>
    padding.left +
    (points.length === 1 ? 0 : (index / (points.length - 1)) * innerW)
  const y = (value: number): number =>
    padding.top + innerH - ((value - min) / range) * innerH
  const coords = points.map(
    (point, index) => `${x(index).toFixed(1)},${y(point.value).toFixed(1)}`
  )
  const area = `${padding.left},${padding.top + innerH} ${coords.join(' ')} ${
    padding.left + innerW
  },${padding.top + innerH}`
  const labelIndexes = new Set([
    0,
    Math.floor(points.length / 4),
    Math.floor(points.length / 2),
    Math.floor((points.length * 3) / 4),
    points.length - 1
  ])
  const grid = [0, 0.25, 0.5, 0.75, 1]
    .map((ratio) => {
      const gy = padding.top + innerH * ratio
      const value = max - range * ratio
      return `<line x1="${padding.left}" y1="${gy}" x2="${padding.left + innerW}" y2="${gy}" stroke="#e7eaf3" stroke-dasharray="3 4"/><text x="${padding.left - 8}" y="${gy + 4}" text-anchor="end" font-size="10" fill="#7b8499">${escapeHtml(
        data.options.maskAmounts ? '••••' : formatCNY(value, rateContext(data))
      )}</text>`
    })
    .join('')
  return `<svg class="chart" viewBox="0 0 ${width} ${height}" role="img">
    ${grid}
    <polygon points="${area}" fill="${color}" opacity="0.10"/>
    <polyline points="${coords.join(' ')}" fill="none" stroke="${color}" stroke-width="2.5" stroke-linejoin="round"/>
    ${points
      .map((point, index) =>
        labelIndexes.has(index)
          ? `<text x="${x(index)}" y="${height - 14}" text-anchor="middle" font-size="10" fill="#7b8499">${escapeHtml(
              point.label
            )}</text>`
          : ''
      )
      .join('')}
  </svg>`
}

function planTrendChart(data: ReportData): string {
  if (!data.plans || data.plans.trend.length < 2) {
    return `<div class="empty">${t("期间完成数据不足，无法绘制趋势图。")}</div>`
  }
  const width = 980
  const height = 240
  const padding = { left: 42, right: 20, top: 16, bottom: 38 }
  const innerW = width - padding.left - padding.right
  const innerH = height - padding.top - padding.bottom
  const max = Math.max(
    1,
    ...data.plans.trend.flatMap((day) => [day.due, day.done])
  )
  const count = data.plans.trend.length
  const group = innerW / count
  const bars = data.plans.trend
    .map((day, index) => {
      const groupX = padding.left + index * group
      const barW = Math.max(2, Math.min(12, group * 0.28))
      const dueH = (day.due / max) * innerH
      const doneH = (day.done / max) * innerH
      const showLabel =
        index === 0 || index === count - 1 || index === Math.floor(count / 2)
      return `<rect x="${groupX + group / 2 - barW - 1}" y="${padding.top + innerH - dueH}" width="${barW}" height="${dueH}" fill="#c7d2fe" rx="2"/>
        <rect x="${groupX + group / 2 + 1}" y="${padding.top + innerH - doneH}" width="${barW}" height="${doneH}" fill="#14b8a6" rx="2"/>
        ${
          showLabel
            ? `<text x="${groupX + group / 2}" y="${height - 14}" text-anchor="middle" font-size="10" fill="#7b8499">${escapeHtml(
                day.date.slice(5)
              )}</text>`
            : ''
        }`
    })
    .join('')
  const legend = `<div class="legend"><span><i style="background:#c7d2fe"></i>${t("应完成")}</span><span><i style="background:#14b8a6"></i>${t("已完成")}</span></div>`
  return `${legend}<svg class="chart" viewBox="0 0 ${width} ${height}" role="img">${bars}</svg>`
}

function summaryCards(data: ReportData): string {
  if (data.economy) {
    const economy = data.economy
    return `<div class="cards">
      <div class="stat"><span>${t("当前总资产")}</span><strong>${money(data, economy.currentTotalCNY)}</strong></div>
      <div class="stat"><span>${t("期间收入")}</span><strong>${money(data, economy.periodIncomeCNY)}</strong></div>
      <div class="stat"><span>${t("期间支出")}</span><strong>${money(data, economy.periodExpenseCNY)}</strong></div>
      <div class="stat ${economy.periodDeltaCNY !== null && economy.periodDeltaCNY < 0 ? 'down' : ''}"><span>${t("期间资产变化")}</span><strong>${money(
        data,
        economy.periodDeltaCNY,
        true
      )}</strong></div>
    </div>`
  }
  if (data.plans) {
    const plans = data.plans
    return `<div class="cards">
      <div class="stat"><span>${t("到期实例")}</span><strong>${plans.due}</strong></div>
      <div class="stat"><span>${t("完成")}</span><strong>${plans.done}</strong></div>
      <div class="stat"><span>${t("按时完成率")}</span><strong>${plans.showRates ? percent(plans.onTimeRate) : '—'}</strong></div>
      <div class="stat"><span>${t("跳过/取消")}</span><strong>${plans.skipped}/${plans.cancelled}</strong></div>
    </div>`
  }
  return ''
}

function economySections(data: ReportData): string {
  if (!data.economy) return ''
  const economy = data.economy
  const sections = new Set(data.options.sections)
  const parts: string[] = []
  if (sections.has('summary')) {
    parts.push(`<section><h2>${t("期间摘要")}</h2>${summaryCards(data)}
      <p class="muted">${t("口径：期间收支按流水日期；期初期末资产来自资产快照；当前总资产为筛选后的资产市值。关联收支会调整当前储蓄余额；仅记账流水不调整。尚未启用持仓成本与负债章节。")}</p>
      </section>`)
  }
  if (sections.has('opening')) {
    parts.push(`<section><h2>${t("期初 / 期末资产")}</h2>
      <table><thead><tr><th>${t("项目")}</th><th class="right">${t("金额")}</th><th>${t("日期")}</th></tr></thead><tbody>
      <tr><td>${t("期初资产")}</td><td class="right">${money(data, economy.opening?.totalCNY)}</td><td>${escapeHtml(economy.opening?.date || t("缺失"))}</td></tr>
      <tr><td>${t("期末资产")}</td><td class="right">${money(data, economy.closing?.totalCNY)}</td><td>${escapeHtml(economy.closing?.date || t("缺失"))}</td></tr>
      <tr><td>${t("期间变化")}</td><td class="right">${money(data, economy.periodDeltaCNY, true)}</td><td>—</td></tr>
      </tbody></table></section>`)
  }
  if (sections.has('assets')) {
    parts.push(
      `<section><h2>${t("资产清单")}</h2>${economy.assets.length
          ? `<table><thead><tr><th>${t("名称")}</th><th>${t("类型")}</th><th class="right">${t("当前市值")}</th><th>${t("详情")}</th></tr></thead><tbody>${economy.assets
              .map((asset) => {
                const meta = asset.meta
                const detail =
                  meta.kind === 'savings'
                    ? `${t(meta.bank)} · ${savingsTypeLabel(meta.savingsType)}`
                    : meta.kind === 'realestate'
                      ? meta.location || t("不动产")
                      : `${meta.code}${meta.shares ? t(" · {0} 份", {"0": meta.shares}) : ''}`
                return `<tr><td>${escapeHtml(asset.name)}</td><td>${escapeHtml(typeLabel(asset.type))}</td><td class="right">${money(
                  data,
                  asset.amountCNY
                )}</td><td>${escapeHtml(detail)}</td></tr>`
              })
              .join('')}</tbody></table>`
          : `<div class="empty">${t("筛选范围内没有资产。")}</div>`}</section>`
    )
  }
  if (sections.has('categories')) {
    parts.push(
      `<section><h2>${t("收支分类")}</h2>${economy.categories.length
          ? `<table><thead><tr><th>${t("类型")}</th><th>${t("类别")}</th><th class="right">${t("金额")}</th><th class="right">${t("笔数")}</th></tr></thead><tbody>${economy.categories
              .map(
                (item) =>
                  `<tr><td>${item.type === 'income' ? t("收入") : t("支出")}</td><td>${escapeHtml(
                    categoryLabel(item.category)
                  )}</td><td class="right">${money(data, item.amountCNY)}</td><td class="right">${item.count}</td></tr>`
              )
              .join('')}</tbody></table>`
          : `<div class="empty">${t("期间没有符合条件的分类。")}</div>`}</section>`
    )
  }
  if (sections.has('transactions')) {
    const maxRows = 5000
    parts.push(
      `<section><h2>${t("流水明细")}</h2>${economy.transactions.length
          ? `<p class="muted">${t("共")} ${economy.transactions.length} ${t("条")}${economy.transactions.length > maxRows
                ? t("，报告最多输出前 {0} 条", {"0": maxRows})
                : ''}。</p>
        <table><thead><tr><th>${t("日期")}</th><th>${t("类型")}</th><th>${t("类别")}</th><th class="right">${t("金额")}</th>${data.options.includeNotes ? `<th>${t("备注")}</th>` : ''}</tr></thead><tbody>${economy.transactions
          .slice(0, maxRows)
          .map(
            (item) =>
              `<tr><td>${item.date}</td><td>${item.type === 'income' ? t("收入") : t("支出")}</td><td>${escapeHtml(
                categoryLabel(item.category)
              )}</td><td class="right">${money(data, item.amountCNY, item.type === 'income')}</td>${
                data.options.includeNotes
                  ? `<td>${escapeHtml(item.note || '')}</td>`
                  : ''
              }</tr>`
          )
          .join('')}</tbody></table>`
          : `<div class="empty">${t("期间没有符合筛选条件的流水。")}</div>`}</section>`
    )
  }
  if (sections.has('trend')) {
    parts.push(
      `<section><h2>${t("资产趋势")}</h2>${lineChart(
        data,
        economy.snapshots.map((snapshot) => ({
          label: snapshot.date.slice(5),
          value: snapshot.totalCNY
        }))
      )}</section>`
    )
  }
  if (sections.has('investments')) {
    parts.push(
      `<section><h2>${t("投资观察")}</h2>${economy.investments.length
          ? `<table><thead><tr><th>${t("名称")}</th><th>${t("代码")}</th><th>${t("份额")}</th><th class="right">${t("市值")}</th><th>${t("行情时间")}</th></tr></thead><tbody>${economy.investments
              .map((asset) => {
                const meta =
                  asset.meta.kind === 'investment' ? asset.meta : null
                return `<tr><td>${escapeHtml(asset.name)}</td><td>${escapeHtml(meta?.code || '')}</td><td>${meta?.shares ?? t("手动")}</td><td class="right">${money(
                  data,
                  asset.amountCNY
                )}</td><td>${escapeHtml(meta?.quote?.at || t("无行情"))}</td></tr>`
              })
              .join('')}</tbody></table>
        <p class="muted">${t("当前版本不计算持仓成本与已实现收益，仅展示市值与行情时间。")}</p>`
          : `<div class="empty">${t("筛选范围内没有理财资产。")}</div>`}</section>`
    )
  }
  if (sections.has('ai')) {
    parts.push(
      `<section><h2>${t("AI 分析")}</h2>${data.aiText
          ? `<div class="ai-text">${escapeHtml(data.aiText)}</div>`
          : `<div class="empty">${t("未生成 AI 分析（未配置/未同意数据范围/失败或隐藏金额时跳过）。")}</div>`}</section>`
    )
  }
  return parts.join('')
}

function planSections(data: ReportData): string {
  if (!data.plans) return ''
  const plans = data.plans
  const sections = new Set(data.options.sections)
  const parts: string[] = []
  if (sections.has('summary')) {
    parts.push(`<section><h2>${t("期间概要")}</h2>${summaryCards(data)}
      <p class="muted">${t("统计口径：")}${data.options.dateMode === 'actual' ? t("按实际完成日期") : t("按原计划日期")}；${plans.showRates
          ? t("展示安排完成率与按时完成率。")
          : t("当前筛选/统计模式不输出整体完成率。")}${plans.futureOnly ? t("所选时段尚未开始。") : ''}</p>
      <table><thead><tr><th>${t("指标")}</th><th class="right">${t("数量")}</th></tr></thead><tbody>
      <tr><td>${t("到期实例（不含取消）")}</td><td class="right">${plans.due}</td></tr>
      <tr><td>${t("完成 / 按时 / 迟到")}</td><td class="right">${plans.done} / ${plans.onTime} / ${plans.late}</td></tr>
      <tr><td>${t("跳过 / 取消 / 延期")}</td><td class="right">${plans.skipped} / ${plans.cancelled} / ${plans.postponed}</td></tr>
      <tr><td>${t("待完成")}</td><td class="right">${plans.pending}</td></tr>
      </tbody></table></section>`)
  }
  if (sections.has('goals')) {
    parts.push(
      `<section><h2>${t("长期目标")}</h2>${plans.goals.length
          ? `<table><thead><tr><th>${t("目标")}</th><th class="right">${t("完成/应完成")}</th><th class="right">${t("进度")}</th></tr></thead><tbody>${plans.goals
              .map(
                (goal) =>
                  `<tr><td>${escapeHtml(goal.title)}</td><td class="right">${goal.done}/${goal.total}</td><td class="right">${percent(goal.progress)}</td></tr>`
              )
              .join('')}</tbody></table>`
          : `<div class="empty">${t("所选范围内没有可统计的长期目标。")}</div>`}</section>`
    )
  }
  if (sections.has('schedule')) {
    parts.push(
      `<section><h2>${t("任务安排")}</h2>${plans.scheduledEntries.length
          ? `<table><thead><tr><th>${t("任务")}</th><th>${t("原计划日")}</th><th>${t("当前日期")}</th><th>${t("状态")}</th><th>${t("优先级")}</th></tr></thead><tbody>${plans.scheduledEntries
              .slice(0, 5000)
              .map(
                (entry) =>
                  `<tr><td>${escapeHtml(entry.title)}</td><td>${entry.originalDate}</td><td>${entry.currentDate}</td><td>${escapeHtml(
                    planStatusLabel(entry.status)
                  )}</td><td>${escapeHtml(entry.priority)}</td></tr>`
              )
              .join('')}</tbody></table>`
          : `<div class="empty">${t("没有待完成或延期任务。")}</div>`}</section>`
    )
  }
  if (sections.has('completions')) {
    const showNotes = data.options.includeNotes
    parts.push(
      `<section><h2>${t("完成记录")}</h2>${plans.completions.length
          ? `<table><thead><tr><th>${t("任务")}</th><th>${t("原计划日")}</th><th>${t("完成日期")}</th><th>${t("是否迟到")}</th>${showNotes ? `<th>${t("完成总结")}</th>` : ''}</tr></thead><tbody>${plans.completions
              .slice(0, 5000)
              .map(
                (entry) =>
                  `<tr><td>${escapeHtml(entry.title)}</td><td>${entry.originalDate}</td><td>${escapeHtml(
                    entry.completedDate || entry.completedAt || '—'
                  )}</td><td>${entry.late ? t("是") : t("否")}</td>${
                    showNotes ? `<td class="plan-note">${escapeHtml(entry.note || '—')}</td>` : ''
                  }</tr>`
              )
              .join('')}</tbody></table>`
          : `<div class="empty">${t("期间没有完成记录。")}</div>`}</section>`
    )
  }
  if (sections.has('exceptions')) {
    parts.push(
      `<section><h2>${t("未完成 / 跳过 / 取消 / 延期")}</h2>${plans.exceptions.length ||
        plans.scheduledEntries.some((entry) => entry.status === 'postponed')
          ? `<table><thead><tr><th>${t("任务")}</th><th>${t("原计划日")}</th><th>${t("状态")}</th><th>${t("原因")}</th></tr></thead><tbody>${[
              ...plans.exceptions,
              ...plans.scheduledEntries.filter(
                (entry) => entry.status === 'postponed'
              )
            ]
              .slice(0, 5000)
              .map(
                (entry) =>
                  `<tr><td>${escapeHtml(entry.title)}</td><td>${entry.originalDate}</td><td>${escapeHtml(
                    planStatusLabel(entry.status)
                  )}</td><td>${escapeHtml(entry.reason || '—')}</td></tr>`
              )
              .join('')}</tbody></table>`
          : `<div class="empty">${t("没有异常或延期记录。")}</div>`}</section>`
    )
  }
  if (sections.has('trend')) {
    parts.push(`<section><h2>${t("完成趋势")}</h2>${planTrendChart(data)}</section>`)
  }
  if (sections.has('ai')) {
    parts.push(
      `<section><h2>${t("AI 复盘")}</h2>${data.aiText
          ? `<div class="ai-text">${escapeHtml(data.aiText)}</div>`
          : `<div class="empty">${t("未生成 AI 复盘（未配置/未同意数据范围/失败或隐藏金额时跳过）。")}</div>`}</section>`
    )
  }
  return parts.join('')
}

function dietSections(data: ReportData): string {
  if (!data.diet) return ''
  const parts: string[] = []
  const text = (value: string): string =>
    `<div class="diet-text">${escapeHtml(value || t("未填写"))}</div>`
  const picture = (value?: string): string =>
    validDietImage(value)
      ? `<img class="food-photo" src="${value}${t("\" alt=\"菜品图片\">")}`
      : ''
  if (data.options.sections.includes('recipes')) {
    parts.push(
      `<section class="diet-section"><h2>${t("食谱")} ${data.diet.recipes.length} ${t("道")}</h2>${data.diet.recipes
          .map(
            (recipe) =>
              `<article class="recipe-sheet"><h3>${escapeHtml(recipe.name)}${recipe.status === 'retired' ? t("（已作废）") : ''}</h3>
      <p class="muted">${escapeHtml(recipe.tags.join(' · '))}</p>${picture(recipe.image)}
      <h4>${t("食材")}</h4>${text(recipe.ingredients)}<h4>${t("制作方法")}</h4>${text(recipe.method)}
      ${data.options.includeNotes && recipe.notes ? `<h4>${t("备注")}</h4>${text(recipe.notes)}` : ''}</article>`
          )
          .join('') || `<p>${t("没有选择食谱。")}</p>`}</section>`
    )
  }
  if (data.options.sections.includes('beacons')) {
    parts.push(
      `<section class="diet-section"><h2>${t("美食信标")} ${data.diet.beacons.length} ${t("处")}</h2>${data.diet.beacons
          .map(
            (beacon) =>
              `<article class="recipe-sheet"><h3>${escapeHtml(beacon.name)} ${t("· 心动值")} ${beacon.rating}/5${beacon.status === 'invalid' ? t("（已失效）") : ''}</h3>
      ${text(beacon.address)}${picture(beacon.image)}${data.options.includeNotes ? text(beacon.notes) : ''}</article>`
          )
          .join('') || `<p>${t("没有选择美食信标。")}</p>`}</section>`
    )
  }
  if (data.options.sections.includes('revisions')) {
    const labels = {
      create: t("创建"),
      update: t("修改"),
      retire: t("作废"),
      restore: t("恢复")
    }
    parts.push(
      `<section class="diet-section"><h2>${t("食谱修改记录")}</h2>${data.diet.revisions
          .map(
            (revision) =>
              `<article class="recipe-sheet"><h3>${escapeHtml(revision.snapshot.name)} · ${escapeHtml(labels[revision.action] || revision.action)}</h3>
      <p class="muted">${escapeHtml(dateTimeLabel(revision.at))} · ${escapeHtml(revision.snapshot.tags.join(' · '))}</p>
      <h4>${t("当时的食材")}</h4>${text(revision.snapshot.ingredients)}<h4>${t("当时的制作方法")}</h4>${text(revision.snapshot.method)}
      ${data.options.includeNotes ? text(revision.snapshot.notes) : ''}</article>`
          )
          .join('') || `<p>${t("所选日期内没有符合条件的修改记录。")}</p>`}</section>`
    )
  }
  if (data.options.sections.includes('ai'))
    parts.push(
      `<section><h2>${t("AI 营养搭配建议")}</h2>${text(data.aiText || t("未生成 AI 建议。"))}</section>`
    )
  return parts.join('')
}

export function buildReportHtml(data: ReportData): string {
  const title =
    data.kind === 'economy'
      ? t("经济Con 报表")
      : data.kind === 'plans'
        ? t("计划Con 报表")
        : t("饮食Con 报表")
  const content =
    data.kind === 'economy'
      ? economySections(data)
      : data.kind === 'plans'
        ? planSections(data)
        : dietSections(data)
  return `<!doctype html>
<html lang="${getLanguage()}"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'none'; img-src data:;">
<title>ConTeam · ${escapeHtml(title)}</title>
<style>
  @page { size: A4; margin: 14mm 12mm 16mm; }
  * { box-sizing: border-box; }
  body { margin: 0; color: #1a2233; font-family: "Microsoft YaHei", "Microsoft YaHei UI", "PingFang SC", "Noto Sans SC", sans-serif; font-size: 11px; line-height: 1.6; }
  .report { max-width: 980px; margin: 0 auto; }
  header { border-bottom: 2px solid #5b7cfa; padding-bottom: 14px; margin-bottom: 18px; }
  h1 { margin: 0; font-size: 24px; letter-spacing: -0.3px; }
  .meta { display: flex; flex-wrap: wrap; gap: 6px 18px; margin-top: 8px; color: #6b7385; font-size: 10px; }
  h2 { font-size: 15px; margin: 22px 0 8px; padding-bottom: 5px; border-bottom: 1px solid #e7eaf3; color: #182033; page-break-after: avoid; }
  section { margin-bottom: 16px; page-break-inside: avoid; }
  .cards { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin: 8px 0 10px; }
  .stat { border: 1px solid #e7eaf3; border-radius: 8px; padding: 9px 10px; background: #f8faff; }
  .stat span { display: block; color: #7b8499; font-size: 9px; }
  .stat strong { display: block; font-size: 15px; margin-top: 2px; }
  .stat.down strong { color: #18a058; }
  table { width: 100%; border-collapse: collapse; margin-top: 6px; font-size: 10px; }
  thead { display: table-header-group; }
  th, td { border-bottom: 1px solid #edf0f6; padding: 5px 6px; text-align: left; vertical-align: top; }
  th { color: #6b7385; font-weight: 600; background: #f8faff; }
  tr { page-break-inside: avoid; }
  .plan-note { white-space: pre-wrap; overflow-wrap: anywhere; }
  .right { text-align: right; white-space: nowrap; }
  .muted { color: #7b8499; font-size: 9.5px; line-height: 1.6; }
  .empty { border: 1px dashed #dbe0ec; border-radius: 8px; padding: 14px; text-align: center; color: #7b8499; }
  .warnings { border: 1px solid #fde6b3; background: #fffaf0; border-radius: 8px; padding: 10px 12px; margin: 10px 0; color: #79530a; font-size: 10px; }
  .warnings ul { margin: 5px 0 0; padding-left: 18px; }
  .chart { width: 100%; height: auto; margin-top: 6px; }
  .legend { display: flex; gap: 14px; justify-content: flex-end; color: #7b8499; font-size: 9px; margin-top: 4px; }
  .legend i { display: inline-block; width: 8px; height: 8px; border-radius: 2px; margin-right: 4px; }
  .ai-text { white-space: pre-wrap; border: 1px solid #e7eaf3; background: #f8faff; border-radius: 8px; padding: 11px 12px; line-height: 1.8; }
  .limitation { margin-top: 16px; font-size: 9px; color: #7b8499; border-top: 1px solid #e7eaf3; padding-top: 8px; }
  .diet-section, .recipe-sheet { break-inside: auto; page-break-inside: auto; }
  .recipe-sheet { border-bottom: 1px solid #e7eaf3; padding: 8px 0 16px; margin-bottom: 14px; }
  .recipe-sheet h3, .recipe-sheet h4 { break-after: avoid; page-break-after: avoid; }
  .food-photo { max-width: 100%; max-height: 220px; object-fit: contain; display: block; margin: 10px 0; }
  .diet-text { white-space: pre-wrap; overflow-wrap: anywhere; line-height: 1.8; }
  @media print { .report { max-width: none; } a { color: inherit; text-decoration: none; } }
</style></head>
<body><div class="report">
  <header>
    <h1>ConTeam · ${escapeHtml(title)}</h1>
    <div class="meta">
      <span>${t("期间：")}${escapeHtml(data.from)} ${t("至")} ${escapeHtml(data.to)}</span>
      <span>${t("生成：")}${escapeHtml(dateTimeLabel(data.generatedAt))}</span>
      <span>${t("显示币种：")}${escapeHtml(data.displayCurrency)}</span>
      <span>${t("统计口径：")}${data.kind === 'diet' ? t("当前选择内容 + 期间修改记录") : data.kind === 'economy' ? t("资产快照 + 流水") : data.options.dateMode === 'actual' ? t("实际完成日期") : t("原计划日期")}</span>
      ${data.options.maskAmounts ? `<span>${t("金额已隐藏")}</span>` : ''}
    </div>
  </header>
  ${warningHtml(data)}
  ${content}
  <div class="limitation">${t('本报告由 ConTeam V{0} 在本地生成。', { '0': APP_VERSION })}${data.kind === 'diet' ? t("菜谱与信标为当前选中内容；营养分析依据用户提供信息，未称重时不提供精确热量，排除词仅做文本匹配。") : t("金额与完成率受数据完整性限制。仅关联的收支会调整储蓄余额，历史未关联流水不回放。未启用的负债与成本收益章节不会被虚构。AI 分析仅供参考。")}</div>
</div></body></html>`
}
