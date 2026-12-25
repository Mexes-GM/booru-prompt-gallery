import { Env } from '../types'
import { BooruFactory, isBooruProvider, providerEnv } from '../lib/booru/factory'
import { getRedis } from '../lib/redis'
import { checkCircuitOpen, recordOutcome } from '../lib/circuit-breaker'
import { coalesce, peekCache } from '../lib/coalesce'
import { MERGED_RATELIMIT_SCRIPT } from '../lib/constants'
import { jsonResponse, errorResponse, getClientIp } from '../utils'
import { getSupabase } from '../lib/supabase'
import { isBlocked, markBlocked, clearBlocked } from '../lib/rate-limit-cache'
import type { BooruPost } from '../lib/booru/types'
import { logger, logRateLimitBlock } from '../logger'
import { UpstreamError, toClientError } from '../lib/upstream'
import { WORKER_LIMITS } from '../lib/limits'
import { resolveRateLimitUserId } from '../lib/rate-limit-identity'

const ORDERS = ['popular', 'recent', 'random'] as const
type Order = (typeof ORDERS)[number]

// The client stops at 35 pages per session; Gelbooru/Rule34 reject deep pids
// (pid * limit > 20000) and Danbooru caps non-Gold users at page 1000.
const MAX_PAGE = 200
const MAX_TAGS_LENGTH = 500
const SEED_RE = /^[\w-]{1,40}$/

const NO_STORE = { 'Cache-Control': 'no-store', 'CDN-Cache-Control': 'no-store' }

