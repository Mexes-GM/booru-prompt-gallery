// In-memory (per isolate) short-circuit for already-blocked rate-limit keys:
// Upstash charges per command even for rejections, so once a key is rejected it
// is refused locally until its window resets. It only makes rejection cheaper;
// it never admits a request Redis would have blocked.

const blockedUntil = new Map<string, number>()

// Isolates can live for hours; prune expired entries once a map grows past
// this so per-client keys (IPs, user ids) can't accumulate without bound.
const MAX_TRACKED_KEYS = 5_000

/** Returns true if `key` is currently known-blocked (skip Redis entirely). */
export function isBlocked(key: string): boolean {
  const reset = blockedUntil.get(key)
  if (reset === undefined) return false
  if (Date.now() >= reset) {
    blockedUntil.delete(key)
    return false
  }
  return true
}

/** Short-circuits `key` locally for `windowSeconds` after a real rejection. */
export function markBlocked(key: string, windowSeconds: number): void {
  if (blockedUntil.size > MAX_TRACKED_KEYS) cleanupBlocked()
  blockedUntil.set(key, Date.now() + windowSeconds * 1000)
}

export function clearBlocked(key: string): void {
  blockedUntil.delete(key)
}

function cleanupBlocked(): void {
  const now = Date.now()
  for (const [key, reset] of blockedUntil) {
    if (now >= reset) blockedUntil.delete(key)
  }
}

const memoryWindows = new Map<string, { count: number; windowStart: number }>()

/**
 * Fixed-window per-isolate limiter for endpoints that don't protect an origin
 * (health, static tags list). Returns true if the request is allowed.
 */
export function memoryRateLimit(key: string, maxRequests: number, windowMs: number): boolean {
  const now = Date.now()
  let entry = memoryWindows.get(key)

  if (!entry || now - entry.windowStart > windowMs) {
    if (!entry && memoryWindows.size > MAX_TRACKED_KEYS) {
      for (const [k, e] of memoryWindows) {
        if (now - e.windowStart > windowMs) memoryWindows.delete(k)
      }
    }
    memoryWindows.set(key, { count: 1, windowStart: now })
    return true
  }

  entry.count++
  return entry.count <= maxRequests
}
