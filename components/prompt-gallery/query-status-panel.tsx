"use client"

import { Alert, AlertDescription } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { AlertTriangle, EyeOff, Infinity as InfinityIcon } from "lucide-react"
import { cn } from "@/lib/utils"
import {
  hasMultipleTags,
  getFinalQueryTagsWithMeta,
  getProviderTagLimit,
  detectMisusedMetatags,
  type BooruProvider,
  type ScoreTier,
} from "@/lib/api-client"
import { PROVIDER_NAMES } from "@/lib/booru/tag-limits"
import { useI18n } from "@/lib/i18n/use-i18n"

interface QueryStatusPanelProps {
  searchTags: string
  ratingFilter: string
  order: string
  appliedTagCountFilter: string
  appliedScoreTier: ScoreTier
  booruProvider: BooruProvider
  /** "card": boxed breakdown with a usage bar (extension side panel). "inline": one quiet line under the search input. */
  variant?: "card" | "inline"
  /** Shown on the inline variant's right side when > 0. */
  blacklistCount?: number
}

/** Active query breakdown with tag-limit usage, plus warnings for too many tags and misused metatags. */
export function QueryStatusPanel({
  searchTags,
  ratingFilter,
  order,
  appliedTagCountFilter,
  appliedScoreTier,
  booruProvider,
  variant = "card",
  blacklistCount = 0,
}: QueryStatusPanelProps) {
  const { t } = useI18n()
  const queryMeta = getFinalQueryTagsWithMeta(searchTags, ratingFilter, order, appliedTagCountFilter, booruProvider, appliedScoreTier)
  const isUnlimited = queryMeta.slotLimit === Infinity
  const isAtLimit = !isUnlimited && queryMeta.slotsUsed >= queryMeta.slotLimit
  const providerLabel = PROVIDER_NAMES[booruProvider] ?? booruProvider
  const providerTagLimit = getProviderTagLimit(booruProvider)

  const tagTooltip = (tag: (typeof queryMeta.tags)[number]) =>
    tag.dropped
      ? t('query.dropped', { provider: providerLabel, limit: queryMeta.slotLimit })
      : tag.countsTowardsLimit
        ? isUnlimited ? t('query.countedUnlimited') : t('query.countsTowardsLimit')
        : t('query.free')
  const limitTooltip = isUnlimited
    ? t('query.limitUnlimited', { provider: providerLabel })
    : t(
        queryMeta.slotLimit === 1 ? 'query.limitDocumentedOne' : 'query.limitDocumentedOther',
        { provider: providerLabel, limit: queryMeta.slotLimit },
      )

  return (
    <div className="space-y-2">
      {variant === "inline" && (
        <div className="flex flex-col gap-1.5 px-0.5 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between sm:gap-4">
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            <span className="hidden sm:inline">{t('query.sendingTo', { provider: providerLabel })}</span>
            {queryMeta.tags.map((tag, index) => (
              <Tooltip key={`${tag.value}-${index}`}>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    className={cn(
                      "cursor-help rounded-md bg-muted px-1.5 py-0.5 font-mono text-[11px] text-foreground/80 focus-ring",
                      tag.dropped && "line-through text-destructive-text/80 bg-destructive/10"
                    )}
                  >
                    {tag.value}
                  </button>
                </TooltipTrigger>
                <TooltipContent side="top" className="text-xs">
                  {tagTooltip(tag)}
                </TooltipContent>
              </Tooltip>
            ))}
          </div>
          <div className="flex shrink-0 items-center gap-3.5">
            <Tooltip>
              <TooltipTrigger asChild>
                <button type="button" className={cn("flex cursor-help items-center gap-1.5 rounded-sm focus-ring", isAtLimit && "text-warning-text")}>
                  {isUnlimited ? (
                    <>
                      <InfinityIcon className="h-3.5 w-3.5" />
                      {t('query.noTagLimit')}
                    </>
                  ) : (
                    <>
                      <span className="flex gap-0.5" aria-hidden="true">
                        {Array.from({ length: Math.min(queryMeta.slotLimit, 6) }, (_, i) => (
                          <span
                            key={i}
                            className={cn(
                              "h-1.5 w-3.5 rounded-full transition-colors duration-150 ease-out",
                              i < queryMeta.slotsUsed ? (isAtLimit ? "bg-warning" : "bg-primary") : "bg-muted-foreground/25"
                            )}
                          />
                        ))}
                      </span>
                      {t('query.slotsUsed', { used: queryMeta.slotsUsed, limit: queryMeta.slotLimit })}
                    </>
                  )}
                </button>
              </TooltipTrigger>
              <TooltipContent side="top" className="max-w-[260px] text-xs">
                {limitTooltip}
              </TooltipContent>
            </Tooltip>
            {blacklistCount > 0 && (
              <span className="flex items-center gap-1.5">
                <EyeOff className="h-3.5 w-3.5" />
                {t(blacklistCount === 1 ? 'query.blacklistedOne' : 'query.blacklistedOther', { count: blacklistCount })}
              </span>
            )}
          </div>
        </div>
      )}

      {variant === "card" && (
        <div className="flex flex-col gap-2 text-xs text-foreground/80 bg-muted/30 p-2 rounded-md border border-border/30">
          <div className="flex items-center justify-between gap-2">
            <span className="font-medium">{t('query.activeQuery')}</span>
            <Tooltip>
              <TooltipTrigger asChild>
                <span className={cn(
                  "flex items-center gap-1 font-mono text-[10px] px-1.5 py-0.5 rounded-full border cursor-help",
                  isUnlimited
                    ? "border-info-border bg-info-soft text-info-text"
                    : isAtLimit
                      ? "border-warning-border bg-warning-soft text-warning-text"
                      : "border-border/50 bg-background/60 text-muted-foreground"
                )}>
                  {isUnlimited ? (
                    <>
                      <InfinityIcon className="h-3 w-3" />
                      {t(queryMeta.slotsUsed === 1 ? 'query.tagsUsedOne' : 'query.tagsUsedOther', { count: queryMeta.slotsUsed })}
                    </>
                  ) : (
                    t('query.tagsUsedOfLimit', { used: queryMeta.slotsUsed, limit: queryMeta.slotLimit })
                  )}
                </span>
              </TooltipTrigger>
              <TooltipContent side="top" className="max-w-[260px] text-xs">
                {limitTooltip}
              </TooltipContent>
            </Tooltip>
          </div>

          <div className="h-1.5 w-full rounded-full bg-border/40 overflow-hidden">
            {isUnlimited ? (
              <div
                className="h-full rounded-full bg-gradient-to-r from-info/70 via-info/30 to-transparent bg-[length:200%_100%] animate-[shimmer_2.5s_linear_infinite]"
                style={{ width: '100%' }}
              />
            ) : (
              <div
                className={cn(
                  "h-full rounded-full transition-all",
                  isAtLimit ? "bg-warning" : "bg-primary/70"
                )}
                style={{ width: `${Math.min(100, (queryMeta.slotsUsed / queryMeta.slotLimit) * 100)}%` }}
              />
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {queryMeta.tags.map((tag, index) => (
              <Tooltip key={`${tag.value}-${index}`}>
                <TooltipTrigger asChild>
                  <Badge
                    variant="secondary"
                    className={cn(
                      "text-[10px] px-1.5 py-0 h-5 font-mono cursor-help",
                      tag.dropped && "opacity-50 line-through border border-destructive/40 text-destructive-text/80 bg-destructive/5",
                      !tag.dropped && tag.countsTowardsLimit && (isUnlimited ? "border border-info-border" : "border border-primary/30"),
                      !tag.dropped && !tag.countsTowardsLimit && "border border-success-border text-success-text bg-success-soft"
                    )}
                  >
                    {tag.value}
                  </Badge>
                </TooltipTrigger>
                <TooltipContent side="top" className="text-xs">
                  {tagTooltip(tag)}
                </TooltipContent>
              </Tooltip>
            ))}
            {booruProvider === "aibooru" && searchTags.includes("has:prompt") && (
              <Badge variant="outline" className="text-[10px] px-1.5 py-0 h-5 text-success-text border-success-border bg-success-soft">
                has:prompt
              </Badge>
            )}
          </div>
        </div>
      )}

      {/* The extra-slot count must mirror getFinalQueryTagsWithMeta's order-tag count, or this
          warning and the slot bar disagree (e.g. Shuffle on Danbooru). */}
      {hasMultipleTags(searchTags, booruProvider, order === 'popular' || order === 'random' ? 1 : 0) && (
        <Alert variant="destructive" className="py-2">
          <AlertTriangle className="h-4 w-4" />
          <AlertDescription className="text-xs">
            {t(
              providerTagLimit === 1 ? 'query.frontTagWarningOne' : 'query.frontTagWarningOther',
              { provider: providerLabel, limit: providerTagLimit },
            )}
          </AlertDescription>
        </Alert>
      )}

      {/* Only from metatags typed by hand; the app's own controls already use per-provider syntax. */}
      {detectMisusedMetatags(searchTags, booruProvider).map((warning, index) => (
        <Alert key={`${warning.tag}-${index}`} className="py-2 border-warning-border bg-warning-soft">
          <AlertTriangle className="h-4 w-4 text-warning-text" />
          <AlertDescription className="text-xs text-warning-text">
            <span className="font-mono font-medium">{warning.tag}</span>: {warning.message}
            {warning.suggestion && (
              <> {t('query.tryInsteadBefore')}<span className="font-mono font-medium">{warning.suggestion}</span>{t('query.tryInsteadAfter')}</>
            )}
          </AlertDescription>
        </Alert>
      ))}
    </div>
  )
}
