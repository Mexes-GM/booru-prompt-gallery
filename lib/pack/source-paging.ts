/**
 * Paging across the searches of a source plan: each keeps its own page and post counts and whether it has run out;
 * the next page goes to the search that can bring most.
 *
 * Rule34 and Gelbooru are read in random order, so a search never returns an empty page and one with fewer posts
 * than a page brings the same posts every time. A page adding nothing new therefore ends the search (DRY_PAGES_TO_END).
 *
 * Pure: no React, no requests.
 */

/** Pages in a row with no new post that end a search. */
export const DRY_PAGES_TO_END = 1

export interface SearchPaging {
  pages: number
  posts: number
  /** Posts it brought that no search before it in the plan had (what it adds to the pack). */
  adds: number
  /** Posts the last page added to the pack, or null before a page arrived. */
  lastAdds: number | null
  dry: number
}

export const NO_PAGING: SearchPaging = { pages: 0, posts: 0, adds: 0, lastAdds: null, dry: 0 }

/** The paging after a page arrived (`pages` grew); otherwise unchanged. */
export function recordPage(prev: SearchPaging, now: { pages: number; posts: number; adds: number }): SearchPaging {
  if (now.pages <= prev.pages) return prev
  const fresh = now.posts - prev.posts
  return {
    pages: now.pages,
    posts: now.posts,
    adds: now.adds,
    lastAdds: now.adds - prev.adds,
    dry: fresh > 0 ? 0 : prev.dry + 1,
  }
}

/** A search has run out when the site says so (an empty page, the last page) or it stopped bringing new posts. */
export const searchEnded = (paging: SearchPaging, siteSaysEnded: boolean): boolean =>
  siteSaysEnded || paging.dry >= DRY_PAGES_TO_END

export interface SearchTurn {
  paging: SearchPaging
  ended: boolean
  failed: boolean
  /** The search may have its first page but no more for now: a condition's donor search once the pack has enough forms of it (conditionSupply). Such a search adds many non-scene posts a page. */
  firstPageOnly?: boolean
}

/**
 * The search the next page goes to, or -1 when none can bring anything. Never an ended or failed search, nor one held
 * to its first page that has it. A search without a page yet goes first; one far behind in pages (TURN_GAP) gets its
 * turn whatever its last page added (its first page may have added nothing new yet hide thousands more); else the one
 * whose last page added most to the pack. Ties go to the earlier search of the plan.
 */
export const TURN_GAP = 3

export function nextSearch(searches: readonly SearchTurn[]): number {
  const live = searches
    .map((s, i) => ({ ...s, i }))
    .filter((s) => !s.ended && !s.failed && !(s.firstPageOnly && s.paging.lastAdds !== null))
  if (live.length === 0) return -1
  const unread = live.find((s) => s.paging.lastAdds === null)
  if (unread) return unread.i
  const most = Math.max(...live.map((s) => s.paging.pages))
  const behind = live.find((s) => most - s.paging.pages >= TURN_GAP)
  if (behind) return behind.i
  let best = live[0]
  for (const s of live) if ((s.paging.lastAdds ?? 0) > (best.paging.lastAdds ?? 0)) best = s
  return best.i
}
