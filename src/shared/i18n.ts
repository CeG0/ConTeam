import catalogues from './locales/catalogues.json'

export type AppLanguage = 'zh-CN' | 'zh-TW' | 'en-US' | 'en-GB'
export const LANGUAGES: ReadonlyArray<{ value: AppLanguage; label: string }> = [
  { value: 'zh-CN', label: '简体中文' },
  { value: 'zh-TW', label: '繁體中文' },
  { value: 'en-US', label: 'English (US)' },
  { value: 'en-GB', label: 'English (UK)' }
]
export function isAppLanguage(value: unknown): value is AppLanguage {
  return LANGUAGES.some((item) => item.value === value)
}
export function normalizeLanguage(value: unknown): AppLanguage {
  return isAppLanguage(value) ? value : 'zh-CN'
}
let language: AppLanguage = 'zh-CN'
export function setLanguage(value: unknown): void { language = normalizeLanguage(value) }
export function getLanguage(): AppLanguage { return language }

type Parameters = Record<string, unknown>
const messages = catalogues as Record<AppLanguage, Record<string, string>>

/** Only application-owned source text is passed here. Parameter values stay verbatim. */
export function translate(source: string, parameters: Parameters = {}, locale: AppLanguage = language): string {
  const target = normalizeLanguage(locale)
  const value = Object.hasOwn(messages[target], source) ? messages[target][source] : undefined
  const template = target === 'zh-CN' || typeof value !== 'string' ? source : value
  return template.replace(/\{(\w+)\}/g, (token, name: string) =>
    Object.prototype.hasOwnProperty.call(parameters, name) ? String(parameters[name] ?? '') : token)
}
export const t = translate

/** Localize keys only after AI permissions have produced an application-owned projection. */
export function localizePromptKeys(value: unknown): unknown {
  if (language === 'zh-CN') return value
  if (Array.isArray(value)) return value.map(localizePromptKeys)
  if (value && typeof value === 'object') {
    const entries = Object.entries(value)
    const counts = new Map<string, number>()
    for (const [key] of entries) counts.set(t(key), (counts.get(t(key)) || 0) + 1)
    // A translation collision must never silently remove an input field.
    return Object.fromEntries(entries.map(([key, item]) => [(counts.get(t(key)) || 0) > 1 ? key : t(key), localizePromptKeys(item)]))
  }
  return value
}

/** Relocalize stored system notifications/errors, never user-authored business data. */
const generatedPatterns: Array<{ key: string; names: string[]; literals: string[] }> = []
for (const key of Object.keys(messages['en-US'])) {
  if (!/\{\w+\}/.test(key)) continue
  for (const locale of ['zh-CN', 'zh-TW', 'en-US', 'en-GB'] as const) {
    const template = locale === 'zh-CN' ? key : messages[locale][key]
    const names: string[] = []
    const literals: string[] = []
    for (const part of template.split(/(\{\w+\})/g)) {
      if (/^\{\w+\}$/.test(part)) names.push(part.slice(1, -1))
      else literals.push(part)
    }
    generatedPatterns.push({ key, names, literals })
  }
}
export function localizeGeneratedText(source: string | undefined): string {
  if (!source) return source || ''
  if (Object.hasOwn(messages['en-US'], source)) return t(source)
  for (const key of Object.keys(messages['en-US'])) {
    for (const locale of ['zh-CN', 'zh-TW', 'en-US', 'en-GB'] as const) {
      const template = locale === 'zh-CN' ? key : messages[locale][key]
      if (template === source) return t(key)
    }
  }
  if (source.length <= 6000) {
    for (const entry of generatedPatterns) {
      if (!source.startsWith(entry.literals[0])) continue
      const parameters: Parameters = {}
      let cursor = entry.literals[0].length
      let matches = true
      for (let index = 0; index < entry.names.length; index += 1) {
        const next = entry.literals[index + 1]
        const end = index === entry.names.length - 1
          ? source.length - next.length
          : source.indexOf(next, cursor)
        if (end < cursor || source.slice(end, end + next.length) !== next) { matches = false; break }
        parameters[entry.names[index]] = source.slice(cursor, end)
        cursor = end + next.length
      }
      if (matches && cursor === source.length) return t(entry.key, parameters)
    }
  }
  return source
}

export function weekdayLabel(day: number, locale = language): string {
  return new Intl.DateTimeFormat(locale, { weekday: 'short', timeZone: 'UTC' })
    .format(new Date(Date.UTC(2026, 0, 4 + day)))
}
export function weekdayLabels(): string[] {
  return [1, 2, 3, 4, 5, 6, 0].map((day) => weekdayLabel(day))
}
export function dateLabel(value: string, options: Intl.DateTimeFormatOptions = {}, locale = language): string {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T12:00:00`) : new Date(value)
  return Number.isNaN(date.getTime()) ? value : new Intl.DateTimeFormat(locale, options).format(date)
}
