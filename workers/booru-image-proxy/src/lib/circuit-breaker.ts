import { Redis } from './redis'
import { isUpstreamOutage } from './upstream'

const OPEN_TIMEOUT_MS = 60_000
const MAX_FAILS = 2

// Circuit-state reads are cached in memory briefly (opens are rare), saving a
// GET on nearly every request. Writes go straight to Redis and refresh this
// cache, so this isolate sees its own state changes at once.
const CIRCUIT_CACHE_TTL_MS = 8_000
type CachedCircuit = { open: boolean; retryAfter: number; state: 'closed' | 'open' | 'half-open'; cachedAt: number }
const circuitCache = new Map<string, CachedCircuit>()

/** Single round-trip — returns circuit state, open flag, and retry-after. */
export async function checkCircuitOpen(
  redis: Redis,
  name: string
): Promise<{ open: boolean; retryAfter: number; state: 'closed' | 'open' | 'half-open' }> {
  const cached = circuitCache.get(name)
  if (cached && Date.now() - cached.cachedAt < CIRCUIT_CACHE_TTL_MS) {
    return { open: cached.open, retryAfter: cached.retryAfter, state: cached.state }
  }

  const state = await redis.get(`circuit:${name}:state`)
  if (state !== 'open') {
    const observedState: 'closed' | 'half-open' = state === 'half-open' ? 'half-open' : 'closed'
    const result = { open: false, retryAfter: 0, state: observedState }
    circuitCache.set(name, { ...result, cachedAt: Date.now() })
    return result
  }
  const openedAt = parseInt((await redis.get(`circuit:${name}:openedAt`)) || '0')
  const elapsed = Date.now() - openedAt
  if (elapsed > OPEN_TIMEOUT_MS) {
    await redis.set(`circuit:${name}:state`, 'half-open')
    const result = { open: false, retryAfter: 0, state: 'half-open' as const }
    circuitCache.set(name, { ...result, cachedAt: Date.now() })
    return result
  }
  const retryAfter = Math.ceil((OPEN_TIMEOUT_MS - elapsed) / 1000)
  const result = { open: true, retryAfter, state: 'open' as const }
  circuitCache.set(name, { ...result, cachedAt: Date.now() })
  return result
}

async function recordSuccess(redis: Redis, name: string): Promise<void> {
  // One atomic command: close, clear failCount and openedAt.
  await redis.eval(
    `redis.call('SET', KEYS[1], 'closed')
     redis.call('DEL', KEYS[2])
     redis.call('DEL', KEYS[3])
     return 1`,
    [`circuit:${name}:state`, `circuit:${name}:failCount`, `circuit:${name}:openedAt`],
    []
  )
  circuitCache.set(name, { open: false, retryAfter: 0, state: 'closed', cachedAt: Date.now() })
}

async function recordFailure(redis: Redis, name: string): Promise<void> {
  // One atomic command: INCR failCount + EXPIRE + conditional open.
  const now = String(Date.now())
  const count = await redis.eval(
    `local count = redis.call('INCR', KEYS[1])
     redis.call('EXPIRE', KEYS[1], ARGV[1])
     if count >= tonumber(ARGV[2]) then
       redis.call('SET', KEYS[2], 'open')
       redis.call('SET', KEYS[3], ARGV[3])
     end
     return count`,
    [`circuit:${name}:failCount`, `circuit:${name}:state`, `circuit:${name}:openedAt`],
    ['120', String(MAX_FAILS), now]
  ) as number

  if (count >= MAX_FAILS) {
    circuitCache.set(name, { open: true, retryAfter: Math.ceil(OPEN_TIMEOUT_MS / 1000), state: 'open', cachedAt: Date.now() })
  } else {
    // Not open yet: drop the possibly stale "closed" entry.
    circuitCache.delete(name)
  }
}

/**
 * Feeds one upstream outcome to the breaker. Only provider-side failures count
 * (see isUpstreamOutage), never a 4xx from the caller's own query. A success
 * spends the EVAL only when the circuit was not already closed.
 */
export async function recordOutcome(
  redis: Redis,
  name: string,
  observedState: 'closed' | 'open' | 'half-open',
  error?: unknown
): Promise<void> {
  if (error === undefined) {
    if (observedState !== 'closed') await recordSuccess(redis, name)
    return
  }
  if (isUpstreamOutage(error)) await recordFailure(redis, name)
}
