"use client"

/**
 * Pack Mode's own post-fetching source for seeding axis pools, independent from useBooruSearch's
 * global search state: the pack's rating, solo-character and tag choices (pack-source-modal.tsx)
 * must not change what the main gallery shows, and the main search bar mid-session must not alter
 * what was already sampled.
 *
 * Fetches go through useInfinitePosts and are paced by the shared useScrollRateLimiter, like normal
 * browsing; posts metadata only, never image bytes. "Both" (questionable + explicit) runs two
 * useInfinitePosts instances and interleaves their pages, since multi-value `rating:a,b` isn't
 * verified on every provider.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { useInfinitePosts, isRandomOrderSafeProvider, type BooruPost } from "@/lib/api-client"
import type { BooruProvider } from "@/lib/booru/types"
import { useScrollRateLimiter } from "./use-scroll-rate-limiter"
import { useRandomPageOrder } from "./use-random-page-order"
import { sitePacer } from "@/lib/booru/request-pacer"
import type { PackRequestBudget } from "@/lib/pack/request-budget"
import { useToast } from "./use-toast"

export type PackRatingMode = "sfw" | "questionable" | "explicit" | "both"

/** Maps a Pack Setup rating choice to the rating: vocabulary useInfinitePosts understands. "both" fans out to two fetches. */
export function packRatingToFilters(mode: PackRatingMode): string[] {
  switch (mode) {
    case "sfw": return ["rating:general"]
    case "questionable": return ["rating:questionable"]
    case "explicit": return ["rating:explicit"]
    case "both": return ["rating:questionable", "rating:explicit"]
  }
}

export interface UsePackSeedSearchArgs {
  /** Raw tags to search (e.g. "mona (genshin impact)"), or "" for none. */
  searchTags: string
  ratingMode: PackRatingMode
  booruProvider: BooruProvider
}

export interface UsePackSeedSearchResult {
  allPosts: BooruPost[]
  isLoadingMore: boolean
  noMoreResults: boolean
  sessionCapReached: boolean
  scrollLimited: boolean
  loadMore: () => void
  /** The last page request failed (the booru refused or couldn't be reached). */
  failed: boolean
  /** Asks again for the pages that failed. */
  retry: () => void
}

function buildTags(searchTags: string): string {
  return searchTags.split(",").map((t) => t.trim()).filter(Boolean).join(", ")
}

/**
 * A feed's first page waits for the site's Pack pace. Feeds with the same query at the same moment
 * (an unused slot copies a running one) share one wait and one request: SWR dedupes them this long.
 */
const FIRST_PAGE_SHARE_MS = 15_000
const firstPageGrants = new Map<string, Promise<void>>()

function grantFirstPage(key: string, provider: BooruProvider, budget: PackRequestBudget | null, signal: AbortSignal): Promise<void> {
  const had = firstPageGrants.get(key)
  if (had) return had
  const grant = sitePacer(provider).acquire(signal).then(() => { budget?.record(1) })
  firstPageGrants.set(key, grant)
  grant.then(
    () => { setTimeout(() => { if (firstPageGrants.get(key) === grant) firstPageGrants.delete(key) }, FIRST_PAGE_SHARE_MS) },
    () => { if (firstPageGrants.get(key) === grant) firstPageGrants.delete(key) },
  )
  return grant
}

export interface SingleRatingFeedOptions {
  /** The pack's request budget: the feed's first page and its page-range requests count in it. */
  budget?: PackRequestBudget | null
}

/**
 * One rating's worth of paging state, scoped down from useBooruSearch's SWR shape. Order is
 * "random" on providers without tag-count or pagination limits (Gelbooru/Rule34) and "recent" on
 * strict ones (Danbooru/Aibooru/e621); on Danbooru/Aibooru the "recent" pages are visited in random
 * order (useRandomPageOrder) so the pool isn't just the newest uploads. The range is asked for with
 * the second page, so a search that never pages costs no count.
 *
 * `addPages(n)` asks for n more pages (they wait for the range on Danbooru/Aibooru). The caller
 * counts those pages in its budget; the feed counts its first page and the range requests.
 */
