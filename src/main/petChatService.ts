import { createHash, randomUUID } from 'node:crypto'
import type { AiService } from './ai'
import type { AppState } from '../shared/types'
import type { AiPreviewResult, BasicResult } from '../shared/api'
import type { AiMessage, PromptContext } from '../shared/prompts'
import { buildChatSystemMessage } from '../shared/prompts'
import { applyReplyActions, canControlPlans, replyActionPrompt, type MotionCues, type ReplyActions } from './aiReplyActions'
import { chatContextKey } from '../shared/memory'
import { associatedPetCon, petName, PET_MESSAGE_LIMIT, PET_REPLY_LIMIT, PET_REPLY_TOKENS, PET_HISTORY_LIMIT } from '../shared/petChat'
import { localDateKey } from '../shared/plans'
import { t } from '../shared/i18n'
import type { ChatAttachment } from '../shared/aiContracts'
import { addTurnMaterial, searchChatTurn } from './aiTurn'
import { searchForTurn, type SearchResult } from './aiWebSearch'
import { actionsPrompt } from './aiActions'

interface Deps {
  getState(): AppState
  mutate(update: (draft: AppState) => void): Promise<unknown>
  isUnlocked(): boolean
  context(): PromptContext
  ai: Pick<AiService, 'complete'>
  motionCues?: () => MotionCues | undefined
  playMotion?: (keyword: string) => void
  display(
    text: string,
    busy?: boolean,
    error?: boolean,
    truncated?: boolean,
    system?: boolean,
    search?: SearchResult
  ): void
}

export class PetChatService {
  private active: { id: string; key: string; controller: AbortController } | null = null
  constructor(private readonly deps: Deps) {}

  private controls(state: AppState): ReplyActions {
    const pet = state.settings.pet
    return {
      plans: pet.shareContext && canControlPlans(state.settings, associatedPetCon(pet)),
      motions: this.deps.motionCues?.()
    }
  }

