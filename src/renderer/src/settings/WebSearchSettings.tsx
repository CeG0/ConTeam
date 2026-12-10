import React, { useEffect, useState } from 'react'
import { searchConnectionKey, type WebSearchProtocol, type WebSearchUpdate } from '@shared/aiContracts'
import { t } from '@shared/i18n'
import type { PublicAiSettings } from '@shared/types'
import { api, errorText } from '../lib/api'
import { useApp } from '../lib/store'
import { Button, TextInput } from '../components/ui'

function initial(protocol: WebSearchProtocol, ai: PublicAiSettings): WebSearchUpdate {
  const root = ai.baseUrl.trim().replace(/\/+$/, '').replace(/\/chat\/completions$/, '')
  const paths = {
    glm: root + '/chat/completions',
    responses: /\/v\d+$/.test(root) ? root + '/responses' : root + '/v1/responses',
    'zhipu-search': 'https://open.bigmodel.cn/api/paas/v4/web_search',
    'json-search': ''
  }
  const endpoint = paths[protocol]
  let useChatKey = false
  try { useChatKey = new URL(endpoint).origin === new URL(ai.baseUrl).origin } catch { /* Address not configured. */ }
  return { protocol, endpoint, useChatKey, defaultOn: false }
}

export function WebSearchSettings(): React.ReactElement | null {
  const ai = useApp((s) => s.state?.settings.ai)
  const key = ai ? searchConnectionKey(ai) : ''
  if (!ai) return null
  return <WebSearchForm key={key} ai={ai} />
}

function WebSearchForm({ ai }: { ai: PublicAiSettings }): React.ReactElement {
  const setState = useApp((s) => s.setState)
  const showToast = useApp((s) => s.showToast)
  const profile = ai.webSearch
  const [config, setConfig] = useState<WebSearchUpdate>(() => profile || initial(ai.baseUrl.includes('bigmodel.cn') ? 'glm' : 'responses', ai))
  const [busy, setBusy] = useState(false)
  const verifiedAt = profile?.verifiedAt
  useEffect(() => {
    if (profile) setConfig(profile)
  }, [verifiedAt])

  const patch = <Key extends keyof WebSearchUpdate>(name: Key, value: WebSearchUpdate[Key]): void => {
    setConfig((previous) => ({ ...previous, [name]: value }))
  }
  const save = async (test: boolean): Promise<void> => {
    setBusy(true)
    try {
      let result = await api.ai.saveWebSearch(config)
      setState(result)
      if (result.settings.ai.webSearch) setConfig(result.settings.ai.webSearch)
      if (test) {
        result = await api.ai.testWebSearch()
        setState(result)
      }
      showToast(test ? t('联网搜索测试通过') : t('联网搜索设置已保存'), 'success')
    } catch (error) {
      showToast(errorText(error), 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="settings-block">
      <h3>{t('联网搜索')}</h3>
      <p className="field-hint">{t('开启后每轮使用选定的搜索接口。启用对话历史时，近期用户问题可用于整理公开检索词。')}</p>
      <div className="form-grid">
        <label className="field">
          <span>{t('搜索接口协议')}</span>
          <select value={config.protocol} onChange={(event) => setConfig(initial(event.target.value as WebSearchProtocol, ai))}>
            <option value="glm">{t('GLM 原生联网搜索')}</option>
            <option value="responses">OpenAI Responses</option>
            <option value="zhipu-search">{t('智谱独立搜索 API')}</option>
            <option value="json-search">{t('自定义 JSON 搜索 API')}</option>
          </select>
        </label>
        <label className="field">
          <span>{t('搜索接口地址')}</span>
          <TextInput value={config.endpoint} onChange={(value) => patch('endpoint', value)} />
        </label>
        {config.protocol === 'glm' || config.protocol === 'responses' ? (
          <label className="field">
            <span>{t('搜索模型')}</span>
            <TextInput value={config.model || ''} placeholder={ai.model} onChange={(value) => patch('model', value)} />
          </label>
        ) : null}
        {config.protocol === 'glm' || config.protocol === 'zhipu-search' ? (
          <label className="field">
            <span>{t('搜索引擎')}</span>
            <TextInput value={config.engine || ''} placeholder="search_std" onChange={(value) => patch('engine', value)} />
          </label>
        ) : null}
        {config.protocol === 'json-search' ? (
          <>
            <label className="field">
              <span>{t('搜索请求方法')}</span>
              <select value={config.method || 'POST'} onChange={(event) => patch('method', event.target.value === 'GET' ? 'GET' : 'POST')}>
                <option value="POST">POST</option>
                <option value="GET">GET</option>
              </select>
            </label>
            {([
              ['queryField', t('请求查询字段'), 'query'],
              ['authHeader', t('凭据请求头'), 'Authorization'],
              ['authPrefix', t('凭据前缀'), 'Bearer'],
              ['resultsPath', t('结果数组路径'), 'results'],
              ['titleField', t('标题字段'), 'title'],
              ['urlField', t('链接字段'), 'url'],
              ['snippetField', t('摘要字段'), 'snippet']
            ] as const).map(([name, label, placeholder]) => (
              <label className="field" key={name}>
                <span>{label}</span>
                <TextInput value={config[name] ?? (name === 'authPrefix' ? 'Bearer' : '')}
                  placeholder={name === 'authPrefix' ? undefined : placeholder} onChange={(value) => patch(name, value)} />
              </label>
            ))}
          </>
        ) : null}
        <label className="checkbox">
          <input type="checkbox" checked={config.useChatKey} onChange={(event) => patch('useChatKey', event.target.checked)} />
          {t('复用同站点的聊天 API Key')}
        </label>
        {config.useChatKey ? null : (
          <label className="field">
            <span>{t('搜索 API Key')}</span>
            <TextInput type="password" value={config.apiKey || ''}
              placeholder={profile?.hasKey ? t('已保存') : undefined} onChange={(value) => patch('apiKey', value)} />
          </label>
        )}
        <label className="checkbox">
          <input type="checkbox" checked={config.defaultOn} onChange={(event) => patch('defaultOn', event.target.checked)} />
          {t('默认每轮联网搜索')}
        </label>
      </div>
      <div className="ai-tool-row">
        <Button disabled={busy || !config.endpoint.trim()} onClick={() => void save(false)}>{t('保存')}</Button>
        <Button loading={busy} disabled={!config.endpoint.trim()} onClick={() => void save(true)}>{t('保存并测试搜索')}</Button>
        <span className="muted">{verifiedAt ? t('联网搜索测试通过') : t('配置测试成功后启用对话快捷开关')}</span>
      </div>
    </div>
  )
}
