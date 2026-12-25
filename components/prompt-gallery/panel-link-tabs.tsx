"use client"

import { GithubIcon } from "@/components/icons/brand-icons"
import { MirrorLink } from "@/components/prompt-gallery/deployment-status"
import { SupportButton } from "@/components/prompt-gallery/support-button"
import { PANEL_TAB_CLASS } from "@/components/prompt-gallery/panel-tab-styles"
import { trackExternalLink } from "@/lib/analytics"
import { SOCIAL_URLS } from "@/lib/constants"
import { useI18n } from "@/lib/i18n/use-i18n"

/** Right-hand folder tabs on the search panel: Support, GitHub, Mirror. Icon-only on mobile. */
export function PanelLinkTabs() {
  const { t } = useI18n()
  return (
    <div className="flex items-end gap-1 pointer-coarse:gap-2.5">
      <SupportButton />
      <a
        id="github-repo"
        href={SOCIAL_URLS.GITHUB}
        target="_blank"
        rel="noopener noreferrer"
        onClick={() => trackExternalLink(SOCIAL_URLS.GITHUB, 'github')}
        aria-label={t('panel.githubAria')}
        className={PANEL_TAB_CLASS}
      >
        <GithubIcon size={14} aria-hidden="true" />
        <span className="hidden sm:inline">GitHub</span>
      </a>
      <MirrorLink />
    </div>
  )
}