export async function postsHandler(
  request: Request,
  env: Env,
  ctx: ExecutionContext
): Promise<Response> {
  const url = new URL(request.url)
  const rawProvider = url.searchParams.get('provider') || 'danbooru'
  const rawOrder = url.searchParams.get('order') || 'popular'
  const rawPage = url.searchParams.get('page') || '1'
  const tags = (url.searchParams.get('tags') || '').trim()
  const seed = url.searchParams.get('seed') || ''

  // Validate first: bad values reach the provider (`pid=NaN`), throw in the
  // factory (500) and mint unbounded distinct cache keys.
  if (!isBooruProvider(rawProvider)) {
    return errorResponse('Unknown provider', 400, NO_STORE)
  }
  if (!(ORDERS as readonly string[]).includes(rawOrder)) {
    return errorResponse('Unknown order', 400, NO_STORE)
  }
  const pageNum = Number(rawPage)
  if (!Number.isInteger(pageNum) || pageNum < 1 || pageNum > MAX_PAGE) {
    return errorResponse(`page must be an integer between 1 and ${MAX_PAGE}`, 400, NO_STORE)
  }
  if (tags.length > MAX_TAGS_LENGTH) {
    return errorResponse('Search is too long', 400, NO_STORE)
  }
  if (seed && !SEED_RE.test(seed)) {
    return errorResponse('Invalid seed', 400, NO_STORE)
  }
  const providerType = rawProvider
  const order = rawOrder as Order
  const page = String(pageNum)

  const redis = getRedis(env)
  const cacheKey = `${providerType}-${tags}-${page}-${order}${seed ? `-${seed}` : ''}`
  const cacheDuration = 600

  // This colo's Cache API answers repeats with no Upstash command. Keyed on the
  // validated params only, so junk query params cannot bust it.
  const edgeCacheKey = new Request(
    new URL(`/__cache/posts?${new URLSearchParams({ provider: providerType, tags, page, order, seed })}`, request.url).toString()
  )
  const edgeCached = await caches.default.match(edgeCacheKey)
  if (edgeCached) return edgeCached

  // No ETag: one embedding the raw tags makes the Headers constructor throw on
  // non-Latin-1 tags (e.g. a Japanese character name).
  const respondAndCache = (posts: BooruPost[]): Response => {
    const response = jsonResponse(posts, 200, {
      'Cache-Control': `public, s-maxage=${cacheDuration}, stale-while-revalidate=${cacheDuration * 2}`,
      'CDN-Cache-Control': `public, s-maxage=${cacheDuration * 2}`,
      'X-Total-Count': String(posts.length),
    })
    ctx.waitUntil(caches.default.put(edgeCacheKey, response.clone()))
    return response
  }

  // A cache hit never reaches the origin, so it skips the Redis protections.
  // A seeded page is one visitor's own shuffle: nobody else asks for that key, so
  // storing it in Redis only costs commands (the edge cache above covers repeats).
  const sharedCache = seed ? null : redis
  const cachedPosts = await peekCache<BooruPost[]>(sharedCache, `posts:${cacheKey}`)
  if (cachedPosts) {
    return respondAndCache(cachedPosts)
  }

  // Every provider gets a per-IP limit; Danbooru also a global one.
  if (redis) {
    const clientIp = getClientIp(request)
    const isDanbooru = providerType === 'danbooru'
    const limits = isDanbooru ? WORKER_LIMITS.postsDanbooru : WORKER_LIMITS.postsOther
    const userId = await resolveRateLimitUserId(request, env)
    const authed = Boolean(userId)
    const keyType: 'authed' | 'anon' = authed ? 'authed' : 'anon'
    const perIpMax = authed ? limits.perIp.max * (limits.authedMultiplier ?? 1) : limits.perIp.max
    const userKey = authed ? `ratelimit:booru:authed:${userId}` : `ratelimit:booru:${clientIp}`
    const tooMany = () => errorResponse(
      'Too many requests. Please wait before loading more posts.',
      429,
      { 'Retry-After': '10', ...NO_STORE }
    )

    if (isBlocked(userKey)) return tooMany()

    let userCount: number
    let globalCount = 0
    if (isDanbooru) {
      const result = await redis.eval(MERGED_RATELIMIT_SCRIPT, [userKey, 'ratelimit:danbooru:global:posts'], [String(limits.perIp.windowS)]) as number[]
      userCount = result?.[0] ?? 0
      globalCount = result?.[1] ?? 0
    } else {
      userCount = await redis.incrWithExpire(userKey, limits.perIp.windowS)
    }

    if (userCount > perIpMax) {
      markBlocked(userKey, limits.perIp.windowS)
      logRateLimitBlock(request, { surface: 'posts', keyType, scope: 'per-ip', origin: providerType })
      return tooMany()
    }
    clearBlocked(userKey)

    if (isDanbooru && globalCount > WORKER_LIMITS.postsDanbooru.global.max) {
      logRateLimitBlock(request, { surface: 'posts', keyType, scope: 'global', origin: 'danbooru' })
      return errorResponse(
        'Danbooru requests are temporarily throttled. Please wait a moment.',
        429,
        { 'Retry-After': '2', ...NO_STORE }
      )
    }
  }

  let observedCircuitState: 'closed' | 'open' | 'half-open' = 'closed'
  if (providerType === 'danbooru' && redis) {
    const circuit = await checkCircuitOpen(redis, 'danbooru-api')
    observedCircuitState = circuit.state
    if (circuit.open) {
      logRateLimitBlock(request, { surface: 'posts', keyType: 'anon', scope: 'circuit', origin: 'danbooru' })
      return errorResponse(
        'Danbooru is saturated. Please wait before retrying.',
        429,
        { 'Retry-After': String(circuit.retryAfter), ...NO_STORE }
      )
    }
  }

  try {
    const provider = BooruFactory.getProvider(providerType, providerEnv(env), getSupabase(env))

    const fetcher = () => provider.search({ tags, page, order })
    const posts = await coalesce(sharedCache, `posts:${cacheKey}`, fetcher, cacheDuration)

    if (providerType === 'danbooru' && redis) {
      await recordOutcome(redis, 'danbooru-api', observedCircuitState)
    }

    return respondAndCache(posts)
  } catch (error) {
    logger.error('provider_fetch_error', {
      provider: providerType,
      status: error instanceof UpstreamError ? error.status : undefined,
      message: error instanceof Error ? error.message.substring(0, 200) : String(error),
    })

    // Only provider-side failures (5xx/429/timeout) count toward the breaker.
    if (providerType === 'danbooru' && redis) {
      await recordOutcome(redis, 'danbooru-api', observedCircuitState, error)
    }

    const clientError = toClientError(error)
    return errorResponse(clientError.message, clientError.status, {
      ...NO_STORE,
      ...(clientError.retryAfter ? { 'Retry-After': String(clientError.retryAfter) } : {}),
    })
  }
}
