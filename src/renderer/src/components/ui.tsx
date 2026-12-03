import { localizeGeneratedText } from '@shared/i18n'
import { t } from "@shared/i18n"
import React, { useEffect, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { AlertCircle, Check, Info, Loader2, X } from 'lucide-react'
import { useApp } from '../lib/store'

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'soft'
type ButtonSize = 'sm' | 'md' | 'lg'

export function Button({
  children,
  variant = 'primary',
  size = 'md',
  loading = false,
  disabled = false,
  icon,
  className = '',
  type = 'button',
  onClick
}: {
  children?: ReactNode
  variant?: ButtonVariant
  size?: ButtonSize
  loading?: boolean
  disabled?: boolean
  icon?: ReactNode
  className?: string
  type?: 'button' | 'submit'
  onClick?: () => void
}): React.ReactElement {
  return (
    <button
      type={type}
      className={`btn btn-${variant} btn-${size} ${className}`}
      disabled={disabled || loading}
      onClick={onClick}
    >
      {loading ? <Loader2 size={16} className="spin" /> : icon}
      {children ? <span>{children}</span> : null}
    </button>
  )
}

export function IconButton({
  title,
  onClick,
  children,
  danger = false,
  className = ''
}: {
  title: string
  onClick?: () => void
  children: ReactNode
  danger?: boolean
  className?: string
}): React.ReactElement {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      className={`icon-btn ${danger ? 'icon-btn-danger' : ''} ${className}`}
      onClick={(event) => {
        event.stopPropagation()
        onClick?.()
      }}
    >
      {children}
    </button>
  )
}

export function Card({
  title,
  subtitle,
  actions,
  children,
  className = '',
  bodyClassName = '',
  flush = false
}: {
  title?: ReactNode
  subtitle?: ReactNode
  actions?: ReactNode
  children: ReactNode
  className?: string
  bodyClassName?: string
  flush?: boolean
}): React.ReactElement {
  return (
    <section className={`card ${className}`}>
      {title || actions ? (
        <header className="card-head">
          <div>
            {title ? <h2 className="card-title">{title}</h2> : null}
            {subtitle ? <p className="card-subtitle">{subtitle}</p> : null}
          </div>
          {actions ? <div className="card-actions">{actions}</div> : null}
        </header>
      ) : null}
      <div className={`${flush ? '' : 'card-body'} ${bodyClassName}`}>{children}</div>
    </section>
  )
}

export function Modal({
  title,
  subtitle,
  onClose,
  children,
  footer,
  width = 560,
  className = ''
}: {
  title: ReactNode
  subtitle?: ReactNode
  onClose: () => void
  children: ReactNode
  footer?: ReactNode
  width?: number
  className?: string
}): React.ReactElement {
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])

  return createPortal(
    <div className="modal-overlay" onMouseDown={onClose}>
      <div
        className={`modal ${className}`}
        style={{ width }}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header className="modal-head">
          <div>
            <h2>{title}</h2>
            {subtitle ? <p>{subtitle}</p> : null}
          </div>
          <IconButton title={t("关闭")} onClick={onClose}>
            <X size={18} />
          </IconButton>
        </header>
        <div className="modal-body">{children}</div>
        {footer ? <footer className="modal-foot">{footer}</footer> : null}
      </div>
    </div>,
    document.body
  )
}

export function Field({
  label,
  hint,
  error,
  children,
  className = ''
}: {
  label?: ReactNode
  hint?: ReactNode
  error?: ReactNode
  children: ReactNode
  className?: string
}): React.ReactElement {
  return (
    <label className={`field ${className}`}>
      {label ? <span className="field-label">{label}</span> : null}
      {children}
      {error ? <span className="field-error">{error}</span> : hint ? <span className="field-hint">{hint}</span> : null}
    </label>
  )
}

