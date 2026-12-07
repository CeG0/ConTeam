import { t, dateLabel } from '@shared/i18n'
import React, { useState } from 'react'
import { Sparkles } from 'lucide-react'
import type { EChartsCoreOption } from 'echarts/core'
import { api, errorText } from '../lib/api'
import { useApp } from '../lib/store'
import { formatDateTime } from '../lib/format'
import { cnyToDisplay, formatCurrency, round2 } from '@shared/money'
import { addDays, localDateKey } from '@shared/plans'
import { categoryLabel, transactionCategories } from '@shared/categories'
import { Button, Card, EmptyState, Field, SelectInput, Segmented } from '../components/ui'
import { PrivacyScope, PrivacyEye, PrivateRegion, PrivateValue } from '../components/Privacy'
import { EChart } from '../components/EChart'

export type ChartMode = 'line' | 'points' | 'bar' | 'pie'
const palette = ['#5b7cfa', '#14b8a6', '#f59e0b', '#a855f7', '#ec4899', '#38bdf8']
function ChartChoice({
  label,
  value,
  onChange,
  pie = false
}: {
  label: string
  value: ChartMode
  onChange: (value: ChartMode) => void
  pie?: boolean
}): React.ReactElement {
  return (
    <Field label={label}>
      <SelectInput value={value} onChange={(value) => onChange(value as ChartMode)}>
        <option value="line">{t('折线图')}</option>
        <option value="points">{t('点线图')}</option>
        <option value="bar">{t('柱状图')}</option>
        {pie ? <option value="pie">{t('饼图')}</option> : null}
      </SelectInput>
    </Field>
  )
}

