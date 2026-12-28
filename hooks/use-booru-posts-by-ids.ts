"use client"

import useSWR, { mutate, useSWRConfig } from "swr"
import { useState, useEffect, useRef, startTransition } from "react"
import { useApiStatus } from "@/hooks/use-api-status"
import type { BooruPost } from "@/lib/booru/types"
import { PROVIDER_URLS, USER_AGENT } from "@/lib/constants"
import { createClient } from "@/lib/supabase/client"
import { apiUrl, buildDanbooruIdsUrl } from "@/lib/booru/urls"
import { transformAibooruPost, transformDanbooruPost, transformE621Posts } from "@/lib/booru/post-transformers"
import { E621_POSTS_MODE } from "@/lib/booru/e621-format"
import { addFavoritesBreadcrumb, setFavoritesContext } from "@/lib/error-context"
import { favKey } from "@/lib/favorites-logic"
import {
  type FavoriteItem,
  type CachedPostRow,
  getFavoritesCacheKey,
  getCachedFavorites,
  setCachedFavorites,
  getMergedCachedFavorites,
  cachedRowToBooruPost,
  persistToCache,
} from "@/lib/favorites/cache"
import { type CacheLookup, groupByProvider, planCacheLookups, runCacheLookups } from "@/lib/favorites/cache-lookup"

export type { FavoriteItem }

const AIBOORU_ONLY_FIELDS =
  "id,file_url,large_file_url,preview_file_url,tag_string,tag_string_artist,tag_string_character,tag_string_copyright,rating,score,ai_metadata,image_width,image_height"

interface FetchPlan {
  /** Ids per request. Direct providers: one `id:a,b,c` search per batch. */
  batchSize: number
  /** Pause between a provider's consecutive batches. */
  delayMs: number
  /** true → browser calls the provider directly (its own IP/quota). */
  direct: boolean
  url: (ids: number[]) => string
  parse: (data: unknown) => BooruPost[]
}

const parseWorkerPosts = (data: unknown): BooruPost[] => (Array.isArray(data) ? data : [])

/**
 * How each provider's posts are hydrated by id. Danbooru/Aibooru/e621/Floofgens
 * go direct from the browser, 100 ids per request (Danbooru-family max 200,
 * e621 320), ~1 req/s per origin. Gelbooru and Rule34 need our Worker (API
 * keys, Referer, tag categories); Gelbooru costs one upstream call per id, so
 * its batches stay small.
 */
const e621FamilyPlan = (provider: 'e621' | 'floofgens', baseUrl: string): FetchPlan => ({
  batchSize: 100,
  delayMs: 1000,
  direct: true,
  url: (ids) => `${baseUrl}/posts.json?${new URLSearchParams({
    limit: String(ids.length),
    tags: `id:${ids.join(',')}`,
    mode: E621_POSTS_MODE,
    _client: USER_AGENT,
  })}`,
  parse: (data) => transformE621Posts(data, provider),
})

const FETCH_PLANS: Record<string, FetchPlan> = {
  danbooru: {
    batchSize: 100,
    delayMs: 1100,
    direct: true,
    url: buildDanbooruIdsUrl,
    parse: (data) => (Array.isArray(data) ? data.filter(p => p && p.id).map(transformDanbooruPost) : []),
  },
  aibooru: {
    batchSize: 100,
    delayMs: 1100,
    direct: true,
    url: (ids) => `${PROVIDER_URLS.AIBOORU}/posts.json?${new URLSearchParams({
      limit: String(ids.length),
      only: AIBOORU_ONLY_FIELDS,
      tags: `id:${ids.join(',')}`,
    })}`,
    parse: (data) => (Array.isArray(data)
      ? data.filter(p => p && p.id).map(p => ({ ...transformAibooruPost(p), _provider: 'aibooru' as const }))
      : []),
  },
  e621: e621FamilyPlan('e621', PROVIDER_URLS.E621),
  floofgens: e621FamilyPlan('floofgens', PROVIDER_URLS.FLOOFGENS),
  gelbooru: { batchSize: 20, delayMs: 8000, direct: false, url: () => '', parse: parseWorkerPosts },
  rule34: { batchSize: 100, delayMs: 0, direct: false, url: () => '', parse: parseWorkerPosts },
}

/**
 * Sorts posts into the requested order. Always stamps `_provider` from the
 * requested item, not from what the API or cache stored: downstream key
 * comparisons (folder filter, mismatch detection) rely on the canonical value.
 */
