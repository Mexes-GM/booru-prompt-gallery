// Rate-limit thresholds for the Next.js API routes and lib/rate-limit.ts. The
// Worker's own limits live in workers/booru-image-proxy/src/lib/limits.ts.
// Sliding-window limiters reject when the window is exceeded; the merged
// Danbooru EVAL (getCombinedLimit) rejects when `count > max`.

export interface WindowLimit {
  /** Max requests allowed in the window; `count > max` → reject. */
  max: number
  /** Window length in seconds. */
  windowS: number
}

/** Thresholds for the Next.js API surface. */
export const NEXT_LIMITS = {
  /**
   * Non-Danbooru explicit downloads via /api/download (Upstash sliding
   * window). The in-memory fallback used while Redis is down is intentionally
   * stricter (`danbooruApiFallback`).
   */
  danbooruApi: { max: 15, windowS: 10 },
  danbooruApiFallback: { max: 10, windowS: 10 },
  /**
   * Danbooru hot path (getCombinedLimit): a per-IP window and a 1s global burst
   * cap. With ADAPTIVE_LIMITS on and a verified session, the per-IP `max` is
   * multiplied by `authedMultiplier` and keyed by user id; `global` is never scaled.
   */
  danbooruCombined: {
    perIp: { max: 10, windowS: 10 },
    global: { max: 4, windowS: 1 },
    authedMultiplier: 3,
  },
  /**
   * Inline image fallback (/api/download?inline=1) for Danbooru CDN images the
   * grid couldn't load otherwise. Sized for a couple of masonry pages a minute,
   * and kept apart from `danbooruCombined`: CDN bytes don't count against
   * Danbooru's API limit, and sharing its global cap tripped it for everyone.
   */
  image: {
    perIp: { max: 120, windowS: 60 },
    global: { max: 600, windowS: 60 },
    authedMultiplier: 2,
  },
} as const
