import { Env } from '../types'
import { logger } from '../logger'

// In-memory fallback for when Redis is not configured (local dev).
const memoryStore = new Map<string, { value: string; expiresAt: number }>()

function redisAvailable(env: Env): boolean {
  return !!(env.UPSTASH_REDIS_REST_URL && env.UPSTASH_REDIS_REST_TOKEN)
}

function makeUpstashUrl(env: Env): string {
  return env.UPSTASH_REDIS_REST_URL!
}

function makeUpstashToken(env: Env): string {
  return env.UPSTASH_REDIS_REST_TOKEN!
}

// Fail fast when Upstash is unhealthy: with the quota exhausted it still answers
// GETs but rejects writes, and coalesce() would read each failed lock SET as a
// held lock and poll for 5s. After any failed call this isolate skips Redis for
// REDIS_COOLDOWN_MS, so routes take their no-Redis path.
const REDIS_TIMEOUT_MS = 2_000
const REDIS_COOLDOWN_MS = 60_000
let redisDownUntil = 0

/** True while a recent Upstash failure has this isolate skipping Redis. */
export function isRedisDown(): boolean {
  return Date.now() < redisDownUntil
}

function markRedisDown(reason: string): void {
  if (!isRedisDown()) {
    logger.warn('redis_unavailable', { reason, cooldownMs: REDIS_COOLDOWN_MS })
  }
  redisDownUntil = Date.now() + REDIS_COOLDOWN_MS
}

/** Test hook: forget a previous failure. */
export function resetRedisHealth(): void {
  redisDownUntil = 0
}

/**
 * Sends one command as a JSON array POSTed to the REST root. Never as a URL path
 * (`/get/<key>`): keys carry the user's search, and there a tag's `/` splits the
 * key into extra arguments while `?` or `#` cuts it short.
 */
async function redisCommand(env: Env, command: string[]): Promise<Response> {
  try {
    const resp = await fetch(makeUpstashUrl(env), {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${makeUpstashToken(env)}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(command),
      signal: AbortSignal.timeout(REDIS_TIMEOUT_MS),
    })
    if (!resp.ok) markRedisDown(`status ${resp.status}`)
    return resp
  } catch (error) {
    // Network error or timeout: callers already treat a non-ok response as a
    // miss / not-acquired / zero, so hand them one instead of throwing.
    markRedisDown(error instanceof Error ? error.name : 'fetch failed')
    return new Response(null, { status: 503 })
  }
}

export interface Redis {
  get(key: string): Promise<string | null>
  set(key: string, value: string, opts?: { ex?: number; nx?: boolean }): Promise<boolean>
  del(key: string): Promise<void>
  incr(key: string): Promise<number>
  incrWithExpire(key: string, expireSeconds: number): Promise<number>
  expire(key: string, seconds: number): Promise<void>
  eval(script: string, keys: string[], args: string[]): Promise<unknown>
}

class MemoryRedis implements Redis {
  async get(key: string): Promise<string | null> {
    const entry = memoryStore.get(key)
    if (!entry) return null
    if (Date.now() > entry.expiresAt) {
      memoryStore.delete(key)
      return null
    }
    return entry.value
  }

  async set(key: string, value: string, opts?: { ex?: number; nx?: boolean }): Promise<boolean> {
    const existing = memoryStore.get(key)
    if (opts?.nx && existing && Date.now() <= existing.expiresAt) return false
    memoryStore.set(key, {
      value,
      expiresAt: opts?.ex ? Date.now() + opts.ex * 1000 : Infinity,
    })
    return true
  }

  async del(key: string): Promise<void> {
    memoryStore.delete(key)
  }

  async incr(key: string): Promise<number> {
    const entry = memoryStore.get(key)
    if (!entry || Date.now() > entry.expiresAt) {
      memoryStore.set(key, { value: '1', expiresAt: Infinity })
      return 1
    }
    const num = (parseInt(entry.value) || 0) + 1
    entry.value = String(num)
    return num
  }

  async incrWithExpire(key: string, expireSeconds: number): Promise<number> {
    const entry = memoryStore.get(key)
    const now = Date.now()
    if (!entry || now > entry.expiresAt) {
      memoryStore.set(key, { value: '1', expiresAt: now + expireSeconds * 1000 })
      return 1
    }
    // Fixed window: keep the original expiry (see MERGED_RATELIMIT_SCRIPT).
    const num = (parseInt(entry.value) || 0) + 1
    entry.value = String(num)
    return num
  }

  async expire(key: string, seconds: number): Promise<void> {
    const val = await this.get(key)
    if (val !== null) {
      memoryStore.set(key, { value: val, expiresAt: Date.now() + seconds * 1000 })
    }
  }

  async eval(_script: string, _keys: string[], _args: string[]): Promise<unknown> {
    // Not supported in memory fallback
    return null
  }
}

class UpstashRedis implements Redis {
  constructor(private env: Env) {}

  async get(key: string): Promise<string | null> {
    const resp = await redisCommand(this.env, ['GET', key])
    if (!resp.ok) return null
    const data = await resp.json() as any
    return data.result
  }

  async set(key: string, value: string, opts?: { ex?: number; nx?: boolean }): Promise<boolean> {
    const command = ['SET', key, value]
    if (opts?.ex) command.push('EX', String(opts.ex))
    if (opts?.nx) command.push('NX')

    const resp = await redisCommand(this.env, command)
    if (!resp.ok) return false
    const data = await resp.json() as any
    return data.result === 'OK'
  }

  async del(key: string): Promise<void> {
    await redisCommand(this.env, ['DEL', key])
  }

  async incr(key: string): Promise<number> {
    const resp = await redisCommand(this.env, ['INCR', key])
    if (!resp.ok) return 0
    const data = await resp.json() as any
    return data.result || 0
  }

  async incrWithExpire(key: string, expireSeconds: number): Promise<number> {
    // Fixed window: TTL only on creation (see MERGED_RATELIMIT_SCRIPT).
    const script = 'local n = redis.call("INCR", KEYS[1]) if n == 1 or redis.call("TTL", KEYS[1]) == -1 then redis.call("EXPIRE", KEYS[1], ARGV[1]) end return n'
    const result = await this.eval(script, [key], [String(expireSeconds)])
    return parseInt(String(result ?? '0')) || 0
  }

  async expire(key: string, seconds: number): Promise<void> {
    await redisCommand(this.env, ['EXPIRE', key, String(seconds)])
  }

  async eval(script: string, keys: string[], args: string[]): Promise<unknown> {
    const resp = await redisCommand(this.env, ['EVAL', script, String(keys.length), ...keys, ...args])
    if (!resp.ok) return null
    const data = await resp.json() as any
    return data.result
  }
}

export function getRedis(env: Env): Redis | null {
  if (redisAvailable(env) && !isRedisDown()) {
    return new UpstashRedis(env)
  }
  return null
}
