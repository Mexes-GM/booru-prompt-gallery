"use client"

import { copyText } from "@/lib/clipboard"
import { toastCopied, toastCopyFailed } from "@/lib/copy-toast"
import type React from "react"
import { useState, useEffect, useLayoutEffect, useRef, useMemo, useCallback, useDeferredValue, lazy } from "react"
import { Card, CardContent } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { UpdateNotesTab } from "@/components/prompt-gallery/update-notes-tab"
import { PanelLinkTabs } from "@/components/prompt-gallery/panel-link-tabs"
import { SCORE_TIER_LABEL_KEYS } from "@/components/prompt-gallery/score-tier-control"
import { tCurrent, useI18n } from "@/lib/i18n/use-i18n"
import type { MessageKey } from "@/lib/i18n"
import { getDanbooruCdnUrl } from "@/lib/proxy-url"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import {
  Loader2,
  RefreshCw,
  Search,
  AlertCircle,
  CheckCircle,
  Trash2,
} from "lucide-react"

import dynamic from "next/dynamic"
import { getCachedTagOverrides } from "@/lib/supabase/client-queries"

import pkg from "@/package.json"
import { useToast } from "@/hooks/use-toast"
import { toastError } from "@/lib/toast-error"
import { describeSearchError } from "@/lib/booru/search-error-reason"
import { searchErrorBodyKey } from "@/lib/booru/search-error-copy"
import { useIsMobile } from "@/hooks/use-mobile"
import {
  isTagCountSupportedProvider, BooruPost, BooruProvider, apiUrl,
} from "@/lib/api-client"
import { urlHasHost } from "@/lib/booru/urls"
import { canonicalProvider } from "@/lib/booru/retired-providers"
import { favKey } from "@/lib/favorites-logic"

import { userPreferences, STORAGE_KEYS } from "@/lib/storage"
import { SAFE_RATING, ALL_RATING } from "@/lib/nsfw-consent"
import type { TagAppendRule } from "@/lib/cleanPrompt"
import { TooltipProvider } from "@/components/ui/tooltip"
import { type TagCategory } from "@/lib/tag-classifier"
import { splitCommaSeparatedTags } from "@/lib/utils/tag-utils"
import {
  safeTrack,
  track,
  initScrollDepthTracking,
  trackTimeOnPage,
  trackProviderChange,
} from '@/lib/analytics'

import { useBooruSearch, isProviderDownError } from "@/hooks/use-booru-search"
import { useBooruFavorites } from "@/hooks/use-booru-favorites"
import { useSavedArtists } from "@/hooks/use-saved-artists"
import { MasonryItem } from "./masonry-item"
import { useBlacklist } from "@/hooks/use-blacklist"
// Heavy, conditionally shown features load as separate chunks so they stay out
// of the initial bundle. They render null until their chunk arrives.
const BlacklistManager = dynamic(() => import("@/components/prompt-gallery/blacklist-manager").then(m => m.BlacklistManager), { ssr: false, loading: () => null })

import { useMergeMode } from "@/hooks/use-merge-mode"
const loadMergeStickyFooter = () => import("./merge-sticky-footer")
const MergeStickyFooter = dynamic(() => loadMergeStickyFooter().then(m => m.MergeStickyFooter), { ssr: false, loading: () => null })
const ComfyLiveSyncHost = dynamic(() => import("./comfyui-live-sync-host").then(m => m.ComfyLiveSyncHost), { ssr: false, loading: () => null })
const AiConvertStickyFooter = dynamic(() => import("./ai-convert-sticky-footer").then(m => m.AiConvertStickyFooter), { ssr: false, loading: () => null })
import type { ConvertMeta } from "./ai-convert-sticky-footer"
import { usePackMode } from "@/hooks/use-pack-mode"
import { usePackSeed, PACK_SEED_TARGET_POSTS, PACK_ENRICH_POSTS } from "@/hooks/use-pack-seed"
import { poolCacheKey, loadPoolCache, savePoolCache, clearPoolCache, mergePostLists } from "@/lib/pack/pool-cache"
import { normalizePackSourceRating, countPostRatings, type RatingBreakdown } from "@/lib/pack/source-rating"
import { collapseNearDuplicates } from "@/lib/pack/near-duplicates"
import { isSamePackBase, keptPackMessage, type PackBaseKey } from "@/lib/pack/kept-pack"
import { enrichPoolPosts, prefetchPoolDatasetTags } from "@/lib/pack/dataset-tags"
import { datasetTagsVersion } from "@/lib/dataset-tags-cache"
import { searchedCharacterIn, searchedCharacterOf } from "@/lib/pack/character-focus"
import { characterSearchTags } from "@/lib/pack/character-identity"
import { castDefaultSearch, castPeople, castTheme, compositionQuery } from "@/lib/pack/scene/cast"
import { getTagSlotFromOverrides } from "@/lib/tag-taxonomy"
import { usePackAxisFallbacks } from "@/hooks/use-pack-axis-fallbacks"
import { usePackScenes } from "@/hooks/use-pack-scenes"
import { usePackSeedSearch, type PackRatingMode, type UsePackSeedSearchResult } from "@/hooks/use-pack-seed-search"
import { useTagRelations } from "@/hooks/use-tag-relations"
import type { PackSourceAnswers } from "./pack-source-modal"
// Pack Mode's dialogs and builder load when Pack is first picked (or hovered).
const loadPackEntryModal = () => import("./pack-entry-modal")
const loadPackSourceModal = () => import("./pack-source-modal")
const loadPackBuilderStickyFooter = () => import("./pack-builder-sticky-footer")
const loadPackBriefBuilder = () => import("./pack/pack-brief-builder")
const PackEntryModal = dynamic(() => loadPackEntryModal().then(m => m.PackEntryModal), { ssr: false, loading: () => null })
const PackSourceModal = dynamic(() => loadPackSourceModal().then(m => m.PackSourceModal), { ssr: false, loading: () => null })
const PackBuilderStickyFooter = dynamic(() => loadPackBuilderStickyFooter().then(m => m.PackBuilderStickyFooter), { ssr: false, loading: () => null })
const PackBriefBuilder = dynamic(() => loadPackBriefBuilder().then(m => m.PackBriefBuilder), { ssr: false, loading: () => null })
import type { PackBriefStart } from "./pack/pack-brief-builder"
import type { CastMember } from "@/lib/pack/brief"
import { savedPackPromptCount, type SavedPack } from "@/lib/pack/saved-pack"
import { useStableCallback } from "@/hooks/use-stable-callback"
import { usePageScrollLock } from "@/hooks/use-page-scroll-lock"
import { GalleryPausedContext } from "@/components/prompt-gallery/gallery-paused"
import {
  AlertDialog as PackReplaceDialog,
  AlertDialogAction as PackReplaceAction,
  AlertDialogCancel as PackReplaceCancel,
  AlertDialogContent as PackReplaceContent,
  AlertDialogDescription as PackReplaceDescription,
  AlertDialogFooter as PackReplaceFooter,
  AlertDialogHeader as PackReplaceHeader,
  AlertDialogTitle as PackReplaceTitle,
} from "@/components/ui/alert-dialog"
import { BUILDER_SWITCH_TEXT, baseOfStart, sameBriefStart } from "./pack/builder-switch"
import { usableSearchTags } from "@/lib/pack/brief-pack"
import { StickyMiniControlPanel } from "./sticky-mini-control-panel"
import { Package, PenLine, SlidersHorizontal } from "lucide-react"
import { ControlSection } from "@/components/prompt-gallery/control-section"
import { ComfyStatusChip } from "@/components/prompt-gallery/comfyui-status"
import { ProviderSelect } from "@/components/prompt-gallery/provider-select"
import { useDebounce } from "@/hooks/use-debounce"

import { usePersistentState } from "@/hooks/use-persistent-state"
import { usePreferencesSync } from "@/hooks/use-preferences-sync"
import { GalleryModals, useOpenedOnce } from "@/components/prompt-gallery/gallery-modals"
import { loadGlobalWeightsModal } from "@/components/prompt-gallery/gallery-modals-loader"
import { SiteCornerMenu } from "@/components/prompt-gallery/site-corner-menu"
import { MainTour } from "@/components/prompt-gallery/main-tour"
import { FeatureIntro } from "@/components/prompt-gallery/feature-intro"
import type { FeatureVideoId } from "@/lib/feature-intro-videos"
import { recordPromptCopy } from "@/lib/support-prompt"
import { GalleryHero } from "@/components/prompt-gallery/gallery-hero"
// The two option sections' content loads when a section header is hovered,
// focused or pressed. React.lazy, not next/dynamic: ControlSection holds the
// section closed in its own Suspense boundary until the content is ready.
const loadTagsManagementPanel = () => import("@/components/prompt-gallery/tags-management-panel")
const loadPromptGenerationOptionsPanel = () => import("@/components/prompt-gallery/prompt-generation-options-panel")
const TagsManagementPanel = lazy(() => loadTagsManagementPanel().then(m => ({ default: m.TagsManagementPanel })))
const PromptGenerationOptionsPanel = lazy(() => loadPromptGenerationOptionsPanel().then(m => ({ default: m.PromptGenerationOptionsPanel })))
const preloadFiltersSection = () => { void loadTagsManagementPanel() }
const preloadPromptSection = () => { void loadTagsManagementPanel(); void loadPromptGenerationOptionsPanel(); void loadGlobalWeightsModal() }
const preloadMode = (mode: "browse" | "merge" | "pack") => {
  if (mode === "merge") void loadMergeStickyFooter()
  if (mode === "pack") { void loadPackEntryModal(); void loadPackSourceModal(); void loadPackBuilderStickyFooter(); void loadPackBriefBuilder() }
}

import { QueryStatusPanel } from "@/components/prompt-gallery/query-status-panel"
import { FavoritesFolderTabs } from "@/components/prompt-gallery/favorites-folder-tabs"
import { GalleryFooter } from "@/components/prompt-gallery/gallery-footer"
import { GalleryToolbar } from "@/components/prompt-gallery/gallery-toolbar"
import { SearchBar } from "@/components/prompt-gallery/search-bar"
import { ResultsGrid } from "@/components/prompt-gallery/results-grid"
import { ResultsStates } from "@/components/prompt-gallery/results-states"
import { FloatingActionButtons } from "@/components/prompt-gallery/floating-action-buttons"
import { ArtistGridSection } from "@/components/prompt-gallery/artist-grid-section"

import { useTagCounts } from "@/hooks/use-tag-counts"
import { usePromptOptions } from "@/hooks/use-prompt-options"
import { useBackgroundSettings } from "@/hooks/use-background-settings"
import { useOutfitSettings } from "@/hooks/use-outfit-settings"
import { useGalleryViewState } from "@/hooks/use-gallery-view-state"
import { useGlobalWeights } from "@/hooks/use-global-weights"
import { usePresetsAndHistory } from "@/hooks/use-presets-and-history"
import { useHistoryPosts } from "@/hooks/use-history-posts"
import { useFilteredPosts } from "@/hooks/use-filtered-posts"
import { usePromptFormat } from "@/hooks/use-natural-prompt"
import { useComfyEnabled } from "@/hooks/use-comfyui-settings"
import { ComfyUIPanelHost } from "@/components/prompt-gallery/comfyui-panel-host"
import { openComfyPanel } from "@/lib/comfyui/panel-request"
import { PROMPT_FORMAT_KEYS, hasWordBudget, type PromptFormat } from "@/lib/prompt/prompt-format"
import { NaturalPromptStatus } from "@/components/prompt-gallery/prompt-format-setting"

const NO_PACK_POSTS: BooruPost[] = []

// Owns the usePackSeedSearch call so it runs only while mounted: useSWRInfinite
// always fetches its first page on mount and the hook has no "enabled" flag.
function PackSeedFetcher({
  answers,
  booruProvider,
  onReady,
}: {
  answers: PackSourceAnswers
  booruProvider: BooruProvider
  onReady: (result: UsePackSeedSearchResult) => void
}) {
  const result = usePackSeedSearch({
    searchTags: answers.searchTags,
    ratingMode: answers.ratingMode,
    booruProvider,
  })
  // In an effect: onReady sets parent state, which can't happen during this render.
  useEffect(() => {
    onReady(result)
  }, [result, onReady])
  return null
}

function parseFavKey(key: string): { provider: string; id: number } | null {
  const colonIdx = key.indexOf(':')
  if (colonIdx === -1) return null
  const id = parseInt(key.slice(colonIdx + 1), 10)
  return isNaN(id) ? null : { provider: key.slice(0, colonIdx), id }
}

// Favorites that didn't load. "Check availability" re-queries them; only posts
// still missing are offered for removal, the rest were a loading failure.
type VerificationState =
  | { phase: 'idle' }
  | { phase: 'checking'; checked: number; total: number }
  | { phase: 'done'; confirmed: string[]; recovered: number }

