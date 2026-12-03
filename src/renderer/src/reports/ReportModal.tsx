import { categoryLabel } from '@shared/categories'
import { localizeGeneratedText } from '@shared/i18n'
import { t } from "@shared/i18n"
import React, { useEffect, useMemo, useState } from 'react'
import { FileDown, Loader2, RefreshCw } from 'lucide-react'
import type { AssetType, PlanKind, PlanItemStatus, PlanPriority } from '@shared/types'
import type { ReportKind, ReportOptions } from '@shared/reportTypes'
import { ECONOMY_SECTIONS, PLAN_SECTIONS } from '@shared/reportTypes'
import { reportRangePreset, type ReportRangePreset } from '@shared/reportData'
import { localDateKey } from '@shared/plans'
import { api, errorText } from '../lib/api'
import { useApp } from '../lib/store'
import { Badge, Button, Field, Modal, SelectInput, TextInput, Toggle } from '../components/ui'

const PRESETS: Array<{ value: ReportRangePreset; label: string }> = [
  { value: '7d', get label() { return t("近 7 天") } },
  { value: '30d', get label() { return t("近 30 天") } },
  { value: 'week', get label() { return t("本周") } },
  { value: 'month', get label() { return t("本月") } },
  { value: 'last-month', get label() { return t("上月") } },
  { value: 'custom', get label() { return t("自定义") } }
]

const ASSET_TYPES: Array<{ value: AssetType; label: string }> = [
  { value: 'savings', get label() { return t("储蓄") } },
  { value: 'realestate', get label() { return t("不动产") } },
  { value: 'investment', get label() { return t("理财") } }
]

const PLAN_KINDS: Array<{ value: PlanKind; label: string }> = [
  { value: 'daily', get label() { return t("日计划") } },
  { value: 'long', get label() { return t("长期计划") } }
]

const PLAN_STATUSES: Array<{ value: PlanItemStatus; label: string }> = [
  { value: 'pending', get label() { return t("待完成") } },
  { value: 'done', get label() { return t("已完成") } },
  { value: 'skipped', get label() { return t("跳过") } },
  { value: 'cancelled', get label() { return t("取消") } },
  { value: 'postponed', get label() { return t("延期") } }
]

const PRIORITIES: Array<{ value: PlanPriority; label: string }> = [
  { value: 'high', get label() { return t("高") } },
  { value: 'normal', get label() { return t("普通") } },
  { value: 'low', get label() { return t("低") } }
]

