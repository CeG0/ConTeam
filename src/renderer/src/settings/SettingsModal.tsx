import { petName, petSettingText } from '@shared/petChat'
import { APP_VERSION } from '@shared/version'
import type { AiPreviewResult } from '@shared/api'
import { t } from "@shared/i18n"
import { CON_KINDS, CON_LABELS } from '@shared/memory'
import { MemorySettings } from './MemorySettings'
import { PetMotionSettings } from './PetMotionSettings'
import { PetEdgeSettings } from './PetEdgeSettings'
import { WearableSettings } from './WearableSettings'
import { WebSearchSettings } from './WebSearchSettings'
import { AiWorkSettings } from './AiWorkSettings'
import { DirectPlanActionsSetting } from '../components/AiActionPanel'
import { LANGUAGES, type AppLanguage } from '@shared/i18n'
import React, { useEffect, useState, useRef } from 'react'
import {
  Bell,
  Cat,
  Watch,
  Coins,
  Database,
  Info,
  LogOut,
  RefreshCw,
  Save,
  ShieldCheck,
  Sparkles,
  UserRound
} from 'lucide-react'
import type {
  AiDataScope,
  AiDiagnostic,
  BackupEntry,
  ConKind,
  CurrencyCode,
  SettingsUpdate
} from '@shared/types'
import { api, errorText } from '../lib/api'
import { useApp, type SettingsTab } from '../lib/store'
import {
  AI_MODEL_PRESETS,
  AI_PROVIDERS,
  BUILTIN_PETS,
  DISPLAY_CURRENCIES,
  PET_SIZES
} from '../lib/constants'
import { formatDateTime } from '../lib/format'
import {
  Badge,
  Button,
  Field,
  Modal,
  Segmented,
  SelectInput,
  TextInput,
  TextArea,
  Toggle
} from '../components/ui'
import { Mascot } from '../components/Mascot'

const TABS: Array<{ id: SettingsTab; label: string; icon: React.ReactNode }> = [
  { id: 'language', get label() { return t("语言与地区") }, icon: <Info size={16} /> },
  { id: 'account', get label() { return t("账户") }, icon: <UserRound size={16} /> },
  { id: 'ai', get label() { return t("AI 接口") }, icon: <Sparkles size={16} /> },
  { id: 'ai-work', get label() { return t('AI 工作') }, icon: <Sparkles size={16} /> },
  { id: 'privacy', get label() { return t("隐私与数据") }, icon: <ShieldCheck size={16} /> },
  { id: 'currency', get label() { return t("货币与汇率") }, icon: <Coins size={16} /> },
  { id: 'pet', get label() { return t("桌宠") }, icon: <Cat size={16} /> },
  { id: 'wearable', get label() { return t('可穿戴同步') }, icon: <Watch size={16} /> },
  { id: 'reminders', get label() { return t("提醒") }, icon: <Bell size={16} /> },
  { id: 'data', get label() { return t("数据") }, icon: <Database size={16} /> },
  { id: 'about', get label() { return t("关于") }, icon: <Info size={16} /> }
]

