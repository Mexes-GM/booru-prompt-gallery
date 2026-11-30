import { Ratelimit } from "@upstash/ratelimit"
import { redis } from "./redis"
import { NEXT_LIMITS } from "./limits"

// In-memory fallback while Upstash is unreachable, with stricter limits than the
// Redis-backed ones as a safety margin.

interface RateLimitResult {
  success: boolean
  limit: number
  remaining: number
  reset: number
}

class InMemoryRatelimit {
  private counters = new Map<string, { count: number; windowStart: number }>()
  private maxRequests: number
  private windowMs: number

  constructor(maxRequests: number, windowMs: number) {
    this.maxRequests = maxRequests
    this.windowMs = windowMs
  }

  limit(key: string): RateLimitResult {
    const now = Date.now()
    let entry = this.counters.get(key)

    if (!entry || now - entry.windowStart > this.windowMs) {
      entry = { count: 1, windowStart: now }
      this.counters.set(key, entry)
      return {
        success: true,
        limit: this.maxRequests,
        remaining: this.maxRequests - 1,
        reset: now + this.windowMs,
      }
    }

    entry.count++
    const remaining = Math.max(0, this.maxRequests - entry.count)
    return {
      success: entry.count <= this.maxRequests,
      limit: this.maxRequests,
      remaining,
      reset: entry.windowStart + this.windowMs,
    }
  }

  cleanup(): void {
    const now = Date.now()
    for (const [key, entry] of this.counters) {
      if (now - entry.windowStart > this.windowMs * 3) {
        this.counters.delete(key)
      }
    }
  }
}

// Shared across invocations on the same instance.
const fallbackDanbooruApi = new InMemoryRatelimit(NEXT_LIMITS.danbooruApiFallback.max, NEXT_LIMITS.danbooruApiFallback.windowS * 1000)

function logFallback(layer: string, reason: string): void {
  console.log(JSON.stringify({
    layer: 'rate-limit',
    event: 'upstash_fallback',
    target: layer,
    reason,
    timestamp: Date.now(),
  }))
}

// Upstash charges per command, rejected requests included, so a key Upstash rejected is
// remembered until its reset and rejected locally. It only makes rejection cheaper, never
// lets through what Upstash would block. Per-instance memory is best-effort, but a
// hammering client keeps hitting the same warm instance.

const blockedUntil = new Map<string, number>()

function isShortCircuited(key: string): RateLimitResult | null {
  const reset = blockedUntil.get(key)
  if (reset === undefined) return null
  if (Date.now() >= reset) {
    blockedUntil.delete(key)
    return null
  }
  return { success: false, limit: 0, remaining: 0, reset }
}

function rememberIfBlocked(key: string, result: RateLimitResult): void {
  if (!result.success) {
    blockedUntil.set(key, result.reset)
  } else {
    blockedUntil.delete(key)
  }
}

function cleanupBlocked(): void {
  const now = Date.now()
  for (const [key, reset] of blockedUntil) {
    if (now >= reset) blockedUntil.delete(key)
  }
}

async function safeLimit(
  upstashLimiter: Ratelimit | null,
  fallbackLimiter: InMemoryRatelimit,
  key: string,
  label: string
): Promise<RateLimitResult> {
  const shortCircuited = isShortCircuited(key)
  if (shortCircuited) return shortCircuited

  if (!upstashLimiter) {
    return fallbackLimiter.limit(key)
  }

  try {
    const result = await upstashLimiter.limit(key)
    rememberIfBlocked(key, result)
    fallbackLimiter.cleanup()
    cleanupBlocked()
    return result
  } catch (err: unknown) {
    const reason = err instanceof Error ? err.message : String(err)
    logFallback(label, reason)
    return fallbackLimiter.limit(key)
  }
}

interface SafeRatelimit {
  limit(key: string): Promise<RateLimitResult>
}

// Danbooru allows 10 req/s per IP, and every Vercel function shares one outbound IP,
// so our own users are throttled to keep that bucket. Without Redis, in memory only.
export function getDanbooruApiRateLimit(): SafeRatelimit | null {
  if (process.env.NODE_ENV === 'development') return null

  if (!redis) {
    return { limit: (key: string) => Promise.resolve(fallbackDanbooruApi.limit(key)) }
  }

  const upstash = new Ratelimit({
    redis,
    limiter: Ratelimit.slidingWindow(NEXT_LIMITS.danbooruApi.max, `${NEXT_LIMITS.danbooruApi.windowS} s`),
    analytics: false,
    prefix: "@upstash/ratelimit/danbooru-api",
  })

  return {
    limit: (key: string) => safeLimit(upstash, fallbackDanbooruApi, key, 'danbooru-api'),
  }
}

