"use client"

import { useEffect, useState } from "react"
import useSWR from "swr"
import { Activity, Globe, Triangle } from "lucide-react"
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import { SOCIAL_URLS } from "@/lib/constants"
import { trackExternalLink } from "@/lib/analytics"
import { PANEL_TAB_CLASS } from "@/components/prompt-gallery/panel-tab-styles"
import { useI18n } from "@/lib/i18n/use-i18n"
import type { MessageKey } from "@/lib/i18n"

type DeploymentStatus = "up" | "down" | "paused" | "unknown"

interface StatusResponse {
  source: "uptimerobot" | "ping" | "none"
  checkedAt: string
  deployments: {
    vercel: { status: DeploymentStatus; url: string }
    netlify: { status: DeploymentStatus; url: string }
  }
}

const fetcher = (url: string) => fetch(url).then((res) => res.json())

const STATUS_META: Record<
  DeploymentStatus,
  { dot: string; labelKey: MessageKey; ping: boolean }
> = {
  up: { dot: "bg-success", labelKey: "status.operational", ping: true },
  down: { dot: "bg-destructive", labelKey: "status.down", ping: false },
  paused: { dot: "bg-warning", labelKey: "status.paused", ping: false },
  unknown: { dot: "bg-muted-foreground/50", labelKey: "status.checking", ping: false },
}

function StatusPill({
  name,
  href,
  status,
  icon,
}: {
  name: string
  href: string
  status: DeploymentStatus
  icon: React.ReactNode
}) {
  const { t } = useI18n()
  const meta = STATUS_META[status]
  const statusLabel = t(meta.labelKey)
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <a
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          onClick={() => trackExternalLink(href, "status")}
          className="inline-flex items-center gap-1.5 rounded-full border border-border/50 bg-muted/30 px-2.5 py-1 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted/60 focus:outline-none focus:ring-2 focus:ring-primary focus:ring-offset-2"
          aria-label={t('status.deploymentAria', { name, status: statusLabel })}
        >
          <span className="relative flex h-2 w-2">
            {meta.ping && (
              <span
                className={`absolute inline-flex h-full w-full animate-ping rounded-full opacity-75 motion-reduce:hidden ${meta.dot}`}
              />
            )}
            <span className={`relative inline-flex h-2 w-2 rounded-full ${meta.dot}`} />
          </span>
          {icon}
          <span>{name}</span>
        </a>
      </TooltipTrigger>
      <TooltipContent side="bottom" className="text-xs">
        {t('status.pill', { name, status: statusLabel })}
      </TooltipContent>
    </Tooltip>
  )
}

/** Live status badges for the Vercel and Netlify deployments, from the CDN-cached /api/status. */
export function DeploymentStatusBadges() {
  const { t } = useI18n()
  const { data } = useSWR<StatusResponse>("/api/status", fetcher, {
    refreshInterval: 60_000,
    revalidateOnFocus: false,
    revalidateOnReconnect: true,
  })

  const vercel = data?.deployments.vercel.status ?? "unknown"
  const netlify = data?.deployments.netlify.status ?? "unknown"

  return (
    <TooltipProvider>
      <div className="mt-3 flex w-full justify-center">
        <div className="inline-flex items-center gap-2 rounded-full border border-border/40 bg-muted/20 py-1 pl-3 pr-1.5">
          <span className="flex items-center gap-1 text-[11px] font-medium text-muted-foreground">
            <Activity className="h-3 w-3" />
            {t('status.serverStatus')}
          </span>
          <StatusPill
            name="Vercel"
            href={SOCIAL_URLS.VERCEL}
            status={vercel}
            icon={<Triangle className="h-3 w-3 fill-current" />}
          />
          <StatusPill
            name="Netlify"
            href={SOCIAL_URLS.NETLIFY}
            status={netlify}
            icon={<Globe className="h-3 w-3" />}
          />
        </div>
      </div>
    </TooltipProvider>
  )
}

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
