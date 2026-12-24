"use client"

import { AutoSuggestButton } from "./auto-suggest-button"
import { QuickReviewButton } from "./quick-review-button"
import { useI18n } from "@/lib/i18n/use-i18n"

export function SuggestionsHeader() {
  const { t } = useI18n()
  return (
    <div className="mb-6 flex items-center justify-between">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">{t("admin.suggestions.title")}</h1>
        <p className="text-muted-foreground">{t("admin.suggestions.description")}</p>
      </div>
      <div className="flex items-center gap-2">
        <AutoSuggestButton />
        <QuickReviewButton />
      </div>
    </div>
  )
}
