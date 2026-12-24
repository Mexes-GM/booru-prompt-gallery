"use client"

import { copyText as writeClipboard } from "@/lib/clipboard"
import React, { Fragment, memo, useEffect, useMemo, useRef, useState } from "react"
import { motion } from "framer-motion"
import {
  Check,
  ChevronDown,
  Copy,
  ExternalLink,
  ImageOff,
  Loader2,
  Mountain,
  Send,
  Shirt,
  Smile,
  Tag,
  User,
  Users,
} from "lucide-react"
import { Card } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { InteractivePrompt } from "@/components/prompt-gallery/interactive-prompt"
import { CopyOptionsDropdown } from "@/components/prompt-gallery/copy-options-dropdown"
import { NaturalPromptBody } from "@/components/prompt-gallery/natural-prompt-body"
import { useCardPrompt, type UseCardPromptOptions } from "@/hooks/use-card-prompt"
import { useNaturalPrompt, usePromptFormat } from "@/hooks/use-natural-prompt"
import { convertPromptOnce } from "@/lib/prompt/natural-prompt-loader"
import { PROMPT_FORMAT_KEYS, type PromptFormat } from "@/lib/prompt/prompt-format"
import { useLowMotion } from "@/hooks/use-low-motion"
import { toast } from "@/hooks/use-toast"
import { tCurrent, useI18n } from "@/lib/i18n/use-i18n"
import { getGelbooruProxyUrl, getGelbooruFallbackUrl, getDanbooruCdnUrl, imageReferrerPolicy } from "@/lib/proxy-url"
import { getPostUrl } from "@/lib/constants"
import { computeGenerationResolution } from "@/lib/extension/generation-resolution"
import type { BooruPost, BooruProvider } from "@/lib/api-client"
import type { TagCategory } from "@/lib/tag-classifier"
import { categoryLabel } from "@/lib/i18n/tag-labels"
import { postToParent } from "./pocket-bridge"

const CATEGORY_BREAKDOWN = [
  { key: "appearance", Icon: Smile, className: "text-cat-appearance-text" },
  { key: "clothing", Icon: Shirt, className: "text-cat-clothing-text" },
  { key: "pose", Icon: User, className: "text-cat-pose-text" },
  { key: "scenery", Icon: Mountain, className: "text-cat-scenery-text" },
] as const

// footerHeight must match the card-content-medium CSS class including padding:
// p-3 (24px) + prompt container max-h-20 (80px) + gap + button h-8 (32px).
export const POCKET_FOOTER_HEIGHT = 152

const NO_OVERRIDES: Record<string, string> = {}
const noop = () => {}

export interface PocketCardProps {
  post: BooruPost
  promptOptions: UseCardPromptOptions
  booruProvider: BooruProvider
  height: number
  tagCounts: Record<string, number>
  globalWeights: Record<string, number>
  isGlobalWeightsEnabled: boolean
  onGlobalWeightChange?: (tag: string, weight: number) => void
  onSearch: (tag: string) => void
  onUsedPrompt: (post: BooruPost) => void
  isPreviouslyCopied?: boolean
  hasTarget?: boolean
  onNoTarget?: () => void
  matchResolution?: boolean
  maxLongSide?: number
  /** Hard per-side cap instead of a total-area budget. */
  strictResolutionCap?: boolean
  snapToBucket?: boolean
  /** Whether this origin has width/height fields configured in its SiteProfile. */
  resolutionConfigured?: boolean
  /** Called once per send when matchResolution is on but fields aren't configured yet. */
  onNoResolutionFields?: () => void
  /** The single character tag the search is locked to (folder-name form), sent so the host can file auto-downloads. */
  characterFolder?: string | null
}

/**
 * The web card (MasonryItem) in miniature, with a Send action that queues the prompt via the
 * sidepanel host. Memoized so host QUEUE_STATUS re-renders don't touch the grid.
 */
