"use client"

/**
 * Pack Mode seeding: when a base card is picked, the axis pools are sampled from more than the
 * pages the scroll happened to load. Uses lib/booru/seed-pages.ts, like Bulk Send, so the same
 * anti-abuse guards (scroll rate limiter, session page cap) apply.
 */
import { useCallback, useMemo, useRef, useState } from "react"
import type { BooruPost } from "@/lib/booru/types"
import { seedPages, type SeedPagesSearchSlice } from "@/lib/booru/seed-pages"

/** Target pool size for Pack Mode's axis sampling. */
export const PACK_SEED_TARGET_POSTS = 100

/** Fresh posts fetched per session for a source that already has a saved pool (lib/pack/pool-cache.ts). */
export const PACK_ENRICH_POSTS = 40

export interface UsePackSeedResult {
  isSeeding: boolean
  /** Posts loaded vs. the target, updated on every poll tick; null when not seeding. */
  seedProgress: { current: number; target: number } | null
  /**
   * Loads more pages (search.loadMore()) until `targetCount` posts or a stop condition
   * (noMoreResults/sessionCapReached/timeout); resolves with whatever was loaded, at once if the
   * target is already met. `getSearch` must be a getter returning the latest slice (e.g.
   * `() => searchRef.current`), so pages fetched while it runs are seen.
   */
  ensureSeeded: (
    getSearch: () => SeedPagesSearchSlice,
    targetCount?: number,
    /** Called with the posts loaded so far on every poll tick. */
    onPosts?: (posts: BooruPost[]) => void
  ) => Promise<BooruPost[]>
}

export function usePackSeed(): UsePackSeedResult {
  const [isSeeding, setIsSeeding] = useState(false)
  const [seedProgress, setSeedProgress] = useState<{ current: number; target: number } | null>(null)
  const runningRef = useRef(false)

  const ensureSeeded = useCallback(
    async (
      getSearch: () => SeedPagesSearchSlice,
      targetCount: number = PACK_SEED_TARGET_POSTS,
      onPosts?: (posts: BooruPost[]) => void
    ): Promise<BooruPost[]> => {
      if (getSearch().allPosts.length >= targetCount) return getSearch().allPosts
      if (runningRef.current) return getSearch().allPosts
      runningRef.current = true
      setIsSeeding(true)
      setSeedProgress({ current: getSearch().allPosts.length, target: targetCount })
      try {
        return await seedPages(getSearch, (posts) => {
          setSeedProgress({ current: posts.length, target: targetCount })
          onPosts?.(posts)
          return posts.length >= targetCount
        })
      } finally {
        runningRef.current = false
        setIsSeeding(false)
        setSeedProgress(null)
      }
    },
    []
  )

  // Memoized: a fresh object each render re-fires PackSeedFetcher's effect via handlePackSeedSearchReady
  // -> setPackSeedSnapshot -> re-render, looping.
  return useMemo(
    () => ({ isSeeding, seedProgress, ensureSeeded }),
    [isSeeding, seedProgress, ensureSeeded]
  )
}
