"use client"

/** The classic builder's source of variations: content rating, booru and which posts to sample from. */
import { useEffect, useMemo, useState } from "react"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Search, Pencil, Ban, AlertTriangle, SlidersHorizontal } from "lucide-react"
import type { PackRatingMode } from "@/hooks/use-pack-seed-search"
import type { MessageKey } from "@/lib/i18n"
import { tCurrent, useI18n } from "@/lib/i18n/use-i18n"
import { hasMultipleTags, getProviderTagLimit, type BooruProvider } from "@/lib/api-client"
import { splitRatingFromTags, formatRatingBreakdown, type RatingBreakdown } from "@/lib/pack/source-rating"
import { PROVIDERS, PROVIDER_LABELS } from "./provider-select"

export type PackTagsSource = "current" | "custom" | "empty"

export interface PackSourceAnswers {
  ratingMode: PackRatingMode
  tagsSource: PackTagsSource
  /** Set by "From a character": these tags came with the typed character, not from the user's source settings. */
  fromCharacter?: boolean
  /** The tags to search, resolved from tagsSource at Apply time. */
  searchTags: string
  /** Independent of the main gallery's tab. */
  booruProvider: BooruProvider
}

export interface PackSourceModalProps {
  /** Also the draft's starting point every time it opens. */
  answers: PackSourceAnswers
  onApply: (answers: PackSourceAnswers) => void
  /** Closing without applying (Cancel, X, Escape, backdrop). */
  onCancel: () => void
  /** The "Current search" option. */
  currentSearchTags: string
  /** How many posts are currently loaded for these answers. */
  postCount: number
  /** Ratings of those loaded posts; hidden when null or empty. */
  ratingBreakdown?: RatingBreakdown | null
  open: boolean
}

const RATING_OPTIONS: { value: "sfw" | "nsfw"; label: MessageKey; description: MessageKey }[] = [
  { value: "sfw", label: "pack.source.safe", description: "pack.source.safeDesc" },
  { value: "nsfw", label: "pack.source.nsfw", description: "pack.source.nsfwDesc" },
]

const NSFW_SUB_OPTIONS: { value: "questionable" | "explicit" | "both"; label: MessageKey; description: MessageKey }[] = [
  { value: "questionable", label: "pack.source.questionable", description: "pack.source.questionableDesc" },
  { value: "explicit", label: "pack.source.explicit", description: "pack.source.explicitDesc" },
  { value: "both", label: "pack.source.both", description: "pack.source.bothDesc" },
]

/** How many tags a comma-separated string has, so the UI can say how many are over the limit. */
function countUserTags(tags: string): number {
  return tags.split(',').map((t) => t.trim()).filter(Boolean).length
}

/** The smallest limit that still fits every tag, else the most permissive; never `exclude`. */
function recommendProvider(tagCount: number, exclude: BooruProvider): BooruProvider | null {
  const candidates = PROVIDERS.filter((p) => p !== exclude)
  const fitting = candidates
    .filter((p) => getProviderTagLimit(p) >= tagCount)
    .sort((a, b) => getProviderTagLimit(a) - getProviderTagLimit(b))
  if (fitting.length > 0) return fitting[0]
  const mostPermissive = [...candidates].sort((a, b) => getProviderTagLimit(b) - getProviderTagLimit(a))[0]
  return mostPermissive ?? null
}

/** Short label for the trigger chip, e.g. "NSFW · Explicit · Gelbooru". */
export function summarizePackSourceAnswers(answers: PackSourceAnswers): string {
  const rating =
    answers.ratingMode === "sfw"
      ? tCurrent("pack.source.summary.sfw")
      : answers.ratingMode === "both"
        ? tCurrent("pack.source.summary.both")
        : tCurrent("pack.source.summary.nsfw", {
            tier:
              answers.ratingMode === "questionable"
                ? tCurrent("pack.source.questionable")
                : tCurrent("pack.source.explicit"),
          })
  return `${rating} · ${PROVIDER_LABELS[answers.booruProvider]}`
}

