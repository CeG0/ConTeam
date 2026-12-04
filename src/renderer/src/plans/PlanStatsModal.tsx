import React, { useMemo, useState } from 'react'
import { PlanPrivacyRow, PlanRowTitle } from './PlanPrivacyRow'
import { t, dateLabel } from '@shared/i18n'
import { addDays, localDateKey, planProgress } from '@shared/plans'
import {
  firstPlanDate,
  planCompletionHistory,
  type CompletionBasis,
  type HistoryUnit
} from '@shared/planStats'
import type { PlanCheckItem } from '@shared/types'
import { useApp } from '../lib/store'
import {
  Button,
  EmptyState,
  Field,
  Modal,
  ProgressBar,
  Segmented,
  SelectInput,
  TextInput
} from '../components/ui'
import { EChart } from '../components/EChart'

export type PlanStatsView = 'pending' | 'long' | 'history'
export function PlanStatsModal({
  initialView,
  pending,
  onClose,
  onHistory
}: {
  initialView: PlanStatsView
  pending: PlanCheckItem[]
  onClose: () => void
  onHistory: (planId: string, title: string) => void
}): React.ReactElement {
  const state = useApp((s) => s.state)!
  const [view, setView] = useState(initialView)
  const [from, setFrom] = useState(addDays(localDateKey(), -6)),
    [to, setTo] = useState(localDateKey())
  const [unit, setUnit] = useState<HistoryUnit>('auto'),
    [basis, setBasis] = useState<CompletionBasis>('scheduled')
  const [page, setPage] = useState(0)
  const today = localDateKey()
  const history = useMemo(() => {
    try {
      if (to > today) throw new Error(t('结束日期不能晚于今天'))
      return {
        value: planCompletionHistory(state.plans, state.checkins, from, to, unit, basis),
        error: ''
      }
    } catch (error) {
      return { value: null, error: (error as Error).message }
    }
  }, [state.plans, state.checkins, from, to, unit, basis, today, state.settings.language])
  const longPlans = state.plans.filter((p) => p.kind === 'long' && !p.archived)
  const range = (kind: string): void => {
    setTo(today)
    setUnit('auto')
    setFrom(
      kind === 'all'
        ? firstPlanDate(state.plans, state.checkins, today)
        : kind === 'year'
          ? `${today.slice(0, 4)}-01-01`
          : addDays(today, kind === '30' ? -29 : -6)
    )
  }
  const bars = history.value?.buckets || []
  return (
    <Modal
      title={t('计划统计')}
      subtitle={t('点击统计卡片查看明细与历史成就')}
      width={1000}
      onClose={onClose}
    >
      <div className="form-stack">
        <Segmented
          value={view}
          onChange={(v) => {
            setView(v)
            setPage(0)
          }}
          options={[
            { value: 'pending', label: t('待完成') },
            { value: 'long', label: t('长期计划进度') },
            { value: 'history', label: t('完成历史') }
          ]}
        />
        {view === 'pending' ? (
          <>
            <p className="muted">{t('与首页卡片相同：今日待办及近 7 天逾期，按执行项展示。')}</p>
            {!pending.length ? (
              <EmptyState title={t('没有未完成项')} />
            ) : (
              <ul className="stats-plan-list">
                {pending.slice(page * 50, (page + 1) * 50).map((item) => (
                  <PlanPrivacyRow key={`${item.planId}|${item.date}`} planId={item.planId}>
                    <div>
                      <strong><PlanRowTitle title={item.title} /></strong>
                      <span>
                        {item.currentDate}
                        {item.currentDate !== item.date
                          ? t(' · 原计划 {0}', { '0': item.date })
                          : ''}
                        {item.reason ? t(' · 原因：{0}', { '0': item.reason }) : ''}
                      </span>
                    </div>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => onHistory(item.planId, item.title)}
                    >
                      {t('查看计划记录')}
                    </Button>
                  </PlanPrivacyRow>
                ))}
              </ul>
            )}
            {pending.length > 50 ? (
              <div className="row-actions">
                <Button variant="ghost" disabled={page === 0} onClick={() => setPage(page - 1)}>
                  {t('上一页')}
                </Button>
                <span>
                  {page + 1}/{Math.ceil(pending.length / 50)}
                </span>
                <Button
                  variant="ghost"
                  disabled={(page + 1) * 50 >= pending.length}
                  onClick={() => setPage(page + 1)}
                >
                  {t('下一页')}
                </Button>
              </div>
            ) : null}
          </>
        ) : null}
        {view === 'long' ? (
          !longPlans.length ? (
            <EmptyState title={t('暂无长期计划')} />
          ) : (
            <ul className="stats-plan-list">
              {longPlans.map((plan) => {
                const progress = planProgress(plan, state.checkins, today)
                return (
                  <PlanPrivacyRow key={plan.id} planId={plan.id}>
                    <div>
                      <strong>
                        <PlanRowTitle title={plan.title} />
                        {plan.project ? ` · ${plan.project}` : ''}
                      </strong>
                      <ProgressBar value={progress.rate} />
                      <span>
                        {progress.done}/{progress.total} · {Math.round(progress.rate * 100)}%
                        {progress.total === 0 ? ` · ${t('尚无应执行次数')}` : ''}
                      </span>
                    </div>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => onHistory(plan.id, plan.title)}
                    >
                      {t('查看计划记录')}
                    </Button>
                  </PlanPrivacyRow>
                )
              })}
            </ul>
          )
        ) : null}
        {view === 'history' ? (
          <>
            <div className="row-actions">
              {[
                ['7', t('近 7 天')],
                ['30', t('近 30 天')],
                ['year', t('今年')],
                ['all', t('自使用以来')]
              ].map(([key, label]) => (
                <Button key={key} size="sm" variant="secondary" onClick={() => range(key)}>
                  {label}
                </Button>
              ))}
            </div>
            <div className="stats-filters">
              <Field label={t('开始日期')}>
                <TextInput type="date" value={from} onChange={setFrom} max={today} />
              </Field>
              <Field label={t('结束日期')}>
                <TextInput type="date" value={to} onChange={setTo} max={today} />
              </Field>
              <Field label={t('统计粒度')}>
                <SelectInput value={unit} onChange={(v) => setUnit(v as HistoryUnit)}>
                  <option value="auto">{t('自动')}</option>
                  <option value="day">{t('按日')}</option>
                  <option value="month">{t('按月')}</option>
                  <option value="year">{t('按年')}</option>
                </SelectInput>
              </Field>
              <Field label={t('完成口径')}>
                <SelectInput value={basis} onChange={(v) => setBasis(v as CompletionBasis)}>
                  <option value="scheduled">{t('按原计划日')}</option>
                  <option value="actual">{t('按实际完成日')}</option>
                </SelectInput>
              </Field>
            </div>
            {history.error ? (
              <p className="form-error" role="alert">
                {history.error}
              </p>
            ) : (
              <>
                <p className="stats-achievement">
                  {t('累计完成 {0} 次', { '0': history.value!.done })}
                  {basis === 'scheduled' ? t(' · 应完成 {0} 次', { '0': history.value!.due }) : ''}
                </p>
                <p className="muted">
                  {t(
                    '重复计划按每次执行计数；推进不算完成。原计划日归入原安排，实际完成日归入补做或延期完成的日期。'
                  )}
                </p>
                <div className="plan-completion-chart">
                  <EChart
                    height={300}
                    option={{
                      color: ['#5b7cfa'],
                      grid: { left: 24, right: 16, top: 15, bottom: 70, containLabel: true },
                      tooltip: { trigger: 'axis', renderMode: 'richText' },
                      xAxis: { type: 'category', data: bars.map((b) => b.key) },
                      yAxis: { type: 'value', minInterval: 1 },
                      dataZoom: [{ type: 'inside' }, { type: 'slider', bottom: 5 }],
                      series: [
                        {
                          type: 'bar',
                          name: t('已完成'),
                          barMaxWidth: 36,
                          data: bars.map((b) => b.done)
                        }
                      ]
                    }}
                  />
                </div>
                <details>
                  <summary>{t('查看统计数据')}</summary>
                  <div className="table-wrap stats-data">
                    <table className="asset-table">
                      <thead>
                        <tr>
                          <th>{t('日期')}</th>
                          <th>{t('已完成')}</th>
                          {basis === 'scheduled' ? <th>{t('应完成')}</th> : null}
                        </tr>
                      </thead>
                      <tbody>
                        {bars.map((b) => (
                          <tr key={b.key}>
                            <td>{b.key}</td>
                            <td>{b.done}</td>
                            {basis === 'scheduled' ? <td>{b.due}</td> : null}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </details>
              </>
            )}
          </>
        ) : null}
      </div>
    </Modal>
  )
}

export default PlanStatsModal
