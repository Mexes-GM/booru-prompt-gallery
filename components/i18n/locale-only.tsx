"use client"

import type { ReactNode } from "react"
import type { Locale } from "@/lib/i18n"
import { useI18n } from "@/lib/i18n/use-i18n"

interface LocalizedContentProps {
  /** The English version, shown in every language without one of its own. */
  children: ReactNode
  translations: Partial<Record<Locale, ReactNode>>
}

/** A long text (a legal page) written apart in each language instead of in the message catalogs. */
export function LocalizedContent({ children, translations }: LocalizedContentProps) {
  const { locale } = useI18n()
  return <>{translations[locale] ?? children}</>
}
