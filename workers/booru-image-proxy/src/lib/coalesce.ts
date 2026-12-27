import { Redis, isRedisDown } from './redis'
import { sleep } from '../utils'

/** Held in a key while one request fetches its data. Never valid JSON, so never mistaken for data. */
const FETCHING = '<fetching>'

/**
 * Covers the winner's worst case (fetchUpstream: 2 × 12s timeout + 1s backoff), so
 * the claim cannot expire mid-fetch and let a second fetch in.
 */
const CLAIM_SECONDS = 30

// 17 × 300ms ≈ 5s: Danbooru can take 3-5s under load, and a shorter wait sends the
// waiting requests to the origin as a thundering herd.
const POLL_ATTEMPTS = 17
const POLL_MS = 300

const redisKey = (key: string) => `coalesce:v2:${key}`

/**
 * Peeks the coalesce cache without claiming or fetching, so a cache hit can skip
 * the rate-limit and circuit-breaker commands (a cached response never reaches
 * the origin). Costs 1 GET on a miss.
 */
export async function peekCache<T>(redis: Redis | null, key: string): Promise<T | null> {
  if (!redis) return null
  const cached = await redis.get(redisKey(key))
  if (!cached || cached === FETCHING) return null
  try {
    return JSON.parse(cached) as T
  } catch {
    return null
  }
}

/**
 * Runs `fetcher` once for all the requests asking for `key` at the same time, and
 * keeps its result for `ttlSeconds`.
 *
 * One key does it all: the winner claims it with SET NX, then the result replaces
 * the claim in a single write, so a waiting request never sees one without the
 * other. That is 2 commands per fetch. Not a Lua script: Upstash bills an EVAL
 * plus every command it runs.
 */
export async function coalesce<T>(
  redis: Redis | null,
  key: string,
  fetcher: () => Promise<T>,
  ttlSeconds = 5
): Promise<T> {
  if (!redis) return fetcher()

  const dataKey = redisKey(key)
  let free = true

  for (let attempt = 0; attempt <= POLL_ATTEMPTS; attempt++) {
    if (free && await redis.set(dataKey, FETCHING, { nx: true, ex: CLAIM_SECONDS })) {
      return fetchAndPublish(redis, dataKey, fetcher, ttlSeconds)
    }
    // A failed SET (quota exhausted, timeout) also returns false, but then no other
    // request holds the key and there is nothing to wait for.
    if (isRedisDown()) break

    const value = await redis.get(dataKey)
    if (value && value !== FETCHING) return JSON.parse(value) as T
    if (isRedisDown()) break
    // Gone: the winner failed, so one of the waiting requests takes over.
    free = value === null

    if (attempt < POLL_ATTEMPTS) await sleep(POLL_MS)
  }

  return fetcher()
}

async function fetchAndPublish<T>(
  redis: Redis,
  dataKey: string,
  fetcher: () => Promise<T>,
  ttlSeconds: number
): Promise<T> {
  let result: T
  try {
    result = await fetcher()
  } catch (error) {
    await redis.del(dataKey).catch(() => {})
    throw error
  }
  // Best-effort: a Redis hiccup (or the subrequest cap) must not turn data in hand
  // into a 500. The claim then expires on its own.
  await redis.set(dataKey, JSON.stringify(result), { ex: ttlSeconds }).catch(() => {})
  return result
}