function UnavailablePostsNotice({
  unavailableKeys,
  activeFolderId,
  toggleFavorite,
  injectRecoveredPosts,
}: {
  unavailableKeys: string[]
  activeFolderId: string | null
  toggleFavorite: (id: number, provider?: string) => Promise<void>
  injectRecoveredPosts: (posts: BooruPost[]) => Promise<void>
}) {
  const [state, setState] = useState<VerificationState>({ phase: 'idle' })
  const [removing, setRemoving] = useState(false)
  const { t } = useI18n()

  // Reset only on folder change: resetting on unavailableKeys would send a
  // successful recovery straight back to the idle state.
  useEffect(() => {
    setState({ phase: 'idle' })
  }, [activeFolderId])

  const handleCheck = async () => {
    const byProvider: Record<string, number[]> = {}
    for (const key of unavailableKeys) {
      const parsed = parseFavKey(key)
      if (parsed) (byProvider[parsed.provider] ??= []).push(parsed.id)
    }

    const totalToCheck = Object.values(byProvider).reduce((n, ids) => n + ids.length, 0)
    setState({ phase: 'checking', checked: 0, total: totalToCheck })

    const foundIds = new Set<string>()
    const recoveredPosts: BooruPost[] = []
    let checkedCount = 0

    // Sequential batches with a delay, for live progress: the Worker meters
    // favorites per upstream call, so parallel batches only turn into 429s.
    const BATCH = 20
    const BATCH_DELAY = 1100

    const bumpProgress = (n: number) => {
      checkedCount += n
      setState({ phase: 'checking', checked: checkedCount, total: totalToCheck })
    }

    const fetchBatch = async (provider: string, ids: number[]) => {
      try {
        const res = await fetch(apiUrl('/api/favorites'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ favorites: ids.map(id => ({ id, provider })) }),
        })
        // A non-OK response is inconclusive: count these ids as found so a
        // failed re-check never offers to delete favorites that still exist.
        if (!res.ok) {
          for (const id of ids) foundIds.add(`${provider}:${id}`)
          return
        }
        const posts: BooruPost[] = await res.json()
        for (const p of posts) {
          if (p?.id) {
            foundIds.add(`${provider}:${p.id}`)
            recoveredPosts.push(p)
          }
        }
      } catch {
        for (const id of ids) foundIds.add(`${provider}:${id}`)
      } finally {
        bumpProgress(ids.length)
      }
    }

    try {
      for (const [provider, ids] of Object.entries(byProvider)) {
        const batches: number[][] = []
        for (let i = 0; i < ids.length; i += BATCH) batches.push(ids.slice(i, i + BATCH))

        for (let i = 0; i < batches.length; i++) {
          await fetchBatch(provider, batches[i])
          if (i < batches.length - 1) {
            await new Promise(r => setTimeout(r, BATCH_DELAY))
          }
        }
      }
    } catch {
      setState({ phase: 'done', confirmed: [], recovered: unavailableKeys.length })
      return
    }

    const confirmed = unavailableKeys.filter(k => !foundIds.has(k))
    const recoveredCount = unavailableKeys.length - confirmed.length

    if (recoveredPosts.length > 0) {
      await injectRecoveredPosts(recoveredPosts)
    }

    setState({ phase: 'done', confirmed, recovered: recoveredCount })
  }

  const handleRemove = async () => {
    if (state.phase !== 'done') return
    setRemoving(true)
    // In parallel so React batches the optimistic updates into one render
    // and the masonry grid doesn't jump once per removal.
    await Promise.all(state.confirmed.map(key => {
      const parsed = parseFavKey(key)
      return parsed ? toggleFavorite(parsed.id, parsed.provider) : Promise.resolve()
    }))
    setRemoving(false)
  }

  return (
    <div className="mb-6 flex justify-center w-full px-4 animate-in fade-in slide-in-from-top-4 duration-500">
      <Alert variant="destructive" className="max-w-2xl bg-destructive/5 border-destructive/20 shadow-sm relative overflow-hidden transition-all duration-300">
        <div className="absolute top-0 left-0 w-1 h-full bg-destructive/50" />
        
        {state.phase === 'idle' && (
          <div className="flex flex-col sm:flex-row items-center gap-4 py-1">
            <div className="flex items-center gap-3 flex-1">
              <div className="bg-destructive/10 p-2 rounded-full">
                <AlertCircle className="h-5 w-5 text-destructive-text" />
              </div>
              <div className="space-y-1">
                <AlertTitle className="text-destructive-text font-medium mb-0">{t('favoritesNotice.title')}</AlertTitle>
                <AlertDescription className="text-muted-foreground text-xs leading-relaxed">
                  {t('favoritesNotice.desc', { count: unavailableKeys.length })}
                </AlertDescription>
              </div>
            </div>
            <Button 
              onClick={handleCheck} 
              variant="outline" 
              size="sm"
              className="w-full sm:w-auto shrink-0 border-destructive/20 hover:bg-destructive/10 hover:text-destructive-text transition-colors"
            >
              <Search className="h-4 w-4 mr-2" />
              {t('favoritesNotice.check')}
            </Button>
          </div>
        )}

        {state.phase === 'checking' && (
          <div className="flex flex-col gap-2 py-2">
            <div className="flex items-center gap-4">
              <Loader2 className="h-5 w-5 text-destructive-text animate-spin shrink-0" />
              <div className="space-y-1 flex-1">
                <AlertTitle className="text-destructive-text font-medium mb-0">{t('favoritesNotice.checkingTitle')}</AlertTitle>
                <AlertDescription className="text-muted-foreground text-xs">
                  {t('favoritesNotice.checkingBody')}
                </AlertDescription>
              </div>
            </div>
            <div className="w-full pl-9">
              <div className="w-full bg-destructive/10 rounded-full h-2 overflow-hidden">
                <div
                  className="h-full bg-destructive/60 rounded-full transition-all duration-300 ease-out"
                  style={{ width: `${state.total > 0 ? Math.round((state.checked / state.total) * 100) : 0}%` }}
                />
              </div>
              <p className="mt-1 text-[11px] text-muted-foreground text-right tabular-nums">
                {Math.min(state.checked, state.total)} / {state.total}
              </p>
            </div>
          </div>
        )}

        {state.phase === 'done' && (
          <div className="flex flex-col gap-3 py-1 animate-in fade-in duration-300">
            {state.recovered > 0 && (
              <div className="flex items-center gap-2 text-success-text bg-success-soft p-2 rounded-md border border-success-border">
                <CheckCircle className="h-4 w-4 shrink-0" />
                <span className="text-sm font-medium">
                  {t(state.recovered === 1 ? 'favoritesNotice.recoveredOne' : 'favoritesNotice.recoveredOther', { count: state.recovered })}
                </span>
              </div>
            )}
            
            {state.confirmed.length > 0 ? (
              <div className="flex flex-col sm:flex-row items-center gap-4 mt-1">
                <div className="flex items-center gap-3 flex-1">
                  <div className="bg-destructive/10 p-2 rounded-full shrink-0">
                    <Trash2 className="h-5 w-5 text-destructive-text" />
                  </div>
                  <div className="space-y-1">
                    <AlertTitle className="text-destructive-text font-medium mb-0">{t('favoritesNotice.deletedTitle')}</AlertTitle>
                    <AlertDescription className="text-muted-foreground text-xs">
                      {t('favoritesNotice.deletedBody', { count: state.confirmed.length })}
                    </AlertDescription>
                  </div>
                </div>
                
                <Button 
                  onClick={handleRemove} 
                  disabled={removing} 
                  variant="destructive"
                  size="sm"
                  className="w-full sm:w-auto shrink-0 shadow-sm"
                >
                  {removing ? (
                    <>
                      <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                      {t('favoritesNotice.removing')}
                    </>
                  ) : (
                    <>
                      <Trash2 className="h-4 w-4 mr-2" />
                      {t('favoritesNotice.remove')}
                    </>
                  )}
                </Button>
              </div>
            ) : (
              <div className="flex items-center gap-3 text-muted-foreground py-2">
                <CheckCircle className="h-5 w-5" />
                <span className="text-sm">{t('favoritesNotice.allAvailable')}</span>
              </div>
            )}
          </div>
        )}
      </Alert>
    </div>
  )
}

function LoadingProgress({
  label,
  loaded,
  total,
  percent,
  suffix,
  children,
}: {
  label: string
  loaded: number
  total: number
  percent: number
  suffix?: React.ReactNode
  children?: React.ReactNode
}) {
  return (
    <div className="w-full max-w-xs mx-auto py-3">
      <div className="w-full bg-muted rounded-full h-2.5 overflow-hidden">
        <div
          className="h-full bg-primary rounded-full transition-all duration-300 ease-out"
          style={{ width: `${percent}%` }}
        />
      </div>
      <p className="mt-2 text-sm text-muted-foreground text-center">
        {label}{" "}
        <span className="font-medium text-foreground">{loaded}</span>
        {" / "}{total}
        {suffix}
      </p>
      {children}
    </div>
  )
}

function PackStatusBar({ message, children }: { message: React.ReactNode; children: React.ReactNode }) {
  return (
    <div
      role="status"
      className="fixed bottom-6 left-0 right-0 mx-auto z-50 w-[95%] max-w-lg rounded-2xl border shadow-2xl bg-background/95 backdrop-blur-xl p-4 flex items-center gap-3"
    >
      <Package className="w-5 h-5 text-mode-pack-text flex-shrink-0" aria-hidden="true" />
      <p className="text-sm text-muted-foreground min-w-0 flex-1">{message}</p>
      {children}
    </div>
  )
}

