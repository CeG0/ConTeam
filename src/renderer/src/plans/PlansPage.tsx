import type { PlanStatsView } from './PlanStatsModal'
const PlanStatsModal = React.lazy(() => import('./PlanStatsModal'))
import { localizeGeneratedText } from '@shared/i18n'
import { t, getLanguage } from '@shared/i18n'
import React, { useState } from 'react'
import {
  AlarmClock,
  Check,
  FileDown,
  History,
  ListChecks,
  Pencil,
  Plus,
  StopCircle,
  Target,
  Trash2,
  TrendingUp
} from 'lucide-react'
import type { PlanCheckItem, Plan } from '@shared/types'
import {
  addDays,
  frequencyLabel,
  itemsForDate,
  localDateKey,
  planKindLabel,
  planProgress
} from '@shared/plans'
import { planStatusLabel } from '@shared/reportData'
import { weekdayCn } from '../lib/format'
import { api, errorText } from '../lib/api'
import { useApp } from '../lib/store'
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Field,
  IconButton,
  Modal,
  ProgressBar,
  SelectInput,
  TextInput,
  TextArea
} from '../components/ui'
import { ReportModal } from '../reports/ReportModal'
import { PlanHistoryModal } from './PlanHistoryModal'
import { PlanRecordDialog } from './PlanRecordDialog'
import { PlanPrivacyRow, PlanRowTitle } from './PlanPrivacyRow'
import { completionSummary } from '@shared/planRecords'
import { AiChat } from '../economy/AiChat'
import { AiWorkBoard } from './AiWorkBoard'

function WeekBars(): React.ReactElement {
  const state = useApp((store) => store.state)
  if (!state) return <div />
  const week = state.derived.planSummary.week
  return (
    <div className="week-bars">
      {week.map((day) => {
        const rate = day.due ? day.done / day.due : 0
        return (
          <div
            className="week-bar"
            key={day.date}
            title={t('{0} 完成 {1}/{2}', { '0': day.date, '1': day.done, '2': day.due })}
          >
            <div className="week-bar-track">
              <span
                style={{ height: `${Math.max(4, rate * 100)}%` }}
                className={day.due === 0 ? 'empty' : ''}
              />
            </div>
            <span>{weekdayCn(day.date).replace(t('周'), '')}</span>
          </div>
        )
      })}
    </div>
  )
}

function PriorityBadge({ item }: { item: PlanCheckItem }): React.ReactElement | null {
  if (item.priority === 'high') return <Badge tone="warn">{t('高')}</Badge>
  if (item.priority === 'low') return <Badge tone="neutral">{t('低')}</Badge>
  return null
}

function statusTone(status: PlanCheckItem['status']): 'success' | 'warn' | 'neutral' | 'info' {
  if (status === 'done') return 'success'
  if (status === 'pending' || status === 'postponed') return 'warn'
  return 'neutral'
}

