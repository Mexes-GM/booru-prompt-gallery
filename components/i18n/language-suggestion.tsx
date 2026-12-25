"use client"

import { useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import { loadCatalog, translate, type Locale } from "@/lib/i18n"
import { suggestedLocale, useI18n } from "@/lib/i18n/use-i18n"

/**
 * Offers the browser's language once, in that language, to people who used the site in
 * English before it had others. Either answer is saved as their choice, so it never returns.
 * Hangs from the language menu, to show where to change it later.
 */
export function LanguageSuggestion() {
  const { locale, setLocale } = useI18n()
  const [offer, setOffer] = useState<Locale | null>(null)

  useEffect(() => {
    const suggested = suggestedLocale()
    if (!suggested) return
    let current = true
    loadCatalog(suggested)
      .then(() => { if (current) setOffer(suggested) })
      .catch(() => {}) // Offline: the next visit asks.
    return () => { current = false }
  }, [])

  // Gone as soon as a language is chosen, here or in the menu.
  if (!offer || locale !== "en") return null

  return (
    <section
      lang={offer}
      aria-label={translate(offer, "language.label")}
      className="absolute right-0 top-full z-40 mt-2 w-80 max-w-[calc(100vw-2rem)] rounded-xl border bg-popover p-4 text-popover-foreground shadow-lg"
    >
      <p className="text-sm">{translate(offer, "language.suggestion")}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button type="button" size="sm" className="pointer-coarse:h-11" onClick={() => { void setLocale(offer) }}>
          {translate(offer, "language.switchTo")}
        </Button>
        <Button type="button" size="sm" variant="ghost" className="pointer-coarse:h-11" onClick={() => { setOffer(null); void setLocale("en") }}>
          {translate(offer, "language.keepEnglish")}
        </Button>
      </div>
    </section>
  )
}
