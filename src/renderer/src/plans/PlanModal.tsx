import { localizeGeneratedText } from '@shared/i18n'
import { t } from "@shared/i18n"
import React, { useState } from 'react'
import dayjs from 'dayjs'
import type { Plan, PlanFrequency, FrequencyType, PlanPriority } from '@shared/types'
import { api, errorText } from '../lib/api'
import { useApp } from '../lib/store'
import { weekdayLabels } from '@shared/i18n'
import { Button, Field, Modal, Segmented, SelectInput, TextArea, TextInput } from '../components/ui'
import type { AiWorkSpecInput } from '@shared/aiWork'
import { AiWorkFields } from './AiWorkFields'

const FREQUENCY_OPTIONS: Array<{ value: FrequencyType; label: string }> = [
  { value: 'once', get label() { return t("仅一次") } },
  { value: 'daily', get label() { return t("每天") } },
  { value: 'weekly', get label() { return t("每周指定星期") } },
  { value: 'interval', get label() { return t("每 N 天") } }
]

export function PlanModal({ plan, onClose }: { plan?: Plan; onClose: () => void }): React.ReactElement {
  const state = useApp((store) => store.state)
  const setState = useApp((store) => store.setState)
  const showToast = useApp((store) => store.showToast)
  const [kind, setKind] = useState<Plan['kind']>(plan?.kind || 'daily')
  const [title, setTitle] = useState(plan?.title || '')
  const [description, setDescription] = useState(plan?.description || '')
  const [project, setProject] = useState(plan?.project || '')
  const [startDate, setStartDate] = useState(plan?.startDate || dayjs().format('YYYY-MM-DD'))
  const [endDate, setEndDate] = useState(plan?.endDate || '')
  const [frequencyType, setFrequencyType] = useState<FrequencyType | ''>(plan?.frequency.type || '')
  const [weekdays, setWeekdays] = useState<number[]>(plan?.frequency.weekdays || [1, 3, 5])
  const [intervalDays, setIntervalDays] = useState(String(plan?.frequency.intervalDays || 2))
  const [priority, setPriority] = useState<PlanPriority>(plan?.priority || 'normal')
  const [healthFollowUp, setHealthFollowUp] = useState<Plan['healthFollowUp']>(plan?.healthFollowUp)
  const [work, setWork] = useState<AiWorkSpecInput | null>(plan?.aiWork || null)
  const [workAcknowledged, setWorkAcknowledged] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  if (!state) return <div />

  const toggleWeekday = (day: number): void => {
    setWeekdays((current) =>
      current.includes(day) ? current.filter((value) => value !== day) : [...current, day].sort()
    )
  }

  const submit = async (): Promise<void> => {
    setError('')
    if (!title.trim()) return setError(t("请填写计划标题"))
    if (!frequencyType) return setError(t("请选择执行频次"))
    if (endDate && endDate < startDate) return setError(t("结束日期不能早于开始日期"))
    if (work && !workAcknowledged) return setError(t('请先确认 AI 工作派发与托管授权'))
    if (frequencyType === 'weekly' && weekdays.length === 0) return setError(t("请至少选择一个星期"))
    const frequency: PlanFrequency = { type: frequencyType }
    if (frequencyType === 'weekly') frequency.weekdays = weekdays
    if (frequencyType === 'interval') {
      const days = Number(intervalDays)
      if (!Number.isInteger(days) || days < 1 || days > 365) return setError(t("执行间隔请填写 1–365 的整数"))
      frequency.intervalDays = days
    }

    setBusy(true)
    try {
      const next = await api.plans.upsert({
        id: plan?.id,
        kind,
        title: title.trim(),
        description: description.trim() || undefined,
        project: project.trim() || undefined,
        startDate,
        endDate: endDate || undefined,
        frequency,
        priority,
        healthFollowUp: healthFollowUp || 'auto',
        aiWork: work ? { ...work, outputFiles: work.outputFiles.map((path) => path.trim()).filter(Boolean) } : plan?.aiWork ? null : undefined
      })
      setState(next)
      showToast(plan ? t("计划已更新") : t("计划已创建"), 'success')
      onClose()
    } catch (requestError) {
      setError(errorText(requestError))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      title={plan ? t("编辑计划") : t("新建计划")}
      subtitle={t("长期目标用频次拆成每天可执行的任务；日计划按日期到期。")}
      onClose={onClose}
      width={600}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t("取消")}</Button>
          <Button loading={busy} disabled={!frequencyType} onClick={() => void submit()}>
            {plan ? t("保存修改") : t("创建计划")}
          </Button>
        </>
      }
    >
      <div className="form-stack">
        <Field label={t("计划类型")}>
          <Segmented
            value={kind}
            onChange={setKind}
            options={[
              { value: 'daily', label: t("日计划") },
              { value: 'long', label: t("长期计划") }
            ]}
          />
        </Field>
        <Field label={t("标题")}>
          <TextInput value={title} onChange={setTitle} placeholder={t("例如：阅读 30 分钟、每周健身 3 次")} maxLength={80} autoFocus />
        </Field>
        <Field label={t("优先级")}>
          <SelectInput value={priority} onChange={(value) => setPriority(value as PlanPriority)}>
            <option value="high">{t("高")}</option>
            <option value="normal">{t("普通")}</option>
            <option value="low">{t("低")}</option>
          </SelectInput>
        </Field>
        <Field label={t("所属项目（可选）")} hint={t("输入新项目名或选择已有项目；留空表示未归类，之后可重新划分。")}>
          <input className="input" value={project} onChange={(event) => setProject(event.target.value)} list="plan-projects" placeholder={t("未归类")} maxLength={50} />
          <datalist id="plan-projects">
            {Array.from(new Set(state.plans.map((item) => item.project).filter((value): value is string => Boolean(value)))).sort().map((value) => <option key={value} value={value} />)}
          </datalist>
        </Field>
        <Field label={t("描述（可选）")}>
          <TextArea value={description} onChange={setDescription} rows={2} placeholder={t("为什么做这件事，或执行细节")} />
        </Field>
        <Field label={t('完成后提醒添加健康记录')}>
          <SelectInput value={healthFollowUp || ''} onChange={(value) => setHealthFollowUp((value || undefined) as Plan['healthFollowUp'])}>
            <option value="">{t('按计划标题自动识别')}</option>
            <option value="visit">{t('身体异常与就医处置')}</option>
            <option value="exam">{t('体检记录')}</option>
            <option value="none">{t('关闭健康提醒')}</option>
          </SelectInput>
        </Field>
        <div className="form-grid">
          <Field label={t("开始日期")}>
            <TextInput value={startDate} onChange={setStartDate} type="date" />
          </Field>
          <Field label={t("结束日期（可选）")}>
            <TextInput value={endDate} onChange={setEndDate} type="date" />
          </Field>
        </div>
        <Field label={t("执行频次")}>
          <SelectInput value={frequencyType} onChange={(value) => setFrequencyType(value as FrequencyType)}>
            <option value="" disabled>{t("请选择执行频次（必选）")}</option>
            {FREQUENCY_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </SelectInput>
        </Field>
        {frequencyType === 'weekly' ? (
          <Field label={t("选择星期")}>
            <div className="weekday-chips">
              {weekdayLabels().map((label, index) => {
                const day = index + 1
                return (
                  <button
                    key={label}
                    type="button"
                    className={weekdays.includes(day) ? 'active' : ''}
                    onClick={() => toggleWeekday(day)}
                  >
                    {label}
                  </button>
                )
              })}
            </div>
          </Field>
        ) : null}
        {frequencyType === 'interval' ? (
          <Field label={t("每隔多少天")}>
            <TextInput
              value={intervalDays}
              onChange={setIntervalDays}
              type="number"
              min={1}
              max={365}
            />
          </Field>
        ) : null}
        <AiWorkFields value={work} acknowledged={workAcknowledged} onChange={(value) => {
          setWork(value)
          setWorkAcknowledged(false)
        }} onAcknowledge={setWorkAcknowledged} />
        {error ? <div className="form-error">{localizeGeneratedText(error)}</div> : null}
        <p className="form-tip">
          {t("打卡时间默认为每天")}{state.settings.reminders.dailyCheckin}{t("，可在设置中修改。")}</p>
      </div>
    </Modal>
  )
}
