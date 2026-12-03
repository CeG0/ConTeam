import { localizeGeneratedText } from '@shared/i18n'
import { t } from "@shared/i18n"
import React, { useState } from 'react'
import type { PlanCheckItem } from '@shared/types'
import type { PlanRecordInput } from '@shared/api'
import { completionSummary, MAX_PLAN_NOTE_LENGTH, MAX_PROGRESS_ENTRIES } from '@shared/planRecords'
import { api, errorText } from '../lib/api'
import { useApp } from '../lib/store'
import { Button, Field, Modal, TextArea } from '../components/ui'

export function PlanRecordDialog({ item, mode, onClose }: {
  item: PlanCheckItem
  mode: PlanRecordInput['mode']
  onClose: () => void
}): React.ReactElement {
  const state = useApp((store) => store.state)
  const setState = useApp((store) => store.setState)
  const showToast = useApp((store) => store.showToast)
  // Snapshot the revision as well as the text. A later save must not overwrite newer records.
  const [original] = useState(() => state?.checkins.find((record) => record.planId === item.planId && record.date === item.date))
  const [progress, setProgress] = useState(() => (original?.progress || []).map(({ id, text }) => ({ id, text })))
  const [note, setNote] = useState(original?.note || '')
  const [newProgress, setNewProgress] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const title = mode === 'advance' ? t("推进计划") : mode === 'complete' ? t("完成计划") : t("编辑计划记录")

  const save = async (): Promise<void> => {
    setError('')
    if (mode === 'advance' && !newProgress.trim()) return setError(t("请填写本次推进情况"))
    if (progress.some((entry) => !entry.text.trim() || entry.text.trim().length > MAX_PLAN_NOTE_LENGTH) || note.trim().length > MAX_PLAN_NOTE_LENGTH || newProgress.trim().length > MAX_PLAN_NOTE_LENGTH) {
      return setError(t("总结或单条推进内容最多 {0} 个字符；推进内容不能为空", {"0": MAX_PLAN_NOTE_LENGTH}))
    }
    setBusy(true)
    try {
      const next = await api.plans.saveRecord({
        planId: item.planId, date: item.date, mode,
        expectedUpdatedAt: original?.updatedAt,
        note, progress, newProgress
      })
      setState(next)
      showToast(mode === 'advance' ? t("推进已记录，计划仍待完成") : mode === 'complete' ? t("计划已完成，推进记录已汇总") : t("计划记录已保存"), 'success')
      onClose()
    } catch (requestError) { setError(errorText(requestError)) }
    finally { setBusy(false) }
  }

  const preview = completionSummary({
    note: note.trim(),
    progress: [...progress, ...(newProgress.trim() ? [{ id: 'preview', text: newProgress.trim() }] : [])].map((entry) => ({ ...entry, createdAt: '', updatedAt: '' }))
  })

  return (
    <Modal title={title} subtitle={t("{0} · 原计划 {1}", {"0": item.title, "1": item.date})} width={620} onClose={onClose}
      footer={<><Button variant="secondary" disabled={busy} onClick={onClose}>{t("取消")}</Button><Button loading={busy} onClick={() => void save()}>{mode === 'advance' ? t("保存推进") : mode === 'complete' ? t("保存并完成") : t("保存记录")}</Button></>}>
      <div className="form-stack">
        <p className="form-tip">{t("推进记录属于本次执行，不会提前计为完成。每条内容及补充总结最多")}{MAX_PLAN_NOTE_LENGTH} {t("字，本次最多")}{MAX_PROGRESS_ENTRIES} {t("条推进。")}</p>
        {progress.map((entry, index) => <div className="plan-progress-editor" key={entry.id}>
          <Field label={t("推进{0}", {"0": index + 1})}>
            <TextArea value={entry.text} rows={3} onChange={(text) => setProgress((current) => current.map((row) => row.id === entry.id ? { ...row, text } : row))} />
          </Field>
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => setProgress((current) => current.filter((row) => row.id !== entry.id))}>{t("删除此条")}</Button>
        </div>)}
        <Field label={mode === 'advance' ? t("本次推进情况（必填）") : t("追加一条推进（可选）")}>
          <TextArea value={newProgress} onChange={setNewProgress} rows={3} placeholder={t("例如：完成第一部分初稿，下一步核对数据。")} />
        </Field>
        {mode !== 'advance' ? <Field label={t("补充总结（可选）")} hint={t("已有推进按顺序自动汇总；每条推进和补充总结都可以编辑。")}>
          <TextArea value={note} onChange={setNote} rows={4} placeholder={t("最终结果、收获或后续安排")} />
        </Field> : null}
        {preview ? <details className="plan-summary-preview" open={mode === 'complete'}>
          <summary>{t("汇总预览")}</summary><p>{preview}</p>
        </details> : null}
        {error ? <div className="form-error" role="alert">{localizeGeneratedText(error)}</div> : null}
      </div>
    </Modal>
  )
}
