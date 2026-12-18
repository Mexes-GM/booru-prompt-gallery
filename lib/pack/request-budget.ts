/**
 * One pack's request budget: every request its source sends, across all searches and ratings, for as long as the
 * pack's source runs; a change of plan doesn't start a new one. Caps are the old page caps counted in requests
 * (a page is one request per rating), so they scale with the plan's ratings (requestCaps).
 *  - Automatic: what the pack loads by itself; page-range requests (page counts, binary search) are not counted.
 *  - Session: past it, "Find more scenes" stops too; every request counts, page-range included.
 * Pure: a small store with subscribe/getSnapshot for useSyncExternalStore.
 */
import { MAX_RATINGS } from "./source-plan"

/** Requests the pack loads by itself, per rating. */
export const AUTO_REQUESTS_PER_RATING = 15
/** Requests by hand and by itself together, per rating. */
export const SESSION_REQUESTS_PER_RATING = 35

interface RequestCaps {
  auto: number
  session: number
}

/** Caps for a source asking for `ratings` ratings (1..MAX_RATINGS); the one place they are worked out. */
export function requestCaps(ratings: number): RequestCaps {
  const r = Math.min(MAX_RATINGS, Math.max(1, Math.floor(ratings) || 1))
  return { auto: AUTO_REQUESTS_PER_RATING * r, session: SESSION_REQUESTS_PER_RATING * r }
}

/** The caps of a two-rating pack: the largest a pack gets. */
export const AUTO_REQUEST_CAP = requestCaps(MAX_RATINGS).auto
export const SESSION_REQUEST_CAP = requestCaps(MAX_RATINGS).session

export class PackRequestBudget {
  private spentCount = 0
  private rangeCount = 0
  private readonly listeners = new Set<() => void>()

  get spent(): number {
    return this.spentCount
  }

  /** Of `spent`, the page-range requests (page counts, or the binary search without one). */
  get rangeRequests(): number {
    return this.rangeCount
  }

  record(n = 1, kind: "page" | "range" = "page"): void {
    if (n <= 0) return
    this.spentCount += n
    if (kind === "range") this.rangeCount += n
    this.listeners.forEach((listener) => listener())
  }

  /** True when `n` more requests stay within the session cap (by default, a two-rating pack's). */
  allows(n = 1, sessionCap = SESSION_REQUEST_CAP): boolean {
    return this.spentCount + n <= sessionCap
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  getSnapshot = (): number => this.spentCount

  getRangeSnapshot = (): number => this.rangeCount
}
