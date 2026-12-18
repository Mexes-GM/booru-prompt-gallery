import { Redis, isRedisDown } from './redis'
import { sleep } from '../utils'

/**
 * Peeks the coalesce cache without locking or fetching, so a cache hit can skip
 * the rate-limit and circuit-breaker commands (a cached response never reaches
 * the origin). Costs 1 GET on a miss, saves 1-4 commands on a hit.
 */
export async function peekCache<T>(redis: Redis | null, key: string): Promise<T | null> {
  if (!redis) return null
  const cached = await redis.get(`coalesce:cache:${key}`)
  if (!cached) return null
  try {
    return JSON.parse(cached) as T
  } catch {
    return null
  }
}

export async function coalesce<T>(
  redis: Redis | null,
  key: string,
  fetcher: () => Promise<T>,
  ttlSeconds = 5
): Promise<T> {
  if (!redis) return fetcher()

  const lockKey = `coalesce:lock:${key}`
  const cacheKey = `coalesce:cache:${key}`
  const notifyKey = `coalesce:notify:${key}`

  const cached = await redis.get(cacheKey)
  if (cached) {
    return JSON.parse(cached) as T
  }

  // TTL covers the winner's worst case (fetchUpstream: 2 × 12s timeout + 1s
  // backoff) so the lock cannot expire mid-fetch and let a second fetch in.
  const acquired = await redis.set(lockKey, '1', { nx: true, ex: 30 })
  if (acquired) {
    let result: T
    try {
      result = await fetcher()
    } catch (error) {
      await redis.del(lockKey).catch(() => {})
      throw error
    }
    // Best-effort: a Redis hiccup (or the subrequest cap) must not turn data in
    // hand into a 500; losers then fall through to a direct fetch.
    try {
      await redis.set(cacheKey, JSON.stringify(result), { ex: ttlSeconds })
      await redis.set(notifyKey, '1', { ex: Math.min(ttlSeconds, 15) })
      await redis.del(lockKey)
    } catch {
      /* lock expires on its own (TTL) */
    }
    return result
  }

  // A failed SET (quota exhausted, timeout) also returns false — that is not
  // a lock held by another request, so there is no winner to wait for.
  if (isRedisDown()) return fetcher()

  // Losers poll the tiny notify key instead of the cache entry (up to ~80KB).
  // 17 × 300ms ≈ 5s: Danbooru can take 3-5s under load, and a shorter wait
  // sends losers to the origin as a thundering herd.
  for (let i = 0; i < 17; i++) {
    await sleep(300)
    if (isRedisDown()) break
    const signal = await redis.get(notifyKey)
    if (signal) {
      const result = await redis.get(cacheKey)
      if (result) return JSON.parse(result) as T
      break
    }
  }

  return fetcher()
}
