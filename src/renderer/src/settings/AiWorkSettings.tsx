import React, { useState } from 'react'
import { AI_WORK_PROVIDERS, AI_WORK_PROVIDER_NAMES, type AiWorkConnectionInput, type AiWorkProvider } from '@shared/aiWork'
import { t } from '@shared/i18n'
import { Button, Field, SelectInput, TextInput } from '../components/ui'
import { api, errorText } from '../lib/api'
import { useApp } from '../lib/store'

const EMPTY: AiWorkConnectionInput = { provider: 'codex', name: '', executable: '', workspace: '' }

export function AiWorkSettings(): React.ReactElement {
  const connections = useApp((s) => s.state?.aiWork?.connections)
  const [draft, setDraft] = useState<AiWorkConnectionInput>(EMPTY)
  const [busy, setBusy] = useState<string>()
  const [error, setError] = useState('')
  const selected = connections?.find((row) => row.id === draft.id)
  const cloud = draft.provider === 'workbuddy'
  const script = /\.[cm]?js$/i.test(draft.executable)
  const credential = cloud || ['claude', 'copilot', 'gemini'].includes(draft.provider)

  const patch = <K extends keyof AiWorkConnectionInput>(key: K, value: AiWorkConnectionInput[K]): void =>
    setDraft((previous) => ({ ...previous, [key]: value }))

  const choose = async (key: 'executable' | 'nodeExecutable' | 'workspace'): Promise<void> => {
    try {
      const path = await api.aiWork.choosePath(key === 'workspace' ? 'workspace' : 'executable')
      if (path) patch(key, path)
    } catch (failure) { setError(errorText(failure)) }
  }

  const save = async (test: boolean): Promise<void> => {
    setBusy(test ? 'test' : 'save')
    setError('')
    const store = useApp.getState()
    try {
      const saved = await api.aiWork.saveConnection(draft)
      store.setState(saved)
      const rows = saved.aiWork?.connections || []
      const connection = rows.find((row) => row.id === draft.id) || rows.at(-1)
      if (!connection) return
      setDraft(connection)
      if (test) store.setState(await api.aiWork.testConnection(connection.id))
      store.showToast(test ? t('Agent 派发和续接测试通过') : t('AI 工作连接已保存'), 'success')
    } catch (failure) { setError(errorText(failure)) }
    finally { setBusy(undefined) }
  }

  const remove = async (): Promise<void> => {
    if (!selected) return
    setBusy('remove')
    setError('')
    try {
      useApp.getState().setState(await api.aiWork.removeConnection(selected.id))
      setDraft(EMPTY)
    } catch (failure) { setError(errorText(failure)) }
    finally { setBusy(undefined) }
  }

  return (
    <div className="form-stack">
      <Field label={t('AI 工作连接')}>
        <SelectInput value={draft.id || ''} onChange={(value) => {
          const row = connections?.find((item) => item.id === value)
          setDraft(row || EMPTY)
          setError('')
        }}>
          <option value="">{t('新建连接')}</option>
          {connections?.map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}
        </SelectInput>
      </Field>
      <Field label={t('执行工具')}>
        <SelectInput value={draft.provider} onChange={(value) => setDraft({
          ...EMPTY, id: draft.id, provider: value as AiWorkProvider, name: draft.name
        })}>
          {AI_WORK_PROVIDERS.map((provider) => <option key={provider} value={provider}>{AI_WORK_PROVIDER_NAMES[provider]}</option>)}
        </SelectInput>
      </Field>
      <Field label={t('连接名称')}><TextInput value={draft.name} maxLength={80} onChange={(value) => patch('name', value)} /></Field>
      {cloud ? (
        <Field label={t('WorkBuddy 接口地址')}>
          <TextInput value={draft.endpoint || ''} placeholder="https://www.workbuddy.cn" onChange={(value) => patch('endpoint', value)} />
        </Field>
      ) : <>
        {(['executable', ...(script ? ['nodeExecutable'] as const : []), 'workspace'] as const).map((key) => (
          <Field key={key} label={key === 'workspace' ? t('授权工作目录') : key === 'nodeExecutable' ? t('Node.js 可执行文件') : t('Agent 程序路径')}>
            <div className="ai-tool-row">
              <TextInput value={draft[key] || ''} onChange={(value) => patch(key, value)} />
              <Button size="sm" variant="secondary" onClick={() => void choose(key)}>{t('选择')}</Button>
            </div>
          </Field>
        ))}
        {draft.provider === 'codex' && <label className="checkbox">
          <input type="checkbox" checked={draft.workspaceWrite === true} onChange={(event) => patch('workspaceWrite', event.target.checked)} />
          {t('允许 Codex 写入指定工作目录')}
        </label>}
      </>}
      {credential && <Field label={cloud ? t('WorkBuddy 已授权访问令牌') : t('Agent API 凭据')}>
        <TextInput type="password" value={draft.secret || ''} placeholder={selected?.hasSecret ? t('已保存') : undefined}
          onChange={(value) => setDraft((prior) => ({ ...prior, secret: value, clearSecret: false }))} />
      </Field>}
      {selected?.hasSecret && <label className="checkbox">
        <input type="checkbox" checked={draft.clearSecret === true} onChange={(event) =>
          setDraft((prior) => ({ ...prior, clearSecret: event.target.checked, secret: undefined }))} />
        {t('清除 Agent 凭据')}
      </label>}
      {cloud ? <p className="muted">{t('使用已授权的 WorkBuddy 云端任务接口。应用密钥由授权服务保管。')}</p>
        : <p className="muted">{t('选择已安装并完成认证的工具。测试会发送两条简短消息以验证原会话续接。')}</p>}
      {selected?.verifiedAt && <p className="muted">{t('此连接已通过派发和续接测试')}</p>}
      {error && <p role="alert" className="form-error">{error}</p>}
      <div className="ai-tool-row">
        <Button variant="secondary" disabled={Boolean(busy)} onClick={() => void save(false)}>{t('保存')}</Button>
        <Button loading={busy === 'test'} disabled={Boolean(busy)} onClick={() => void save(true)}>{t('保存并测试 Agent')}</Button>
        {selected && <Button variant="ghost" disabled={Boolean(busy)} onClick={() => void remove()}>{t('移除连接')}</Button>}
      </div>
    </div>
  )
}
