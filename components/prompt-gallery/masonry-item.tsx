import { Fragment, useCallback, useMemo, memo, useState, useEffect, useRef } from "react"
import dynamic from "next/dynamic"
import { motion, AnimatePresence } from "framer-motion"
import { useLowMotion } from "@/hooks/use-low-motion"
import { isDanbooruCircuitOpen, openDanbooruCircuit } from "@/lib/booru/danbooru-circuit"
import { Button } from "@/components/ui/button"
import {
    Copy,
    Check,
    ChevronDown,
    Shirt,
    User,
    Mountain,
    Smile,
    Users,
    Loader2,
    Tag,
    Sparkles,
    Package,
    ImageOff,
} from "lucide-react"
import { BooruPost, BooruProvider } from "@/lib/api-client"
import { getPostUrl } from "@/lib/constants"
import { getGelbooruProxyUrl, getGelbooruFallbackUrl, getDanbooruCdnUrl, imageReferrerPolicy } from "@/lib/proxy-url"
import { type BackgroundMode } from "@/lib/background-detector"
import { type MatchStrictness } from "@/lib/background-context"
import { type OutfitSettings } from "@/lib/outfit-swap"
import { type TagCategory } from "@/lib/tag-classifier"
import { PACK_AXES } from "@/lib/tag-taxonomy"
import { TAG_CATEGORY_ICONS } from "@/components/tag-category-icon"
import { useI18n } from "@/lib/i18n/use-i18n"
import type { MessageKey } from "@/lib/i18n"
import type { ConvertMeta } from "./ai-convert-sticky-footer"
import { useCardPrompt } from "@/hooks/use-card-prompt"
import { useNaturalPrompt, usePromptFormat } from "@/hooks/use-natural-prompt"
import { convertPromptOnce } from "@/lib/prompt/natural-prompt-loader"
import { PROMPT_FORMAT_KEYS, type PromptFormat } from "@/lib/prompt/prompt-format"
import { NaturalPromptBody } from "./natural-prompt-body"
import { cardJobKey, getCardJob, setCardJob, type CardJob } from "@/lib/comfyui/card-jobs"
import { SendGlyph } from "./comfyui-motion"

// Loaded once a card sends to ComfyUI; cards that never send don't pay for it.
const loadComfyCardJob = () => import("./comfyui-card-job").then((m) => m.ComfyCardJob)
const ComfyCardJob = dynamic(loadComfyCardJob, { ssr: false, loading: () => null })
// Fetched when the pointer or focus reaches Send, so the send's motion can
// start on the click instead of after a download.
const preloadComfySend = () => {
    void loadComfyCardJob().catch(() => {})
    void import("./comfyui-send").catch(() => {})
}

const MERGE_PART_ACTIVE_CLASS: Record<TagCategory, string> = {
    appearance: 'bg-cat-appearance text-cat-appearance-foreground shadow-cat-appearance/30',
    clothing: 'bg-cat-clothing text-cat-clothing-foreground shadow-cat-clothing/30',
    equipment: 'bg-cat-equipment text-cat-equipment-foreground shadow-cat-equipment/30',
    pose: 'bg-cat-pose text-cat-pose-foreground shadow-cat-pose/30',
    scenery: 'bg-cat-scenery text-cat-scenery-foreground shadow-cat-scenery/30',
    creature: 'bg-cat-creature text-cat-creature-foreground shadow-cat-creature/30',
    other: 'bg-muted text-foreground',
}

// Retries (10s, then 20s) are bounded: each failure counts toward the gallery's
// image-error threshold, so endless retries of one broken file paused infinite scroll.
const MAX_IMAGE_RETRIES = 2
const IMAGE_RETRY_BASE_MS = 10_000

// Per-category breakdown shown inside the tag-count chip's tooltip.
const CATEGORY_BREAKDOWN = [
    { key: "appearance", labelKey: "category.appearance", Icon: Smile, className: "text-cat-appearance-text" },
    { key: "clothing", labelKey: "category.clothing", Icon: Shirt, className: "text-cat-clothing-text" },
    { key: "pose", labelKey: "category.pose", Icon: User, className: "text-cat-pose-text" },
    { key: "scenery", labelKey: "category.scenery", Icon: Mountain, className: "text-cat-scenery-text" },
] as const

const CATEGORY_LABEL_KEYS: Record<TagCategory, MessageKey> = {
    appearance: "category.appearance",
    clothing: "category.clothing",
    equipment: "category.equipment",
    pose: "category.pose",
    scenery: "category.scenery",
    creature: "category.creature",
    other: "category.other",
}

import { InteractivePrompt } from "@/components/prompt-gallery/interactive-prompt"
import { Tooltip, TooltipTrigger, TooltipContent } from "@/components/ui/tooltip"
import { SaveFavoriteButton } from "./save-favorite-button"
import { CardActionsMenu } from "./card-actions-menu"
import { CopyOptionsDropdown } from "./copy-options-dropdown"
import { FavoriteFolder } from "@/hooks/use-booru-favorites"
import { track, trackExternalLink } from "@/lib/analytics"
import { toast } from "@/hooks/use-toast"
import { SCALE_CONFIG } from "@/components/masonry-grid"
import type { TagAppendRule } from "@/lib/cleanPrompt"

const PARTICLES = Array.from({ length: 12 })

