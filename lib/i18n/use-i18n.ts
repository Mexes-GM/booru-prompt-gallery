"use client"

import { useCallback, useMemo, useSyncExternalStore } from "react"
import { STORAGE_EVENT_NAME, storage, STORAGE_KEYS } from "@/lib/storage"
import { onSettingsChange } from "@/lib/settings-bridge"
import {
  DEFAULT_LOCALE,
  isLocale,
  translate,
  type Locale,
  type MessageKey,
  type MessageParams,
} from "./index"

const listeners = new Set<() => void>()
let listening = false

function notifyAll() {
  for (const listener of listeners) listener()
}

function readStoredLocale(): Locale {
  const stored = storage.get<unknown>(STORAGE_KEYS.UI_LOCALE, DEFAULT_LOCALE)
  return isLocale(stored) ? stored : DEFAULT_LOCALE
}

function startListening() {
  if (listening || typeof window === "undefined") return
  listening = true
  window.addEventListener(STORAGE_EVENT_NAME, (event) => {
    if ((event as CustomEvent).detail?.key === STORAGE_KEYS.UI_LOCALE) notifyAll()
  })
  window.addEventListener("storage", (event) => {
    if (event.key === STORAGE_KEYS.UI_LOCALE) notifyAll()
  })
  onSettingsChange((key) => {
    if (key === STORAGE_KEYS.UI_LOCALE) notifyAll()
  })
}

export function subscribeLocale(listener: () => void): () => void {
  startListening()
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function getLocaleSnapshot(): Locale {
  return readStoredLocale()
}

export function getServerLocaleSnapshot(): Locale {
  return DEFAULT_LOCALE
}

/** Current locale's message outside React (client-only helpers such as toast utilities). */
export function tCurrent(key: MessageKey, params?: MessageParams): string {
  return translate(getLocaleSnapshot(), key, params)
}

export function setLocale(locale: Locale): void {
  if (!isLocale(locale)) return
  // storage.set announces the change to this tab, other tabs and the extension iframe.
  // When storage is unavailable (private mode, quota) still repaint for this session.
  const saved = storage.set(STORAGE_KEYS.UI_LOCALE, locale)
  if (!saved) notifyAll()
}

/**
 * Current interface language plus `t(key, params)`. Components re-render when the
 * language changes in this tab, another tab, or the cloud preferences sync.
 */
export function useI18n() {
  const locale = useSyncExternalStore(subscribeLocale, getLocaleSnapshot, getServerLocaleSnapshot)
  const t = useCallback(
    (key: MessageKey, params?: MessageParams) => translate(locale, key, params),
    [locale],
  )
  return useMemo(() => ({ locale, setLocale, t }), [locale, t])
}
