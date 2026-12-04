import { localizeGeneratedText } from '@shared/i18n'
import { t } from "@shared/i18n"
import { APP_VERSION } from '@shared/version'
import React, { useEffect, useState } from 'react'
import {
  ArrowLeft,
  KeyRound,
  ListChecks,
  Lock,
  ShieldCheck,
  Sparkles,
  User,
  Wallet
} from 'lucide-react'
import { api, attempt, errorText } from '../lib/api'
import { useApp } from '../lib/store'
import { Button, Field, TextInput } from '../components/ui'
import { Mascot } from '../components/Mascot'

type Mode = 'login' | 'register' | 'forgot' | 'change'

const FEATURES = [
  { icon: <Wallet size={18} />, get title() { return t("经济Con") }, get text() { return t("资产、消费、行情与 AI 分析") } },
  { icon: <ListChecks size={18} />, get title() { return t("计划Con") }, get text() { return t("长期与每日计划的打卡复盘") } },
  { icon: <Sparkles size={18} />, get title() { return t("AI 顾问") }, get text() { return t("兼容 OpenAI 接口的私人分析") } },
  { icon: <ShieldCheck size={18} />, get title() { return t("本地优先") }, get text() { return t("数据只保存在这台电脑上") } }
]

export function AuthScreen({ hasAccount }: { hasAccount: boolean }): React.ReactElement {
  const [mode, setMode] = useState<Mode>(hasAccount ? 'login' : 'register')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [securityQuestion, setSecurityQuestion] = useState('')
  const [securityAnswer, setSecurityAnswer] = useState('')
  const [oldPassword, setOldPassword] = useState('')
  const [question, setQuestion] = useState('')
  const [forgotStep, setForgotStep] = useState<'name' | 'answer'>('name')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const setState = useApp((state) => state.setState)
  const setAuth = useApp((state) => state.setAuth)
  const showToast = useApp((state) => state.showToast)

  useEffect(() => {
    if (!hasAccount) setMode('register')
    else if (mode === 'register') setMode('login')
  }, [hasAccount])

  useEffect(() => {
    setError('')
  }, [mode])

  const finishLogin = (state: NonNullable<Awaited<ReturnType<typeof api.auth.login>>['state']>): void => {
    setState(state)
    setAuth({ hasAccount: true, loggedIn: true, locked: false, username: state.username })
    showToast(t("欢迎回来，{0}", {"0": state.username}), 'success')
  }

  const submit = async (): Promise<void> => {
    setError('')
    if (mode === 'login') {
      if (!username.trim() || !password) {
        setError(t("请输入用户名和密码"))
        return
      }
      setBusy(true)
      try {
        const result = await attempt(() => api.auth.login({ username: username.trim(), password }))
        if (!result.ok || !result.state) {
          setError(result.error || t("登录失败"))
          return
        }
        finishLogin(result.state)
      } catch (requestError) {
        setError(errorText(requestError))
      } finally {
        setBusy(false)
      }
      return
    }

    if (mode === 'register') {
      if (!username.trim()) return setError(t("请设置用户名"))
      if (password.length < 8) return setError(t("密码至少 8 位"))
      if (password !== confirmPassword) return setError(t("两次输入的密码不一致"))
      if (!securityQuestion.trim()) return setError(t("请设置密保问题"))
      if (!securityAnswer.trim()) return setError(t("请填写密保答案"))
      setBusy(true)
      try {
        const result = await attempt(() =>
          api.auth.register({
            username: username.trim(),
            password,
            confirmPassword,
            securityQuestion: securityQuestion.trim(),
            securityAnswer: securityAnswer.trim()
          })
        )
        if (!result.ok || !result.state) {
          setError(result.error || t("注册失败"))
          return
        }
        finishLogin(result.state)
      } catch (requestError) {
        setError(errorText(requestError))
      } finally {
        setBusy(false)
      }
      return
    }

    if (mode === 'forgot') {
      if (forgotStep === 'name') {
        if (!username.trim()) return setError(t("请输入用户名"))
        setBusy(true)
        try {
          const result = await attempt(() => api.auth.securityQuestion(username.trim()))
          if (!result.ok || !result.question) {
            setError(result.error || t("未找到该账户"))
            return
          }
          setQuestion(result.question)
          setForgotStep('answer')
        } catch (requestError) {
          setError(errorText(requestError))
        } finally {
          setBusy(false)
        }
        return
      }
      if (!securityAnswer.trim()) return setError(t("请填写密保答案"))
      if (password.length < 8) return setError(t("新密码至少 8 位"))
      if (password !== confirmPassword) return setError(t("两次输入的密码不一致"))
      setBusy(true)
      try {
        const result = await attempt(() =>
          api.auth.resetPassword({
            username: username.trim(),
            securityAnswer: securityAnswer.trim(),
            newPassword: password
          })
        )
        if (!result.ok || !result.state) {
          setError(result.error || t("重置失败"))
          return
        }
        finishLogin(result.state)
        showToast(t("密码已重置，已自动登录"), 'success')
      } catch (requestError) {
        setError(errorText(requestError))
      } finally {
        setBusy(false)
      }
      return
    }

    if (!username.trim()) return setError(t("请输入用户名"))
    if (!oldPassword) return setError(t("请输入旧密码"))
    if (password.length < 8) return setError(t("新密码至少 8 位"))
    if (password !== confirmPassword) return setError(t("两次输入的新密码不一致"))
    setBusy(true)
    try {
      const result = await attempt(() =>
        api.auth.changePassword({
          username: username.trim(),
          oldPassword,
          newPassword: password
        })
      )
      if (!result.ok) {
        setError(result.error || t("修改失败"))
        return
      }
      showToast(t("密码已修改，请使用新密码登录"), 'success')
      setMode('login')
      setPassword('')
      setConfirmPassword('')
      setOldPassword('')
    } catch (requestError) {
      setError(errorText(requestError))
    } finally {
      setBusy(false)
    }
  }

  const title =
    mode === 'login'
      ? t("登录 ConTeam")
      : mode === 'register'
        ? t("创建本地账户")
        : mode === 'forgot'
          ? t("找回密码")
          : t("修改密码")
  const subtitle =
    mode === 'login'
      ? t("你的资产与计划，都在这台电脑上。")
      : mode === 'register'
        ? t("首次使用，请设置用户名、密码和密保问题。")
        : mode === 'forgot'
          ? forgotStep === 'name'
            ? t("输入用户名以查看你的密保问题。")
            : t("回答密保问题后即可重设密码。")
          : t("验证旧密码后设置新密码。")

  return (
    <div className="auth-screen">
      <aside className="auth-brand">
        <div className="brand-logo">
          <span className="brand-mark">C</span>
          <span>ConTeam</span>
        </div>
        <div className="auth-hero">
          <div>
            <p className="auth-kicker">Consultant Team · V{APP_VERSION}</p>
            <h1>
              {t("经济与计划，")}<br />
              {t("一个桌面伙伴就够了。")}</h1>
            <p className="auth-lead">
              {t("资产概况、每日收支、行情观察、AI 分析，以及每天提醒你完成计划的桌宠。")}</p>
          </div>
          <div className="auth-mascot-wrap">
            <div className="auth-mascot-glow" />
            <Mascot variant="blue" className="auth-mascot" mood="happy" />
            <div className="auth-bubble">{t("今天也要记得记账哦～")}</div>
          </div>
        </div>
        <div className="feature-list">
          {FEATURES.map((feature) => (
            <div className="feature" key={feature.title}>
              <span className="feature-icon">{feature.icon}</span>
              <div>
                <strong>{feature.title}</strong>
                <p>{feature.text}</p>
              </div>
            </div>
          ))}
        </div>
        <p className="auth-footnote">{t("本地账户 · 数据不上传 · AI 仅在你启用时调用")}</p>
      </aside>

      <main className="auth-panel">
        <div className="auth-card">
          {mode !== 'login' && mode !== 'register' ? (
            <button
              type="button"
              className="back-link"
              onClick={() => {
                setMode('login')
                setForgotStep('name')
                setError('')
              }}
            >
              <ArrowLeft size={16} /> {t("返回登录")}</button>
          ) : null}

          <div className="auth-title">
            <h2>{title}</h2>
            <p>{subtitle}</p>
          </div>

          <form
            className="auth-form"
            onSubmit={(event) => {
              event.preventDefault()
              void submit()
            }}
          >
            {mode === 'forgot' && forgotStep === 'answer' ? (
              <div className="security-question">
                <KeyRound size={18} />
                <span>{question}</span>
              </div>
            ) : null}

            {mode === 'register' ? (
              <>
                <Field label={t("用户名")}>
                  <div className="input-with-icon">
                    <User size={16} />
                    <TextInput
                      value={username}
                      onChange={setUsername}
                      placeholder={t("2–24 个字符")}
                      maxLength={24}
                      autoFocus
                    />
                  </div>
                </Field>
                <Field label={t("密码")}>
                  <div className="input-with-icon">
                    <Lock size={16} />
                    <TextInput
                      value={password}
                      onChange={setPassword}
                      type="password"
                      placeholder={t("至少 8 位")}
                      maxLength={64}
                    />
                  </div>
                </Field>
                <Field label={t("确认密码")}>
                  <div className="input-with-icon">
                    <Lock size={16} />
                    <TextInput
                      value={confirmPassword}
                      onChange={setConfirmPassword}
                      type="password"
                      placeholder={t("再输入一次")}
                      maxLength={64}
                    />
                  </div>
                </Field>
                <Field label={t("密保问题")} hint={t("忘记密码时用于验证身份，请设置一个只有你知道答案的问题。")}>
                  <TextInput
                    value={securityQuestion}
                    onChange={setSecurityQuestion}
                    placeholder={t("例如：我的第一只宠物叫什么名字？")}
                    maxLength={200}
                  />
                </Field>
                <Field label={t("密保答案")}>
                  <TextInput
                    value={securityAnswer}
                    onChange={setSecurityAnswer}
                    placeholder={t("答案不区分大小写")}
                    maxLength={120}
                  />
                </Field>
              </>
            ) : null}

            {mode === 'login' || mode === 'change' || (mode === 'forgot' && forgotStep === 'name') ? (
              <Field label={t("用户名")}>
                <div className="input-with-icon">
                  <User size={16} />
                  <TextInput
                    value={username}
                    onChange={setUsername}
                    placeholder={t("输入用户名")}
                    autoFocus
                  />
                </div>
              </Field>
            ) : null}

            {mode === 'login' ? (
              <Field label={t("密码")}>
                <div className="input-with-icon">
                  <Lock size={16} />
                  <TextInput
                    value={password}
                    onChange={setPassword}
                    type="password"
                    placeholder={t("输入密码")}
                    maxLength={64}
                  />
                </div>
              </Field>
            ) : null}

            {mode === 'change' ? (
              <>
                <Field label={t("旧密码")}>
                  <TextInput value={oldPassword} onChange={setOldPassword} type="password" />
                </Field>
                <Field label={t("新密码")}>
                  <TextInput value={password} onChange={setPassword} type="password" placeholder={t("至少 8 位")} />
                </Field>
                <Field label={t("确认新密码")}>
                  <TextInput
                    value={confirmPassword}
                    onChange={setConfirmPassword}
                    type="password"
                  />
                </Field>
              </>
            ) : null}

            {mode === 'forgot' && forgotStep === 'answer' ? (
              <>
                <Field label={t("密保答案")}>
                  <TextInput
                    value={securityAnswer}
                    onChange={setSecurityAnswer}
                    placeholder={t("输入你的答案")}
                    autoFocus
                  />
                </Field>
                <Field label={t("新密码")}>
                  <TextInput value={password} onChange={setPassword} type="password" placeholder={t("至少 8 位")} />
                </Field>
                <Field label={t("确认新密码")}>
                  <TextInput
                    value={confirmPassword}
                    onChange={setConfirmPassword}
                    type="password"
                  />
                </Field>
              </>
            ) : null}

            {error ? <div className="form-error">{localizeGeneratedText(error)}</div> : null}

            <Button type="submit" size="lg" loading={busy} className="auth-submit">
              {mode === 'login'
                ? t("登录")
                : mode === 'register'
                  ? t("创建账户并进入")
                  : mode === 'forgot'
                    ? forgotStep === 'name'
                      ? t("下一步")
                      : t("重设密码")
                    : t("确认修改")}
            </Button>
          </form>

          {mode === 'login' ? (
            <div className="auth-links">
              <button type="button" onClick={() => setMode('forgot')}>
                {t("忘记密码")}</button>
              <span />
              <button type="button" onClick={() => setMode('change')}>
                {t("修改密码")}</button>
            </div>
          ) : null}
        </div>
      </main>
    </div>
  )
}
