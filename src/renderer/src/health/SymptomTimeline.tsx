import React, { useState } from 'react'
import { FileDown, Pencil, Plus, Trash2 } from 'lucide-react'
import { currentSymptomStatus, HEALTH_NOTES_LIMIT, symptomPeriod, treatmentMethodLabel } from '@shared/health'
import { HEALTH_TREATMENT_METHODS, type HealthRecord, type HealthSymptomEntry, type HealthSymptomEntryInput,
  type HealthTreatmentMethod } from '@shared/healthTypes'
import { t } from '@shared/i18n'
import { localDateKey } from '@shared/plans'
import { Button, Field, IconButton, Modal, SelectInput, TextArea, TextInput } from '../components/ui'
import { api, errorText } from '../lib/api'
import { useApp } from '../lib/store'

type EntryEditor = { kind: HealthSymptomEntry['kind']; entry?: HealthSymptomEntry }

function SymptomEntryDialog({ recordId, editor, onClose }: {
  recordId: string; editor: EntryEditor; onClose: () => void
}): React.ReactElement {
  const setState = useApp((s) => s.setState)
  const showToast = useApp((s) => s.showToast)
  const initial = editor.entry
  const treatment = initial?.kind === 'treatment' ? initial : undefined
  const [date, setDate] = useState(initial?.date || localDateKey())
  const [title, setTitle] = useState(treatment?.title || '')
  const [description, setDescription] = useState(initial?.description || '')
  const [method, setMethod] = useState<HealthTreatmentMethod>(treatment?.method || 'visit')
  const [details, setDetails] = useState(treatment?.details || '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const isTreatment = editor.kind === 'treatment'

  const save = async (): Promise<void> => {
    const fields = { id: initial?.id, date, description }
    const input: HealthSymptomEntryInput = isTreatment
      ? { ...fields, kind: 'treatment', title, method, details }
      : { ...fields, kind: 'status' }
    setBusy(true)
    setError('')
    try {
      setState(await api.health.saveSymptomEntry(recordId, input))
      showToast(t('时间线已保存'), 'success')
      onClose()
    } catch (failure) {
      setError(errorText(failure))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal title={isTreatment ? t('治疗记录') : t('状况更新')} width={580} onClose={onClose}
      footer={<><Button variant="secondary" onClick={onClose}>{t('取消')}</Button>
        <Button loading={busy} disabled={!date || (isTreatment ? !title.trim() : !description.trim())}
          onClick={() => void save()}>{t('保存记录')}</Button></>}>
      <div className="form-stack">
        <div className="form-grid">
          <Field label={t('日期')}><TextInput type="date" value={date} onChange={setDate} max={localDateKey()} /></Field>
          {isTreatment && <Field label={t('事件')}><TextInput value={title} onChange={setTitle} maxLength={100} autoFocus /></Field>}
        </div>
        <Field label={isTreatment ? t('情况描述') : t('当前状况')}>
          <TextArea value={description} onChange={setDescription} rows={4} maxLength={HEALTH_NOTES_LIMIT} />
        </Field>
        {isTreatment && <>
          <Field label={t('处理方式')}>
            <SelectInput value={method} onChange={(value) => setMethod(value as HealthTreatmentMethod)}>
              {HEALTH_TREATMENT_METHODS.map((option) => (
                <option value={option} key={option}>{treatmentMethodLabel(option)}</option>
              ))}
            </SelectInput>
          </Field>
          <Field label={t('具体处理手段')}>
            <TextArea value={details} onChange={setDetails} rows={3} maxLength={HEALTH_NOTES_LIMIT} />
          </Field>
        </>}
        {error && <p className="form-error" role="alert">{error}</p>}
      </div>
    </Modal>
  )
}

export function SymptomTimeline({ record }: { record: HealthRecord }): React.ReactElement {
  const setState = useApp((s) => s.setState)
  const showToast = useApp((s) => s.showToast)
  const openModal = useApp((s) => s.openModal)
  const [editor, setEditor] = useState<EntryEditor>()
  const [exporting, setExporting] = useState(false)
  const period = symptomPeriod(record)
  const entries = record.timeline || []
  const current = currentSymptomStatus(record)

  const remove = (entry: HealthSymptomEntry): void => openModal({
    kind: 'confirm',
    title: t('删除时间线条目'),
    message: t('确认删除这条时间线条目？'),
    onConfirm: () => void api.health.deleteSymptomEntry(record.id, entry.id).then(setState)
      .catch((error) => showToast(errorText(error), 'error'))
  })

  const exportCsv = async (): Promise<void> => {
    setExporting(true)
    try {
      if (await api.health.exportSymptom(record.id)) showToast(t('健康统计表已导出'), 'success')
    } catch (error) {
      showToast(errorText(error), 'error')
    } finally {
      setExporting(false)
    }
  }

  return (
    <section className="health-timeline">
      <dl className="health-symptom-summary">
        <div><dt>{t('开始日期')}</dt><dd>{period.start}</dd></div>
        <div><dt>{t('统计截止日期')}</dt><dd>{period.end}</dd></div>
        <div><dt>{t('周期天数')}</dt><dd>{period.days}</dd></div>
        <div><dt>{t('跟踪状态')}</dt><dd>{record.resolvedOn ? t('已结束') : t('跟踪中')}</dd></div>
      </dl>
      {current && <div>
        <strong>{t('当前状况')}</strong> <span className="muted">{current.date}</span>
        <p className="health-notes">{current.description}</p>
      </div>}
      <div className="health-controls">
        <Button size="sm" variant="secondary" icon={<Plus size={15} />} onClick={() => setEditor({ kind: 'treatment' })}>
          {t('添加治疗记录')}
        </Button>
        <Button size="sm" variant="secondary" onClick={() => setEditor({ kind: 'status' })}>{t('更新当前状况')}</Button>
        <Button size="sm" variant="secondary" icon={<FileDown size={15} />} loading={exporting} onClick={() => void exportCsv()}>
          {t('导出健康统计表')}
        </Button>
      </div>
      {!!entries.length && <div className="health-table-wrap">
        <table className="health-timeline-table">
          <thead><tr>
            <th>{t('日期')}</th><th>{t('事件')}</th><th>{t('情况描述')}</th>
            <th>{t('处理方式')}</th><th>{t('具体处理手段')}</th><th>{t('操作')}</th>
          </tr></thead>
          <tbody>{entries.map((entry) => (
            <tr key={entry.id}>
              <td className="health-timeline-date">{entry.date}</td>
              <td>{entry.kind === 'treatment' ? entry.title : t('状况更新')}</td>
              <td className="health-notes">{entry.description || '—'}</td>
              <td>{entry.kind === 'treatment' ? treatmentMethodLabel(entry.method) : '—'}</td>
              <td className="health-notes">{entry.kind === 'treatment' && entry.details ? entry.details : '—'}</td>
              <td><div className="health-controls">
                <IconButton title={t('编辑')} onClick={() => setEditor({ kind: entry.kind, entry })}><Pencil size={14} /></IconButton>
                <IconButton title={t('删除')} danger onClick={() => remove(entry)}><Trash2 size={14} /></IconButton>
              </div></td>
            </tr>
          ))}</tbody>
        </table>
      </div>}
      {editor && <SymptomEntryDialog recordId={record.id} editor={editor} onClose={() => setEditor(undefined)} />}
    </section>
  )
}
