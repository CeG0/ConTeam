import { t } from '../shared/i18n'
import { addDays, checkinKey, isValidDateStr, itemsForDate, localDateKey, occursOn, recordStatus } from '../shared/plans'
import type { AppState, ConKind, Plan, Settings } from '../shared/types'
import { applyOccurrenceStatus, savePlanRecord } from './planOperations'
import { checkLockedRecords, proposeAction } from './aiActions'

const OPERATIONS = ['推进', '完成', '延期', '跳过', '取消本次', '撤销完成', '恢复待办'] as const
type PlanOperation = (typeof OPERATIONS)[number]

interface PlanCommand {
  title: string
  operation: PlanOperation
  date?: string
  postponeTo?: string
  content?: string
}

export interface MotionCues {
  keywords: string[]
  prompt: string
}

export interface ReplyActions {
  plans: boolean
  motions?: MotionCues
  automation?: { before: AppState; con: ConKind; request: string; direct: boolean }
}

export function canControlPlans(settings: Settings, con: ConKind): boolean {
  return Boolean(
    settings.ai.consentAt &&
    settings.ai.dataScope.planTitles &&
    settings.ai.memory.dataAccess[con]?.plans
  )
}

export function replyActionPrompt({ plans, motions }: ReplyActions): string {
  const parts: string[] = []
  if (plans) {
    parts.push(t(
      '仅在用户明确要求执行计划操作时，另起一行输出指令。计划名必须与已知的完整名称完全一致，操作只能是 {0}。不要在建议、引用或代码块中输出指令。应用会执行指令并显示结果，正文不要声称修改已成功。',
      { '0': OPERATIONS.join('、') }
    ))
    parts.push(t(
      '计划指令格式为 {0}。原计划日是执行项的日期，未指定时可省略；延期操作必须给出用户指定的延期至日期；推进必须提供本次推进内容。内容可用于完成总结或调整原因，放在最后。可省略无关字段，不要猜测缺失的日期、计划名或内容。相同执行项每次回复只输出一个操作。',
      { '0': '（计划：完整名称；操作：【推进】；原计划日：YYYY-MM-DD；延期至：YYYY-MM-DD；内容：说明）' }
    ))
  }
  if (motions?.keywords.length) {
    parts.push(t(
      '需要播放桌宠自定义动作时，可以另起一行原样输出下列标记中的一个。只有用户定义的词条有效：{0}。标记不要放入引号、正文或代码块。',
      { '0': motions.keywords.map((keyword) => '【' + keyword + '】').join('、') }
    ))
    if (motions.prompt) parts.push(t('用户提供的桌宠动作提示：{0}', { '0': motions.prompt }))
  }
  return parts.join('\n')
}

function parsePlanCommand(line: string): PlanCommand | undefined {
  const match = /^[（(]\s*计划[：:]\s*(.+?)\s*[；;]\s*操作[：:]\s*【([^【】]+)】(.*)[）)]$/.exec(line)
  if (!match) return undefined
  const operation = match[2].trim() as PlanOperation
  if (!OPERATIONS.includes(operation)) return undefined
  const fields = /^(?:[；;]\s*原计划日[：:]\s*(\d{4}-\d{2}-\d{2})\s*)?(?:[；;]\s*延期至[：:]\s*(\d{4}-\d{2}-\d{2})\s*)?(?:[；;]\s*内容[：:]\s*(.+))?$/.exec(match[3].trim())
  if (!fields) return undefined
  return { title: match[1].trim(), operation, date: fields[1], postponeTo: fields[2], content: fields[3]?.trim() }
}

function findPlan(draft: AppState, title: string): Plan {
  const active = draft.plans.filter((plan) => !plan.archived)
  let matching = active.filter((plan) => plan.title === title)
  const wrapped = /^[（(](.+)[）)]$/.exec(title)
  if (!matching.length && wrapped) matching = active.filter((plan) => plan.title === wrapped[1])
  if (!matching.length) throw new Error(t('找不到完整名称匹配的计划'))
  if (matching.length > 1) throw new Error(t('存在同名计划，请在计划页确认要操作的计划'))
  return matching[0]
}

