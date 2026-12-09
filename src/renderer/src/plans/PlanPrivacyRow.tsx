import React from 'react'
import { t } from '@shared/i18n'
import { PrivacyEye, PrivacyScope, usePrivacyVisibility } from '../components/Privacy'
import { AiRecordLock } from '../components/AiActionPanel'

export function PlanRowTitle({ title }: { title: string }): React.ReactElement {
  const { hidden } = usePrivacyVisibility()
  return hidden ? (
    <span className="plan-row-title blurred" aria-hidden="true">{title}</span>
  ) : <span className="plan-row-title">{title}</span>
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
        {children}
        <PrivacyEye label={t('计划标题')} />
        <AiRecordLock recordKey={'plan:' + planId} />
      </li>
    </PrivacyScope>
  )
}