export function ReportModal({
  kind,
  onClose
}: {
  kind: ReportKind
  onClose: () => void
}): React.ReactElement {
  const state = useApp((store) => store.state)
  const showToast = useApp((store) => store.showToast)
  const today = localDateKey()
  const initial = reportRangePreset('30d', today)
  const [preset, setPreset] = useState<ReportRangePreset>('30d')
  const [from, setFrom] = useState(initial.from)
  const [to, setTo] = useState(initial.to)
  const [sections, setSections] = useState<string[]>(
    kind === 'economy'
      ? ['summary', 'opening', 'assets', 'categories', 'transactions', 'trend']
      : ['summary', 'goals', 'schedule', 'completions', 'exceptions', 'trend']
  )
  const [assetTypes, setAssetTypes] = useState<AssetType[]>([
    'savings',
    'realestate',
    'investment'
  ])
  const [transactionTypes, setTransactionTypes] = useState<Array<'expense' | 'income'>>([
    'expense',
    'income'
  ])
  const [categories, setCategories] = useState<string[]>([])
  const [planKinds, setPlanKinds] = useState<PlanKind[]>(['daily', 'long'])
  const [planStatuses, setPlanStatuses] = useState<PlanItemStatus[]>([])
  const [priorities, setPriorities] = useState<PlanPriority[]>([])
  const [dateMode, setDateMode] = useState<'planned' | 'actual'>('planned')
  const [includeNotes, setIncludeNotes] = useState(false)
  const [maskAmounts, setMaskAmounts] = useState(Boolean(state?.settings.privacy.hideAmounts))
  const [includeAI, setIncludeAI] = useState(false)
  const [landscape, setLandscape] = useState(false)
  const [busy, setBusy] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [preview, setPreview] = useState<{
    token: string
    html: string
    filename: string
    warnings: Array<{ code: string; message: string }>
  } | null>(null)

  if (!state) return <div />

  const allCategories = useMemo(() => {
    const set = new Set<string>()
    for (const item of state.transactions) set.add(item.category)
    return [...set].slice(0, 30)
  }, [state.transactions])

  const options: ReportOptions = useMemo(
    () => ({
      kind,
      from,
      to,
      sections: sections.filter((id) =>
        (kind === 'economy' ? ECONOMY_SECTIONS : PLAN_SECTIONS).some((section) => section.id === id)
      ),
      includeNotes,
      maskAmounts,
      includeAI,
      landscape,
      assetTypes,
      transactionTypes,
      categories,
      planKinds,
      planStatuses,
      priorities,
      dateMode
    }),
    [
      assetTypes,
      categories,
      dateMode,
      from,
      includeAI,
      includeNotes,
      kind,
      landscape,
      maskAmounts,
      planKinds,
      planStatuses,
      priorities,
      sections,
      to,
      transactionTypes
    ]
  )
  const optionsKey = JSON.stringify({ ...options, language: state.settings.language })
  const hasKey = state.settings.ai.hasKey
  const hasConsent = Boolean(state.settings.ai.consentAt)

  useEffect(() => {
    if (!preview) return
    void api.report.discard(preview.token)
    setPreview(null)
    setError('')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [optionsKey])

  const applyPreset = (value: ReportRangePreset): void => {
    setPreset(value)
    if (value === 'custom') return
    const range = reportRangePreset(value, today)
    setFrom(range.from)
    setTo(range.to)
  }

  const toggleSection = (id: string): void => {
    setSections((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id]
    )
  }

  const toggleAssetType = (value: AssetType): void => {
    setAssetTypes((current) =>
      current.includes(value) ? current.filter((item) => item !== value) : [...current, value]
    )
  }

  const toggleTransactionType = (value: 'expense' | 'income'): void => {
    setTransactionTypes((current) =>
      current.includes(value) ? current.filter((item) => item !== value) : [...current, value]
    )
  }

  const toggleCategory = (value: string): void => {
    setCategories((current) =>
      current.includes(value) ? current.filter((item) => item !== value) : [...current, value]
    )
  }

  const togglePlanKind = (value: PlanKind): void => {
    setPlanKinds((current) =>
      current.includes(value) ? current.filter((item) => item !== value) : [...current, value]
    )
  }

  const togglePlanStatus = (value: PlanItemStatus): void => {
    setPlanStatuses((current) =>
      current.includes(value) ? current.filter((item) => item !== value) : [...current, value]
    )
  }

  const togglePriority = (value: PlanPriority): void => {
    setPriorities((current) =>
      current.includes(value) ? current.filter((item) => item !== value) : [...current, value]
    )
  }

  const generate = async (): Promise<void> => {
    setError('')
    if (from > to) return setError(t("开始日期不能晚于结束日期"))
    if (!sections.length) return setError(t("请至少选择一个报表章节"))
    if (preview) void api.report.discard(preview.token)
    setBusy(true)
    setPreview(null)
    try {
      const language = state.settings.language
      const result = await api.report.prepare(options)
      if (useApp.getState().state?.settings.language !== language) {
        if (result.token) void api.report.discard(result.token)
        return
      }
      if (!result.ok || !result.token || !result.html) {
        setError(result.error || t("报表生成失败"))
        return
      }
      setPreview({
        token: result.token,
        html: result.html,
        filename: result.filename || 'ConTeam-report.pdf',
        warnings: result.warnings || []
      })
    } catch (requestError) {
      setError(errorText(requestError))
    } finally {
      setBusy(false)
    }
  }

  const save = async (): Promise<void> => {
    if (!preview) return
    setSaving(true)
    try {
      const result = await api.report.save(preview.token)
      if (!result.ok) {
        if (result.error) showToast(result.error, 'error')
        return
      }
      showToast(t("PDF 已保存：{0}", {"0": result.path}), 'success')
    } catch (requestError) {
      showToast(errorText(requestError), 'error')
    } finally {
      setSaving(false)
    }
  }

  const close = (): void => {
    if (preview) void api.report.discard(preview.token)
    onClose()
  }

  const sectionList = kind === 'economy' ? ECONOMY_SECTIONS : PLAN_SECTIONS

  return (
    <Modal
      title={t("{0} · 导出 PDF", {"0": kind === 'economy' ? t("经济Con") : t("计划Con")})}
      subtitle={t("选择时段、章节与筛选；预览与保存使用同一份冻结数据。")}
      onClose={close}
      width={1040}
      footer={
        <>
          <Button variant="secondary" onClick={close}>
            {t("关闭")}</Button>
          <Button variant="soft" icon={<RefreshCw size={15} />} loading={busy} onClick={() => void generate()}>
            {preview ? t("重新生成预览") : t("生成预览")}
          </Button>
          <Button icon={<FileDown size={15} />} loading={saving} disabled={!preview} onClick={() => void save()}>
            {t("保存 PDF")}</Button>
        </>
      }
    >
      <div className="report-layout">
        <div className="report-options">
          <section className="report-block">
            <h3>{t("时间范围")}</h3>
            <div className="report-presets">
              {PRESETS.map((item) => (
                <button
                  key={item.value}
                  type="button"
                  className={preset === item.value ? 'active' : ''}
                  onClick={() => applyPreset(item.value)}
                >
                  {item.label}
                </button>
              ))}
            </div>
            <div className="form-grid">
              <Field label={t("开始日期")}>
                <TextInput value={from} onChange={(value) => { setFrom(value); setPreset('custom') }} type="date" />
              </Field>
              <Field label={t("结束日期")}>
                <TextInput value={to} onChange={(value) => { setTo(value); setPreset('custom') }} type="date" />
              </Field>
            </div>
          </section>

          <section className="report-block">
            <h3>{t("章节")}</h3>
            <div className="report-chips">
              {sectionList.map((section) => (
                <button
                  key={section.id}
                  type="button"
                  className={sections.includes(section.id) ? 'active' : ''}
                  onClick={() => toggleSection(section.id)}
                >
                  {section.label}
                </button>
              ))}
            </div>
            <p className="muted">{t("AI 章节仅在勾选、已配置且已同意数据范围时生成；隐藏金额时跳过 AI。")}</p>
          </section>

          {kind === 'economy' ? (
            <section className="report-block">
              <h3>{t("资产与流水筛选")}</h3>
              <div className="report-chip-group">
                <span>{t("资产类型")}</span>
                <div className="report-chips">
                  {ASSET_TYPES.map((item) => (
                    <button
                      key={item.value}
                      type="button"
                      className={assetTypes.includes(item.value) ? 'active' : ''}
                      onClick={() => toggleAssetType(item.value)}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="report-chip-group">
                <span>{t("交易类型")}</span>
                <div className="report-chips">
                  <button
                    type="button"
                    className={transactionTypes.includes('expense') ? 'active' : ''}
                    onClick={() => toggleTransactionType('expense')}
                  >
                    {t("支出")}</button>
                  <button
                    type="button"
                    className={transactionTypes.includes('income') ? 'active' : ''}
                    onClick={() => toggleTransactionType('income')}
                  >
                    {t("收入")}</button>
                </div>
              </div>
              <div className="report-chip-group">
                <span>{t("收支类别（不选=全部）")}</span>
                <div className="report-chips">
                  {allCategories.map((category) => (
                    <button
                      key={categoryLabel(category)}
                      type="button"
                      className={categories.includes(category) ? 'active' : ''}
                      onClick={() => toggleCategory(category)}
                    >
                      {categoryLabel(category)}
                    </button>
                  ))}
                </div>
              </div>
            </section>
          ) : (
            <section className="report-block">
              <h3>{t("计划筛选")}</h3>
              <div className="report-chip-group">
                <span>{t("计划类型")}</span>
                <div className="report-chips">
                  {PLAN_KINDS.map((item) => (
                    <button
                      key={item.value}
                      type="button"
                      className={planKinds.includes(item.value) ? 'active' : ''}
                      onClick={() => togglePlanKind(item.value)}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="report-chip-group">
                <span>{t("状态（不选=全部）")}</span>
                <div className="report-chips">
                  {PLAN_STATUSES.map((item) => (
                    <button
                      key={item.value}
                      type="button"
                      className={planStatuses.includes(item.value) ? 'active' : ''}
                      onClick={() => togglePlanStatus(item.value)}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="report-chip-group">
                <span>{t("优先级（不选=全部）")}</span>
                <div className="report-chips">
                  {PRIORITIES.map((item) => (
                    <button
                      key={item.value}
                      type="button"
                      className={priorities.includes(item.value) ? 'active' : ''}
                      onClick={() => togglePriority(item.value)}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>
              <Field label={t("统计口径")}>
                <SelectInput value={dateMode} onChange={(value) => setDateMode(value as 'planned' | 'actual')}>
                  <option value="planned">{t("按原计划日期")}</option>
                  <option value="actual">{t("按实际完成日期")}</option>
                </SelectInput>
              </Field>
            </section>
          )}

          <section className="report-block">
            <h3>{t("隐私与版式")}</h3>
            <div className="settings-row">
              <div>
                <strong>{t("包含备注")}</strong>
                <p>{t("资产/流水/计划原因中的备注会进入正文；AI 还受独立数据范围限制。")}</p>
              </div>
              <Toggle checked={includeNotes} onChange={setIncludeNotes} />
            </div>
            <div className="settings-row">
              <div>
                <strong>{t("隐藏金额")}</strong>
                <p>{t("PDF 中以 •••• 代替金额，并跳过 AI 章节。")}</p>
              </div>
              <Toggle checked={maskAmounts} onChange={setMaskAmounts} />
            </div>
            <div className="settings-row">
              <div>
                <strong>{t("横向 A4")}</strong>
                <p>{t("宽表或长明细可选用横向。")}</p>
              </div>
              <Toggle checked={landscape} onChange={setLandscape} />
            </div>
            <div className="settings-row">
              <div>
                <strong>{t("包含 AI 分析")}</strong>
                <p>
                  {hasKey && hasConsent
                    ? t("生成预览时调用当前 AI，冻结结果写入 PDF。")
                    : t("需要先配置 API Key 并在隐私页确认数据范围。")}
                </p>
              </div>
              <Toggle
                checked={includeAI && hasKey && hasConsent && !maskAmounts}
                onChange={(value) => {
                  if (!hasKey || !hasConsent || maskAmounts) return
                  setIncludeAI(value)
                }}
                label={!hasKey || !hasConsent || maskAmounts ? t("不可用") : undefined}
              />
            </div>
          </section>

          {error ? <div className="form-error">{localizeGeneratedText(error)}</div> : null}
          <p className="muted">
            {t("报表以当前显示币种与生成时汇率计算；缺失期初/期末、汇率或 AI 时会在预览中列出警告，不影响基础章节。")}</p>
        </div>

        <div className="report-preview">
          <div className="report-preview-head">
            <strong>{t("预览")}</strong>
            {preview ? <Badge tone="info">{preview.filename}</Badge> : <span className="muted">{t("尚未生成")}</span>}
          </div>
          {busy ? (
            <div className="report-preview-empty">
              <Loader2 size={22} className="spin" />
              <p>{t("正在冻结数据、生成版式")}{includeAI ? t("与 AI 分析") : ''}…</p>
            </div>
          ) : preview ? (
            <>
              {preview.warnings.length ? (
                <div className="report-warnings">
                  {preview.warnings.map((warning) => (
                    <p key={`${warning.code}-${warning.message}`}>{warning.message}</p>
                  ))}
                </div>
              ) : null}
              <iframe
                className="report-frame"
                title={t("PDF 报表预览")}
                sandbox=""
                srcDoc={preview.html}
              />
            </>
          ) : (
            <div className="report-preview-empty">
              <FileDown size={26} />
              <p>{t("选择范围与章节后点击「生成预览」。预览与保存 PDF 使用同一份冻结数据。")}</p>
            </div>
          )}
        </div>
      </div>
    </Modal>
  )
}
