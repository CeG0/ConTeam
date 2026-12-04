import React from 'react'
import { t } from '@shared/i18n'
import { PrivacyEye, PrivacyScope, usePrivacyVisibility } from '../components/Privacy'

function PlanRowContent({ children }: { children: React.ReactNode }): React.ReactElement {
  const { hidden } = usePrivacyVisibility()
  return (
    <>
      {hidden ? <span className="plan-row-placeholder">{t('计划内容已隐藏')}</span> : children}
      <PrivacyEye label={t('计划内容')} />
    </>
  )
}

export function PlanPrivacyRow({
  planId,
  className,
  children
}: {
  planId: string
  className?: string
  children: React.ReactNode
}): React.ReactElement {
  return (
    <PrivacyScope setting="hidePlans" scopeId={planId}>
      <li className={className}>
        <PlanRowContent>{children}</PlanRowContent>
      </li>
    </PrivacyScope>
  )
}
