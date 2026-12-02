import { t, getLanguage, dateLabel } from "@shared/i18n"
import React, { useMemo, useState } from 'react'
import { Sparkles } from 'lucide-react'
import type { EChartsCoreOption } from 'echarts/core'
import { api, errorText } from '../lib/api'
import { useApp } from '../lib/store'
import { cnyToDisplay, formatCurrency, formatDateTime } from '../lib/format'
import { Button, Card, EmptyState } from '../components/ui'
import { EChart } from '../components/EChart'

const COLORS = {
  total: '#5b7cfa',
  savings: '#14b8a6',
  realestate: '#f59e0b',
  investment: '#a855f7',
  up: '#e5484d',
  down: '#18a058'
}

function axisColors(theme: string): { text: string; line: string; tooltipBg: string; tooltipText: string } {
  if (theme === 'dark') {
    return { text: '#9aa3b8', line: '#2a3247', tooltipBg: '#1b2233', tooltipText: '#e8eaf2' }
  }
  return { text: '#7b8499', line: '#edf0f6', tooltipBg: '#ffffff', tooltipText: '#1a2233' }
}

export default function ChartsTab(): React.ReactElement {
  const state = useApp((store) => store.state)
  const range = useApp((store) => store.chartRange)
  const setRange = useApp((store) => store.setChartRange)
  const setState = useApp((store) => store.setState)
  const showToast = useApp((store) => store.showToast)
  const [busy, setBusy] = useState(false)

  if (!state) return <div />
  const theme = state.settings.theme
  const code = state.derived.displayCurrency
  const custom = state.settings.customCurrency
  const snapshots = state.snapshots.slice(-range)
  const latest = [...state.analyses].reverse().find((analysis) => analysis.kind === 'charts')
  const colors = axisColors(theme)

  const labels = snapshots.map((snapshot) => dateLabel(snapshot.date, { month: 'short', day: 'numeric' }))
  const totals = snapshots.map((snapshot) => cnyToDisplay(snapshot.totalCNY, state.settings))
  const seriesValues = {
    savings: snapshots.map((snapshot) => cnyToDisplay(snapshot.byTypeCNY.savings, state.settings)),
    realestate: snapshots.map((snapshot) => cnyToDisplay(snapshot.byTypeCNY.realestate, state.settings)),
    investment: snapshots.map((snapshot) => cnyToDisplay(snapshot.byTypeCNY.investment, state.settings))
  }
  const changes = snapshots.map((snapshot, index) =>
    index === 0 ? 0 : cnyToDisplay(snapshot.totalCNY - snapshots[index - 1].totalCNY, state.settings)
  )

  const totalOption = useMemo<EChartsCoreOption>(() => {
    return {
      grid: { left: 12, right: 16, top: 32, bottom: 12, containLabel: true },
      tooltip: {
        trigger: 'axis',
        backgroundColor: colors.tooltipBg,
        borderWidth: 0,
        textStyle: { color: colors.tooltipText, fontSize: 12 },
        valueFormatter: (value: unknown) => formatCurrency(Number(value), code, custom)
      },
      legend: {
        top: 0,
        right: 0,
        textStyle: { color: colors.text, fontSize: 11 },
        itemWidth: 10,
        itemHeight: 10
      },
      xAxis: {
        type: 'category',
        boundaryGap: false,
        data: labels,
        axisLine: { lineStyle: { color: colors.line } },
        axisTick: { show: false },
        axisLabel: { color: colors.text, fontSize: 11 }
      },
      yAxis: {
        type: 'value',
        scale: true,
        splitLine: { lineStyle: { color: colors.line, type: 'dashed' } },
        axisLabel: {
          color: colors.text,
          fontSize: 11,
          formatter: (value: number) => formatCurrency(value, code, custom, false).replace(/\.00$/, '')
        }
      },
      series: [
        {
          name: t("总资产"),
          type: 'line',
          smooth: true,
          showSymbol: false,
          data: totals,
          lineStyle: { width: 2.5, color: COLORS.total },
          itemStyle: { color: COLORS.total },
          areaStyle: {
            color: {
              type: 'linear',
              x: 0,
              y: 0,
              x2: 0,
              y2: 1,
              colorStops: [
                { offset: 0, color: 'rgba(91,124,250,0.24)' },
                { offset: 1, color: 'rgba(91,124,250,0.02)' }
              ]
            }
          }
        }
      ]
    } as EChartsCoreOption
  }, [getLanguage(), code, colors.line, colors.text, colors.tooltipBg, colors.tooltipText, custom, labels.join('|'), totals.join('|')])

  const categoryOption = useMemo<EChartsCoreOption>(() => {
    const base = {
      type: 'line',
      smooth: true,
      showSymbol: false,
      lineStyle: { width: 2 }
    }
    return {
      grid: { left: 12, right: 16, top: 32, bottom: 12, containLabel: true },
      tooltip: {
        trigger: 'axis',
        backgroundColor: colors.tooltipBg,
        borderWidth: 0,
        textStyle: { color: colors.tooltipText, fontSize: 12 },
        valueFormatter: (value: unknown) => formatCurrency(Number(value), code, custom)
      },
      legend: {
        top: 0,
        right: 0,
        textStyle: { color: colors.text, fontSize: 11 },
        itemWidth: 10,
        itemHeight: 10
      },
      xAxis: {
        type: 'category',
        boundaryGap: false,
        data: labels,
        axisLine: { lineStyle: { color: colors.line } },
        axisTick: { show: false },
        axisLabel: { color: colors.text, fontSize: 11 }
      },
      yAxis: {
        type: 'value',
        scale: true,
        splitLine: { lineStyle: { color: colors.line, type: 'dashed' } },
        axisLabel: { color: colors.text, fontSize: 11 }
      },
      series: [
        { ...base, name: t("储蓄"), data: seriesValues.savings, lineStyle: { width: 2, color: COLORS.savings }, itemStyle: { color: COLORS.savings } },
        { ...base, name: t("不动产"), data: seriesValues.realestate, lineStyle: { width: 2, color: COLORS.realestate }, itemStyle: { color: COLORS.realestate } },
        { ...base, name: t("理财"), data: seriesValues.investment, lineStyle: { width: 2, color: COLORS.investment }, itemStyle: { color: COLORS.investment } }
      ]
    } as EChartsCoreOption
  }, [getLanguage(), code, colors.line, colors.text, colors.tooltipBg, colors.tooltipText, custom, labels.join('|'), seriesValues.savings.join('|'), seriesValues.realestate.join('|'), seriesValues.investment.join('|')])

  const changeOption = useMemo<EChartsCoreOption>(() => {
    return {
      grid: { left: 12, right: 16, top: 16, bottom: 12, containLabel: true },
      tooltip: {
        trigger: 'axis',
        backgroundColor: colors.tooltipBg,
        borderWidth: 0,
        textStyle: { color: colors.tooltipText, fontSize: 12 },
        valueFormatter: (value: unknown) => formatCurrency(Number(value), code, custom, true)
      },
      xAxis: {
        type: 'category',
        data: labels,
        axisLine: { lineStyle: { color: colors.line } },
        axisTick: { show: false },
        axisLabel: { color: colors.text, fontSize: 11 }
      },
      yAxis: {
        type: 'value',
        splitLine: { lineStyle: { color: colors.line, type: 'dashed' } },
        axisLabel: { color: colors.text, fontSize: 11 }
      },
      series: [
        {
          name: t("日变化"),
          type: 'bar',
          barMaxWidth: 24,
          data: changes.map((value) => ({
            value,
            itemStyle: { color: value >= 0 ? COLORS.up : COLORS.down, borderRadius: value >= 0 ? [4, 4, 0, 0] : [0, 0, 4, 4] }
          }))
        }
      ]
    } as EChartsCoreOption
  }, [getLanguage(), changes.join('|'), code, colors.line, colors.text, colors.tooltipBg, colors.tooltipText, custom, labels.join('|')])

  const generate = async (): Promise<void> => {
    setBusy(true)
    try {
      const result = await api.finance.generateAnalysis('charts')
      if (result.state) setState(result.state)
      if (!result.ok && result.error) showToast(result.error, 'info')
      else showToast(t("波动分析已更新"), 'success')
    } catch (error) {
      showToast(errorText(error), 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="charts-page">
      <div className="chart-toolbar">
        <div className="range-switch">
          {[7, 30, 90].map((value) => (
            <button
              key={value}
              type="button"
              className={range === value ? 'active' : ''}
              onClick={() => setRange(value as 7 | 30 | 90)}
            >
              {t("近")}{value} {t("天")}</button>
          ))}
        </div>
        <span className="chart-count">{t("已记录")}{snapshots.length} {t("个快照日")}</span>
      </div>

      {snapshots.length < 2 ? (
        <Card>
          <EmptyState
            title={t("快照还不够")}
            description={t("应用会在每天打开时记录资产快照。使用一两天后，这里会出现总资产与分类波动图。")}
          />
        </Card>
      ) : (
        <>
          <div className="chart-grid">
            <Card title={t("总资产趋势")} subtitle={t("按 {0} 显示", {"0": code})}>
              <EChart option={totalOption} height={280} />
            </Card>
            <Card title={t("分类资产")} subtitle={t("储蓄 / 不动产 / 理财")}>
              <EChart option={categoryOption} height={280} />
            </Card>
          </div>
          <Card title={t("每日资产变化")} subtitle={t("红色为正、绿色为负（人民币市场习惯）")}>
            <EChart option={changeOption} height={220} />
          </Card>
          <Card title={t("快照明细")} flush>
            <div className="table-wrap">
              <table className="asset-table snapshot-table">
                <thead>
                  <tr>
                    <th>{t("日期")}</th>
                    <th className="align-right">{t("总资产")}</th>
                    <th className="align-right">{t("日变化")}</th>
                    <th className="align-right">{t("储蓄")}</th>
                    <th className="align-right">{t("不动产")}</th>
                    <th className="align-right">{t("理财")}</th>
                  </tr>
                </thead>
                <tbody>
                  {[...snapshots].reverse().map((snapshot, reversedIndex) => {
                    const index = snapshots.length - 1 - reversedIndex
                    const change = index === 0 ? 0 : snapshot.totalCNY - snapshots[index - 1].totalCNY
                    return (
                      <tr key={snapshot.date}>
                        <td>{snapshot.date}</td>
                        <td className="align-right">
                          {formatCurrency(cnyToDisplay(snapshot.totalCNY, state.settings), code, custom)}
                        </td>
                        <td className={`align-right ${change > 0 ? 'up' : change < 0 ? 'down' : ''}`}>
                          {index === 0 ? '—' : formatCurrency(cnyToDisplay(change, state.settings), code, custom, true)}
                        </td>
                        <td className="align-right">
                          {formatCurrency(cnyToDisplay(snapshot.byTypeCNY.savings, state.settings), code, custom)}
                        </td>
                        <td className="align-right">
                          {formatCurrency(cnyToDisplay(snapshot.byTypeCNY.realestate, state.settings), code, custom)}
                        </td>
                        <td className="align-right">
                          {formatCurrency(cnyToDisplay(snapshot.byTypeCNY.investment, state.settings), code, custom)}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      )}

      <Card
        title={
          <span className="analysis-title">
            <Sparkles size={18} /> {t("AI 波动分析")}</span>
        }
        subtitle={t("结合近期快照，区分行情波动、资产变更与汇率影响")}
        actions={
          <Button size="sm" variant="soft" loading={busy} onClick={() => void generate()}>
            {latest ? t("重新分析") : t("生成分析")}
          </Button>
        }
      >
        {latest ? (
          <>
            <div className="analysis-meta">
              <span>{latest.model === 'local' || latest.model === 'local-fallback' ? t("本地规则分析") : latest.model}</span>
              <span>{formatDateTime(latest.createdAt)}</span>
            </div>
            <div className="analysis-text">{latest.text}</div>
          </>
        ) : (
          <p className="muted">{t("生成 AI 分析后，会结合区间内的快照解释主要变化来源。未配置 AI 时输出本地规则摘要。")}</p>
        )}
      </Card>
    </div>
  )
}
