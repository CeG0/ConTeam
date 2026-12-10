import React, { useState } from 'react'
import { t } from '@shared/i18n'
import { HEALTH_RECORD_KINDS, type HealthRecordKind } from '@shared/healthTypes'
import { useApp } from '../lib/store'
import { Segmented } from '../components/ui'
import { AiChat } from '../economy/AiChat'
import { HealthOverview } from './HealthOverview'
import { HealthFollowUps, HealthRecordDialog, HealthRecords, type HealthRecordEditor } from './HealthRecords'
import { HEALTH_RECORD_LABELS } from './healthLabels'
import './health.css'

type HealthTab = 'overview' | 'chat' | HealthRecordKind

export default function HealthPage(): React.ReactElement {
  const state = useApp((s) => s.state)
  const [tab, setTab] = useState<HealthTab>('overview')
  const [editor, setEditor] = useState<HealthRecordEditor>()
  const [chatRecordId, setChatRecordId] = useState<string>()
  if (!state) return <div />
  const edit = (next: HealthRecordEditor): void => {
    setTab(next.kind)
    setEditor(next)
  }
  return (
    <div className="health-stack health-page">
      <div className="health-controls">
        <Segmented<HealthTab> value={tab} onChange={(value) => {
          if (value !== 'chat') setChatRecordId(undefined)
          setTab(value)
        }} options={[
          { value: 'overview', label: t('总览') },
          ...HEALTH_RECORD_KINDS.map((value) => ({ value, label: HEALTH_RECORD_LABELS[value] })),
          { value: 'chat', label: t('AI 对话') }
        ]} />
      </div>
      {tab === 'overview' && <>
        <HealthOverview state={state} />
        <HealthFollowUps state={state} edit={edit} />
      </>}
      {tab === 'chat' && <AiChat key={chatRecordId || 'health'} con="health" healthRecordId={chatRecordId}
        initialPrompt={chatRecordId ? t('请基于所选身体异常，整理发生经过、治疗和当前状况，并列出需要向医护人员确认的问题。') : undefined} />}
      {tab !== 'overview' && tab !== 'chat' && <HealthRecords kind={tab} state={state} edit={edit}
        ask={(record) => {
          setChatRecordId(record.id)
          setTab('chat')
        }} />}
      {editor && <HealthRecordDialog editor={editor} onClose={() => setEditor(undefined)} />}
    </div>
  )
}
