"use client"

import { useMemo, useRef, useEffect } from "react"
import { useBooruPostsByIds, type FavoriteItem } from "@/hooks/use-booru-posts-by-ids"
import type { HistoryItem } from "@/lib/storage"
import type { BooruPost } from "@/lib/booru/types"
import { dedupeHistoryKeys } from "@/lib/history-order"
import { favKey } from "@/lib/favorites-logic"
import { canonicalProvider, migrateRetiredPost } from "@/lib/booru/retired-providers"

/**
 * Hydrates full `BooruPost[]` for copy-history entries, newest first. Entries with an embedded
 * `HistoryItem.post` snapshot render from localStorage with no network, so a copied prompt can't
 * fail to load. Snapshot-less (legacy or budget-dropped) entries are fetched through
 * `useBooruPostsByIds` (the Favorites cache) with a bounded auto-retry.
 */
export function useHistoryPosts(history: HistoryItem[]) {
  const snapshotPosts = useMemo<BooruPost[]>(
    () =>
      history
        .filter(item => item.post)
        // Trust the snapshot's own `_provider` over `item.provider`: older entries may carry a
        // wrong `item.provider` (the active tab at copy time). Retired providers (e6ai) migrate.
        .map(item => migrateRetiredPost({ ...(item.post as BooruPost), _provider: item.post!._provider || item.provider })),
    [history]
  )

  const needsFetch = useMemo<FavoriteItem[]>(
    () =>
      history
        .filter(item => !item.post)
        .map(item => ({ provider: canonicalProvider(item.provider) as FavoriteItem['provider'], id: item.postId })),
    [history]
  )

  const fetched = useBooruPostsByIds(needsFetch)

  // A fetch that settles short (rate limit / 5xx / network) is retried silently with backoff
  // before the UI reports "could not be loaded". The budget resets when the legacy set changes.
  const MAX_AUTO_RETRIES = 2
  const retryCountRef = useRef(0)
  useEffect(() => {
    retryCountRef.current = 0
  }, [needsFetch])
  useEffect(() => {
    if (needsFetch.length === 0) return
    if (fetched.isLoading || fetched.isValidating) return
    if (fetched.posts.length >= needsFetch.length && !fetched.error) return
    if (retryCountRef.current >= MAX_AUTO_RETRIES) return
    const attempt = retryCountRef.current
    retryCountRef.current += 1
    const delay = 1500 * Math.pow(2, attempt) // 1.5s, 3s
    const timer = setTimeout(() => { fetched.mutate() }, delay)
    return () => clearTimeout(timer)
  }, [needsFetch, fetched.isLoading, fetched.isValidating, fetched.posts.length, fetched.error, fetched.mutate])

  // History rows are not unique per post (copying a post twice adds two rows), but ResultsGrid
  // keys cards by `${_provider}-${id}`, so duplicates would warn and render a duplicated card.
  // Deduped keys keep the newest copy's position and are the display order.
  const dedupedKeys = useMemo(() => dedupeHistoryKeys(history), [history])

  const posts = useMemo<BooruPost[]>(() => {
    const byKey = new Map<string, BooruPost>()
    for (const p of snapshotPosts) {
      byKey.set(favKey(p._provider || '', p.id), p)
    }
    for (const p of fetched.posts) {
      byKey.set(favKey(p._provider || '', p.id), p)
    }
    return dedupedKeys
      .map(key => byKey.get(key))
      .filter((p): p is BooruPost => p !== undefined)
  }, [dedupedKeys, snapshotPosts, fetched.posts])

  return {
    data: posts.length,
    posts,
    // Unique posts after dedup: callers compare against this, not `history.length`.
    total: dedupedKeys.length,
    // Loading/validating/error cover only the network (legacy) subset.
    isLoading: fetched.isLoading,
    isValidating: fetched.isValidating,
    error: fetched.error,
    mutate: fetched.mutate,
    progress: fetched.progress,
  }
}
