import type { AiMessage } from './prompts'
import { normalizeLanguage, type AppLanguage } from './i18n'

export function messagesForLanguage(messages: AiMessage[], value: AppLanguage | undefined): AiMessage[] {
  const language = normalizeLanguage(value)
  const instruction = language === 'zh-CN'
    ? '回复语言：默认使用简体中文；若用户明确要求其他语言，遵循用户要求。保留原始名称、代码、网址、金额和引用内容，不因翻译而改变事实。'
    : language === 'zh-TW'
    ? '回覆語言：預設使用繁體中文。若使用者明確指定其他語言，遵循使用者要求。保留原始名稱、代碼、網址、金額及引用內容；不要為了翻譯而更改事實。'
    : `Response language: use ${language === 'en-GB' ? 'British' : 'American'} English by default. Follow an explicit user request for another language. Preserve original names, identifiers, URLs, amounts, and quoted content; do not change facts while translating.`
  const copy = messages.map((message) => ({ ...message }))
  const system = copy.find((message) => message.role === 'system')
  if (system) system.content += `\n\n${instruction}`
  else copy.unshift({ role: 'system', content: instruction })
  return copy
}