export function useSingleRatingFeed(tags: string, ratingFilter: string, provider: BooruProvider, seed: number, { budget = null }: SingleRatingFeedOptions = {}) {
  const isRandomSafe = isRandomOrderSafeProvider(provider)
  const order = isRandomSafe ? "random" : "recent"
  const resetKey = `${tags}-${ratingFilter}-${provider}-${isRandomSafe ? seed : ""}`

  // Pages asked for before the range is known wait for it (per query).
  const [pending, setPending] = useState<{ key: string; pages: number } | null>(null)
  const pendingNow = pending && pending.key === resetKey ? pending.pages : 0
  const [rangeWantedFor, setRangeWantedFor] = useState<string | null>(null)
  const { pageOrder, settled: rangeSettled } = useRandomPageOrder(tags, ratingFilter, provider, seed, { wanted: rangeWantedFor === resetKey, budget })

  // The first page goes once the pace allows it.
  const [grantedKey, setGrantedKey] = useState<string | null>(null)
  const budgetRef = useRef(budget)
  useEffect(() => { budgetRef.current = budget }, [budget])
  useEffect(() => {
    if (grantedKey === resetKey) return
    const controller = new AbortController()
    let alive = true
    const ask = () => {
      grantFirstPage(resetKey, provider, budgetRef.current, controller.signal).then(
        () => { if (alive) setGrantedKey(resetKey) },
        // A shared wait given up by the feed that started it: wait again.
        () => { if (alive) ask() },
      )
    }
    ask()
    return () => { alive = false; controller.abort() }
  }, [resetKey, provider, grantedKey])
  const paused = grantedKey !== resetKey

  // size/setSize must be SWR's own: a separate counter never made SWR fetch past page 1.
  const { data: pages, isValidating, size, setSize, error, mutate } = useInfinitePosts(
    tags,
    ratingFilter,
    order,
    isRandomSafe ? seed : undefined,
    provider,
    false,
    undefined,
    'off',
    pageOrder,
    paused,
  )

  // Reset pagination when the query changes (tags/rating/provider/seed).
  const resetKeyRef = useRef("")
  useEffect(() => {
    if (resetKeyRef.current !== resetKey) {
      resetKeyRef.current = resetKey
      void setSize(1)
    }
  }, [resetKey, setSize])

  // Pages that waited for the range go once it is known (or known not to come). They count as
  // loading until they arrive. Pages left from an earlier query are ignored (pendingNow).
  const appliedRef = useRef<typeof pending>(null)
  useEffect(() => {
    if (!pending || pending.key !== resetKey || !rangeSettled || appliedRef.current === pending) return
    appliedRef.current = pending
    void setSize((s) => s + pending.pages).finally(() => setPending((p) => (p === pending ? null : p)))
  }, [pending, resetKey, rangeSettled, setSize])

  const addPages = useCallback((n = 1) => {
    if (rangeSettled) { void setSize((s) => s + n); return }
    setRangeWantedFor(resetKey)
    setPending((p) => ({ key: resetKey, pages: (p && p.key === resetKey ? p.pages : 0) + n }))
  }, [rangeSettled, setSize, resetKey])

  const allPosts = useMemo(() => {
    if (!pages) return []
    const flat = pages.flat()
    const seen = new Set<number>()
    return flat.filter((post) => {
      if (!post || seen.has(post.id)) return false
      seen.add(post.id)
      return true
    })
  }, [pages])

  // Waiting for the pace or the range counts as loading.
  const isLoadingMore = paused || pendingNow > 0 || (isValidating && size > 0)
  const lastPage = pages && pages.length > 0 ? pages[pages.length - 1] : null
  // A random page order ends when every page in range has been fetched.
  const noMoreResults = !!pages && pages.length > 0 && (
    (lastPage !== null && lastPage.length === 0) || (!!pageOrder && pages.length >= pageOrder.length)
  )

  const failed = !!error && !isValidating
  const retry = useCallback(() => { void mutate() }, [mutate])

  // size counts pages asked for; this counts the ones that arrived.
  const loadedPages = pages?.length ?? 0

  return { allPosts, isLoadingMore, noMoreResults, size, loadedPages, addPages, failed, retry }
}

/**
 * Pack Mode's seeding source. Returns a SeedPagesSearchSlice-compatible object
 * (lib/booru/seed-pages.ts) so seedPages()/usePackSeed() work unchanged.
 *
 * Mount timing: there is no "enabled" flag and page 1 is fetched on mount (useSWRInfinite always
 * does). Don't call this until the Pack Setup modal is confirmed: mount the component that calls
 * it conditionally (PackSeedFetcher in prompt-gallery.tsx).
 */
