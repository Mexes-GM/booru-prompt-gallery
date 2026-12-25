/**
 * Switching the interface language (lib/i18n/use-i18n.ts): the choice is shown only once its
 * messages are loaded, the last choice wins, and it works when the browser blocks storage.
 *
 * Run with: npx ts-node --project __tests__/tsconfig.json __tests__/i18n-locale.verify.ts
 */
import assert from "node:assert/strict"

import { addCatalog } from "../lib/i18n"
import { es } from "../lib/i18n/messages/es"
import { zhCN } from "../lib/i18n/messages/zh-CN"
import * as i18n from "../lib/i18n/use-i18n"

const store = new Map<string, string>()
let storageBlocked = false
Object.assign(globalThis, {
  window: Object.assign(new EventTarget(), { location: { hostname: "localhost" } }),
  localStorage: {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      if (storageBlocked) throw new Error("QuotaExceededError")
      store.set(key, value)
    },
    removeItem: (key: string) => { store.delete(key) },
  },
})
console.warn = () => {}

void (async () => {
  addCatalog("es", es)
  addCatalog("zh-CN", zhCN)
  const key = "common.cancel"
  let heard = 0
  const off = i18n.subscribeLocale(() => { heard++ })

  assert.equal(i18n.getLocaleSnapshot(), "en")
  await i18n.setLocale("es")
  assert.equal(i18n.tCurrent(key), es[key])
  assert.equal(store.get("ui-locale"), '"es"')
  assert.equal(heard, 1, "listeners hear one change")

  // Two quick choices: only the last one is shown, whichever loads first.
  await Promise.all([i18n.setLocale("zh-CN"), i18n.setLocale("en")])
  assert.equal(i18n.getLocaleSnapshot(), "en")

  // No storage: the choice still holds for this visit.
  storageBlocked = true
  await i18n.setLocale("es")
  assert.equal(i18n.getLocaleSnapshot(), "es")
  storageBlocked = false

  // Nobody has chosen: a first visit opens in the browser's language and keeps it...
  const browse = (...languages: string[]) => Object.defineProperty(navigator, "languages", { value: languages, configurable: true })
  await i18n.setLocale("en")
  store.clear()
  browse("es-MX", "en")
  assert.equal(i18n.suggestedLocale(), null)
  await i18n.loadStoredLocale()
  assert.equal(i18n.getLocaleSnapshot(), "es")
  assert.equal(store.get("ui-locale"), '"es"')
  // ...while someone who already used the site in English is only offered it, until they answer.
  await i18n.setLocale("en")
  store.clear()
  store.set("booru_main_tour_done", "1")
  await i18n.loadStoredLocale()
  assert.equal(i18n.getLocaleSnapshot(), "en")
  assert.equal(i18n.suggestedLocale(), "es")
  await i18n.setLocale("en")
  assert.equal(i18n.suggestedLocale(), null)

  // The stored language is the one shown at start; an unknown value means English.
  store.set("ui-locale", '"zh-CN"')
  await i18n.loadStoredLocale()
  assert.equal(i18n.getLocaleSnapshot(), "zh-CN")
  store.set("ui-locale", '"xx"')
  await i18n.loadStoredLocale()
  assert.equal(i18n.getLocaleSnapshot(), "en")

  off()
  console.log("i18n-locale: 16 checks passed")
  process.exit(0)
})().catch((error) => { console.error(error); process.exit(1) })