// One EVAL per request: fixed-window INCR of a per-client and a global counter, for
// /api/download. `danbooruApi` is explicit downloads against Danbooru's shared budget;
// `image` is the grid's inline <img> fallbacks, which need a much larger bucket (a page
// renders ~60 cards at once). The TTL is set only on create (or repair): re-running EXPIRE
// on every hit slid the window, so under steady traffic the global key never reset.

const MERGED_LIMIT_SCRIPT = `
  local user = redis.call('INCR', KEYS[1])
  if user == 1 or redis.call('TTL', KEYS[1]) == -1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end
  local global = redis.call('INCR', KEYS[2])
  if global == 1 or redis.call('TTL', KEYS[2]) == -1 then redis.call('EXPIRE', KEYS[2], ARGV[2]) end
  return {user, global}
`

type CombinedLimitProfile = 'danbooruApi' | 'image'

const COMBINED_PROFILES = {
  danbooruApi: { limits: NEXT_LIMITS.danbooruCombined, prefix: 'danbooru-combined:' },
  image: { limits: NEXT_LIMITS.image, prefix: 'image-combined:' },
} as const

const combinedFallbacks: Record<CombinedLimitProfile, InMemoryRatelimit> = {
  danbooruApi: new InMemoryRatelimit(NEXT_LIMITS.danbooruCombined.perIp.max, NEXT_LIMITS.danbooruCombined.perIp.windowS * 1000),
  image: new InMemoryRatelimit(NEXT_LIMITS.image.perIp.max, NEXT_LIMITS.image.perIp.windowS * 1000),
}

interface CombinedLimitResult {
  /** Per-client counter; block when `userCount > userMax`. */
  userCount: number
  /** Effective per-key limit for this request (scaled up for authed users). */
  userMax: number
  /** Shared counter; block when `globalCount > globalMax`. Always 0 when degraded. */
  globalCount: number
  globalMax: number
  /** Seconds until the per-client window resets (for Retry-After). */
  retryAfterS: number
  /** true when this result came from the in-memory fallback (Redis unavailable). */
  degraded: boolean
}

/**
 * Single Redis round-trip for the per-client and global windows. If Redis is missing or
 * errors, the per-client check still runs in memory (fail-closed per client);
 * only the global cap is skipped, since a per-instance global is meaningless.
 * Development never blocks.
 */
export async function getCombinedLimit(
  profile: CombinedLimitProfile,
  clientIp: string,
  userId?: string | null
): Promise<CombinedLimitResult> {
  const { limits, prefix } = COMBINED_PROFILES[profile]
  // userId is only passed when adaptive limits are on: then the user is keyed by id with
  // `authedMultiplier`x the allowance. Null keeps the per-IP key and limit unchanged.
  const authed = Boolean(userId)
  const userMax = authed ? limits.perIp.max * limits.authedMultiplier : limits.perIp.max
  const userKey = authed ? `${prefix}user:authed:${userId}` : `${prefix}user:${clientIp}`
  const globalMax = limits.global.max
  const retryAfterS = limits.perIp.windowS
  const allow: CombinedLimitResult = { userCount: 0, userMax, globalCount: 0, globalMax, retryAfterS, degraded: true }

  if (process.env.NODE_ENV === 'development') return allow

  const fromFallback = (): CombinedLimitResult => {
    const result = combinedFallbacks[profile].limit(userKey)
    return { ...allow, userCount: result.success ? 0 : userMax + 1 }
  }

  if (!redis) return fromFallback()

  const shortCircuited = isShortCircuited(userKey)
  if (shortCircuited) {
    return { ...allow, userCount: userMax + 1, degraded: false, retryAfterS: Math.max(1, Math.ceil((shortCircuited.reset - Date.now()) / 1000)) }
  }

  try {
    const [userCount, globalCount] = await redis.eval(
      MERGED_LIMIT_SCRIPT,
      [userKey, `${prefix}global`],
      [String(limits.perIp.windowS), String(limits.global.windowS)]
    ) as [number, number]

    // Only the client's own overage is remembered: a global-cap rejection is shared
    // back-pressure and must not lock them out for a whole per-IP window.
    rememberIfBlocked(userKey, {
      success: userCount <= userMax,
      limit: userMax,
      remaining: Math.max(0, userMax - userCount),
      reset: Date.now() + limits.perIp.windowS * 1000,
    })

    return { userCount, userMax, globalCount, globalMax, retryAfterS, degraded: false }
  } catch (err: unknown) {
    const reason = err instanceof Error ? err.message : String(err)
    logFallback(`${profile}-combined`, reason)
    return fromFallback()
  }
}