export default function ChartsTab(): React.ReactElement {
  const state = useApp((s) => s.state)
  const range = useApp((s) => s.chartRange)
  const setRange = useApp((s) => s.setChartRange)
  const setState = useApp((s) => s.setState)
  const showToast = useApp((s) => s.showToast)
  const [busy, setBusy] = useState(false)
  const [totalMode, setTotalMode] = useState<ChartMode>('line')
  const [assetMode, setAssetMode] = useState<ChartMode>('line')
  const [changeMode, setChangeMode] = useState<ChartMode>('bar')
  const [categoryMode, setCategoryMode] = useState<'bar' | 'pie'>('bar')
  const [transactionType, setTransactionType] = useState<'expense' | 'income'>('expense')
  if (!state) return <div />
  const today = localDateKey(),
    from = addDays(today, 1 - range)
  const code = state.derived.displayCurrency,
    custom = state.settings.customCurrency
  const all = [...state.snapshots].sort((a, b) => a.date.localeCompare(b.date))
  const snapshots = all.filter((s) => s.date >= from && s.date <= today)
  const latest = [...state.analyses].reverse().find((item) => item.kind === 'charts')
  const last = snapshots.at(-1)
  const colors =
    state.settings.theme === 'dark'
      ? { text: '#aeb8ce', line: '#2a3247' }
      : { text: '#7b8499', line: '#edf0f6' }
  const money = (cny: number): string =>
    formatCurrency(cnyToDisplay(cny, state.settings), code, custom)
  const changes = snapshots.map((s) => {
    const index = all.indexOf(s)
    return index > 0 ? round2(s.totalCNY - all[index - 1].totalCNY) : null
  })
  const labels = snapshots.map((s) => dateLabel(s.date, { month: 'short', day: 'numeric' }))
  const categories = transactionCategories(state.transactions, transactionType, from, today)

  const timeOption = (
    mode: ChartMode,
    series: Array<{ name: string; values: Array<number | null> }>,
    signedBars = false
  ): EChartsCoreOption =>
    ({
      color: palette,
      grid: { left: 12, right: 16, top: 40, bottom: 24, containLabel: true },
      legend: { top: 0, textStyle: { color: colors.text } },
      tooltip: {
        trigger: 'axis',
        renderMode: 'richText',
        valueFormatter: (value: unknown) =>
          value === null ? '—' : formatCurrency(Number(value), code, custom)
      },
      xAxis: {
        type: 'category',
        boundaryGap: mode === 'bar',
        data: labels,
        axisLabel: { color: colors.text },
        axisLine: { lineStyle: { color: colors.line } }
      },
      yAxis: {
        type: 'value',
        scale: true,
        axisLabel: {
          color: colors.text,
          formatter: (v: number) => formatCurrency(v, code, custom)
        },
        splitLine: { lineStyle: { color: colors.line } }
      },
      series: series.map((s) => ({
        name: s.name,
        type: mode === 'bar' ? 'bar' : 'line',
        data: s.values.map((v) => {
          if (v === null) return null
          const value = cnyToDisplay(v, state.settings)
          if (mode !== 'bar' || !signedBars) return value
          return { value, itemStyle: { color: v > 0 ? '#dc3545' : v < 0 ? '#168855' : '#858c99' } }
        }),
        smooth: mode === 'line',
        showSymbol: mode === 'points',
        symbolSize: 6,
        barMaxWidth: 24,
        connectNulls: false
      }))
    }) as EChartsCoreOption
  const pieOption = (rows: Array<{ name: string; value: number }>): EChartsCoreOption => ({
    color: palette,
    tooltip: {
      trigger: 'item',
      renderMode: 'richText',
      valueFormatter: (v: unknown) => money(Number(v))
    },
    legend: { type: 'scroll', bottom: 0, textStyle: { color: colors.text } },
    series: [
      {
        type: 'pie',
        radius: ['35%', '65%'],
        center: ['50%', '43%'],
        stillShowZeroSum: false,
        label: { color: colors.text, formatter: '{b}: {d}%' },
        data: rows
      }
    ]
  })
  const assetRows = last
    ? [
        { name: t('储蓄'), value: last.byTypeCNY.savings },
        { name: t('不动产'), value: last.byTypeCNY.realestate },
        { name: t('理财'), value: last.byTypeCNY.investment }
      ]
    : []
  const categoryRows = categories.map((item) => ({
    name: categoryLabel(item.category),
    value: item.amountCNY
  }))
  const categoriesOption: EChartsCoreOption =
    categoryMode === 'pie'
      ? pieOption(categoryRows)
      : {
          color: palette,
          grid: { left: 12, right: 16, top: 10, bottom: 50, containLabel: true },
          tooltip: {
            trigger: 'axis',
            renderMode: 'richText',
            valueFormatter: (v: unknown) => money(Number(v))
          },
          xAxis: {
            type: 'category',
            data: categoryRows.map((r) => r.name),
            axisLabel: { color: colors.text, rotate: 20 }
          },
          yAxis: {
            type: 'value',
            axisLabel: { color: colors.text, formatter: (v: number) => money(v) }
          },
          dataZoom: [{ type: 'inside' }, { type: 'slider', bottom: 0 }],
          series: [{ type: 'bar', barMaxWidth: 36, data: categoryRows.map((r) => r.value) }]
        }
  const generate = async (): Promise<void> => {
    setBusy(true)
    try {
      const result = await api.finance.generateAnalysis('charts')
      if (result.state) setState(result.state)
      showToast(result.error || t('波动分析已更新'), result.ok ? 'success' : 'info')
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
          {([7, 30, 90] as const).map((days) => (
            <button
              type="button"
              key={days}
              className={range === days ? 'active' : ''}
              onClick={() => setRange(days)}
            >
              {t('近 {0} 天', { '0': days })}
            </button>
          ))}
        </div>
        <span>
          {from} — {today} · {t('已记录')}
          {snapshots.length} {t('个快照日')}
        </span>
      </div>
      {!snapshots.length ? (
        <Card>
          <EmptyState
            title={t('快照还不够')}
            description={t('当前日期范围没有资产快照，收支分类仍可查看。')}
          />
        </Card>
      ) : (
        <>
          <div className="chart-grid">
            <PrivacyScope scopeId="charts:total">
              <Card
                title={t('总资产趋势')}
                subtitle={t('按 {0} 显示', { '0': code })}
                actions={
                  <>
                    <ChartChoice
                      label={t('总资产图表')}
                      value={totalMode}
                      onChange={setTotalMode}
                    />
                    <PrivacyEye label={t('总资产趋势')} />
                  </>
                }
              >
                <PrivateRegion>
                  <EChart
                    option={timeOption(totalMode, [
                      { name: t('总资产'), values: snapshots.map((s) => s.totalCNY) }
                    ])}
                  />
                </PrivateRegion>
              </Card>
            </PrivacyScope>
            <PrivacyScope scopeId="charts:allocation">
              <Card
                title={t('分类资产')}
                subtitle={
                  assetMode === 'pie'
                    ? t('资产构成 · {0}', { '0': last!.date })
                    : t('储蓄 / 不动产 / 理财')
                }
                actions={
                  <>
                    <ChartChoice
                      label={t('分类资产图表')}
                      value={assetMode}
                      onChange={setAssetMode}
                      pie
                    />
                    <PrivacyEye label={t('分类资产')} />
                  </>
                }
              >
                <PrivateRegion>
                  {assetMode === 'pie' ? (
                    assetRows.some((r) => r.value < 0) || !assetRows.some((r) => r.value > 0) ? (
                      <EmptyState
                        title={t('饼图需要非负且合计大于零的数据')}
                        description={t('请选择折线图或柱状图查看。')}
                      />
                    ) : (
                      <EChart option={pieOption(assetRows)} />
                    )
                  ) : (
                    <EChart
                      option={timeOption(assetMode, [
                        { name: t('储蓄'), values: snapshots.map((s) => s.byTypeCNY.savings) },
                        { name: t('不动产'), values: snapshots.map((s) => s.byTypeCNY.realestate) },
                        { name: t('理财'), values: snapshots.map((s) => s.byTypeCNY.investment) }
                      ])}
                    />
                  )}
                </PrivateRegion>
              </Card>
            </PrivacyScope>
          </div>
          <PrivacyScope scopeId="charts:change">
            <Card
              title={t('每日资产变化')}
              subtitle={t('按所选日期归入关联收支，红柱为增加，绿柱为减少。')}
              actions={
                <>
                  <ChartChoice
                    label={t('资产变化图表')}
                    value={changeMode}
                    onChange={setChangeMode}
                  />
                  <PrivacyEye label={t('每日资产变化')} />
                </>
              }
            >
              <PrivateRegion>
                <EChart
                  option={timeOption(changeMode, [{ name: t('日变化'), values: changes }], true)}
                  height={220}
                />
              </PrivateRegion>
            </Card>
          </PrivacyScope>
          <Card title={t('快照明细')} flush>
            <div className="table-wrap">
              <table className="asset-table snapshot-table">
                <thead>
                  <tr>
                    <th>{t('日期')}</th>
                    <th>{t('总资产')}</th>
                    <th>{t('日变化')}</th>
                    <th>{t('储蓄')}</th>
                    <th>{t('不动产')}</th>
                    <th>{t('理财')}</th>
                  </tr>
                </thead>
                <tbody>
                  {[...snapshots].reverse().map((s) => (
                    <PrivacyScope key={s.date} scopeId={`charts:snapshot:${s.date}`}>
                      <tr>
                        <td>
                          {s.date}{s.carriedForward ? ` · ${t('按最近快照补记')}` : ''}
                          <PrivacyEye label={t('{0} 快照', { '0': s.date })} />
                        </td>
                        {[
                          s.totalCNY,
                          changes[snapshots.indexOf(s)],
                          s.byTypeCNY.savings,
                          s.byTypeCNY.realestate,
                          s.byTypeCNY.investment
                        ].map((value, i) => (
                          <td className="align-right" key={i}>
                            <PrivateValue>
                              {({ money: format }) =>
                                value === null
                                  ? '—'
                                  : format(
                                      cnyToDisplay(value, state.settings),
                                      code,
                                      custom,
                                      i === 1
                                    )
                              }
                            </PrivateValue>
                          </td>
                        ))}
                      </tr>
                    </PrivacyScope>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      )}
      <PrivacyScope scopeId="charts:transactions">
        <Card
          title={t('收支分类统计')}
          subtitle={t('按记录时的人民币金额汇总，再换算为当前币种；自定义类别单独统计。')}
          actions={
            <>
              <Segmented
                value={transactionType}
                onChange={setTransactionType}
                options={[
                  { value: 'expense', label: t('支出') },
                  { value: 'income', label: t('收入') }
                ]}
              />
              <Field label={t('分类统计图表')}>
                <SelectInput
                  value={categoryMode}
                  onChange={(v) => setCategoryMode(v as 'bar' | 'pie')}
                >
                  <option value="bar">{t('柱状图')}</option>
                  <option value="pie">{t('饼图')}</option>
                </SelectInput>
              </Field>
              <PrivacyEye label={t('收支分类统计')} />
            </>
          }
        >
          {!categories.length ? (
            <EmptyState title={t('期间没有符合条件的分类。')} />
          ) : (
            <>
              <PrivateRegion>
                {categoryMode === 'pie' &&
                (categoryRows.some((row) => row.value < 0) ||
                  !categoryRows.some((row) => row.value > 0)) ? (
                  <EmptyState
                    title={t('饼图需要非负且合计大于零的数据')}
                    description={t('请选择折线图或柱状图查看。')}
                  />
                ) : (
                  <EChart option={categoriesOption} />
                )}
              </PrivateRegion>
              <div className="table-wrap">
                <table className="asset-table">
                  <thead>
                    <tr>
                      <th>{t('类别')}</th>
                      <th>{t('金额')}</th>
                      <th>{t('笔数')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {categories.map((row) => (
                      <tr key={row.category}>
                        <td>{categoryLabel(row.category)}</td>
                        <td>
                          <PrivateValue>
                            {({ money: format }) =>
                              format(cnyToDisplay(row.amountCNY, state.settings), code, custom)
                            }
                          </PrivateValue>
                        </td>
                        <td>{row.count}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </Card>
      </PrivacyScope>
      <PrivacyScope scopeId="analysis:changes" setting="hideAiAnalysis">
        <Card
          title={
            <span className="analysis-title">
              <Sparkles size={18} />
              {t('AI 波动分析')}
            </span>
          }
          subtitle={t('结合近期快照，区分行情波动、资产变更与汇率影响')}
          actions={
            <>
              <PrivacyEye label={t('AI 波动分析')} />
              <Button size="sm" variant="soft" loading={busy} onClick={() => void generate()}>
                {latest ? t('重新分析') : t('生成分析')}
              </Button>
            </>
          }
        >
          {latest ? (
            <>
              <div className="analysis-meta">
                <span>
                  {latest.model === 'local' || latest.model === 'local-fallback'
                    ? t('本地规则分析')
                    : latest.model}
                </span>
                <span>{formatDateTime(latest.createdAt)}</span>
              </div>
              <PrivateRegion className="analysis-text" hiddenText={t('AI 内容已隐藏')}>{latest.text}</PrivateRegion>
            </>
          ) : (
            <p className="muted">
              {t(
                '生成 AI 分析后，会结合区间内的快照解释主要变化来源。未配置 AI 时输出本地规则摘要。'
              )}
            </p>
          )}
        </Card>
      </PrivacyScope>
    </div>
  )
}