export function TextInput({
  value,
  onChange,
  placeholder,
  type = 'text',
  min,
  max,
  step,
  autoFocus,
  disabled,
  maxLength,
  onKeyDown
}: {
  value: string | number
  onChange: (value: string) => void
  placeholder?: string
  type?: string
  min?: number | string
  max?: number | string
  step?: number
  autoFocus?: boolean
  disabled?: boolean
  maxLength?: number
  onKeyDown?: (event: React.KeyboardEvent<HTMLInputElement>) => void
}): React.ReactElement {
  return (
    <input
      className="input"
      type={type}
      value={value}
      min={min}
      max={max}
      step={step}
      placeholder={placeholder}
      autoFocus={autoFocus}
      disabled={disabled}
      maxLength={maxLength}
      onChange={(event) => onChange(event.target.value)}
      onKeyDown={onKeyDown}
    />
  )
}

export function TextArea({
  value,
  onChange,
  placeholder,
  maxLength,
  rows = 3
}: {
  value: string
  onChange: (value: string) => void
  placeholder?: string
  maxLength?: number
  rows?: number
}): React.ReactElement {
  return (
    <textarea
      className="input textarea"
      value={value}
      rows={rows}
      maxLength={maxLength}
      placeholder={placeholder}
      onChange={(event) => onChange(event.target.value)}
    />
  )
}

export function SelectInput({
  value,
  onChange,
  children,
  disabled
}: {
  value: string
  onChange: (value: string) => void
  children: ReactNode
  disabled?: boolean
}): React.ReactElement {
  return (
    <select
      className="input select"
      value={value}
      disabled={disabled}
      onChange={(event) => onChange(event.target.value)}
    >
      {children}
    </select>
  )
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  size = 'md'
}: {
  value: T
  options: Array<{ value: T; label: ReactNode }>
  onChange: (value: T) => void
  size?: 'sm' | 'md'
}): React.ReactElement {
  return (
    <div className={`segmented segmented-${size}`}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          className={value === option.value ? 'active' : ''}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}

export function Toggle({
  checked,
  onChange,
  ariaLabel,
  label
}: {
  checked: boolean
  onChange: (checked: boolean) => void
  ariaLabel?: string
  label?: ReactNode
}): React.ReactElement {
  return (
    <button
      type="button"
      className={`toggle ${checked ? 'on' : ''}`}
      aria-pressed={checked}
      aria-label={ariaLabel}
      onClick={() => onChange(!checked)}
    >
      <span className="toggle-track">
        <span className="toggle-thumb" />
      </span>
      {label ? <span className="toggle-label">{label}</span> : null}
    </button>
  )
}

export function Badge({
  children,
  tone = 'neutral'
}: {
  children: ReactNode
  tone?: 'neutral' | 'up' | 'down' | 'warn' | 'info' | 'success'
}): React.ReactElement {
  return <span className={`badge badge-${tone}`}>{children}</span>
}

export function Spinner({ label }: { label?: string }): React.ReactElement {
  return (
    <span className="spinner">
      <Loader2 size={18} className="spin" />
      {label ? <span>{label}</span> : null}
    </span>
  )
}

export function EmptyState({
  icon,
  title,
  description,
  action
}: {
  icon?: ReactNode
  title: string
  description?: string
  action?: ReactNode
}): React.ReactElement {
  return (
    <div className="empty-state">
      {icon ? <div className="empty-icon">{icon}</div> : null}
      <h3>{title}</h3>
      {description ? <p>{description}</p> : null}
      {action ? <div className="empty-action">{action}</div> : null}
    </div>
  )
}

export function ProgressBar({
  value,
  tone = 'primary'
}: {
  value: number
  tone?: 'primary' | 'success' | 'warn'
}): React.ReactElement {
  const width = Math.max(0, Math.min(100, value * 100))
  return (
    <div className={`progress progress-${tone}`}>
      <span style={{ width: `${width}%` }} />
    </div>
  )
}

export function ToastHost(): React.ReactElement | null {
  const toast = useApp((state) => state.toast)
  const clearToast = useApp((state) => state.clearToast)

  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(clearToast, 4200)
    return () => clearTimeout(timer)
  }, [toast, clearToast])

  if (!toast) return null
  const Icon = toast.tone === 'success' ? Check : toast.tone === 'error' ? AlertCircle : Info
  return createPortal(
    <div className={`toast toast-${toast.tone}`} role="status">
      <Icon size={18} />
      <span>{localizeGeneratedText(toast.text)}</span>
      <button type="button" aria-label={t("关闭提示")} onClick={clearToast}>
        <X size={14} />
      </button>
    </div>,
    document.body
  )
}
