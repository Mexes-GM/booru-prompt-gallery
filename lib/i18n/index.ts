import { en, type MessageKey } from "./messages/en"
import { zhCN } from "./messages/zh-CN"

export type { MessageKey }
export type MessageParams = Record<string, string | number>
export type MessageCatalog = Record<MessageKey, string>

/**
 * Every supported language lives here: its own display name (shown in the
 * language menu whatever the current locale is) and its catalog. Adding a
 * language = add its messages file, then add one entry below.
 */
const LOCALE_META = {
  en: { name: "English", catalog: en },
  "zh-CN": { name: "简体中文", catalog: zhCN },
} satisfies Record<string, { name: string; catalog: MessageCatalog }>

export type Locale = keyof typeof LOCALE_META
/** Language menu order follows the key order of LOCALE_META. */
export const LOCALES = Object.keys(LOCALE_META) as Locale[]
export const DEFAULT_LOCALE: Locale = "en"

export const LOCALE_NAMES = Object.fromEntries(
  LOCALES.map((locale) => [locale, LOCALE_META[locale].name]),
) as Record<Locale, string>

export function isLocale(value: unknown): value is Locale {
  return typeof value === "string" && (LOCALES as readonly string[]).includes(value)
}

/** Replaces `{name}` placeholders; unknown placeholders are left as-is. */
export function formatMessage(template: string, params?: MessageParams): string {
  if (!params) return template
  return template.replace(/\{(\w+)\}/g, (whole, name: string) => {
    const value = params[name]
    return value === undefined ? whole : String(value)
  })
}

/** Message in `locale`, falling back to English and then the key itself. */
export function translate(locale: Locale, key: MessageKey, params?: MessageParams): string {
  const catalog = LOCALE_META[locale]?.catalog ?? LOCALE_META[DEFAULT_LOCALE].catalog
  const template = catalog[key] ?? LOCALE_META[DEFAULT_LOCALE].catalog[key] ?? key
  return formatMessage(template, params)
}
