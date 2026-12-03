import React, { createContext, useContext, useEffect, useState } from 'react'
import { Eye, EyeOff } from 'lucide-react'
import { t } from '@shared/i18n'
import { formatCurrency, formatPercent } from '@shared/money'
import { useApp } from '../lib/store'

type Visibility = { hidden: boolean; toggle: () => void }
const Context = createContext<Visibility | null>(null)

/** Local overrides are transient and reset whenever the global preference changes. */
export function AmountScope({ children }: { children: React.ReactNode }): React.ReactElement {
  const globalHidden = useApp((s) => Boolean(s.state?.settings.privacy.hideAmounts))
  const [override, setOverride] = useState<{ global: boolean; hidden: boolean } | null>(null)
  const hidden = override?.global === globalHidden ? override.hidden : globalHidden
  useEffect(() => setOverride(null), [globalHidden])
  return (
    <Context.Provider
      value={{ hidden, toggle: () => setOverride({ global: globalHidden, hidden: !hidden }) }}
    >
      {children}
    </Context.Provider>
  )
}

export function useAmountVisibility(): Visibility {
  const scope = useContext(Context)
  const globalHidden = useApp((s) => Boolean(s.state?.settings.privacy.hideAmounts))
  return scope || { hidden: globalHidden, toggle: () => {} }
}

export function AmountEye({ label }: { label: string }): React.ReactElement {
  const { hidden, toggle } = useAmountVisibility()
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
  const { hidden } = useAmountVisibility()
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
  text,
  className = ''
}: {
  children?: React.ReactNode
  text?: string
  className?: string
}): React.ReactElement {
  const { hidden } = useAmountVisibility()
  return (
    <div className={`private-region ${className}`} data-amount-hidden={hidden}>
      {text !== undefined ? (
        <>
          {hidden ? text.replace(/\d/g, '•') : text}
          {children}
        </>
      ) : hidden ? (
        <p className="amount-placeholder">{t('金额已隐藏')}</p>
      ) : (
        children
      )}
    </div>
  )
}
