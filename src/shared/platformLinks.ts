import { t } from "./i18n"
/** Validate both when saving and immediately before opening an imported/local URL. */
export function platformWebUrl(value: unknown): string | undefined {
  if (value === undefined || value === null || value === '') return undefined
  if (typeof value !== 'string') throw new Error(t("平台链接应为网页地址"))
  const text = value.trim()
  if (!text) return undefined
  if (text.length > 2048 || /[\u0000-\u0020\u007f]/.test(text) || text.includes('\\')) {
    throw new Error(t("平台链接格式无效，请填写完整的 http:// 或 https:// 网页地址"))
  }
  let url: URL
  try { url = new URL(text) } catch { throw new Error(t("请填写完整的 http:// 或 https:// 网页地址")) }
  if (!['https:', 'http:'].includes(url.protocol) || !url.hostname || !/^https?:\/\//i.test(text)) {
    throw new Error(t("平台链接仅支持 http:// 或 https:// 网页地址"))
  }
  if (url.username || url.password) throw new Error(t("平台链接不能包含登录账号或密码"))
  if (url.href.length > 2048) throw new Error(t("平台链接过长，请使用较短的网页地址"))
  return url.href
}
