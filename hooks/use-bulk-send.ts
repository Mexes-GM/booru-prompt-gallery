"use client"

/**
 * Bulk Send orchestration: fetch enough seed posts, then build N prompts.
 *   - "real": one prompt per real post (derivePostPrompt), with per-post generation resolution
 *     when the post has valid width/height.
 *   - "synthetic": a few seed posts feed generateAndFilterPrompts (lib/pack/bulk-send.ts, shared
 *     with Pack Mode), which locks the search-bar tags and varies the rest.
 *
 * More pages are fetched only through `search.loadMore()` (never SWR's `setSize`) so
 * useBooruSearch's anti-abuse guards (scroll rate limiter, session page cap) still apply.
 */
import { useCallback, useEffect, useRef, useState } from "react"
import type { BooruPost } from "@/lib/booru/types"
import { seedPages as seedPagesShared, type SeedPagesSearchSlice } from "@/lib/booru/seed-pages"
import { computeGenerationResolution } from "@/lib/extension/generation-resolution"
import { derivePostPrompt, type DerivePostPromptOptions } from "@/lib/prompt/derive-post-prompt"
import { loadSiteSpelling, usesSiteSpelling } from "@/lib/prompt/site-spelling-loader"
import type { NaturalPromptSource } from "@/lib/prompt/natural-format"
import { isAibooruPost } from "@/lib/api-client"
import { extractLockedTagsFromSearch, buildAxesFromSeedPosts, detectCharacterTags, generateAndFilterPrompts, type BulkSendCleanOptions } from "@/lib/pack/bulk-send"
import { NearDuplicateFilter, DEFAULT_SIMILARITY_THRESHOLD } from "@/lib/pack/prompt-similarity"
import { tCurrent } from "@/lib/i18n/use-i18n"

export type BulkSendMode = "real" | "synthetic"

export interface BulkSendQueueItem {
  prompt: string
  /** Generation resolution derived from the source post, "real" mode only. */
  width?: number
  height?: number
  /** "real" mode only: the post's names and rating, for the natural-language formats. */
  source?: NaturalPromptSource
}

export interface BulkSendResult {
  items: BulkSendQueueItem[]
  /** Produced can be fewer than requested. */
  requested: number
  produced: number
}

export type BulkSendStatus = "idle" | "seeding" | "generating" | "done" | "error"

/** Minimal slice of useBooruSearch this hook needs. */
export type BulkSendSearchSlice = SeedPagesSearchSlice

export interface UseBulkSendOptions {
  /** Real-posts mode: pipeline options (same bundle as PocketCard/cardPromptOptions). */
  realCleanOptions: DerivePostPromptOptions
  /** The searched booru; a post's own `_provider` wins. Rule34 and e621 posts get Danbooru's spelling. */
  provider?: string
  /** Rewrite Rule34 and e621 tags in Danbooru's spelling. Defaults to true. */
  danbooruSpelling?: boolean
  /** Synthetic mode: pipeline options (subset of the above, no per-post fields). */
  syntheticCleanOptions: BulkSendCleanOptions
  /** How many pages to seed for synthetic mode before generating (default 3 pages, ~90 posts). */
  syntheticSeedPages?: number
  /** Max ms to wait for one loadMore() to settle before giving up on seeding further. */
  perPageTimeoutMs?: number
  /** Max ms for the whole seeding phase, across all pages. */
  totalSeedTimeoutMs?: number
  /** Enables per-post generation resolution in "real" mode (matches "Match image resolution"). */
  matchResolution?: boolean
  maxLongSide?: number
  strictResolutionCap?: boolean
  /** Snap to the closest curated aspect-ratio bucket instead of each post's raw ratio. */
  snapToBucket?: boolean
  /** Skip prompts too similar (Jaccard over tag sets) to one already accepted in this batch. Defaults to true. */
  avoidSimilarPrompts?: boolean
  /** Jaccard similarity (0..1) at/above which a candidate is rejected. Defaults to DEFAULT_SIMILARITY_THRESHOLD. */
  similarityThreshold?: number
}

