"use client"

import React, { useState, useEffect, useMemo, useCallback, useRef, useDeferredValue } from "react"
import { track } from "@/lib/analytics"
import { useTheme } from "next-themes"
import {
  Loader2,
  Settings,
  RefreshCw,
  Sliders,
  Search,
  X,
  Shuffle,
  HelpCircle,
  Zap,
  ListPlus,
} from "lucide-react"
import { useBooruSearch } from "@/hooks/use-booru-search"
import { usePersistentState } from "@/hooks/use-persistent-state"
import { usePreferencesSync } from "@/hooks/use-preferences-sync"
import { userPreferences, STORAGE_KEYS } from "@/lib/storage"
import type { TagAppendRule } from "@/lib/cleanPrompt"
import { usePromptOptions } from "@/hooks/use-prompt-options"
import { useBackgroundSettings } from "@/hooks/use-background-settings"
import { useOutfitSettings } from "@/hooks/use-outfit-settings"
import { useGlobalWeights } from "@/hooks/use-global-weights"
import { usePresetsAndHistory } from "@/hooks/use-presets-and-history"
import { useFilteredPosts } from "@/hooks/use-filtered-posts"
import { useDebounce } from "@/hooks/use-debounce"
import type { UseCardPromptOptions } from "@/hooks/use-card-prompt"
import { useBulkSend, type BulkSendMode, type BulkSendQueueItem } from "@/hooks/use-bulk-send"
import { usePromptFormat } from "@/hooks/use-natural-prompt"
import { convertPromptOnce } from "@/lib/prompt/natural-prompt-loader"
import { getCachedTagOverrides } from "@/lib/supabase/client-queries"
import { useTagCounts } from "@/hooks/use-tag-counts"
import { useBlacklist } from "@/hooks/use-blacklist"
import { useToast } from "@/hooks/use-toast"
import { toastError } from "@/lib/toast-error"
import { tCurrent, useI18n } from "@/lib/i18n/use-i18n"
import { actionMessage } from "@/lib/i18n/action-message"
import { parsePromptList } from "@/lib/extension/prompt-list-parser"
import { clampMaxLongSide, MAX_MAX_LONG_SIDE, MIN_MAX_LONG_SIDE } from "@/lib/extension/generation-resolution"
import { detectSearchCharacterName } from "@/lib/pack/bulk-send"
import { shouldConfirmNsfwEnable, nextRatingFilter, ALL_RATING, SAFE_RATING } from "@/lib/nsfw-consent"
import type { BooruPost, BooruProvider } from "@/lib/api-client"
import { cn } from "@/lib/utils"
import { SearchWithAutocomplete } from "@/components/prompt-gallery/search-with-autocomplete"
import { ProviderSelect } from "@/components/prompt-gallery/provider-select"
import { TagsManagementPanel } from "@/components/prompt-gallery/tags-management-panel"
import { PromptGenerationOptionsPanel } from "@/components/prompt-gallery/prompt-generation-options-panel"
import { QueryStatusPanel } from "@/components/prompt-gallery/query-status-panel"
import { GlobalWeightsModal } from "@/components/prompt-gallery/global-weights-modal"
import { BlacklistManager } from "@/components/prompt-gallery/blacklist-manager"
import { NoResultsState } from "@/components/prompt-gallery/no-results-state"
import { TargetSetupWizard } from "@/components/prompt-gallery/target-setup-wizard"
import { ExtensionTour } from "@/components/extension-tour"
import { MasonryGrid } from "@/components/masonry-grid"
import { Card } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Label } from "@/components/ui/label"
import { Button } from "@/components/ui/button"
import { Switch } from "@/components/ui/switch"
import { Input } from "@/components/ui/input"
import { InfiniteScrollTrigger } from "@/components/ui/infinite-scroll-trigger"
import { Collapsible, CollapsibleContent } from "@/components/ui/collapsible"
import { TooltipProvider } from "@/components/ui/tooltip"
import { ThemeToggle } from "@/components/ui/theme-toggle"
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { PocketCard, POCKET_FOOTER_HEIGHT } from "./pocket-card"
import { PocketHistorySheet } from "./pocket-history-sheet"
import { PocketQueueBar } from "./pocket-queue-bar"
import { postToParent, sendQueueAction, useHostMessage } from "./pocket-bridge"

/** Tells the sidepanel wrapper the resolved theme so its chrome matches even when ThemeToggle overrides the OS preference. */
function ThemeSync() {
  const { resolvedTheme } = useTheme()
  useEffect(() => {
    if (resolvedTheme !== "dark" && resolvedTheme !== "light") return
    postToParent({ type: "THEME_CHANGE", theme: resolvedTheme })
  }, [resolvedTheme])
  return null
}