function PlanStatusDialog({
  item,
  mode,
  onClose,
  onSaved
}: {
  item: PlanCheckItem
  mode: 'skip' | 'postpone'
  onClose: () => void
  onSaved: () => void
}): React.ReactElement {
  const setState = useApp((store) => store.setState)
  const showToast = useApp((store) => store.showToast)
  const [reason, setReason] = useState(item.reason || '')
  const [target, setTarget] = useState(addDays(localDateKey(), 1))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const save = async (): Promise<void> => {
    setError('')
    if (mode === 'postpone') {
      if (!target) return setError(t('请选择延期日期'))
      if (target < localDateKey()) return setError(t('延期日期不能早于今天'))
      if (target === item.date) return setError(t('延期日期不能与原计划日期相同'))
    }
    setBusy(true)
    try {
      const next = await api.plans.setOccurrence({
        planId: item.planId,
        date: item.date,
        status: mode === 'skip' ? 'skipped' : 'postponed',
        reason: reason.trim() || undefined,
        postponedTo: mode === 'postpone' ? target : undefined
      })
      setState(next)
      showToast(mode === 'skip' ? t('已跳过本次') : t('已延期'), 'success')
      onSaved()
      onClose()
    } catch (requestError) {
      setError(errorText(requestError))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      title={mode === 'skip' ? t('跳过本次计划') : t('延期计划')}
      subtitle={`${item.title}${item.currentDate !== item.date ? t(' · 延期自 {0}', { '0': item.date }) : ''}`}
      onClose={onClose}
      width={460}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('取消')}
          </Button>
          <Button loading={busy} onClick={() => void save()}>
            {t('确认')}
          </Button>
        </>
      }
    >
      <div className="form-stack">
        {mode === 'postpone' ? (
          <Field label={t('延期到')}>
            <TextInput value={target} onChange={setTarget} type="date" />
          </Field>
        ) : null}
        <Field label={mode === 'skip' ? t('跳过原因（可选）') : t('延期原因（可选）')}>
          <TextArea
            value={reason}
            onChange={setReason}
            rows={3}
            placeholder={
              mode === 'skip'
                ? t('例如：临时加班、身体不适')
                : t('例如：今天时间不够，改到明天上午继续')
            }
          />
        </Field>
        {error ? <div className="form-error">{localizeGeneratedText(error)}</div> : null}
        <p className="form-tip">{t('原计划日期会保留，统计仍按原计划日计算。')}</p>
      </div>
    </Modal>
  )
}

