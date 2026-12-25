"use client"

import { useEffect, useState } from "react"
import { Globe } from "lucide-react"
import { SOCIAL_URLS } from "@/lib/constants"
import { trackExternalLink } from "@/lib/analytics"
import { PANEL_TAB_CLASS } from "@/components/prompt-gallery/panel-tab-styles"
import { useI18n } from "@/lib/i18n/use-i18n"

/**
 * "Mirror" tab that points to the other deployment. Before hydration it shows the Netlify mirror,
 * matching the primary (Vercel) deployment.
 */
export function MirrorLink() {
  const { t } = useI18n()
  const [mirror, setMirror] = useState<"netlify" | "vercel">("netlify")

  useEffect(() => {
    setMirror(window.location.hostname.includes("netlify") ? "vercel" : "netlify")
  }, [])
  const label = t(mirror === "vercel" ? "panel.mirror.vercel" : "panel.mirror.netlify")
  const href = mirror === "vercel" ? SOCIAL_URLS.VERCEL : SOCIAL_URLS.NETLIFY

  return (
    <a
      id="deployment-mirror"
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      onClick={() => trackExternalLink(href, "mirror")}
      aria-label={label}
      className={PANEL_TAB_CLASS}
    >
      <Globe className="h-3.5 w-3.5 text-info-text" aria-hidden="true" />
      <span className="hidden sm:inline">{label}</span>
    </a>
  )
}