const SuccessOverlay = memo(({ onSkip }: { onSkip?: () => void }) => {
    const lowMotion = useLowMotion()
    const { t } = useI18n()
    return (
        <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            // Touch: taps pass through so users can reach "Copy options" underneath.
            className="absolute inset-0 z-50 flex items-center justify-center bg-overlay/60 backdrop-blur-[2px] rounded-xl cursor-pointer pointer-coarse:pointer-events-none"
            role="button"
            aria-label={t('card.closeSuccessOverlay')}
            tabIndex={0}
            onClick={(e) => {
                e.stopPropagation()
                onSkip?.()
            }}
            onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                    e.stopPropagation()
                    onSkip?.()
                }
            }}
        >
            <div className="relative flex flex-col items-center justify-center pointer-events-none">
                {!lowMotion && PARTICLES.map((_, i) => (
                    <motion.div
                        key={i}
                        initial={{ x: 0, y: 0, scale: 0, opacity: 1 }}
                        animate={{
                            x: Math.cos(i * (360 / PARTICLES.length) * (Math.PI / 180)) * 60,
                            y: Math.sin(i * (360 / PARTICLES.length) * (Math.PI / 180)) * 60,
                            scale: [0, 1.5, 0],
                            opacity: [1, 1, 0]
                        }}
                        transition={{ duration: 0.6, ease: "easeOut" }}
                        className="absolute w-1.5 h-1.5 bg-success rounded-full shadow-[0_0_8px_var(--success)]"
                    />
                ))}

                <motion.div
                    initial={lowMotion ? { scale: 1, rotate: 0 } : { scale: 0.95, rotate: -45, opacity: 0 }}
                    animate={{ scale: 1, rotate: 0, opacity: 1 }}
                    transition={lowMotion ? { duration: 0 } : { type: "spring", stiffness: 300, damping: 20 }}
                    className="bg-success rounded-full p-4 shadow-[0_0_20px_color-mix(in_oklab,var(--success)_40%,transparent)] relative z-10"
                >
                    <Check className="h-8 w-8 text-success-foreground stroke-[3px]" />
                </motion.div>

                <motion.span
                    initial={lowMotion ? { opacity: 1, y: 0 } : { opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={lowMotion ? { duration: 0 } : { delay: 0.1 }}
                    className="mt-3 text-overlay-foreground font-bold tracking-widest text-sm uppercase drop-shadow-lg"
                >
                    {t('common.copied')}
                </motion.span>
            </div>
        </motion.div>
    )
})
SuccessOverlay.displayName = "SuccessOverlay"

interface MasonryItemProps {
    post: BooruPost
    tagCounts?: Record<string, number>
    width: number
    height: number
    index?: number
    effectiveScale: "small" | "medium" | "large"
    booruProvider: BooruProvider
    isFavorited: boolean
    folders: FavoriteFolder[]
    currentFolderIds: string[]
    toggleFavorite: (id: number, provider?: string, folderId?: string | null, post?: BooruPost) => void
    createFolder: (name: string) => Promise<FavoriteFolder | null>
    isMergeMode: boolean
    isSelected: boolean
    selectedParts?: Set<TagCategory>
    onTogglePart?: (post: BooruPost, part: TagCategory) => void
    onMergeSelect: (post: BooruPost) => void
    isPackMode?: boolean
    isPackBase?: boolean
    onSetAsPackBase?: (post: BooruPost) => void
    /** Outside Pack Mode only: starts it with this post as the base, no entry modal. */
    onMakePack?: (post: BooruPost) => void
    downloadImage: (post: BooruPost) => void
    /** `format` is the prompt format the text was written in (tags when omitted). */
    copyToClipboard: (text: string, id: number, isPrompt: boolean, thumb?: string, format?: PromptFormat) => Promise<void>
    /** Counts a use (History, used mark) without touching the clipboard; Send calls it. */
    recordPromptUse: (id: number) => void
    excludeInput: string
    addInput: string
    searchTags?: string
    autoAppendSearchTags?: boolean
    /** Find & Replace lists: comma-separated, paired by index. */
    findInput?: string
    replaceInput?: string
    /** Applied after Find & Replace. */
    tagAppendRules?: TagAppendRule[]
    includeCharacters: boolean
    optimizeTags: boolean
    smartTagExclusion?: boolean
    experimentalPromptRules?: boolean
    prependAnimaArtist?: boolean
    removeLoRaTags: boolean
    removeQualityTags: boolean
    backgroundMode?: BackgroundMode
    simpleBackgroundReplacementTags?: string
    randomBackgroundPatterns?: boolean
    randomBackgroundIncludeGradients?: boolean
    detailedBackgroundsList?: string[][]
    backgroundMatchStrictness?: MatchStrictness
    /** Undefined keeps the post's clothing. */
    outfitSettings?: OutfitSettings
    /** "Fill in missing tags": add the dataset's tags to Danbooru posts. */
    datasetTagsEnabled?: boolean
    /** Rule34 and e621 tags in Danbooru's spelling. */
    danbooruSpelling?: boolean
    tagOverrides: Record<string, string>
    copiedId: number | null
    isPreviouslyCopied?: boolean
    onSkipAnimation?: () => void
    globalWeights?: Record<string, number>
    isGlobalWeightsEnabled?: boolean
    onGlobalWeightChange?: (tag: string, weight: number) => void
    onSearch?: (tag: string) => void
    onImageError?: () => void
    isNaturalLanguageMode?: boolean
    onSendToConvert?: (tags: string, imageUrl?: string, meta?: ConvertMeta) => void
    showCategoryTagBadges?: boolean
    /** Expanded in place: the full prompt shows inline, overlaying neighbours. */
    isExpanded?: boolean
    onToggleExpand?: (postId: number) => void
    /** "Send to ComfyUI" is on: the Copy button sends the same text to ComfyUI. */
    comfyMode?: boolean
}

