import { t } from "../shared/i18n"
import type {
  AppState,
  NavigatePayload,
  PetBubble,
  PlanCheckItem
} from '../shared/types'
import { isInQuietHours, localDateKey, minutesOfDay } from '../shared/plans'
import { buildDerived, syncPortfolio } from './portfolio'
import type { StoreService } from './store'
import type { PetManager } from './petManager'
import { showSystemNotification } from './notifications'
import {
  addNotification,
  addReminderLog,
  countTaskReminders,
  lastTaskReminderAt
} from './notificationCenter'

export interface SchedulerDeps {
  getState: () => AppState
  isLoggedIn: () => boolean
  isLocked: () => boolean
  store: StoreService
  pet: PetManager
  openMain: (payload?: NavigatePayload) => void
  broadcast: () => void
}

function id(prefix = 'reminder'): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`
}

function priorityWeight(priority: PlanCheckItem['priority']): number {
  return priority === 'high' ? 0 : priority === 'low' ? 2 : 1
}

export class Scheduler {
  private timer: NodeJS.Timeout | null = null
  private ticking = false

  constructor(private readonly deps: SchedulerDeps) {}

  start(): void {
    if (this.timer) return
    this.timer = setInterval(() => {
      void this.tick().catch((error) => console.error('[scheduler]', error))
    }, 30_000)
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
  }

  async tick(now = new Date()): Promise<void> {
    if (this.ticking) return
    this.ticking = true
    try {
      if (!this.deps.isLoggedIn() || this.deps.isLocked()) return
      let state = this.deps.getState()
      let settings = state.settings
      const today = localDateKey(now)
      const currentMinutes = now.getHours() * 60 + now.getMinutes()

      const latestSnapshot = state.snapshots[state.snapshots.length - 1]
      if (!latestSnapshot || latestSnapshot.date !== today) {
        await this.deps.store.mutate((draft) => syncPortfolio(draft, now))
        state = this.deps.getState()
        settings = state.settings
        this.deps.broadcast()
      }

      if (settings.reminders.mutedDate === today) return
      if (
        isInQuietHours(
          now,
          settings.reminders.quietStart,
          settings.reminders.quietEnd
        )
      )
        return

      await this.deliverDueSnoozes(state, now)
      if (await this.maybeDailyReview(state, now, currentMinutes)) return
      if (await this.maybeEconomyReminder(state, now, currentMinutes)) return
      await this.maybeTaskReminder(state, now)
    } finally {
      this.ticking = false
    }
  }

  private actionsFor(
    kind: 'daily-review' | 'task' | 'economy'
  ): PetBubble['actions'] {
    const actions: PetBubble['actions'] = []
    if (kind === 'daily-review') {
      actions.push({ id: 'open-plans', label: t("去勾选"), kind: 'open-plans' })
      actions.push({
        id: 'add-transaction',
        label: t("记一笔"),
        kind: 'add-transaction'
      })
    } else if (kind === 'task') {
      actions.push({ id: 'open-plans', label: t("去打卡"), kind: 'open-plans' })
    } else {
      actions.push({
        id: 'add-transaction',
        label: t("记一笔"),
        kind: 'add-transaction'
      })
    }
    actions.push({ id: 'snooze', label: t("稍后15分钟"), kind: 'snooze' })
    actions.push({ id: 'dismiss', label: t("关闭"), kind: 'dismiss' })
    return actions
  }

  private bubbleForNotification(
    title: string,
    body: string,
    kind: 'daily-review' | 'task' | 'economy'
  ): PetBubble {
    return {
      id: id('bubble'),
      title,
      text: body,
      actions: this.actionsFor(kind),
      autoHideMs: kind === 'task' ? 15_000 : 25_000,
      tone: kind === 'task' ? 'info' : 'warn'
    }
  }

  private async deliverDueSnoozes(state: AppState, now: Date): Promise<void> {
    const due = state.notifications
      .filter(
        (item) =>
          !item.read &&
          item.snoozedUntil &&
          Date.parse(item.snoozedUntil) <= now.getTime()
      )
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    const notification = due[0]
    if (!notification) return
    await this.deps.store.mutate((draft) => {
      const target = draft.notifications.find(
        (item) => item.id === notification.id
      )
      if (target) {
        target.snoozedUntil = undefined
        target.deliveredAt = now.toISOString()
      }
    })
    this.deps.broadcast()
    const kind =
      notification.kind === 'daily-review' || notification.kind === 'economy'
        ? notification.kind
        : 'task'
    const bubble = this.bubbleForNotification(
      notification.title,
      notification.body,
      kind
    )
    this.deps.pet.sendBubble(bubble)
    if (kind !== 'task') {
      showSystemNotification(notification.title, notification.body, () =>
        this.deps.openMain({ page: 'plans' })
      )
    }
  }

  private async maybeDailyReview(
    state: AppState,
    now: Date,
    currentMinutes: number
  ): Promise<boolean> {
    const settings = state.settings
    const today = localDateKey(now)
    if (settings.reminders.lastDailyCheckinDate === today) return false
    if (currentMinutes < minutesOfDay(settings.reminders.dailyCheckin))
      return false

    const summary = buildDerived(state, now).planSummary
    const economicsMissing =
      settings.reminders.economyReminders &&
      !state.transactions.some((item) => item.date === today)
    if (
      !summary.todayUnfinished.length &&
      !summary.recentMissed.length &&
      !economicsMissing
    ) {
      return false
    }

    const titles = summary.todayUnfinished
      .slice(0, 2)
      .map((item) => `「${item.title}」`)
      .join('、')
    const parts: string[] = []
    if (summary.todayUnfinished.length) {
      parts.push(
        t("今天还有 {0} 项计划待处理{1}。", {"0": summary.todayUnfinished.length, "1": titles ? `：${titles}` : ''})
      )
    }
    if (summary.recentMissed.length) {
      parts.push(
        t("另外有 {0} 项近几天的计划未勾选，有已完成但忘记勾选的么？", {"0": summary.recentMissed.length})
      )
    }
    if (economicsMissing) parts.push(t("今天还没有记录消费或收入。"))
    const body = parts.join(' ')
    const dedupeKey = `daily-review|${today}`

    let created = false
    await this.deps.store.mutate((draft) => {
      const notification = addNotification(draft, {
        kind: 'daily-review',
        title: t("ConTeam · 今日复盘"),
        body,
        page: 'plans',
        dedupeKey,
        date: today
      })
      draft.settings.reminders.lastDailyCheckinDate = today
      if (notification) {
        addReminderLog(draft, 'daily-review')
        created = true
      }
    })
    this.deps.broadcast()
    if (!created) return true
    this.deps.pet.sendBubble(
      this.bubbleForNotification(t("ConTeam · 今日复盘"), body, 'daily-review')
    )
    showSystemNotification(t("ConTeam · 今日复盘"), body, () =>
      this.deps.openMain({ page: 'plans' })
    )
    return true
  }

  private async maybeEconomyReminder(
    state: AppState,
    now: Date,
    currentMinutes: number
  ): Promise<boolean> {
    const settings = state.settings
    const today = localDateKey(now)
    const reviewMinutes = minutesOfDay(settings.reminders.dailyCheckin)
    if (currentMinutes >= reviewMinutes) return false
    if (currentMinutes < 9 * 60 || currentMinutes >= 19 * 60) return false
    if (!settings.reminders.economyReminders) return false
    if (settings.reminders.lastEconomyDate === today) return false
    if (state.transactions.some((item) => item.date === today)) return false

    const body =
      t("今天还没有记录消费或收入，花一分钟记一笔吧；有理财的话也看看今天的涨跌。")
    let created = false
    await this.deps.store.mutate((draft) => {
      const notification = addNotification(draft, {
        kind: 'economy',
        title: t("经济Con · 记账提醒"),
        body,
        page: 'economy',
        dedupeKey: `economy|${today}`,
        date: today
      })
      draft.settings.reminders.lastEconomyDate = today
      if (notification) {
        addReminderLog(draft, 'economy')
        created = true
      }
    })
    this.deps.broadcast()
    if (!created) return true
    this.deps.pet.sendBubble(
      this.bubbleForNotification(t("经济Con"), body, 'economy')
    )
    return true
  }

  private async maybeTaskReminder(state: AppState, now: Date): Promise<void> {
    const settings = state.settings
    if (!settings.pet.periodicReminder) return
    const summary = buildDerived(state, now).planSummary
    const seen = new Set<string>()
    const candidates: PlanCheckItem[] = []
    for (const item of [...summary.todayUnfinished, ...summary.overdue]) {
      const key = `${item.planId}|${item.date}`
      if (seen.has(key)) continue
      seen.add(key)
      candidates.push(item)
    }
    if (!candidates.length) return
    candidates.sort(
      (a, b) =>
        priorityWeight(a.priority) - priorityWeight(b.priority) ||
        a.currentDate.localeCompare(b.currentDate)
    )

    const nowMs = now.getTime()
    const eligible = candidates.find((item) => {
      if (
        countTaskReminders(state, item.planId, item.date) >=
        settings.reminders.maxPerTaskPerDay
      ) {
        return false
      }
      const lastAt = lastTaskReminderAt(state, item.planId)
      if (
        lastAt &&
        nowMs - Date.parse(lastAt) < settings.reminders.minGapMinutes * 60_000
      ) {
        return false
      }
      return true
    })
    if (!eligible) return

    const count = countTaskReminders(state, eligible.planId, eligible.date)
    const body = t("任务「{0}」还没完成，记得打卡哦。{1}{2}", {"0": eligible.title, "1": eligible.currentDate !== eligible.date
        ? t("（延期自 {0}）", {"0": eligible.date})
        : '', "2": eligible.reason ? t("（延期原因：{0}）", {"0": eligible.reason}) : ''})
    let created = false
    await this.deps.store.mutate((draft) => {
      const notification = addNotification(draft, {
        kind: 'task',
        title: t("计划提醒"),
        body,
        page: 'plans',
        dedupeKey: `task|${eligible.planId}|${eligible.date}|${count + 1}`,
        planId: eligible.planId,
        date: eligible.date
      })
      if (notification) {
        addReminderLog(draft, 'task', eligible.planId)
        draft.settings.reminders.lastPeriodicAt = now.toISOString()
        draft.settings.reminders.lastRemindedPlanId = eligible.planId
        created = true
      }
    })
    this.deps.broadcast()
    if (!created) return
    this.deps.pet.sendBubble(
      this.bubbleForNotification(t("计划提醒"), body, 'task')
    )
  }

  async snooze(minutes = 15): Promise<void> {
    if (!this.deps.isLoggedIn()) return
    const state = this.deps.getState()
    const latest = [...state.notifications]
      .filter((item) => !item.read)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      .at(-1)
    const until = new Date(
      Date.now() + Math.max(1, minutes) * 60_000
    ).toISOString()
    await this.deps.store.mutate((draft) => {
      const target = latest
        ? draft.notifications.find((item) => item.id === latest.id)
        : [...draft.notifications]
            .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
            .at(-1)
      if (target) target.snoozedUntil = until
    })
    this.deps.pet.clearBubble()
    this.deps.broadcast()
  }

  async muteToday(): Promise<void> {
    if (!this.deps.isLoggedIn()) return
    const today = localDateKey()
    await this.deps.store.mutate((draft) => {
      draft.settings.reminders.mutedDate = today
    })
    this.deps.pet.clearBubble()
    this.deps.broadcast()
  }

  async unmuteToday(): Promise<void> {
    await this.deps.store.mutate((draft) => {
      delete draft.settings.reminders.mutedDate
    })
    this.deps.broadcast()
  }

  async testDaily(): Promise<void> {
    if (!this.deps.isLoggedIn()) return
    const state = this.deps.getState()
    const summary = buildDerived(state).planSummary
    const body = t("今天还有 {0} 项计划待处理{1}。有已完成但忘记勾选的吗？", {"0": summary.todayUnfinished.length, "1": summary.recentMissed.length
        ? t("，近几天还有 {0} 项未勾选", {"0": summary.recentMissed.length})
        : ''})
    const bubble = this.bubbleForNotification(
      t("测试 · 今日复盘"),
      body,
      'daily-review'
    )
    this.deps.pet.sendBubble(bubble)
    showSystemNotification(t("ConTeam · 测试提醒"), body, () =>
      this.deps.openMain({ page: 'plans' })
    )
  }

  async testPeriodic(): Promise<void> {
    if (!this.deps.isLoggedIn()) return
    const state = this.deps.getState()
    const summary = buildDerived(state).planSummary
    const item = summary.todayUnfinished[0] || summary.overdue[0]
    const body = item
      ? t("任务「{0}」还没完成，记得打卡哦。", {"0": item.title})
      : t("暂无未完成的计划。新建一个计划来试试提醒吧。")
    this.deps.pet.sendBubble(
      this.bubbleForNotification(t("测试 · 任务提醒"), body, 'task')
    )
  }
}
