import { useState, useEffect, useMemo, useRef, useCallback } from "react"
import { useInfinitePosts, BooruProvider, BooruPost } from "@/lib/api-client"
import type { ScoreTier } from "@/lib/api-client"
import { userPreferences, STORAGE_KEYS, DEFAULT_MINIMUM_TAG_COUNT } from "@/lib/storage"
import { usePersistentState } from "@/hooks/use-persistent-state"
import { initialShuffleSeed, readTagsFromUrl } from "@/lib/booru/posts-prefetch"
import {
  trackLoadMore,
  trackRefresh,
  trackProviderChange,
  trackUrlSyncLoop,
  track,
} from '@/lib/analytics'
import { useToast } from "@/hooks/use-toast"
import { useScrollRateLimiter, MAX_SESSION_PAGE_LOADS } from "@/hooks/use-scroll-rate-limiter"

// History watchdog + circuit breaker for the ?tags= URL sync: an iOS Safari
// session once flapped the URL ~1,200 times with an unidentified writer.
// Wraps pushState/replaceState once per page (module scope survives remounts,
// and runs before Next.js patches history, so Next's writes pass through too).
// Nothing is blocked; past URL_SYNC_MAX_WRITES in URL_SYNC_WINDOW_MS our own
// URL sync stops and the recent writes (with stack frames) are reported once.
const URL_SYNC_MAX_WRITES = 20
const URL_SYNC_WINDOW_MS = 10_000

type HistoryWrite = { at: number; method: string; url: string; nextInternal: boolean; stack: string }
const historyWatchdog = { installed: false, writes: [] as HistoryWrite[], tripped: false }

function installHistoryWatchdog() {
  if (typeof window === 'undefined' || historyWatchdog.installed) return
  historyWatchdog.installed = true
  for (const method of ['pushState', 'replaceState'] as const) {
    const original = window.history[method].bind(window.history)
    window.history[method] = function (data: unknown, unused: string, url?: string | URL | null) {
      try {
        const now = Date.now()
        const w = historyWatchdog
        w.writes = w.writes.filter(x => now - x.at < URL_SYNC_WINDOW_MS)
        w.writes.push({
          at: now,
          method,
          url: String(url ?? '').replace(window.location.origin, ''),
          nextInternal: !!(data as { __NA?: boolean } | null)?.__NA,
          stack: (new Error().stack ?? '').split('\n').slice(2, 5).map(s => s.trim()).join(' | ').slice(0, 300),
        })
        if (!w.tripped && w.writes.length > URL_SYNC_MAX_WRITES) {
          w.tripped = true
          trackUrlSyncLoop({
            writes: w.writes.length,
            windowMs: URL_SYNC_WINDOW_MS,
            recentWrites: w.writes.slice(-8).map(({ at: _at, ...rest }) => rest),
          })
        }
      } catch {
        /* diagnostics must never break navigation */
      }
      return original(data, unused, url)
    }
  }
}
installHistoryWatchdog()

function shallowEqual(objA: any, objB: any): boolean {
  if (Object.is(objA, objB)) return true;
  if (typeof objA !== 'object' || objA === null || typeof objB !== 'object' || objB === null) return false;
  const keysA = Object.keys(objA);
  const keysB = Object.keys(objB);
  if (keysA.length !== keysB.length) return false;
  for (let i = 0; i < keysA.length; i++) {
    const key = keysA[i];
    if (!Object.prototype.hasOwnProperty.call(objB, key) || !Object.is(objA[key], objB[key])) {
      return false;
    }
  }
  return true;
}

/**
 * True when a search failed because the provider itself is unreachable: a
 * CORS/network failure or an HTML challenge page (no status), a 5xx, or a 403
 * from a Cloudflare challenge. Deliberate API errors (bad query, 429) are not.
 */
export function isProviderDownError(error: unknown): boolean {
  if (!error) return false
  const status = (error as { status?: unknown }).status
  return typeof status !== 'number' || status >= 500 || status === 403
}

