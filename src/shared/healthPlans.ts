import { addDays, isDoneRecord } from './plans'
import type { AppState, Plan } from './types'
import type { HealthFollowUp, HealthPlanLink } from './healthTypes'

export function healthFollowUp(plan: Plan): HealthFollowUp | undefined {
  if (plan.healthFollowUp === 'none') return undefined
  if (plan.healthFollowUp === 'exam' || plan.healthFollowUp === 'visit') return plan.healthFollowUp
  if (/体检|健康检查|\b(?:medical exam|check[- ]?up)\b/i.test(plan.title)) return 'exam'
  if (/就医|门诊|看病|复诊|\b(?:doctor'?s? (?:visit|appointment)|medical visit)\b/i.test(plan.title)) return 'visit'
  return undefined
}

export function sameHealthPlan(a: HealthPlanLink | undefined, b: HealthPlanLink): boolean {
  return a?.planId === b.planId && a.date === b.date
}

export function pendingHealthPlans(
  state: Pick<AppState, 'plans' | 'checkins' | 'health'>,
  today: string
): Array<HealthPlanLink & { kind: HealthFollowUp; title: string }> {
  const plans = new Map(state.plans.map((plan) => [plan.id, plan]))
  const since = addDays(today, -30)
  return state.checkins.flatMap((record) => {
    const completed = record.completedDate || record.date
    if (!isDoneRecord(record) || completed < since || completed > today) return []
    const plan = plans.get(record.planId)
    const kind = plan && healthFollowUp(plan)
    const link = { planId: record.planId, date: record.date }
    if (!plan || !kind || state.health.records.some((item) => sameHealthPlan(item.plan, link))) return []
    return [{ ...link, kind, title: plan.title }]
  }).sort((a, b) => b.date.localeCompare(a.date))
}
