"use client"

import { useEffect, useRef, useState } from "react"
import { Globe } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { loadCatalog, translate, type Locale } from "@/lib/i18n"
import { suggestedLocale, useI18n } from "@/lib/i18n/use-i18n"

/**
 * Asks once, in the browser's language, whether to switch to it: for people who used the
 * site in English before it had others. In the middle of the page on purpose, since a note
 * by the language menu goes unseen. Any answer is saved as their choice, so it never returns.
 */
export function LanguageSuggestion() {
  const { locale, setLocale } = useI18n()
  const [offer, setOffer] = useState<Locale | null>(null)
  const switchRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    const suggested = suggestedLocale()
    if (!suggested) return
    let current = true
    loadCatalog(suggested)
      .then(() => { if (current) setOffer(suggested) })
      .catch(() => {}) // Offline: the next visit asks.
    return () => { current = false }
  }, [])

  // Gone as soon as a language is chosen.
  if (!offer || locale !== "en") return null

  const keepEnglish = () => {
    setOffer(null)
    void setLocale("en")
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open) keepEnglish() }}>
      <DialogContent
        lang={offer}
        showCloseButton={false}
        // A stray tap outside is not an answer; Escape keeps English.
        onInteractOutside={(e) => e.preventDefault()}
        onOpenAutoFocus={(e) => {
          e.preventDefault()
          switchRef.current?.focus()
        }}
        className="w-[calc(100vw-2rem)] max-w-md justify-items-center gap-3 rounded-2xl p-8 text-center"
      >
        <span className="flex h-14 w-14 items-center justify-center rounded-full bg-primary/10 text-primary-text">
          <Globe className="h-7 w-7" aria-hidden="true" />
        </span>
        <DialogTitle className="text-balance text-xl leading-snug">{translate(offer, "language.suggestion")}</DialogTitle>
        <DialogDescription className="text-pretty">{translate(offer, "language.changeLater")}</DialogDescription>
        <div className="mt-3 flex w-full flex-col gap-2">
          <Button ref={switchRef} type="button" size="lg" className="h-12 w-full text-base" onClick={() => { void setLocale(offer) }}>
            {translate(offer, "language.switchTo")}
          </Button>
          <Button type="button" size="lg" variant="ghost" className="h-12 w-full" onClick={keepEnglish}>
            {translate(offer, "language.keepEnglish")}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
