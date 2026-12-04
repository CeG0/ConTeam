import React, { createContext, useContext } from 'react'
import { Eye, EyeOff } from 'lucide-react'
import { t } from '@shared/i18n'
import { formatCurrency, formatPercent } from '@shared/money'
import type { PrivacySetting } from '@shared/types'
import { useApp } from '../lib/store'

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
  const hidden = useApp((state) =>
    Boolean(state.state?.settings.privacy[setting]) !== Boolean(state.privacyOverrides[setting]?.has(scopeId))
  )
  const toggle = useApp((state) => state.togglePrivacyOverride)
  return (
    <Context.Provider value={{ hidden, toggle: () => toggle(setting, scopeId) }}>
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
