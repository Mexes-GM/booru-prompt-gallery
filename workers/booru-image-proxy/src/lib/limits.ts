// Rate-limit thresholds for the Worker. The app's own limits live in lib/limits.ts.
//
// Every route rejects when `count > max`, `count` being the post-increment
// INCR value, so `max` is the last allowed value. `global` caps bound the
// pressure on a shared origin (Danbooru), `perIp` caps a single client.
//
// With ADAPTIVE_LIMITS='1' and a verified Supabase token (rate-limit-identity.ts),
// `perIp.max` is multiplied by `authedMultiplier` and the key becomes
// `authed:<userId>` instead of `anon:<ip>`. `global` is never scaled.

export interface WindowLimit {
  /** Max requests allowed in the window; comparison is `count > max` → reject. */
  max: number
  /** Window length in seconds (TTL of the Redis counter key). */
  windowS: number
}

export interface SurfaceLimits {
  /** Per-client (per-IP) window. */
  perIp: WindowLimit
  /** Optional shared/global window across all clients. */
  global?: WindowLimit
  /** Flag-gated: multiplier applied to `perIp.max` for authed users. */
  authedMultiplier?: number
}

/** All worker rate-limit thresholds, grouped by surface + origin sensitivity. */
export const WORKER_LIMITS = {
  /**
   * Image proxy (Gelbooru/Rule34 bytes), cache misses only. Counted in memory
   * per isolate, so approximate. Sized for ~2 masonry pages a minute per client:
   * lower caps 429 the first page's <img> tags and pause infinite scroll.
   */
  image: {
    perIp: { max: 120, windowS: 60 },
    global: { max: 600, windowS: 60 },
    authedMultiplier: 2,
  },
  /** Posts search — Danbooru (most origin-sensitive: per-IP + global). */
  postsDanbooru: {
    perIp: { max: 40, windowS: 60 },
    global: { max: 120, windowS: 60 },
    authedMultiplier: 2,
  },
  /** Posts search — other providers (per-IP only). */
  postsOther: {
    perIp: { max: 60, windowS: 60 },
    authedMultiplier: 2,
  },
  /** Image download — Danbooru (per-IP + global). */
  downloadDanbooru: {
    perIp: { max: 30, windowS: 60 },
    global: { max: 40, windowS: 60 },
    authedMultiplier: 2,
  },
  /** Image download — other providers (per-IP only). */
  downloadOther: {
    perIp: { max: 20, windowS: 60 },
    authedMultiplier: 2,
  },
  /** Tag-count / autocomplete lookups (hits external booru APIs). */
  tags: {
    perIp: { max: 20, windowS: 60 },
    authedMultiplier: 2,
  },
  /**
   * Favorites hydration, counted in upstream calls (one POST fans out: a
   * Danbooru `id:` batch is 1 call, each Gelbooru id is 1). `global` is charged
   * only for Danbooru calls.
   */
  favorites: {
    perIp: { max: 120, windowS: 60 },
    global: { max: 60, windowS: 60 },
  },
  /** Static tag list (/api/tags) — in-memory only, never touches donmai. */
  tagsList: {
    perIp: { max: 60, windowS: 60 },
  },
  /** Health check (hits Supabase) — in-memory only. */
  health: {
    perIp: { max: 30, windowS: 60 },
  },
} as const satisfies Record<string, SurfaceLimits>

/**
 * AI Convert (/api/llm/convert), Upstash sliding windows keyed by IP. The free
 * tier spends the shared Workers AI quota; the paid tier (own key) only needs a burst guard.
 */
export const AI_CONVERT_LIMITS = {
  freeMinute: { max: 15, windowS: 60 },
  freeDaily: { max: 10, windowS: 24 * 60 * 60 },
  paidMinute: { max: 60, windowS: 60 },
} as const satisfies Record<string, WindowLimit>
