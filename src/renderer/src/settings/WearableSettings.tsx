import React, { useState } from 'react'
import { t } from '@shared/i18n'
import type { WearableSettings as WearableConfig } from '@shared/healthTypes'
import { api, errorText } from '../lib/api'
import { useApp } from '../lib/store'
import { Button, Field, SelectInput, TextInput, Toggle } from '../components/ui'

export function WearableSettings(): React.ReactElement | null {
  const config = useApp((s) => s.state?.settings.wearable)
  const setState = useApp((s) => s.setState)
  const showToast = useApp((s) => s.showToast)
  const [source, setSource] = useState<WearableConfig['source']>(config?.source || 'https')
  const [enabled, setEnabled] = useState<boolean>()
  const [endpoint, setEndpoint] = useState(config?.endpoint || '')
  const [token, setToken] = useState('')
  const [clearToken, setClearToken] = useState(false)
  const [confirmClear, setConfirmClear] = useState(false)
  const [busy, setBusy] = useState(false)
  const [clientId, setClientId] = useState(config?.oura?.clientId || '')
  const [redirectUri, setRedirectUri] = useState(config?.oura?.redirectUri || '')
  const [clientSecret, setClientSecret] = useState('')
  const [callbackMode, setCallbackMode] = useState<'loopback' | 'paste'>()
  const [callbackUrl, setCallbackUrl] = useState('')
  if (!config) return null

  const storeSettings = async (): Promise<void> => {
    const next = await api.health.configureWearable({
      source, endpoint, enabled: enabled ?? config.enabled, token: token || undefined, clearToken,
      oura: source === 'oura' ? { clientId, redirectUri, clientSecret: clientSecret || undefined } : undefined
    })
    setState(next)
    setEndpoint(next.settings.wearable.endpoint)
    setEnabled(undefined)
    setToken('')
    setClientSecret('')
    setCallbackMode(undefined)
    setCallbackUrl('')
    setClearToken(false)
  }
  const save = async (): Promise<void> => {
    setBusy(true)
    try {
      await storeSettings()
      showToast(t('设置已保存'), 'success')
    } catch (e) {
      showToast(errorText(e), 'error')
    } finally {
      setBusy(false)
    }
  }
  const connect = async (): Promise<void> => {
    setBusy(true)
    try {
      await storeSettings()
      setCallbackMode((await api.health.connectOura()).callback)
    } catch (e) {
      showToast(errorText(e), 'error')
    } finally {
      setBusy(false)
    }
  }
  const finish = async (): Promise<void> => {
    setBusy(true)
    try {
      const next = await api.health.finishOura(callbackUrl)
      setState(next)
      setEnabled(undefined)
      setCallbackUrl('')
      setCallbackMode(undefined)
      showToast(t('Oura 已连接'), 'success')
    } catch (e) {
      showToast(errorText(e), 'error')
    } finally {
      setBusy(false)
    }
  }
  const disconnect = async (): Promise<void> => {
    setBusy(true)
    try {
      const result = await api.health.disconnectOura()
      setState(result.state)
      setEnabled(undefined)
      setCallbackMode(undefined)
      setCallbackUrl('')
      showToast(result.revoked ? t('Oura 已断开') : t('本机已断开，请在 Oura 账户中撤销授权'), result.revoked ? 'success' : 'info')
    } catch (e) {
      showToast(errorText(e), 'error')
    } finally {
      setBusy(false)
    }
  }
  const remove = async (): Promise<void> => {
    setBusy(true)
    try {
      setState(await api.health.clearDeviceData())
      setEnabled(undefined)
      setToken('')
      setClearToken(false)
      setClientSecret('')
      setCallbackMode(undefined)
      setCallbackUrl('')
      setConfirmClear(false)
      showToast(t('设备数据已清除'), 'success')
    } catch (e) {
      showToast(errorText(e), 'error')
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="settings-section">
      <div className="settings-block">
        <div className="settings-row">
          <div><strong>{t('可穿戴数据同步')}</strong><p>{t('启用后定时读取当天和前一天的数据，也可以在健康总览按日同步。')}</p></div>
          <Toggle ariaLabel={t('可穿戴数据同步')} checked={enabled ?? config.enabled} onChange={setEnabled} />
        </div>
        <Field label={t('同步来源')}>
          <SelectInput value={source} onChange={(value) => setSource(value as WearableConfig['source'])}>
            <option value="https">{t('自定义 HTTPS 服务')}</option>
            <option value="oura">{t('Oura 直连')}</option>
          </SelectInput>
        </Field>
        {source === 'https' ? <>
          <Field label={t('HTTPS 健康服务地址')} hint={t('填写兼容 /api/v1/health/daily 的服务地址。')}>
            <TextInput value={endpoint} onChange={setEndpoint} placeholder="https://health.example.com" maxLength={500} />
          </Field>
          <Field label={t('健康服务访问令牌（可选）')} hint={t('服务需要认证时填写访问令牌，令牌在本机加密保存。')}>
            <TextInput type="password" value={token} onChange={(value) => { setToken(value); setClearToken(false) }}
              placeholder={config.hasToken ? '••••' : undefined} maxLength={2048} />
          </Field>
          {config.hasToken && <Button size="sm" variant="secondary" onClick={() => { setClearToken(!clearToken); setToken('') }}>
            {clearToken ? t('撤销清除令牌') : t('清除已保存的访问令牌')}
          </Button>}
        </> : <>
          <p className="form-tip">{t('使用自己在 Oura 注册的应用。ConTeam 在本机完成授权和数据同步。')}</p>
          <Field label={t('Oura 应用标识')}><TextInput value={clientId} onChange={setClientId} maxLength={128} /></Field>
          <Field label={t('Oura 应用密钥')}><TextInput type="password" value={clientSecret} onChange={setClientSecret}
            placeholder={config.oura?.hasSecret ? '••••' : undefined} maxLength={512} /></Field>
          <Field label={t('已注册的 Oura 回调地址')} hint={t('填写在 Oura 注册的完整 HTTPS 地址或 127.0.0.1 本机回调。')}>
            <TextInput value={redirectUri} onChange={setRedirectUri} placeholder="http://127.0.0.1:49147/oura" maxLength={500} />
          </Field>
          <div><strong>{config.oura?.connected ? t('Oura 已连接') : t('Oura 未连接')}</strong></div>
          {callbackMode === 'loopback' && !config.oura?.connected && <p className="form-tip">{t('请在浏览器完成 Oura 授权，再返回 ConTeam。')}</p>}
          {callbackMode === 'paste' && <Field label={t('授权后的完整回调地址')} hint={t('在浏览器授权后，将地址栏里的回调地址粘贴到这里。')}>
            <TextInput type="password" value={callbackUrl} onChange={setCallbackUrl} maxLength={4000} />
          </Field>}
          <div>
            <Button variant="secondary" disabled={busy || !clientId || !redirectUri || (!config.oura?.hasSecret && !clientSecret)} onClick={() => void connect()}>{t('在浏览器连接 Oura')}</Button>{' '}
            {callbackMode === 'paste' && <Button disabled={busy || !callbackUrl} onClick={() => void finish()}>{t('完成 Oura 授权')}</Button>}{' '}
            {config.oura?.connected && <Button variant="secondary" disabled={busy} onClick={() => void disconnect()}>{t('断开 Oura')}</Button>}
          </div>
        </>}
        <div><Button loading={busy} onClick={() => void save()}>{t('保存设置')}</Button></div>
      </div>
      <div className="settings-block">
        <h3>{t('设备数据')}</h3>
        {confirmClear ? <div className="form-stack">
          <p>{t('确认关闭同步、清除访问令牌和设备读数？手动记录会保留。')}</p>
          <div><Button variant="secondary" onClick={() => setConfirmClear(false)}>{t('取消')}</Button>{' '}
            <Button loading={busy} onClick={() => void remove()}>{t('确认清除')}</Button></div>
        </div> : <Button variant="secondary" disabled={busy} onClick={() => setConfirmClear(true)}>{t('清除设备数据')}</Button>}
      </div>
    </div>
  )
}
