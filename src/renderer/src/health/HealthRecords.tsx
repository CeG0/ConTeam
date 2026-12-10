import React, { useState } from 'react'
import { FileUp, Pencil, Plus, Sparkles, Trash2 } from 'lucide-react'
import { t } from '@shared/i18n'
import { HEALTH_COVERAGE_TYPES, type HealthPlanLink, type HealthRecord, type HealthRecordInput, type HealthRecordKind } from '@shared/healthTypes'
import { coveragePrivacyScope, HEALTH_NOTES_LIMIT, redactHealthText } from '@shared/health'
import { pendingHealthPlans } from '@shared/healthPlans'
import { localDateKey } from '@shared/plans'
import type { PublicState } from '@shared/types'
import { api, errorText } from '../lib/api'
import { useApp } from '../lib/store'
import { Button, Card, EmptyState, Field, Modal, SelectInput, TextArea, TextInput } from '../components/ui'
import { PrivacyEye, PrivacyScope, PrivateRegion, PrivateValue } from '../components/Privacy'
import { AiRecordLock } from '../components/AiActionPanel'
import { HEALTH_COVERAGE_LABELS, HEALTH_RECORD_LABELS } from './healthLabels'
import { SymptomTimeline } from './SymptomTimeline'

export type HealthRecordEditor = { kind: HealthRecordKind; record?: HealthRecord; plan?: HealthPlanLink }

