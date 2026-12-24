"use client"

import Link from "next/link"
import { Separator } from "@/components/ui/separator"
import { useI18n } from "@/lib/i18n/use-i18n"

export function AdminNav() {
  const { t } = useI18n()
  return (
    <div className="flex items-center gap-2">
      <h1 className="font-semibold text-lg">{t("admin.nav.title")}</h1>
      <Separator orientation="vertical" className="mr-2 h-4" />
      <nav className="flex items-center gap-4 text-sm font-medium">
        <Link href="/admin/suggestions" className="transition-colors hover:text-foreground/80 text-foreground">{t("admin.nav.suggestions")}</Link>
        <Link href="/admin/logs" className="transition-colors hover:text-foreground/80 text-foreground">{t("admin.nav.logs")}</Link>
        <Link href="/" className="transition-colors hover:text-foreground/80 text-foreground/60">{t("admin.nav.back")}</Link>
      </nav>
    </div>
  )
}