export function PackSourceModal({ answers, onApply, onCancel, currentSearchTags, postCount, ratingBreakdown, open }: PackSourceModalProps) {
  useI18n()
  const [ratingTier, setRatingTier] = useState<"sfw" | "nsfw">(answers.ratingMode === "sfw" ? "sfw" : "nsfw")
  const [nsfwSub, setNsfwSub] = useState<"questionable" | "explicit" | "both">(
    answers.ratingMode === "sfw" ? "questionable" : answers.ratingMode
  )
  const [tagsSource, setTagsSource] = useState<PackTagsSource>(answers.tagsSource)
  const [customTags, setCustomTags] = useState(answers.tagsSource === "custom" ? answers.searchTags : currentSearchTags)
  const [booruProvider, setBooruProvider] = useState<BooruProvider>(answers.booruProvider)

  // Reset the draft every time the modal opens, so a cancelled edit never leaks in next time.
  /* eslint-disable react-hooks/set-state-in-effect -- mirrors the externally-
     applied `answers` prop into local draft state on open; not derived from
     render inputs (the draft must diverge from `answers` while being edited). */
  useEffect(() => {
    if (!open) return
    setRatingTier(answers.ratingMode === "sfw" ? "sfw" : "nsfw")
    setNsfwSub(answers.ratingMode === "sfw" ? "questionable" : answers.ratingMode)
    setTagsSource(answers.tagsSource)
    setCustomTags(answers.tagsSource === "custom" ? answers.searchTags : currentSearchTags)
    setBooruProvider(answers.booruProvider)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])
  /* eslint-enable react-hooks/set-state-in-effect */

  const effectiveTags = tagsSource === "current" ? currentSearchTags : tagsSource === "custom" ? customTags : ""
  // A `rating:` tag in the search wins over the selector: disagreeing, they would match no posts.
  const searchRating = useMemo(() => splitRatingFromTags(effectiveTags), [effectiveTags])
  const shownTier: "sfw" | "nsfw" = searchRating.rating ? (searchRating.rating === "sfw" ? "sfw" : "nsfw") : ratingTier
  const shownSub = searchRating.rating && searchRating.rating !== "sfw" ? searchRating.rating : nsfwSub

  const tagLimitWarning = useMemo(() => {
    if (tagsSource !== "custom") return null
    const tags = splitRatingFromTags(customTags).tags
    if (!hasMultipleTags(tags, booruProvider, 0)) return null
    const limit = getProviderTagLimit(booruProvider)
    const tagCount = countUserTags(tags)
    const recommended = recommendProvider(tagCount, booruProvider)
    return { limit, tagCount, recommended }
  }, [tagsSource, customTags, booruProvider])

  const ratingMode: PackRatingMode = searchRating.rating ?? (ratingTier === "sfw" ? "sfw" : nsfwSub)
  const breakdownText = ratingBreakdown ? formatRatingBreakdown(ratingBreakdown, {
    explicit: tCurrent("pack.source.explicit").toLowerCase(),
    questionable: tCurrent("pack.source.questionable").toLowerCase(),
  }) : ""

  const handleApply = () => {
    onApply({ ratingMode, tagsSource, searchTags: searchRating.tags, booruProvider })
  }

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) onCancel() }}>
      <DialogContent className="max-w-md max-h-[90vh] overflow-y-auto space-y-4">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <SlidersHorizontal className="w-4 h-4 text-mode-pack-text" />
            {tCurrent("pack.source.title")}
          </DialogTitle>
          <DialogDescription>
            {tCurrent("pack.source.description")}{" "}
            {tCurrent("pack.source.postsLoaded", {
              count: postCount,
              breakdown: breakdownText
                ? tCurrent("pack.source.postsLoadedBreakdown", { breakdown: breakdownText })
                : "",
            })}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-2">
          <Label className="text-xs font-medium text-muted-foreground uppercase tracking-wider">{tCurrent("pack.source.ratingLabel")}</Label>
          <div className="grid grid-cols-2 gap-1.5">
            {RATING_OPTIONS.map((opt) => {
              const isSelected = shownTier === opt.value
              return (
                <button
                  type="button"
                  key={opt.value}
                  onClick={() => setRatingTier(opt.value)}
                  disabled={!!searchRating.rating}
                  className={`relative overflow-hidden flex flex-col items-center justify-center gap-0.5 py-2.5 text-xs font-medium rounded-md border transition-all duration-200 disabled:cursor-not-allowed ${isSelected ? 'bg-mode-pack-soft border-mode-pack-border text-mode-pack-text shadow-sm' : 'bg-muted/30 border-transparent text-muted-foreground hover:bg-muted/60 hover:text-foreground'}`}
                >
                  <span>{tCurrent(opt.label)}</span>
                  <span className="text-xs font-normal">{tCurrent(opt.description)}</span>
                </button>
              )
            })}
          </div>

          {shownTier === "nsfw" && (
            <div className="grid grid-cols-3 gap-1.5 pt-1">
              {NSFW_SUB_OPTIONS.map((opt) => {
                const isSelected = shownSub === opt.value
                return (
                  <button
                    type="button"
                    key={opt.value}
                    onClick={() => setNsfwSub(opt.value)}
                    disabled={!!searchRating.rating}
                    className={`relative overflow-hidden flex flex-col items-center justify-center gap-0.5 py-2 text-xs font-medium rounded-md border transition-all duration-200 disabled:cursor-not-allowed ${isSelected ? 'bg-warning-soft border-warning-border text-warning-text shadow-sm' : 'bg-muted/30 border-transparent text-muted-foreground hover:bg-muted/60 hover:text-foreground'}`}
                  >
                    <span>{tCurrent(opt.label)}</span>
                    <span className="text-xs font-normal leading-tight text-center">{tCurrent(opt.description)}</span>
                  </button>
                )
              })}
            </div>
          )}

          {searchRating.rating && (
            <p className="text-xs text-muted-foreground">
              {tCurrent("pack.source.ratingTagNote")}
            </p>
          )}
        </div>

        <div className="space-y-2">
          <Label htmlFor="pack-source-provider" className="text-xs font-medium text-muted-foreground uppercase tracking-wider">{tCurrent("pack.source.sampleFrom")}</Label>
          <Select value={booruProvider} onValueChange={(v) => setBooruProvider(v as BooruProvider)}>
            <SelectTrigger id="pack-source-provider" className="h-10">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {PROVIDERS.map((p) => (
                <SelectItem key={p} value={p}>{PROVIDER_LABELS[p]}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-2">
          <Label className="text-xs font-medium text-muted-foreground uppercase tracking-wider">{tCurrent("pack.source.postsToSample")}</Label>
          <div className="grid grid-cols-3 gap-1.5">
            <button
              type="button"
              onClick={() => setTagsSource("current")}
              disabled={!currentSearchTags.trim()}
              className={`relative overflow-hidden flex items-center justify-center gap-1 py-2 text-xs font-medium rounded-md border transition-all duration-200 disabled:opacity-40 disabled:cursor-not-allowed ${tagsSource === "current" ? 'bg-mode-pack-soft border-mode-pack-border text-mode-pack-text shadow-sm' : 'bg-muted/30 border-transparent text-muted-foreground hover:bg-muted/60 hover:text-foreground'}`}
            >
              <Search className="w-3 h-3" />
              {tCurrent("pack.source.current")}
            </button>
            <button
              type="button"
              onClick={() => setTagsSource("custom")}
              className={`relative overflow-hidden flex items-center justify-center gap-1 py-2 text-xs font-medium rounded-md border transition-all duration-200 ${tagsSource === "custom" ? 'bg-mode-pack-soft border-mode-pack-border text-mode-pack-text shadow-sm' : 'bg-muted/30 border-transparent text-muted-foreground hover:bg-muted/60 hover:text-foreground'}`}
            >
              <Pencil className="w-3 h-3" />
              {tCurrent("pack.source.custom")}
            </button>
            <button
              type="button"
              onClick={() => setTagsSource("empty")}
              className={`relative overflow-hidden flex items-center justify-center gap-1 py-2 text-xs font-medium rounded-md border transition-all duration-200 ${tagsSource === "empty" ? 'bg-mode-pack-soft border-mode-pack-border text-mode-pack-text shadow-sm' : 'bg-muted/30 border-transparent text-muted-foreground hover:bg-muted/60 hover:text-foreground'}`}
            >
              <Ban className="w-3 h-3" />
              {tCurrent("pack.source.empty")}
            </button>
          </div>

          <p className="text-xs text-muted-foreground">
            {tagsSource === "current" && tCurrent("pack.source.currentDesc")}
            {tagsSource === "custom" && tCurrent("pack.source.customDesc")}
            {tagsSource === "empty" && tCurrent("pack.source.emptyDesc")}
          </p>

          {tagsSource === "custom" ? (
            <Textarea
              value={customTags}
              onChange={(e) => setCustomTags(e.target.value)}
              placeholder={tCurrent("pack.source.customPlaceholder")}
              className="text-xs font-mono min-h-[3rem] resize-none"
            />
          ) : (
            <div className="text-xs font-mono min-h-[3rem] rounded-md border border-border/50 bg-muted/30 p-2.5 text-muted-foreground">
              {tagsSource === "empty"
                ? <span className="italic">{tCurrent("pack.source.noTags")}</span>
                : (currentSearchTags.trim() || <span className="italic">{tCurrent("pack.source.noCurrentTags")}</span>)}
            </div>
          )}

          {tagLimitWarning && (
            <div className="flex items-start gap-2 rounded-lg border border-warning-border bg-warning-soft p-2.5">
              <AlertTriangle className="w-3.5 h-3.5 text-warning-text flex-shrink-0 mt-0.5" />
              <div className="flex-1 space-y-1.5">
                <p className="text-xs text-warning-text">
                  {tCurrent("pack.source.limitWarning", {
                    provider: PROVIDER_LABELS[booruProvider],
                    limit:
                      tagLimitWarning.limit === 1
                        ? tCurrent("pack.source.tagLimit.one")
                        : tCurrent("pack.source.tagLimit.many", {
                            count: tagLimitWarning.limit,
                          }),
                    count: tagLimitWarning.tagCount,
                  })}
                </p>
                {tagLimitWarning.recommended && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-6 text-xs px-2 border-warning-border text-warning-text hover:bg-warning-soft"
                    onClick={() => setBooruProvider(tagLimitWarning.recommended!)}
                  >
                    {tCurrent("pack.source.switchTo", {
                      provider: PROVIDER_LABELS[tagLimitWarning.recommended],
                      limit:
                        getProviderTagLimit(tagLimitWarning.recommended) === Infinity
                          ? tCurrent("pack.source.noLimit")
                          : tCurrent("pack.source.upTo", {
                              count: getProviderTagLimit(tagLimitWarning.recommended),
                            }),
                    })}
                  </Button>
                )}
              </div>
            </div>
          )}
        </div>

        <DialogFooter>
          <Button type="button" variant="ghost" onClick={onCancel}>{tCurrent("pack.source.cancel")}</Button>
          <Button type="button" onClick={handleApply}>{tCurrent("pack.source.apply")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