// Consecutive all-duplicate pages tolerated before the pool counts as exhausted.
const MAX_CONSECUTIVE_DUPLICATE_PAGES = 3

export function useBooruSearch() {
  const [searchTags, setSearchTagsState] = useState(readTagsFromUrl)

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const tagsFromUrl = new URLSearchParams(window.location.search).get('tags')

      if (tagsFromUrl) {
        userPreferences.setSearchTags(tagsFromUrl)
      } else {
        const saved = userPreferences.getSearchTags()
        if (saved) {
          setSearchTagsState(saved)
        }
      }
    }
  }, [])

  const setSearchTags = useCallback((value: string | ((prev: string) => string)) => {
    setSearchTagsState(prev => {
      const newValue = typeof value === 'function' ? value(prev) : value
      userPreferences.setSearchTags(newValue)
      return newValue
    })
  }, [])
  // Seeded from the URL too: starting at "" made the URL sync strip ?tags= on
  // mount, put it back 500ms later, and fetch an unfiltered page in between.
  const [debouncedSearchTags, setDebouncedSearchTags] = useState(readTagsFromUrl)

  const [ratingFilter, setRatingFilter] = usePersistentState(
    "rating:general",
    userPreferences.getRatingFilter,
    userPreferences.setRatingFilter,
    "ratingFilter",
    STORAGE_KEYS.RATING_FILTER
  )

  const [isShuffle, setIsShuffle] = usePersistentState(
    false,
    userPreferences.getIsShuffle,
    userPreferences.setIsShuffle,
    "isShuffle",
    STORAGE_KEYS.IS_SHUFFLE
  )
  const order = isShuffle ? "random" : "recent"

  const [booruProvider, setBooruProvider] = usePersistentState<BooruProvider>(
    "danbooru",
    userPreferences.getBooruProvider,
    userPreferences.setBooruProvider,
    "booruProvider",
    STORAGE_KEYS.BOORU_PROVIDER
  )

  const [hasPromptFilter, _setHasPromptFilter] = usePersistentState(
    false,
    userPreferences.getHasPromptFilter,
    userPreferences.setHasPromptFilter,
    "hasPromptFilter",
    STORAGE_KEYS.HAS_PROMPT_FILTER
  )

  const [removeLoRaTags, setRemoveLoRaTags] = usePersistentState(
    false,
    userPreferences.getRemoveLoRaTags,
    userPreferences.setRemoveLoRaTags,
    "removeLoRaTags",
    STORAGE_KEYS.REMOVE_LORA_TAGS
  )

  const [removeQualityTags, setRemoveQualityTags] = usePersistentState(
    false,
    userPreferences.getRemoveQualityTags,
    userPreferences.setRemoveQualityTags,
    "removeQualityTags",
    STORAGE_KEYS.REMOVE_QUALITY_TAGS
  )

  // Rule34 and e621 tags in Danbooru's spelling, on unless turned off.
  const [danbooruSpelling, setDanbooruSpelling] = usePersistentState(
    true,
    userPreferences.getDanbooruSpelling,
    userPreferences.setDanbooruSpelling,
    "danbooruSpelling",
    STORAGE_KEYS.DANBOORU_SPELLING
  )

  const [tagCountFilter, _setTagCountFilter] = usePersistentState(
    DEFAULT_MINIMUM_TAG_COUNT,
    userPreferences.getMinimumTagCount,
    userPreferences.setMinimumTagCount,
    "minTagCount",
    STORAGE_KEYS.MINIMUM_TAG_COUNT
  )

  const [scoreTier, _setScoreTier] = usePersistentState<ScoreTier>(
    "off",
    userPreferences.getScoreTier,
    userPreferences.setScoreTier,
    "scoreTier",
    STORAGE_KEYS.SCORE_TIER
  )

  const [characterCountFilter, _setCharacterCountFilter] = usePersistentState(
    "0",
    userPreferences.getMinimumCharacterCount,
    userPreferences.setMinimumCharacterCount,
    "minCharacterCount",
    STORAGE_KEYS.MINIMUM_CHARACTER_COUNT
  )

  const userInteractionRef = useRef(false)

  const setTagCountFilter = useCallback((value: string | ((prev: string) => string)) => {
    userInteractionRef.current = true
    _setTagCountFilter(value)
  }, [_setTagCountFilter])

  const setScoreTier = useCallback((value: ScoreTier | ((prev: ScoreTier) => ScoreTier)) => {
    userInteractionRef.current = true
    _setScoreTier(value)
  }, [_setScoreTier])

  const setCharacterCountFilter = useCallback((value: string | ((prev: string) => string)) => {
    userInteractionRef.current = true
    _setCharacterCountFilter(value)
  }, [_setCharacterCountFilter])

  // Start from the stored values, not the defaults: a key that changes right
  // after mount fetched page 1 twice (see page1Chain in lib/api-client.ts) and
  // missed the first-page prefetch.
  const [appliedTagCountFilter, setAppliedTagCountFilter] = useState(tagCountFilter)
  const [appliedScoreTier, setAppliedScoreTier] = useState<ScoreTier>(scoreTier)
  const [appliedCharacterCountFilter, setAppliedCharacterCountFilter] = useState(characterCountFilter)
  const [isClient, setIsClient] = useState(false)

  // Follow the persisted filters until the user changes one.
  useEffect(() => {
    if (!userInteractionRef.current) {
      setAppliedTagCountFilter(tagCountFilter)
      setAppliedScoreTier(scoreTier)
      setAppliedCharacterCountFilter(characterCountFilter)
    }
  }, [tagCountFilter, scoreTier, characterCountFilter])

  const [loadMoreError, setLoadMoreError] = useState(false)
  const [noMoreResults, setNoMoreResults] = useState(false)
  const [lastLoadAttempt, setLastLoadAttempt] = useState(0)
  // Final seed on the first render (shared with the first-page prefetch): a
  // seed set in a mount effect changed the key and fetched page 1 twice.
  const [randomSeed, setRandomSeed] = useState(initialShuffleSeed)
  // New seed whenever Shuffle turns on (toggle, or a restore from another tab),
  // adjusted during render so the old key is never fetched.
  const [seededShuffle, setSeededShuffle] = useState(isShuffle)
  if (seededShuffle !== isShuffle) {
    setSeededShuffle(isShuffle)
    if (isShuffle) setRandomSeed(Date.now())
  }
  const loadMoreGuardRef = useRef(false)
  const [circuitOpen, setCircuitOpen] = useState(false)

  // Consecutive pages that added zero new posts. One such page is not an end
  // signal (pagination drift on order:recent, overlapping samples on
  // order:random); only a sustained streak means the pool is exhausted.
  const duplicatePagesRef = useRef(0)
  // Auto-advance across a duplicate-only page: the list didn't grow, so the
  // IntersectionObserver trigger won't re-arm on its own.
  const autoAdvanceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  // The rating in effect before it was forced to 'all' for Rule34
  const forcedRule34RatingRef = useRef<string | null>(null)

  const { toast } = useToast()

  // Client-side guard for every provider (direct-fetch providers never reach
  // our server limiters); shared with Pack Mode's seeding fetch.
  const rateLimiter = useScrollRateLimiter({
    onSessionCapReached: () => {
      toast({
        title: "Page limit reached",
        description: `You've loaded ${MAX_SESSION_PAGE_LOADS} pages for this search. Try a new search or filter to keep browsing.`,
        variant: "default",
      })
    },
    onScrollLimited: () => {
      toast({
        title: "Loading paused",
        description: "More posts will load in 5 seconds, to stay within the source's request limit.",
        variant: "default",
      })
    },
  })

  useEffect(() => {
    setIsClient(true)
  }, [])

  // Aibooru turns the prompt filter on; Rule34 forces rating 'all' and the
  // previous rating comes back when leaving it.
  useEffect(() => {
    _setHasPromptFilter(booruProvider === 'aibooru')

    if (booruProvider === 'rule34') {
      if (ratingFilter === 'rating:general') {
        forcedRule34RatingRef.current = 'rating:general'
        setRatingFilter('all')
      }
    } else if (forcedRule34RatingRef.current) {
      setRatingFilter(forcedRule34RatingRef.current)
      forcedRule34RatingRef.current = null
    }
    // Only on provider switches: with ratingFilter as a dep this would fight
    // the user's own rating changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [booruProvider])

  const {
    data: pages,
    error,
    isLoading,
    isValidating,
    size,
    setSize,
    mutate,
  } = useInfinitePosts(debouncedSearchTags, ratingFilter, order, randomSeed, booruProvider, hasPromptFilter, appliedTagCountFilter, appliedScoreTier)

  // Danbooru is fetched straight from the browser: if it is down or behind a
  // Cloudflare challenge before any post has loaded, move the user to Gelbooru.
  // Deliberate Danbooru errors (too many tags, rate limits) are not affected.
  const switchedFromDanbooruRef = useRef(false)
  useEffect(() => {
    if (!error || booruProvider !== 'danbooru' || switchedFromDanbooruRef.current) return
    if (pages?.some(page => page.length > 0)) return
    if (!isProviderDownError(error)) return
    const status = (error as { status?: unknown }).status
    switchedFromDanbooruRef.current = true
    setBooruProvider('gelbooru')
    track('provider_auto_switched', { from: 'danbooru', to: 'gelbooru', status: typeof status === 'number' ? status : null })
    toast({
      title: "Switched to Gelbooru",
      description: "Danbooru isn't responding right now. You can switch back from the source menu next to the search bar.",
    })
  }, [error, booruProvider, pages, setBooruProvider, toast])

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearchTags(searchTags)
    }, 500)
    return () => clearTimeout(timer)
  }, [searchTags])

  // Mirror the debounced search into ?tags= with replaceState (no history
  // entry, no router navigation).
  useEffect(() => {
    if (typeof window === 'undefined') return
    // Something is fighting over the URL (see installHistoryWatchdog): stop
    // syncing for this page load; only the shareable URL goes stale.
    if (historyWatchdog.tripped) return
    const url = new URL(window.location.href)
    const trimmed = debouncedSearchTags.trim()
    const current = url.searchParams.get('tags') ?? ''
    if (trimmed === current) return
    if (trimmed) {
      url.searchParams.set('tags', trimmed)
    } else {
      url.searchParams.delete('tags')
    }
    window.history.replaceState(window.history.state, '', url.toString())
  }, [debouncedSearchTags])

  const resetPagination = useCallback(() => {
    setSize(1)
    setNoMoreResults(false)
    setLoadMoreError(false)
    setLastLoadAttempt(0)
    setCircuitOpen(false)
    loadMoreGuardRef.current = false
    duplicatePagesRef.current = 0
    if (autoAdvanceTimerRef.current) {
      clearTimeout(autoAdvanceTimerRef.current)
      autoAdvanceTimerRef.current = null
    }
  }, [setSize])

  useEffect(() => {
    resetPagination()
    rateLimiter.reset()
    // rateLimiter.reset is stable. appliedCharacterCountFilter is a client-side
    // filter that never reaches the fetch, so it must not drop loaded pages.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [booruProvider, order, ratingFilter, debouncedSearchTags, appliedTagCountFilter, appliedScoreTier, resetPagination])

  const stablePostsRef = useRef<BooruPost[]>([])
  const lastSearchKeyRef = useRef<string>('')

  // Fetch inputs only; client-side filters are applied downstream.
  const currentSearchKey = `${booruProvider}-${debouncedSearchTags}-${ratingFilter}-${order}-${randomSeed}-${appliedTagCountFilter}-${appliedScoreTier}`

  // Deduped posts in first-seen order; the array identity only changes when
  // a post is added or one of its fields changed.
  const allPosts = useMemo(() => {
    if (!pages) return []

    if (currentSearchKey !== lastSearchKeyRef.current) {
      stablePostsRef.current = []
      lastSearchKeyRef.current = currentSearchKey
    }

    const flatPosts = pages.flat()
    const newStablePosts = [...stablePostsRef.current]
    const idToIndex = new Map<number, number>()
    newStablePosts.forEach((post, index) => {
      idToIndex.set(post.id, index)
    })

    let hasChanges = false

    for (const post of flatPosts) {
      const index = idToIndex.get(post.id)
      if (index !== undefined) {
        if (!shallowEqual(newStablePosts[index], post)) {
          newStablePosts[index] = post
          hasChanges = true
        }
      } else {
        newStablePosts.push(post)
        idToIndex.set(post.id, newStablePosts.length - 1)
        hasChanges = true
      }
    }

    if (hasChanges || stablePostsRef.current.length === 0) {
      stablePostsRef.current = newStablePosts
    }

    return stablePostsRef.current
  }, [pages, currentSearchKey])

  const isLoadingMore = isValidating && size > 0
  // Read through a ref so loadMore stays stable (the IntersectionObserver in
  // InfiniteScrollTrigger would otherwise be recreated on every loading change).
  const isLoadingMoreRef = useRef(isLoadingMore)
  useEffect(() => { isLoadingMoreRef.current = isLoadingMore }, [isLoadingMore])

  const isEmpty = !isLoading && pages?.[0]?.length === 0
  const lastPageFromAPI = pages && pages.length > 0 ? pages[pages.length - 1] : null
  const isReachingEnd = isEmpty || (lastPageFromAPI !== null && lastPageFromAPI.length === 0)

  const loadMore = useCallback(() => {
    // Synchronous guard against re-entry from stale closures (e.g. an observer
    // callback firing after a loadMore was already committed this tick).
    if (loadMoreGuardRef.current) {
      return
    }

    if (isLoadingMoreRef.current) {
      return
    }

    // Enforces the session cap and burst window (toasting when one trips) and
    // registers this load when it returns true.
    if (!rateLimiter.canLoadMore(size)) {
      return
    }

    loadMoreGuardRef.current = true
    setLoadMoreError(false)

    // Lets the effect below detect a page that brought only duplicates.
    setLastLoadAttempt(allPosts.length)

    const nextSize = size + 1
    setSize(nextSize)
    trackLoadMore({ order, nextPage: nextSize, currentCount: allPosts.length })
  }, [size, order, setSize, allPosts.length, rateLimiter])

  // Lets the auto-advance timer call the latest loadMore without a stale closure.
  const loadMoreRef = useRef(loadMore)
  useEffect(() => { loadMoreRef.current = loadMore }, [loadMore])

  useEffect(() => {
    return () => {
      if (autoAdvanceTimerRef.current) clearTimeout(autoAdvanceTimerRef.current)
    }
  }, [])

  // SWR started validating, so the load was accepted
  useEffect(() => {
    if (isLoadingMore) {
      loadMoreGuardRef.current = false
    }
  }, [isLoadingMore])

  const refresh = useCallback(() => {
    if (order === 'random' || /order:random|random:\d+/i.test(searchTags)) {
      setRandomSeed(Date.now())
    }
    mutate(undefined, { revalidate: true })
    trackRefresh(order)
  }, [order, searchTags, mutate])

  const toggleShuffle = useCallback(() => {
    setIsShuffle(prev => !prev)
    setSize(1)
  }, [setIsShuffle, setSize])

  // search_executed is tracked by search-bar.tsx.
  const handleSearch = useCallback((e?: React.FormEvent) => {
    e?.preventDefault()
    resetPagination()
  }, [resetPagination])

  const clearSearch = useCallback(() => {
    setSearchTags("")
    setSize(1)
  }, [setSize])

  // Decide end-of-results / error after a loadMore
  useEffect(() => {
    let timeoutId: NodeJS.Timeout | undefined;

    // Only judge once the requested page is stored (pages.length >= size).
    // Right after setSize(size+1) there is a render where isValidating is not
    // yet true and allPosts hasn't grown, which looked like "no more results"
    // and halted pagination (most visible on e621). Errors bypass the gate: a
    // failed fetch never grows `pages`.
    const requestedPageFetched = !!pages && pages.length >= size

    if (lastLoadAttempt > 0 && !isLoadingMore && (error || requestedPageFetched)) {
      const currentDedupedCount = allPosts.length

      if (error) {
        setLoadMoreError(true)
        setNoMoreResults(false)

        const status = (error as any)?.status
        const serverErrorMessage = (error as any)?.info?.error || ''
        const isCircuitOpen = status === 429 && serverErrorMessage.includes('saturated')
        const isRateLimit = status === 429 && !isCircuitOpen

        if (isCircuitOpen) {
          setCircuitOpen(true)
          // Server circuit timeout is 60s; recover with a margin
          timeoutId = setTimeout(() => setCircuitOpen(false), 65_000)
        }

        toast({
          title: isCircuitOpen
            ? "Danbooru Saturated"
            : isRateLimit
            ? "Service Temporarily Busy"
            : "Error Loading More Posts",
          description: isCircuitOpen
            ? "Danbooru is saturated. Requests are paused for 60 seconds to avoid a block."
            : isRateLimit
            ? "The image provider is limiting requests right now. Please wait a moment before loading more."
            : "There was an error loading more posts. Click 'Retry' to try again.",
          variant: isCircuitOpen || isRateLimit ? "default" : "destructive",
        })
        setLastLoadAttempt(0)
      } else if (isReachingEnd) {
        // The API returned an empty page: genuinely nothing left.
        setNoMoreResults(true)
        setLoadMoreError(false)
        setLastLoadAttempt(0)
        duplicatePagesRef.current = 0
      } else if (currentDedupedCount === lastLoadAttempt) {
        // Page added zero new posts: count the streak instead of ending.
        duplicatePagesRef.current += 1
        setLastLoadAttempt(0)

        if (duplicatePagesRef.current >= MAX_CONSECUTIVE_DUPLICATE_PAGES) {
          setNoMoreResults(true)
          setLoadMoreError(false)
          duplicatePagesRef.current = 0
        } else {
          // Nudge to the next page; if the rate limiter refuses, the
          // "Load More" button stays for a manual retry.
          setNoMoreResults(false)
          setLoadMoreError(false)
          if (autoAdvanceTimerRef.current) clearTimeout(autoAdvanceTimerRef.current)
          autoAdvanceTimerRef.current = setTimeout(() => {
            autoAdvanceTimerRef.current = null
            loadMoreRef.current()
          }, 150)
        }
      } else if (currentDedupedCount > lastLoadAttempt) {
        duplicatePagesRef.current = 0
        setNoMoreResults(false)
        setLoadMoreError(false)
        setLastLoadAttempt(0)
        setCircuitOpen(false)
      }
    }

    return () => {
      if (timeoutId) clearTimeout(timeoutId)
    }
  }, [allPosts.length, isLoadingMore, lastLoadAttempt, isReachingEnd, error, toast, pages, size])

  return {
    searchTags, setSearchTags,
    debouncedSearchTags,
    ratingFilter, setRatingFilter,
    isShuffle, toggleShuffle,
    order,
    booruProvider, setBooruProvider,
    hasPromptFilter,
    removeLoRaTags, setRemoveLoRaTags,
    removeQualityTags, setRemoveQualityTags,
    danbooruSpelling, setDanbooruSpelling,
    tagCountFilter, setTagCountFilter,
    appliedTagCountFilter, setAppliedTagCountFilter,
    scoreTier, setScoreTier,
    appliedScoreTier, setAppliedScoreTier,
    characterCountFilter, setCharacterCountFilter,
    appliedCharacterCountFilter, setAppliedCharacterCountFilter,
    isClient,

    pages,
    allPosts,
    error,
    isLoading,
    isLoadingMore,
    isValidating,
    isEmpty,
    noMoreResults,
    loadMoreError,
    circuitOpen,
    scrollLimited: rateLimiter.scrollLimited,
    sessionCapReached: rateLimiter.sessionCapReached,

    loadMore,
    refresh,
    handleSearch,
    clearSearch,

    trackProviderChange,
  }
}