export const MasonryItem = memo(function MasonryItem({
    post,
    tagCounts,
    width,
    height,
    index = 999,
    effectiveScale,
    booruProvider,
    isFavorited,
    folders,
    currentFolderIds,
    toggleFavorite,
    createFolder,
    isMergeMode,
    isSelected,
    selectedParts,
    onTogglePart,
    isPackMode = false,
    isPackBase = false,
    onSetAsPackBase,
    onMakePack,
    downloadImage,
    copyToClipboard,
    recordPromptUse,
    excludeInput,
    addInput,
    searchTags,
    autoAppendSearchTags = true,
    findInput = "",
    replaceInput = "",
    tagAppendRules,
    includeCharacters,
    optimizeTags,
    smartTagExclusion = true,
    experimentalPromptRules = false,
    prependAnimaArtist = false,
    removeLoRaTags,
    removeQualityTags,
    backgroundMode,
    simpleBackgroundReplacementTags,
    randomBackgroundPatterns = false,
    randomBackgroundIncludeGradients = true,
    detailedBackgroundsList,
    backgroundMatchStrictness,
    outfitSettings,
    datasetTagsEnabled = false,
    danbooruSpelling = true,
    tagOverrides,
    copiedId,
    isPreviouslyCopied,
    onSkipAnimation,
    globalWeights = {},
    isGlobalWeightsEnabled = false,
    onGlobalWeightChange,
    onSearch,
    onImageError,
    isNaturalLanguageMode = false,
    onSendToConvert,
    showCategoryTagBadges = true,
    isExpanded = false,
    onToggleExpand,
    comfyMode = false,
}: MasonryItemProps) {
    const lowMotion = useLowMotion()
    const { t } = useI18n()

    const [modifiedContent, setModifiedContent] = useState<string | null>(null)

    const [imageError, setImageError] = useState(false)
    const [retryKey, setRetryKey] = useState(0)
    const [useFallbackUrl, setUseFallbackUrl] = useState(false)
    const [imageGaveUp, setImageGaveUp] = useState(false)
    const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
    const retryCountRef = useRef(0)

    useEffect(() => {
        return () => { if (retryTimerRef.current) clearTimeout(retryTimerRef.current) }
    }, [])

    useEffect(() => {
        if (!isExpanded) return
        const onKey = (e: KeyboardEvent) => {
            if (e.key === "Escape") onToggleExpand?.(post.id)
        }
        window.addEventListener("keydown", onKey)
        return () => window.removeEventListener("keydown", onKey)
    }, [isExpanded, onToggleExpand, post.id])

    const itemProvider = post._provider || booruProvider

    // Read from the module map on mount so a card that scrolled away and back keeps its job.
    const comfyKey = cardJobKey(itemProvider, post.id)
    const [comfyJob, setComfyJobState] = useState<CardJob | null>(() => getCardJob(comfyKey))
    const [comfySending, setComfySending] = useState(false)
    // The job surface comes up on the click, before ComfyUI answers.
    const showComfyStage = comfyMode && (comfyJob !== null || comfySending)
    const setComfyJob = useCallback((job: CardJob | null) => {
        setCardJob(comfyKey, job)
        setComfyJobState(job)
    }, [comfyKey])
    const clearComfyJob = useCallback(() => setComfyJob(null), [setComfyJob])

    const handleToggleFavorite = (folderId: string | null | undefined) => {
        toggleFavorite(post.id, itemProvider, folderId, post)
    }

    const {
        isAiPost,
        aiPrompt,
        baseContent,
        displayContent,
        pureDisplayContent,
        totalTagsCount,
        tagCountIndicator,
        classifiedTags,
        hasActiveOptions,
        conflictingTags,
        hasReplacements,
        replacedTags,
        outfitDescription,
        datasetAddedTags,
    } = useCardPrompt({
        post,
        tagCounts,
        excludeInput,
        addInput,
        searchTags,
        autoAppendSearchTags,
        findInput,
        replaceInput,
        tagAppendRules,
        includeCharacters,
        optimizeTags,
        smartTagExclusion,
        experimentalPromptRules,
        prependAnimaArtist,
        removeLoRaTags,
        removeQualityTags,
        backgroundMode,
        simpleBackgroundReplacementTags,
        randomBackgroundPatterns,
        randomBackgroundIncludeGradients,
        detailedBackgroundsList,
        backgroundMatchStrictness,
        outfitSettings,
        tagOverrides,
        globalWeights,
        isGlobalWeightsEnabled,
        provider: itemProvider,
        datasetTagsEnabled,
        danbooruSpelling,
        onBaseContentChange: () => setModifiedContent(null),
    })

    // Natural formats rewrite baseContent (user edits applied, no weights). Merge and
    // AI modes work on tags, so cards stay on tags there; Pack Mode follows the format.
    const { format: promptFormat, fullDetail: globalFullDetail } = usePromptFormat()
    // "Show every detail" on one card holds until the global setting changes.
    const [detailOverride, setDetailOverride] = useState<{ fullDetail: boolean; global: boolean } | null>(null)
    const fullDetail = detailOverride?.global === globalFullDetail ? detailOverride.fullDetail : globalFullDetail
    const keepNames = includeCharacters && !isAiPost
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
    const natural = useNaturalPrompt({
        enabled: !isMergeMode && !isNaturalLanguageMode,
        format: promptFormat,
        fullDetail,
        source: naturalSource,
        overrides: tagOverrides,
        withAlternate: isExpanded,
    })
    // A converter that failed to load leaves the card on tags.
    const showsNatural = natural.status === "loading" || natural.status === "ready"
    const naturalText = natural.prompt?.text ?? ""
    const toggleFullDetail = useCallback(() => {
        setDetailOverride({ fullDetail: !fullDetail, global: globalFullDetail })
    }, [fullDetail, globalFullDetail])

    const tagPrompt = modifiedContent ?? displayContent
    const copyText = showsNatural ? naturalText : tagPrompt
    const copyFormat: PromptFormat = showsNatural ? promptFormat : "tags"
    const isCopied = copiedId === post.id
    const canSendAs = comfyMode && !isNaturalLanguageMode && !isPackMode

    const copyPrompt = (text: string, format: PromptFormat) =>
        copyToClipboard(text, post.id, !!aiPrompt, post.preview_file_url, format)

    // This card's prompt in a format, once, without changing the setting.
    // Null when the converter couldn't load (a toast says so).
    const promptIn = async (format: PromptFormat): Promise<string | null> => {
        if (format === "tags") return tagPrompt
        if (format === promptFormat && naturalText) return naturalText
        try {
            return (await convertPromptOnce(format, naturalSource, tagOverrides, fullDetail)).text
        } catch {
            toast({
                description: t('card.promptConverterFailed'),
                variant: "destructive",
                duration: 3000,
            })
            return null
        }
    }

    const copyAs = async (format: PromptFormat) => {
        const text = await promptIn(format)
        if (text) await copyPrompt(text, format)
    }

    // Sending again adds to ComfyUI's queue; the card shows the newest job (see sendToComfy).
    const sendToComfyUI = async (text: string, format: PromptFormat) => {
        if (comfySending || !text) return
        setComfySending(true)
        try {
            const { sendToComfy } = await import("./comfyui-send")
            const sent = await sendToComfy({
                prompt: text,
                sourceWidth: post.width,
                sourceHeight: post.height,
                previousJobId: comfyJob?.jobId,
                onCopyInstead: () => void copyPrompt(text, format),
            })
            if (sent) {
                setComfyJob(sent)
                recordPromptUse(post.id)
            }
        } catch {
            toast({ description: t('card.comfyLoadFailed'), variant: "destructive", duration: 3000 })
        } finally {
            setComfySending(false)
        }
    }

    const sendAs = async (format: PromptFormat) => {
        const text = await promptIn(format)
        if (text) await sendToComfyUI(text, format)
    }

    // Where focus goes when the job's own controls go away (cancel, close).
    const comfySendRef = useRef<HTMLButtonElement>(null)
    const focusComfySend = useCallback(() => comfySendRef.current?.focus(), [])
    // Touch has no hover to preload on: the first card fetches it once ComfyUI mode is on.
    useEffect(() => {
        if (comfyMode && index === 0) preloadComfySend()
    }, [comfyMode, index])

    // Identity metadata from the booru API, not guessed from the prompt. Gated by
    // includeCharacters so an anonymized prompt doesn't get the name re-injected.
    const buildConvertMeta = (): ConvertMeta | undefined => {
        if (!includeCharacters) return undefined
        const toList = (s?: string) =>
            (s || '').split(/\s+/).filter(Boolean).map((t) => t.replace(/_/g, ' ')).join(', ')
        const characters = toList(post.tag_string_character)
        const series = toList(post.tag_string_copyright)
        if (!characters && !series) return undefined
        return {
            characters: characters || undefined,
            series: series || undefined,
        }
    }

    const sendToConvert = () => onSendToConvert?.(tagPrompt, post.large_file_url, buildConvertMeta())

    const copyCategory = async (category: TagCategory) => {
        if (!pureDisplayContent) return
        const subset = classifiedTags[category]

        if (subset.length > 0) {
            track('category_tags_copied', {
                category_name: category
            })
            await copyToClipboard(subset.join(', '), post.id, false, post.preview_file_url)
        } else {
            toast({
                description: t('card.noCategoryTags', { category: t(CATEGORY_LABEL_KEYS[category]) }),
                variant: "destructive",
                duration: 2000
            })
        }
    }

    // Small cards use the preview image. Gelbooru always uses it when present: every
    // Gelbooru URL needs a Referer-setting proxy (hotlink protection 302s to hotlink.php).
    const isGelbooru = itemProvider === 'gelbooru'
    const usePreview = isGelbooru
        ? !!post.preview_file_url
        : (effectiveScale === 'small' && post.preview_file_url)
    const rawFileUrl = (usePreview ? post.preview_file_url : (post.large_file_url || post.file_url))
    const gelbooruNeedsProxy = isGelbooru && !!rawFileUrl

    // Danbooru: CloudFront is the primary path when configured (donmai's WAF/CORP blocks
    // direct cross-origin loads). Without it: try direct, and on failure open a session
    // circuit breaker that routes the rest of the session through /api/download.
    const isDanbooruImg = rawFileUrl && rawFileUrl.includes('donmai.us')
    const danbooruCdnUrl = isDanbooruImg ? getDanbooruCdnUrl(rawFileUrl!) : null

    const fileUrl = gelbooruNeedsProxy
        ? getGelbooruProxyUrl(rawFileUrl!)
        : (danbooruCdnUrl ?? rawFileUrl)

    const danbooruCircuitOpen = isDanbooruImg && !danbooruCdnUrl && isDanbooruCircuitOpen()
    const gelbooruFallbackUrl = gelbooruNeedsProxy ? getGelbooruFallbackUrl(rawFileUrl!) : undefined
    const proxyFileUrl = isDanbooruImg
      ? `/api/download?url=${encodeURIComponent(rawFileUrl!)}&inline=1`
      : gelbooruFallbackUrl
    const displayFileUrl = danbooruCircuitOpen ? proxyFileUrl! : (useFallbackUrl && proxyFileUrl ? proxyFileUrl : fileUrl)

    const handleImageError = useCallback(() => {
        // Switch to the fallback proxy once: /api/download for Danbooru, the Worker
        // for Gelbooru on CloudFront.
        const danbooruCanFallBack = isDanbooruImg && !danbooruCircuitOpen
        if (!useFallbackUrl && (danbooruCanFallBack || gelbooruFallbackUrl)) {
            if (danbooruCanFallBack && !danbooruCdnUrl) openDanbooruCircuit()
            setUseFallbackUrl(true)
            setImageError(false)
            return
        }
        setImageError(true)
        onImageError?.()
        if (retryTimerRef.current) clearTimeout(retryTimerRef.current)
        if (retryCountRef.current >= MAX_IMAGE_RETRIES) {
            setImageGaveUp(true)
            return
        }
        const delay = IMAGE_RETRY_BASE_MS * 2 ** retryCountRef.current
        retryCountRef.current++
        retryTimerRef.current = setTimeout(() => {
            setImageError(false)
            setRetryKey(k => k + 1)
        }, delay)
    }, [onImageError, isDanbooruImg, danbooruCdnUrl, danbooruCircuitOpen, gelbooruFallbackUrl, useFallbackUrl])

    // The provider decides the link; isAiPost is only a fallback when there is none,
    // since posts on other boorus can carry ai_metadata too.
    const postUrl = getPostUrl(itemProvider, post.id, isAiPost)

    const iconClass = `icon-${effectiveScale}`
    const footerHeight = SCALE_CONFIG[effectiveScale].footerHeight
    const imageHeight = height - footerHeight

    return (
        <div
            // Below `sm` the expanded card keeps its column width: widening by
            // 40px pushed left-column cards past the screen edge on phones.
            className={`group flex flex-col relative card-hover bg-card text-card-foreground border-0 rounded-xl ${isExpanded ? "overflow-visible shadow-2xl ring-2 ring-primary/40 z-30 max-sm:w-full! max-sm:ml-0!" : "overflow-hidden shadow-none"}`}
            style={{ width: isExpanded ? width + 40 : width, marginLeft: isExpanded ? -20 : 0 }}
        >
            <div
                className="relative bg-muted overflow-hidden cursor-pointer"
                style={{ height: imageHeight }}
                onClick={() => { if (!isMergeMode) onToggleExpand?.(post.id) }}
                role="button"
                tabIndex={0}
                aria-expanded={isExpanded}
                aria-label={isExpanded ? t('card.collapsePrompt') : t('card.expandPrompt')}
                onKeyDown={(e) => {
                    if ((e.key === "Enter" || e.key === " ") && !isMergeMode) {
                        e.preventDefault()
                        onToggleExpand?.(post.id)
                    }
                }}
            >
                {isPreviouslyCopied && !showComfyStage && (
                    <div className="absolute top-2 left-2 z-20 pointer-events-none" aria-label={t('card.previouslyCopied')}>
                        <motion.div
                            initial={{ opacity: 0, scale: 0.8 }}
                            animate={{ opacity: 1, scale: 1 }}
                            transition={{ type: "spring", stiffness: 300, damping: 20 }}
                            className="flex items-center justify-center h-6 w-6 rounded-full bg-background/80 border border-success-border shadow-sm"
                        >
                            <Check className="w-3.5 h-3.5 text-success-text" strokeWidth={3} />
                        </motion.div>
                    </div>
                )}

                <AnimatePresence>
                    {isMergeMode && (
                        <motion.div
                            initial={{ opacity: 0, y: 15, scale: 0.95 }}
                            animate={{ opacity: 1, y: 0, scale: 1 }}
                            exit={{ opacity: 0, y: 10, scale: 0.95 }}
                            transition={{
                                type: "spring",
                                stiffness: 400,
                                damping: 30
                            }}
                            className={`absolute inset-0 z-20 flex flex-col justify-end p-2 transition-colors ${isSelected ? 'bg-overlay/20' : 'bg-transparent'}`}
                            onClick={(e) => e.stopPropagation()}
                        >
                            <motion.div
                                className="flex items-center justify-between w-full max-w-[280px] mx-auto bg-background/85 border border-border/40 shadow-2xl rounded-2xl p-1 sm:p-1.5 gap-0.5 sm:gap-1 ring-1 ring-foreground/5"
                                initial={{ scale: 0.9, opacity: 0 }}
                                animate={{ scale: 1, opacity: 1 }}
                                transition={{ type: "spring", stiffness: 300, damping: 25 }}
                            >
                                {PACK_AXES.map(part => {
                                    const isChecked = selectedParts?.has(part)
                                    const hasTags = classifiedTags[part] && classifiedTags[part].length > 0
                                    const Icon = TAG_CATEGORY_ICONS[part]
                                    const activeColorClass = MERGE_PART_ACTIVE_CLASS[part]

                                    return (
                                        <Tooltip key={part}>
                                            <TooltipTrigger asChild>
                                                <span tabIndex={!hasTags ? -1 : 0} className="flex-1 flex min-w-0 max-w-[44px]">
                                                    <motion.button
                                                        disabled={!hasTags}
                                                        whileHover={hasTags && !lowMotion ? { scale: 1.1, y: -2 } : {}}
                                                        whileTap={hasTags ? { scale: 0.9 } : {}}
                                                        onClick={(e) => {
                                                            e.stopPropagation()
                                                            if (hasTags) onTogglePart?.(post, part)
                                                        }}
                                                        aria-label={isChecked
                                                            ? t('card.deselectCategory', { category: t(CATEGORY_LABEL_KEYS[part]) })
                                                            : t('card.selectCategory', { category: t(CATEGORY_LABEL_KEYS[part]) })}
                                                        className={`
                                                          relative flex-1 min-w-0 h-8 sm:h-9 flex items-center justify-center rounded-xl transition-all duration-300
                                                          ${!hasTags
                                                                ? `opacity-40 cursor-not-allowed bg-muted/50 text-muted-foreground`
                                                                : isChecked
                                                                    ? `${activeColorClass} shadow-lg`
                                                                    : `text-muted-foreground hover:bg-foreground/10 hover:text-foreground`
                                                            }
                                                        `}
                                                    >
                                                        {isChecked && (
                                                            <motion.div
                                                                layoutId={`active-bg-${part}-${post.id}`}
                                                                className="absolute inset-0 rounded-xl bg-gradient-to-b from-overlay-foreground/20 to-transparent"
                                                                initial={{ opacity: 0 }}
                                                                animate={{ opacity: 1 }}
                                                                exit={{ opacity: 0 }}
                                                            />
                                                        )}
                                                        <Icon className={`w-4 h-4 relative z-10 ${isChecked ? 'stroke-[2.5px]' : 'stroke-2'}`} />
                                                        {isChecked && (
                                                            <motion.div
                                                                layoutId={`glow-${part}-${post.id}`}
                                                                className="absolute inset-0 -z-10 bg-inherit blur-md opacity-40"
                                                                initial={{ opacity: 0 }}
                                                                animate={{ opacity: 1 }}
                                                            />
                                                        )}
                                                    </motion.button>
                                                </span>
                                            </TooltipTrigger>
                                            <TooltipContent side="top" className="text-[10px] capitalize font-medium">
                                                {hasTags
                                                    ? t(CATEGORY_LABEL_KEYS[part])
                                                    : t('card.noCategoryTagsShort', { category: t(CATEGORY_LABEL_KEYS[part]) })}
                                            </TooltipContent>
                                        </Tooltip>
                                    )
                                })}
                            </motion.div>
                        </motion.div>
                    )}
                </AnimatePresence>
                {/* Plain <img>: images.unoptimized is true globally, so next/image adds nothing. */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                    key={retryKey}
                    src={displayFileUrl || ''}
                    alt={t('card.imageAlt', {
                        provider: itemProvider,
                        id: post.id,
                        tags: post.tag_string ? post.tag_string.slice(0, 150) : t('card.imageAltFallback'),
                    })}
                    className="absolute inset-0 w-full h-full object-cover object-top"
                    sizes="(max-width: 640px) 50vw, (max-width: 1024px) 33vw, (max-width: 1280px) 25vw, 20vw"
                    loading={index < 8 ? "eager" : "lazy"}
                    fetchPriority={index < 8 ? "high" : "low"}
                    decoding={index < 8 ? "sync" : "async"}
                    referrerPolicy={imageReferrerPolicy(itemProvider)}
                    onError={handleImageError}
                    onLoad={() => {
                        setImageError(false)
                        setImageGaveUp(false)
                        retryCountRef.current = 0
                    }}
                />
                <AnimatePresence initial={false}>
                    {showComfyStage && (
                        <ComfyCardJob
                            key="comfy-job"
                            jobId={comfyJob?.jobId ?? null}
                            api={comfyJob?.api ?? null}
                            launching={comfySending}
                            originalSrc={displayFileUrl || ''}
                            referrerPolicy={imageReferrerPolicy(itemProvider)}
                            onDismiss={clearComfyJob}
                            returnFocus={focusComfySend}
                        />
                    )}
                </AnimatePresence>
                {imageError && (
                    <div className="absolute inset-0 flex items-center justify-center bg-muted z-10">
                        {imageGaveUp ? (
                            <ImageOff className="w-6 h-6 text-muted-foreground" aria-label={t('card.imageUnavailable')} />
                        ) : (
                            <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
                        )}
                    </div>
                )}

                {(hasActiveOptions || hasReplacements) && (
                    <div className="absolute bottom-2 left-2 z-20 flex flex-col items-start gap-1">
                        <Tooltip>
                            <TooltipTrigger asChild>
                                <button
                                    type="button"
                                    className="flex h-5 w-5 items-center justify-center rounded-full bg-overlay/60 shadow-sm cursor-help focus-ring"
                                    aria-label={[
                                        t('card.promptAdjusted'),
                                        hasActiveOptions ? t('card.skippedAddedTags') : null,
                                        hasReplacements ? t('card.tagRulesLabel', { rules: replacedTags.map(r => `${r.from} → ${r.to}`).join(', ') }) : null,
                                    ].filter(Boolean).join(t('common.sentenceJoin'))}
                                >
                                    <span className="h-2 w-2 rounded-full bg-info" aria-hidden="true" />
                                </button>
                            </TooltipTrigger>
                            <TooltipContent side="top" className="text-xs">
                                <div className="flex flex-col gap-0.5">
                                    <span className="font-medium">{t('card.promptAdjusted')}</span>
                                    {hasActiveOptions && <span className="text-muted-foreground">{t('card.skippedAddedTags')}</span>}
                                    {hasReplacements && replacedTags.map(r => (
                                        <span key={`${r.from}-${r.to}`} className="text-muted-foreground">
                                            {r.from} → {r.to}
                                        </span>
                                    ))}
                                </div>
                            </TooltipContent>
                        </Tooltip>
                    </div>
                )}

                {totalTagsCount > 0 && (
                    // Hidden on phones while expanded: the centered "Collapse" pill overlaps it.
                    <div className={`absolute bottom-2 right-2 z-10 ${isExpanded ? "max-sm:hidden" : ""}`}>
                        <Tooltip>
                            <TooltipTrigger asChild>
                                <button
                                    type="button"
                                    className="px-1.5 py-0.5 rounded-md bg-overlay/60 text-overlay-foreground/90 text-xs font-medium tabular-nums flex items-center gap-1 shadow-sm cursor-help focus-ring"
                                    aria-label={t(totalTagsCount === 1 ? 'card.tagCountAriaOne' : 'card.tagCountAriaOther', { count: totalTagsCount })}
                                >
                                    <Tag className="w-3.5 h-3.5 opacity-70" aria-hidden="true" />
                                    {totalTagsCount}
                                </button>
                            </TooltipTrigger>
                            <TooltipContent side="top" className="text-xs">
                                <div className="flex flex-col gap-1 min-w-[8.5rem]">
                                    <span className="font-medium">{t(totalTagsCount === 1 ? 'card.tagCountAriaOne' : 'card.tagCountAriaOther', { count: totalTagsCount })}</span>
                                    {showCategoryTagBadges && (
                                        <div className="grid grid-cols-[auto_1fr_auto] items-center gap-x-1.5 gap-y-0.5">
                                            {CATEGORY_BREAKDOWN.map(({ key, labelKey, Icon, className }) => (
                                                <Fragment key={key}>
                                                    <Icon className={`w-3 h-3 ${className}`} aria-hidden="true" />
                                                    <span className="text-muted-foreground">{t(labelKey)}</span>
                                                    <span className="tabular-nums text-right">{classifiedTags[key].length}</span>
                                                </Fragment>
                                            ))}
                                        </div>
                                    )}
                                    {tagCountIndicator && includeCharacters && (
                                        <span className="flex items-center gap-1.5 border-t border-border pt-1 text-muted-foreground">
                                            <Users className="w-3 h-3" aria-hidden="true" />
                                            {t('card.characterPosts')} <span className="text-popover-foreground tabular-nums">{tagCountIndicator}</span>
                                        </span>
                                    )}
                                </div>
                            </TooltipContent>
                        </Tooltip>
                    </div>
                )}

                {/* Stays visible while either popover/menu is open. */}
                <div
                    className="absolute top-2 right-2 flex items-center gap-1 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 group-focus-within:opacity-100 sm:has-[[data-state=open]]:opacity-100 transition-opacity"
                    onClick={(e) => e.stopPropagation()}
                >
                    <SaveFavoriteButton
                        folders={folders}
                        selectedFolderIds={currentFolderIds}
                        isFavorited={isFavorited}
                        onToggleFavorite={handleToggleFavorite}
                        onCreateFolder={createFolder}
                    />
                    <CardActionsMenu
                        post={post}
                        booruProvider={itemProvider}
                        postUrl={postUrl}
                        size={effectiveScale === "small" ? "sm" : "md"}
                        onConvert={sendToConvert}
                        onDownload={() => downloadImage(post)}
                        onOpenOriginal={() => trackExternalLink(postUrl, 'post')}
                        onMakePack={!isPackMode && onMakePack ? () => onMakePack(post) : undefined}
                    />
                </div>

                {/* Pointer-events-none: the click falls through to the image's toggle. */}
                {!isMergeMode && (
                    <div className="absolute inset-x-0 bottom-2 flex justify-center pointer-events-none z-10">
                        <div className={`flex items-center gap-1 rounded-full bg-overlay/65 text-overlay-foreground/95 px-2 py-0.5 text-xs font-medium shadow-sm backdrop-blur-sm transition-opacity duration-200 ${isExpanded ? "opacity-100" : "opacity-0 group-hover:opacity-100 group-focus-within:opacity-100"}`}>
                            <ChevronDown className={`w-3 h-3 transition-transform duration-300 ${isExpanded ? "rotate-180" : ""}`} />
                            {isExpanded ? t('card.collapse') : t('card.fullPrompt')}
                        </div>
                    </div>
                )}
            </div>

            <motion.div
                className={`card-content-${effectiveScale} flex flex-col overflow-hidden`}
                initial={false}
                animate={{ height: isExpanded ? "auto" : footerHeight }}
                transition={lowMotion ? { duration: 0 } : { type: "tween", duration: 0.34, ease: [0.22, 1, 0.36, 1] }}
            >
                {/* No inner scroll on touch: users scrolling the page moved this box
                    instead. Collapsed it clips with a fade; expanded it grows in full. */}
                <div
                    className={`bg-muted/50 rounded-lg overflow-y-auto pointer-coarse:overflow-hidden prompt-container min-h-0 ${isExpanded
                        // `!` so it beats the inline 65vh cap below.
                        ? "pointer-coarse:max-h-none!"
                        // Collapsed: hidden scrollbar, still wheel-scrollable.
                        : "[scrollbar-width:none] [&::-webkit-scrollbar]:hidden pointer-coarse:[mask-image:linear-gradient(to_bottom,black_65%,transparent)]"}`}
                    style={isExpanded ? { maxHeight: "65vh" } : undefined}
                >
                    {showsNatural ? (
                        <NaturalPromptBody
                            format={promptFormat}
                            view={natural}
                            fullDetail={fullDetail}
                            isExpanded={isExpanded}
                            onToggleFullDetail={toggleFullDetail}
                        />
                    ) : (
                        <InteractivePrompt
                            initialPrompt={displayContent}
                            onUpdate={setModifiedContent}
                            onPromoteToGlobal={isGlobalWeightsEnabled ? onGlobalWeightChange : undefined}
                            globalWeights={isGlobalWeightsEnabled ? globalWeights : {}}
                            onSearch={onSearch}
                            conflictingTags={conflictingTags}
                            imageTags={datasetAddedTags}
                        />
                    )}
                </div>

                <div className="flex button-group items-stretch isolate shrink-0" data-tour={index === 0 && !isPackMode ? 'copy-options' : undefined}>
                    {isPackMode ? (
                        <Button
                            onClick={() => onSetAsPackBase?.(post)}
                            className={`flex-1 focus-ring h-auto rounded-r-none border-r-0 border-mode-pack text-mode-pack-text ${isPackBase ? "" : "hover:bg-mode-pack-soft"}`}
                            variant={isPackBase ? "secondary" : "outline"}
                            aria-label={isPackBase ? t('card.packBaseAria') : t('card.useAsBaseAria')}
                        >
                            <Package className={`${iconClass} mr-1.5`} />
                            {isPackBase ? t('card.packBase') : t('card.useAsBase')}
                        </Button>
                    ) : isNaturalLanguageMode ? (
                        <Button
                            onClick={sendToConvert}
                            className="flex-1 focus-ring h-auto rounded-r-none border-r-0"
                            variant="default"
                            disabled={!displayContent}
                            aria-label={t('card.convertToNaturalAria')}
                        >
                            <Sparkles className={`${iconClass} mr-1.5 text-primary-foreground`} />
                            {t('card.convert')}
                        </Button>
                    ) : comfyMode ? (
                        <Button
                            ref={comfySendRef}
                            onClick={() => void sendToComfyUI(copyText, copyFormat)}
                            onPointerEnter={preloadComfySend}
                            onFocus={preloadComfySend}
                            className="flex-1 focus-ring h-auto rounded-r-none border-r-0"
                            variant="secondary"
                            disabled={!copyText}
                            aria-busy={comfySending || natural.status === "loading" || undefined}
                            aria-label={showsNatural
                                ? t('card.sendFormatToComfy', { format: t(PROMPT_FORMAT_KEYS[promptFormat].label) })
                                : t('card.sendToComfy')}
                        >
                            <SendGlyph sending={comfySending} className={`${iconClass} mr-1 [&_svg]:size-full!`} />
                            {t('card.send')}
                        </Button>
                    ) : (
                        <Button
                            onClick={() => copyPrompt(copyText, copyFormat)}
                            className="flex-1 focus-ring h-auto rounded-r-none border-r-0"
                            variant={isCopied ? "default" : "secondary"}
                            disabled={!copyText}
                            aria-busy={natural.status === "loading" || undefined}
                            aria-label={isCopied
                                ? t('card.copiedPrompt')
                                : showsNatural ? t('card.copyFormatPrompt', { format: t(PROMPT_FORMAT_KEYS[promptFormat].label) }) : t('card.copyPrompt')}
                        >
                            {isCopied ? (
                                <>
                                    <Check className={`${iconClass} mr-1`} />
                                    {effectiveScale === "small" ? t('card.copiedShort') : t('common.copied')}
                                </>
                            ) : (
                                <>
                                    <Copy className={`${iconClass} mr-1`} />
                                    {effectiveScale === "small" ? t('common.copy') : (isPreviouslyCopied ? t('card.copyAgain') : t('common.copy'))}
                                </>
                            )}
                        </Button>
                    )}

                    <CopyOptionsDropdown
                        classifiedTags={classifiedTags}
                        onCopyCategory={copyCategory}
                        disabled={!displayContent}
                        contentClassName="z-[10005]"
                        copyAs={{ current: copyFormat, onSelect: copyAs }}
                        sendAs={canSendAs ? sendAs : undefined}
                        trigger={
                            <Button
                                // Matches the primary half of the split button so both read as one control.
                                variant={isPackMode ? "outline" : (isNaturalLanguageMode || (!comfyMode && isCopied) ? "default" : "secondary")}
                                className={`px-2 pointer-coarse:min-w-11 focus-ring h-auto rounded-l-none ${isPackMode ? "" : "border-l border-foreground/10"}`}
                                disabled={!displayContent}
                                aria-label={canSendAs ? t('card.sendAndCopyOptions') : t('copy.options')}
                            >
                                <ChevronDown className="h-4 w-4" aria-hidden="true" />
                            </Button>
                        }
                    />
                </div>
            </motion.div>
            <AnimatePresence>
                {isCopied && <SuccessOverlay onSkip={onSkipAnimation} />}
            </AnimatePresence>
        </div>
    )
}, arePropsEqual)

// Callbacks are not compared. tagOverrides and globalWeights are compared only
// for this post's tags.
const SHALLOW_COMPARED_PROPS = [
    "isNaturalLanguageMode", "width", "height", "index", "effectiveScale", "booruProvider",
    "isFavorited", "isMergeMode", "isSelected", "isPackMode", "isPackBase", "excludeInput",
    "addInput", "searchTags", "autoAppendSearchTags", "findInput", "replaceInput", "tagAppendRules",
    "includeCharacters", "optimizeTags", "smartTagExclusion", "experimentalPromptRules",
    "prependAnimaArtist", "removeLoRaTags", "removeQualityTags", "backgroundMode",
    "simpleBackgroundReplacementTags", "randomBackgroundPatterns",
    "randomBackgroundIncludeGradients", "detailedBackgroundsList", "backgroundMatchStrictness",
    "outfitSettings", "datasetTagsEnabled", "danbooruSpelling", "isGlobalWeightsEnabled", "isPreviouslyCopied",
    "showCategoryTagBadges", "isExpanded", "comfyMode",
] as const satisfies readonly (keyof MasonryItemProps)[]

function arePropsEqual(prev: MasonryItemProps, next: MasonryItemProps) {
    if (prev.post.id !== next.post.id) return false
    if (prev.post.tag_string !== next.post.tag_string) return false
    for (const key of SHALLOW_COMPARED_PROPS) {
        if (prev[key] !== next[key]) return false
    }

    if (prev.folders !== next.folders) return false
    if (prev.currentFolderIds.length !== next.currentFolderIds.length ||
        !prev.currentFolderIds.every((id, i) => id === next.currentFolderIds[i])) return false

    if (prev.selectedParts?.size !== next.selectedParts?.size) return false
    if (prev.selectedParts && next.selectedParts) {
        for (const part of prev.selectedParts) {
            if (!next.selectedParts.has(part)) return false
        }
    }

    if (prev.copiedId !== next.copiedId && (prev.copiedId === prev.post.id || next.copiedId === next.post.id)) {
        return false
    }

    // tagCounts gets a new reference whenever a page loads, but the card only
    // reads the counts of its own character tags (tag count indicator), so
    // compare just those instead of re-rendering every card on each page load.
    if (prev.tagCounts !== next.tagCounts && next.post.tag_string_character) {
        for (const rawTag of next.post.tag_string_character.split(' ')) {
            if (!rawTag) continue
            // Same keys useCardPrompt's tagCountIndicator looks up
            const tag = rawTag.toLowerCase()
            const spaced = tag.replace(/_/g, ' ')
            if (prev.tagCounts?.[tag] !== next.tagCounts?.[tag]) return false
            if (prev.tagCounts?.[spaced] !== next.tagCounts?.[spaced]) return false
        }
    }

    const postTags = next.post.tag_string.split(' ')
    for (const tag of postTags) {
        if (prev.tagOverrides[tag] !== next.tagOverrides[tag]) return false
        if (next.isGlobalWeightsEnabled && (prev.globalWeights?.[tag] !== next.globalWeights?.[tag])) return false
    }

    return true
}
