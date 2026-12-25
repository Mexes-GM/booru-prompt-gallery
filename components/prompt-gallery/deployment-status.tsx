"use client"

import { useEffect, useState } from "react"
import { Globe } from "lucide-react"
import { SOCIAL_URLS } from "@/lib/constants"
import { trackExternalLink } from "@/lib/analytics"
import { PANEL_TAB_CLASS } from "@/components/prompt-gallery/panel-tab-styles"

/**
 * "Mirror" tab that points to the other deployment. Before hydration it shows the Netlify mirror,
 * matching the primary (Vercel) deployment.
 */
export function MirrorLink() {
  const [mirror, setMirror] = useState<{ label: string; href: string }>({
    label: "Netlify Mirror",
    href: SOCIAL_URLS.NETLIFY,
  })

  useEffect(() => {
    setMirror(window.location.hostname.includes("netlify")
      ? { label: "Vercel Mirror", href: SOCIAL_URLS.VERCEL }
      : { label: "Netlify Mirror", href: SOCIAL_URLS.NETLIFY })
  }, [])

  return (
    <a
      id="deployment-mirror"
      href={mirror.href}
      target="_blank"
      rel="noopener noreferrer"
      onClick={() => trackExternalLink(mirror.href, "mirror")}
      aria-label={mirror.label}
      className={PANEL_TAB_CLASS}
    >
      <Globe className="h-3.5 w-3.5 text-info-text" aria-hidden="true" />
      <span className="hidden sm:inline">{mirror.label}</span>
    </a>
  )
}
