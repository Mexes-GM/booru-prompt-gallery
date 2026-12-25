"use client"

import { useI18n } from "@/lib/i18n/use-i18n"

export function SkipToContent() {
  const { t } = useI18n()
  return <>{t("app.skipToContent")}</>
}
