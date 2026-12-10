import { PrivacyScope, PrivacyEye, PrivateRegion } from '../components/Privacy'
import { t } from '@shared/i18n'
import React, { useEffect, useRef, useState } from 'react'
import { Bot, History, Plus, RotateCcw, Send, Settings2, Square, Trash2, User } from 'lucide-react'
import type { ChatArchive, ConKind } from '@shared/types'
import { CON_LABELS } from '@shared/memory'
import { CHAT_INPUT_CHARS } from '@shared/chat'
import { api, errorText } from '../lib/api'
import { useApp } from '../lib/store'
import { formatDateTime, formatTime } from '../lib/format'
import { Badge, Button, Card, IconButton, Modal } from '../components/ui'
import { AiActionPanel } from '../components/AiActionPanel'
import { AttachmentPreview, ChatSources, ChatToolButtons, useChatTools } from '../components/AiChatTools'

const SUGGESTIONS = [
  t('今天资产变化怎么样？'),
  t('我的储蓄结构合理吗？'),
  t('结合今日消费给我一些建议')
]

export function AiChat({ con = 'economy', healthRecordId, initialPrompt }: {
  con?: ConKind
  healthRecordId?: string
  initialPrompt?: string
}): React.ReactElement {
  const state = useApp((store) => store.state)
  const activeStreaming = useApp((store) => store.streaming)
  const streaming = activeStreaming?.con === con ? activeStreaming : null
  const setState = useApp((store) => store.setState)
  const startStreaming = useApp((store) => store.startStreaming)
  const stopStreaming = useApp((store) => store.stopStreaming)
  const showToast = useApp((store) => store.showToast)
  const openModal = useApp((store) => store.openModal)
  const [input, setInputValue] = useState(initialPrompt || '')
  const [relatedRecordId, setRelatedRecordId] = useState(healthRecordId)
  const inputVersion = useRef(0)
  const pendingSend = useRef(false)
  const setInput = (value: string): void => {
    inputVersion.current += 1
    setInputValue(value)
  }
  const tools = useChatTools(state?.settings.ai.webSearch, (message) => showToast(message, 'error'))
  const [sending, setSending] = useState(false)
  const [archiveOpen, setArchiveOpen] = useState(false)
  const [viewArchiveId, setViewArchiveId] = useState<string | null>(null)
  const scrollRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const element = scrollRef.current
    if (element) element.scrollTop = element.scrollHeight
  }, [state?.chat.length, streaming?.text])

  if (!state) return <div />
  const hasKey = state.settings.ai.hasKey
  const hasConsent = Boolean(state.settings.ai.consentAt)
  const conMessages = state.chat.filter((item) => (item.con || 'economy') === con)
  const archives = state.chatArchives.filter((item) => (item.con || 'economy') === con)
  const messages = conMessages.filter((item) => !relatedRecordId || item.healthRecordId === relatedRecordId).slice(-80)
  const suggestions =
    con === 'diet'
      ? [t('用保存的食谱推荐一天的搭配'), t('哪些菜适合少油烹饪？'), t('帮我安排一份均衡的晚餐')]
      : con === 'plans'
        ? [t('结合延期原因安排下一步'), t('复盘今天的计划执行'), t('如何把长期目标拆成每日任务？')]
        : con === 'health' ? [t('整理最近的健康指标趋势'), t('有哪些体检项目需要向医生确认？'), t('按我的保障类型列出报销所需材料')]
        : SUGGESTIONS

  const send = async (): Promise<void> => {
    const original = input
    const text = input.trim() || (tools.attachment ? t('请阅读并概述这个文本附件。') : '')
    if (!text || tools.choosing || pendingSend.current || activeStreaming) return
    if (!hasKey) {
      openModal({ kind: 'settings', tab: 'ai' })
      showToast(t('请先配置 AI API Key'), 'info')
      return
    }
    if (!hasConsent) {
      openModal({ kind: 'settings', tab: 'privacy' })
      showToast(t('请先确认 AI 发送的数据范围'), 'info')
      return
    }
    if (relatedRecordId && (!state.settings.ai.dataScope.health || !state.settings.ai.memory.dataAccess.health.health)) {
      openModal({ kind: 'settings', tab: 'privacy' })
      showToast(t('请在隐私设置中授权 AI 读取健康数据'), 'info')
      return
    }
    pendingSend.current = true
    setSending(true)
    const { options, restore } = tools.take()
    setInput('')
    const sentVersion = inputVersion.current
    let accepted = false
    try {
      const result = await api.ai.send(text, con, relatedRecordId ? { ...options, healthRecordId: relatedRecordId } : options)
      if (result.error) {
        showToast(result.error, 'error')
        return
      }
      if (result.requestId) {
        accepted = true
        startStreaming(result.requestId, con)
      }
    } catch (error) {
      showToast(errorText(error), 'error')
    } finally {
      if (!accepted) {
        if (inputVersion.current === sentVersion) setInput(original)
        restore()
      }
      pendingSend.current = false
      setSending(false)
    }
  }

  const history = Boolean(state.settings.ai.dataScope.history)

  const toggleMemory = async (): Promise<void> => {
    try {
      const next = await api.ai.saveConfig({ dataScope: { history: !history } })
      setState(next)
      showToast(history ? t('对话记忆已关闭') : t('对话记忆已开启'), 'info')
    } catch (error) {
      showToast(errorText(error), 'error')
    }
  }

  const newChat = async (): Promise<void> => {
    if (streaming) {
      await api.ai.abort(streaming.requestId)
      stopStreaming()
    }
    const hadChat = conMessages.length > 0
    try {
      const next = await api.finance.newChat(con)
      setState(next)
      showToast(hadChat ? t('当前对话已归档，开始新对话') : t('已开始新对话'), 'success')
    } catch (error) {
      showToast(errorText(error), 'error')
    }
  }

  const restoreArchive = async (id: string): Promise<void> => {
    if (streaming) {
      await api.ai.abort(streaming.requestId)
      stopStreaming()
    }
    const hadChat = conMessages.length > 0
    try {
      const next = await api.finance.restoreArchive(id)
      setState(next)
      setArchiveOpen(false)
      setViewArchiveId(null)
      showToast(hadChat ? t('已恢复归档对话，当前对话已归档') : t('已恢复归档对话'), 'success')
    } catch (error) {
      showToast(errorText(error), 'error')
    }
  }

  const deleteArchive = (archive: ChatArchive): void => {
    openModal({
      kind: 'confirm',
      title: t('删除归档对话'),
      message: t('永久删除「{0}」及其 {1} 条消息？', {
        '0': archive.title,
        '1': archive.messages.length
      }),
      onConfirm: () => {
        void api.finance
          .deleteArchive(archive.id)
          .then((next) => {
            setState(next)
            setViewArchiveId(null)
            showToast(t('归档对话已删除'), 'success')
          })
          .catch((error) => showToast(errorText(error), 'error'))
      }
    })
  }

  return (
    <>
      <PrivacyScope key={con} scopeId={`chat:${con}`} setting={con === 'health' ? 'hideHealth' : 'hideAiChat'}>
        <Card
          title={
            <span className="chat-title">
              <Bot size={18} /> {CON_LABELS[con]} {t('对话')}
            </span>
          }
          subtitle={
            hasKey
              ? `${state.settings.ai.model} · ${history ? t('对话记忆已开启') : t('每轮独立')}`
              : t('尚未配置 AI')
          }
          className="ai-chat-card"
          bodyClassName="chat-body"
          actions={
            <>
              <PrivacyEye label={t('AI 对话内容')} />
              <IconButton title={t('新对话（归档当前）')} onClick={() => void newChat()}>
                <Plus size={16} />
              </IconButton>
              <IconButton title={t('对话归档')} onClick={() => setArchiveOpen(true)}>
                <History size={16} />
              </IconButton>
              <IconButton
                title={t('AI 设置')}
                onClick={() => openModal({ kind: 'settings', tab: 'ai' })}
              >
                <Settings2 size={16} />
              </IconButton>
            </>
          }
        >
          {relatedRecordId && <div className="ai-tool-row">
            <Badge tone="info">{t('已关联身体异常')}</Badge>
            <Button size="sm" variant="ghost" onClick={() => setRelatedRecordId(undefined)}>{t('解除关联')}</Button>
          </div>}
          <div className={`chat-memory-bar ${history ? 'on' : 'off'}`}>
            <span>
              {history
                ? t('发送权限兼容的最近 12 条本 Con 消息{0}', {
                    '0': !relatedRecordId && state.settings.ai.memory.enabled
                      ? t(' · 每 {0} 轮总结长期记忆', {
                          '0': state.settings.ai.memory.summaryEvery
                        })
                      : ''
                  })
                : t('当前每轮独立，AI 不会记住上一轮')}
            </span>
            <button type="button" onClick={() => void toggleMemory()}>
              {history ? t('关闭') : t('开启对话记忆')}
            </button>
          </div>
          <div className="chat-scroll" ref={scrollRef}>
            {messages.length === 0 && !streaming ? (
              <div className="chat-welcome">
                <div className="chat-orb">
                  <Bot size={24} />
                </div>
                <h3>
                  {t('你的')}
                  {CON_LABELS[con]}
                  {t('顾问')}
                </h3>
                <p>{t('AI 只读取隐私设置允许的 Con 数据。图片不会发送给 AI。')}</p>
                <div className="chat-suggestions">
                  {suggestions.map((suggestion) => (
                    <button key={suggestion} type="button" onClick={() => setInput(suggestion)}>
                      {suggestion}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}

            {messages.map((message) => (
              <div key={message.id} className={`chat-message ${message.role}`}>
                <div className="chat-avatar">
                  {message.role === 'assistant' ? <Bot size={16} /> : <User size={16} />}
                </div>
                <div className="chat-bubble-wrap">
                  <PrivateRegion className="chat-bubble" hiddenText={t('AI 内容已隐藏')}>
                    {message.content}
                    {message.role === 'user' && message.attachmentName ? (
                      <small className="ai-chat-file">{message.attachmentName}</small>
                    ) : null}
                    <ChatSources sources={message.sources} searchedAt={message.searchedAt} onError={(error) => showToast(error, 'error')} />
                  </PrivateRegion>
                  {message.truncated ? (
                    <span className="chat-truncated">
                      {t('服务返回的回复可能不完整。你可以要求继续。')}
                    </span>
                  ) : null}
                  <span className="chat-time">{formatTime(message.createdAt)}</span>
                </div>
              </div>
            ))}

            {streaming ? (
              <div className="chat-message assistant">
                <div className="chat-avatar">
                  <Bot size={16} />
                </div>
                <div className="chat-bubble-wrap">
                  <PrivateRegion
                    className="chat-bubble streaming"
                    hiddenText={t('AI 内容已隐藏')}
                  >
                    {streaming.text || t('正在思考…')}
                    <span className="typing-cursor" />
                  </PrivateRegion>
                </div>
              </div>
            ) : null}
          </div>

          <AiActionPanel con={con} />
          {!hasKey ? (
            <div className="chat-setup">
              <span>
                {t('配置 OpenAI 兼容接口后即可开始对话（DeepSeek / OpenAI / Ollama 等）。')}
              </span>
              <Button
                size="sm"
                variant="soft"
                onClick={() => openModal({ kind: 'settings', tab: 'ai' })}
              >
                {t('去配置')}
              </Button>
            </div>
          ) : !hasConsent ? (
            <div className="chat-setup">
              <span>{t('使用 AI 前需要在隐私设置中确认将发送的资产、收支与计划摘要范围。')}</span>
              <Button
                size="sm"
                variant="soft"
                onClick={() => openModal({ kind: 'settings', tab: 'privacy' })}
              >
                {t('去确认')}
              </Button>
            </div>
          ) : (
            <div className="ai-chat-composer">
              <div className="ai-tool-row"><ChatToolButtons tools={tools} /></div>
              <AttachmentPreview tools={tools} />
              <div className="chat-input-row">
              <textarea
                className="input textarea"
                rows={2}
                maxLength={CHAT_INPUT_CHARS}
                value={input}
                onChange={(event) => setInput(event.target.value)}
                placeholder={
                  con === 'diet'
                    ? t('问问食谱营养与每日搭配…')
                    : con === 'plans'
                      ? t('问问计划复盘与下一步…')
                      : con === 'health' ? t('问问健康记录与保障方案…')
                      : t('问问今天的花销与资产变化…')
                }
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                    event.preventDefault()
                    void send()
                  }
                }}
              />
              {streaming ? (
                <Button
                  variant="secondary"
                  icon={<Square size={14} />}
                  onClick={() => void api.ai.abort(streaming.requestId)}
                >
                  {t('停止')}
                </Button>
              ) : (
                <Button
                  icon={<Send size={15} />}
                  loading={sending}
                  disabled={Boolean(activeStreaming || tools.choosing || (!input.trim() && !tools.attachment))}
                  onClick={() => void send()}
                >
                  {t('发送')}
                </Button>
              )}
              </div>
            </div>
          )}
          <p className="chat-disclaimer">{t('AI 分析仅供参考，不构成投资建议。')}</p>
        </Card>
      </PrivacyScope>
      {archiveOpen ? (
        <Modal
          title={t('对话归档')}
          subtitle={t('新对话或归档时保存旧会话，最多保留 20 个；归档消息不会发送给 AI。')}
          width={680}
          onClose={() => {
            setArchiveOpen(false)
            setViewArchiveId(null)
          }}
          footer={
            <Button
              variant="secondary"
              onClick={() => {
                setArchiveOpen(false)
                setViewArchiveId(null)
              }}
            >
              {t('关闭')}
            </Button>
          }
        >
          <PrivacyScope scopeId={`chat:${con}`} setting={con === 'health' ? 'hideHealth' : 'hideAiChat'}>
            <PrivateRegion hiddenText={t('AI 内容已隐藏')}>
              {archives.length === 0 ? (
                <p className="muted">
                  {t('还没有归档对话。点击聊天顶部的「新对话」会把当前对话归档。')}
                </p>
              ) : (
                <ul className="chat-archive-list">
                  {archives
                    .slice()
                    .reverse()
                    .map((archive) => (
                      <li key={archive.id}>
                        <div className="chat-archive-head">
                          <div>
                            <strong>{archive.title}</strong>
                            <span>
                              {formatDateTime(archive.archivedAt)} · {archive.messages.length}{' '}
                              {t('条消息')}
                            </span>
                          </div>
                          <div className="row-actions">
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() =>
                                setViewArchiveId((current) =>
                                  current === archive.id ? null : archive.id
                                )
                              }
                            >
                              {viewArchiveId === archive.id ? t('收起') : t('查看')}
                            </Button>
                            <Button
                              size="sm"
                              variant="soft"
                              icon={<RotateCcw size={13} />}
                              onClick={() => void restoreArchive(archive.id)}
                            >
                              {t('恢复')}
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              icon={<Trash2 size={13} />}
                              onClick={() => deleteArchive(archive)}
                            >
                              {t('删除')}
                            </Button>
                          </div>
                        </div>
                        {viewArchiveId === archive.id ? (
                          <div className="chat-archive-messages">
                            {archive.messages.map((message) => (
                              <div key={message.id} className={`chat-archive-message ${message.role}`}>
                                <Badge tone={message.role === 'user' ? 'info' : 'neutral'}>
                                  {message.role === 'user' ? t('我') : 'AI'}
                                </Badge>
                                <p>{message.content}</p>
                              </div>
                            ))}
                          </div>
                        ) : null}
                      </li>
                    ))}
                </ul>
              )}
            </PrivateRegion>
          </PrivacyScope>
        </Modal>
      ) : null}
    </>
  )
}