export const PocketCard = memo(function PocketCard({
  post,
  promptOptions,
  booruProvider,
  height,
  tagCounts,
  globalWeights,
  isGlobalWeightsEnabled,
  onGlobalWeightChange,
  onSearch,
  onUsedPrompt,
  isPreviouslyCopied,
  hasTarget,
  onNoTarget,
  matchResolution,
  maxLongSide,
  strictResolutionCap,
  snapToBucket,
  resolutionConfigured,
  onNoResolutionFields,
  characterFolder,
}: PocketCardProps) {
  useI18n()
  const lowMotion = useLowMotion()
  const [copied, setCopied] = useState(false)
  const [sendState, setSendState] = useState<"idle" | "queued">("idle")
  const [useFallbackUrl, setUseFallbackUrl] = useState(false)
  const [cdnRetry, setCdnRetry] = useState(0)
  const [imageGaveUp, setImageGaveUp] = useState(false)
  const [modifiedContent, setModifiedContent] = useState<string | null>(null)

  // Tracked so an unmount (virtualized grid) never sets state on a dead component.
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const sendTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => () => {
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current)
    if (sendTimerRef.current) clearTimeout(sendTimerRef.current)
  }, [])

  const {
    isAiPost,
    baseContent,
    displayContent,
    pureDisplayContent,
    classifiedTags,
    totalTagsCount,
    tagCountIndicator,
    hasActiveOptions,
    hasReplacements,
    replacedTags,
    hasAppends,
    appendedTags,
    conflictingTags,
    outfitDescription,
  } = useCardPrompt({
    post,
    tagCounts,
    ...promptOptions,
    globalWeights,
    isGlobalWeightsEnabled,
    onBaseContentChange: () => setModifiedContent(null),
  })

  const imageHeight = Math.max(80, height - POCKET_FOOTER_HEIGHT)

  const itemProvider = (post._provider || booruProvider) as BooruProvider
  const postUrl = getPostUrl(itemProvider, post.id, isAiPost)

  const { format: promptFormat, fullDetail } = usePromptFormat()
  const keepNames = promptOptions.includeCharacters && !isAiPost
  const cardOutfitDescription = outfitDescription ?? undefined
  const naturalSource = useMemo(() => ({
    prompt: baseContent,
    characters: keepNames ? post.tag_string_character : undefined,
    copyrights: keepNames ? post.tag_string_copyright : undefined,
    rating: post.rating,
    provider: itemProvider,
    handWritten: isAiPost,
    outfitDescription: cardOutfitDescription,
  }), [baseContent, keepNames, post.tag_string_character, post.tag_string_copyright, post.rating, itemProvider, isAiPost, cardOutfitDescription])
  const tagOverrides = promptOptions.tagOverrides ?? NO_OVERRIDES
  const natural = useNaturalPrompt({
    enabled: true,
    format: promptFormat,
    fullDetail,
    source: naturalSource,
    overrides: tagOverrides,
  })
  // A converter that failed to load leaves the card on tags.
  const showsNatural = natural.status === "loading" || natural.status === "ready"
  const tagPrompt = modifiedContent ?? displayContent
  const displayPrompt = showsNatural ? natural.prompt?.text ?? "" : tagPrompt

  const flashCopied = () => {
    setCopied(true)
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current)
    copyTimerRef.current = setTimeout(() => setCopied(false), 2000)
  }

  const copyText = async (text: string) => {
    try {
      await writeClipboard(text)
      flashCopied()
      onUsedPrompt(post)
    } catch (err) {
      console.warn("Clipboard copy failed:", err)
    toast({ title: tCurrent("ext.pocket.copyFailed"), description: tCurrent("ext.pocket.clipboardBlocked"), variant: "destructive", duration: 3000 })
    }
  }

  const handleCopy = (e: React.MouseEvent) => {
    e.stopPropagation()
    copyText(displayPrompt)
  }

  const copyAs = async (format: PromptFormat) => {
    if (format === "tags") return copyText(tagPrompt)
    if (format === promptFormat && natural.prompt) return copyText(natural.prompt.text)
    try {
      const converted = await convertPromptOnce(format, naturalSource, tagOverrides, fullDetail)
      await copyText(converted.text)
    } catch {
      toast({ description: tCurrent("ext.pocket.convertFailed"), variant: "destructive", duration: 3000 })
    }
  }

  const copyCategory = async (category: TagCategory) => {
    if (!pureDisplayContent) return
    const subset = classifiedTags[category]
    if (subset.length === 0) {
      toast({
        description: tCurrent("ext.pocket.noCategory", {
          category: categoryLabel(category),
        }),
        variant: "destructive",
        duration: 2000,
      })
      return
    }
    try {
      await writeClipboard(subset.join(", "))
      flashCopied()
      toast({
        description: tCurrent("ext.pocket.copiedCategory", {
          count: subset.length,
          category: categoryLabel(category),
          unit: tCurrent(
            subset.length === 1 ? "ext.pocket.categoryTag" : "ext.pocket.categoryTags",
          ),
        }),
        duration: 2000,
      })
    } catch (err) {
      console.error(err)
    }
  }

  const handleSend = async (e: React.MouseEvent) => {
    e.stopPropagation()
    try {
      await writeClipboard(displayPrompt)
    } catch (err) {
      console.warn("Clipboard copy in iframe failed:", err)
    }
    // Missing post dimensions degrade gracefully: the prompt still sends as-is.
    const resolution = matchResolution
      ? computeGenerationResolution(post.width, post.height, { maxLongSide, strictCap: strictResolutionCap, snapToBucket })
      : null
    postToParent({
      type: "INJECT_PROMPT",
      prompt: displayPrompt,
      ...(resolution ? { width: resolution.width, height: resolution.height } : {}),
      ...(characterFolder ? { character: characterFolder } : {}),
    })
    // Without a target the prompt would sit in the queue with nowhere to go.
    if (!hasTarget) onNoTarget?.()
    if (matchResolution && resolution && !resolutionConfigured) onNoResolutionFields?.()
    setSendState("queued")
    onUsedPrompt(post)
    if (sendTimerRef.current) clearTimeout(sendTimerRef.current)
    sendTimerRef.current = setTimeout(() => setSendState("idle"), 2500)
  }

  // Double-click sends, except on the prompt (selectable text) or a button/link.
  const handleCardDoubleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement
    if (target.closest(".prompt-container") || target.closest("button, a")) return
    handleSend(e)
  }

  const isGelbooru = itemProvider === "gelbooru"
  const rawFileUrl = isGelbooru
    ? (post.preview_file_url || post.file_url)
    : (post.preview_file_url || post.file_url || post.large_file_url)
  const isDanbooruImg = !!rawFileUrl && (rawFileUrl.includes("donmai.us") || rawFileUrl.includes("cdn.donmai.us"))

  // Gelbooru/Rule34 go through a referrer-injecting proxy. Danbooru: CloudFront with one
  // cache-busting retry (?_r=N) before the same-origin /api/download proxy.
  const danbooruCdnUrl = getDanbooruCdnUrl(rawFileUrl || "")
  const danbooruCdnUrlWithRetry = danbooruCdnUrl && cdnRetry > 0
    ? `${danbooruCdnUrl}${danbooruCdnUrl.includes("?") ? "&" : "?"}_r=${cdnRetry}`
    : danbooruCdnUrl
  const fileUrl = (isGelbooru || itemProvider === "rule34") && rawFileUrl
    ? getGelbooruProxyUrl(rawFileUrl)
    : (danbooruCdnUrlWithRetry ?? rawFileUrl)
  const gelbooruFallbackUrl = isGelbooru && rawFileUrl ? getGelbooruFallbackUrl(rawFileUrl) : undefined
  const proxyFileUrl = isDanbooruImg
    ? `/api/download?url=${encodeURIComponent(rawFileUrl)}&inline=1`
    : gelbooruFallbackUrl
  const displayImageUrl = (useFallbackUrl && proxyFileUrl) ? proxyFileUrl : (fileUrl || "")

  const handleImageError = () => {
    if (isDanbooruImg && danbooruCdnUrl && !useFallbackUrl && cdnRetry < 1) {
      setCdnRetry(c => c + 1)
      return
    }
    if ((isDanbooruImg || gelbooruFallbackUrl) && !useFallbackUrl) {
      setUseFallbackUrl(true)
      return
    }
    setImageGaveUp(true)
  }

  const promptAdjusted = hasActiveOptions || hasReplacements || hasAppends

  return (
    <Card
      className="w-full h-full overflow-hidden card-hover group flex flex-col relative border-0"
      onDoubleClick={handleCardDoubleClick}
    >
      <div className="relative bg-muted overflow-hidden" style={{ height: imageHeight }}>
        {isPreviouslyCopied && (
          <div className="absolute top-2 left-2 z-20 pointer-events-none" aria-label={tCurrent("ext.pocket.previouslyCopied")}>
            <motion.div
              initial={lowMotion ? false : { opacity: 0, scale: 0.8 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ type: "spring", stiffness: 300, damping: 20 }}
              className="flex items-center justify-center h-5 w-5 rounded-full bg-background/80 border border-success-border shadow-sm"
            >
              <Check className="w-3 h-3 text-success-text" strokeWidth={3} />
            </motion.div>
          </div>
        )}

        {!displayImageUrl || imageGaveUp ? (
          <div className="absolute inset-0 flex items-center justify-center bg-muted">
            <ImageOff className="w-7 h-7 text-faint-foreground" aria-label={tCurrent("ext.pocket.imageUnavailable")} />
          </div>
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={displayImageUrl}
            alt={tCurrent("ext.pocket.postAlt", { provider: itemProvider, id: post.id })}
            className="absolute inset-0 w-full h-full object-cover object-top"
            loading="lazy"
            decoding="async"
            referrerPolicy={imageReferrerPolicy(itemProvider)}
            onError={handleImageError}
          />
        )}

        <a
          href={postUrl}
          target="_blank"
          rel="noopener noreferrer"
          onClick={(e) => e.stopPropagation()}
          className="absolute top-2 right-2 z-20 flex h-7 w-7 items-center justify-center rounded-full bg-background/80 text-muted-foreground shadow-sm transition-opacity hover:bg-background/95 hover:text-foreground focus-ring opacity-100 [@media(hover:hover)]:opacity-0 group-hover:opacity-100 group-focus-within:opacity-100"
          aria-label={tCurrent("ext.pocket.openPost")}
          title={tCurrent("ext.pocket.openPost")}
        >
          <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
        </a>

        {promptAdjusted && (
          <div className="absolute bottom-2 left-2 z-20">
            <Tooltip>
              <TooltipTrigger asChild>
                <span
                  tabIndex={0}
                  className="flex h-5 w-5 items-center justify-center rounded-full bg-overlay/60 shadow-sm cursor-help focus-ring"
                  aria-label={tCurrent("ext.pocket.adjusted")}
                >
                  <span className="h-2 w-2 rounded-full bg-info" aria-hidden="true" />
                </span>
              </TooltipTrigger>
              <TooltipContent side="top" className="text-xs max-w-[14rem]">
                <div className="flex flex-col gap-0.5">
                  <span className="font-medium">{tCurrent("ext.pocket.adjusted")}</span>
                  {hasActiveOptions && <span className="text-muted-foreground">{tCurrent("ext.pocket.smartExclusion")}</span>}
                  {replacedTags.map(r => (
                    <span key={`r-${r.from}-${r.to}`} className="text-muted-foreground">{r.from} → {r.to}</span>
                  ))}
                  {appendedTags.map(a => (
                    <span key={`a-${a.from}`} className="text-muted-foreground">{a.from} + {a.append.join(", ")}</span>
                  ))}
                </div>
              </TooltipContent>
            </Tooltip>
          </div>
        )}

        {totalTagsCount > 0 && (
          <div className="absolute bottom-2 right-2 z-10">
            <Tooltip>
              <TooltipTrigger asChild>
                <span
                  tabIndex={0}
                  className="px-1.5 py-0.5 rounded-md bg-overlay/60 text-overlay-foreground/90 text-[11px] font-medium tabular-nums flex items-center gap-1 shadow-sm cursor-help focus-ring"
                  aria-label={`${totalTagsCount} ${tCurrent("ext.pocket.tags")}`}
                >
                  <Tag className="w-3 h-3 opacity-70" aria-hidden="true" />
                  {totalTagsCount}
                </span>
              </TooltipTrigger>
              <TooltipContent side="top" className="text-xs">
                <div className="flex flex-col gap-1 min-w-[8.5rem]">
                  <span className="font-medium">{totalTagsCount} {tCurrent("ext.pocket.tags")}</span>
                  <div className="grid grid-cols-[auto_1fr_auto] items-center gap-x-1.5 gap-y-0.5">
                    {CATEGORY_BREAKDOWN.map(({ key, Icon, className }) => (
                      <Fragment key={key}>
                        <Icon className={`w-3 h-3 ${className}`} aria-hidden="true" />
                        <span className="text-muted-foreground">{categoryLabel(key)}</span>
                        <span className="tabular-nums text-right">{classifiedTags[key].length}</span>
                      </Fragment>
                    ))}
                  </div>
                  {/* Hidden when characters are excluded so an anonymized prompt doesn't leak identity. */}
                  {tagCountIndicator && promptOptions.includeCharacters && (
                    <span className="flex items-center gap-1.5 border-t border-border pt-1 text-muted-foreground">
                      <Users className="w-3 h-3" aria-hidden="true" />
                      {tCurrent("ext.pocket.characterPosts")}{" "}
                      <span className="text-popover-foreground tabular-nums">{tagCountIndicator}</span>
                    </span>
                  )}
                </div>
              </TooltipContent>
            </Tooltip>
          </div>
        )}
      </div>

      <div className="card-content-medium flex flex-col justify-between" style={{ height: POCKET_FOOTER_HEIGHT }}>
        <div className="bg-muted/50 rounded-lg overflow-hidden prompt-container">
          {showsNatural ? (
            <NaturalPromptBody
              format={promptFormat}
              view={natural}
              fullDetail={fullDetail}
              isExpanded={false}
              onToggleFullDetail={noop}
            />
          ) : (
            <InteractivePrompt
              initialPrompt={displayContent}
              onUpdate={setModifiedContent}
              globalWeights={globalWeights}
              onSearch={onSearch}
              onPromoteToGlobal={isGlobalWeightsEnabled ? onGlobalWeightChange : undefined}
              conflictingTags={conflictingTags}
            />
          )}
        </div>

        <div className="flex button-group items-stretch isolate w-full mt-2">
          <Button
            onClick={handleCopy}
            variant="outline"
            className={`flex-none w-8 focus-ring rounded-r-none border-r-0 px-0 h-8 transition-colors ${
              copied ? "bg-success-soft text-success-text border-success-border hover:bg-success-soft" : ""
            }`}
            title={tCurrent("ext.pocket.copy")}
            aria-label={copied
              ? tCurrent("ext.pocket.copied")
              : showsNatural
                ? tCurrent("ext.pocket.copyFormat", { format: tCurrent(PROMPT_FORMAT_KEYS[promptFormat].label) })
                : tCurrent("ext.pocket.copy")}
            aria-busy={natural.status === "loading" || undefined}
            disabled={!displayPrompt}
          >
            {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
          </Button>
          <CopyOptionsDropdown
            classifiedTags={classifiedTags}
            onCopyCategory={copyCategory}
            disabled={!tagPrompt}
            contentClassName="z-[10005]"
            copyAs={{ current: showsNatural ? promptFormat : "tags", onSelect: copyAs }}
            trigger={
              <Button
                variant="outline"
                className="flex-none w-5 px-0 h-8 rounded-none border-r-0 focus-ring text-muted-foreground"
                disabled={!tagPrompt}
                aria-label={tCurrent("ext.pocket.copyOptions")}
                title={tCurrent("ext.pocket.copyOptionsTitle")}
              >
                <ChevronDown className="h-3 w-3" aria-hidden="true" />
              </Button>
            }
          />
          <Button
            onClick={handleSend}
            variant={sendState === "queued" ? "outline" : "default"}
            className={`pocket-card-send-btn flex-1 min-w-0 focus-ring rounded-l-none text-xs px-2 h-8 font-semibold transition-colors ${
              sendState === "queued" ? "border-warning-border text-warning-text bg-warning-soft hover:bg-warning-soft" : ""
            }`}
            disabled={!displayPrompt}
            title={tCurrent("ext.pocket.sendTitle")}
          >
            {sendState === "queued"
              ? <Loader2 className={`w-3.5 h-3.5 shrink-0 ${lowMotion ? "animate-spin-reduced" : "animate-spin"}`} />
              : <Send className="w-3.5 h-3.5 shrink-0" />}
            <span className="ml-1 truncate">{tCurrent(sendState === "queued" ? "ext.pocket.queued" : "ext.pocket.send")}</span>
          </Button>
        </div>
      </div>
    </Card>
  )
})
