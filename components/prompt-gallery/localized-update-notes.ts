import type { Locale } from "@/lib/i18n"
import { RELEASES, type Release } from "./update-notes"
import { UPDATE_NOTES_ZH_CN } from "./update-notes.zh-CN"

/**
 * Release notes for the active interface language. A version without a Chinese
 * entry (or with a different note count) falls back to English so a new release
 * never blocks on translation.
 */
export function localizeReleases(locale: Locale, releases: readonly Release[] = RELEASES): Release[] {
  if (locale === "en") return [...releases]
  return releases.map((release) => {
    const notes = UPDATE_NOTES_ZH_CN[release.version]
    if (!notes || notes.length !== release.notes.length) return release
    return { ...release, notes }
  })
}

export function getReleasesForLocale(locale: Locale): Release[] {
  return localizeReleases(locale)
}