/** Ceiling on extra seeding rounds while chasing `count` unique prompts. */
const MAX_DEDUP_SEED_ROUNDS = 6

const DEFAULT_PER_PAGE_TIMEOUT_MS = 8_000
const DEFAULT_TOTAL_SEED_TIMEOUT_MS = 45_000

export function useBulkSend(search: BulkSendSearchSlice, options: UseBulkSendOptions) {
  const [status, setStatus] = useState<BulkSendStatus>("idle")
  const [progressLabel, setProgressLabel] = useState<string>("")
  // Authoritative guard against overlapping runs.
  const runningRef = useRef(false)

  // seedPages polls through a getter, so it must see the latest `search`, not the snapshot from when seeding started.
  const searchRef = useRef(search)
  useEffect(() => {
    searchRef.current = search
  }, [search])

  const {
    realCleanOptions,
    syntheticCleanOptions,
    provider,
    danbooruSpelling = true,
    syntheticSeedPages = 3,
    perPageTimeoutMs = DEFAULT_PER_PAGE_TIMEOUT_MS,
    totalSeedTimeoutMs = DEFAULT_TOTAL_SEED_TIMEOUT_MS,
    matchResolution = false,
    maxLongSide,
    strictResolutionCap = false,
    snapToBucket = false,
    avoidSimilarPrompts = true,
    similarityThreshold = DEFAULT_SIMILARITY_THRESHOLD,
  } = options

  const seedPages = useCallback(
    (shouldStop: (posts: BooruPost[]) => boolean, onPage?: (pageNum: number) => void): Promise<BooruPost[]> =>
      seedPagesShared(() => searchRef.current, shouldStop, onPage, { perPageTimeoutMs, totalSeedTimeoutMs }),
    [totalSeedTimeoutMs, perPageTimeoutMs]
  )

  const runReal = useCallback(
    async (count: number): Promise<BulkSendResult> => {
      setStatus("seeding")

      // Derives a prompt per seeded post, skipping near-duplicates; if short of `count`, fetches
      // more pages and re-scans from scratch (keeps NearDuplicateFilter's accepted set consistent;
      // re-deriving is cheap).
      let posts = await seedPages(
        (p) => p.length >= count,
        (pageNum) => setProgressLabel(tCurrent("ext.bulk.preparingPage", { page: pageNum }))
      )

      setStatus("generating")
      setProgressLabel(tCurrent("ext.bulk.cleaning"))

      const wantsSpelling = (post: BooruPost) => danbooruSpelling && usesSiteSpelling(post._provider || provider)
      const siteSpelling = posts.some(wantsSpelling) ? await loadSiteSpelling().catch(() => null) : null

      const buildItems = (candidatePosts: BooruPost[]): BulkSendQueueItem[] => {
        const dupFilter = avoidSimilarPrompts ? new NearDuplicateFilter(similarityThreshold) : null
        const built: BulkSendQueueItem[] = []
        for (const post of candidatePosts) {
          if (built.length >= count) break
          const { displayContent, baseContent, outfitDescription } = derivePostPrompt(post, {
            ...realCleanOptions,
            siteSpelling: wantsSpelling(post) ? siteSpelling : null,
          })
          const prompt = displayContent.trim()
          if (!prompt) continue
          if (dupFilter && !dupFilter.tryAccept(prompt)) continue
          const resolution = matchResolution
            ? computeGenerationResolution(post.width, post.height, { maxLongSide, strictCap: strictResolutionCap, snapToBucket })
            : null
          if (process.env.NODE_ENV !== "production") {
            console.log("%c[BooruMatchRes:BulkSend]", "color:#8b5cf6;font-weight:bold", `post.width=${post.width} post.height=${post.height} maxLongSide=${maxLongSide} strictResolutionCap=${strictResolutionCap} snapToBucket=${snapToBucket} -> resolution=${resolution ? `${resolution.width}x${resolution.height}` : "null"}`)
          }
          const isAiPost = isAibooruPost(post)
          const keepNames = realCleanOptions.includeCharacters && !isAiPost
          built.push({
            prompt,
            ...(resolution ? { width: resolution.width, height: resolution.height } : {}),
            source: {
              prompt: baseContent,
              characters: keepNames ? post.tag_string_character : undefined,
              copyrights: keepNames ? post.tag_string_copyright : undefined,
              rating: post.rating,
              provider: post._provider,
              handWritten: isAiPost,
              outfitDescription: outfitDescription ?? undefined,
            },
          })
        }
        return built
      }

      let items = buildItems(posts)

      let round = 0
      while (items.length < count && round < MAX_DEDUP_SEED_ROUNDS) {
        const search = searchRef.current
        if (search.noMoreResults || search.sessionCapReached) break
        round++
        setProgressLabel(tCurrent("ext.bulk.findingRound", { round }))
        // Target a growing post count so seedPages keeps paging.
        const targetLength = posts.length + 1
        posts = await seedPages(
          (p) => p.length >= targetLength,
          (pageNum) => setProgressLabel(tCurrent("ext.bulk.findingPage", { page: pageNum }))
        )
        items = buildItems(posts)
      }

      return { items, requested: count, produced: items.length }
    },
    [seedPages, realCleanOptions, matchResolution, maxLongSide, strictResolutionCap, snapToBucket, avoidSimilarPrompts, similarityThreshold, provider, danbooruSpelling]
  )

  const runSynthetic = useCallback(
    async (searchTags: string, count: number): Promise<BulkSendResult> => {
      setStatus("seeding")
      const posts = await seedPages(
        (p) => p.length > 0 && Math.ceil(p.length / 30) >= syntheticSeedPages,
        (pageNum) => setProgressLabel(tCurrent("ext.bulk.preparingPages", { page: pageNum, total: syntheticSeedPages }))
      )

      setStatus("generating")
      setProgressLabel(tCurrent("ext.bulk.generating"))

      const lockedTags = extractLockedTagsFromSearch(searchTags)
      const tagOverrides = syntheticCleanOptions.tagOverrides ?? {}
      const axes = buildAxesFromSeedPosts(posts, lockedTags, tagOverrides)
      const characterTags = detectCharacterTags(lockedTags, posts, tagOverrides)

      // Over-generate so the similarity filter can reject near-duplicates (distinct combinations
      // can differ by only a filler tag) and still reach `count`.
      const overGenerateCount = avoidSimilarPrompts ? Math.min(count * 3, 300) : count
      const prompts = generateAndFilterPrompts({
        lockedTags,
        axes,
        characterTags,
        count,
        cleanOptions: syntheticCleanOptions,
        overGenerateCount,
        filterNearDuplicates: avoidSimilarPrompts,
        similarityThreshold,
      })

      const items: BulkSendQueueItem[] = prompts.map((p) => ({ prompt: p.prompt }))
      return { items, requested: count, produced: items.length }
    },
    [seedPages, syntheticCleanOptions, syntheticSeedPages, avoidSimilarPrompts, similarityThreshold]
  )

  const run = useCallback(
    async (mode: BulkSendMode, count: number, searchTags: string): Promise<BulkSendResult> => {
      if (runningRef.current) {
        return { items: [], requested: count, produced: 0 }
      }
      runningRef.current = true
      try {
        const result = mode === "real" ? await runReal(count) : await runSynthetic(searchTags, count)
        setStatus("done")
        setProgressLabel("")
        return result
      } catch (err) {
        setStatus("error")
        setProgressLabel("")
        throw err
      } finally {
        runningRef.current = false
      }
    },
    [runReal, runSynthetic]
  )

  const reset = useCallback(() => {
    setStatus("idle")
    setProgressLabel("")
  }, [])

  return {
    status,
    progressLabel,
    isRunning: status === "seeding" || status === "generating",
    run,
    reset,
  }
}