export function PromptGallery() {
  const { t } = useI18n()
  const search = useBooruSearch()
  const { blacklist, addTag, removeTag, resetBlacklist, clearBlacklist } = useBlacklist()
  // 'artists' is a reserved virtual folder for saved artists.
  const [activeFavoriteFolder, setActiveFavoriteFolder] = useState<string | null | 'all' | 'artists'>('all')
  const favs = useBooruFavorites(search.booruProvider)
  const savedArtists = useSavedArtists()
  const { toast } = useToast()
  const isMobile = useIsMobile()

  // Like Favorites, History shows copied prompts in the same masonry grid.
  const [showHistory, setShowHistory] = useState(false)
  const toggleShowHistory = useCallback(() => setShowHistory(prev => !prev), [])

  // Pause infinite scroll only on a burst of image failures (provider or proxy
  // shedding load), not on the lifetime total of broken files.
  const [imageRateLimited, setImageRateLimited] = useState(false)
  const imageErrorTimesRef = useRef<number[]>([])
  const IMAGE_ERROR_THRESHOLD = 8
  const IMAGE_ERROR_WINDOW_MS = 30_000

  const handleImageError = useCallback(() => {
    const now = Date.now()
    const recent = imageErrorTimesRef.current.filter(t => now - t < IMAGE_ERROR_WINDOW_MS)
    recent.push(now)
    imageErrorTimesRef.current = recent
    if (recent.length >= IMAGE_ERROR_THRESHOLD && !imageRateLimited) {
      setImageRateLimited(true)
    }
  }, [imageRateLimited])

  useEffect(() => {
    setImageRateLimited(false)
    imageErrorTimesRef.current = []
  }, [search.booruProvider, search.debouncedSearchTags])

  usePreferencesSync()

  const {
    cardScale,
    scaleValue, setScaleValue,
  } = useGalleryViewState()

  // A lingering folder filter would hide the search grid (the 'artists' tab
  // suppresses the masonry render).
  useEffect(() => {
    if (!favs.showFavorites && activeFavoriteFolder !== 'all') {
      setActiveFavoriteFolder('all')
    }
  }, [favs.showFavorites, activeFavoriteFolder])

  // History and Favorites are mutually exclusive (safety net; the toolbar
  // already does this on click).
  useEffect(() => {
    if (showHistory && favs.showFavorites) {
      favs.toggleShowFavorites()
    }
    // `favs` is a new object every render: depend on its members only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showHistory, favs.showFavorites, favs.toggleShowFavorites])

  const {
    includeCharacters, optimizeTags, smartTagExclusion, prependAnimaArtist,
    autoAppendSearchTags, experimentalPromptRules, fillMissingTags,
    setIncludeCharacters, setOptimizeTags, setSmartTagExclusion, setPrependAnimaArtist,
    setAutoAppendSearchTags, setExperimentalPromptRules, setFillMissingTags,
  } = usePromptOptions()
  const { format: promptFormat, fullDetail: promptFullDetail } = usePromptFormat()

  const {
    backgroundMode, setBackgroundMode,
    deferredBackgroundMode,
    detailedBackgroundsList,
    simpleBackgroundReplacementTags, setSimpleBackgroundReplacementTags,
    debouncedSimpleBackgroundReplacementTags,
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

  const [excludeInput, setExcludeInput] = usePersistentState(
    "",
    userPreferences.getExcludeTagsInput,
    userPreferences.setExcludeTagsInput,
    "excludeTags",
    STORAGE_KEYS.EXCLUDE_TAGS
  )

  const [findInput, setFindInput] = usePersistentState(
    "",
    userPreferences.getFindReplaceFindInput,
    userPreferences.setFindReplaceFindInput,
    "findReplaceFind",
    STORAGE_KEYS.FIND_REPLACE_FIND
  )

  const [replaceInput, setReplaceInput] = usePersistentState(
    "",
    userPreferences.getFindReplaceReplaceInput,
    userPreferences.setFindReplaceReplaceInput,
    "findReplaceReplace",
    STORAGE_KEYS.FIND_REPLACE_REPLACE
  )

  const [tagAppendRules, setTagAppendRules] = usePersistentState<TagAppendRule[]>(
    [],
    userPreferences.getTagAppendRules,
    userPreferences.setTagAppendRules,
    "tagAppendRules",
    STORAGE_KEYS.TAG_APPEND_RULES
  )

  const [addInput, setAddInput] = usePersistentState(
    "",
    userPreferences.getAddTagsInput,
    userPreferences.setAddTagsInput,
    "addTags",
    STORAGE_KEYS.ADD_TAGS
  )

  // The control panel's two option groups open as dropdowns over the page, so
  // they always start closed instead of being remembered.
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [promptOptionsOpen, setPromptOptionsOpen] = useState(false)
  const [tourRunSignal, setTourRunSignal] = useState(0)
  const [copiedId, setCopiedId] = useState<number | null>(null)
  // The one card expanded in place to show its full prompt.
  const [expandedPostId, setExpandedPostId] = useState<number | null>(null)
  const handleToggleExpand = useCallback((postId: number) => {
    setExpandedPostId(prev => (prev === postId ? null : postId))
  }, [])
  const [showBackToTop, setShowBackToTop] = useState(false)
  const [showStickyPanel, setShowStickyPanel] = useState(false)
  const controlPanelRef = useRef<HTMLDivElement>(null)

  // The ComfyUI dialog opens on the setup guide until setup is done.
  const openComfySetup = useCallback(() => openComfyPanel(null, null), [])

  const [folderToDelete, setFolderToDelete] = useState<{ id: string, name: string } | null>(null)

  const [isQuickTeachOpen, setIsQuickTeachOpen] = useState(false)

  const {
    presets,
    history,
    previouslyCopiedPostIds,
    isPresetDialogOpen, setIsPresetDialogOpen,
    presetName, setPresetName,
    savePreset, loadPreset, deletePreset,
    addToHistory,
  } = usePresetsAndHistory({ isClient: search.isClient, addInput, setAddInput, toast })

  // History shows copies from all providers, not just the current one, so a
  // copied prompt doesn't "disappear" when the user switches provider.
  const { posts: historyPosts, total: historyTotal, isLoading: isHistoryLoading, isValidating: isHistoryValidating, error: historyError, mutate: retryHistoryPosts } = useHistoryPosts(history)

  const [tagOverrides, setTagOverrides] = useState<Record<string, string>>({})

  const debouncedAddInput = useDebounce(addInput, 500)
  const debouncedExcludeInput = useDebounce(excludeInput, 500)
  const debouncedFindInput = useDebounce(findInput, 500)
  const debouncedReplaceInput = useDebounce(replaceInput, 500)

  const {
    globalWeights, globalWeightCount,
    isGlobalWeightsEnabled, setIsGlobalWeightsEnabled, isGlobalWeightsPaused,
    isGlobalWeightsModalOpen, setIsGlobalWeightsModalOpen,
    handleGlobalWeightChange, handleClearGlobalWeights, handleRemoveGlobalWeight,
  } = useGlobalWeights(toast)

  const [isReverseParserModalOpen, setIsReverseParserModalOpen] = useState(false)

  // Find & Replace pairs (find[i] -> replace[i]), same pairing rule as useCardPrompt.
  const mergeModeWordReplacements = useMemo(() => {
    const finds = splitCommaSeparatedTags(debouncedFindInput)
    const replaces = splitCommaSeparatedTags(debouncedReplaceInput)
    const pairCount = Math.min(finds.length, replaces.length)
    const rules: { find: string; replace: string }[] = []
    for (let i = 0; i < pairCount; i++) {
      rules.push({ find: finds[i], replace: replaces[i] })
    }
    return rules
  }, [debouncedFindInput, debouncedReplaceInput])

  const mergeMode = useMergeMode(globalWeights, isGlobalWeightsEnabled, debouncedAddInput, tagOverrides, deferredBackgroundMode, debouncedSimpleBackgroundReplacementTags, mergeModeWordReplacements, detailedBackgroundsList, backgroundMatchStrictness)

  // Stable pieces, so hooks don't depend on the whole object.
  const mergeModeIsMergeMode = mergeMode.isMergeMode
  const mergeModeDisableMergeMode = mergeMode.disableMergeMode
  const mergeFooterMounted = useOpenedOnce(mergeModeIsMergeMode)
  const mergeModeToggleMergeMode = mergeMode.toggleMergeMode
  const mergeModeSelectedPosts = mergeMode.selectedPosts
  const mergeModeTogglePostPart = mergeMode.togglePostPart

  // The same prompt settings every card uses, so pack prompts go through the
  // same cleanPrompt pipeline.
  const packCleanOptions = useMemo(() => ({
    excludeInput: debouncedExcludeInput,
    addInput: debouncedAddInput,
    findInput: debouncedFindInput,
    replaceInput: debouncedReplaceInput,
    includeCharacters,
    optimizeTags,
    smartTagExclusion,
    experimentalPromptRules,
  }), [debouncedExcludeInput, debouncedAddInput, debouncedFindInput, debouncedReplaceInput, includeCharacters, optimizeTags, smartTagExclusion, experimentalPromptRules])
  const packOutfitOptions = useMemo(() => ({ styles: outfitStyles, detail: outfitDetail }), [outfitStyles, outfitDetail])
  const packMode = usePackMode(tagOverrides, globalWeights, isGlobalWeightsEnabled, packCleanOptions, search.booruProvider, packOutfitOptions)
  const packSeed = usePackSeed()

  const packModeIsPackMode = packMode.isPackMode
  // Where the pack builder's pack started; `key` is new for every start. The pack
  // survives Pack Mode being off and steps aside while the user picks a card.
  const [packBrief, setPackBrief] = useState<{ start: PackBriefStart; key: number } | null>(null)
  const [packPickingCard, setPackPickingCard] = useState(false)
  if (packPickingCard && !packModeIsPackMode) setPackPickingCard(false)
  // Each builder keeps its own pack; switching starts the other from the same card or character.
  const [packBuilderKind, setPackBuilderKind] = useState<'brief' | 'classic'>('brief')
  // "Open in the classic builder" in the entry dialog, for the next start only.
  const [packEntryClassic, setPackEntryClassic] = useState(false)
  const packBriefOpen = !!packBrief && packModeIsPackMode && !packPickingCard && packBuilderKind === 'brief'
  // While the builder is open the gallery behind it is paused: inert, not
  // scrolling, animations stopped (data-gallery-paused) and timers waiting.
  const galleryPaused = packBriefOpen
  usePageScrollLock(galleryPaused)
  const tagCounts = useTagCounts(search.allPosts, search.booruProvider, galleryPaused)
  // Last visit's saved pack replaces the entry dialog the first time the builder
  // opens with no pack. Read once per visit.
  const savedPackReadRef = useRef(false)
  const restoreSavedPackBrief = useCallback((): boolean => {
    if (savedPackReadRef.current) return false
    savedPackReadRef.current = true
    let saved: SavedPack | null = null
    try {
      saved = userPreferences.getSavedPack()
    } catch {
      // Storage unavailable: no pack to bring back.
    }
    if (!saved) return false
    const restored = saved
    setPackBrief((prev) => prev ?? { start: { kind: 'restored', saved: restored }, key: 1 })
    return true
  }, [])
  // The card a pack started from, marked in the gallery.
  const packBriefCardId = packBrief?.start.kind === 'card' ? packBrief.start.post.id : null
  useTagRelations(packModeIsPackMode)
  const packModeSetBaseCard = packMode.setBaseCard
  const packModeReseedAllAxes = packMode.reseedAllAxes

  // `packSourceAnswers` is what <PackSeedFetcher> seeds from; `packSourceOpen`
  // is the "Source of variations" modal, opened from the builder header.
  const [packEntryOpen, setPackEntryOpen] = useState(false)
  // Open the entry modal straight on prompt editing instead of the choice screen.
  const [packEntryStartInPrompt, setPackEntryStartInPrompt] = useState(false)
  const [packSourceAnswers, setPackSourceAnswers] = useState<PackSourceAnswers>(() => {
    // Normalized so older saved answers don't send two contradicting ratings.
    const stored = userPreferences.getPackSourceAnswers()
    if (stored) return normalizePackSourceRating(stored)
    return normalizePackSourceRating<PackSourceAnswers>({
      ratingMode: 'sfw',
      tagsSource: 'current',
      searchTags: search.searchTags,
      booruProvider: search.booruProvider,
    })
  })
  const [packSourceOpen, setPackSourceOpen] = useState(false)
  const packSourceShown = packModeIsPackMode && packMode.hasBase && packSourceOpen
  const packEntryMounted = useOpenedOnce(packEntryOpen)
  const packSourceMounted = useOpenedOnce(packSourceShown)
  const packBuilderMounted = useOpenedOnce(packModeIsPackMode)
  const packAxisFallbacks = usePackAxisFallbacks(packMode.isPackMode, packSourceAnswers.ratingMode)
  const packModeSetContentRating = packMode.setContentRating
  useEffect(() => {
    packModeSetContentRating(packSourceAnswers.ratingMode)
  }, [packModeSetContentRating, packSourceAnswers.ratingMode])

  // Where Pack Mode's posts come from; also the key of the persistent pool cache.
  const packSourceKey = useMemo(
    () => poolCacheKey(packSourceAnswers.booruProvider, packSourceAnswers.ratingMode, packSourceAnswers.searchTags),
    [packSourceAnswers]
  )
  const packSourceKeyRef = useRef(packSourceKey)
  useEffect(() => { packSourceKeyRef.current = packSourceKey }, [packSourceKey])

  // Pools sample the fresh posts <PackSeedFetcher> reports plus those saved for
  // this source earlier. The small snapshot is what the UI shows, so the gallery
  // doesn't re-render from the full result on every page.
  const packSeedSearchRef = useRef<UsePackSeedSearchResult | null>(null)
  const packCachedRef = useRef<{ key: string; posts: BooruPost[] } | null>(null)
  const [packSeedSnapshot, setPackSeedSnapshot] = useState<{ posts: BooruPost[]; postCount: number; savedCount: number; canLoadMore: boolean; ratings: RatingBreakdown; failed: boolean } | null>(null)

  // Scenes engine (the default): its own pool, picks and prompts, fed by the same posts and settings.
  const packBaseCard = packMode.baseCard
  const packSceneNatural = useMemo(() => ({
    provider: packBaseCard?._provider || search.booruProvider,
    character: packMode.focusCharacter,
    copyrights: packBaseCard?.tag_string_copyright || undefined,
    baseRating: packBaseCard?.rating,
  }), [packBaseCard, search.booruProvider, packMode.focusCharacter])
  // Classic doesn't know about casts: with two or more characters the method is Scenes.
  const packSceneCast = packMode.sceneCast
  const packHasCast = packSceneCast.length >= 2
  const packEngine = packHasCast ? 'scenes' : packMode.engine
  const packCastNames = useMemo(() => packSceneCast.map((m) => m.character).filter(Boolean), [packSceneCast])
  const packScenes = usePackScenes({
    enabled: packModeIsPackMode && packMode.hasBase && packEngine === 'scenes' && !packBrief,
    // The posts the header counts: the pool always shows what was collected.
    posts: packSeedSnapshot?.posts ?? NO_PACK_POSTS,
    overrides: packMode.effectiveTagOverrides,
    members: packSceneCast,
    baseExtras: packMode.sceneBaseExtras,
    baseFixed: packMode.sceneBaseFixed,
    baseClothing: packMode.sceneBaseClothing,
    removedTags: packMode.excludedBaseTags,
    baseFromCharacter: packMode.baseFromCharacter,
    alwaysAdd: packMode.alwaysAddTags,
    neverIncludeText: packMode.neverIncludeText,
    characterTags: packHasCast ? packCastNames : packMode.focusedCharacterTags,
    contentRating: packMode.contentRating,
    settings: packMode.sceneSettings,
    promptCount: packMode.promptCount,
    cleanOptions: packCleanOptions,
    globalWeights,
    isGlobalWeightsEnabled,
    outfitOptions: packOutfitOptions,
    natural: packSceneNatural,
    baseKey: packBaseCard ? `card:${packBaseCard.id}` : `prompt:${packMode.basePrompt}`,
    sourceKey: packSourceKey,
    provider: packSourceAnswers.booruProvider,
    chipStore: packMode.chipStore,
    sceneIdeas: packMode.activeSceneIdeas,
    enrichTags: packMode.enrichTagSlots,
  })
  const packUsesScenes = packEngine === 'scenes'
  // Pools are seeded once per base: re-seeding on every result update would
  // fight the user's own edits.
  const hasSeededRef = useRef(false)

  // Closing the builder puts the pack aside (its state lives up here); a new
  // base or Discard starts over.
  const [packBuilderHidden, setPackBuilderHidden] = useState(false)
  if (packBuilderHidden && !packModeIsPackMode) setPackBuilderHidden(false)
  // The classic builder opened from the new one: closing it goes back there.
  const packClassicFromBriefRef = useRef(false)
  const handleHidePackBuilder = useCallback(() => {
    if (packClassicFromBriefRef.current) {
      packClassicFromBriefRef.current = false
      setPackBuilderKind('brief')
      return
    }
    setPackBuilderHidden(true)
  }, [])
  const handleShowPackBuilder = useCallback(() => setPackBuilderHidden(false), [])
  const packModeSetBasePrompt = packMode.setBasePrompt
  // "Discard" on the kept-pack bar drops the base; Pack Mode stays on.
  const handleDiscardKeptPack = useCallback(() => {
    packModeSetBaseCard(null)
    packModeSetBasePrompt('')
    setPackBuilderHidden(false)
    // Keep the fetched posts: the next base on this source reuses them.
    hasSeededRef.current = false
  }, [packModeSetBaseCard, packModeSetBasePrompt])
  // The pack stays until a new base is confirmed; closing the dialog goes back to it.
  const handleChangePackBase = useCallback(() => {
    setPackEntryStartInPrompt(false)
    setPackEntryOpen(true)
  }, [])
  const packHasBase = packMode.hasBase
  // "From a card": the next card is picked in the gallery, for the builder the
  // dialog chose. A pack already there is kept aside meanwhile.
  const handlePackEntryChooseCard = useCallback(() => {
    setPackEntryOpen(false)
    if (packEntryClassic) {
      setPackBuilderKind('classic')
      setPackEntryClassic(false)
      if (packHasBase) setPackBuilderHidden(true)
      return
    }
    setPackBuilderKind('brief')
    setPackPickingCard(true)
  }, [packHasBase, packEntryClassic])

  // Every entry ends here: a new pack in the builder, Pack Mode on, the dialog closed.
  const packModeEnablePackMode = packMode.enablePackMode
  const startNewPackBrief = useCallback((start: PackBriefStart) => {
    packModeEnablePackMode()
    setPackBrief((prev) => ({ start, key: (prev?.key ?? 0) + 1 }))
    setPackBuilderKind('brief')
    setPackPickingCard(false)
    setPackEntryOpen(false)
    setPackEntryStartInPrompt(false)
    setPackEntryClassic(false)
  }, [packModeEnablePackMode])

  // What the pack is built on, to tell a base picked again from a new one.
  const packCurrentBaseKey = useMemo<PackBaseKey | null>(() => {
    if (!packMode.hasBase) return null
    if (packMode.baseCard) return { kind: 'card', id: packMode.baseCard.id }
    if (packMode.baseFromCharacter) return { kind: 'character', names: packCastNames.length > 0 ? packCastNames : [packMode.basePrompt] }
    return { kind: 'prompt', text: packMode.basePrompt }
  }, [packMode.hasBase, packMode.baseCard, packMode.baseFromCharacter, packMode.basePrompt, packCastNames])
  /** The base the pack already has, picked again (a card, the entry dialog): the pack comes back as it is. */
  const reopenIfSamePackBase = useCallback((next: PackBaseKey): boolean => {
    if (!isSamePackBase(packCurrentBaseKey, next)) return false
    setPackEntryOpen(false)
    setPackEntryStartInPrompt(false)
    setPackBuilderHidden(false)
    return true
  }, [packCurrentBaseKey])

  // Sources that already fetched fresh posts this session: another base on the
  // same source reuses them instead of refetching.
  const enrichedSourcesRef = useRef<Set<string>>(new Set())
  const [seedRequest, setSeedRequest] = useState(0)
  // Stays mounted for the rest of the Pack Mode session (unmounting drops its posts).
  const [packFetcherActive, setPackFetcherActive] = useState(false)

  // Fresh + saved posts, deduped, near-duplicates collapsed. Memoized on the two
  // input arrays: seeding polls this every 150ms while pages land.
  const packPoolMemoRef = useRef<{ fresh: BooruPost[]; cached: BooruPost[]; posts: BooruPost[] } | null>(null)
  // Read through a ref: the pool readers below are stable callbacks.
  const packDatasetRef = useRef({ enabled: fillMissingTags, provider: packSourceAnswers.booruProvider as string })
  useEffect(() => {
    packDatasetRef.current = { enabled: fillMissingTags, provider: packSourceAnswers.booruProvider }
  }, [fillMissingTags, packSourceAnswers.booruProvider])
  const packEnrichedMemoRef = useRef<{ base: BooruPost[]; enabled: boolean; provider: string; version: number; posts: BooruPost[] } | null>(null)
  const packPoolPosts = useCallback((): BooruPost[] => {
    const cached = packCachedRef.current?.key === packSourceKeyRef.current ? packCachedRef.current.posts : []
    const fresh = packSeedSearchRef.current?.allPosts ?? []
    const memo = packPoolMemoRef.current
    let base: BooruPost[]
    if (memo && memo.fresh === fresh && memo.cached === cached) base = memo.posts
    else {
      base = collapseNearDuplicates(mergePostLists(fresh, cached))
      packPoolMemoRef.current = { fresh, cached, posts: base }
    }
    // Dataset tags join on read (the saved pool keeps posts as fetched),
    // using only those already loaded.
    const { enabled, provider } = packDatasetRef.current
    const version = datasetTagsVersion()
    const enriched = packEnrichedMemoRef.current
    if (enriched && enriched.base === base && enriched.enabled === enabled && enriched.provider === provider && enriched.version === version) return enriched.posts
    const posts = enrichPoolPosts(base, enabled, provider)
    packEnrichedMemoRef.current = { base, enabled, provider, version, posts }
    return posts
  }, [])

  /** Waits (up to its time budget) for the pool's dataset tags; never fails, never blocks past the budget. */
  const loadPackDatasetTags = useCallback(
    () => prefetchPoolDatasetTags(packPoolPosts(), packDatasetRef.current),
    [packPoolPosts]
  )

  const updatePackSnapshot = useCallback(() => {
    const search = packSeedSearchRef.current
    const saved = packCachedRef.current?.key === packSourceKeyRef.current ? packCachedRef.current.posts.length : 0
    const posts = packPoolPosts()
    setPackSeedSnapshot({
      posts,
      postCount: posts.length,
      savedCount: saved,
      canLoadMore: search ? !search.noMoreResults && !search.sessionCapReached : true,
      ratings: countPostRatings(posts),
      failed: !!search?.failed,
    })
  }, [packPoolPosts])

  /** Base changed, same source: re-seed pools from the posts already at hand. */
  const rebasePackSeeding = useCallback(() => {
    hasSeededRef.current = false
    setSeedRequest((n) => n + 1)
  }, [])

  /** Source changed or Pack Mode left: forget the fetched posts entirely. */
  const resetPackSeeding = useCallback(() => {
    hasSeededRef.current = false
    packSeedSearchRef.current = null
    setPackSeedSnapshot(null)
  }, [])

  /** Makes `rawAnswers` the source, re-seeding the pools (refetching only if the source changed). */
  const applyPackSource = useCallback((rawAnswers: PackSourceAnswers) => {
    const answers = normalizePackSourceRating(rawAnswers)
    const nextKey = poolCacheKey(answers.booruProvider, answers.ratingMode, answers.searchTags)
    setPackSourceAnswers(answers)
    try {
      userPreferences.setPackSourceAnswers(answers)
    } catch {
      // Best-effort, like every other storage write here.
    }
    setPackFetcherActive(true)
    // A different source remounts <PackSeedFetcher> (keyed by the answers).
    if (nextKey !== packSourceKeyRef.current) resetPackSeeding()
    else rebasePackSeeding()
  }, [resetPackSeeding, rebasePackSeeding])

  // A cast's scenes come from pictures of the same mix of people, not of these
  // characters together (a crossover rarely has any). A source the app set up
  // follows the cast; one the user wrote is kept, and the panel offers the search.
  const packCastRolesKnown = packSceneCast.every((m) => !!m.role)
  const packCastSearch = useMemo(() => {
    if (!packHasCast || !packCastRolesKnown) return null
    const people = castPeople(packSceneCast.map((m) => m.role))
    // Only the theme of a source the user wrote comes along: not its names, counts or "solo".
    const theme = packSourceAnswers.fromCharacter
      ? ''
      : castTheme(packSourceAnswers.searchTags, packSceneCast.map((m) => m.character), (tag) => getTagSlotFromOverrides(tag, packMode.effectiveTagOverrides)?.slot === 'other:character')
    return compositionQuery(people, packSourceAnswers.booruProvider, theme, packSourceAnswers.ratingMode)
  }, [packHasCast, packCastRolesKnown, packSceneCast, packSourceAnswers, packMode.effectiveTagOverrides])
  const packPrimaryCharacter = packSceneCast[0]?.character ?? ''
  useEffect(() => {
    if (!packModeIsPackMode || !packMode.baseFromCharacter || !packSourceAnswers.fromCharacter || !packPrimaryCharacter) return
    const wanted = castDefaultSearch(
      packSceneCast.map((m) => m.role),
      characterSearchTags(packPrimaryCharacter, packSourceAnswers.booruProvider),
      packSourceAnswers.booruProvider,
      packSourceAnswers.ratingMode
    )
    // An effect on purpose: a role can arrive later, when a character's trait profile loads, with no handler to hook into.
    if (wanted && wanted !== packSourceAnswers.searchTags) applyPackSource({ ...packSourceAnswers, searchTags: wanted })
  }, [packModeIsPackMode, packMode.baseFromCharacter, packSceneCast, packPrimaryCharacter, packSourceAnswers, applyPackSource])
  // The source already is the cast's group search: set up by the app, or the same tags (with the user's theme).
  const packSourceIsCastSearch = useMemo(() => {
    if (!packCastSearch) return false
    if (packMode.baseFromCharacter && packSourceAnswers.fromCharacter) return true
    const words = (text: string) => text.split(/[\s,]+/).filter(Boolean).join(' ')
    return words(packSourceAnswers.searchTags) === words(packCastSearch)
  }, [packCastSearch, packMode.baseFromCharacter, packSourceAnswers])
  const handleUseCompositionSearch = useCallback(() => {
    if (!packCastSearch) return
    applyPackSource({ ...packSourceAnswers, tagsSource: 'custom', searchTags: packCastSearch })
  }, [packCastSearch, packSourceAnswers, applyPackSource])

  // Source for a new base: "Current search" (or one set up from a typed
  // character) follows the gallery's search; a source the user chose stays.
  const defaultPackSource = useCallback((): PackSourceAnswers => (
    packSourceAnswers.tagsSource === 'current' || packSourceAnswers.fromCharacter
      ? { ...packSourceAnswers, tagsSource: 'current', fromCharacter: undefined, searchTags: search.searchTags, booruProvider: search.booruProvider }
      : packSourceAnswers
  ), [packSourceAnswers, search.searchTags, search.booruProvider])

  const packModeSetFocusCharacter = packMode.setFocusCharacter
  // The classic builder from a start of the new one, on the default source. The
  // base it already has, picked again, brings its pack back.
  const packModeSetBaseFromCharacter = packMode.setBaseFromCharacter
  const startClassicPack = useCallback((from: PackBriefStart) => {
    const start = baseOfStart(from)
    packModeEnablePackMode()
    const source = defaultPackSource()
    if (start.kind === 'card') {
      if (!reopenIfSamePackBase({ kind: 'card', id: start.post.id })) {
        packModeSetBaseCard(start.post)
        packModeSetFocusCharacter(searchedCharacterOf(start.post, source.searchTags))
        applyPackSource(source)
      }
    } else {
      const names = start.kind === 'characters' ? [...start.names] : start.kind === 'search' && start.character ? [start.character] : []
      if (names[0]) {
        if (!reopenIfSamePackBase({ kind: 'character', names })) {
          packModeSetBaseFromCharacter(names[0], names.slice(1))
          applyPackSource(source)
        }
      } else {
        const text = start.kind === 'prompt' ? start.text : start.kind === 'search' ? start.search : ''
        if (text && !reopenIfSamePackBase({ kind: 'prompt', text })) {
          packModeSetBasePrompt(text)
          applyPackSource(source)
        }
      }
    }
    setPackBuilderKind('classic')
    setPackBuilderHidden(false)
    setPackPickingCard(false)
    setPackEntryOpen(false)
    setPackEntryStartInPrompt(false)
    setPackEntryClassic(false)
  }, [packModeEnablePackMode, reopenIfSamePackBase, packModeSetBaseCard, packModeSetBaseFromCharacter, packModeSetBasePrompt, defaultPackSource, packModeSetFocusCharacter, applyPackSource])
  const startPackBrief = useCallback(
    (start: PackBriefStart) => (packEntryClassic ? startClassicPack(start) : startNewPackBrief(start)),
    [packEntryClassic, startClassicPack, startNewPackBrief]
  )
  // A card that would replace a pack with prompts, waiting for the user to confirm.
  const [packReplaceCard, setPackReplaceCard] = useState<{ post: BooruPost; prompts: number } | null>(null)
  // The same card again brings back the pack it started.
  const setAsPackBaseNow = useCallback((post: BooruPost) => {
    if (packBuilderKind === 'classic') {
      startClassicPack({ kind: 'card', post })
      return
    }
    const current = packBrief?.start
    if (current?.kind === 'card' && current.post.id === post.id) {
      setPackPickingCard(false)
      setPackEntryOpen(false)
      return
    }
    // Outside card picking, a card that would replace a pack with prompts asks first.
    if (!packPickingCard) {
      let prompts = 0
      try {
        prompts = savedPackPromptCount(userPreferences.getSavedPack())
      } catch {
        // Storage unavailable: nothing saved to lose.
      }
      if (prompts > 0) {
        setPackReplaceCard({ post, prompts })
        return
      }
    }
    startNewPackBrief({ kind: 'card', post })
  }, [packBrief, packBuilderKind, packPickingCard, startClassicPack, startNewPackBrief])
  const handleConfirmPackReplace = useCallback(() => {
    if (packReplaceCard) startNewPackBrief({ kind: 'card', post: packReplaceCard.post })
    setPackReplaceCard(null)
  }, [packReplaceCard, startNewPackBrief])

  // Switching builders starts the other from the same base (its own pack with
  // that base comes back as it was).
  const handleOpenClassicBuilder = useCallback(() => {
    if (!packBrief) return
    startClassicPack(packBrief.start)
    packClassicFromBriefRef.current = true
    toast({ description: BUILDER_SWITCH_TEXT.toClassic, duration: 6000 })
  }, [packBrief, startClassicPack, toast])
  // The pack builder is memoized: its props stay the same while the gallery renders.
  const stableOpenClassicBuilder = useStableCallback(handleOpenClassicBuilder)
  const packClassicStart = useMemo<PackBriefStart | null>(() => {
    if (packMode.baseCard) return { kind: 'card', post: packMode.baseCard }
    if (packMode.baseFromCharacter) return { kind: 'characters', names: packCastNames.length > 0 ? packCastNames : [packMode.basePrompt] }
    if (packMode.basePrompt) return { kind: 'prompt', text: packMode.basePrompt }
    return null
  }, [packMode.baseCard, packMode.baseFromCharacter, packMode.basePrompt, packCastNames])
  const handleOpenNewBuilder = useCallback(() => {
    const sameBase = !!packBrief && !!packClassicStart && sameBriefStart(packBrief.start, packClassicStart)
    if (packClassicStart && !sameBase) startNewPackBrief(packClassicStart)
    else {
      setPackBuilderKind('brief')
      if (!packBrief && !restoreSavedPackBrief()) {
        setPackEntryStartInPrompt(false)
        setPackEntryOpen(true)
      }
    }
    toast({ description: BUILDER_SWITCH_TEXT.toNew, duration: 6000 })
  }, [packBrief, packClassicStart, startNewPackBrief, toast, restoreSavedPackBrief])
  // Cards keep the first handler they get (MasonryItem's arePropsEqual skips callbacks),
  // so theirs is stable and always runs the latest one: a stale one saw an old pack.
  const setAsPackBaseRef = useRef(setAsPackBaseNow)
  useLayoutEffect(() => { setAsPackBaseRef.current = setAsPackBaseNow }, [setAsPackBaseNow])
  const handleSetAsPackBase = useCallback((post: BooruPost) => setAsPackBaseRef.current(post), [])

  const handleSubmitPackPrompt = useCallback((text: string) => {
    try {
      userPreferences.setLastPackBasePrompt(text)
    } catch {
      // Non-fatal: the dialog just won't remember it.
    }
    startPackBrief({ kind: 'prompt', text })
  }, [startPackBrief])

  // "From my search": the search's tags and the one character its results are about.
  const packSearchCharacter = useMemo(
    () => (packEntryOpen ? searchedCharacterIn(search.allPosts ?? [], search.debouncedSearchTags) : null),
    [packEntryOpen, search.allPosts, search.debouncedSearchTags]
  )
  const packSearchTags = useMemo(() => (packEntryOpen ? usableSearchTags(search.searchTags) : []), [packEntryOpen, search.searchTags])
  const handleStartFromSearch = useCallback(() => {
    startPackBrief({ kind: 'search', search: search.searchTags, character: packSearchCharacter })
  }, [startPackBrief, search.searchTags, packSearchCharacter])

  const handleStartFromCharacters = useCallback((characters: readonly string[]) => {
    if (!characters[0]) return
    startPackBrief({ kind: 'characters', names: [...characters] })
  }, [startPackBrief])
  // Several characters picked at once: always the new builder, one per prompt.
  const handleStartFromCast = useCallback((cast: readonly CastMember[]) => {
    if (!cast[0]) return
    startNewPackBrief({ kind: 'characters', names: cast.map((m) => m.tag), cast: [...cast] })
  }, [startNewPackBrief])
  const packModeDisablePackMode = packMode.disablePackMode
  // Closing leaves Pack Mode; the pack stays and comes back with it.
  const handleExitPackBrief = useCallback(() => {
    setPackPickingCard(false)
    packModeDisablePackMode()
  }, [packModeDisablePackMode])
  // "New pack" in the builder: the entry dialog over it. Cancel goes back to this pack.
  const handleNewPackBrief = useCallback(() => {
    setPackEntryStartInPrompt(false)
    setPackEntryOpen(true)
  }, [])
  // The new builder saves its own rating; the classic source takes it once the
  // pack closes, so a ref (nothing renders meanwhile).
  const packBriefRatingRef = useRef<PackRatingMode | null>(null)
  const handlePackBriefRating = useCallback((ratingMode: PackRatingMode) => {
    packBriefRatingRef.current = ratingMode
  }, [])
  useEffect(() => {
    const ratingMode = packBriefRatingRef.current
    if (packBriefOpen || !ratingMode) return
    packBriefRatingRef.current = null
    setPackSourceAnswers((prev) => (prev.ratingMode === ratingMode ? prev : { ...prev, ratingMode }))
  }, [packBriefOpen])

  const handlePackEntryCancel = useCallback(() => {
    setPackEntryOpen(false)
    setPackEntryStartInPrompt(false)
    setPackEntryClassic(false)
  }, [])
  // Picking a card for the new builder, given up: back to the pack (or out of the hint).
  const handleCancelPickCard = useCallback(() => {
    setPackPickingCard(false)
    if (!packBrief) packModeDisablePackMode()
  }, [packBrief, packModeDisablePackMode])

  const handleEditBasePrompt = useCallback(() => {
    setPackEntryStartInPrompt(true)
    setPackEntryOpen(true)
  }, [])

  const handleApplyPackSourceAnswers = useCallback((answers: PackSourceAnswers) => {
    setPackSourceOpen(false)
    // Tags left as the app set them for a typed character keep following the character.
    const untouched = !!packSourceAnswers.fromCharacter && answers.tagsSource === packSourceAnswers.tagsSource && answers.searchTags === packSourceAnswers.searchTags
    applyPackSource(untouched ? { ...answers, fromCharacter: true } : answers)
  }, [applyPackSource, packSourceAnswers])

  // `allPosts` is the whole deduped pool, so seeding targets count unique posts:
  // a first page that is already saved must not "reach" the target alone.
  const poolSearch = useCallback(
    (fallback: UsePackSeedSearchResult) => () => ({ ...(packSeedSearchRef.current ?? fallback), allPosts: packPoolPosts() }),
    [packPoolPosts]
  )

  // Refills the pools while pages land, throttled by post count: ensureSeeded
  // reports every poll tick, most of which bring nothing new.
  const makeLiveReseed = useCallback((startCount: number) => {
    let lastCount = startCount
    return (posts: BooruPost[]) => {
      if (posts.length - lastCount < 15) return
      lastCount = posts.length
      packModeReseedAllAxes(packPoolPosts(), packAxisFallbacks)
      updatePackSnapshot()
    }
  }, [packModeReseedAllAxes, packAxisFallbacks, packPoolPosts, updatePackSnapshot])

  /** Saves this session's fetched posts into the source's persistent cache. */
  const persistPackPool = useCallback(async (key: string) => {
    const fetched = packSeedSearchRef.current?.allPosts ?? []
    if (fetched.length === 0) return
    await savePoolCache(key, fetched)
    const posts = await loadPoolCache(key)
    if (packSourceKeyRef.current !== key) return
    packCachedRef.current = { key, posts }
    updatePackSnapshot()
  }, [updatePackSnapshot])

  // Saved posts first (instant), then once per source per session a batch of
  // fresh posts on top, growing the cache.
  const seedPackPools = useCallback(async () => {
    const search = packSeedSearchRef.current
    if (!search || hasSeededRef.current) return
    hasSeededRef.current = true
    const key = packSourceKeyRef.current

    if (packCachedRef.current?.key !== key) {
      const posts = await loadPoolCache(key)
      if (packSourceKeyRef.current !== key) return
      packCachedRef.current = { key, posts }
    }
    // Awaited before the final reseed.
    const datasetVersion = datasetTagsVersion()
    const savedDatasetTags = loadPackDatasetTags()
    packModeReseedAllAxes(packPoolPosts(), packAxisFallbacks)
    updatePackSnapshot()

    if (enrichedSourcesRef.current.has(key)) {
      void persistPackPool(key)
      // No fresh posts follow: reseed once the dataset tags are in, if any were missing.
      await savedDatasetTags
      if (packSourceKeyRef.current !== key || datasetTagsVersion() === datasetVersion) return
      packModeReseedAllAxes(packPoolPosts(), packAxisFallbacks)
      updatePackSnapshot()
      return
    }
    enrichedSourcesRef.current.add(key)
    const saved = packCachedRef.current?.posts.length ?? 0
    if (saved >= PACK_SEED_TARGET_POSTS) {
      const fetchedNow = packSeedSearchRef.current?.allPosts.length ?? 0
      await packSeed.ensureSeeded(
        () => packSeedSearchRef.current ?? search,
        Math.max(fetchedNow, PACK_ENRICH_POSTS),
        makeLiveReseed(fetchedNow)
      )
    } else {
      await packSeed.ensureSeeded(poolSearch(search), PACK_SEED_TARGET_POSTS, makeLiveReseed(packPoolPosts().length))
    }
    if (packSourceKeyRef.current !== key) return
    await loadPackDatasetTags()
    if (packSourceKeyRef.current !== key) return
    packModeReseedAllAxes(packPoolPosts(), packAxisFallbacks)
    await persistPackPool(key)
  }, [packModeReseedAllAxes, packAxisFallbacks, packSeed, makeLiveReseed, packPoolPosts, poolSearch, updatePackSnapshot, persistPackPool, loadPackDatasetTags])

  // Runs a pending seed once a base and fetched results both exist.
  useEffect(() => {
    if (hasSeededRef.current || !packSeedSearchRef.current || !packHasBase) return
    void seedPackPools()
  }, [seedRequest, packHasBase, seedPackPools])

  const handlePackSeedSearchReady = useCallback((seedSearch: UsePackSeedSearchResult) => {
    packSeedSearchRef.current = seedSearch
    updatePackSnapshot()
    if (!hasSeededRef.current) setSeedRequest((n) => n + 1)
  }, [updatePackSnapshot])

  // "Collect more": another batch of posts not in the pool yet.
  const handleLoadMorePacks = useCallback(async () => {
    const search = packSeedSearchRef.current
    if (!search) return
    const key = packSourceKeyRef.current
    const start = packPoolPosts().length
    await packSeed.ensureSeeded(poolSearch(search), start + PACK_SEED_TARGET_POSTS, makeLiveReseed(start))
    if (packSourceKeyRef.current !== key) return
    await loadPackDatasetTags()
    if (packSourceKeyRef.current !== key) return
    packModeReseedAllAxes(packPoolPosts(), packAxisFallbacks)
    await persistPackPool(key)
  }, [packSeed, packModeReseedAllAxes, packAxisFallbacks, makeLiveReseed, packPoolPosts, poolSearch, persistPackPool, loadPackDatasetTags])

  // The booru refused or couldn't be reached: ask again, then seed as if the source were new.
  const handleRetryPackPosts = useCallback(() => {
    const search = packSeedSearchRef.current
    if (!search) return
    search.retry()
    enrichedSourcesRef.current.delete(packSourceKeyRef.current)
    hasSeededRef.current = false
    setSeedRequest((n) => n + 1)
  }, [])

  /** Forgets the posts saved for the current source (fresh ones stay). */
  const handleClearSavedPackPosts = useCallback(async () => {
    const key = packSourceKeyRef.current
    await clearPoolCache(key)
    packCachedRef.current = { key, posts: [] }
    packModeReseedAllAxes(packPoolPosts(), packAxisFallbacks)
    updatePackSnapshot()
  }, [packModeReseedAllAxes, packAxisFallbacks, packPoolPosts, updatePackSnapshot])

  // Must stay stable: it reaches each memoized AxisEditor, and a new function
  // would re-render every category's chips on any re-sample.
  const packModeReseedAxis = packMode.reseedAxis
  const handleReseedAxis = useCallback((category: TagCategory) => {
    if (!packSeedSearchRef.current) return
    packModeReseedAxis(category, packPoolPosts(), packAxisFallbacks[category])
  }, [packModeReseedAxis, packAxisFallbacks, packPoolPosts])

  // Aggregate events only: never prompt text or tag values.
  const packModeRemoveAxisValue = packMode.removeAxisValue
  const handlePackRemoveAxisValue = useCallback((category: TagCategory, value: string) => {
    packModeRemoveAxisValue(category, value)
    track('pack_axis_value_removed', {
      category,
      booru_source: search.booruProvider,
      variety_level: packMode.varietyLevel,
    })
  }, [packModeRemoveAxisValue, search.booruProvider, packMode.varietyLevel])

  const packModeRegenerate = packMode.regenerate
  const packScenesGenerate = packScenes.generate
  const handlePackRegenerate = useCallback(() => {
    if (packUsesScenes) packScenesGenerate()
    else packModeRegenerate()
    track('pack_generated', {
      engine: packUsesScenes ? 'scenes' : 'classic',
      booru_source: search.booruProvider,
      variety_level: packMode.varietyLevel,
      locked_categories: Array.from(packMode.lockedCategories).join(','),
      prompt_count: packMode.promptCount,
      locked_category_count: packMode.lockedCategories.size,
      active_axis_count: packMode.activeAxisCategories.length,
    })
  }, [packUsesScenes, packScenesGenerate, packModeRegenerate, search.booruProvider, packMode.varietyLevel, packMode.promptCount, packMode.lockedCategories, packMode.activeAxisCategories])

  const [isAiConvertMode, setIsAiConvertMode] = useState(false)
  const comfyMode = useComfyEnabled()
  const aiConvertFooterMounted = useOpenedOnce(isAiConvertMode)
  const [aiConvertTags, setAiConvertTags] = useState("")
  const [aiConvertImage, setAiConvertImage] = useState<string | undefined>(undefined)
  const [aiConvertMeta, setAiConvertMeta] = useState<ConvertMeta | undefined>(undefined)

  // Merge, Pack and AI Convert modes are mutually exclusive.
  const handleSendToConvert = useCallback((tagsToSend: string, imageUrl?: string, meta?: ConvertMeta) => {
    if (mergeModeIsMergeMode) {
      mergeModeDisableMergeMode()
    }
    if (packModeIsPackMode) {
      packMode.disablePackMode()
    }
    setAiConvertTags(tagsToSend)
    setAiConvertImage(imageUrl)
    setAiConvertMeta(meta)
    setIsAiConvertMode(true)
  }, [mergeModeIsMergeMode, mergeModeDisableMergeMode, packModeIsPackMode, packMode])

  const toggleAiConvertMode = useCallback(() => {
    setIsAiConvertMode(prev => {
      const next = !prev
      if (next && mergeModeIsMergeMode) {
        mergeModeDisableMergeMode()
      }
      if (next && packModeIsPackMode) {
        packMode.disablePackMode()
      }
      return next
    })
  }, [mergeModeIsMergeMode, mergeModeDisableMergeMode, packModeIsPackMode, packMode])

  const handleToggleMergeMode = useCallback(() => {
    setIsAiConvertMode(false)
    if (packModeIsPackMode) {
      packMode.disablePackMode()
    }
    mergeModeToggleMergeMode()
  }, [mergeModeToggleMergeMode, packModeIsPackMode, packMode])

  // "Make pack" on a card: Pack Mode with this post as the base, no entry modal.
  const handleMakePack = useCallback((post: BooruPost) => {
    setIsAiConvertMode(false)
    if (mergeModeIsMergeMode) mergeModeDisableMergeMode()
    packMode.enablePackMode()
    handleSetAsPackBase(post)
  }, [mergeModeIsMergeMode, mergeModeDisableMergeMode, packMode, handleSetAsPackBase])

  // Always the new builder: its pack comes back as it was; with none, the entry dialog.
  const openPackScreen = useCallback(() => {
    setIsAiConvertMode(false)
    if (mergeModeIsMergeMode) mergeModeDisableMergeMode()
    packMode.enablePackMode()
    packClassicFromBriefRef.current = false
    setPackBuilderKind('brief')
    setPackPickingCard(false)
    if (!packBrief && !restoreSavedPackBrief()) {
      setPackEntryStartInPrompt(false)
      setPackEntryOpen(true)
    }
  }, [mergeModeIsMergeMode, mergeModeDisableMergeMode, packMode, packBrief, restoreSavedPackBrief])
  const handleFeatureIntroTry = useCallback(
    (video: FeatureVideoId) => (video === 'pack' ? openPackScreen() : openComfySetup()),
    [openPackScreen, openComfySetup]
  )

  const effectiveScale = useMemo(() => {
    if (isMobile) {
      if (cardScale === 'small') return 'large'
      if (cardScale === 'large') return 'small'
    }
    return cardScale
  }, [cardScale, isMobile])

  const isTagCountValid = !search.tagCountFilter || /^\d+$/.test(search.tagCountFilter)
  // Gelbooru and Rule34 have no tagcount: metatag.
  const isTagCountSupported = isTagCountSupportedProvider(search.booruProvider)

  const refreshOverrides = useCallback(async () => {
    try {
      const overrides = await getCachedTagOverrides()
      setTagOverrides(overrides)
    } catch (error) {
      // Optional cached overrides: keep the current ones when the network fails.
      console.warn("Failed to refresh tag overrides:", error)
    }
  }, [])

  useEffect(() => {
    refreshOverrides()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    // On phones the back-to-top button covers card controls, so it only shows
    // while scrolling up.
    let lastY = window.scrollY
    const handleScroll = () => {
      const y = window.scrollY
      const scrollingUp = y < lastY
      if (Math.abs(y - lastY) < 8) return
      lastY = y
      const narrow = window.matchMedia('(max-width: 639px)').matches
      setShowBackToTop(y > 400 && (!narrow || scrollingUp))
    }
    window.addEventListener('scroll', handleScroll, { passive: true })

    const start = Date.now()
    // Tells real opens from background tabs, prerenders and restored tabs,
    // which otherwise count as one-event "bounces".
    const doc = document as Document & { prerendering?: boolean; wasDiscarded?: boolean }
    safeTrack('app_open', {
      ua: typeof navigator !== 'undefined' ? navigator.userAgent : 'na',
      w: typeof window !== 'undefined' ? window.innerWidth : 0,
      visibility: doc.visibilityState,
      prerendering: doc.prerendering === true,
      was_discarded: doc.wasDiscarded === true,
    })
    const cleanupScroll = initScrollDepthTracking()
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') trackTimeOnPage(start)
    }
    document.addEventListener('visibilitychange', onVisibility)

    return () => {
      window.removeEventListener('scroll', handleScroll)
      document.removeEventListener('visibilitychange', onVisibility)
      trackTimeOnPage(start)
      if (cleanupScroll) cleanupScroll()
    }
  }, [])

  // The sticky mini panel shows once the control panel has scrolled off the top.
  useEffect(() => {
    const element = controlPanelRef.current
    if (!element) return

    const observer = new IntersectionObserver(
      ([entry]) => {
        setShowStickyPanel(!entry.isIntersecting && entry.boundingClientRect.top < 0)
      },
      { threshold: 0 }
    )

    observer.observe(element)
    return () => {
      observer.disconnect()
    }
  }, [])

  const hasMounted = useRef(false)
  useEffect(() => {
    const isFirstRun = !hasMounted.current
    hasMounted.current = true
    if (isFirstRun || !search.error) return
    // useBooruSearch moves the user to Gelbooru and shows its own toast.
    if (search.booruProvider === 'danbooru' && isProviderDownError(search.error)) return
    const is403 = search.error.status === 403 || search.error.statusCode === 403
    const isAibooruError = search.booruProvider === 'aibooru' && is403

    // tCurrent, not t: a language change must not report the same error again.
    toastError({
      title: isAibooruError ? tCurrent('errors.aibooruBlockedTitle') : tCurrent('errors.connection'),
      description: isAibooruError
        ? tCurrent('errors.aibooruBlockedBody')
        : tCurrent(searchErrorBodyKey(search.error)),
      errorSource: "booru_search",
      context: { provider: search.booruProvider, ...describeSearchError(search.error) },
    })
  }, [search.error, search.booruProvider])

  const handleImportRawPrompt = useCallback((prompt: string) => {
    search.setSearchTags(prompt)
    setIsReverseParserModalOpen(false)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }, [search])

  const handleTagSearch = useCallback((tag: string) => {
    // kashima \(kancolle\) -> kashima (kancolle)
    const cleanTag = tag.replace(/\\([()])/g, '$1')
    window.open(`/?tags=${encodeURIComponent(cleanTag)}`, '_blank')
  }, [])

  // Stable callbacks that always call the latest version, so renderMasonryItem
  // isn't recreated when toast or other deps change.
  const copyToClipboardRef = useRef<(content: string, postId: number, isPrompt?: boolean, thumbnailUrl?: string, format?: PromptFormat) => Promise<boolean>>(async () => false)
  const downloadImageRef = useRef<(post: BooruPost) => Promise<void>>(async () => {})

  const stableCopyToClipboard = useCallback(async (content: string, postId: number, isPrompt?: boolean, thumbnailUrl?: string, format?: PromptFormat) => {
    await copyToClipboardRef.current(content, postId, isPrompt, thumbnailUrl, format)
  }, [])

  const recordPromptUseRef = useRef<(postId: number) => void>(() => {})
  const stableRecordPromptUse = useCallback((postId: number) => recordPromptUseRef.current(postId), [])

  const stableDownloadImage = useCallback(async (post: BooruPost) => {
    return downloadImageRef.current(post)
  }, [])

  // History entry and support-prompt counter, shared by Copy and Send so both
  // count the same. Does not touch the clipboard.
  const recordPromptUse = useCallback((postId: number) => {
    // Merge mode's combined prompt has postId 0: no real post to hydrate later.
    if (postId) {
      // A snapshot lets History render the post without refetching it.
      const snapshot =
        search.allPosts?.find(p => p.id === postId) ||
        favs.favoritePosts?.find(p => p.id === postId) ||
        historyPosts?.find(p => p.id === postId)
      // The snapshot's own provider, not the selected one: they can differ, and
      // a wrong one breaks the post's "View original post" link for good.
      addToHistory({ postId, provider: (snapshot?._provider as BooruProvider) || search.booruProvider, post: snapshot })
    }
    recordPromptCopy()
  }, [addToHistory, search.booruProvider, search.allPosts, favs.favoritePosts, historyPosts])

  const copyToClipboard = useCallback(async (content: string, postId: number, isPrompt: boolean = false, thumbnailUrl?: string, format: PromptFormat = 'tags') => {
    try {
      await copyText(content)

      track('prompt_copied', {
        copy_type: isPrompt ? 'ai_text' : 'tags',
        booru_source: search.booruProvider,
        has_translated_tags: isAiConvertMode || content.includes('Masterpiece'),
        prompt_format: format,
      })

      setCopiedId(postId)

      recordPromptUse(postId)

      // On touch screens the card's own "Copied" overlay is the feedback; the
      // top toast only covered the next row of cards.
      if (!window.matchMedia("(pointer: coarse)").matches) {
        toastCopied(
          format !== 'tags'
            ? t('gallery.copy.descFormatPrompt', { format: t(PROMPT_FORMAT_KEYS[format].label) })
            : isPrompt ? t('gallery.copy.descPrompt') : t('gallery.copy.descTags'),
        )
      }
      setTimeout(() => setCopiedId(null), 2000)
      return true
    } catch (error) {
      toastCopyFailed("copy_to_clipboard", { provider: search.booruProvider, postId, isPrompt })
      return false
    }
  }, [toast, recordPromptUse, search.booruProvider, isAiConvertMode, t])

  const downloadImage = useCallback(async (post: BooruPost) => {
    try {
      track('image_downloaded', {
        booru_source: search.booruProvider,
        resolution_type: 'full'
      })

      const imageUrl = post.file_url || post.large_file_url

      if (!imageUrl) {
        toastError({
          title: t('errors.downloadFailedTitle'),
          description: t('errors.noImageUrl'),
          errorSource: "download_image",
          context: { provider: post._provider || search.booruProvider, postId: post.id },
        })
        return
      }

      const urlPath = imageUrl.split('?')[0]
      const extension = urlPath.split('.').pop() || 'jpg'
      const itemProvider = post._provider || search.booruProvider
      const filename = `${itemProvider}_${post.id}.${extension}`

      // Hosts that refuse cross-origin fetches: Danbooru's WAF, Gelbooru's
      // anti-hotlink, Rule34's auth wall, and e621's CDN sends no CORS header
      // (fine for <img>, not for fetch). Only Aibooru works direct.
      const needsVercelProxy = urlHasHost(imageUrl, 'donmai.us') ||
        urlHasHost(imageUrl, 'rule34.xxx') ||
        urlHasHost(imageUrl, 'gelbooru.com') ||
        urlHasHost(imageUrl, 'e621.net') ||
        urlHasHost(imageUrl, 'floofgens.net')

      // Danbooru: prefer the CloudFront proxy (edge cache + CORS) when configured.
      const cdnUrl = getDanbooruCdnUrl(imageUrl)

      let fetchUrl: string
      if (cdnUrl) {
        fetchUrl = cdnUrl
      } else if (needsVercelProxy) {
        fetchUrl = apiUrl(`/api/download?url=${encodeURIComponent(imageUrl)}`)
      } else {
        fetchUrl = imageUrl
      }

      const response = await fetch(fetchUrl)

      if (!response.ok) {
        let errorMessage = `Failed to fetch image: ${response.status}`
        try {
          const errorData = await response.json()
          if (errorData.error) errorMessage = errorData.error
        } catch { }
        throw new Error(errorMessage)
      }

      const blob = await response.blob()
      const url = window.URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = filename
      document.body.appendChild(link)
      link.click()
      document.body.removeChild(link)
      window.URL.revokeObjectURL(url)

      toast({ title: t('errors.downloadStartedTitle'), description: t('errors.downloadStartedBody', { filename }) })
    } catch (error) {
      // "TypeError: Failed to fetch" never reached the server (CORS, ad blocker,
      // DNS/TLS): say so, and open the image so it can still be saved by hand.
      const isNetworkFailure = error instanceof TypeError && /failed to fetch/i.test(error.message)

      toastError({
        title: t('errors.downloadFailedTitle'),
        description: isNetworkFailure
          ? t('errors.downloadBlockedBody')
          : t('errors.downloadFailedBody'),
        errorSource: "download_image",
        context: { provider: post._provider || search.booruProvider, postId: post.id, networkFailure: isNetworkFailure, message: error instanceof Error ? error.message : String(error) },
      })

      if (isNetworkFailure) {
        const fallbackUrl = post.file_url || post.large_file_url
        if (fallbackUrl) window.open(fallbackUrl, '_blank', 'noopener,noreferrer')
      }
    }
  }, [search.booruProvider, toast, t])

  useLayoutEffect(() => {
    copyToClipboardRef.current = copyToClipboard
    recordPromptUseRef.current = recordPromptUse
    downloadImageRef.current = downloadImage
  })

  const placeholders = useMemo(() => search.isShuffle ? [t('search.placeholders.shuffle')] : [
    t('search.placeholders.search'),
    t('search.placeholders.frieren'),
    t('search.placeholders.eyeshadows'),
    t('search.placeholders.disgust'),
    t('search.placeholders.crossedArms'),
    t('search.placeholders.largeBreasts'),
  ], [search.isShuffle, t])

  // Toggling an option re-derives every mounted card's prompt, so cards read
  // deferred values: the control repaints first, the cards in a background render.
  const cardIncludeCharacters = useDeferredValue(includeCharacters)
  const cardOptimizeTags = useDeferredValue(optimizeTags)
  const cardSmartTagExclusion = useDeferredValue(smartTagExclusion)
  const cardPrependAnimaArtist = useDeferredValue(prependAnimaArtist)
  const cardExperimentalPromptRules = useDeferredValue(experimentalPromptRules)
  const cardAutoAppendSearchTags = useDeferredValue(autoAppendSearchTags)
  const cardFillMissingTags = useDeferredValue(fillMissingTags)
  const cardRemoveLoRaTags = useDeferredValue(search.removeLoRaTags)
  const cardRemoveQualityTags = useDeferredValue(search.removeQualityTags)
  const cardDanbooruSpelling = useDeferredValue(search.danbooruSpelling)
  const cardIsGlobalWeightsEnabled = useDeferredValue(isGlobalWeightsEnabled)

  const filteredPosts = useFilteredPosts({
    allPosts: search.allPosts,
    booruProvider: search.booruProvider,
    blacklist,
    includeCharacters: cardIncludeCharacters,
    appliedCharacterCountFilter: search.appliedCharacterCountFilter,
    tagCounts,
    favorites: {
      showFavorites: favs.showFavorites,
      favoritePosts: favs.favoritePosts,
      favoriteFolderMap: favs.favoriteFolderMap,
    },
    activeFavoriteFolder,
    history: {
      showHistory,
      historyPosts,
    },
  })

  const EMPTY_ARRAY = useRef<string[]>([]).current

  const initialFetchDoneRef = useRef(false)

  const folderMismatch = useMemo(() => {
    const empty = { loading: 0, unavailable: 0, unavailableKeys: [] as string[] }
    if (!favs.showFavorites || activeFavoriteFolder === 'artists') {
      return empty
    }

    let expectedKeys: string[]
    if (activeFavoriteFolder === 'all') {
      expectedKeys = favs.favoriteItems.map(fi => favKey(fi.provider, fi.id))
    } else {
      expectedKeys = Object.entries(favs.favoriteFolderMap)
        .filter(([_, ids]) =>
          activeFavoriteFolder === null ? ids.length === 0 : ids.includes(activeFavoriteFolder as string)
        )
        .map(([key]) => key)
    }

    if (expectedKeys.length === 0) return empty

    // Providers come from favoriteItems (the DB), not post._provider, which can
    // be stale from an old cache.
    const loadedPostIdSet = new Set((favs.favoritePosts || []).map(p => p.id))

    const loadedCanonicalKeys = new Set(
      favs.favoriteItems
        .filter(fi => loadedPostIdSet.has(fi.id))
        .map(fi => favKey(fi.provider, fi.id))
    )

    const missingKeys = expectedKeys.filter(k => !loadedCanonicalKeys.has(k))

    if (missingKeys.length === 0) return empty

    // Only "unavailable" once the initial load finished and every post was attempted.
    const progressComplete =
      favs.favoritesProgress.total > 0 &&
      favs.favoritesProgress.loaded >= favs.favoritesProgress.total

    if (progressComplete && favs.favoritesLoaded) {
      initialFetchDoneRef.current = true
    }

    const fetchDone = initialFetchDoneRef.current

    return {
      loading: fetchDone ? 0 : missingKeys.length,
      unavailable: fetchDone ? missingKeys.length : 0,
      unavailableKeys: fetchDone ? missingKeys : [],
    }
  }, [
    favs.showFavorites, favs.favoriteFolderMap, favs.favoritePosts, favs.favoriteItems,
    favs.favoritesProgress, favs.favoritesLoaded,
    activeFavoriteFolder,
  ])

  const renderMasonryItem = useCallback((post: BooruPost, width: number, height: number, index: number) => {
    const itemProvider = post._provider || search.booruProvider
    const uniqueKey = favKey(itemProvider, post.id)
    const isFavorited = favs.favorites.has(uniqueKey)
    const currentFolderIds = favs.favoriteFolderMap[uniqueKey] || EMPTY_ARRAY
    const isPreviouslyCopied = previouslyCopiedPostIds.has(post.id)

    return <MasonryItem
      post={post}
      tagCounts={tagCounts}
      isPreviouslyCopied={isPreviouslyCopied}
      width={width}
      height={height}
      effectiveScale={effectiveScale}
      index={index}
      booruProvider={search.booruProvider}
      isFavorited={isFavorited}
      folders={favs.folders}
      currentFolderIds={currentFolderIds}
      toggleFavorite={favs.toggleFavorite}
      createFolder={favs.createFolder}
      downloadImage={stableDownloadImage}
      copyToClipboard={stableCopyToClipboard}
      recordPromptUse={stableRecordPromptUse}
      excludeInput={debouncedExcludeInput}
      addInput={debouncedAddInput}
      searchTags={search.debouncedSearchTags}
      autoAppendSearchTags={cardAutoAppendSearchTags}
      datasetTagsEnabled={cardFillMissingTags}
      danbooruSpelling={cardDanbooruSpelling}
      findInput={debouncedFindInput}
      replaceInput={debouncedReplaceInput}
      tagAppendRules={tagAppendRules}
      includeCharacters={cardIncludeCharacters}
      optimizeTags={cardOptimizeTags}
      smartTagExclusion={cardSmartTagExclusion}
      prependAnimaArtist={cardPrependAnimaArtist}
      experimentalPromptRules={cardExperimentalPromptRules}
      removeLoRaTags={cardRemoveLoRaTags}
      removeQualityTags={cardRemoveQualityTags}
      backgroundMode={deferredBackgroundMode}
      simpleBackgroundReplacementTags={debouncedSimpleBackgroundReplacementTags}
      randomBackgroundPatterns={randomBackgroundPatterns}

      randomBackgroundIncludeGradients={randomBackgroundIncludeGradients}
      detailedBackgroundsList={detailedBackgroundsList}
      backgroundMatchStrictness={backgroundMatchStrictness}
      outfitSettings={outfitSettings}
      tagOverrides={tagOverrides}
      copiedId={copiedId}
      isExpanded={expandedPostId === post.id}
      onToggleExpand={handleToggleExpand}
      isMergeMode={mergeModeIsMergeMode}
      isSelected={mergeModeSelectedPosts.has(post.id)}
      selectedParts={mergeModeSelectedPosts.get(post.id)?.parts}
      onTogglePart={mergeModeTogglePostPart}
      onMergeSelect={() => { }}
      isPackMode={packModeIsPackMode}
      // "In pack" only for the pack of the builder in use.
      isPackBase={packBuilderKind === 'classic' ? packMode.baseCard?.id === post.id : packBriefCardId === post.id}
      onSetAsPackBase={handleSetAsPackBase}
      onMakePack={handleMakePack}
      onSkipAnimation={() => setCopiedId(null)}
      globalWeights={globalWeights}
      isGlobalWeightsEnabled={cardIsGlobalWeightsEnabled}
      onGlobalWeightChange={handleGlobalWeightChange}
      onSearch={handleTagSearch}
      onImageError={handleImageError}
      isNaturalLanguageMode={isAiConvertMode}
      onSendToConvert={handleSendToConvert}
      showCategoryTagBadges
      comfyMode={comfyMode}
    />
  }, [comfyMode, effectiveScale, search.booruProvider, search.debouncedSearchTags, cardAutoAppendSearchTags, cardFillMissingTags, cardDanbooruSpelling, favs.favorites, favs.folders, favs.favoriteFolderMap, favs.toggleFavorite, favs.createFolder, stableDownloadImage, stableCopyToClipboard, stableRecordPromptUse, debouncedExcludeInput, debouncedAddInput, debouncedFindInput, debouncedReplaceInput, tagAppendRules, cardIncludeCharacters, cardOptimizeTags, cardSmartTagExclusion, cardPrependAnimaArtist, cardExperimentalPromptRules, cardRemoveLoRaTags, cardRemoveQualityTags, deferredBackgroundMode, debouncedSimpleBackgroundReplacementTags, randomBackgroundPatterns, randomBackgroundIncludeGradients, detailedBackgroundsList, backgroundMatchStrictness, outfitSettings, tagOverrides, copiedId, expandedPostId, handleToggleExpand, mergeModeIsMergeMode, mergeModeSelectedPosts, mergeModeTogglePostPart, globalWeights, cardIsGlobalWeightsEnabled, handleGlobalWeightChange, handleTagSearch, handleImageError, previouslyCopiedPostIds, EMPTY_ARRAY, tagCounts, isAiConvertMode, handleSendToConvert, packModeIsPackMode, packMode.baseCard, packBriefCardId, packBuilderKind, handleSetAsPackBase, handleMakePack])

  const scrollToTop = () => window.scrollTo({ top: 0, behavior: 'smooth' })

  return (
    <TooltipProvider>
      {search.searchTags?.trim() ? (
        <title>{`${search.searchTags.trim()} | Booru Prompt Gallery`}</title>
      ) : null}
      <GalleryPausedContext value={galleryPaused}>
      <div className="relative min-h-screen bg-background" inert={galleryPaused} data-gallery-paused={galleryPaused ? "" : undefined}>
        <SiteCornerMenu
          scaleValue={scaleValue}
          setScaleValue={setScaleValue}
          onOpenTour={() => setTourRunSignal((n) => n + 1)}
        />

        <MainTour runSignal={tourRunSignal} />

        <FeatureIntro version={pkg.version} onTry={handleFeatureIntroTry} />

        <main id="main-content" className={`container mx-auto px-4 py-4 sm:py-8 ${mergeMode.isMergeMode ? 'pb-[340px] sm:pb-[220px]' : isAiConvertMode ? 'pb-[220px] sm:pb-[200px]' : ''}`}>
          <div className="w-full max-w-6xl mx-auto mb-4 sm:mb-8 space-y-4 sm:space-y-6">
            <GalleryHero />

            {/* mt-* leaves room for the tabs docked on the card's top edge. */}
            <Card ref={controlPanelRef} className="glass-effect relative z-20 !mt-14">
              {/* Ends at the card's top edge so its border runs in front of the
                  tabs; mb-px clears the 1px border bottom-full is measured inside. */}
              <div className="absolute bottom-full inset-x-3 sm:inset-x-6 mb-px flex items-end justify-between gap-2">
                <UpdateNotesTab version={pkg.version} />
                <PanelLinkTabs />
              </div>
              <CardContent className="p-4 sm:p-6">
                <form onSubmit={(e) => {
                  search.handleSearch(e)
                  // On mobile the control panel is tall; bring results into view after searching.
                  if (typeof window !== 'undefined' && window.innerWidth < 1024) {
                    setTimeout(() => {
                      document.getElementById('results-anchor')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                    }, 150)
                  }
                }} className="space-y-5">

                  <div className="space-y-2">
                    <SearchBar
                      placeholders={placeholders}
                      searchTags={search.searchTags}
                      setSearchTags={search.setSearchTags}
                      handleSearch={search.handleSearch}
                      clearSearch={search.clearSearch}
                      isClient={search.isClient}
                      booruProvider={search.booruProvider}
                      ratingFilter={search.ratingFilter}
                      setRatingFilter={search.setRatingFilter}
                      isShuffle={search.isShuffle}
                      toggleShuffle={search.toggleShuffle}
                      refresh={search.refresh}
                      isValidating={search.isValidating}
                      leading={
                        <ProviderSelect
                          booruProvider={search.booruProvider}
                          setBooruProvider={search.setBooruProvider}
                          onProviderChange={(p) => {
                            // Switching source leaves the Favorites/History views.
                            if (favs.showFavorites) favs.toggleShowFavorites()
                            if (showHistory) toggleShowHistory()
                            trackProviderChange(p)
                          }}
                        />
                      }
                    />

                    {/* What's actually sent to the booru. */}
                    <QueryStatusPanel
                      variant="inline"
                      blacklistCount={blacklist.length}
                      searchTags={search.searchTags}
                      ratingFilter={search.ratingFilter}
                      order={search.order}
                      appliedTagCountFilter={search.appliedTagCountFilter}
                      appliedScoreTier={search.appliedScoreTier}
                      booruProvider={search.booruProvider}
                    />
                  </div>

                  <GalleryToolbar
                    showFavorites={favs.showFavorites}
                    toggleFavorites={favs.toggleShowFavorites}
                    favoritesCount={favs.favorites.size}
                    showHistory={showHistory}
                    toggleHistory={toggleShowHistory}
                    historyCount={historyTotal}
                    isMergeMode={mergeMode.isMergeMode}
                    disableMergeMode={mergeMode.disableMergeMode}
                    enableMergeMode={() => {
                      setIsAiConvertMode(false)
                      if (packModeIsPackMode) packMode.disablePackMode()
                      mergeMode.enableMergeMode()
                    }}
                    isPackMode={packModeIsPackMode}
                    disablePackMode={packMode.disablePackMode}
                    enablePackMode={openPackScreen}
                    onOpenReverseParser={() => setIsReverseParserModalOpen(true)}
                    onOpenQuickTeach={() => setIsQuickTeachOpen(true)}
                    onModeIntent={preloadMode}
                    scaleValue={scaleValue}
                    setScaleValue={setScaleValue}
                  />

                  {(() => {
                    const tagCount = parseInt(search.tagCountFilter) || 5
                    const scoreLabel = search.scoreTier === "off"
                      ? t('gallery.score.any')
                      : t('gallery.score.tier', { tier: t(SCORE_TIER_LABEL_KEYS[search.scoreTier]) })
                    const filtersSummary = [
                      isTagCountSupported ? t('gallery.filters.minTags', { count: tagCount }) : null,
                      scoreLabel,
                      includeCharacters && (parseInt(search.characterCountFilter) || 0) > 0
                        ? t('gallery.filters.characters', { count: search.characterCountFilter })
                        : null,
                      blacklist.length > 0 ? t('gallery.filters.blacklisted', { count: blacklist.length }) : null,
                    ].filter(Boolean).join(" · ")

                    // Names only what differs from the defaults, so a changed
                    // prompt never looks untouched.
                    const isAibooruProvider = search.booruProvider === 'aibooru'
                    const addedTagCount = splitCommaSeparatedTags(addInput).length
                    const removedTagCount = splitCommaSeparatedTags(excludeInput).length
                    const tagRuleCount =
                      Math.min(splitCommaSeparatedTags(findInput).length, splitCommaSeparatedTags(replaceInput).length) +
                      (tagAppendRules || []).filter((rule) => rule.find.trim() && rule.append.length > 0).length
                    const backgroundSummary: Record<string, MessageKey | null> = {
                      keep: null,
                      remove_all: 'gallery.background.noBackground',
                      force_simple: 'gallery.background.replaced',
                      random: 'gallery.background.randomPlain',
                      detailed_random: 'gallery.background.randomScenery',
                    }
                    const weightSummary = globalWeightCount > 0
                      ? `${t(globalWeightCount === 1 ? 'gallery.prompt.weightOne' : 'gallery.prompt.weightOther', { count: globalWeightCount })}${isGlobalWeightsPaused ? t('gallery.prompt.weightPaused') : ''}`
                      : null
                    const backgroundKey = backgroundSummary[backgroundMode]
                    const promptSummary = [
                      promptFormat !== 'tags'
                        ? `${t(PROMPT_FORMAT_KEYS[promptFormat].badge)}${hasWordBudget(promptFormat) && promptFullDetail ? t('gallery.prompt.everyDetail') : ""}`
                        : null,
                      addedTagCount > 0 ? t(addedTagCount === 1 ? 'gallery.prompt.addedOne' : 'gallery.prompt.addedOther', { count: addedTagCount }) : null,
                      removedTagCount > 0 ? t(removedTagCount === 1 ? 'gallery.prompt.removedOne' : 'gallery.prompt.removedOther', { count: removedTagCount }) : null,
                      !isAibooruProvider && !includeCharacters ? t('gallery.prompt.noCharacterNames') : null,
                      !isAibooruProvider && prependAnimaArtist ? t('gallery.prompt.artist') : null,
                      isAibooruProvider && search.removeLoRaTags ? t('gallery.prompt.noLoraTags') : null,
                      isAibooruProvider && search.removeQualityTags ? t('gallery.prompt.noQualityTags') : null,
                      weightSummary,
                      !isAibooruProvider && addedTagCount > 0 && !smartTagExclusion ? t('gallery.prompt.keepsEveryAdded') : null,
                      !isAibooruProvider && !optimizeTags ? t('gallery.prompt.noTagMerging') : null,
                      !autoAppendSearchTags ? t('gallery.prompt.searchTagsNotAdded') : null,
                      !isAibooruProvider && experimentalPromptRules ? t('gallery.prompt.experimentalRules') : null,
                      backgroundKey ? t(backgroundKey) : null,
                      !isAibooruProvider && outfitMode === "random" ? t('gallery.prompt.randomOutfit') : null,
                      tagRuleCount > 0 ? t(tagRuleCount === 1 ? 'gallery.prompt.tagRuleOne' : 'gallery.prompt.tagRuleOther', { count: tagRuleCount }) : null,
                    ].filter(Boolean).join(" · ") || t('gallery.prompt.defaults')

                    const tagsPanelProps = {
                      addInput,
                      setAddInput,
                      isPresetDialogOpen,
                      setIsPresetDialogOpen,
                      presetName,
                      setPresetName,
                      savePreset,
                      presets,
                      loadPreset,
                      deletePreset,
                      excludeInput,
                      setExcludeInput,
                      findInput,
                      setFindInput,
                      replaceInput,
                      setReplaceInput,
                      tagAppendRules,
                      setTagAppendRules,
                      tagCountFilter: search.tagCountFilter,
                      setTagCountFilter: search.setTagCountFilter,
                      setAppliedTagCountFilter: search.setAppliedTagCountFilter,
                      isTagCountSupported,
                      isTagCountValid,
                      scoreTier: search.scoreTier,
                      setScoreTier: search.setScoreTier,
                      setAppliedScoreTier: search.setAppliedScoreTier,
                      characterCountFilter: search.characterCountFilter,
                      setCharacterCountFilter: search.setCharacterCountFilter,
                      setAppliedCharacterCountFilter: search.setAppliedCharacterCountFilter,
                      includeCharacters,
                    }

                    return (
                      <div className="relative grid grid-cols-1 gap-3 lg:grid-cols-2 lg:items-start" data-tour="controls">
                        <ControlSection
                          title={t('gallery.filters.title')}
                          summary={filtersSummary}
                          icon={<SlidersHorizontal />}
                          open={filtersOpen}
                          onOpenChange={setFiltersOpen}
                          onIntent={preloadFiltersSection}
                          data-tour="search-filters"
                        >
                          <TagsManagementPanel
                            embedded
                            section="filters"
                            blacklistCount={blacklist.length}
                            blacklistSlot={search.isClient ? (
                              <BlacklistManager
                                triggerVariant="edit"
                                blacklist={blacklist}
                                onAdd={addTag}
                                onRemove={removeTag}
                                onReset={resetBlacklist}
                              />
                            ) : null}
                            {...tagsPanelProps}
                          />
                        </ControlSection>

                        <ControlSection
                          title={t('gallery.prompt.title')}
                          summary={promptSummary}
                          icon={<PenLine />}
                          accent
                          wide
                          open={promptOptionsOpen}
                          onOpenChange={setPromptOptionsOpen}
                          onIntent={preloadPromptSection}
                          accessory={<ComfyStatusChip placement="section" />}
                          data-tour="customize-prompt"
                        >
                          {/* Two columns on desktop so the section fits without an inner scroll. */}
                          <div className="grid grid-cols-1 gap-x-8 gap-y-5 lg:grid-cols-2">
                            <div className="flex flex-col gap-3">
                            <span className="text-xs font-semibold text-muted-foreground">{t('gallery.prompt.tagsSection')}</span>
                            <div>
                              <TagsManagementPanel
                                embedded
                                section="edits"
                                smartTagExclusion={smartTagExclusion}
                                setSmartTagExclusion={setSmartTagExclusion}
                                {...tagsPanelProps}
                              />
                            </div>
                            </div>
                            <div className="flex flex-col gap-1 border-t border-border/60 pt-5 lg:border-l lg:border-t-0 lg:pl-8 lg:pt-0">
                            <span className="text-xs font-semibold text-muted-foreground">{t('gallery.prompt.outputSection')}</span>
                            <div>
                              <PromptGenerationOptionsPanel
                                variant="embedded"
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
                                fillMissingTags={fillMissingTags}
                                setFillMissingTags={setFillMissingTags}
                                removeLoRaTags={search.removeLoRaTags}
                                setRemoveLoRaTags={search.setRemoveLoRaTags}
                                removeQualityTags={search.removeQualityTags}
                                setRemoveQualityTags={search.setRemoveQualityTags}
                                danbooruSpelling={search.danbooruSpelling}
                                setDanbooruSpelling={search.setDanbooruSpelling}
                                setIsGlobalWeightsModalOpen={setIsGlobalWeightsModalOpen}
                                globalWeightCount={globalWeightCount}
                                isGlobalWeightsPaused={isGlobalWeightsPaused}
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
                            </div>
                            </div>
                          </div>
                        </ControlSection>
                      </div>
                    )
                  })()}
                </form>
              </CardContent>
            </Card>
          </div>

          <FavoritesFolderTabs
            showFavorites={favs.showFavorites}
            favoriteFolderMap={favs.favoriteFolderMap}
            favoritesCount={favs.favorites.size}
            savedArtistsCount={savedArtists.savedArtists.length}
            folders={favs.folders}
            activeFavoriteFolder={activeFavoriteFolder}
            setActiveFavoriteFolder={setActiveFavoriteFolder}
            setFolderToDelete={setFolderToDelete}
          />

          <ArtistGridSection
            show={favs.showFavorites && activeFavoriteFolder === 'artists'}
            artists={savedArtists.savedArtists}
            onSearch={(tag, provider) => {
              // Search on the provider the artist was saved from.
              if (provider) {
                const normalized = canonicalProvider(provider) as BooruProvider
                if (normalized !== search.booruProvider) {
                  search.setBooruProvider(normalized)
                  trackProviderChange(normalized)
                }
              }
              search.setSearchTags(tag)
              if (favs.showFavorites) favs.toggleShowFavorites()
              setActiveFavoriteFolder('all')
            }}
            onRemove={savedArtists.removeArtist}
          />

          {showHistory && history.length === 0 && (
            <div className="text-center text-muted-foreground py-16">
              {t('gallery.history.empty')}
            </div>
          )}

          {showHistory && historyTotal > 0 && (isHistoryLoading || isHistoryValidating) && (historyPosts?.length ?? 0) < historyTotal && (
            <LoadingProgress
              label={t('gallery.loading.history')}
              loaded={historyPosts?.length ?? 0}
              total={historyTotal}
              percent={Math.round(((historyPosts?.length ?? 0) / historyTotal) * 100)}
            />
          )}

          {showHistory && historyTotal > 0 && !isHistoryLoading && !isHistoryValidating && (historyPosts?.length ?? 0) < historyTotal && (() => {
            const missing = historyTotal - (historyPosts?.length ?? 0)
            // An error or nothing hydrated is almost always transient; a partial
            // load points to deleted posts.
            const likelyTransient = !!historyError || (historyPosts?.length ?? 0) === 0
            return (
              <div className="text-center text-muted-foreground py-8 px-4 space-y-3">
                <p>
                  {t(
                    likelyTransient
                      ? missing === 1
                        ? 'gallery.history.loadFailedTransientOne'
                        : 'gallery.history.loadFailedTransientOther'
                      : missing === 1
                        ? 'gallery.history.loadFailedMissingOne'
                        : 'gallery.history.loadFailedMissingOther',
                    { count: missing },
                  )}
                </p>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => retryHistoryPosts()}
                  className="gap-1.5"
                >
                  <RefreshCw className="h-4 w-4" />
                  {t('gallery.history.retry')}
                </Button>
              </div>
            )
          })()}

          {folderMismatch.loading > 0 && filteredPosts.length > 0 && (() => {
            // Rate-limited favorites can take 10-20s to stream in. Prefer the
            // fetcher's own counter; fall back to the folder-mismatch count.
            const prog = favs.favoritesProgress
            const total = prog.total > 0 ? prog.total : folderMismatch.loading
            const loaded = prog.total > 0 ? Math.min(prog.loaded, total) : 0
            const pct = total > 0 ? Math.round((loaded / total) * 100) : 0
            return (
              <LoadingProgress
                label={t('gallery.loading.favorites')}
                loaded={loaded}
                total={total}
                percent={pct}
                suffix={<span className="text-xs ml-1">({pct}%)</span>}
              >
                <p className="mt-0.5 text-[11px] text-faint-foreground text-center">
                  {t('gallery.loading.favoritesHint')}
                </p>
              </LoadingProgress>
            )
          })()}

          {folderMismatch.unavailable > 0 && (
            <UnavailablePostsNotice
              unavailableKeys={folderMismatch.unavailableKeys}
              activeFolderId={activeFavoriteFolder === 'all' ? 'all' : activeFavoriteFolder}
              toggleFavorite={favs.toggleFavorite}
              injectRecoveredPosts={favs.injectRecoveredPosts}
            />
          )}

          {filteredPosts.length > 0 && activeFavoriteFolder !== 'artists' && (
            <ResultsGrid
              posts={filteredPosts}
              effectiveScale={effectiveScale}
              renderItem={renderMasonryItem}
              expandedItemId={expandedPostId}
            />
          )}

          <ResultsStates
            filteredPostsLength={filteredPosts.length}
            showFavorites={favs.showFavorites}
            showHistory={showHistory}
            activeFavoriteFolder={activeFavoriteFolder}
            isLoading={search.isLoading}
            isLoadingMore={search.isLoadingMore}
            noMoreResults={search.noMoreResults}
            loadMoreError={search.loadMoreError}
            loadMore={search.loadMore}
            scrollLimited={search.scrollLimited}
            sessionCapReached={search.sessionCapReached}
            favsIsLoading={favs.isLoading}
            favsIsRefreshing={favs.isRefreshing}
            favoritesError={favs.favoritesError}
            postsError={favs.postsError}
            favoritesProgress={favs.favoritesProgress}
            retryLoadFavorites={favs.retryLoadFavorites}
            imageRateLimited={imageRateLimited}
            onResumeScroll={() => {
              setImageRateLimited(false)
              imageErrorTimesRef.current = []
            }}
            // "Show all content" only after the age dialog was confirmed, so
            // the consent gate is never bypassed.
            isSafeFilterActive={search.ratingFilter === SAFE_RATING && userPreferences.getNsfwAcknowledged()}
            onToggleRatingFilter={() => {
              track('nsfw_preference_changed', { rating_filter: ALL_RATING, source: 'no_results' })
              search.setRatingFilter(ALL_RATING)
            }}
            blacklistCount={blacklist.length}
            onClearBlacklist={clearBlacklist}
            onRetrySearch={search.refresh}
          />

          <GalleryFooter />
        </main>

        <FloatingActionButtons
          isMergeMode={mergeMode.isMergeMode}
          isAiConvertMode={isAiConvertMode}
          showBackToTop={showBackToTop}
          toggleAiConvertMode={toggleAiConvertMode}
          handleToggleMergeMode={handleToggleMergeMode}
          scrollToTop={scrollToTop}
        />

      </div>
      </GalleryPausedContext>

      <GalleryModals
        onTeachSuccess={refreshOverrides}
        isQuickTeachOpen={isQuickTeachOpen}
        setIsQuickTeachOpen={setIsQuickTeachOpen}
        isGlobalWeightsEnabled={isGlobalWeightsEnabled}
        tagOverrides={tagOverrides}
        isGlobalWeightsModalOpen={isGlobalWeightsModalOpen}
        setIsGlobalWeightsModalOpen={setIsGlobalWeightsModalOpen}
        globalWeights={globalWeights}
        onRemoveGlobalWeight={handleRemoveGlobalWeight}
        onClearGlobalWeights={handleClearGlobalWeights}
        onGlobalWeightsEnabledChange={setIsGlobalWeightsEnabled}
        onGlobalWeightChange={handleGlobalWeightChange}
        isReverseParserModalOpen={isReverseParserModalOpen}
        setIsReverseParserModalOpen={setIsReverseParserModalOpen}
        onImportRawPrompt={handleImportRawPrompt}
        folderToDelete={folderToDelete}
        setFolderToDelete={setFolderToDelete}
        onConfirmDeleteFolder={() => {
          if (folderToDelete) {
            favs.deleteFolder(folderToDelete.id)
            if (activeFavoriteFolder === folderToDelete.id) {
              setActiveFavoriteFolder('all')
            }
          }
        }}
      />
      <div className="contents" inert={galleryPaused} data-gallery-paused={galleryPaused ? "" : undefined}>
      <StickyMiniControlPanel
        // Hidden while a control section's dropdown is open.
        isVisible={showStickyPanel && !promptOptionsOpen && !filtersOpen}
        addInput={addInput}
        setAddInput={setAddInput}
        isMergeMode={mergeMode.isMergeMode}
        isAiConvertMode={isAiConvertMode}
        onToggleAiConvertMode={toggleAiConvertMode}
        onToggleMergeMode={() => {
          if (mergeMode.isMergeMode && mergeMode.mergeModeType === 'merge') {
            mergeMode.disableMergeMode()
          } else {
            setIsAiConvertMode(false)
            mergeMode.enableMergeMode()
          }
        }}
      />
      </div>
      {/* Mounted with the mode off too: the release dialog's "Set up ComfyUI" opens it. */}
      <ComfyUIPanelHost />
      {comfyMode && <ComfyLiveSyncHost />}
      {mergeFooterMounted && <MergeStickyFooter
        isOpen={mergeMode.isMergeMode}
        selectedPosts={mergeMode.selectedPosts}
        mergedPrompt={mergeMode.mergedPrompt}
        mergedPromptSegments={mergeMode.mergedPromptSegments}
        onRemovePost={mergeMode.removePost}
        onClearAll={mergeMode.clearAll}
        onExit={handleToggleMergeMode}
        onCopy={(text) => copyToClipboard(text, 0, true)}
        onRemoveTag={mergeMode.excludeTag}
        mergeModeType={mergeMode.mergeModeType}
        onToggleMergeModeType={mergeMode.toggleVariationsMode}
        onRandomize={() => mergeMode.setRandomSelection(filteredPosts)}
        randomSettings={mergeMode.randomSettings}
        setRandomSettings={mergeMode.setRandomSettings}
        minSharedPosts={mergeMode.minSharedPosts}
        maxSharedPosts={mergeMode.maxSharedPosts}
        onMinSharedPostsChange={mergeMode.setMinSharedPosts}
        hiddenTagCount={mergeMode.hiddenByMinShared}
      />}
      <NaturalPromptStatus />
      {aiConvertFooterMounted && <AiConvertStickyFooter
        isOpen={isAiConvertMode}
        tags={aiConvertTags}
        image={aiConvertImage}
        meta={aiConvertMeta}
        onExit={() => setIsAiConvertMode(false)}
      />}
      {packModeIsPackMode && packFetcherActive && !packBriefOpen && (
        <PackSeedFetcher
          key={JSON.stringify(packSourceAnswers)}
          answers={packSourceAnswers}
          booruProvider={packSourceAnswers.booruProvider}
          onReady={handlePackSeedSearchReady}
        />
      )}
      {packEntryMounted && <PackEntryModal
        isOpen={packEntryOpen}
        initialPrompt={packMode.basePrompt || userPreferences.getLastPackBasePrompt()}
        startInPromptView={packEntryStartInPrompt}
        onChooseCard={handlePackEntryChooseCard}
        onSubmitPrompt={handleSubmitPackPrompt}
        onCancel={handlePackEntryCancel}
        searchCharacter={packSearchCharacter}
        searchTags={packSearchTags}
        onChooseSearch={handleStartFromSearch}
        onSubmitCharacters={handleStartFromCharacters}
        onSubmitCast={handleStartFromCast}
        provider={search.booruProvider}
        classic={packEntryClassic}
        onClassicChange={setPackEntryClassic}
      />}
      {packSourceMounted && <PackSourceModal
        open={packSourceShown}
        answers={packSourceAnswers}
        onApply={handleApplyPackSourceAnswers}
        onCancel={() => setPackSourceOpen(false)}
        currentSearchTags={search.searchTags}
        postCount={packSeedSnapshot?.postCount ?? 0}
        ratingBreakdown={packSeedSnapshot?.ratings}
      />}
      {packModeIsPackMode && packBuilderKind === 'classic' && packBuilderHidden && packMode.hasBase && (
        <PackStatusBar message={keptPackMessage(packUsesScenes ? packScenes.prompts.length : packMode.generatedPrompts.length)}>
          <Button variant="ghost" size="sm" onClick={handleDiscardKeptPack} className="h-9 pointer-coarse:h-11 flex-shrink-0 text-muted-foreground hover:text-foreground">
            {t("gallery.discard")}
          </Button>
          <Button size="sm" onClick={handleShowPackBuilder} className="h-9 pointer-coarse:h-11 flex-shrink-0 bg-mode-pack hover:bg-mode-pack/90 text-mode-pack-foreground">
            {t("gallery.openPack")}
          </Button>
        </PackStatusBar>
      )}
      {packBrief && (
        <PackBriefBuilder
          key={packBrief.key}
          start={packBrief.start}
          open={packBriefOpen}
          onNewPack={handleNewPackBrief}
          tagOverrides={tagOverrides}
          provider={search.booruProvider}
          initialRating={packSourceAnswers.ratingMode}
          onRatingChange={handlePackBriefRating}
          gallerySearch={search.searchTags}
          onExit={handleExitPackBrief}
          onOpenClassic={stableOpenClassicBuilder}
        />
      )}
      <PackReplaceDialog open={!!packReplaceCard} onOpenChange={(open) => { if (!open) setPackReplaceCard(null) }}>
        <PackReplaceContent>
          <PackReplaceHeader>
            <PackReplaceTitle>{BUILDER_SWITCH_TEXT.replaceTitle}</PackReplaceTitle>
            <PackReplaceDescription>{BUILDER_SWITCH_TEXT.replaceBody(packReplaceCard?.prompts ?? 0)}</PackReplaceDescription>
          </PackReplaceHeader>
          <PackReplaceFooter>
            <PackReplaceCancel>{BUILDER_SWITCH_TEXT.replaceKeep}</PackReplaceCancel>
            <PackReplaceAction onClick={handleConfirmPackReplace}>{BUILDER_SWITCH_TEXT.replaceStart}</PackReplaceAction>
          </PackReplaceFooter>
        </PackReplaceContent>
      </PackReplaceDialog>
      {/* The new builder's own hint while a card is picked for it. */}
      {packModeIsPackMode && packBuilderKind === 'brief' && packPickingCard && (
        <PackStatusBar message={BUILDER_SWITCH_TEXT.pickCard}>
          <Button variant="ghost" size="sm" onClick={handleCancelPickCard} className="h-9 pointer-coarse:h-11 flex-shrink-0 text-muted-foreground hover:text-foreground">
            {packBrief ? BUILDER_SWITCH_TEXT.backToPack : t('common.cancel')}
          </Button>
        </PackStatusBar>
      )}
      {packBuilderMounted && packBuilderKind === 'classic' && <PackBuilderStickyFooter
        onOpenNewBuilder={handleOpenNewBuilder}
        isOpen={packModeIsPackMode && !packBuilderHidden}
        onHide={handleHidePackBuilder}
        baseCard={packMode.baseCard}
        basePrompt={packMode.basePrompt}
        onEditBasePrompt={handleEditBasePrompt}
        hasMultipleCharacters={packMode.hasMultipleCharacters}
        hasSetupAnswers={packMode.hasBase}
        baseCharacters={packMode.baseCharacters}
        focusCharacter={packMode.focusCharacter}
        onSetFocusCharacter={packMode.setFocusCharacter}
        needsCharacterChoice={packMode.needsCharacterChoice}
        categoryStates={packMode.categoryStates}
        onSetCategoryState={packMode.setCategoryState}
        slotStateOf={packMode.slotStateOf}
        onSetSlotState={packMode.setSlotState}
        excludedBaseTags={packMode.excludedBaseTags}
        onToggleExcludedBaseTag={packMode.toggleExcludedBaseTag}
        onRestoreExcludedBaseTags={packMode.restoreExcludedBaseTags}
        axisSlotGroups={packMode.axisSlotGroups}
        axisSlotCounts={packMode.axisSlotCounts}
        axisMaxPerPrompt={packMode.axisMaxPerPrompt}
        tagOverrides={packMode.effectiveTagOverrides}
        baseClassified={packMode.baseClassified}
        lockedTags={packUsesScenes ? packScenes.pinnedTags : packMode.lockedTags}
        axisValues={packMode.axisValues}
        onAddAxisValue={packMode.addAxisValue}
        onRemoveAxisValue={handlePackRemoveAxisValue}
        onReseedAxis={handleReseedAxis}
        axisTagModes={packMode.axisTagModes}
        onSetAxisTagMode={packMode.setAxisTagMode}
        clothingFromLibrary={packMode.clothingFromLibrary}
        onSetClothingFromLibrary={packMode.setClothingFromLibrary}
        libraryOutfitCount={packMode.libraryOutfitCount}
        onSetAllAxisTagModes={packMode.setAllAxisTagModes}
        axisMinCounts={packMode.axisMinCounts}
        onSetAxisMinCount={packMode.setAxisMinCount}
        customBaseText={packMode.customBaseText}
        onCustomBaseTextChange={packMode.setCustomBaseText}
        isSeeding={packSeed.isSeeding}
        seedProgress={packSeed.seedProgress}
        loadedPostCount={packSeedSnapshot?.postCount ?? 0}
        postsFailed={!!packSeedSnapshot?.failed}
        onRetryPosts={handleRetryPackPosts}
        // No snapshot yet = the first page is still on its way, so more can load.
        canLoadMorePosts={packSeedSnapshot?.canLoadMore ?? true}
        onLoadMorePosts={handleLoadMorePacks}
        sourceAnswers={packSourceAnswers}
        onOpenSource={() => setPackSourceOpen(true)}
        varietyLevel={packMode.varietyLevel}
        onVarietyLevelChange={packMode.setVarietyLevel}
        minTotalTags={packMode.minTotalTags}
        onMinTotalTagsChange={packMode.setMinTotalTags}
        estimatedTagsPerPrompt={packMode.estimatedTagsPerPrompt}
        minSetTags={packMode.minSetTags}
        onSetMinSetTags={packMode.setMinSetTags}
        hiddenThinSets={packMode.hiddenThinSets}
        promptCount={packMode.promptCount}
        setPromptCount={packMode.setPromptCount}
        onRegenerate={handlePackRegenerate}
        onRerollPrompt={packUsesScenes ? packScenes.reroll : packMode.rerollPrompt}
        onClearBase={handleDiscardKeptPack}
        onChangeBase={handleChangePackBase}
        baseFromCharacter={packMode.baseFromCharacter}
        baseLook={packMode.baseLook}
        onSetBaseLook={packMode.setBaseLook}
        typicalLookAvailable={packMode.typicalLookAvailable}
        onExit={() => {
          packMode.disablePackMode()
          packMode.setBaseCard(null)
          packMode.setBasePrompt('')
          resetPackSeeding()
          setPackFetcherActive(false)
          setPackBuilderHidden(false)
          // The new builder is the one that opens next time.
          packClassicFromBriefRef.current = false
          setPackBuilderKind('brief')
        }}
        savedPostCount={packSeedSnapshot?.savedCount ?? 0}
        onClearSavedPosts={handleClearSavedPackPosts}
        prompts={packUsesScenes ? packScenes.prompts : packMode.generatedPrompts}
        naturalSourceOf={packUsesScenes ? packScenes.naturalSourceOf : packMode.naturalSourceOf}
        onCopyPrompt={async (prompt, text, format) => {
          const copied = await copyToClipboard(text, 0, true, undefined, format)
          if (copied) packMode.recordPromptCopied(prompt)
          return copied
        }}
        onCopyAll={(text, format) => copyToClipboard(text, 0, true, undefined, format)}
        onResetLearning={packMode.resetLearning}
        engine={packEngine}
        onSetEngine={packMode.setEngine}
        scenes={packScenes}
        sceneSettings={packMode.sceneSettings}
        onSceneSettingsChange={packMode.setSceneSettings}
        neverIncludeText={packMode.neverIncludeText}
        classicChips={packMode.classicChips}
        sceneIdeas={packMode.sceneIdeas}
        contentRating={packMode.contentRating}
        onNeverIncludeTextChange={packMode.setNeverIncludeText}
        cast={packSceneCast}
        onAddCastMember={packMode.addCastMember}
        onRemoveCastMember={packMode.removeCastMember}
        onSetCastRole={packMode.setCastRole}
        compositionSearch={packSourceIsCastSearch ? null : packCastSearch}
        castSourceQuery={packSourceIsCastSearch ? packSourceAnswers.searchTags : null}
        castSourceAuto={packSourceIsCastSearch && !!packSourceAnswers.fromCharacter}
        onUseCompositionSearch={handleUseCompositionSearch}
      />}
    </TooltipProvider>
  )
}
