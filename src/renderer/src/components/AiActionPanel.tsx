import React, { useState } from 'react'
import { Lock, LockOpen } from 'lucide-react'
import { t } from '@shared/i18n'
import type { ConKind } from '@shared/types'
import { api, errorText } from '../lib/api'
import { useApp } from '../lib/store'
import { Button } from './ui'
import { PrivacyEye, PrivacyScope, PrivateRegion } from './Privacy'

export function AiRecordLock({ recordKey }: { recordKey: string }): React.ReactElement {
  const locked = useApp((s) => Boolean(s.state?.aiLocks?.includes(recordKey)))
  const [busy, setBusy] = useState(false)
  const label = locked ? t('解锁 AI 写入') : t('锁定 AI 写入')
  const toggle = async (): Promise<void> => {
    setBusy(true)
    try {
      const next = await api.ai.setRecordLock(recordKey, !locked)
      const current = useApp.getState()
      if (!current.auth?.locked) current.setState(next)
    } catch (error) {
      useApp.getState().showToast(errorText(error), 'error')
    } finally {
      setBusy(false)
    }
  }
  return (
    <button type="button" className="icon-btn ai-record-lock" aria-pressed={locked} aria-label={label} title={label}
      disabled={busy} onClick={() => void toggle()}>
      {locked ? <Lock size={15} /> : <LockOpen size={15} />}
    </button>
  )
}

function actionStatus(status: string): string {
  if (status === 'done') return t('已执行')
  if (status === 'rejected') return t('已拒绝')
  if (status === 'invalid') return t('已失效')
  return t('待确认')
}

export function AiActionPanel({ con }: { con?: ConKind }): React.ReactElement | null {
  const proposals = useApp((s) => s.state?.aiActions)
  const [busy, setBusy] = useState<string>()
  const rows = (proposals || []).filter((item) => !con || item.con === con)
  const pending = rows.filter((item) => item.status === 'pending')
  const recent = rows.filter((item) => item.status !== 'pending').slice(-5).reverse()
  if (!rows.length) return null
  const resolve = async (id: string, approved: boolean): Promise<void> => {
    setBusy(id)
    try {
      const result = await api.ai.resolveAction(id, approved)
      const current = useApp.getState()
      if (!current.auth?.locked) current.setState(result)
    } catch (error) {
      useApp.getState().showToast(errorText(error), 'error')
    } finally {
      setBusy(undefined)
    }
  }
  return (
    <details className="ai-action-panel" open={pending.length ? true : undefined}>
      <summary>{t('AI 操作审批')}{pending.length ? ' · ' + t('{0} 项待确认', { '0': pending.length }) : ''}</summary>
      <div className="ai-action-list">
        {[...pending, ...recent].map((item) => (
          <PrivacyScope key={item.id} scopeId={'ai-action:' + item.id}
            setting={item.action.startsWith('health.') ? 'hideHealth' : item.action.startsWith('plan.') ? 'hidePlans' : 'hideAiChat'}>
            <article className="ai-action-row">
              <div className="ai-tool-row">
                <strong>{item.title}</strong>
                <span>{actionStatus(item.status)}</span>
                <PrivacyEye label={t('操作详情')} />
              </div>
              <PrivateRegion hiddenText={t('操作详情已隐藏')}>
                {item.status === 'pending' ? (
                  <div className="ai-action-values">
                    {item.before ? (
                      <details><summary>{t('修改前')}</summary><pre>{item.before}</pre></details>
                    ) : null}
                    <div><span>{t('拟执行内容')}</span><pre>{JSON.stringify(item.args, null, 2)}</pre></div>
                  </div>
                ) : <p>{item.outcome}</p>}
                {item.status === 'pending' ? (
                  <div className="ai-tool-row">
                    <Button size="sm" disabled={Boolean(busy)} onClick={() => void resolve(item.id, true)}>{t('确认执行')}</Button>
                    <Button size="sm" variant="secondary" disabled={Boolean(busy)} onClick={() => void resolve(item.id, false)}>{t('拒绝')}</Button>
                  </div>
                ) : null}
              </PrivateRegion>
            </article>
          </PrivacyScope>
        ))}
      </div>
    </details>
  )
}

export function DirectPlanActionsSetting(): React.ReactElement {
  const enabled = useApp((s) => s.state?.settings.ai.directPlanActions === true)
  const [busy, setBusy] = useState(false)
  const save = async (value: boolean): Promise<void> => {
    setBusy(true)
    try {
      const next = await api.ai.saveConfig({ directPlanActions: value })
      const current = useApp.getState()
      if (!current.auth?.locked) current.setState(next)
    } catch (error) {
      useApp.getState().showToast(errorText(error), 'error')
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="settings-block">
      <h3>{t('AI 业务操作')}</h3>
      <label className="checkbox">
        <input type="checkbox" checked={enabled} disabled={busy} onChange={(event) => void save(event.target.checked)} />
        {t('允许直接执行明确请求的七种现有计划指令')}
      </label>
      <p className="muted">{t('其他写入和导出须在操作审批中确认。行级锁禁止 AI 写入，手动操作仍可使用。')}</p>
      <AiActionPanel />
    </div>
  )
}