export function PlansPage(): React.ReactElement {
  const [statsView, setStatsView] = useState<PlanStatsView | null>(null)
  const state = useApp((store) => store.state)
  const setState = useApp((store) => store.setState)
  const openModal = useApp((store) => store.openModal)
  const showToast = useApp((store) => store.showToast)
  const [busyKey, setBusyKey] = useState('')
  const [dialog, setDialog] = useState<{ item: PlanCheckItem; mode: 'skip' | 'postpone' } | null>(
    null
  )
  const [recordDialog, setRecordDialog] = useState<{
    item: PlanCheckItem
    mode: 'advance' | 'complete' | 'edit'
  } | null>(null)
  const [projectFilter, setProjectFilter] = useState('all')
  const [history, setHistory] = useState<{ planId?: string; title?: string } | null>(null)
  const [reportOpen, setReportOpen] = useState(false)

  if (!state) return <div />
  const today = localDateKey()
  const summary = state.derived.planSummary
  const activePlans = state.plans.filter((plan) => !plan.archived)
  const todayItems = itemsForDate(activePlans, state.checkins, today)
  const projects = Array.from(
    new Set(
      state.plans.map((plan) => plan.project).filter((value): value is string => Boolean(value))
    )
  ).sort()
  const managedPlans = state.plans.filter(
    (plan) =>
      projectFilter === 'all' ||
      (projectFilter === 'none' ? !plan.project : `project:${plan.project}` === projectFilter)
  )
  const unfinished = [...summary.todayUnfinished, ...summary.overdue]
  const recentMissed = summary.recentMissed.filter((item) => item.date !== today)
  const adjustments = [
    ...summary.todaySkipped,
    ...summary.todayCancelled,
    ...summary.todayPostponedOut
  ].sort((a, b) => b.date.localeCompare(a.date))

  const updateStatus = async (
    item: PlanCheckItem,
    status: 'pending' | 'done' | 'skipped' | 'cancelled',
    extra: { note?: string; reason?: string } = {}
  ): Promise<void> => {
    const key = `${item.planId}|${item.date}`
    setBusyKey(key)
    try {
      const next = await api.plans.setOccurrence({
        planId: item.planId,
        date: item.date,
        status,
        note: extra.note,
        reason: extra.reason
      })
      setState(next)
      showToast(
        status === 'done'
          ? t('已标记完成')
          : status === 'pending'
            ? t('已恢复待办')
            : status === 'skipped'
              ? t('已跳过')
              : t('已取消本次'),
        'success'
      )
    } catch (error) {
      showToast(errorText(error), 'error')
    } finally {
      setBusyKey('')
    }
  }

  const openCompletion = (item: PlanCheckItem): void => {
    if (state.plans.some((plan) => plan.id === item.planId && plan.aiWork)) {
      openModal({ kind: 'ai-work', planId: item.planId, date: item.date })
    } else {
      setRecordDialog({ item, mode: 'complete' })
    }
  }

  const onAction = (item: PlanCheckItem, action: string): void => {
    if (action === 'edit-plan') {
      const plan = state.plans.find((entry) => entry.id === item.planId)
      if (plan) openModal({ kind: 'plan', plan })
      return
    }
    if (action === 'advance') {
      setRecordDialog({ item, mode: 'advance' })
      return
    }
    if (!action) return
    if (action === 'complete') {
      openCompletion(item)
    } else if (action === 'edit-note') {
      setRecordDialog({ item, mode: 'edit' })
    } else if (action === 'reset') {
      void updateStatus(item, 'pending')
    } else if (action === 'skip') {
      setDialog({ item, mode: 'skip' })
    } else if (action === 'postpone') {
      setDialog({ item, mode: 'postpone' })
    } else if (action === 'cancel') {
      openModal({
        kind: 'confirm',
        title: t('取消本次计划'),
        message: t('取消「{0}」在 {1} 的本次安排？只影响这一次，不停止未来重复。', {
          '0': item.title,
          '1': item.currentDate
        }),
        onConfirm: () => void updateStatus(item, 'cancelled')
      })
    }
  }

  const remove = (plan: Plan): void => {
    openModal({
      kind: 'confirm',
      title: t('删除计划'),
      message: t('删除「{0}」会同时移除它的打卡记录，确定吗？', { '0': plan.title }),
      onConfirm: () => {
        void api.plans
          .remove(plan.id)
          .then((next) => {
            setState(next)
            showToast(t('计划已删除'), 'success')
          })
          .catch((error) => showToast(errorText(error), 'error'))
      }
    })
  }

  const stopFuture = (plan: Plan): void => {
    openModal({
      kind: 'confirm',
      title: t('停止未来重复'),
      message: t('从明天起不再生成「{0}」的新实例；历史记录与已完成/跳过/延期记录会保留。', {
        '0': plan.title
      }),
      onConfirm: () => {
        void api.plans
          .cancelFuture(plan.id)
          .then((next) => {
            setState(next)
            showToast(t('已停止未来重复，历史保留'), 'success')
          })
          .catch((error) => showToast(errorText(error), 'error'))
      }
    })
  }

  const statusMenu = (item: PlanCheckItem): React.ReactElement => {
    if (item.status === 'done') {
      return (
        <select
          className="status-select"
          value=""
          disabled={busyKey === `${item.planId}|${item.date}`}
          onChange={(e) => {
            onAction(item, e.target.value)
            e.currentTarget.value = ''
          }}
        >
          <option value="">{t('操作')}</option>
          <option value="edit-plan">{t('编辑计划')}</option>
          <option value="edit-note">{item.note ? t('查看/编辑总结') : t('补写总结')}</option>
          <option value="reset">{t('撤销完成')}</option>
        </select>
      )
    }
    if (item.status === 'skipped' || item.status === 'cancelled') {
      return (
        <select
          className="status-select"
          value=""
          onChange={(e) => {
            onAction(item, e.target.value)
            e.currentTarget.value = ''
          }}
        >
          <option value="">{t('操作')}</option>
          <option value="edit-plan">{t('编辑计划')}</option>
          <option value="reset">{t('恢复待办')}</option>
        </select>
      )
    }
    return (
      <select
        className="status-select"
        value=""
        onChange={(e) => {
          onAction(item, e.target.value)
          e.currentTarget.value = ''
        }}
      >
        <option value="">{t('操作')}</option>
        <option value="edit-plan">{t('编辑计划')}</option>
        <option value="advance">{t('推进')}</option>
        <option value="complete">{t('完成')}</option>
        <option value="skip">{t('跳过')}</option>
        <option value="postpone">{t('延期')}</option>
        <option value="cancel">{t('取消本次')}</option>
      </select>
    )
  }

  return (
    <div className="plans-page">
      <div className="page-head">
        <div>
          <h2 className="plans-heading">{t('今天，先完成最重要的事')}</h2>
          <p className="page-hint">
            {t('晚上')}
            {state.settings.reminders.dailyCheckin}{' '}
            {t('桌宠会提醒复盘；支持推进、完成、延期；全部计划均可编辑并按项目归类。')}
          </p>
        </div>
        <div className="page-actions">
          <Button
            variant="ghost"
            icon={<History size={16} />}
            onClick={() => setHistory({ title: t('计划记录') })}
          >
            {t('计划记录')}
          </Button>
          <Button
            variant="secondary"
            icon={<FileDown size={16} />}
            onClick={() => setReportOpen(true)}
          >
            {t('导出 PDF')}
          </Button>
          <Button icon={<Plus size={16} />} onClick={() => openModal({ kind: 'plan' })}>
            {t('新建计划')}
          </Button>
        </div>
      </div>

      <AiWorkBoard />

      <div className="plan-stats">
        <Card className="plan-stat">
          <span className="stat-icon">
            <ListChecks size={20} />
          </span>
          <div>
            <span>{t('今日完成')}</span>
            <strong>
              {summary.todayDone}/{summary.todayDue}
            </strong>
          </div>
        </Card>
        <Card className="plan-stat">
          <button
            type="button"
            className="stat-open"
            onClick={() => setStatsView('pending')}
            aria-label={t('查看待完成计划')}
          >
            <span className="stat-icon warn">
              <AlarmClock size={20} />
            </span>
            <div>
              <span>{t('待完成')}</span>
              <strong>{unfinished.length}</strong>
            </div>
          </button>
        </Card>
        <Card className="plan-stat">
          <button
            type="button"
            className="stat-open"
            onClick={() => setStatsView('long')}
            aria-label={t('查看长期计划进度')}
          >
            <span className="stat-icon teal">
              <Target size={20} />
            </span>
            <div>
              <span>{t('长期计划进度')}</span>
              <strong>{Math.round(summary.longTermAvgProgress * 100)}%</strong>
            </div>
          </button>
        </Card>
        <Card className="plan-stat week-stat">
          <button
            type="button"
            className="stat-open"
            onClick={() => setStatsView('history')}
            aria-label={t('查看完成历史')}
          >
            <span className="stat-icon purple">
              <TrendingUp size={20} />
            </span>
            <div>
              <span>{t('近 7 天完成')}</span>
              <strong>
                {summary.week.reduce((sum, day) => sum + day.done, 0)}/
                {summary.week.reduce((sum, day) => sum + day.due, 0)}
              </strong>
            </div>
            <WeekBars />
          </button>
        </Card>
      </div>

      <div className="plans-grid">
        <Card
          title={t('今日计划')}
          subtitle={t('{0}/{1} 已完成 · 含跳过/延期', {
            '0': summary.todayDone,
            '1': summary.todayDue
          })}
          className="today-plan-card"
          flush
          actions={
            <Button
              size="sm"
              variant="soft"
              icon={<Plus size={14} />}
              onClick={() => openModal({ kind: 'plan' })}
            >
              {t('添加')}
            </Button>
          }
        >
          {todayItems.length === 0 ? (
            <EmptyState
              title={t('今天没有到期的计划')}
              description={t('新建一个计划，或让长期计划按频次为你生成今天的任务。')}
              action={
                <Button size="sm" onClick={() => openModal({ kind: 'plan' })}>
                  {t('新建计划')}
                </Button>
              }
            />
          ) : (
            <ul className="plan-list">
              {todayItems.map((item) => {
                const key = `${item.planId}|${item.date}`
                const plan = state.plans.find((entry) => entry.id === item.planId)
                return (
                  <PlanPrivacyRow key={`${key}-today`} planId={item.planId} className={item.status === 'done' ? 'done' : ''}>
                    <button
                      type="button"
                      className={`check ${item.status === 'done' ? 'checked' : ''}`}
                      aria-label={item.status === 'done' ? t('取消完成') : t('标记完成')}
                      disabled={
                        busyKey === key || item.status === 'skipped' || item.status === 'cancelled'
                      }
                      onClick={() => {
                        if (item.status === 'done') void updateStatus(item, 'pending')
                        else openCompletion(item)
                      }}
                    >
                      {item.status === 'done' ? <Check size={14} /> : null}
                    </button>
                    <div className="plan-main">
                      <strong>
                        <PlanRowTitle title={item.title} />
                        {state.plans.find((plan) => plan.id === item.planId)?.project ? (
                          <span className="plan-project-tag">
                            {state.plans.find((plan) => plan.id === item.planId)?.project}
                          </span>
                        ) : null}
                      </strong>
                      <span>
                        {plan
                          ? `${planKindLabel(plan.kind)} · ${frequencyLabel(plan.frequency)}`
                          : ''}
                        {item.currentDate !== item.date
                          ? t(' · 延期自 {0}', { '0': item.date })
                          : ''}
                        {item.reason ? t(' · 原因：{0}', { '0': item.reason }) : ''}
                      </span>
                    </div>
                    {item.progress?.length ? (
                      <Badge tone="info">
                        {t('推进')}
                        {item.progress.length} {t('次')}
                      </Badge>
                    ) : null}
                    <PriorityBadge item={item} />
                    <Badge tone={statusTone(item.status)}>{planStatusLabel(item.status)}</Badge>
                    {statusMenu(item)}
                  </PlanPrivacyRow>
                )
              })}
            </ul>
          )}
        </Card>

        <Card
          title={t('全部计划')}
          subtitle={t('{0} 个计划 · 包含未到期及已有记录的计划', { '0': managedPlans.length })}
          className="long-plan-card"
        >
          <div className="plan-project-filter">
            <Field label={t('按项目查看')}>
              <SelectInput value={projectFilter} onChange={setProjectFilter}>
                <option value="all">{t('全部项目')}</option>
                <option value="none">{t('未归类')}</option>
                {projects.map((project) => (
                  <option key={project} value={`project:${project}`}>
                    {project}
                  </option>
                ))}
              </SelectInput>
            </Field>
          </div>
          {managedPlans.length === 0 ? (
            <EmptyState
              title={t('没有匹配的计划')}
              description={t('新建计划，或选择其他项目查看。')}
            />
          ) : (
            <ul className="long-plan-list">
              {managedPlans.map((plan) => {
                const progress = planProgress(plan, state.checkins, today)
                return (
                  <PlanPrivacyRow key={plan.id} planId={plan.id}>
                    <div className="long-plan-head">
                      <div>
                        <strong>
                          <PlanRowTitle title={plan.title} />{' '}
                          {plan.project ? (
                            <span className="plan-project-tag">{plan.project}</span>
                          ) : null}{' '}
                          {plan.priority === 'high' ? <Badge tone="warn">{t('高')}</Badge> : null}
                        </strong>
                        <span>
                          {planKindLabel(plan.kind)} · {frequencyLabel(plan.frequency)} {t('· 自')}
                          {plan.startDate}
                          {plan.endDate ? t(' · 至 {0}', { '0': plan.endDate }) : ''}
                          {plan.cancelledFrom
                            ? t(' · 自 {0} 停止重复', { '0': plan.cancelledFrom })
                            : ''}
                        </span>
                      </div>
                      <div className="row-actions">
                        <IconButton
                          title={t('查看计划记录')}
                          onClick={() => setHistory({ planId: plan.id, title: plan.title })}
                        >
                          <History size={14} />
                        </IconButton>
                        <IconButton
                          title={t('编辑')}
                          onClick={() => openModal({ kind: 'plan', plan })}
                        >
                          <Pencil size={14} />
                        </IconButton>
                        {plan.frequency.type !== 'once' ? (
                          <IconButton title={t('停止未来重复')} onClick={() => stopFuture(plan)}>
                            <StopCircle size={14} />
                          </IconButton>
                        ) : null}
                        <IconButton title={t('删除')} danger onClick={() => remove(plan)}>
                          <Trash2 size={14} />
                        </IconButton>
                      </div>
                    </div>
                    {plan.description ? <p className="long-plan-desc">{plan.description}</p> : null}
                    <div className="long-plan-progress">
                      <ProgressBar value={progress.rate} />
                      <span>
                        {progress.done}/{progress.total} · {Math.round(progress.rate * 100)}%
                      </span>
                    </div>
                  </PlanPrivacyRow>
                )
              })}
            </ul>
          )}
        </Card>

        <Card
          title={t('未完成计划')}
          subtitle={t('今天与近 7 天逾期')}
          className="unfinished-card"
          flush
        >
          {unfinished.length === 0 ? (
            <EmptyState
              title={t('没有未完成项')}
              description={t('今天的任务都完成了，继续保持。')}
            />
          ) : (
            <ul className="plan-list compact">
              {unfinished.slice(0, 18).map((item) => {
                const key = `${item.planId}|${item.date}`
                return (
                  <PlanPrivacyRow key={`${key}-unfinished`} planId={item.planId}>
                    <button
                      type="button"
                      className="check"
                      disabled={busyKey === key}
                      onClick={() => openCompletion(item)}
                    >
                      <Check size={14} />
                    </button>
                    <div className="plan-main">
                      <strong>
                        <PlanRowTitle title={item.title} />
                        {state.plans.find((plan) => plan.id === item.planId)?.project ? (
                          <span className="plan-project-tag">
                            {state.plans.find((plan) => plan.id === item.planId)?.project}
                          </span>
                        ) : null}
                      </strong>
                      <span>
                        {item.currentDate === today ? t('今天') : item.currentDate}
                        {item.currentDate !== item.date
                          ? t(' · 原计划 {0}', { '0': item.date })
                          : ''}
                        {item.reason ? ` · ${item.reason}` : ''}
                      </span>
                    </div>
                    {item.progress?.length ? (
                      <Badge tone="info">
                        {t('推进')}
                        {item.progress.length} {t('次')}
                      </Badge>
                    ) : null}
                    <PriorityBadge item={item} />
                    {item.currentDate < today ? <Badge tone="warn">{t('逾期')}</Badge> : null}
                    {statusMenu(item)}
                  </PlanPrivacyRow>
                )
              })}
            </ul>
          )}
        </Card>

        <Card
          title={t('补勾遗漏')}
          subtitle={t('有已完成但忘记勾选的吗？')}
          className="missed-card"
          flush
        >
          {recentMissed.length === 0 ? (
            <EmptyState title={t('没有需要补勾的项')} description={t('近 3 天的计划都已勾选。')} />
          ) : (
            <ul className="plan-list compact">
              {recentMissed.slice(0, 12).map((item) => {
                const key = `${item.planId}|${item.date}`
                return (
                  <PlanPrivacyRow key={`${key}-missed`} planId={item.planId}>
                    <button
                      type="button"
                      className="check"
                      disabled={busyKey === key}
                      onClick={() => openCompletion(item)}
                    >
                      <Check size={14} />
                    </button>
                    <div className="plan-main">
                      <strong>
                        <PlanRowTitle title={item.title} />
                        {state.plans.find((plan) => plan.id === item.planId)?.project ? (
                          <span className="plan-project-tag">
                            {state.plans.find((plan) => plan.id === item.planId)?.project}
                          </span>
                        ) : null}
                      </strong>
                      <span>
                        {item.date} · {weekdayCn(item.date)}
                      </span>
                    </div>
                    <Badge tone="neutral">{t('待确认')}</Badge>
                    {statusMenu(item)}
                  </PlanPrivacyRow>
                )
              })}
            </ul>
          )}
        </Card>

        <Card
          title={t('今日调整')}
          subtitle={t('跳过 / 取消 / 延期转出')}
          className="adjust-card"
          flush
        >
          {adjustments.length === 0 ? (
            <EmptyState
              title={t('今天没有调整记录')}
              description={t('跳过、取消或延期后的记录会出现在这里，并保留原计划日期。')}
            />
          ) : (
            <ul className="plan-list compact">
              {adjustments.slice(0, 12).map((item) => (
                <PlanPrivacyRow key={`${item.planId}|${item.date}-adjust`} planId={item.planId}>
                  <span className={`status-mark ${item.status}`} />
                  <div className="plan-main">
                    <strong>
                      <PlanRowTitle title={item.title} />
                      {state.plans.find((plan) => plan.id === item.planId)?.project ? (
                        <span className="plan-project-tag">
                          {state.plans.find((plan) => plan.id === item.planId)?.project}
                        </span>
                      ) : null}
                    </strong>
                    <span>
                      {item.date} → {item.currentDate}
                      {item.reason ? ` · ${item.reason}` : ''}
                    </span>
                  </div>
                  <Badge tone={statusTone(item.status)}>{planStatusLabel(item.status)}</Badge>
                  {statusMenu(item)}
                </PlanPrivacyRow>
              ))}
            </ul>
          )}
        </Card>

        <Card
          title={t('今日完成记录')}
          subtitle={t('按实际完成时间统计')}
          className="completion-card"
          flush
        >
          {summary.todayActualDone.length === 0 ? (
            <EmptyState
              title={t('今天还没有完成记录')}
              description={t('完成计划后会记录实际完成时间，并保留原计划日。')}
            />
          ) : (
            <ul className="plan-list compact">
              {summary.todayActualDone.slice(0, 12).map((item) => (
                <PlanPrivacyRow key={`${item.planId}|${item.date}-actual`} planId={item.planId}>
                  <span className="status-mark done" />
                  <div className="plan-main">
                    <strong>
                      <PlanRowTitle title={item.title} />
                      {state.plans.find((plan) => plan.id === item.planId)?.project ? (
                        <span className="plan-project-tag">
                          {state.plans.find((plan) => plan.id === item.planId)?.project}
                        </span>
                      ) : null}
                    </strong>
                    <span>
                      {t('原计划')}
                      {item.date}
                      {item.completedAt
                        ? t(' · 完成于 {0}', {
                            '0': new Date(item.completedAt).toLocaleTimeString(getLanguage(), {
                              hour: '2-digit',
                              minute: '2-digit'
                            })
                          })
                        : ''}
                      {item.completedDate && item.completedDate !== item.date
                        ? t(' · 补做/延期')
                        : ''}
                      {completionSummary(item)
                        ? t(' · 总结：{0}', { '0': completionSummary(item) })
                        : ''}
                    </span>
                  </div>
                  <Badge tone="success">{t('完成')}</Badge>
                  {statusMenu(item)}
                </PlanPrivacyRow>
              ))}
            </ul>
          )}
        </Card>
      </div>

      {statsView ? (
        <React.Suspense fallback={<p>{t('正在加载统计…')}</p>}>
          <PlanStatsModal
            initialView={statsView}
            pending={unfinished}
            onClose={() => setStatsView(null)}
            onHistory={(planId, title) => {
              setStatsView(null)
              setHistory({ planId, title })
            }}
          />
        </React.Suspense>
      ) : null}
      <AiChat con="plans" />
      {dialog ? (
        <PlanStatusDialog
          item={dialog.item}
          mode={dialog.mode}
          onClose={() => setDialog(null)}
          onSaved={() => undefined}
        />
      ) : null}
      {recordDialog ? (
        <PlanRecordDialog
          item={recordDialog.item}
          mode={recordDialog.mode}
          onClose={() => setRecordDialog(null)}
        />
      ) : null}
      {history ? (
        <PlanHistoryModal
          planId={history.planId}
          title={history.title}
          onClose={() => setHistory(null)}
        />
      ) : null}
      {reportOpen ? <ReportModal kind="plans" onClose={() => setReportOpen(false)} /> : null}
    </div>
  )
}