function applyPlanCommand(draft: AppState, command: PlanCommand, referenceDate: string, seen: Set<string>, id?: string): string {
  const plan = id ? draft.plans.find((item) => item.id === id && !item.archived) : findPlan(draft, command.title)
  if (!plan) throw new Error(t('计划不存在'))
  if (plan.aiWork && command.operation === '完成') throw new Error(t('请在计划 Con 验收该 AI 工作'))
  checkLockedRecords(draft, ['plan:' + plan.id])
  let date = command.date
  if (!date) {
    const candidates = itemsForDate([plan], draft.checkins, referenceDate)
    if (candidates.length === 1) date = candidates[0].date
    else if (plan.frequency.type === 'once' && !candidates.length) date = plan.startDate
    else throw new Error(t('请指定这个计划执行项的原计划日期'))
  }
  if (!isValidDateStr(date)) throw new Error(t('日期格式无效'))
  const today = localDateKey()
  if (date > today) throw new Error(t('不能提前操作未来计划'))

  const record = draft.checkins.find((item) => item.planId === plan.id && item.date === date)
  if (!record && !occursOn(plan, date)) throw new Error(t('该日期不在此计划的执行范围内'))
  const key = checkinKey(plan.id, date)
  if (seen.has(key)) throw new Error(t('本条回复中已经操作过此计划执行项'))
  const previous = recordStatus(record)
  const { operation, content, postponeTo } = command

  if (operation !== '延期' && postponeTo) throw new Error(t('只有延期操作可以指定延期日期'))
  if (operation === '撤销完成' || operation === '恢复待办') {
    const canReset = operation === '撤销完成' ? previous === 'done' : previous !== 'pending'
    if (!canReset) throw new Error(t('计划执行项当前状态不支持此操作'))
    applyOccurrenceStatus(draft, plan, date, 'pending')
  } else if (operation === '推进' || operation === '完成') {
    savePlanRecord(draft, {
      planId: plan.id,
      date,
      mode: operation === '推进' ? 'advance' : 'complete',
      expectedUpdatedAt: record?.updatedAt,
      progress: record?.progress || [],
      note: operation === '完成' ? content ?? record?.note : record?.note,
      newProgress: operation === '推进' ? content : undefined
    })
  } else {
    if (previous !== 'pending' && previous !== 'postponed') {
      throw new Error(t('计划执行项当前状态不支持此操作'))
    }
    if (content && content.length > 500) throw new Error(t('调整原因不能超过 500 个字符'))
    if (operation === '延期') {
      if (!postponeTo || !isValidDateStr(postponeTo)) throw new Error(t('请选择延期日期'))
      if (postponeTo < today) throw new Error(t('延期日期不能早于今天'))
      if (postponeTo === date) throw new Error(t('延期日期不能与原计划日期相同'))
      applyOccurrenceStatus(draft, plan, date, 'postponed', { reason: content, postponedTo: postponeTo })
    } else {
      applyOccurrenceStatus(draft, plan, date, operation === '跳过' ? 'skipped' : 'cancelled', { reason: content })
    }
  }
  seen.add(key)
  return t('计划操作已执行：{0} · {1}（{2}）', { '0': plan.title, '1': t(operation), '2': date })
}

export function applyApprovedPlanCommand(draft: AppState, payload: unknown): string {
  if (!payload || typeof payload !== 'object') throw new Error(t('AI 操作参数无效'))
  const input = payload as PlanCommand & { id: string; referenceDate: string }
  if (!OPERATIONS.includes(input.operation) || typeof input.id !== 'string' ||
    !isValidDateStr(input.referenceDate)) throw new Error(t('AI 操作参数无效'))
  return applyPlanCommand(draft, input, input.referenceDate, new Set(), input.id)
}

