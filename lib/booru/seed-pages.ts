/**
 * Loads more pages until a condition is met, for Bulk Send and Pack Mode. Always through
 * `search.loadMore()`, never SWR's `setSize`, so useBooruSearch's anti-abuse guards (the
 * scroll rate limiter and the session page cap) still apply.
 */
import type { BooruPost } from "./types"

/** The narrow slice of useBooruSearch this needs (easy to fake in tests). */
export interface SeedPagesSearchSlice {
  allPosts: BooruPost[]
  isLoadingMore: boolean
  noMoreResults: boolean
  sessionCapReached: boolean
  scrollLimited: boolean
  loadMore: () => void
}

export interface SeedPagesOptions {
  /** Max ms to wait for one loadMore() to settle before giving up on seeding further. */
  perPageTimeoutMs?: number
  /** Max ms for the whole seeding phase, across all pages. */
  totalSeedTimeoutMs?: number
}

const DEFAULT_PER_PAGE_TIMEOUT_MS = 8_000
const DEFAULT_TOTAL_SEED_TIMEOUT_MS = 45_000
const POLL_INTERVAL_MS = 150

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/**
 * Stops when `shouldStop(posts)` holds, on noMoreResults or sessionCapReached, or on
 * timeout; each page waits for isLoadingMore to settle first.
 *
 * `getSearch` must return the latest render's values (back it with a ref): a snapshot
 * captured once would go stale after the first load and the loop would spin forever.
 */
export async function seedPages(
  getSearch: () => SeedPagesSearchSlice,
  shouldStop: (posts: BooruPost[]) => boolean,
  onPage?: (pageNum: number) => void,
  options: SeedPagesOptions = {}
): Promise<BooruPost[]> {
  const {
    perPageTimeoutMs = DEFAULT_PER_PAGE_TIMEOUT_MS,
    totalSeedTimeoutMs = DEFAULT_TOTAL_SEED_TIMEOUT_MS,
  } = options

  const startedAt = Date.now()
  let pageNum = 0

  while (!shouldStop(getSearch().allPosts)) {
    const search = getSearch()
    if (search.noMoreResults || search.sessionCapReached) break
    if (Date.now() - startedAt > totalSeedTimeoutMs) break

    pageNum++
    onPage?.(pageNum)
    search.loadMore()

    const pageStartedAt = Date.now()
    // Give loadMore's own state updates a tick to land before polling.
    await sleep(POLL_INTERVAL_MS)
    while (getSearch().isLoadingMore && Date.now() - pageStartedAt < perPageTimeoutMs) {
      await sleep(POLL_INTERVAL_MS)
    }
    // The scroll rate limiter is a pace guard that clears itself, not an end of results.
    while (getSearch().scrollLimited && Date.now() - startedAt < totalSeedTimeoutMs) {
      await sleep(POLL_INTERVAL_MS)
    }
  }

  return getSearch().allPosts
}