export function SettingsModal({
  initialTab,
  onClose
}: {
  initialTab?: SettingsTab
  onClose: () => void
}): React.ReactElement {
  const state = useApp((store) => store.state)
  const setState = useApp((store) => store.setState)
  const showToast = useApp((store) => store.showToast)
  const setAuth = useApp((store) => store.setAuth)
  const [tab, setTab] = useState<SettingsTab>(initialTab || 'ai')

  if (!state) return <div />

  const patch = async (
    update: SettingsUpdate,
    message = t("设置已保存")
  ): Promise<boolean> => {
    try {
      const next = await api.state.updateSettings(update)
      setState(next)
      showToast(message, 'success')
      return true
    } catch (error) {
      showToast(errorText(error), 'error')
      return false
    }
  }

  return (
    <Modal
      title={t("设置")}
      subtitle={t("账户、AI、隐私、币种、桌宠与提醒")}
      width={860}
      onClose={onClose}
      className="settings-modal"
    >
      <div className="settings-layout">
        <nav className="settings-tabs">
          {TABS.map((item) => (
            <button
              key={item.id}
              type="button"
              className={tab === item.id ? 'active' : ''}
              onClick={() => setTab(item.id)}
            >
              {item.icon}
              <span>{item.label}</span>
            </button>
          ))}
        </nav>
        <div className="settings-content">
          {tab === 'language' ? (
            <section className="form-stack">
              <h3>{t("软件语言")}</h3>
              <Field label={t("界面语言")} hint={t("切换后立即生效，并在下次启动时保留。日期格式采用所选地区。")}>
                <SelectInput value={state.settings.language} onChange={(value) => { void patch({ language: value as AppLanguage }, t("语言已更新")) }}>
                  {LANGUAGES.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
                </SelectInput>
              </Field>
              <p className="form-tip">{t("界面、提示、托盘与桌宠菜单、图表及新生成的 PDF 使用所选语言。你填写的数据和历史对话保留原文。")}</p>
            </section>
          ) : null}
          {tab === 'account' ? (
            <AccountTab
              username={state.username}
              onLogout={async () => {
                await api.auth.logout()
                setState(null)
                setAuth({
                  hasAccount: true,
                  loggedIn: false,
                  locked: false,
                  username: state.username
                })
                onClose()
                showToast(t("已退出登录"), 'info')
              }}
              showToast={showToast}
            />
          ) : null}
          {tab === 'ai' ? <AiTab /> : null}
          {tab === 'ai-work' ? <AiWorkSettings /> : null}
          {tab === 'privacy' ? (
            <PrivacyTab patch={patch} showToast={showToast} />
          ) : null}
          {tab === 'currency' ? <CurrencyTab patch={patch} /> : null}
          {tab === 'pet' ? <PetTab showToast={showToast} /> : null}
          {tab === 'wearable' ? <WearableSettings /> : null}
          {tab === 'reminders' ? (
            <RemindersTab patch={patch} showToast={showToast} />
          ) : null}
          {tab === 'data' ? (
            <DataTab
              setState={setState}
              showToast={showToast}
              onClose={onClose}
            />
          ) : null}
          {tab === 'about' ? <AboutTab /> : null}
        </div>
      </div>
    </Modal>
  )
}

function AccountTab({
  username,
  onLogout,
  showToast
}: {
  username: string
  onLogout: () => Promise<void>
  showToast: (text: string, tone?: 'info' | 'success' | 'error') => void
}): React.ReactElement {
  const [oldPassword, setOldPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [busy, setBusy] = useState(false)
  const [securityPassword, setSecurityPassword] = useState('')
  const [question, setQuestion] = useState('')
  const [answer, setAnswer] = useState('')
  const [securityBusy, setSecurityBusy] = useState(false)

  const changePassword = async (): Promise<void> => {
    if (newPassword.length < 8) return showToast(t("新密码至少 8 位"), 'error')
    if (newPassword !== confirm)
      return showToast(t("两次输入的新密码不一致"), 'error')
    setBusy(true)
    try {
      const result = await api.auth.changePassword({
        username,
        oldPassword,
        newPassword
      })
      if (!result.ok) return showToast(result.error || t("修改失败"), 'error')
      showToast(t("密码已修改"), 'success')
      setOldPassword('')
      setNewPassword('')
      setConfirm('')
    } catch (error) {
      showToast(errorText(error), 'error')
    } finally {
      setBusy(false)
    }
  }

  const updateSecurity = async (): Promise<void> => {
    if (!question.trim() || !answer.trim())
      return showToast(t("请填写密保问题和答案"), 'error')
    setSecurityBusy(true)
    try {
      const result = await api.auth.updateSecurity({
        password: securityPassword,
        securityQuestion: question.trim(),
        securityAnswer: answer.trim()
      })
      if (!result.ok) return showToast(result.error || t("更新失败"), 'error')
      showToast(t("密保问题已更新"), 'success')
      setSecurityPassword('')
      setQuestion('')
      setAnswer('')
    } catch (error) {
      showToast(errorText(error), 'error')
    } finally {
      setSecurityBusy(false)
    }
  }

  return (
    <div className="settings-section">
      <div className="settings-block">
        <h3>{t("本地账户")}</h3>
        <p className="muted">
          {t("当前用户：")}{username}{t("。账户仅保存在本机，密码使用 scrypt 加盐哈希。")}</p>
        <Button
          variant="secondary"
          icon={<LogOut size={15} />}
          onClick={() => void onLogout()}
        >
          {t("退出登录")}</Button>
      </div>

      <div className="settings-block">
        <h3>{t("修改密码")}</h3>
        <div className="form-grid">
          <Field label={t("旧密码")}>
            <TextInput
              value={oldPassword}
              onChange={setOldPassword}
              type="password"
            />
          </Field>
          <Field label={t("新密码")}>
            <TextInput
              value={newPassword}
              onChange={setNewPassword}
              type="password"
              placeholder={t("至少 8 位")}
            />
          </Field>
          <Field label={t("确认新密码")}>
            <TextInput value={confirm} onChange={setConfirm} type="password" />
          </Field>
        </div>
        <Button loading={busy} onClick={() => void changePassword()}>
          {t("保存新密码")}</Button>
      </div>

      <div className="settings-block">
        <h3>{t("密保问题")}</h3>
        <p className="muted">
          {t("更新密保前需要验证当前密码。密保答案同样只保存哈希。")}</p>
        <div className="form-grid">
          <Field label={t("当前密码")}>
            <TextInput
              value={securityPassword}
              onChange={setSecurityPassword}
              type="password"
            />
          </Field>
          <Field label={t("密保问题")}>
            <TextInput
              value={question}
              onChange={setQuestion}
              placeholder={t("例如：我的第一只宠物叫什么？")}
            />
          </Field>
          <Field label={t("密保答案")}>
            <TextInput value={answer} onChange={setAnswer} />
          </Field>
        </div>
        <Button loading={securityBusy} onClick={() => void updateSecurity()}>
          {t("更新密保")}</Button>
      </div>
    </div>
  )
}

function detectProvider(baseUrl: string): string {
  const normalized = baseUrl.trim().replace(/\/+$/, '')
  const found = AI_PROVIDERS.find(
    (item) =>
      item.id !== 'custom' &&
      item.baseUrl &&
      item.baseUrl.replace(/\/+$/, '') === normalized
  )
  return found?.id || 'custom'
}

function AiTab(): React.ReactElement {
  const state = useApp((store) => store.state)
  const setState = useApp((store) => store.setState)
  const showToast = useApp((store) => store.showToast)
  const [baseUrl, setBaseUrl] = useState(state?.settings.ai.baseUrl || '')
  const [model, setModel] = useState(state?.settings.ai.model || '')
  const [temperature, setTemperature] = useState(
    String(state?.settings.ai.temperature ?? 0.4)
  )
  const [autoDaily, setAutoDaily] = useState(
    state?.settings.ai.autoDaily ?? true
  )
  const [thinkingMode, setThinkingMode] = useState<'auto' | 'disabled'>(
    state?.settings.ai.thinkingMode || 'disabled'
  )
  const [apiKey, setApiKey] = useState('')
  const [busy, setBusy] = useState(false)
  const [testing, setTesting] = useState(false)
  const [modelsBusy, setModelsBusy] = useState(false)
  const [modelOptions, setModelOptions] = useState<string[]>([])
  const [modelNote, setModelNote] = useState('')
  const [diagnostics, setDiagnostics] = useState<AiDiagnostic[]>([])
  const [diagnosticsBusy, setDiagnosticsBusy] = useState(false)
  const [testResult, setTestResult] = useState<
    import('@shared/types').AiTestResult | null
  >(null)

  const loadDiagnostics = async (): Promise<void> => {
    setDiagnosticsBusy(true)
    try {
      setDiagnostics(await api.ai.diagnostics())
    } catch {
      // Diagnostics are optional; ignore load failures.
    } finally {
      setDiagnosticsBusy(false)
    }
  }

  useEffect(() => {
    void loadDiagnostics()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  if (!state) return <div />

  const providerId = detectProvider(baseUrl)
  const provider = AI_PROVIDERS.find((item) => item.id === providerId)

  const persistForm = async (): Promise<void> => {
    const next = await api.ai.saveConfig({
      baseUrl: baseUrl.trim(),
      model: model.trim(),
      temperature: Number(temperature),
      autoDaily,
      thinkingMode,
      apiKey: apiKey.trim() || undefined
    })
    setState(next)
    setApiKey('')
  }

  const save = async (extra?: { clearKey?: boolean }): Promise<void> => {
    setBusy(true)
    try {
      if (extra?.clearKey) {
        const next = await api.ai.saveConfig({ clearKey: true })
        setState(next)
        showToast(t("API Key 已清除"), 'success')
      } else {
        await persistForm()
        showToast(t("AI 设置已保存"), 'success')
      }
    } catch (error) {
      showToast(errorText(error), 'error')
    } finally {
      setBusy(false)
    }
  }

  const test = async (): Promise<void> => {
    setTesting(true)
    setTestResult(null)
    try {
      // Persist the current form values first so "test" reflects what the user sees.
      await persistForm()
      const result = await api.ai.test()
      setTestResult(result)
      if (result.models?.length) {
        setModelOptions(result.models)
        setModelNote(result.message)
      }
      await loadDiagnostics()
      showToast(result.message, result.ok ? 'success' : 'error')
    } catch (error) {
      showToast(errorText(error), 'error')
    } finally {
      setTesting(false)
    }
  }

  const fetchModels = async (): Promise<void> => {
    setModelsBusy(true)
    setModelNote('')
    try {
      await persistForm()
      const result = await api.ai.listModels()
      if (!result.ok) {
        setModelNote(result.message)
        showToast(result.message, 'error')
        return
      }
      setModelOptions(result.models)
      setModelNote(
        `${result.message}${result.baseUrlUsed ? t(" · 实际地址 {0}", {"0": result.baseUrlUsed}) : ''}`
      )
      if (!model.trim() && result.models[0]) setModel(result.models[0])
      await loadDiagnostics()
      showToast(t("已获取 {0} 个模型", {"0": result.models.length}), 'success')
    } catch (error) {
      showToast(errorText(error), 'error')
    } finally {
      setModelsBusy(false)
    }
  }

  return (
    <div className="settings-section">
      <div className="settings-block">
        <h3>{t("OpenAI 兼容接口")}</h3>
        <p className="muted">
          {t("支持智谱 GLM、DeepSeek、OpenAI、通义、Moonshot、本地 Ollama 等。智谱请使用")}<code>https://open.bigmodel.cn/api/paas/v4</code>{t("，不要额外添加")}{' '}
          <code>/v1</code>。
        </p>
        <Field label={t("服务商预设")} hint={provider?.hint}>
          <SelectInput
            value={providerId}
            onChange={(value) => {
              const next = AI_PROVIDERS.find((item) => item.id === value)
              setModelOptions([])
              setModelNote('')
              if (next?.id === 'custom') {
                setBaseUrl('')
              } else if (next?.baseUrl) {
                setBaseUrl(next.baseUrl)
              }
            }}
          >
            {AI_PROVIDERS.map((item) => (
              <option key={item.id} value={item.id}>
                {item.label}
              </option>
            ))}
          </SelectInput>
        </Field>
        <Field label="Base URL">
          <TextInput
            value={baseUrl}
            onChange={(value) => {
              setBaseUrl(value)
              setModelOptions([])
              setModelNote('')
            }}
            placeholder="https://open.bigmodel.cn/api/paas/v4"
          />
        </Field>
        <Field
          label={t("模型")}
          hint={t("可手动输入；也可先测试连接，再获取服务端模型列表选择。")}
        >
          <TextInput
            value={model}
            onChange={setModel}
            placeholder="glm-4.7-flash"
          />
        </Field>
        <div className="preset-row">
          <Button
            size="sm"
            variant="soft"
            icon={<RefreshCw size={14} />}
            loading={modelsBusy}
            onClick={() => void fetchModels()}
          >
            {t("获取模型列表")}</Button>
          {modelOptions.slice(0, 12).map((id) => (
            <button key={id} type="button" onClick={() => setModel(id)}>
              {id}
            </button>
          ))}
        </div>
        {modelOptions.length ? (
          <Field
            label={t("从获取的列表选择")}
            hint={t("共 {0} 个；服务端未列出的模型仍可在上方手动输入。", {"0": modelOptions.length})}
          >
            <SelectInput
              value={modelOptions.includes(model) ? model : ''}
              onChange={(value) => {
                if (value) setModel(value)
              }}
            >
              <option value="">{t("请选择模型")}</option>
              {modelOptions.map((id) => (
                <option key={id} value={id}>
                  {id}
                </option>
              ))}
            </SelectInput>
          </Field>
        ) : null}
        {modelNote ? <p className="form-tip">{modelNote}</p> : null}
        <div className="preset-row">
          {AI_MODEL_PRESETS.map((preset) => (
            <button
              key={preset.value}
              type="button"
              onClick={() => setModel(preset.value)}
            >
              {preset.label}
            </button>
          ))}
        </div>
        <Field
          label={t("思考模式")}
          hint={t("仅对智谱 GLM-4.5/4.6/4.7 生效。关闭可避免思考内容占满 max_tokens、正文为空或只输出一个字；仍可在需要时切回服务商默认。")}
        >
          <SelectInput
            value={thinkingMode}
            onChange={(value) => setThinkingMode(value as 'auto' | 'disabled')}
          >
            <option value="disabled">{t("关闭（推荐，保证返回正文）")}</option>
            <option value="auto">
              {t("服务商默认（可能更慢/更贵，正文可能被截断）")}</option>
          </SelectInput>
        </Field>
        <div className="form-grid">
          <Field label={t("温度（0–2）")}>
            <TextInput
              value={temperature}
              onChange={setTemperature}
              type="number"
              min={0}
              max={2}
              step={0.1}
            />
          </Field>
          <Field label={t("每日自动分析")}>
            <Toggle
              checked={autoDaily}
              onChange={setAutoDaily}
              label={autoDaily ? t("开启") : t("关闭")}
            />
          </Field>
        </div>
        <Field
          label="API Key"
          hint={
            state.settings.ai.hasKey
              ? t("已保存 {0}；留空则不修改。", {"0": state.settings.ai.apiKeyMask || t("密钥")})
              : t("保存时使用 Windows DPAPI（safeStorage）加密，渲染层不可见。")
          }
        >
          <TextInput
            value={apiKey}
            onChange={setApiKey}
            type="password"
            placeholder={
              state.settings.ai.hasKey ? t("已保存，输入新 Key 可替换") : 'sk-…'
            }
          />
        </Field>
        <div className="button-row">
          <Button
            icon={<Save size={15} />}
            loading={busy}
            onClick={() => void save()}
          >
            {t("保存设置")}</Button>
          <Button
            variant="secondary"
            loading={testing}
            onClick={() => void test()}
          >
            {t("测试连接")}</Button>
          {state.settings.ai.hasKey ? (
            <Button
              variant="ghost"
              onClick={() => void save({ clearKey: true })}
            >
              {t("清除密钥")}</Button>
          ) : null}
        </div>
        {testResult ? (
          <div className={`test-result ${testResult.ok ? 'ok' : 'fail'}`}>
            <strong>{testResult.ok ? t("连接成功") : t("连接失败")}</strong>
            <span>{testResult.message}</span>
            {testResult.baseUrlUsed ? (
              <span>{t("实际地址：")}{testResult.baseUrlUsed}</span>
            ) : null}
            {testResult.modelVerified ? <span>{t("当前模型已验证")}</span> : null}
            {testResult.models?.length ? (
              <div className="preset-row">
                {testResult.models.slice(0, 12).map((id) => (
                  <button key={id} type="button" onClick={() => setModel(id)}>
                    {id}
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}
        <div className="ai-diagnostics">
          <div className="ai-diagnostics-head">
            <strong>{t("AI 请求诊断")}</strong>
            <Button
              size="sm"
              variant="ghost"
              loading={diagnosticsBusy}
              onClick={() => void loadDiagnostics()}
            >
              {t("刷新")}</Button>
          </div>
          {diagnostics.length ? (
            <ul className="ai-diagnostics-list">
              {diagnostics.slice(0, 5).map((item, index) => (
                <li key={`${item.at}-${index}`}>
                  <div className="ai-diagnostics-title">
                    <Badge tone={item.empty ? 'warn' : 'success'}>
                      {item.kind}
                    </Badge>
                    <span>{formatDateTime(item.at)}</span>
                    <span>
                      {item.stream ? t("流式") : t("非流式")} {t("· 第")}{item.attempt || 1}{' '}
                      {t("次")}</span>
                  </div>
                  <p>
                    HTTP {item.status ?? '—'} ·{' '}
                    {item.contentType || t("Content-Type 未提供")}
                    {item.redirected ? t(" · 发生重定向") : ''}
                  </p>
                  <p>
                    {t("正文")}{item.contentChars} {t("字 · 思考")}{item.reasoningChars} {t("字 · max_tokens")}{item.maxTokens ?? '—'} · finish_reason{' '}
                    {item.finishReason || '—'}
                    {item.incomplete ? t(" · 不完整") : ''}
                  </p>
                  <p>
                    serverModel {item.serverModel || '—'}
                    {item.responseId ? ` · id ${item.responseId}` : ''}
                  </p>
                  <p>
                    usage:{' '}
                    {item.usage
                      ? `prompt ${item.usage.promptTokens ?? '?'} / completion ${
                          item.usage.completionTokens ?? '?'
                        } / total ${item.usage.totalTokens ?? '?'}${
                          item.usage.reasoningTokens !== undefined
                            ? ` / reasoning ${item.usage.reasoningTokens}`
                            : ''
                        }`
                      : t("服务商未提供")}
                  </p>
                  <p className="ai-diagnostics-endpoint">{item.baseUrl}</p>
                  {item.error ? (
                    <p className="ai-diagnostics-error">{item.error}</p>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">
              {t("尚无请求记录。测试连接或聊天后会显示 HTTP、正文/思考字数与 usage。")}</p>
          )}
        </div>
      </div>
      <WebSearchSettings />
      <DirectPlanActionsSetting />
      <div className="privacy-note">
        <ShieldCheck size={16} />
        <p>
          {t("启用 AI 后，资产、消费与计划摘要会发送给你配置的服务商；其余数据仅存储在本机。 API Key 不会返回渲染层，也不会写入日志。")}</p>
      </div>
    </div>
  )
}

function PrivacyTab({
  patch,
  showToast
}: {
  patch: (update: SettingsUpdate, message?: string) => Promise<boolean>
  showToast: (text: string, tone?: 'info' | 'success' | 'error') => void
}): React.ReactElement {
  const state = useApp((store) => store.state)
  const setState = useApp((store) => store.setState)
  const [preview, setPreview] = useState<{
    systemPrompt: string
    historyCount: number
    warnings: string[]
  } | null>(null)
  const [previewBusy, setPreviewBusy] = useState(false)
  const [previewCon, setPreviewCon] = useState<ConKind>('economy')

  if (!state) return <div />
  const scope = state.settings.ai.dataScope
  const consent = Boolean(state.settings.ai.consentAt)

  const scopeItems: Array<{
    key: keyof AiDataScope
    label: string
    hint: string
  }> = [
    {
      key: 'notes',
      label: t("备注"),
      hint: t("资产、收支、计划与饮食备注，以及美食信标详细地址")
    },
    {
      key: 'transactions',
      label: t("逐笔交易"),
      hint: t("每笔收支的类别、金额与日期")
    },
    { key: 'snapshots', label: t("历史快照"), hint: t("资产估值趋势数据") },
    {
      key: 'planTitles',
      label: t("计划标题与状态"),
      hint: t("任务名称、完成/延期状态")
    },
    {
      key: 'history',
      label: t("聊天历史"),
      hint: t("最近 12 条权限兼容的本 Con 消息；关闭后不发送历史或长期摘要")
    },
    { key: 'health', label: t('健康数据'), hint: t('授权后，允许的 Con 可以读取个人参数、指标和健康记录。') }
  ]

  const updateScope = async (
    key: keyof AiDataScope,
    value: boolean
  ): Promise<void> => {
    try {
      const next = await api.ai.saveConfig({ dataScope: { [key]: value } })
      setState(next)
      showToast(t("AI 数据范围已更新"), 'success')
    } catch (error) {
      showToast(errorText(error), 'error')
    }
  }

  const updateConsent = async (value: boolean): Promise<void> => {
    try {
      const next = await api.ai.saveConfig({ consent: value })
      setState(next)
      showToast(
        value ? t("已确认 AI 数据发送范围") : t("已撤销 AI 数据同意"),
        'success'
      )
    } catch (error) {
      showToast(errorText(error), 'error')
    }
  }

  const showPreview = async (): Promise<void> => {
    setPreviewBusy(true)
    try {
      const result = await api.ai.preview(previewCon)
      setPreview({
        systemPrompt: result.systemPrompt,
        historyCount: result.historyCount,
        warnings: result.warnings
      })
    } catch (error) {
      showToast(errorText(error), 'error')
    } finally {
      setPreviewBusy(false)
    }
  }

  const clearChat = async (): Promise<void> => {
    try {
      const next = await api.finance.clearChat()
      setState(next)
      showToast(t("AI 对话已归档并清空"), 'info')
    } catch (error) {
      showToast(errorText(error), 'error')
    }
  }

  const clearAnalyses = async (): Promise<void> => {
    try {
      const next = await api.finance.clearAnalyses()
      setState(next)
      showToast(t("历史分析已清空"), 'info')
    } catch (error) {
      showToast(errorText(error), 'error')
    }
  }

  return (
    <div className="settings-section">
      <div className="settings-block">
        <h3>{t('界面隐私')}</h3>
        {([
          ['hideAmounts', t('隐藏金额')],
          ['hidePlans', t('模糊计划列表标题')],
          ['hideAiChat', t('隐藏 AI 对话内容')],
          ['hideAiAnalysis', t('隐藏 AI 分析内容')],
          ['hideHealth', t('隐藏健康数据')]
        ] as const).map(([key, label]) => (
          <div className="settings-row" key={key}>
            <strong>{label}</strong>
            <Toggle
              checked={state.settings.privacy[key]}
              ariaLabel={label}
              onChange={(value) => void patch({ privacy: { [key]: value } })}
            />
          </div>
        ))}
        <p className="muted">
          {t('Ctrl+Shift+H 切换金额显隐。小眼睛的状态会在切换 Con 时保留，锁定应用后恢复设置中的隐私选项。')}
        </p>
      </div>

      <MemorySettings />
      <div className="settings-block">
        <h3>{t("AI 数据范围")}</h3>
        <p className="muted">{t('对话获得计划和标题权限后，可按你的明确要求更新计划执行项。')}</p>
        <p className="muted">
          {t("AI 只会在你确认后调用。以下开关决定聊天、分析和 PDF 的 AI 章节可以使用哪些数据；业务数据按上表权限提供；各数据来源的明细范围由下方开关控制。")}</p>
        {scopeItems.map((item) => (
          <div className="settings-row" key={item.key}>
            <div>
              <strong>{item.label}</strong>
              <p>{item.hint}</p>
            </div>
            <Toggle
              checked={scope[item.key]}
              onChange={(value) => void updateScope(item.key, value)}
            />
          </div>
        ))}
        <div className="settings-row consent-row">
          <div>
            <strong>{t("确认发送范围")}</strong>
            <p>
              {t("我了解启用 AI 后，所选资产、收支与计划摘要会发送给配置的服务商；未同意的数据不会发送。")}</p>
          </div>
          <Toggle
            checked={consent}
            onChange={(value) => void updateConsent(value)}
          />
        </div>
        {state.settings.ai.consentAt ? (
          <p className="muted">
            {t("已确认时间：")}{formatDateTime(state.settings.ai.consentAt)}
          </p>
        ) : (
          <div className="privacy-note">
            <ShieldCheck size={16} />
            <p>
              {t("未确认数据范围时，AI 对话、自动每日分析和 PDF AI 章节都会被跳过，基础报表与本地分析仍可使用。")}</p>
          </div>
        )}
        <Field label={t("预览哪个 Con 的发送内容")}>
          <SelectInput
            value={previewCon}
            onChange={(value) => {
              setPreviewCon(value as ConKind)
              setPreview(null)
            }}
          >
            {CON_KINDS.map((con) => (
              <option key={con} value={con}>
                {CON_LABELS[con]}
              </option>
            ))}
          </SelectInput>
        </Field>
        <div className="button-row">
          <Button
            variant="secondary"
            loading={previewBusy}
            onClick={() => void showPreview()}
          >
            {t("预览将发送的数据")}</Button>
          <Button variant="ghost" onClick={() => void clearChat()}>
            {t("归档并清空 AI 对话")}</Button>
          <Button variant="ghost" onClick={() => void clearAnalyses()}>
            {t("清空历史分析")}</Button>
        </div>
        {preview ? (
          <div className="ai-preview">
            <div className="ai-preview-head">
              <strong>{t("实际发送内容预览")}</strong>
              <span>{t("历史消息：")}{preview.historyCount} {t("条")}</span>
            </div>
            {preview.warnings.length ? (
              <ul>
                {preview.warnings.map((warning) => (
                  <li key={warning}>{warning}</li>
                ))}
              </ul>
            ) : null}
            <pre>{state.settings.privacy.hideAiChat ? t('AI 内容已隐藏') : preview.systemPrompt}</pre>
          </div>
        ) : null}
      </div>

      <div className="privacy-note">
        <ShieldCheck size={16} />
        <p>
          {t("应用锁只保护界面访问，不加密本地 JSON；API Key 使用 Windows DPAPI 加密。清空对话不会删除已生成的历史分析，但报表 AI 不会读取旧分析。")}</p>
      </div>
    </div>
  )
}

function CurrencyTab({
  patch
}: {
  patch: (update: SettingsUpdate, message?: string) => Promise<boolean>
}): React.ReactElement {
  const state = useApp((store) => store.state)
  const showToast = useApp((store) => store.showToast)
  const [customCode, setCustomCode] = useState(
    state?.settings.customCurrency?.code || ''
  )
  const [customName, setCustomName] = useState(
    state?.settings.customCurrency?.name || ''
  )
  const [customRate, setCustomRate] = useState(
    String(state?.settings.customCurrency?.rateCNY ?? '')
  )
  const [rates, setRates] = useState<Record<string, string>>(() => {
    const initial: Record<string, string> = {}
    for (const code of ['USD', 'EUR', 'GBP', 'HKD']) {
      initial[code] = String(state?.settings.fx.rates[code] ?? '')
    }
    return initial
  })
  const [refreshing, setRefreshing] = useState(false)

  if (!state) return <div />

  const saveCustom = async (): Promise<void> => {
    if (!/^[A-Za-z]{2,6}$/.test(customCode.trim())) {
      showToast(t("自定义币种代码应为 2–6 个字母"), 'error')
      return
    }
    const rate = Number(customRate)
    if (!Number.isFinite(rate) || rate <= 0) {
      showToast(t("请填写有效汇率（1 单位 = 多少人民币）"), 'error')
      return
    }
    await patch(
      {
        customCurrency: {
          code: customCode.trim().toUpperCase(),
          name: customName.trim() || customCode.trim().toUpperCase(),
          rateCNY: rate
        }
      },
      t("自定义币种已保存")
    )
  }

  const saveRates = async (): Promise<void> => {
    const payload: Record<string, number> = {}
    for (const [code, value] of Object.entries(rates)) {
      const number = Number(value)
      if (Number.isFinite(number) && number > 0) payload[code] = number
    }
    await patch({ fxRates: payload }, t("手动汇率已保存"))
  }

  const refresh = async (): Promise<void> => {
    setRefreshing(true)
    try {
      await api.market.refreshFx()
      showToast(t("汇率已刷新"), 'success')
    } catch (error) {
      showToast(errorText(error), 'error')
    } finally {
      setRefreshing(false)
    }
  }

  return (
    <div className="settings-section">
      <div className="settings-block">
        <h3>{t("显示币种")}</h3>
        <p className="muted">
          {t("资产内部统一以人民币为基准；切换币种只改变显示，不重写历史。")}</p>
        <Field label={t("当前显示币种")}>
          <SelectInput
            value={state.settings.displayCurrency}
            onChange={(value) =>
              void patch(
                { displayCurrency: value as CurrencyCode },
                t("显示币种已切换")
              )
            }
          >
            {DISPLAY_CURRENCIES.map((currency) => (
              <option key={currency.value} value={currency.value}>
                {currency.label}
              </option>
            ))}
          </SelectInput>
        </Field>
      </div>

      <div className="settings-block">
        <h3>{t("自定义币种")}</h3>
        <div className="form-grid">
          <Field label={t("币种代码")}>
            <TextInput
              value={customCode}
              onChange={setCustomCode}
              placeholder={t("例如 JPY")}
              maxLength={6}
            />
          </Field>
          <Field label={t("名称")}>
            <TextInput
              value={customName}
              onChange={setCustomName}
              placeholder={t("例如 日元")}
              maxLength={20}
            />
          </Field>
          <Field label={t("汇率")} hint={t("1 单位该币种 = 多少人民币")}>
            <TextInput
              value={customRate}
              onChange={setCustomRate}
              type="number"
              min={0}
              step={0.0001}
            />
          </Field>
        </div>
        <Button onClick={() => void saveCustom()}>{t("保存自定义币种")}</Button>
      </div>

      <div className="settings-block">
        <h3>{t("手动汇率")}</h3>
        <p className="muted">
          {t("当前来源：")}{state.settings.fx.source === 'auto'
            ? t("腾讯自动")
            : state.settings.fx.source === 'manual'
              ? t("手动")
              : t("估算")}{' '}
          {t("· 更新于")}{formatDateTime(state.settings.fx.updatedAt)}
        </p>
        <div className="form-grid">
          {['USD', 'EUR', 'GBP', 'HKD'].map((code) => (
            <Field key={code} label={`1 ${code} = ? CNY`}>
              <TextInput
                value={rates[code] ?? ''}
                onChange={(value) =>
                  setRates((current) => ({ ...current, [code]: value }))
                }
                type="number"
                min={0}
                step={0.0001}
              />
            </Field>
          ))}
        </div>
        <div className="button-row">
          <Button
            variant="secondary"
            icon={<Save size={15} />}
            onClick={() => void saveRates()}
          >
            {t("保存手动汇率")}</Button>
          <Button
            variant="soft"
            icon={<RefreshCw size={15} />}
            loading={refreshing}
            onClick={() => void refresh()}
          >
            {t("从网络刷新")}</Button>
        </div>
      </div>
    </div>
  )
}

function PetTab({
  showToast
}: {
  showToast: (text: string, tone?: 'info' | 'success' | 'error') => void
}): React.ReactElement {
  const state = useApp((store) => store.state)
  const setState = useApp((store) => store.setState)
  const [imageUrl, setImageUrl] = useState<string | undefined>()
  const [busy, setBusy] = useState(false)
  const [name, setName] = useState(state?.settings.pet.name || ''), [prompt, setPrompt] = useState(state?.settings.pet.systemPrompt || '')
  const [saving, setSaving] = useState(false), [preview, setPreview] = useState<AiPreviewResult | null>(null), [imageFailed, setImageFailed] = useState(false)
  useEffect(() => { setName(state?.settings.pet.name || ''); setPrompt(state?.settings.pet.systemPrompt || ''); setPreview(null) }, [state?.settings.pet.name, state?.settings.pet.systemPrompt])
  const previewKey = JSON.stringify([state?.settings.pet, state?.settings.language, state?.settings.ai.dataScope, state?.settings.ai.memory.dataAccess])
  const previewRef = useRef(previewKey); previewRef.current = previewKey
  useEffect(() => setPreview(null), [previewKey])
  useEffect(() => setImageFailed(false), [imageUrl])

  useEffect(() => {
    let active = true
    void api.pet
      .runtime()
      .then((runtime) => {
        if (active) {
          setImageUrl(runtime.customImageUrl)
        }
      })
      .catch(() => undefined)
    return () => { active = false }
  }, [state?.settings.pet.customImage, state?.settings.pet.builtinId])

  if (!state) return <div />
  const pet = state.settings.pet

  const update = async (partial: Partial<typeof pet>): Promise<boolean> => {
    try {
      const next = await api.pet.update(partial)
      setState(next)
      return true
    } catch (error) {
      showToast(errorText(error), 'error')
      return false
    }
  }

  const choose = async (): Promise<void> => {
    setBusy(true)
    try {
      const result = await api.pet.chooseImage()
      if (!result.ok) {
        if (result.error) showToast(result.error, 'error')
        return
      }
      setImageUrl(result.imageUrl)
      showToast(t("桌宠形象已更新"), 'success')
    } catch (error) {
      showToast(errorText(error), 'error')
    } finally {
      setBusy(false)
    }
  }

  const savePersona = async (): Promise<void> => {
    setSaving(true)
    try {
      const values = { name: petSettingText(name, 'name'), systemPrompt: petSettingText(prompt, 'systemPrompt') }
      if (await update(values)) showToast(t('桌宠设定已保存'), 'success')
    } catch (error) { showToast(errorText(error), 'error') } finally { setSaving(false) }
  }
  const showPreview = async (): Promise<void> => { try { const key = previewRef.current; const result = await api.pet.chatPreview(); if (key === previewRef.current) setPreview(result) } catch (error) { showToast(errorText(error), 'error') } }
  return (
    <div className="settings-section">
      <div className="settings-block pet-preview-block">
        <div className="pet-preview">
          {pet.builtinId === 'custom' && imageUrl && !imageFailed ? (
            <img src={imageUrl} alt={t("自定义桌宠")} onError={() => setImageFailed(true)} />
          ) : (
            <Mascot
              variant={pet.builtinId === 'custom' ? 'blue' : pet.builtinId}
            />
          )}
        </div>
        <div>
          <h3>{t("桌宠形象")}</h3>
          <p className="muted">
            {t("支持 PNG/JPG/GIF/WebP/APNG（≤10MB）；GIF、动态 WebP 和 APNG 保留动画，宽高需在 2048 像素以内。")}</p>
          <div className="pet-choices">
            {BUILTIN_PETS.map((item) => (
              <button
                key={item.id}
                type="button"
                className={pet.builtinId === item.id ? 'active' : ''}
                onClick={() => void update({ builtinId: item.id })}
              >
                <span style={{ background: item.color }} />
                {item.label}
              </button>
            ))}
            <button
              type="button"
              className={pet.builtinId === 'custom' ? 'active' : ''}
              onClick={() => void choose()}
              disabled={busy}
            >
              {t("上传图片")}</button>
          </div>
        </div>
      </div>

      <PetMotionSettings motions={pet.motions} />

      <PetEdgeSettings edge={pet.edge} />

      <div className="settings-block pet-persona-settings">
        <h3>{t('名字与对话设定')}</h3>
        <Field label={t('桌宠名称')} hint={t('最多 24 个字符；留空使用当前形象的默认名称。')}><TextInput value={name} onChange={setName} maxLength={24} placeholder={petName({ ...pet, name: '' })} /></Field>
        <Field label={t('桌宠前置提示词')} hint={t('为桌宠设定性格、称呼和聊天风格，最多 4000 个字符；留空使用默认陪伴设定。')}><TextArea value={prompt} onChange={setPrompt} rows={5} maxLength={4000} placeholder={t('例如：温柔耐心，称呼我为朋友，回复简短自然。')} /></Field>
        <div className="button-row"><Button loading={saving} onClick={() => void savePersona()}>{t('保存桌宠设定')}</Button><Button variant="ghost" onClick={() => { setName(''); setPrompt('') }}>{t('恢复默认草稿')}</Button></div>
        <div className="settings-row"><div><strong>{t('向桌宠提供当前 Con 数据')}</strong><p>{t('默认关闭。开启后仅提供当前 Con 已授权的数据。')}</p></div><Toggle ariaLabel={t('向桌宠提供当前 Con 数据')} checked={pet.shareContext} onChange={(value) => void update({ shareContext: value })} /></div>
        <p className="form-tip">{t('桌宠使用已配置的 AI 接口，发送前需确认 AI 数据范围。对话记录与三个 Con 分开，聊天历史开关仍然生效。')}</p>
        <Button variant="secondary" onClick={() => void showPreview()}>{t('预览桌宠发送内容')}</Button>
        {preview ? <div className="ai-preview"><p>{t('仅预览已保存的设定；未保存的草稿不会发送。')}</p><p>{t('附带历史消息：{0} 条', { '0': preview.historyCount })}</p>{preview.warnings.map((warning) => <p key={warning}>{warning}</p>)}<pre>{state.settings.privacy.hideAiChat ? t('AI 内容已隐藏') : preview.systemPrompt}</pre><Button variant="ghost" onClick={() => setPreview(null)}>{t('关闭预览')}</Button></div> : null}
      </div>
      <div className="settings-block">
        <h3>{t("显示与行为")}</h3>
        <div className="settings-row">
          <div>
            <strong>{t("启用桌宠")}</strong>
            <p>{t("关闭后提醒将改为系统通知或静默。")}</p>
          </div>
          <Toggle
            checked={pet.enabled}
            onChange={(value) => void update({ enabled: value })}
          />
        </div>
        <div className="settings-row">
          <div>
            <strong>{t("置顶显示（固定）")}</strong>
            <p>{t("让桌宠保持在其他窗口之上。")}</p>
          </div>
          <Toggle
            checked={pet.pinned}
            onChange={(value) => void update({ pinned: value })}
          />
        </div>
        <div className="settings-row">
          <div>
            <strong>{t("锁定位置")}</strong>
            <p>{t("锁定后无法拖动桌宠。")}</p>
          </div>
          <Toggle
            checked={pet.lockPosition}
            onChange={(value) => void update({ lockPosition: value })}
          />
        </div>
        <div className="settings-row">
          <div>
            <strong>{t("周期任务提醒")}</strong>
            <p>{t("每隔一段时间提醒一个未完成计划。")}</p>
          </div>
          <Toggle
            checked={pet.periodicReminder}
            onChange={(value) => void update({ periodicReminder: value })}
          />
        </div>
        <div className="form-grid">
          <Field label={t("桌宠大小")}>
            <Segmented
              value={pet.size}
              onChange={(value) => void update({ size: value })}
              options={PET_SIZES.map((size) => ({
                value: size.value,
                label: size.label
              }))}
            />
          </Field>
          <Field label={t("桌宠模式")}>
            <SelectInput
              value={pet.mode}
              onChange={(value) =>
                void update({ mode: value as typeof pet.mode })
              }
            >
              <option value="auto">{t("跟随主界面")}</option>
              <option value="economy">{t("固定经济Con")}</option>
              <option value="plan">{t("固定计划Con")}</option>
            </SelectInput>
          </Field>
        </div>
      </div>
    </div>
  )
}

function RemindersTab({
  patch,
  showToast
}: {
  patch: (update: SettingsUpdate, message?: string) => Promise<boolean>
  showToast: (text: string, tone?: 'info' | 'success' | 'error') => void
}): React.ReactElement {
  const state = useApp((store) => store.state)
  const [daily, setDaily] = useState(
    state?.settings.reminders.dailyCheckin || '20:00'
  )
  const [periodic, setPeriodic] = useState(
    String(state?.settings.reminders.periodicMinutes ?? 60)
  )
  const [quietStart, setQuietStart] = useState(
    state?.settings.reminders.quietStart || '22:00'
  )
  const [quietEnd, setQuietEnd] = useState(
    state?.settings.reminders.quietEnd || '08:00'
  )
  const [economy, setEconomy] = useState(
    state?.settings.reminders.economyReminders ?? true
  )
  const [busy, setBusy] = useState(false)

  if (!state) return <div />

  const save = async (): Promise<void> => {
    setBusy(true)
    await patch(
      {
        reminders: {
          dailyCheckin: daily,
          periodicMinutes: Number(periodic),
          quietStart,
          quietEnd,
          economyReminders: economy
        }
      },
      t("提醒设置已保存")
    )
    setBusy(false)
  }

  const testDaily = async (): Promise<void> => {
    try {
      await api.reminders.testDaily()
      showToast(t("已发送测试打卡提醒"), 'success')
    } catch (error) {
      showToast(errorText(error), 'error')
    }
  }

  const testPeriodic = async (): Promise<void> => {
    try {
      await api.reminders.testPeriodic()
      showToast(t("已发送测试任务提醒"), 'success')
    } catch (error) {
      showToast(errorText(error), 'error')
    }
  }

  const snooze = async (): Promise<void> => {
    try {
      await api.reminders.snooze(15)
      showToast(t("提醒已稍后 15 分钟"), 'info')
    } catch (error) {
      showToast(errorText(error), 'error')
    }
  }

  const muteToday = async (): Promise<void> => {
    try {
      await api.reminders.muteToday()
      showToast(t("今天已静音，明天自动恢复"), 'info')
    } catch (error) {
      showToast(errorText(error), 'error')
    }
  }

  const unmuteToday = async (): Promise<void> => {
    try {
      await api.reminders.unmuteToday()
      showToast(t("已取消今天静音"), 'info')
    } catch (error) {
      showToast(errorText(error), 'error')
    }
  }

  return (
    <div className="settings-section">
      <div className="settings-block">
        <h3>{t("每日打卡")}</h3>
        <p className="muted">
          {t("每天到点后，桌宠会提醒你勾选计划完成情况，并询问是否有已完成但忘记勾选的任务。应用需要在运行（可最小化到托盘）。")}</p>
        <div className="form-grid">
          <Field label={t("打卡提醒时间")}>
            <TextInput value={daily} onChange={setDaily} type="time" />
          </Field>
          <Field label={t("周期未完成提醒（分钟）")}>
            <SelectInput value={periodic} onChange={setPeriodic}>
              {[15, 30, 60, 120, 180].map((minutes) => (
                <option key={minutes} value={String(minutes)}>
                  {t("每")}{minutes} {t("分钟")}</option>
              ))}
            </SelectInput>
          </Field>
          <Field label={t("免打扰开始")}>
            <TextInput
              value={quietStart}
              onChange={setQuietStart}
              type="time"
            />
          </Field>
          <Field label={t("免打扰结束")}>
            <TextInput value={quietEnd} onChange={setQuietEnd} type="time" />
          </Field>
        </div>
        <div className="settings-row">
          <div>
            <strong>{t("经济提醒")}</strong>
            <p>{t("当天未记账时，上午提醒你记一笔。")}</p>
          </div>
          <Toggle checked={economy} onChange={setEconomy} />
        </div>
        <div className="button-row">
          <Button loading={busy} onClick={() => void save()}>
            {t("保存提醒设置")}</Button>
          <Button variant="secondary" onClick={() => void testDaily()}>
            {t("测试打卡提醒")}</Button>
          <Button variant="ghost" onClick={() => void testPeriodic()}>
            {t("测试周期提醒")}</Button>
          <Button variant="secondary" onClick={() => void snooze()}>
            {t("稍后 15 分钟")}</Button>
          <Button variant="ghost" onClick={() => void muteToday()}>
            {t("今天静音")}</Button>
          <Button variant="ghost" onClick={() => void unmuteToday()}>
            {t("取消静音")}</Button>
        </div>
      </div>
      <div className="privacy-note">
        <Bell size={16} />
        <p>
          {t("提醒依赖应用进程运行；完全退出 ConTeam 后不会触发。系统通知在部分未签名便携版上可能被系统限制，桌宠气泡为主提醒通道。")}</p>
      </div>
    </div>
  )
}

function DataTab({
  setState,
  showToast,
  onClose
}: {
  setState: (state: import('@shared/types').PublicState | null) => void
  showToast: (text: string, tone?: 'info' | 'success' | 'error') => void
  onClose: () => void
}): React.ReactElement {
  const [busy, setBusy] = useState(false)
  const state = useApp((store) => store.state)
  const openModal = useApp((store) => store.openModal)
  const [backups, setBackups] = useState<BackupEntry[]>([])
  const [backupBusy, setBackupBusy] = useState(false)

  const loadBackups = async (): Promise<void> => {
    setBackupBusy(true)
    try {
      setBackups(await api.backups.list())
    } catch (error) {
      showToast(errorText(error), 'error')
    } finally {
      setBackupBusy(false)
    }
  }

  useEffect(() => {
    void loadBackups()
  }, [])

  const restoreBackup = (entry: BackupEntry): void => {
    openModal({
      kind: 'confirm',
      title: t("恢复备份"),
      message: t("确定恢复 {0}？当前数据会先自动备份，恢复后当前 API Key 与自定义桌宠图片会保留。", {"0": entry.name}),
      onConfirm: () => {
        void api.backups
          .restore(entry.name)
          .then((result) => {
            if (result.ok && result.state) {
              setState(result.state)
              showToast(t("备份已恢复"), 'success')
              void loadBackups()
            } else if (result.error) {
              showToast(result.error, 'error')
            }
          })
          .catch((error) => showToast(errorText(error), 'error'))
      }
    })
  }

  const exportData = async (): Promise<void> => {
    setBusy(true)
    try {
      const result = await api.app.exportData()
      if (result.ok) showToast(t("已导出到 {0}", {"0": result.path}), 'success')
      else if (result.error) showToast(result.error, 'error')
    } catch (error) {
      showToast(errorText(error), 'error')
    } finally {
      setBusy(false)
    }
  }

  const importData = async (): Promise<void> => {
    setBusy(true)
    try {
      const result = await api.app.importData()
      if (result.ok && result.state) {
        setState(result.state)
        showToast(t("数据已导入"), 'success')
        onClose()
      } else if (result.error) {
        showToast(result.error, 'error')
      }
    } catch (error) {
      showToast(errorText(error), 'error')
    } finally {
      setBusy(false)
    }
  }

  const seedDemo = async (): Promise<void> => {
    setBusy(true)
    try {
      const next = await api.app.seedDemoSnapshots()
      setState(next)
      showToast(t("已生成近 14 天的演示快照，可查看波动分析"), 'success')
    } catch (error) {
      showToast(errorText(error), 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="settings-section">
      <div className="settings-block">
        <h3>{t("本地数据")}</h3>
        <p className="muted">
          {t("数据保存在")}<code>%LOCALAPPDATA%\ConTeam</code>{t("（首次启动会从旧的")}<code>%APPDATA%\ConTeam</code> {t("自动迁移）。数据变更后约 5 秒触发一次备份，之后最多每 30 分钟更新；保留最近 7 个日备份和 4 个周备份。用户备份不包含 API Key。")}</p>
        <div className="button-row">
          <Button
            variant="secondary"
            onClick={() => void api.app.openDataFolder()}
          >
            {t("打开数据文件夹")}</Button>
          <Button loading={busy} onClick={() => void exportData()}>
            {t("导出备份")}</Button>
          <Button
            variant="soft"
            loading={busy}
            onClick={() => void importData()}
          >
            {t("导入备份")}</Button>
          {import.meta.env.DEV ? (
            <Button
              variant="ghost"
              loading={busy}
              onClick={() => void seedDemo()}
            >
              {t("生成演示快照（开发）")}</Button>
          ) : null}
        </div>
      </div>

      <div className="settings-block">
        <div className="backup-head">
          <h3>{t("自动备份")}</h3>
          <div className="button-row">
            <Button
              size="sm"
              variant="soft"
              loading={backupBusy}
              onClick={() => {
                setBackupBusy(true)
                void api.backups
                  .create()
                  .then((entries) => {
                    setBackups(entries)
                    showToast(t("已立即创建备份"), 'success')
                  })
                  .catch((error) => showToast(errorText(error), 'error'))
                  .finally(() => setBackupBusy(false))
              }}
            >
              {t("立即备份")}</Button>
            <Button
              size="sm"
              variant="ghost"
              loading={backupBusy}
              onClick={() => void loadBackups()}
            >
              {t("刷新")}</Button>
          </div>
        </div>
        {backups.length === 0 ? (
          <p className="muted">
            {t("暂无可恢复的日/周备份。做出一次数据修改后会自动创建。")}</p>
        ) : (
          <ul className="backup-list">
            {backups.map((entry) => (
              <li key={entry.name}>
                <div className="backup-main">
                  <strong>
                    {entry.kind === 'weekly' ? t("周备份") : t("日备份")} ·{' '}
                    {entry.date}
                  </strong>
                  <span>
                    {t("资产")}{entry.counts.assets} {t("· 流水")}{' '}
                    {entry.counts.transactions} {t("· 计划")}{entry.counts.plans} {t("· 食谱")}{entry.counts.recipes || 0} {t("· 信标")}{' '}
                    {entry.counts.beacons || 0} · v{entry.schemaVersion} ·{' '}
                    {(entry.size / 1024).toFixed(1)} KB
                  </span>
                </div>
                <Button
                  size="sm"
                  variant="soft"
                  onClick={() => restoreBackup(entry)}
                >
                  {t("恢复")}</Button>
              </li>
            ))}
          </ul>
        )}
        <p className="muted">
          {t("恢复会先备份当前数据，并保留当前 API Key 与自定义桌宠图片；锁定状态下无法恢复。")}</p>
      </div>
      <div className="settings-block">
        <h3>{t("当前数据概览")}</h3>
        <ul className="data-stats">
          <li>{t("资产：")}{state?.assets.length ?? 0} {t("项")}</li>
          <li>{t("交易：")}{state?.transactions.length ?? 0} {t("条")}</li>
          <li>{t("快照：")}{state?.snapshots.length ?? 0} {t("天")}</li>
          <li>{t("计划：")}{state?.plans.length ?? 0} {t("个")}</li>
          <li>{t("打卡：")}{state?.checkins.length ?? 0} {t("次")}</li>
          <li>{t("对话：")}{state?.chat.length ?? 0} {t("条")}</li>
        </ul>
      </div>
      <div className="privacy-note">
        <Database size={16} />
        <p>
          {t("资产金额以明文 JSON 保存（密码与密保答案仅保存哈希，API Key 使用 Windows DPAPI 加密）。请妥善保管电脑账户与备份文件。")}</p>
      </div>
    </div>
  )
}

function AboutTab(): React.ReactElement {
  return (
    <div className="settings-section">
      <div className="about-hero">
        <span className="brand-mark">C</span>
        <div>
          <h3>ConTeam · Consultant Team</h3>
          <p>{t("版本")}{APP_VERSION} {t("· 本地经济、计划与饮食桌面助手")}</p>
        </div>
      </div>
      <div className="settings-block">
        <h3>{t("功能")}</h3>
        <ul className="about-list">
          <li>
            {t("经济Con：资产表、储蓄/不动产/理财、行情、汇率、每日收支、趋势图与 AI 分析。")}</li>
          <li>
            {t("计划Con：长期/日计划、频次、优先级、完成/跳过/取消/延期、双口径完成统计与提醒。")}</li>
          <li>
            {t("饮食Con：食谱、图片、美食信标、心动值、作废/失效与修改记录；支持选择导出 PDF。")}</li>
          <li>{t("隐私：应用锁、金额隐藏、AI 数据范围确认与发送内容预览。")}</li>
          <li>
            {t("桌宠：随主界面切换、拖动/置顶、自定义形象、稍后/静音、20:00 复盘提醒。")}</li>
          <li>
            {t("AI：各 Con 独立对话、可配置长期记忆与跨 Con 数据权限；API Key 使用 safeStorage 加密。")}</li>
        </ul>
      </div>
      <div className="settings-block">
        <h3>{t("说明与限制")}</h3>
        <ul className="about-list">
          <li>{t("行情来自腾讯公开接口，可能延迟或变更，不构成投资建议。")}</li>
          <li>{t("提醒需要应用保持运行；关闭应用或电脑休眠时不会触发。")}</li>
          <li>
            {t("便携版 exe 为单文件，首次启动自解压会稍慢，未签名版本可能被安全软件提示。")}</li>
          <li>{t("AI 分析仅供参考；资产变化数字由本地行情与快照计算。")}</li>
          <li>
            {t("关联储蓄账户的收支会调整余额；旧流水不回放，暂不支持完整转账、投资成本与负债账本。")}</li>
          <li>
            {t("应用锁只保护界面访问，不加密本地 JSON；PDF 的应用内预览为同版式 HTML。")}</li>
        </ul>
      </div>
      <p className="about-foot">Built for personal, offline-first use · 2026</p>
    </div>
  )
}
