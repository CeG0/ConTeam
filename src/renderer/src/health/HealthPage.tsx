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
  if (!state) return <div />
  const edit = (next: HealthRecordEditor): void => {
    setTab(next.kind)
    setEditor(next)
  }
  return (
    <div className="health-stack health-page">
      <div className="health-controls">
        <Segmented<HealthTab> value={tab} onChange={setTab} options={[
          { value: 'overview', label: t('总览') },
          ...HEALTH_RECORD_KINDS.map((value) => ({ value, label: HEALTH_RECORD_LABELS[value] })),
          { value: 'chat', label: t('AI 对话') }
        ]} />
      </div>
      {tab === 'overview' && <>
        <HealthOverview state={state} />
        <HealthFollowUps state={state} edit={edit} />
      </>}
      {tab === 'chat' && <AiChat con="health" />}
      {tab !== 'overview' && tab !== 'chat' && <HealthRecords kind={tab} state={state} edit={edit} />}
      {editor && <HealthRecordDialog editor={editor} onClose={() => setEditor(undefined)} />}
    </div>
  )
}