export function HealthRecordDialog({ editor, onClose }: { editor: HealthRecordEditor; onClose: () => void }): React.ReactElement {
  const setState = useApp((s) => s.setState)
  const showToast = useApp((s) => s.showToast)
  const { kind, record, plan } = editor
  const [title, setTitle] = useState(record?.title || '')
  const [date, setDate] = useState(record?.date || localDateKey())
  const [resolvedOn, setResolvedOn] = useState(record?.resolvedOn || '')
  const [notes, setNotes] = useState(record?.notes || '')
  const [sourceFile, setSourceFile] = useState(record?.sourceFile)
  const [coverageType, setCoverageType] = useState(record?.coverageType || 'employee')
  const [busy, setBusy] = useState(false)
  const [importing, setImporting] = useState(false)
  const [error, setError] = useState('')

  const importExam = async (): Promise<void> => {
    setError('')
    setImporting(true)
    try {
      const result = await api.health.importExam()
      if (result) {
        setNotes(result.text)
        setSourceFile(result.name)
      }
    } catch (e) {
      setError(errorText(e))
    } finally {
      setImporting(false)
    }
  }

  const save = async (): Promise<void> => {
    setError('')
    setBusy(true)
    try {
      const input: HealthRecordInput = {
        id: record?.id, kind, title, date, notes, sourceFile, coverageType, resolvedOn: resolvedOn || undefined,
        plan: record?.plan || plan
      }
      const next = await api.health.saveRecord(input)
      setState(next)
      showToast(t('健康记录已保存'), 'success')
      onClose()
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal title={HEALTH_RECORD_LABELS[kind]} width={650} onClose={onClose}
      footer={<><Button variant="secondary" onClick={onClose}>{t('取消')}</Button>
        <Button loading={busy} disabled={!title.trim() || !date || importing} onClick={() => void save()}>{t('保存记录')}</Button></>}>
      <div className="form-stack">
        <div className="form-grid">
          <Field label={t('标题')}><TextInput value={title} onChange={setTitle} maxLength={100} autoFocus /></Field>
          <Field label={kind === 'symptom' ? t('开始日期') : t('日期')}><TextInput type="date" value={date} onChange={setDate}
            max={kind === 'coverage' ? undefined : localDateKey()} /></Field>
        </div>
        {kind === 'symptom' && <Field label={t('结束日期（可选）')}>
          <TextInput type="date" value={resolvedOn} onChange={setResolvedOn} min={date} max={localDateKey()} />
        </Field>}
        {kind === 'coverage' && <Field label={t('医疗保险或保障类型')}>
          <SelectInput value={coverageType} onChange={(value) => setCoverageType(value as typeof coverageType)}>
            {HEALTH_COVERAGE_TYPES.map((type) => <option key={type} value={type}>{HEALTH_COVERAGE_LABELS[type]}</option>)}
          </SelectInput>
        </Field>}
        {kind === 'exam' && <div className="health-controls">
          <Button variant="secondary" icon={<FileUp size={16} />} loading={importing} onClick={() => void importExam()}>{t('导入体检数据')}</Button>
          <span className="muted">{sourceFile || 'TXT / CSV / JSON'}</span>
        </div>}
        <Field label={kind === 'symptom' ? t('开始时的情况') : t('记录内容')}
          hint={kind === 'coverage' ? t('填写适用地区、保障范围、免赔额和报销条款，供已授权的 AI 对话参考。')
            : kind === 'symptom' ? t('记录不适部位、开始时间、持续时长和变化。')
              : t('保存前检查姓名、证件号、地址等标识，可先隐去常见标识。')}>
          <TextArea value={notes} onChange={setNotes} rows={8} maxLength={HEALTH_NOTES_LIMIT} />
        </Field>
        <div className="health-controls">
          <Button size="sm" variant="secondary" disabled={!notes && !title} onClick={() => {
            setNotes(redactHealthText(notes))
            setTitle(redactHealthText(title))
          }}>{t('隐去常见标识')}</Button>
          {(record?.plan || plan) && <span className="muted">{t('已关联计划执行日 {0}', { '0': (record?.plan || plan)!.date })}</span>}
        </div>
        {error && <p className="form-error" role="alert">{error}</p>}
      </div>
    </Modal>
  )
}

export function HealthFollowUps({ state, edit }: { state: PublicState; edit: (editor: HealthRecordEditor) => void }): React.ReactElement | null {
  const pending = pendingHealthPlans(state, localDateKey())
  if (!pending.length) return null
  return (
    <Card title={t('计划待补录')}>
      <ul className="health-follow-ups">
        {pending.slice(0, 12).map(({ planId, date, title, kind }) => (
          <PrivacyScope key={`${planId}:${date}`} scopeId={`health:plan:${planId}:${date}`} setting="hideHealth">
            <li><div>
              <PrivateValue>{({ hidden }) => <strong>{hidden ? (kind === 'visit' ? t('就医处置') : HEALTH_RECORD_LABELS[kind]) : title}</strong>}</PrivateValue>
              <span className="muted">{date}</span><PrivacyEye label={t('关联计划')} />
            </div><Button size="sm" variant="secondary" onClick={() => edit({ kind: kind === 'visit' ? 'symptom' : 'exam', plan: { planId, date } })}>
              {t('添加记录')}
            </Button></li>
          </PrivacyScope>
        ))}
      </ul>
    </Card>
  )
}

export function HealthRecords({ kind, state, edit, ask }: {
  kind: HealthRecordKind; state: PublicState; edit: (editor: HealthRecordEditor) => void;
  ask: (record: HealthRecord) => void
}): React.ReactElement {
  const setState = useApp((s) => s.setState)
  const openModal = useApp((s) => s.openModal)
  const showToast = useApp((s) => s.showToast)
  const [analyzing, setAnalyzing] = useState<string>()
  const records = state.health.records.filter((record) => record.kind === kind).sort((a, b) => b.date.localeCompare(a.date))

  const analyze = async (record: HealthRecord): Promise<void> => {
    const { ai } = state.settings
    if (!ai.hasKey) return openModal({ kind: 'settings', tab: 'ai' })
    if (!ai.consentAt || !ai.dataScope.health || !ai.memory.dataAccess.health.health) {
      showToast(t('请在隐私设置中授权 AI 读取健康数据'), 'info')
      return openModal({ kind: 'settings', tab: 'privacy' })
    }
    setAnalyzing(record.id)
    try {
      setState(await api.health.analyzeExam(record.id))
      showToast(t('体检解读已保存'), 'success')
    } catch (e) {
      showToast(errorText(e), 'error')
    } finally {
      setAnalyzing(undefined)
    }
  }

  const remove = (record: HealthRecord): void => openModal({
    kind: 'confirm',
    title: t('删除健康记录'),
    message: kind === 'symptom' ? t('确认删除这项身体异常及其时间线？') : t('确认删除这条健康记录及其 AI 解读？'),
    onConfirm: () => void api.health.deleteRecord(record.id).then(setState).catch((error) => showToast(errorText(error), 'error'))
  })

  const recordBody = (record: HealthRecord): React.ReactElement => (
    <PrivateRegion hiddenText={kind === 'coverage' ? t('方案内容已隐藏') : t('健康记录已隐藏')} className="health-record-body">
      {kind !== 'symptom' && <p className="muted">{[record.date, record.coverageType && HEALTH_COVERAGE_LABELS[record.coverageType], record.sourceFile]
        .filter(Boolean).join(' · ')}</p>}
      {record.notes && <p className="health-notes">{record.notes}</p>}
      {kind === 'symptom' && <SymptomTimeline record={record} />}
      {record.analysis && <PrivacyScope scopeId={`health:exam-analysis:${record.id}`} setting="hideAiAnalysis">
        <div className="health-analysis">
          <strong>{t('AI 体检解读')}</strong><PrivacyEye label={t('AI 体检解读')} />
          <PrivateRegion hiddenText={t('AI 分析内容已隐藏')}><p className="health-notes">{record.analysis.text}</p></PrivateRegion>
        </div>
      </PrivacyScope>}
    </PrivateRegion>
  )

  return (
    <Card title={HEALTH_RECORD_LABELS[kind]} actions={<Button size="sm" icon={<Plus size={16} />} onClick={() => edit({ kind })}>{t('添加记录')}</Button>}>
      {!records.length && <EmptyState title={t('暂无健康记录')} />}
      <div className="health-records">
        {records.map((record) => (
          <PrivacyScope key={record.id} scopeId={kind === 'coverage' ? coveragePrivacyScope(record.id, 'title') : `health:record:${record.id}`} setting="hideHealth">
            <article className="health-record">
              <header className="health-record-head">
                <div>
                  <PrivateValue>{({ hidden }) => <strong>{hidden ? HEALTH_RECORD_LABELS[kind] : record.title}</strong>}</PrivateValue>
                  <PrivacyEye label={kind === 'coverage' ? t('方案标题') : HEALTH_RECORD_LABELS[kind]} />
                  <AiRecordLock recordKey={'health:' + record.id} />
                </div>
                <div className="health-controls">
                  {kind === 'symptom' && <Button size="sm" variant="soft" icon={<Sparkles size={15} />} onClick={() => ask(record)}>{t('询问 AI')}</Button>}
                  {kind === 'exam' && <Button size="sm" variant="soft" icon={<Sparkles size={15} />} loading={analyzing === record.id}
                    disabled={!record.notes || Boolean(analyzing && analyzing !== record.id)} onClick={() => void analyze(record)}>{t('AI 解读体检')}</Button>}
                  <Button size="sm" variant="secondary" icon={<Pencil size={15} />} onClick={() => edit({ kind, record })}>{t('编辑')}</Button>
                  <Button size="sm" variant="secondary" icon={<Trash2 size={15} />} onClick={() => remove(record)}>{t('删除')}</Button>
                </div>
              </header>
              {kind === 'coverage' ? <PrivacyScope scopeId={coveragePrivacyScope(record.id, 'content')} setting="hideHealth">
                <div className="health-controls health-coverage-content">
                  <span>{t('方案内容')}</span><PrivacyEye label={t('方案内容')} />
                </div>
                {recordBody(record)}
              </PrivacyScope> : recordBody(record)}
            </article>
          </PrivacyScope>
        ))}
      </div>
    </Card>
  )
}
