import { localizeGeneratedText } from '@shared/i18n'
import { t } from "@shared/i18n"
import React, { useEffect, useMemo, useState } from 'react'
import type { ReportPrepareResult } from '@shared/reportTypes'
import { exclusionTerms, recipeMatchesExclusion } from '@shared/diet'
import { localDateKey, addDays } from '@shared/plans'
import { api, errorText } from '../lib/api'
import { useApp } from '../lib/store'
import { Button, Field, Modal, TextInput } from '../components/ui'

export function DietReportModal({
  onClose
}: {
  onClose: () => void
}): React.ReactElement {
  const state = useApp((store) => store.state)!
  const showToast = useApp((store) => store.showToast)
  const [recipeIds, setRecipeIds] = useState(
    state.diet.recipes
      .filter((item) => item.status === 'active')
      .map((item) => item.id)
  )
  const [beaconIds, setBeaconIds] = useState(
    state.diet.beacons
      .filter((item) => item.status === 'active')
      .map((item) => item.id)
  )
  const [sections, setSections] = useState(['recipes', 'beacons'])
  const [exclude, setExclude] = useState('')
  const [includeRetired, setIncludeRetired] = useState(false)
  const [includeNotes, setIncludeNotes] = useState(true)
  const [includeAI, setIncludeAI] = useState(false)
  const [from, setFrom] = useState(addDays(localDateKey(), -29))
  const [to, setTo] = useState(localDateKey())
  const [preview, setPreview] = useState<ReportPrepareResult | null>(null)
  const [busy, setBusy] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const terms = useMemo(() => exclusionTerms(exclude), [exclude])
  const recipes = state.diet.recipes.filter(
    (item) => includeRetired || item.status === 'active'
  )
  const beacons = state.diet.beacons.filter(
    (item) => includeRetired || item.status === 'active'
  )
  const selectedRecipes = recipes.filter(
    (item) =>
      recipeIds.includes(item.id) && !recipeMatchesExclusion(item, terms)
  )
  const selectedBeacons = beacons.filter((item) => beaconIds.includes(item.id))
  const signature = JSON.stringify({
    recipeIds,
    beaconIds,
    sections,
    exclude,
    includeRetired,
    includeNotes,
    includeAI,
    from,
    to,
    language: state.settings.language
  })
  useEffect(() => {
    setPreview(null)
  }, [signature])
  useEffect(() => {
    setRecipeIds((ids) =>
      ids.filter((id) => {
        const recipe = state.diet.recipes.find((item) => item.id === id)
        return recipe && !recipeMatchesExclusion(recipe, terms)
      })
    )
  }, [terms, state.diet.recipes])
  useEffect(
    () => () => {
      if (preview?.token) void api.report.discard(preview.token)
    },
    [preview?.token]
  )
  const toggle = (
    values: string[],
    value: string,
    checked: boolean
  ): string[] =>
    checked
      ? [...new Set([...values, value])]
      : values.filter((item) => item !== value)
  const prepare = async (): Promise<void> => {
    setError('')
    setBusy(true)
    try {
      const language = state.settings.language
      const result = await api.report.prepare({
        kind: 'diet',
        from,
        to,
        sections: [...sections, ...(includeAI ? ['ai'] : [])],
        recipeIds: selectedRecipes.map((item) => item.id),
        beaconIds: selectedBeacons.map((item) => item.id),
        recipeExcludeTerms: exclude,
        includeRetired,
        includeNotes,
        includeAI,
        maskAmounts: false,
        landscape: false
      })
      if (useApp.getState().state?.settings.language !== language) {
        if (result.token) void api.report.discard(result.token)
        return
      }
      if (result.ok) setPreview(result)
      else setError(result.error || t("生成失败"))
    } catch (error) {
      setError(errorText(error))
    } finally {
      setBusy(false)
    }
  }
  const save = async (): Promise<void> => {
    if (!preview?.token) return
    setSaving(true)
    try {
      const result = await api.report.save(preview.token)
      if (result.ok) showToast(t("PDF 已保存"), 'success')
      else if (result.error) setError(result.error)
    } catch (error) {
      setError(errorText(error))
    } finally {
      setSaving(false)
    }
  }
  return (
    <Modal
      title={t("导出饮食 Con PDF")}
      subtitle={t("按所选食谱、信标和修改记录生成预览，再保存 PDF")}
      width={1080}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t("关闭")}</Button>
          <Button
            variant="secondary"
            loading={busy}
            disabled={saving || sections.length === 0}
            onClick={() => void prepare()}
          >
            {t("生成预览")}</Button>
          <Button
            loading={saving}
            disabled={!preview?.token || busy}
            onClick={() => void save()}
          >
            {t("保存 PDF")}</Button>
        </>
      }
    >
      <div className="diet-report-layout">
        <fieldset className="diet-report-options" disabled={busy || saving}>
          <Field label={t("导出内容")}>
            <div className="report-checks">
              {[
                { id: 'recipes', label: t("食谱") },
                { id: 'beacons', label: t("美食信标") },
                { id: 'revisions', label: t("食谱修改记录") }
              ].map((section) => (
                <label key={section.id}>
                  <input
                    type="checkbox"
                    checked={sections.includes(section.id)}
                    onChange={(event) =>
                      setSections(
                        toggle(sections, section.id, event.target.checked)
                      )
                    }
                  />
                  {section.label}
                </label>
              ))}
            </div>
          </Field>
          <div className="form-grid">
            <Field label={t("修改记录开始日")}>
              <TextInput type="date" value={from} onChange={setFrom} />
            </Field>
            <Field label={t("结束日")}>
              <TextInput type="date" value={to} onChange={setTo} />
            </Field>
          </div>
          <Field label={t("食谱排除词（用空格或逗号分隔）")}>
            <TextInput
              value={exclude}
              onChange={setExclude}
              maxLength={1000}
              placeholder={t("例如：花生，香菜")}
            />
          </Field>
          <p className="form-tip">
            {t("命中名称、标签、食材、制作方法或备注的食谱会自动取消勾选。清除排除词后可重新勾选，不自动恢复先前选择。")}</p>
          <label className="diet-check">
            <input
              type="checkbox"
              checked={includeRetired}
              onChange={(event) => setIncludeRetired(event.target.checked)}
            />
            {t("显示并允许选择已作废食谱及已失效信标")}</label>
          <div className="diet-selection-head">
            <strong>{t("食谱 · 已选")}{selectedRecipes.length}</strong>
            <button
              type="button"
              onClick={() =>
                setRecipeIds(
                  recipes
                    .filter((item) => !recipeMatchesExclusion(item, terms))
                    .map((item) => item.id)
                )
              }
            >
              {t("全选可选项")}</button>
            <button type="button" onClick={() => setRecipeIds([])}>
              {t("全不选")}</button>
          </div>
          <div className="diet-selection-list">
            {recipes.map((item) => {
              const excluded = recipeMatchesExclusion(item, terms)
              return (
                <label key={item.id} className={excluded ? 'excluded' : ''}>
                  <input
                    type="checkbox"
                    checked={!excluded && recipeIds.includes(item.id)}
                    disabled={excluded}
                    onChange={(event) =>
                      setRecipeIds(
                        toggle(recipeIds, item.id, event.target.checked)
                      )
                    }
                  />
                  <span>
                    {item.name}
                    {item.status === 'retired' ? t("（已作废）") : ''}
                    {excluded ? t(" · 已按词排除") : ''}
                  </span>
                </label>
              )
            })}
            {!recipes.length ? <p className="muted">{t("暂无食谱")}</p> : null}
          </div>
          <div className="diet-selection-head">
            <strong>{t("信标 · 已选")}{selectedBeacons.length}</strong>
            <button
              type="button"
              onClick={() => setBeaconIds(beacons.map((item) => item.id))}
            >
              {t("全选")}</button>
            <button type="button" onClick={() => setBeaconIds([])}>
              {t("全不选")}</button>
          </div>
          <div className="diet-selection-list">
            {beacons.map((item) => (
              <label key={item.id}>
                <input
                  type="checkbox"
                  checked={beaconIds.includes(item.id)}
                  onChange={(event) =>
                    setBeaconIds(
                      toggle(beaconIds, item.id, event.target.checked)
                    )
                  }
                />
                <span>
                  {item.name}
                  {item.status === 'invalid' ? t("（已失效）") : ''} ·{' '}
                  {item.rating}/5
                </span>
              </label>
            ))}
            {!beacons.length ? <p className="muted">{t("暂无信标")}</p> : null}
          </div>
          <label className="diet-check">
            <input
              type="checkbox"
              checked={includeNotes}
              onChange={(event) => setIncludeNotes(event.target.checked)}
            />
            {t("包含备注")}</label>
          <label className="diet-check">
            <input
              type="checkbox"
              checked={includeAI}
              onChange={(event) => setIncludeAI(event.target.checked)}
            />
            {t("附加 AI 营养搭配建议（需授权，会调用接口）")}</label>
          <p className="form-tip">
            {t("食谱、信标按当前选择导出，日期仅限制修改记录。修改记录只包含上述选中且未被排除的食谱。")}</p>
        </fieldset>
        <div className="diet-report-preview">
          {error ? <p className="form-error">{localizeGeneratedText(error)}</p> : null}
          {preview?.html ? (
            <>
              <p className="muted">{preview.filename}</p>
              {preview.warnings?.map((warning) => (
                <p className="form-tip" key={warning.code}>
                  {warning.message}
                </p>
              ))}
              <iframe title={t("饮食报表预览")} srcDoc={preview.html} sandbox="" />
            </>
          ) : (
            <div className="report-placeholder">
              {t("选择导出内容后点击「生成预览」")}</div>
          )}
        </div>
      </div>
    </Modal>
  )
}
