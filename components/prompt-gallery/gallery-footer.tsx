"use client"

import { useI18n } from "@/lib/i18n/use-i18n"
import type { MessageKey } from "@/lib/i18n"

const LINKS = [
  { href: "/about", labelKey: "footer.about" },
  { href: "/privacy", labelKey: "footer.privacy" },
  { href: "/terms", labelKey: "footer.terms" },
] as const satisfies readonly { href: string; labelKey: MessageKey }[]

export function GalleryFooter() {
  const { t } = useI18n()
  return (
    <footer className="mt-12 py-8 border-t border-border/40">
      <div className="flex flex-col sm:flex-row items-center justify-center gap-4 max-sm:pointer-coarse:gap-1 sm:gap-8 text-sm text-muted-foreground">
        {LINKS.map(({ href, labelKey }) => (
          <a key={href} href={href} className="pointer-coarse:px-2 pointer-coarse:py-3 hover:text-primary-text transition-colors">{t(labelKey)}</a>
        ))}
        <span>&copy; {new Date().getFullYear()} Booru Prompt Gallery</span>
      </div>
    </footer>
  )
}