const getSortedPosts = (favs: FavoriteItem[], acc: Map<string, BooruPost>): BooruPost[] =>
  favs
    .map(f => {
      const post = acc.get(favKey(f.provider, f.id))
      if (!post) return undefined
      return post._provider === f.provider
        ? post
        : { ...post, _provider: f.provider as BooruPost['_provider'] }
    })
    .filter((p): p is BooruPost => p !== undefined)

/**
 * Fetches booru posts by (provider, id) pairs, mixed providers allowed. Generic
 * post hydration: favorites and use-history-posts both use it.
 *
 * Cache layers per post: SWR memory → localStorage exact match → localStorage
 * merged entries → Supabase `booru_posts_cache` → booru API (batched per
 * FETCH_PLANS). A circuit breaker pauses fetching for 30s after 3 consecutive 429s.
 */
export function useBooruPostsByIds(favorites: FavoriteItem[]) {
  const shouldFetch = favorites.length > 0
  const cacheKey = getFavoritesCacheKey(favorites)
  const { reportError } = useApiStatus()
  const { cache: swrCache } = useSWRConfig()
  const [progress, setProgress] = useState({ loaded: 0, total: favorites.length })

  useEffect(() => {
    setProgress(prev => ({ ...prev, total: favorites.length }))
  }, [favorites.length])

  // fallbackData is computed synchronously (read-only, no mutate() during
  // render: React Error #185), and cachedPostsRef is seeded so the fetcher
  // skips posts that are already loaded.
  const cachedPostsRef = useRef<Map<string, BooruPost>>(new Map())
  const rateLimitCooldownUntilRef = useRef<number>(0)

  const seedCache = (posts: BooruPost[]) =>
    posts.forEach(p => cachedPostsRef.current.set(favKey(p._provider || '', p.id), p))

  let fallbackData: BooruPost[] | undefined
  if (cacheKey) {
    // SWR's global cache first: it holds toggleFavorite's optimistic mutations.
    const swrCachedPosts = swrCache.get(cacheKey)?.data as BooruPost[] | undefined

    if (swrCachedPosts && swrCachedPosts.length > 0) {
      seedCache(swrCachedPosts)
      fallbackData = swrCachedPosts
    } else {
      const exactCached = getCachedFavorites(cacheKey)
      if (exactCached && exactCached.length > 0) {
        seedCache(exactCached)
        fallbackData = exactCached
      } else {
        seedCache(getMergedCachedFavorites(favorites))
        // Keep the memory cache across key changes so the grid never drops to 0
        fallbackData = getSortedPosts(favorites, cachedPostsRef.current)
      }
    }
  } else {
    cachedPostsRef.current = new Map()
  }

  const { data, error, isLoading, isValidating, mutate: boundMutate } = useSWR<BooruPost[]>(
    cacheKey,
    async (key: string, { signal }: { signal?: AbortSignal } = {}) => {
      if (!shouldFetch) return []

      const startTime = Date.now()
      const accumulated = new Map(cachedPostsRef.current)
      const isMissing = (f: FavoriteItem) => !accumulated.has(favKey(f.provider, f.id))
      let toFetch = favorites.filter(isMissing)
      let loadedCount = favorites.length - toFetch.length

      setFavoritesContext({ count: favorites.length })
      addFavoritesBreadcrumb('favorites load start', {
        total: favorites.length,
        fromCache: loadedCount,
        toFetch: toFetch.length,
      })

      const showLoadedCount = () => startTransition(() => {
        setProgress({ loaded: loadedCount, total: favorites.length })
      })

      let lastProgressUpdate = 0
      const PROGRESS_THROTTLE_MS = 1200

      // Flushes partial results to the grid + counter as batches land
      // (throttled), not only at 100%: otherwise a large load looks hung.
      const flushProgress = () => {
        const displayed = Math.min(loadedCount, favorites.length)
        lastProgressUpdate = Date.now()
        startTransition(() => {
          setProgress({ loaded: displayed, total: favorites.length })
          if (cacheKey) {
            mutate(cacheKey, getSortedPosts(favorites, accumulated), { revalidate: false })
          }
        })
      }
      const addProgress = (count: number) => {
        loadedCount += count
        const isComplete = loadedCount >= favorites.length
        if (isComplete || Date.now() - lastProgressUpdate >= PROGRESS_THROTTLE_MS) flushProgress()
      }

      if (loadedCount > 0) showLoadedCount()

      // Retries 429s with exponential backoff. Each attempt has a hard timeout:
      // one hung request used to block Promise.allSettled forever.
      // `body` → POST JSON to our Worker; no body → plain GET (direct provider
      // call, no custom headers, so it stays a CORS "simple" request).
      const REQUEST_TIMEOUT_MS = 15000
      const fetchWithRetry = async (url: string, body?: object, maxRetries = 2): Promise<Response> => {
        let lastStatus = 0
        for (let attempt = 0; attempt <= maxRetries; attempt++) {
          if (signal?.aborted) throw new Error("aborted")

          const timeoutController = new AbortController()
          const onParentAbort = () => timeoutController.abort()
          signal?.addEventListener('abort', onParentAbort)
          const timer = setTimeout(() => timeoutController.abort(), REQUEST_TIMEOUT_MS)

          let res: Response
          try {
            res = await fetch(url, body
              ? {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(body),
                signal: timeoutController.signal,
              }
              : { signal: timeoutController.signal })
          } catch {
            if (signal?.aborted) throw new Error("aborted")
            // Timeout/network error: retry; once exhausted, the synthetic
            // failure Response below still lets the batch advance progress.
            lastStatus = 0
            console.warn(`[useBooruPostsByIds] Request timed out/failed (attempt ${attempt + 1}/${maxRetries + 1})`)
            if (attempt < maxRetries) {
              await new Promise(r => setTimeout(r, 1000 * Math.pow(2, attempt)))
            }
            continue
          } finally {
            clearTimeout(timer)
            signal?.removeEventListener('abort', onParentAbort)
          }

          if (res.ok || res.status !== 429) return res
          lastStatus = res.status
          const retryAfter = parseInt(res.headers.get('Retry-After') || '2', 10)
          const delay = Math.max(retryAfter * 1000, 1000 * Math.pow(2, attempt))
          const jitter = delay * (0.4 * Math.random() - 0.2) // ±20%
          const delayWithJitter = Math.round(delay + jitter)
          console.warn(`[useBooruPostsByIds] Rate limited (429), retrying in ${delayWithJitter}ms (attempt ${attempt + 1}/${maxRetries})`)
          await new Promise(r => setTimeout(r, delayWithJitter))
        }
        return new Response(null, { status: lastStatus })
      }

      try {
        const supabase = createClient()
        if (supabase && toFetch.length > 0) {
          try {
            const lookups = planCacheLookups(toFetch)
            const isSplit = lookups.rest.length > 0
            let cacheHits = 0
            const lookup = async ({ provider, ids }: CacheLookup) => {
              const { data: rows, error: lookupError } = await supabase
                .from('booru_posts_cache')
                .select('*')
                .eq('provider', provider)
                .in('post_id', ids)
              if (lookupError || !rows) return false
              if (signal?.aborted) return true
              let hits = 0
              for (const row of rows as CachedPostRow[]) {
                if (row && row.provider && row.post_id) {
                  const key = favKey(row.provider, row.post_id)
                  if (!accumulated.has(key)) {
                    accumulated.set(key, cachedRowToBooruPost(row))
                    hits++
                  }
                }
              }
              cacheHits += hits
              if (isSplit && hits > 0) addProgress(hits)
              else loadedCount += hits
              return true
            }
            await runCacheLookups(lookups, lookup, signal)
            if (signal?.aborted) return getSortedPosts(favorites, accumulated)
            if (cacheHits > 0) {
              console.log(`[useBooruPostsByIds] Supabase cache hit: ${cacheHits} posts (${toFetch.length - cacheHits} remaining)`)
              if (!isSplit) showLoadedCount()
              // SWR drops the fetcher's return value once mutate() ran, so show the hits still throttled.
              else if (loadedCount < favorites.length) flushProgress()
              toFetch = favorites.filter(isMissing)
            }
          } catch (e) {
            // Supabase unavailable or user not signed in: fall through to the booru API
            console.warn('[useBooruPostsByIds] Supabase cache query failed, falling back to booru API:', e)
          }
        }

        if (toFetch.length === 0) {
          return getSortedPosts(favorites, accumulated)
        }

        const favsByProvider = groupByProvider(toFetch)
        const parallelTasks: Promise<void>[] = []

        // Circuit breaker: 3 consecutive 429s (after fetchWithRetry) stop the
        // remaining batches and start a 30s cooldown.
        let consecutive429Hits = 0
        const MAX_CONSECUTIVE_429 = 3
        const CIRCUIT_COOLDOWN_MS = 30000
        let circuitBroken = false
        let rateLimitHits = 0

        // Still cooling down from a previous trip: serve what is cached.
        if (Date.now() < rateLimitCooldownUntilRef.current) {
          return getSortedPosts(favorites, cachedPostsRef.current)
        }

        const recordRateLimit = (provider: string) => {
          rateLimitHits++
          consecutive429Hits++
          if (consecutive429Hits >= MAX_CONSECUTIVE_429 && !circuitBroken) {
            circuitBroken = true
            rateLimitCooldownUntilRef.current = Date.now() + CIRCUIT_COOLDOWN_MS
            reportError(new Error('Rate limit reached — pausing 30s. Some favorites may not load.'))
            addFavoritesBreadcrumb('favorites rate-limit circuit tripped', { consecutive429Hits, provider })
            console.warn(`[useBooruPostsByIds] Circuit breaker tripped after ${consecutive429Hits} consecutive 429s`)
          }
        }

        // Batches run sequentially per provider (spaced by delayMs) and in
        // parallel across providers (different origins).
        for (const [provider, favs] of favsByProvider) {
          const plan = FETCH_PLANS[provider]
          if (!plan) {
            addProgress(favs.length)
            continue
          }

          const task = (async () => {
            for (let i = 0; i < favs.length; i += plan.batchSize) {
              if (signal?.aborted) return
              const batch = favs.slice(i, i + plan.batchSize)
              if (circuitBroken) {
                addProgress(batch.length)
                continue
              }
              try {
                const res = plan.direct
                  ? await fetchWithRetry(plan.url(batch.map(f => f.id)))
                  : await fetchWithRetry(apiUrl('/api/favorites'), { favorites: batch })
                if (signal?.aborted) return
                if (res.ok) {
                  consecutive429Hits = 0
                  const posts = plan.parse(await res.json())
                  if (signal?.aborted) return
                  posts.forEach(p => {
                    if (p && p.id) accumulated.set(favKey(p._provider || provider, p.id), p)
                  })
                  // Saved batch by batch, so leaving midway keeps what already arrived.
                  void persistToCache(getSortedPosts(batch, accumulated))
                } else {
                  if (res.status === 429) recordRateLimit(provider)
                  else consecutive429Hits = 0
                  console.warn(`[useBooruPostsByIds] ${provider} fetch error (${res.status}) after ${Date.now() - startTime}ms`)
                }
              } catch (err) {
                if (signal?.aborted) return
                console.warn(`[useBooruPostsByIds] ${provider} batch fetch error:`, err)
              }
              // Count items attempted, not posts returned: deleted posts never
              // come back and progress would stall below total.
              addProgress(batch.length)

              if (plan.delayMs > 0 && i + plan.batchSize < favs.length) {
                if (signal?.aborted) return
                await new Promise(resolve => setTimeout(resolve, plan.delayMs))
              }
            }
          })()
          parallelTasks.push(task)
        }

        await Promise.allSettled(parallelTasks)

        if (rateLimitHits > 0) {
          console.warn(`[useBooruPostsByIds] ${rateLimitHits} batch(es) hit rate limit (429)${circuitBroken ? ' — circuit breaker tripped' : ''}`)
        }

        const finalPosts = getSortedPosts(favorites, accumulated)
        addFavoritesBreadcrumb('favorites load complete', {
          loaded: finalPosts.length,
          total: favorites.length,
          rateLimitHits,
        })
        if (cacheKey) setCachedFavorites(cacheKey, finalPosts)
        return finalPosts
      } catch (fetchError: unknown) {
        if (fetchError instanceof TypeError || (fetchError instanceof Error && (fetchError.name === 'AbortError' || fetchError.message === 'Failed to fetch'))) {
          console.warn('[ApiClient] Favorites fetch interrupted (likely navigation/logout)')
          return []
        }
        throw fetchError
      }
    },
    {
      revalidateOnFocus: false,
      revalidateOnReconnect: false,
      dedupingInterval: 60000,
      keepPreviousData: true,
      fallbackData,
    }
  )

  return {
    posts: data || [],
    error,
    isLoading,
    isValidating,
    mutate: boundMutate,
    progress,
  }
}
