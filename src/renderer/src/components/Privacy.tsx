import React, { createContext, useContext, useRef } from 'react'
import { Eye, EyeOff } from 'lucide-react'
import { t } from '@shared/i18n'
import { formatCurrency, formatPercent } from '@shared/money'
import type { PrivacySetting } from '@shared/types'
import { useApp } from '../lib/store'
import { api, errorText } from '../lib/api'

type Visibility = { hidden: boolean; toggle: () => void }
const Context = createContext<Visibility | null>(null)

export function PrivacyScope({
  scopeId,
  setting = 'hideAmounts',
  children
}: {
  scopeId: string
  setting?: PrivacySetting
  children: React.ReactNode
}): React.ReactElement {
  const globalHidden = useApp((state) => Boolean(state.state?.settings.privacy[setting]))
  const savedHidden = useApp((state) => Boolean(state.state?.settings.privacyHidden?.[setting]?.includes(scopeId)))
  const temporarilyVisible = useApp((state) => Boolean(state.privacyOverrides[setting]?.has(scopeId)))
  const hidden = (globalHidden || savedHidden) && !temporarilyVisible
  const pending = useRef(false)
  const toggle = async (): Promise<void> => {
    const store = useApp.getState()
    if (globalHidden) {
      store.togglePrivacyOverride(setting, scopeId)
      return
    }
    if (pending.current) return
    const previous = store.state
    if (!previous) return
    const scopes = new Set(previous.settings.privacyHidden?.[setting])
    if (hidden) scopes.delete(scopeId)
    else scopes.add(scopeId)
    store.setState({
      ...previous, settings: { ...previous.settings, privacyHidden: { ...previous.settings.privacyHidden, [setting]: [...scopes] } }
    })
    pending.current = true
    try {
      const next = await api.state.setPrivacyScope(setting, scopeId, !hidden)
      const current = useApp.getState()
      if (!current.auth?.locked && next.username === current.state?.username &&
        Boolean(current.state.settings.privacyHidden?.[setting]?.includes(scopeId)) === !hidden) current.setState(next)
    } catch (error) {
      const current = useApp.getState().state
      if (hidden && current?.username === previous.username) {
        const restored = new Set(current.settings.privacyHidden?.[setting])
        restored.add(scopeId)
        store.setState({
          ...current, settings: { ...current.settings, privacyHidden: { ...current.settings.privacyHidden, [setting]: [...restored] } }
        })
      }
      store.showToast(errorText(error), 'error')
    } finally {
      pending.current = false
    }
  }
  return (
    <Context.Provider value={{ hidden, toggle: () => void toggle() }}>
      {children}
    </Context.Provider>
  )
}

export function usePrivacyVisibility(): Visibility {
  const scope = useContext(Context)
  const globalHidden = useApp((s) => Boolean(s.state?.settings.privacy.hideAmounts))
  return scope || { hidden: globalHidden, toggle: () => {} }
}

export function PrivacyEye({ label }: { label: string }): React.ReactElement {
  const { hidden, toggle } = usePrivacyVisibility()
  const title = hidden ? t('显示{0}', { '0': label }) : t('隐藏{0}', { '0': label })
  return (
    <button
      type="button"
      className="amount-eye"
      title={title}
      aria-label={title}
      aria-pressed={!hidden}
      onClick={toggle}
    >
      {hidden ? <Eye size={15} /> : <EyeOff size={15} />}
    </button>
  )
}

type MoneyFormatter = typeof formatCurrency
type PercentFormatter = typeof formatPercent
export function PrivateValue({
  children
}: {
  children: (format: {
    money: MoneyFormatter
    percent: PercentFormatter
    hidden: boolean
  }) => React.ReactNode
}): React.ReactElement {
  const { hidden } = usePrivacyVisibility()
  return (
    <span className="private-value">
      {children({
        hidden,
        money: hidden ? () => '••••' : formatCurrency,
        percent: hidden ? () => '••••' : formatPercent
      })}
    </span>
  )
}

export function PrivateRegion({
  children,
  hiddenText,
  className = ''
}: {
  children?: React.ReactNode
  hiddenText?: string
  className?: string
}): React.ReactElement {
  const { hidden } = usePrivacyVisibility()
  return (
    <div className={className}>
      {hidden ? (
        hiddenText || <p className="amount-placeholder">{t('金额已隐藏')}</p>
      ) : (
        children
      )}
    </div>
  )
}
