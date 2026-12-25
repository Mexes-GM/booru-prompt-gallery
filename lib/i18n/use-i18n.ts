"use client"

import { useCallback, useMemo, useSyncExternalStore } from "react"
import { STORAGE_EVENT_NAME, storage, STORAGE_KEYS } from "@/lib/storage"
import { onSettingsChange } from "@/lib/settings-bridge"
import { hasVisitedBefore } from "@/lib/onboarding"
import {
  DEFAULT_LOCALE,
  detectLocale,
  isLocale,
  loadCatalog,
  translate,
  type Locale,
  type MessageKey,
  type MessageParams,
} from "./index"

/** The language on screen. It changes only once its messages are loaded, so no text is ever half translated. */
let active: Locale = DEFAULT_LOCALE
/** The language asked for last: a slower download of an earlier choice must not win. */
let wanted: Locale = DEFAULT_LOCALE
const listeners = new Set<() => void>()
let listening = false

function readStoredLocale(): Locale {
  const stored = storage.get<unknown>(STORAGE_KEYS.UI_LOCALE, DEFAULT_LOCALE)
  return isLocale(stored) ? stored : DEFAULT_LOCALE
}

async function activate(locale: Locale): Promise<void> {
  wanted = locale
  if (locale === active) return
  try {
    await loadCatalog(locale)
  } catch (error) {
    // Offline, or a chunk of an old deploy: the current language stays, and choosing it again retries.
    console.warn(`[i18n] Could not load "${locale}":`, error)
    return
  }
  if (wanted !== locale || active === locale) return
  active = locale
  for (const listener of listeners) listener()
}

const followStorage = () => activate(readStoredLocale())

/** The browser's language, while nobody has chosen one here. */
function unchosenLocale(): Locale | null {
  if (storage.get<unknown>(STORAGE_KEYS.UI_LOCALE, null) !== null) return null
  return detectLocale(navigator.languages ?? [navigator.language])
}

/**
 * Shows the stored language or, on a first visit, the browser's. The app's entry points wait
 * for it next to their own code, so they open in that language instead of switching to it.
 */
export function loadStoredLocale(): Promise<void> {
  if (typeof window === "undefined") return Promise.resolve()
  const detected = unchosenLocale()
  // Saved, so later visits don't depend on the browser's settings.
  if (detected && detected !== DEFAULT_LOCALE && !hasVisitedBefore()) return setLocale(detected)
  return followStorage()
}

/**
 * A language to offer to someone who already used the site in English and never chose one:
 * switching it under them would be a surprise. Null when there is nothing to offer.
 */
export function suggestedLocale(): Locale | null {
  if (typeof window === "undefined" || active !== DEFAULT_LOCALE || !hasVisitedBefore()) return null
  const detected = unchosenLocale()
  return detected === DEFAULT_LOCALE ? null : detected
}

function startListening() {
  if (listening || typeof window === "undefined") return
  listening = true
  window.addEventListener(STORAGE_EVENT_NAME, (event) => {
    if ((event as CustomEvent).detail?.key === STORAGE_KEYS.UI_LOCALE) void followStorage()
  })
  window.addEventListener("storage", (event) => {
    if (event.key === STORAGE_KEYS.UI_LOCALE) void followStorage()
  })
  onSettingsChange((key) => {
    if (key === STORAGE_KEYS.UI_LOCALE) void followStorage()
  })
  void loadStoredLocale()
}

export function subscribeLocale(listener: () => void): () => void {
  startListening()
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function getLocaleSnapshot(): Locale {
  return active
}

export function getServerLocaleSnapshot(): Locale {
  return DEFAULT_LOCALE
}

/** Current locale's message outside React (client-only helpers such as toast utilities). */
export function tCurrent(key: MessageKey, params?: MessageParams): string {
  return translate(active, key, params)
}

/** Resolves once the language is on screen (or couldn't be loaded). */
export function setLocale(locale: Locale): Promise<void> {
  if (!isLocale(locale)) return Promise.resolve()
  // Announces the change to this tab, other tabs and the extension iframe. When storage is
  // unavailable (private mode, quota), the choice still holds for this visit.
  storage.set(STORAGE_KEYS.UI_LOCALE, locale)
  return activate(locale)
}

/**
 * Current interface language plus `t(key, params)`. Components re-render when the
 * language changes in this tab or another one.
 */
export function useI18n() {
  const locale = useSyncExternalStore(subscribeLocale, getLocaleSnapshot, getServerLocaleSnapshot)
  const t = useCallback(
    (key: MessageKey, params?: MessageParams) => translate(locale, key, params),
    [locale],
  )
  return useMemo(() => ({ locale, setLocale, t }), [locale, t])
}
