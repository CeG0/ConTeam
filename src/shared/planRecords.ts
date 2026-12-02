import { t } from "./i18n"
import type { Checkin, PlanProgressEntry } from './types'

export const MAX_PROGRESS_ENTRIES = 200
export const MAX_PLAN_NOTE_LENGTH = 2000

export function completionSummary(record: Pick<Checkin, 'note' | 'progress'>): string {
  const lines = (record.progress || []).map((entry, index) => t("推进{0}：{1}", {"0": index + 1, "1": entry.text}))
  if (record.note) lines.push(lines.length ? t("完成总结：{0}", {"0": record.note}) : record.note)
  return lines.join('\n')
}

/** Preserve entry identity/timestamps while editing; reject stale or forged entries. */
export function editProgress(
  input: Array<{ id: string; text: string }>,
  existing: PlanProgressEntry[],
  now: string
): PlanProgressEntry[] {
  if (!Array.isArray(input) || input.length > MAX_PROGRESS_ENTRIES) {
    throw new Error(t("每次计划最多保留 {0} 条推进记录", {"0": MAX_PROGRESS_ENTRIES}))
  }
  const byId = new Map(existing.map((entry) => [entry.id, entry]))
  const seen = new Set<string>()
  return input.map((entry) => {
    const old = entry && byId.get(entry.id)
    if (!old || seen.has(entry.id)) throw new Error(t("推进记录已变化，请关闭后重新打开"))
    seen.add(entry.id)
    const text = typeof entry.text === 'string' ? entry.text.trim() : ''
    if (!text || text.length > MAX_PLAN_NOTE_LENGTH) {
      throw new Error(t("推进内容需为 1–{0} 个字符", {"0": MAX_PLAN_NOTE_LENGTH}))
    }
    return { ...old, text, updatedAt: old.text === text ? old.updatedAt : now }
  })
}