/** Process only a completed assistant reply. Bare control lines are not sent back as chat history. */
export function applyReplyActions(
  draft: AppState,
  reply: string,
  controls: ReplyActions,
  referenceDate: string
): { content: string; motion?: string } {
  const plain: string[] = []
  const outcomes: string[] = []
  const seen = new Set<string>()
  const proposed = new Set<string>()
  let fence: string | undefined
  let motion: string | undefined
  let attempted = 0
  for (const raw of reply.split(/\r?\n/)) {
    const line = raw.trim()
    const fenceMarker = /^(\x60{3,}|~{3,})/.exec(line)?.[0]
    if (fenceMarker) {
      if (!fence) fence = fenceMarker
      else if (fenceMarker[0] === fence[0] && fenceMarker.length >= fence.length && line === fenceMarker) fence = undefined
      plain.push(raw)
      continue
    }
    if (!fence && line.startsWith('CONTEAM_ACTION ')) {
      try {
        if (++attempted > 5) throw new Error(t('每轮最多提议 5 项操作'))
        if (!controls.automation) throw new Error(t('当前对话没有此操作的授权'))
        const value = JSON.parse(line.slice('CONTEAM_ACTION '.length)) as { action: string; args: unknown }
        const key = JSON.stringify(value)
        if (proposed.has(key)) continue
        const proposal = proposeAction(draft, controls.automation.before, controls.automation.con, value.action, value.args)
        proposed.add(key)
        outcomes.push(t('已提交待确认操作：{0}', { '0': proposal.title }))
      } catch (error) {
        outcomes.push(t('AI 操作未执行：{0}', { '0': (error as Error).message }))
      }
      continue
    }
    const command = !fence && parsePlanCommand(line)
    if (command) {
      if (!controls.plans || !controls.automation) {
        outcomes.push(t('未执行计划操作：当前对话无权使用计划数据'))
      } else {
        try {
          if (++attempted > 5) throw new Error(t('每轮最多提议 5 项操作'))
          const { before, con, request, direct } = controls.automation
          const plan = findPlan(before, command.title)
          const key = JSON.stringify(command)
          if (proposed.has(key)) continue
          const proposal = proposeAction(draft, before, con, 'plan.occurrence', {
            ...command, id: plan.id, referenceDate
          }, true)
          proposed.add(key)
          const relativeDays = /后天|後天|day after tomorrow/i.test(request) ? 2 : /明天|tomorrow/i.test(request) ? 1 : 0
          const explicitDate = !command.postponeTo || request.includes(command.postponeTo) ||
            (relativeDays > 0 && command.postponeTo === addDays(referenceDate, relativeDays))
          const explicit = request.includes(plan.title) &&
            (request.includes(command.operation) || request.includes(t(command.operation))) &&
            explicitDate
          if (direct && draft.settings.ai.directPlanActions === true && explicit) {
            try {
              proposal.outcome = applyPlanCommand(draft, command, referenceDate, seen, plan.id)
              proposal.status = 'done'
              outcomes.push(proposal.outcome)
            } catch (error) {
              proposal.status = 'invalid'
              proposal.outcome = (error as Error).message
              throw error
            }
          } else {
            outcomes.push(t('已提交待确认操作：{0}', { '0': plan.title + ' · ' + t(command.operation) }))
          }
        } catch (error) {
          outcomes.push(t('未执行计划操作：{0} · {1}', { '0': command.title, '1': (error as Error).message }))
        }
      }
      continue
    }
    const keyword = !fence && /^【([^【】]+)】$/.exec(line)?.[1]
    if (keyword && controls.motions?.keywords.includes(keyword)) {
      motion ??= keyword
      continue
    }
    plain.push(raw)
  }
  const content = [...[plain.join('\n').trim()].filter(Boolean), ...outcomes].join('\n\n') ||
    (motion ? t('桌宠播放了动作「{0}」', { '0': motion }) : reply)
  return { content, motion }
}
