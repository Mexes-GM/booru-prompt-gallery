import { en, type MessageKey } from "./messages/en"

export type { MessageKey }
export type MessageParams = Record<string, string | number>
export type MessageCatalog = Record<MessageKey, string>

/**
 * Every supported language: its own display name (shown in the language menu
 * whatever the current locale is) and how to load its messages. English ships
 * with the app because everything falls back to it; the others are downloaded
 * only by the people who use them.
 */
const LOCALE_META = {
  en: { name: "English", load: async () => en },
  es: { name: "Español", load: () => import("./messages/es").then((m) => m.es) },
  "zh-CN": { name: "简体中文", load: () => import("./messages/zh-CN").then((m) => m.zhCN) },
} satisfies Record<string, { name: string; load: () => Promise<MessageCatalog> }>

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

const catalogs: Partial<Record<Locale, MessageCatalog>> = { en }

/** Makes a language available to `translate`. */
export function addCatalog(locale: Locale, catalog: MessageCatalog): void {
  catalogs[locale] = catalog
}

/** Downloads a language's messages once; rejects when they can't be loaded, so a later call tries again. */
export async function loadCatalog(locale: Locale): Promise<void> {
  if (!catalogs[locale]) addCatalog(locale, await LOCALE_META[locale].load())
}

/** Replaces `{name}` placeholders; unknown placeholders are left as-is. */
export function formatMessage(template: string, params?: MessageParams): string {
  if (!params) return template
  return template.replace(/\{(\w+)\}/g, (whole, name: string) => {
    const value = params[name]
    return value === undefined ? whole : String(value)
  })
}

/** Message in `locale`, falling back to English (also while its catalog isn't loaded) and then the key itself. */
export function translate(locale: Locale, key: MessageKey, params?: MessageParams): string {
  return formatMessage(catalogs[locale]?.[key] ?? en[key] ?? key, params)
}
