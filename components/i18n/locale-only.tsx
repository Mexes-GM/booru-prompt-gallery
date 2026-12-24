"use client"

import type { ReactNode } from "react"
import { useI18n } from "@/lib/i18n/use-i18n"

export function DefaultLocale({ children }: { children: ReactNode }) {
  const { locale } = useI18n()
  return locale === "zh-CN" ? null : <>{children}</>
}

export function ZhCNOnly({ children }: { children: ReactNode }) {
  const { locale } = useI18n()
  return locale === "zh-CN" ? <>{children}</> : null
}