  private key(state = this.deps.getState()): string {
    const con = associatedPetCon(state.settings.pet)
    return createHash('sha256')
      .update(
        JSON.stringify({
          pet: {
            name: petName(state.settings.pet),
            prompt: state.settings.pet.systemPrompt,
            share: state.settings.pet.shareContext,
            con: state.settings.pet.shareContext ? con : null
          },
          permissions: state.settings.pet.shareContext
            ? chatContextKey(state, con)
            : null,
          motions: this.deps.motionCues?.(),
          history: state.settings.ai.dataScope.history,
          consent: state.settings.ai.consentAt,
          language: state.settings.language,
          model: state.settings.ai.model,
          url: state.settings.ai.baseUrl,
          key: state.settings.ai.apiKeyEnc
        })
      )
      .digest('hex')
  }
  preview(): AiPreviewResult {
    const state = this.deps.getState(),
      name = petName(state.settings.pet)
    const system = [
      t(
        '你是名叫「{0}」的 ConTeam 桌宠伙伴。自然、友善、简洁地交谈；不声称已经修改账本、完成计划或执行现实操作。',
        { '0': name }
      ),
      t('只输出回复正文，无需再次添加名字前缀，界面会显示桌宠名称。'),
      t('优先完整回答核心问题。详细回复请分段，在输出预算内写完步骤和结论。'),
      state.settings.pet.systemPrompt.trim() ||
        t('关心用户的日常、目标和心情，适度鼓励；默认使用短段落，避免冗长说教。')
    ]
    if (state.settings.pet.shareContext) {
      const con = associatedPetCon(state.settings.pet)
      system.push(buildChatSystemMessage(this.deps.context(), con).content, actionsPrompt(state, con))
    }
    const controls = replyActionPrompt(this.controls(state))
    if (controls) system.push(controls)
    const history = state.settings.ai.dataScope.history
      ? state.petChat.filter((m) => m.contextKey === this.key(state)).slice(-12)
      : []
    return {
      systemPrompt: system.join('\n\n'),
      scope: state.settings.pet.shareContext
        ? { ...state.settings.ai.dataScope }
        : {
            notes: false,
            transactions: false,
            snapshots: false,
            planTitles: false,
            health: false,
            history: state.settings.ai.dataScope.history
          },
      historyCount: history.length,
      warnings: [
        state.settings.pet.shareContext
          ? t('桌宠仅使用当前模式对应 Con 已授权的数据；不读取其他 Con 的原始聊天或长期摘要。')
          : t('当前仅提供桌宠设定和问题，不附带资产、计划或饮食数据。'),
        t('桌宠记录独立保存在本机；启用聊天历史时仅发送权限兼容的最近 12 条消息。')
      ]
    }
  }
  cancel(showMessage = false): void {
    if (!this.active) return
    this.active.controller.abort()
    this.active = null
    if (showMessage && this.deps.isUnlocked() && this.deps.getState().settings.pet.enabled)
      this.deps.display(t('已停止生成'), false, false, false, true)
  }
  settingsChanged(): void {
    if (
      this.active &&
      (!this.deps.getState().settings.pet.enabled || this.active.key !== this.key())
    )
      this.cancel(true)
  }
  async clear(): Promise<void> {
    this.cancel()
    await this.deps.mutate((draft) => {
      draft.petChat = []
    })
    if (this.deps.isUnlocked())
      this.deps.display(t('桌宠对话已清空，开始新的聊天吧。'), false, false, false, true)
  }
  async send(raw: unknown, webSearch?: boolean, attachment?: ChatAttachment): Promise<BasicResult> {
    let job: NonNullable<PetChatService['active']> | null = null
    try {
      if (!this.deps.isUnlocked()) throw new Error(t('应用已锁定，请先解锁'))
      const state = this.deps.getState()
      if (!state.settings.pet.enabled) throw new Error(t('请先启用桌宠'))
      if (typeof raw !== 'string' || !raw.trim()) throw new Error(t('请输入聊天内容'))
      const text = raw.trim()
      if (text.length > PET_MESSAGE_LIMIT) throw new Error(t('桌宠消息最多 1000 个字符'))
      if (this.active) throw new Error(t('桌宠正在回复，请等待或停止当前请求'))
      if (!state.settings.ai.apiKeyEnc) throw new Error(t('请先在设置中配置 AI 接口和 API Key'))
      if (!state.settings.ai.consentAt) throw new Error(t('请先在隐私与数据中确认 AI 发送范围'))
      const profile = searchForTurn(state.settings.ai, webSearch)
      job = { id: randomUUID(), key: this.key(state), controller: new AbortController() }
      this.active = job
      const controls = this.controls(state)
      const referenceDate = localDateKey()
      const preview = this.preview()
      const history = state.settings.ai.dataScope.history
        ? state.petChat
            .filter((m) => m.contextKey === job!.key && !m.attachmentName)
            .slice(-12)
            .map(({ role, content }) => ({ role, content }))
        : []
      const messages: AiMessage[] = [
        { role: 'system', content: preview.systemPrompt },
        ...history,
        { role: 'user' as const, content: text }
      ]
      this.deps.display(t('正在思考…'), true, false, false, true)
      const search = profile ? await searchChatTurn(this.deps.ai, state.settings, profile, text,
        history.filter((message) => message.role === 'user').map((message) => message.content), job.controller.signal) : undefined
      let incomplete = false
      const reply = (
        await this.deps.ai.complete(state.settings, addTurnMaterial(messages, search, attachment), {
          signal: job.controller.signal,
          maxTokens: PET_REPLY_TOKENS,
          onIncomplete: () => { incomplete = true },
          kind: 'chat',
          requestId: `pet-${job.id}`
        })
      ).trim()
      const valid = (): boolean =>
        this.active === job &&
        !job!.controller.signal.aborted &&
        this.deps.isUnlocked() &&
        this.deps.getState().settings.pet.enabled &&
        this.key() === job!.key
      if (!valid()) {
        if (job.controller.signal.aborted || !this.deps.isUnlocked() || this.active !== job)
          return { ok: false }
        throw new Error(t('桌宠设置或数据权限已改变，请重新发送'))
      }
      if (!reply) throw new Error(t('AI 返回空内容，请重试'))
      let content = reply.slice(0, PET_REPLY_LIMIT)
      let truncated = incomplete || reply.length > PET_REPLY_LIMIT
      let motion: string | undefined
      const now = new Date().toISOString()
      await this.deps.mutate((draft) => {
        if (!valid()) throw new Error(t('已取消请求'))
        if (!truncated) {
          const result = applyReplyActions(draft, reply, {
            ...controls,
            automation: state.settings.pet.shareContext ? {
              before: state, con: associatedPetCon(state.settings.pet), request: text,
              direct: state.settings.ai.directPlanActions === true && !search && !attachment
            } : undefined
          }, referenceDate)
          truncated = result.content.length > PET_REPLY_LIMIT
          content = result.content.slice(0, PET_REPLY_LIMIT)
          motion = result.motion
        }
        draft.petChat = [
          ...draft.petChat,
          {
            id: `pet-user-${job!.id}`,
            role: 'user' as const,
            content: text,
            attachmentName: attachment?.name,
            createdAt: now,
            contextKey: job!.key
          },
          {
            id: `pet-assistant-${job!.id}`,
            role: 'assistant' as const,
            content,
            attachmentName: attachment?.name,
            sources: search?.sources,
            searchedAt: search?.searchedAt,
            createdAt: now,
            contextKey: job!.key,
            truncated: truncated || undefined
          }
        ].slice(-PET_HISTORY_LIMIT)
      })
      if (!valid()) return { ok: false }
      if (search) this.deps.display(content, false, false, truncated, false, search)
      else this.deps.display(content, false, false, truncated)
      if (motion) this.deps.playMotion?.(motion)
      return { ok: true }
    } catch (error) {
      if (job && (job.controller.signal.aborted || this.active !== job || !this.deps.isUnlocked()))
        return { ok: false }
      const message = (error as Error).message || t('AI 请求失败')
      if ((job ? this.active === job : !this.active) && this.deps.isUnlocked())
        this.deps.display(message, false, true)
      return { ok: false, error: message }
    } finally {
      if (job && this.active === job) this.active = null
    }
  }
}