function PocketNsfwToggle({ ratingFilter, setRatingFilter, booruProvider }: {
  ratingFilter: string
  setRatingFilter: (rating: string) => void
  booruProvider: string
}) {
  useI18n()
  const [dialogOpen, setDialogOpen] = useState(false)
  const isRule34 = booruProvider === "rule34"
  const nsfwOn = isRule34 || ratingFilter !== SAFE_RATING

  const toggle = () => {
    if (shouldConfirmNsfwEnable(ratingFilter, userPreferences.getNsfwAcknowledged())) {
      setDialogOpen(true)
      return
    }
    const next = nextRatingFilter(ratingFilter)
    track("nsfw_preference_changed", { rating_filter: next, surface: "pocket" })
    setRatingFilter(next)
  }

  const confirm = () => {
    userPreferences.setNsfwAcknowledged(true)
    track("nsfw_preference_changed", { rating_filter: ALL_RATING, surface: "pocket" })
    setRatingFilter(ALL_RATING)
    setDialogOpen(false)
  }

  return (
    <>
      <button
        type="button"
        role="switch"
        aria-checked={nsfwOn}
        disabled={isRule34}
        onClick={toggle}
        title={
          isRule34
            ? tCurrent("ext.nsfw.rule34")
            : tCurrent(nsfwOn ? "ext.nsfw.showingTitle" : "ext.nsfw.safeTitle")
        }
        aria-label={tCurrent(nsfwOn ? "ext.nsfw.showingAria" : "ext.nsfw.safeAria")}
        className="flex h-8 shrink-0 items-center gap-1.5 rounded-md border border-input bg-background px-2 text-[11px] font-semibold transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-60"
      >
        <span className={nsfwOn ? "text-foreground" : "text-success-text"}>{nsfwOn ? "NSFW" : tCurrent("ext.nsfw.safeLabel")}</span>
        <span aria-hidden="true" className={cn("flex h-3.5 w-6 items-center rounded-full p-0.5 transition-colors", nsfwOn ? "bg-primary" : "bg-muted-foreground/30")}>
          <span className={cn("h-2.5 w-2.5 rounded-full transition-transform duration-200 ease-out", nsfwOn ? "translate-x-2.5 bg-primary-foreground" : "translate-x-0 bg-muted-foreground")} />
        </span>
      </button>
      <AlertDialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{tCurrent("ext.nsfw.confirmTitle")}</AlertDialogTitle>
            <AlertDialogDescription>
              {tCurrent("ext.nsfw.confirmBody")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel type="button">{tCurrent("ext.nsfw.stay")}</AlertDialogCancel>
            <AlertDialogAction type="button" onClick={confirm}>{tCurrent("ext.nsfw.show")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}

const getBulkSendMode = () => userPreferences.getBulkSendMode() as BulkSendMode
const setBulkSendModePref = (val: BulkSendMode) => userPreferences.setBulkSendMode(val)

function HostToggleRow({ id, label, hint, checked, disabled, onCheckedChange, nested = false }: {
  id: string
  label: string
  hint: string
  checked: boolean
  disabled?: boolean
  onCheckedChange: (val: boolean) => void
  nested?: boolean
}) {
  return (
    <div className={cn("flex items-center justify-between gap-2 p-1 rounded-md hover:bg-muted/30 transition-colors", nested && "pl-3")}>
      <div className="flex flex-col gap-0.5 flex-1 min-w-0">
        <Label htmlFor={id} className={cn("select-none cursor-pointer", nested ? "text-[11px] text-muted-foreground" : "text-xs")}>{label}</Label>
        <span className="text-[10px] text-muted-foreground leading-snug">{hint}</span>
      </div>
      <Switch id={id} checked={checked} disabled={disabled} onCheckedChange={onCheckedChange} className="scale-75 origin-right shrink-0" />
    </div>
  )
}

export default function ExtensionClient() {
  const { locale, t } = useI18n()
  const mainScrollRef = useRef<HTMLElement>(null)
  const search = useBooruSearch()
  usePreferencesSync()
  const [showSettings, setShowSettings] = useState(false)
  const [tourRunSignal, setTourRunSignal] = useState(0)
  const tagCounts = useTagCounts(search.allPosts, search.booruProvider)
  const { toast } = useToast()

  // Resolved once per search so card sends, Bulk Send and Import List agree on the character folder.
  const activeCharacterFolder = useMemo(
    () => detectSearchCharacterName(search.searchTags, search.allPosts),
    [search.searchTags, search.allPosts]
  )

  // Tells the host the Pocket actually booted (not an error page), for its loading screen / failover.
  useEffect(() => {
    postToParent({ type: "POCKET_READY" })
  }, [])

  useEffect(() => {
    postToParent({ type: "LOCALE_CHANGE", locale })
  }, [locale])

  // Host-owned settings (source of truth: chrome.storage). The high-frequency queue
  // status lives in PocketQueueBar so a running batch doesn't re-render the grid.
  const [hostPlatform, setHostPlatform] = useState("Unknown")
  const [autoDownload, setAutoDownload] = useState(false)
  const [backgroundGeneration, setBackgroundGeneration] = useState(false)
  const [characterSubfolders, setCharacterSubfolders] = useState(true)
  useHostMessage<Record<string, unknown>>("QUEUE_STATUS", (d) => {
    if (typeof d.platform === "string") setHostPlatform(d.platform)
    if (typeof d.autoDownloadEnabled === "boolean") setAutoDownload(d.autoDownloadEnabled)
    if (typeof d.characterSubfoldersEnabled === "boolean") setCharacterSubfolders(d.characterSubfoldersEnabled)
    if (typeof d.backgroundGenerationEnabled === "boolean") setBackgroundGeneration(d.backgroundGenerationEnabled)
  })
  useEffect(() => {
    postToParent({ type: "REQUEST_QUEUE_STATUS" })
  }, [])

  // "idle" | "arming" | "waiting" | "selected" | "none" | "error" | "cancelled"
  const [targetState, setTargetState] = useState<string>("idle")
  const [hasTargetSet, setHasTargetSet] = useState(false)
  const [wizardOpen, setWizardOpen] = useState(false)
  const targetResetRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => () => { if (targetResetRef.current) clearTimeout(targetResetRef.current) }, [])

  const resetTargetStateAfter = (ms: number) => {
    if (targetResetRef.current) clearTimeout(targetResetRef.current)
    targetResetRef.current = setTimeout(() => setTargetState("idle"), ms)
  }

  useHostMessage<{ state: string; detail?: Record<string, string | number | undefined> }>("TARGET_STATUS", ({ state, detail }) => {
    // The wizard reuses TARGET_STATUS (targetKind set, "site_profile" pings); only plain ones are ours.
    if (state === "site_profile" || (detail?.targetKind && detail.targetKind !== "prompt")) return
    setTargetState(state)
    switch (state) {
      case "waiting":
        toast({
          title: tCurrent("ext.target.clickField"),
          description: tCurrent("ext.target.clickFieldDesc", {
            count: detail?.candidates ?? 0,
            page: detail?.platform ?? tCurrent("ext.target.onPage"),
          }),
        })
        break
      case "selected":
        setHasTargetSet(true)
        postToParent({ type: "REQUEST_SITE_PROFILE_STATUS" })
        toast({
          title: tCurrent("ext.target.set"),
          description: detail?.placeholder
            ? tCurrent("ext.target.selected", {
                tag: `<${String(detail.tag || tCurrent("ext.target.inputFallback")).toLowerCase()}>`,
                placeholder: detail.placeholder,
              })
            : tCurrent("ext.target.promptsHere"),
        })
        resetTargetStateAfter(1500)
        break
      case "none":
        toastError({
          title: tCurrent("ext.target.notFound"),
          description: actionMessage(detail?.message, "ext.target.notFoundHint"),
          errorSource: "extension_target_none",
        })
        resetTargetStateAfter(2500)
        break
      case "error":
        toastError({
          title: tCurrent("ext.target.failed"),
          description: actionMessage(detail?.message, "ext.target.failedBody"),
          errorSource: "extension_target_error",
        })
        resetTargetStateAfter(2500)
        break
      case "cancelled":
        resetTargetStateAfter(500)
        break
    }
  })

  const startTargeting = useCallback(() => {
    setTargetState("arming")
    sendQueueAction({ action: "target" })
  }, [])

  // A saved or built-in prompt field means a reloaded Pocket needn't ask for a target again.
  const [profileHasPrompt, setProfileHasPrompt] = useState(false)
  const [resolutionConfigured, setResolutionConfigured] = useState(false)
  useHostMessage<Record<string, unknown>>("SITE_PROFILE_STATUS", (d) => {
    setProfileHasPrompt(!!d.promptConfigured || !!d.builtin)
    setResolutionConfigured((!!d.widthConfigured && !!d.heightConfigured) || !!d.liteGraphResolutionAvailable)
  })
  useEffect(() => {
    postToParent({ type: "REQUEST_SITE_PROFILE_STATUS" })
  }, [])
  const hasTarget = hasTargetSet || profileHasPrompt

  const guideToTarget = useCallback(() => {
    toast({
      title: tCurrent("ext.target.pickFirst"),
      description: tCurrent("ext.target.pickFirstBody"),
    })
  }, [toast])

  const guideToResolutionFields = useCallback(() => {
    toast({
      title: tCurrent("ext.target.sizeFirst"),
      description: tCurrent("ext.target.sizeFirstBody"),
    })
  }, [toast])

  // Side panels are resizable, so the column count follows the panel width.
  const [gridCols, setGridCols] = useState(2)
  useEffect(() => {
    const el = mainScrollRef.current
    if (!el) return
    const compute = () => {
      const w = el.clientWidth
      // Never 1 column: it pushes the prompt/buttons off-screen.
      if (w <= 0) return
      setGridCols(w > 900 ? 4 : w > 620 ? 3 : 2)
    }
    compute()
    const ro = new ResizeObserver(compute)
    ro.observe(el)
    return () => ro.disconnect()
  }, [search.isClient])

  const { blacklist, addTag, removeTag, resetBlacklist } = useBlacklist()

  const [addInput, setAddInput] = usePersistentState(
    "", userPreferences.getAddTagsInput, userPreferences.setAddTagsInput, "addTags", STORAGE_KEYS.ADD_TAGS
  )
  const [excludeInput, setExcludeInput] = usePersistentState(
    "", userPreferences.getExcludeTagsInput, userPreferences.setExcludeTagsInput, "excludeTags", STORAGE_KEYS.EXCLUDE_TAGS
  )
  const [findInput, setFindInput] = usePersistentState(
    "", userPreferences.getFindReplaceFindInput, userPreferences.setFindReplaceFindInput, "findReplaceFind", STORAGE_KEYS.FIND_REPLACE_FIND
  )
  const [replaceInput, setReplaceInput] = usePersistentState(
    "", userPreferences.getFindReplaceReplaceInput, userPreferences.setFindReplaceReplaceInput, "findReplaceReplace", STORAGE_KEYS.FIND_REPLACE_REPLACE
  )
  const [tagAppendRules, setTagAppendRules] = usePersistentState<TagAppendRule[]>(
    [], userPreferences.getTagAppendRules, userPreferences.setTagAppendRules, "tagAppendRules", STORAGE_KEYS.TAG_APPEND_RULES
  )

  const [matchResolution, setMatchResolution] = usePersistentState(
    false, userPreferences.getMatchResolutionEnabled, userPreferences.setMatchResolutionEnabled,
    "matchResolutionEnabled", STORAGE_KEYS.MATCH_RESOLUTION_ENABLED
  )
  const [storedMaxLongSide, setMaxLongSide] = usePersistentState(
    MAX_MAX_LONG_SIDE, userPreferences.getMatchResolutionMaxLongSide, userPreferences.setMatchResolutionMaxLongSide,
    "matchResolutionMaxLongSide", STORAGE_KEYS.MATCH_RESOLUTION_MAX_LONG_SIDE
  )
  // Clamped on read: older saved values (e.g. 2048) exceed the current limit.
  const maxLongSide = clampMaxLongSide(storedMaxLongSide)
  // Off: one side may exceed maxLongSide while total area fits. On: hard per-side ceiling.
  const [strictResolutionCap, setStrictResolutionCap] = usePersistentState(
    false, userPreferences.getMatchResolutionStrictCap, userPreferences.setMatchResolutionStrictCap,
    "matchResolutionStrictCap", STORAGE_KEYS.MATCH_RESOLUTION_STRICT_CAP
  )
  const [snapToBucket, setSnapToBucket] = usePersistentState(
    false, userPreferences.getMatchResolutionSnapToBucket, userPreferences.setMatchResolutionSnapToBucket,
    "matchResolutionSnapToBucket", STORAGE_KEYS.MATCH_RESOLUTION_SNAP_TO_BUCKET
  )
  // Committed on blur/Enter so clearing the field to retype doesn't snap back mid-edit. null = not editing.
  const [maxLongSideDraft, setMaxLongSideDraft] = useState<string | null>(null)
  const commitMaxLongSide = () => {
    if (maxLongSideDraft === null) return
    const parsed = Number.parseInt(maxLongSideDraft, 10)
    if (Number.isFinite(parsed)) setMaxLongSide(clampMaxLongSide(parsed))
    setMaxLongSideDraft(null)
  }

  const {
    includeCharacters, optimizeTags, smartTagExclusion, prependAnimaArtist, autoAppendSearchTags, experimentalPromptRules,
    setIncludeCharacters, setOptimizeTags, setSmartTagExclusion, setPrependAnimaArtist, setAutoAppendSearchTags, setExperimentalPromptRules,
  } = usePromptOptions()

  const {
    backgroundMode, setBackgroundMode,
    detailedBackgroundsList,
    simpleBackgroundReplacementTags, setSimpleBackgroundReplacementTags,
    randomBackgroundPatterns, setRandomBackgroundPatterns,
    randomBackgroundIncludeGradients, setRandomBackgroundIncludeGradients,
    backgroundMatchStrictness, setBackgroundMatchStrictness,
  } = useBackgroundSettings()

  const {
    outfitMode, setOutfitMode,
    outfitStyles, setOutfitStyles,
    outfitDetail, setOutfitDetail,
    outfitSettings, outfitCount,
  } = useOutfitSettings(search.ratingFilter === SAFE_RATING)

  const {
    globalWeights,
    isGlobalWeightsEnabled,
    isGlobalWeightsModalOpen, setIsGlobalWeightsModalOpen,
    handleGlobalWeightChange, handleClearGlobalWeights, handleRemoveGlobalWeight,
    toggleGlobalWeights,
  } = useGlobalWeights(toast)

  const {
    presets,
    history,
    previouslyCopiedPostIds,
    isPresetDialogOpen, setIsPresetDialogOpen,
    presetName, setPresetName,
    savePreset, loadPreset, deletePreset,
    addToHistory, removeHistoryItem, clearHistory,
  } = usePresetsAndHistory({ isClient: search.isClient, addInput, setAddInput, toast })

  // Stores the post snapshot so History can render it without a network round-trip.
  const handleUsedPrompt = useCallback((post: BooruPost) => {
    if (!post?.id) return
    const provider = (post._provider as BooruProvider | undefined) || search.booruProvider
    addToHistory({ postId: post.id, provider, post: { ...post, _provider: provider } })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search.booruProvider])

  const placeholders = useMemo(
    () =>
      search.isShuffle
        ? [t("ext.search.single")]
        : [
            t("ext.search.many"),
            t("ext.search.exampleFrieren"),
            t("ext.search.exampleSwimsuit"),
          ],
    [search.isShuffle, t],
  )

  // Debounced/deferred copies for the cards: controls repaint immediately, prompt re-derivation follows.
  const debouncedAddInput = useDebounce(addInput, 350)
  const debouncedExcludeInput = useDebounce(excludeInput, 350)
  const debouncedFindInput = useDebounce(findInput, 350)
  const debouncedReplaceInput = useDebounce(replaceInput, 350)
  const cardIncludeCharacters = useDeferredValue(includeCharacters)
  const cardOptimizeTags = useDeferredValue(optimizeTags)
  const cardSmartTagExclusion = useDeferredValue(smartTagExclusion)
  const cardPrependAnimaArtist = useDeferredValue(prependAnimaArtist)
  const cardExperimentalPromptRules = useDeferredValue(experimentalPromptRules)
  const cardAutoAppendSearchTags = useDeferredValue(autoAppendSearchTags)
  const cardRemoveLoRaTags = useDeferredValue(search.removeLoRaTags)
  const cardRemoveQualityTags = useDeferredValue(search.removeQualityTags)
  const cardDanbooruSpelling = useDeferredValue(search.danbooruSpelling)
  const cardBackgroundMode = useDeferredValue(backgroundMode)
  const cardIsGlobalWeightsEnabled = useDeferredValue(isGlobalWeightsEnabled)
  const debouncedSimpleBackgroundReplacementTags = useDebounce(simpleBackgroundReplacementTags, 350)

  const [tagOverrides, setTagOverrides] = useState<Record<string, string>>({})
  useEffect(() => {
    getCachedTagOverrides()
      .then(setTagOverrides)
      .catch((error) => console.error("Failed to load tag overrides:", error))
  }, [])

  const cardPromptOptions: UseCardPromptOptions = useMemo(() => ({
    excludeInput: debouncedExcludeInput,
    addInput: debouncedAddInput,
    searchTags: search.debouncedSearchTags,
    autoAppendSearchTags: cardAutoAppendSearchTags,
    findInput: debouncedFindInput,
    replaceInput: debouncedReplaceInput,
    tagAppendRules,
    includeCharacters: cardIncludeCharacters,
    optimizeTags: cardOptimizeTags,
    smartTagExclusion: cardSmartTagExclusion,
    prependAnimaArtist: cardPrependAnimaArtist,
    experimentalPromptRules: cardExperimentalPromptRules,
    removeLoRaTags: cardRemoveLoRaTags,
    removeQualityTags: cardRemoveQualityTags,
    danbooruSpelling: cardDanbooruSpelling,
    backgroundMode: cardBackgroundMode,
    simpleBackgroundReplacementTags: debouncedSimpleBackgroundReplacementTags,
    randomBackgroundPatterns,
    randomBackgroundIncludeGradients,
    detailedBackgroundsList,
    backgroundMatchStrictness,
    outfitSettings,
    tagOverrides,
  }), [
    debouncedExcludeInput, debouncedAddInput, search.debouncedSearchTags, cardAutoAppendSearchTags,
    debouncedFindInput, debouncedReplaceInput, tagAppendRules,
    cardIncludeCharacters, cardOptimizeTags, cardSmartTagExclusion, cardPrependAnimaArtist, cardExperimentalPromptRules,
    cardRemoveLoRaTags, cardRemoveQualityTags, cardDanbooruSpelling,
    cardBackgroundMode, debouncedSimpleBackgroundReplacementTags,
    randomBackgroundPatterns, randomBackgroundIncludeGradients, detailedBackgroundsList, backgroundMatchStrictness,
    outfitSettings,
    tagOverrides,
  ])

  const cardGlobalWeights = useMemo(
    () => (cardIsGlobalWeightsEnabled ? globalWeights : {}),
    [cardIsGlobalWeightsEnabled, globalWeights]
  )

  const filteredPosts = useFilteredPosts({
    allPosts: search.isClient ? search.allPosts : [],
    booruProvider: search.booruProvider,
    blacklist,
    includeCharacters: cardIncludeCharacters,
    appliedCharacterCountFilter: search.appliedCharacterCountFilter,
    tagCounts,
    appliedTagCountFilter: search.appliedTagCountFilter,
  })

  const [bulkSendMode, setBulkSendMode] = usePersistentState<BulkSendMode>(
    "real",
    getBulkSendMode,
    setBulkSendModePref,
    "bulkSendMode",
    STORAGE_KEYS.BULK_SEND_MODE
  )
  const [bulkSendConfirmCount, setBulkSendConfirmCount] = useState<number | null>(null)

  const bulkSend = useBulkSend(
    {
      allPosts: search.allPosts,
      isLoadingMore: search.isLoadingMore,
      noMoreResults: search.noMoreResults,
      sessionCapReached: search.sessionCapReached,
      scrollLimited: search.scrollLimited,
      loadMore: search.loadMore,
    },
    {
      realCleanOptions: cardPromptOptions,
      provider: search.booruProvider,
      danbooruSpelling: cardDanbooruSpelling,
      syntheticCleanOptions: cardPromptOptions,
      matchResolution,
      maxLongSide,
      strictResolutionCap,
      snapToBucket,
    }
  )

  // Bulk Send builds tag prompts; a natural-language format rewrites each the way its card shows it.
  const { format: promptFormat, fullDetail: promptFullDetail } = usePromptFormat()
  const formatBulkPrompts = useCallback(async (items: BulkSendQueueItem[]): Promise<BulkSendQueueItem[]> => {
    if (promptFormat === "tags") return items
    return Promise.all(items.map(async (item) => {
      const source = { provider: search.booruProvider, ...item.source, prompt: item.source?.prompt ?? item.prompt }
      const converted = await convertPromptOnce(promptFormat, source, tagOverrides, promptFullDetail)
      return { ...item, prompt: converted.text }
    }))
  }, [promptFormat, promptFullDetail, search.booruProvider, tagOverrides])

  const enqueueBulkPrompts = useCallback((items: { prompt: string; width?: number; height?: number }[]) => {
    // Staggered so N postMessages don't burst the channel in one tick.
    items.forEach((item, index) => {
      setTimeout(() => {
        postToParent({
          type: "INJECT_PROMPT",
          prompt: item.prompt,
          ...(item.width && item.height ? { width: item.width, height: item.height } : {}),
          ...(activeCharacterFolder ? { character: activeCharacterFolder } : {}),
        })
      }, index * 40)
    })
  }, [activeCharacterFolder])

  const runBulkSend = useCallback(async (count: number) => {
    if (!hasTarget) {
      guideToTarget()
      return
    }
    try {
      const result = await bulkSend.run(bulkSendMode, count, search.searchTags)
      if (result.produced === 0) {
        toastError({
          title: tCurrent("ext.generate.noPrompts"),
          description: tCurrent("ext.generate.noPromptsBody"),
          errorSource: "extension_bulk_send_empty",
        })
        return
      }
      enqueueBulkPrompts(await formatBulkPrompts(result.items))
      toast({
        title: result.produced === result.requested
          ? tCurrent(
              result.produced === 1 ? "ext.generate.queuedOne" : "ext.generate.queuedMany",
              { count: result.produced },
            )
          : tCurrent("ext.generate.queuedPartial", {
              count: result.produced,
              total: result.requested,
            }),
        description: result.produced < result.requested
          ? tCurrent("ext.generate.fewer")
          : tCurrent("ext.generate.sentFrom", {
              query: search.searchTags,
              mode: tCurrent(bulkSendMode === "real" ? "ext.generate.realPosts" : "ext.generate.synthetic"),
            }),
      })
    } catch {
      toastError({
        title: tCurrent("ext.generate.failed"),
        description: tCurrent("ext.generate.failedBody"),
        errorSource: "extension_bulk_send_error",
      })
    }
  }, [hasTarget, guideToTarget, bulkSend, bulkSendMode, search.searchTags, formatBulkPrompts, enqueueBulkPrompts, toast])

  const [importListOpen, setImportListOpen] = useState(false)
  const [importListText, setImportListText] = useState("")
  const importListItems = useMemo(() => parsePromptList(importListText), [importListText])
  const importListCount = importListItems.length
  const importListSizedCount = useMemo(
    () => importListItems.filter((item) => item.width && item.height).length,
    [importListItems]
  )

  const handleImportPromptList = useCallback(() => {
    if (importListItems.length === 0) return
    if (!hasTarget) {
      guideToTarget()
      return
    }
    enqueueBulkPrompts(importListItems)
    toast({
      title: tCurrent(
        importListItems.length === 1 ? "ext.import.importedOne" : "ext.import.importedMany",
        { count: importListItems.length },
      ),
      description: importListSizedCount > 0
        ? tCurrent("ext.generate.queuedSized", { count: importListSizedCount })
        : tCurrent("ext.generate.queued"),
    })
    setImportListOpen(false)
    setImportListText("")
  }, [importListItems, importListSizedCount, hasTarget, guideToTarget, enqueueBulkPrompts, toast])

  const isTagCountValid = !!search.tagCountFilter && /^\d+$/.test(search.tagCountFilter)
  const hasQuery = !!search.searchTags.trim()

  const renderCard = useCallback((post: BooruPost, _width: number, height: number) => (
    <PocketCard
      key={post.id}
      post={post}
      promptOptions={cardPromptOptions}
      booruProvider={search.booruProvider}
      height={height}
      tagCounts={tagCounts}
      globalWeights={cardGlobalWeights}
      isGlobalWeightsEnabled={cardIsGlobalWeightsEnabled}
      onGlobalWeightChange={handleGlobalWeightChange}
      onSearch={search.setSearchTags}
      onUsedPrompt={handleUsedPrompt}
      isPreviouslyCopied={previouslyCopiedPostIds.has(post.id)}
      hasTarget={hasTarget}
      onNoTarget={guideToTarget}
      matchResolution={matchResolution}
      maxLongSide={maxLongSide}
      strictResolutionCap={strictResolutionCap}
      snapToBucket={snapToBucket}
      resolutionConfigured={resolutionConfigured}
      onNoResolutionFields={guideToResolutionFields}
      characterFolder={activeCharacterFolder}
    />
  ), [
    cardPromptOptions, search.booruProvider, search.setSearchTags, tagCounts, cardGlobalWeights,
    cardIsGlobalWeightsEnabled, handleGlobalWeightChange, handleUsedPrompt, previouslyCopiedPostIds,
    hasTarget, guideToTarget, matchResolution, maxLongSide, strictResolutionCap, snapToBucket, resolutionConfigured,
    guideToResolutionFields, activeCharacterFolder,
  ])

  if (!search.isClient) {
    return (
      <div className="flex h-screen w-full items-center justify-center bg-background text-foreground">
        <Loader2 className="h-6 w-6 animate-spin text-primary-text" />
      </div>
    )
  }

  return (
    <TooltipProvider>
      <ThemeSync />
      <div className="h-screen bg-background text-foreground flex flex-col p-2.5 gap-2.5 overflow-hidden">
        <header className="w-full shrink-0 flex items-center justify-between px-1">
          <div className="flex items-center gap-1.5 min-w-0">
            <h1 className="text-sm font-bold text-foreground leading-none truncate">{tCurrent("ext.header.title")}</h1>
            <Badge variant="outline" className="text-[10px] font-semibold bg-primary/10 text-primary-text border-primary/20 px-1.5 py-0 h-4 select-none">
              {tCurrent("ext.header.pocket")}
            </Badge>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <Button
              type="button"
              variant="ghost"
              onClick={() => setTourRunSignal((n) => n + 1)}
              className="h-8 w-8 p-0 text-muted-foreground hover:text-foreground"
              title={tCurrent("ext.tour.show")}
              aria-label={tCurrent("ext.tour.aria")}
            >
              <HelpCircle size={15} />
            </Button>
            <ThemeToggle />
          </div>
        </header>

        <Card className="relative z-20 glass-effect shadow-md rounded-xl p-2.5 border-none flex flex-col gap-2 shrink-0">
          <div className="flex w-full items-center gap-1.5">
            <div className="flex flex-1 min-w-0 h-8">
              <div className="flex h-8 shrink-0 overflow-hidden rounded-l-md border border-r-0 border-input">
                <ProviderSelect
                  booruProvider={search.booruProvider}
                  setBooruProvider={search.setBooruProvider}
                  onProviderChange={() => {}}
                  className="px-2 text-[11px] gap-1"
                />
              </div>
              <div className="relative flex-1 min-w-0">
                <div className="absolute left-2 top-1/2 -translate-y-1/2 flex items-center text-muted-foreground pointer-events-none z-20">
                  <Search className="h-3.5 w-3.5" />
                </div>
                <SearchWithAutocomplete
                  value={search.searchTags}
                  setValue={search.setSearchTags}
                  onSearch={() => search.handleSearch()}
                  placeholders={placeholders}
                  className="pl-7 pr-7 h-8 text-[11px] shadow-none rounded-l-none rounded-r-md z-10 relative bg-background focus-within:ring-1 focus-within:ring-ring"
                  aria-label={tCurrent("ext.search.aria")}
                />
                {search.searchTags && (
                  <button
                    type="button"
                    onClick={search.clearSearch}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors p-1 z-20 rounded focus-ring"
                    aria-label={tCurrent("ext.search.clear")}
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>
            </div>
            <PocketNsfwToggle
              ratingFilter={search.ratingFilter}
              setRatingFilter={search.setRatingFilter}
              booruProvider={search.booruProvider}
            />
          </div>

          <div className="flex items-center gap-1.5 w-full justify-between">
            <div className="flex items-center gap-1.5">
              <Button
                type="button"
                variant="outline"
                onClick={search.toggleShuffle}
                aria-pressed={search.isShuffle}
                className={cn("h-8 w-8 p-0 shadow-sm", search.isShuffle && "border-primary/40 bg-primary/10 text-primary-text hover:bg-primary/15 hover:text-primary-text")}
                title={tCurrent(search.isShuffle ? "ext.search.shuffleOff" : "ext.search.shuffleOn")}
                aria-label={tCurrent(search.isShuffle ? "ext.search.shuffleOff" : "ext.search.shuffleOn")}
              >
                <Shuffle className="w-3.5 h-3.5" />
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={search.refresh}
                disabled={search.isValidating}
                className="h-8 w-8 p-0 shadow-sm"
                title={tCurrent(search.isShuffle ? "ext.search.reshuffle" : "ext.search.refresh")}
                aria-label={tCurrent(search.isShuffle ? "ext.search.reshuffle" : "ext.search.refresh")}
              >
                <RefreshCw className={`w-3.5 h-3.5 ${search.isValidating ? "animate-spin text-primary-text" : ""}`} />
              </Button>
              <PocketHistorySheet
                history={history}
                promptOptions={cardPromptOptions}
                globalWeights={cardGlobalWeights}
                isGlobalWeightsEnabled={cardIsGlobalWeightsEnabled}
                hasTarget={hasTarget}
                onNoTarget={guideToTarget}
                onUsedPrompt={handleUsedPrompt}
                removeHistoryItem={removeHistoryItem}
                clearHistory={clearHistory}
              />
              <Sheet open={importListOpen} onOpenChange={setImportListOpen}>
                <SheetTrigger asChild>
                  <Button type="button" variant="outline" className="h-8 w-8 p-0 shadow-sm" title={tCurrent("ext.import.open")} aria-label={tCurrent("ext.import.openAria")}>
                    <ListPlus className="w-3.5 h-3.5" />
                  </Button>
                </SheetTrigger>
                <SheetContent className="w-full sm:w-[400px] flex flex-col p-4">
                  <SheetHeader className="text-left">
                    <SheetTitle className="text-sm font-bold">{tCurrent("ext.import.title")}</SheetTitle>
                    <SheetDescription className="text-xs">
                      {tCurrent("ext.import.descBefore")}{" "}
                      <code className="font-mono">[1024x1536]</code>{" "}
                      {tCurrent("ext.import.descAfter")}
                    </SheetDescription>
                  </SheetHeader>
                  <textarea
                    value={importListText}
                    onChange={(e) => setImportListText(e.target.value)}
                    placeholder={tCurrent("ext.import.placeholder")}
                    aria-label={tCurrent("ext.import.textareaAria")}
                    className="mt-4 w-full flex-1 min-h-[220px] rounded-lg border border-input bg-background px-3 py-2 font-mono text-xs placeholder:text-faint-foreground focus:outline-none focus:ring-2 focus:ring-ring focus:border-transparent resize-none"
                  />
                  <div className="mt-3 flex items-center justify-between gap-2">
                    <span className="text-[11px] text-muted-foreground tabular-nums">
                      {importListCount > 0
                        ? `${tCurrent(importListCount === 1 ? "ext.import.promptOne" : "ext.import.promptMany", { count: importListCount })}${importListSizedCount > 0 ? ` · ${tCurrent("ext.import.sized", { count: importListSizedCount })}` : ""}`
                        : tCurrent("ext.import.empty")}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <Button type="button" variant="outline" size="sm" onClick={() => { setImportListOpen(false); setImportListText("") }}>
                        {tCurrent("ext.import.cancel")}
                      </Button>
                      <Button type="button" size="sm" disabled={importListCount === 0} onClick={handleImportPromptList}>
                        {tCurrent("ext.import.import")}
                      </Button>
                    </div>
                  </div>
                </SheetContent>
              </Sheet>
              <BlacklistManager
                blacklist={blacklist}
                onAdd={addTag}
                onRemove={removeTag}
                onReset={resetBlacklist}
                className="h-8 px-2 rounded-md shadow-sm"
              />
            </div>

            <Button
              id="extension-settings-btn"
              type="button"
              variant="outline"
              onClick={() => setShowSettings(!showSettings)}
              aria-expanded={showSettings}
              aria-controls="pocket-settings"
              className={cn(
                "h-8 px-2.5 gap-1.5 shadow-sm text-xs font-semibold",
                showSettings ? "bg-primary/10 text-primary-text border-primary/30 hover:bg-primary/15 hover:text-primary-text" : "text-muted-foreground hover:text-foreground"
              )}
              title={tCurrent("ext.settings.title")}
            >
              <Settings size={14} className={cn("transition-transform duration-300 ease-out", showSettings && "rotate-90")} />
              <span>{tCurrent("ext.settings.open")}</span>
            </Button>
          </div>

          <Collapsible open={showSettings} onOpenChange={setShowSettings}>
            <CollapsibleContent id="pocket-settings" className="overflow-hidden data-[state=closed]:animate-collapsible-up data-[state=open]:animate-collapsible-down">
              <div className="p-2.5 bg-muted/20 border border-border/50 rounded-lg flex flex-col gap-3 max-h-[48vh] overflow-y-auto overscroll-contain">
                <h2 className="text-[10px] font-bold tracking-wider uppercase text-muted-foreground flex items-center gap-1 select-none">
                  <Sliders size={10} /> {tCurrent("ext.settings.heading")}
                </h2>

                <TagsManagementPanel
                  variant="compact"
                  addInput={addInput}
                  setAddInput={setAddInput}
                  isPresetDialogOpen={isPresetDialogOpen}
                  setIsPresetDialogOpen={setIsPresetDialogOpen}
                  presetName={presetName}
                  setPresetName={setPresetName}
                  savePreset={savePreset}
                  presets={presets}
                  loadPreset={loadPreset}
                  deletePreset={deletePreset}
                  excludeInput={excludeInput}
                  setExcludeInput={setExcludeInput}
                  findInput={findInput}
                  setFindInput={setFindInput}
                  replaceInput={replaceInput}
                  setReplaceInput={setReplaceInput}
                  tagAppendRules={tagAppendRules}
                  setTagAppendRules={setTagAppendRules}
                  tagCountFilter={search.tagCountFilter}
                  setTagCountFilter={search.setTagCountFilter}
                  setAppliedTagCountFilter={search.setAppliedTagCountFilter}
                  isTagCountSupported
                  isTagCountValid={isTagCountValid}
                  scoreTier={search.scoreTier}
                  setScoreTier={search.setScoreTier}
                  setAppliedScoreTier={search.setAppliedScoreTier}
                  characterCountFilter={search.characterCountFilter}
                  setCharacterCountFilter={search.setCharacterCountFilter}
                  setAppliedCharacterCountFilter={search.setAppliedCharacterCountFilter}
                  includeCharacters={includeCharacters}
                />

                <QueryStatusPanel
                  searchTags={search.searchTags}
                  ratingFilter={search.ratingFilter}
                  order={search.order}
                  appliedTagCountFilter={search.appliedTagCountFilter}
                  appliedScoreTier={search.appliedScoreTier}
                  booruProvider={search.booruProvider}
                />

                <PromptGenerationOptionsPanel
                  variant="compact"
                  isPromptOptionsExpanded={showSettings}
                  setIsPromptOptionsExpanded={setShowSettings}
                  booruProvider={search.booruProvider}
                  includeCharacters={includeCharacters}
                  setIncludeCharacters={setIncludeCharacters}
                  optimizeTags={optimizeTags}
                  setOptimizeTags={setOptimizeTags}
                  smartTagExclusion={smartTagExclusion}
                  setSmartTagExclusion={setSmartTagExclusion}
                  prependAnimaArtist={prependAnimaArtist}
                  setPrependAnimaArtist={setPrependAnimaArtist}
                  experimentalPromptRules={experimentalPromptRules}
                  setExperimentalPromptRules={setExperimentalPromptRules}
                  autoAppendSearchTags={autoAppendSearchTags}
                  setAutoAppendSearchTags={setAutoAppendSearchTags}
                  removeLoRaTags={search.removeLoRaTags}
                  setRemoveLoRaTags={search.setRemoveLoRaTags}
                  removeQualityTags={search.removeQualityTags}
                  setRemoveQualityTags={search.setRemoveQualityTags}
                  danbooruSpelling={search.danbooruSpelling}
                  setDanbooruSpelling={search.setDanbooruSpelling}
                  isGlobalWeightsEnabled={isGlobalWeightsEnabled}
                  toggleGlobalWeights={toggleGlobalWeights}
                  setIsGlobalWeightsModalOpen={setIsGlobalWeightsModalOpen}
                  backgroundMode={backgroundMode}
                  setBackgroundMode={setBackgroundMode}
                  simpleBackgroundReplacementTags={simpleBackgroundReplacementTags}
                  setSimpleBackgroundReplacementTags={setSimpleBackgroundReplacementTags}
                  randomBackgroundPatterns={randomBackgroundPatterns}
                  setRandomBackgroundPatterns={setRandomBackgroundPatterns}
                  randomBackgroundIncludeGradients={randomBackgroundIncludeGradients}
                  setRandomBackgroundIncludeGradients={setRandomBackgroundIncludeGradients}
                  backgroundMatchStrictness={backgroundMatchStrictness}
                  setBackgroundMatchStrictness={setBackgroundMatchStrictness}
                  outfitMode={outfitMode}
                  setOutfitMode={setOutfitMode}
                  outfitStyles={outfitStyles}
                  setOutfitStyles={setOutfitStyles}
                  outfitDetail={outfitDetail}
                  setOutfitDetail={setOutfitDetail}
                  outfitCount={outfitCount}
                  outfitSafeOnly={search.ratingFilter === SAFE_RATING}
                />

                <div className="flex flex-col gap-1 border-t pt-2">
                  <span className="text-[10px] font-bold tracking-wider uppercase text-muted-foreground select-none px-1">{tCurrent("ext.settings.generator")}</span>
                  <HostToggleRow
                    id="auto-download"
                    label={tCurrent("ext.settings.autoDownload")}
                    hint={hostPlatform === "SeaArt" || hostPlatform === "Unknown"
                      ? tCurrent("ext.settings.autoDownloadHint")
                      : tCurrent("ext.settings.seaartOnly")}
                    checked={autoDownload}
                    disabled={hostPlatform !== "SeaArt" && hostPlatform !== "Unknown"}
                    onCheckedChange={(val) => {
                      setAutoDownload(val)
                      sendQueueAction({ action: "set_auto_download", value: val })
                    }}
                  />
                  {autoDownload && (
                    <HostToggleRow
                      nested
                      id="character-subfolders"
                      label={tCurrent("ext.settings.groupCharacter")}
                      hint={tCurrent("ext.settings.groupCharacterHint")}
                      checked={characterSubfolders}
                      onCheckedChange={(val) => {
                        setCharacterSubfolders(val)
                        sendQueueAction({ action: "set_character_subfolders", value: val })
                      }}
                    />
                  )}
                  <HostToggleRow
                    id="background-generation"
                    label={tCurrent("ext.settings.background")}
                    hint={tCurrent("ext.settings.backgroundHint")}
                    checked={backgroundGeneration}
                    onCheckedChange={(val) => {
                      setBackgroundGeneration(val)
                      sendQueueAction({ action: "set_background_generation", value: val })
                    }}
                  />
                  <HostToggleRow
                    id="match-resolution"
                    label={tCurrent("ext.settings.matchResolution")}
                    hint={tCurrent("ext.settings.matchResolutionHint")}
                    checked={matchResolution}
                    onCheckedChange={setMatchResolution}
                  />
                  {matchResolution && (
                    <>
                      <div className="flex items-center justify-between gap-2 p-1 pl-3">
                        <Label htmlFor="max-long-side" className="text-[11px] text-muted-foreground select-none cursor-pointer">
                          {tCurrent("ext.settings.maxLongSide")}
                        </Label>
                        <Input
                          id="max-long-side"
                          type="number"
                          min={MIN_MAX_LONG_SIDE}
                          max={MAX_MAX_LONG_SIDE}
                          step={64}
                          inputMode="numeric"
                          value={maxLongSideDraft ?? String(maxLongSide)}
                          onChange={(e) => setMaxLongSideDraft(e.target.value)}
                          onBlur={commitMaxLongSide}
                          onKeyDown={(e) => { if (e.key === "Enter") commitMaxLongSide() }}
                          className="h-6 w-20 text-[11px] px-2 tabular-nums"
                        />
                      </div>
                      <HostToggleRow
                        nested
                        id="strict-resolution-cap"
                        label={tCurrent("ext.settings.strict")}
                        hint={tCurrent(strictResolutionCap ? "ext.settings.strictOn" : "ext.settings.strictOff")}
                        checked={strictResolutionCap}
                        onCheckedChange={setStrictResolutionCap}
                      />
                      <HostToggleRow
                        nested
                        id="snap-to-bucket"
                        label={tCurrent("ext.settings.snap")}
                        hint={tCurrent(snapToBucket ? "ext.settings.snapOn" : "ext.settings.snapOff")}
                        checked={snapToBucket}
                        onCheckedChange={setSnapToBucket}
                      />
                    </>
                  )}
                </div>
              </div>
            </CollapsibleContent>
          </Collapsible>

          <div id="extension-bulk-send" className="flex flex-col gap-1.5 border-t pt-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-bold tracking-wider uppercase text-muted-foreground flex items-center gap-1 select-none">
                <Zap size={10} /> {tCurrent("ext.bulk.title")}
              </span>
              <div className="bg-muted/50 p-0.5 rounded-md flex gap-0.5" role="radiogroup" aria-label={tCurrent("ext.bulk.modeAria")}>
                {(["real", "synthetic"] as const).map((mode) => (
                  <Button
                    key={mode}
                    type="button"
                    variant="ghost"
                    size="sm"
                    role="radio"
                    aria-checked={bulkSendMode === mode}
                    disabled={bulkSend.isRunning}
                    onClick={() => setBulkSendMode(mode)}
                    title={mode === "real" ? tCurrent("ext.bulk.realHint") : tCurrent("ext.bulk.syntheticHint")}
                    className={cn(
                      "h-5 px-1.5 text-[10px] rounded-sm",
                      bulkSendMode === mode
                        ? "bg-background shadow-sm text-foreground font-semibold hover:bg-background"
                        : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    {tCurrent(mode === "real" ? "ext.bulk.real" : "ext.bulk.synthetic")}
                  </Button>
                ))}
              </div>
            </div>

            {bulkSend.isRunning ? (
              <div className="flex items-center gap-2 h-7 px-1" role="status">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-primary-text shrink-0" />
                <span className="text-[11px] text-muted-foreground truncate">{bulkSend.progressLabel}</span>
              </div>
            ) : (
              <div className="flex items-center gap-1.5">
                {[20, 40, 50].map((count) => (
                  <Button
                    key={count}
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={!hasQuery}
                    onClick={() => setBulkSendConfirmCount(count)}
                    className="h-7 flex-1 text-xs font-semibold shadow-sm tabular-nums"
                    title={hasQuery
                      ? tCurrent("ext.bulk.sendCount", {
                          count,
                          mode: tCurrent(bulkSendMode === "real" ? "ext.bulk.real" : "ext.bulk.synthetic"),
                          query: search.searchTags,
                        })
                      : tCurrent("ext.bulk.needQuery")}
                  >
                    {count}
                  </Button>
                ))}
              </div>
            )}
            <p className="text-[10px] text-faint-foreground truncate px-0.5" title={search.searchTags}>
              {hasQuery
                ? tCurrent("ext.bulk.fromQuery", { query: search.searchTags })
                : tCurrent("ext.bulk.searchFirst")}
            </p>
          </div>
        </Card>

        <AlertDialog open={bulkSendConfirmCount !== null} onOpenChange={(open) => { if (!open) setBulkSendConfirmCount(null) }}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>{tCurrent("ext.bulk.confirmTitle", { count: bulkSendConfirmCount ?? 0 })}</AlertDialogTitle>
              <AlertDialogDescription>
                {tCurrent("ext.bulk.confirmBodyBefore", { count: bulkSendConfirmCount ?? 0 })}{search.searchTags}
                {tCurrent("ext.bulk.confirmBodyAfter")}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>{tCurrent("ext.bulk.cancel")}</AlertDialogCancel>
              <AlertDialogAction
                onClick={() => {
                  const count = bulkSendConfirmCount
                  setBulkSendConfirmCount(null)
                  if (count !== null) runBulkSend(count)
                }}
              >
                {tCurrent("ext.bulk.send")}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

        <main ref={mainScrollRef as React.RefObject<HTMLElement>} className="flex-1 overflow-y-auto relative scrollbar-none pb-24 overscroll-contain">
          {search.isLoading ? (
            <div className="flex h-48 w-full items-center justify-center">
              <Loader2 className="h-6 w-6 animate-spin text-primary-text" />
            </div>
          ) : search.isEmpty ? (
            <div className="flex flex-col w-full items-center justify-center text-center gap-3 pt-2">
              <NoResultsState className="py-4 px-0" />
              <Button size="sm" variant="outline" onClick={search.clearSearch} className="h-7 text-[11px]">
                {tCurrent("ext.search.clear")}
              </Button>
            </div>
          ) : (
            <>
              <MasonryGrid
                items={filteredPosts}
                forceColumns={gridCols}
                gap={10}
                scale="medium"
                footerHeightOverride={POCKET_FOOTER_HEIGHT}
                scrollContainerRef={mainScrollRef as React.RefObject<HTMLElement>}
                renderItem={renderCard}
              />

              <div className="pt-4 flex items-center justify-center">
                {search.sessionCapReached ? (
                  <div className="space-y-1 max-w-xs mx-auto text-center">
                    <p className="text-sm text-warning-text">{tCurrent("ext.limit.title")}</p>
                    <p className="text-xs text-muted-foreground">{tCurrent("ext.limit.body")}</p>
                  </div>
                ) : search.scrollLimited ? (
                  <div className="flex flex-col items-center gap-3 w-full max-w-xs mx-auto">
                    <div className="w-full bg-muted rounded-full h-2 overflow-hidden">
                      <div className="w-1/4 h-full bg-warning rounded-full animate-indeterminate-bar [content-visibility:auto]" />
                    </div>
                    <p className="text-sm text-warning-text">{tCurrent("ext.limit.slow")}</p>
                  </div>
                ) : (
                  <InfiniteScrollTrigger
                    onIntersect={search.loadMore}
                    hasNextPage={!search.noMoreResults}
                    isLoading={search.isLoadingMore}
                    error={search.loadMoreError}
                    loadedCount={search.allPosts.length}
                  />
                )}
              </div>
            </>
          )}
        </main>

        <PocketQueueBar targetState={targetState} onTarget={startTargeting} onOpenWizard={() => setWizardOpen(true)} />

        <GlobalWeightsModal
          open={isGlobalWeightsModalOpen}
          onOpenChange={setIsGlobalWeightsModalOpen}
          weights={globalWeights}
          onRemoveWeight={handleRemoveGlobalWeight}
          onClearWeights={handleClearGlobalWeights}
          onSaveWeight={handleGlobalWeightChange}
          isEnabled={isGlobalWeightsEnabled}
        />

        <TargetSetupWizard open={wizardOpen} onOpenChange={setWizardOpen} />
        <ExtensionTour runSignal={tourRunSignal} />
      </div>
    </TooltipProvider>
  )
}
