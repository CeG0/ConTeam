import { localizeGeneratedText } from '@shared/i18n'
import { t } from "@shared/i18n"
import React, { useEffect, useState } from 'react'
import { LockKeyhole, LogOut } from 'lucide-react'
import { api, errorText } from '../lib/api'
import { useApp } from '../lib/store'
import { Button, Field, TextInput } from '../components/ui'
import { PetAvatar } from '../components/Mascot'

export function LockScreen(): React.ReactElement {
  const auth = useApp((store) => store.auth)
  const state = useApp((store) => store.state)
  const setAuth = useApp((store) => store.setAuth)
  const setState = useApp((store) => store.setState)
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [appearance, setAppearance] = useState<{ variant: string; imageUrl?: string }>()

  useEffect(() => {
    let active = true
    void api.pet.runtime().then((runtime) => {
      if (active && runtime.loggedIn) {
        setAppearance({ variant: runtime.settings.builtinId, imageUrl: runtime.customImageUrl })
      }
    }).catch(() => undefined)
    return () => { active = false }
  }, [])

  const unlock = async (): Promise<void> => {
    if (!password) return setError(t("请输入应用密码"))
    setBusy(true)
    setError('')
    try {
      const result = await api.auth.unlock(password)
      if (!result.ok) {
        setError(result.error || t("解锁失败"))
        return
      }
      if (result.state) setState(result.state)
      setAuth({
        hasAccount: true,
        loggedIn: true,
        locked: false,
        username: auth?.username
      })
      setPassword('')
    } catch (requestError) {
      setError(errorText(requestError))
    } finally {
      setBusy(false)
    }
  }

  const logout = async (): Promise<void> => {
    try {
      await api.auth.logout()
      setState(null)
      setAuth({ hasAccount: true, loggedIn: false, locked: false, username: auth?.username })
    } catch (requestError) {
      setError(errorText(requestError))
    }
  }

  return (
    <div className="lock-screen">
      <div className="lock-card">
        <div className="lock-mascot">
          <PetAvatar
            variant={appearance?.variant || state?.settings.pet.builtinId || 'blue'}
            imageUrl={appearance?.imageUrl}
            name={t('ConTeam 桌宠')}
            mood="sleepy"
          />
        </div>
        <div className="lock-title">
          <LockKeyhole size={20} />
          <div>
            <h2>{t("ConTeam 已锁定")}</h2>
            <p>{state?.username || auth?.username || t("本地账户")} {t("· 输入应用密码继续")}</p>
          </div>
        </div>
        <form
          className="lock-form"
          onSubmit={(event) => {
            event.preventDefault()
            void unlock()
          }}
        >
          <Field label={t("应用密码")} error={localizeGeneratedText(error)}>
            <TextInput
              value={password}
              onChange={setPassword}
              type="password"
              placeholder={t("输入密码解锁")}
              autoFocus
              onKeyDown={(event) => {
                if (event.key === 'Enter') void unlock()
              }}
            />
          </Field>
          <Button type="submit" size="lg" loading={busy} className="lock-submit">
            {t("解锁")}</Button>
        </form>
        <button type="button" className="lock-logout" onClick={() => void logout()}>
          <LogOut size={14} /> {t("退出登录")}</button>
        <p className="lock-note">{t("应用锁只遮挡界面，不加密本地数据文件。")}</p>
      </div>
    </div>
  )
}
