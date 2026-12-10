import React, { useRef, useState } from 'react'
import { Globe, Paperclip, X } from 'lucide-react'
import type { ChatAttachment, ChatOptions, ChatSource, PublicWebSearch } from '@shared/aiContracts'
import { t } from '@shared/i18n'
import { api, errorText } from '../lib/api'
import { formatDateTime } from '../lib/format'

type SearchStatus = Pick<PublicWebSearch, 'defaultOn' | 'verifiedAt' | 'endpoint'>

export function useChatTools(search: SearchStatus | undefined, onError: (message: string) => void) {
  const [override, setOverride] = useState<{ key: string; value: boolean }>()
  const [attachment, setAttachment] = useState<ChatAttachment>()
  const [choosing, setChoosing] = useState(false)
  const revision = useRef(0)
  const key = (search?.endpoint || '') + '|' + (search?.verifiedAt || '')
  const ready = Boolean(search?.verifiedAt)
  const webSearch = ready && (override?.key === key ? override.value : search?.defaultOn === true)

  const choose = async (): Promise<void> => {
    if (choosing) return
    setChoosing(true)
    const current = revision.current
    try {
      const file = await api.ai.chooseAttachment()
      if (file && revision.current === current) {
        revision.current += 1
        setAttachment(file)
      }
    } catch (error) {
      onError(errorText(error))
    } finally {
      setChoosing(false)
    }
  }

  const remove = (): void => {
    const previous = attachment
    revision.current += 1
    setAttachment(undefined)
    if (previous) void api.ai.removeAttachment(previous.token).catch((error) => onError(errorText(error)))
  }

  return {
    ready, webSearch, attachment, choosing,
    toggle: () => {
      revision.current += 1
      setOverride({ key, value: !webSearch })
    },
    choose, remove,
    take: (): { options: ChatOptions; restore: () => void } => {
      const sent = ++revision.current
      setOverride(undefined)
      setAttachment(undefined)
      return {
        options: { webSearch, attachment: attachment?.token },
        restore: () => {
          if (revision.current !== sent) return
          setOverride(override)
          setAttachment(attachment)
        }
      }
    },
    reset: (): void => {
      revision.current += 1
      setAttachment(undefined)
      setOverride(undefined)
    }
  }
}

export function ChatToolButtons({ tools }: { tools: ReturnType<typeof useChatTools> }): React.ReactElement {
  return (
    <>
      <button type="button" className="ai-tool-button" aria-pressed={tools.webSearch}
        disabled={!tools.ready} title={tools.ready ? t('本轮联网') : t('请先在设置中配置并测试联网搜索')} onClick={tools.toggle}>
        <Globe size={14} />{t('本轮联网')}
      </button>
      <button type="button" className="ai-tool-button" disabled={tools.choosing} onClick={() => void tools.choose()}>
        <Paperclip size={14} />{t('文本附件')}
      </button>
    </>
  )
}

export function AttachmentPreview({ tools }: { tools: ReturnType<typeof useChatTools> }): React.ReactElement | null {
  if (!tools.attachment) return null
  return (
    <div className="ai-attachment">
      <details>
        <summary>{tools.attachment.name}</summary>
        <small>{t('附件正文将随本轮消息发送至 AI 服务。')}</small>
        <pre>{tools.attachment.text}</pre>
      </details>
      <button type="button" className="ai-tool-button" onClick={tools.remove} aria-label={t('移除附件')}>
        <X size={14} />
      </button>
    </div>
  )
}

export function ChatSources({ sources, searchedAt, onError }: {
  sources?: ChatSource[]
  searchedAt?: string
  onError: (message: string) => void
}): React.ReactElement | null {
  if (!Array.isArray(sources) || !sources.length) return null
  return (
    <details className="ai-sources">
      <summary>{t('联网来源（{0}）', { '0': sources.length })}{searchedAt ? ' · ' + formatDateTime(searchedAt) : ''}</summary>
      <ul>
        {sources.map((source) => (
          <li key={source.url}>
            <button type="button" title={source.url} onClick={() => void api.ai.openSource(source.url).catch((error) => onError(errorText(error)))}>
              {source.title}
            </button>
            {source.publishedAt ? <small>{source.publishedAt}</small> : null}
          </li>
        ))}
      </ul>
    </details>
  )
}