export function usePackSeedSearch(args: UsePackSeedSearchArgs): UsePackSeedSearchResult {
  const { searchTags, ratingMode, booruProvider } = args
  const { toast } = useToast()
  const tags = buildTags(searchTags)
  const ratingFilters = packRatingToFilters(ratingMode)
  const isBoth = ratingFilters.length > 1

  const [randomSeed, setRandomSeed] = useState(() => Date.now())

  const feedA = useSingleRatingFeed(tags, ratingFilters[0], booruProvider, randomSeed)
  // Only matters in "both" mode; otherwise it gets feedA's exact key so SWR dedupes it
  // (useInfinitePosts's dedupingInterval) instead of firing a second request.
  const feedB = useSingleRatingFeed(tags, ratingFilters[1] ?? ratingFilters[0], booruProvider, randomSeed)

  // Must be stable: useScrollRateLimiter memoizes canLoadMore off them, and fresh arrows made
  // loadMore and the returned object change every render ("Maximum update depth exceeded" via
  // PackSeedFetcher's effect).
  const onSessionCapReached = useCallback(() => {
    toast({
      title: "Page limit reached",
      description: "You've loaded a lot of pages for this pack. Try adjusting the pack's search or rating to keep sampling.",
      variant: "default",
    })
  }, [toast])
  const onScrollLimited = useCallback(() => {
    toast({
      title: "Loading paused",
      description: "More posts will load in 5 seconds, to stay within the source's request limit.",
      variant: "default",
    })
  }, [toast])
  const rateLimiter = useScrollRateLimiter({ onSessionCapReached, onScrollLimited })

  // Reset the rate limiter's guards when the underlying query changes.
  const rateLimiterResetKeyRef = useRef("")
  const rateLimiterResetKey = `${tags}-${ratingMode}-${booruProvider}`
  useEffect(() => {
    if (rateLimiterResetKeyRef.current !== rateLimiterResetKey) {
      rateLimiterResetKeyRef.current = rateLimiterResetKey
      rateLimiter.reset()
      setRandomSeed(Date.now())
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rateLimiterResetKey])

  const loadMoreGuardRef = useRef(false)
  const isLoadingMore = feedA.isLoadingMore || feedB.isLoadingMore
  const isLoadingMoreRef = useRef(isLoadingMore)
  useEffect(() => { isLoadingMoreRef.current = isLoadingMore }, [isLoadingMore])
  useEffect(() => {
    if (isLoadingMore) loadMoreGuardRef.current = false
  }, [isLoadingMore])

  const loadMore = useCallback(() => {
    if (loadMoreGuardRef.current || isLoadingMoreRef.current) return
    // Both feeds share one cap/burst budget, checked against feedA's page count (they advance together).
    if (!rateLimiter.canLoadMore(feedA.size)) return

    loadMoreGuardRef.current = true
    feedA.addPages(1)
    if (isBoth) feedB.addPages(1)
  }, [rateLimiter.canLoadMore, feedA.size, feedA.addPages, feedB.addPages, isBoth])

  // Interleaved so "both" doesn't skew toward whichever rating loads first, and deduplicated so
  // repeats don't inflate frequencies: extractAxisValues ranks by frequency.
  const allPosts = useMemo(() => {
    const raw: BooruPost[] = []
    if (!isBoth) {
      raw.push(...feedA.allPosts)
    } else {
      const max = Math.max(feedA.allPosts.length, feedB.allPosts.length)
      for (let i = 0; i < max; i++) {
        if (feedA.allPosts[i]) raw.push(feedA.allPosts[i])
        if (feedB.allPosts[i]) raw.push(feedB.allPosts[i])
      }
    }
    const seen = new Set<number>()
    return raw.filter((post) => {
      if (!post || seen.has(post.id)) return false
      seen.add(post.id)
      return true
    })
  }, [feedA.allPosts, feedB.allPosts, isBoth])

  const noMoreResults = isBoth ? (feedA.noMoreResults && feedB.noMoreResults) : feedA.noMoreResults
  const failed = feedA.failed || (isBoth && feedB.failed)
  const retryA = feedA.retry
  const retryB = feedB.retry
  const retry = useCallback(() => {
    retryA()
    if (isBoth) retryB()
  }, [retryA, retryB, isBoth])

  // Memoized: callers put the result in an effect dep (PackSeedFetcher), and a fresh object each
  // render would loop ("Maximum update depth exceeded").
  return useMemo(() => ({
    allPosts,
    isLoadingMore,
    noMoreResults,
    sessionCapReached: rateLimiter.sessionCapReached,
    scrollLimited: rateLimiter.scrollLimited,
    loadMore,
    failed,
    retry,
  }), [allPosts, isLoadingMore, noMoreResults, rateLimiter.sessionCapReached, rateLimiter.scrollLimited, loadMore, failed, retry])
}
