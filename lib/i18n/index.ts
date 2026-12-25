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
  ja: { name: "日本語", load: () => import("./messages/ja").then((m) => m.ja) },
  ru: { name: "Русский", load: () => import("./messages/ru").then((m) => m.ru) },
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

/**
 * The first of the browser's languages (most preferred first) that the site has; English when
 * there is none. Traditional Chinese readers aren't given the simplified text.
 */
export function detectLocale(languages: readonly string[]): Locale {
  const traditional = languages.some((language) => /^zh-(hant|tw|hk|mo)\b/i.test(language))
  for (const language of languages) {
    const base = language.toLowerCase().split("-")[0]
    if (base === "zh") {
      if (!traditional) return "zh-CN"
    } else if (isLocale(base)) return base
  }
  return DEFAULT_LOCALE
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

const pluralRules = new Map<Locale, Intl.PluralRules>()

/** Which of a word's forms goes with a number. The last form also covers every category without its own. */
function pluralForm(locale: Locale, value: string | number, forms: string[]): string {
  let rules = pluralRules.get(locale)
  // react-doctor-disable-next-line react-doctor/js-hoist-intl -- one per language, kept in the map
  if (!rules) pluralRules.set(locale, (rules = new Intl.PluralRules(locale)))
  const index = ["one", "few"].indexOf(rules.select(Number(value)))
  return forms[index] ?? forms[forms.length - 1]
}

/**
 * Replaces `{name}` placeholders; unknown placeholders are left as-is. For languages with
 * more plurals than the catalogs' one/many keys (Russian), `{count|one|few|many}` writes the
 * form that goes with the number.
 */
export function formatMessage(template: string, params?: MessageParams, locale: Locale = DEFAULT_LOCALE): string {
  if (!params) return template
  return template.replace(/\{(\w+)(?:\|([^{}]*))?\}/g, (whole, name: string, forms?: string) => {
    const value = params[name]
    if (value === undefined) return whole
    return forms === undefined ? String(value) : pluralForm(locale, value, forms.split("|"))
  })
}

/** Message in `locale`, falling back to English (also while its catalog isn't loaded) and then the key itself. */
export function translate(locale: Locale, key: MessageKey, params?: MessageParams): string {
  return formatMessage(catalogs[locale]?.[key] ?? en[key] ?? key, params, locale)
}
