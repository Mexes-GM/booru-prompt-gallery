import { useEffect, useMemo, useState } from "react"
import type { Locale } from "@/lib/i18n"
import { RELEASES, type NoteKind, type Release } from "./update-notes"

/**
 * One language's release notes by version, in the same order as RELEASES. A version
 * without them (or with a different number of notes) shows in English, so a new
 * release never waits for its translations.
 */
export type LocalizedNotes = Record<string, { kind: NoteKind; title: string; body: string }[]>

/** Loaded with the language, not with the app. */
const LOADERS: Partial<Record<Locale, () => Promise<LocalizedNotes>>> = {
  es: () => import("./update-notes.es").then((m) => m.UPDATE_NOTES_ES),
  "zh-CN": () => import("./update-notes.zh-CN").then((m) => m.UPDATE_NOTES_ZH_CN),
  ja: () => import("./update-notes.ja").then((m) => m.UPDATE_NOTES_JA),
  ru: () => import("./update-notes.ru").then((m) => m.UPDATE_NOTES_RU),
}

export function localizeReleases(notes: LocalizedNotes | undefined, releases: readonly Release[] = RELEASES): Release[] {
  return releases.map((release) => {
    const translated = notes?.[release.version]
    return translated?.length === release.notes.length ? { ...release, notes: translated } : release
  })
}

/** RELEASES in the interface language; in English until its notes arrive. */
export function useLocalizedReleases(locale: Locale): Release[] {
  const [loaded, setLoaded] = useState<{ locale: Locale; notes: LocalizedNotes } | null>(null)
  useEffect(() => {
    let current = true
    LOADERS[locale]?.()
      .then((notes) => { if (current) setLoaded({ locale, notes }) })
      .catch((error) => console.warn("[UpdateNotes] Could not load the translated notes:", error))
    return () => { current = false }
  }, [locale])
  const notes = loaded?.locale === locale ? loaded.notes : undefined
  return useMemo(() => localizeReleases(notes), [notes])
}
