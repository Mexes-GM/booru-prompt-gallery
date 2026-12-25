import type { Locale } from "./index"

/** Building an Intl formatter is slow, so each language keeps one. */
function perLocale<T>(create: (locale: Locale) => T): (locale: Locale) => T {
  const cache = new Map<Locale, T>()
  return (locale) => {
    let formatter = cache.get(locale)
    if (!formatter) {
      formatter = create(locale)
      cache.set(locale, formatter)
    }
    return formatter
  }
}

/** "1.2K" */
export const compactNumberFormat = perLocale(
  // react-doctor-disable-next-line react-doctor/js-hoist-intl -- perLocale keeps one per language
  (locale) => new Intl.NumberFormat(locale, { notation: "compact", maximumFractionDigits: 1 }),
)

/** "5 minutes ago", "yesterday" */
export const relativeTimeFormat = perLocale(
  // react-doctor-disable-next-line react-doctor/js-hoist-intl -- perLocale keeps one per language
  (locale) => new Intl.RelativeTimeFormat(locale, { numeric: "auto" }),
)
