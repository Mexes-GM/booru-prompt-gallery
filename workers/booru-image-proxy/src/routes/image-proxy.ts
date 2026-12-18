// Image proxy with Cloudflare edge caching.
import { memoryRateLimit } from '../lib/rate-limit-cache'
import {
  USER_AGENT,
  getDanbooruUserAgent,
  isAllowedImageHost,
  isDanbooruHost,
  isMediaContentType,
  refererForImageHost,
} from '../lib/constants'
import { logRateLimitBlock } from '../logger'
import { WORKER_LIMITS } from '../lib/limits'
import { ALLOWED_ORIGINS, isAllowedOrigin } from '../utils'

const UPSTREAM_TIMEOUT_MS = 15_000

function isOriginAllowed(origin: string, referer: string): boolean {
  return isAllowedOrigin(origin) || isAllowedOrigin(referer)
}

const RATE_LIMIT_MAX = WORKER_LIMITS.image.perIp.max
const GLOBAL_RATE_LIMIT_MAX = WORKER_LIMITS.image.global.max
const GLOBAL_RATE_WINDOW = WORKER_LIMITS.image.global.windowS
const PER_IP_RATE_WINDOW = WORKER_LIMITS.image.perIp.windowS

function jsonError(body: object, status: number, allowedOrigin: string): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': allowedOrigin },
  })
}

function getClientId(request: Request): string {
  const ip = request.headers.get('cf-connecting-ip') || 'unknown'
  const origin = request.headers.get('Origin') || 'no-origin'
  return `${ip}::${origin}`
}

export async function imageProxyHandler(
  request: Request,
  env: Record<string, string | undefined>,
  ctx: ExecutionContext
): Promise<Response> {
  const url = new URL(request.url)
  const imageUrl = url.searchParams.get('url')

  // No url param = health check (always allowed, no origin check needed)
  if (!imageUrl) {
    return new Response(JSON.stringify({ status: 'ok', worker: 'booru-image-proxy' }), {
      status: 200,
      headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
    })
  }

  // The gallery's no-referrer <img> tags send no Origin or Referer, but browsers
  // always send Sec-Fetch-Dest and page scripts cannot forge it. Non-browser
  // clients can, so this only gates other websites; the rate limits below are
  // the access control.
  const origin = request.headers.get('Origin') || ''
  const referer = request.headers.get('Referer') || ''
  const secFetchDest = request.headers.get('Sec-Fetch-Dest') || ''
  const isBrowserImg = secFetchDest === 'image'
  const isAllowed = isOriginAllowed(origin, referer) || isBrowserImg
  const allowedOrigin = origin && isOriginAllowed(origin, referer) ? origin : ALLOWED_ORIGINS[0]

  if (!isAllowed) return jsonError({ error: 'Unauthorized origin' }, 403, allowedOrigin)

  let parsedUrl: URL
  try {
    parsedUrl = new URL(imageUrl)
  } catch {
    return jsonError({ error: 'Invalid URL' }, 400, allowedOrigin)
  }

  if (parsedUrl.protocol !== 'https:' || !isAllowedImageHost(parsedUrl.hostname)) {
    return jsonError({ error: 'Domain not allowed' }, 403, allowedOrigin)
  }

  // Keyed on the target URL only, so extra query params cannot bypass the cache.
  const cache = caches.default
  const cacheUrl = new URL(request.url)
  cacheUrl.search = new URLSearchParams({ url: parsedUrl.toString() }).toString()
  const cacheKey = cacheUrl.toString()
  const cached = await cache.match(cacheKey)
  if (cached) return cached

  // Cache misses only, counted in memory: the busiest path, and one Upstash
  // command per miss would outrun the monthly allowance.
  const clientId = getClientId(request)

  if (!memoryRateLimit(`imageproxy:${clientId}`, RATE_LIMIT_MAX, PER_IP_RATE_WINDOW * 1000)) {
    logRateLimitBlock(request, { surface: 'image', keyType: 'anon', scope: 'per-ip', origin: parsedUrl.hostname })
    return new Response(JSON.stringify({ error: 'Too many image requests. Please wait a moment.', retryAfter: PER_IP_RATE_WINDOW }), {
      status: 429,
      headers: {
        'Content-Type': 'application/json',
        'Access-Control-Allow-Origin': allowedOrigin,
        'Retry-After': String(PER_IP_RATE_WINDOW),
        'X-RateLimit-Limit': String(RATE_LIMIT_MAX),
        'X-RateLimit-Remaining': '0',
      },
    })
  }

  if (!memoryRateLimit('imageproxy:global', GLOBAL_RATE_LIMIT_MAX, GLOBAL_RATE_WINDOW * 1000)) {
    logRateLimitBlock(request, { surface: 'image', keyType: 'anon', scope: 'global', origin: parsedUrl.hostname })
    return new Response(JSON.stringify({
      error: 'Image proxy is temporarily under heavy load. Please try again in a moment.',
      retryAfter: GLOBAL_RATE_WINDOW,
    }), {
      status: 429,
      headers: {
        'Content-Type': 'application/json',
        'Access-Control-Allow-Origin': allowedOrigin,
        'Retry-After': String(GLOBAL_RATE_WINDOW),
        'X-RateLimit-Limit': String(GLOBAL_RATE_LIMIT_MAX),
        'X-RateLimit-Remaining': '0',
      },
    })
  }

  try {
    const isDanbooru = isDanbooruHost(parsedUrl.hostname)

    // Image files need no credentials: the Danbooru API key is never sent here.
    const headers: Record<string, string> = {
      'User-Agent': isDanbooru ? getDanbooruUserAgent(env.DANBOORU_USERNAME) : USER_AGENT,
      'Accept': 'image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8',
      // cdn.donmai.us is also behind Cloudflare, whose WAF blocks Worker
      // (Cloudflare IP) fetches without CDN-Loop. The Sec-Fetch headers make it
      // look like a browser image load for origin WAF rules.
      'CDN-Loop': 'cloudflare',
      'Sec-Fetch-Dest': 'image',
      'Sec-Fetch-Mode': 'no-cors',
      'Sec-Fetch-Site': 'same-origin',
    }
    const referer = refererForImageHost(parsedUrl.hostname)
    if (referer) headers['Referer'] = referer

    const fetchImage = (target: string) =>
      fetch(target, {
        headers,
        redirect: 'follow',
        signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
        // Best-effort: fetch from origin, possibly via a different egress path,
        // to dodge the same cross-Cloudflare 403s.
        cf: {
          cacheEverything: false,
          cacheTtl: 0,
        },
      })

    let response = await fetchImage(parsedUrl.toString())

    // Fallback: /samples/ → /images/ (same host, so still on the allow-list)
    if (!response.ok && parsedUrl.pathname.includes('/samples/')) {
      await response.body?.cancel()
      const fallbackUrl = parsedUrl.toString()
        .replace('/samples/', '/images/')
        .replace(/\/sample_([^/]+)$/, '/$1')
      response = await fetchImage(fallbackUrl)
    }

    if (!response.ok) {
      await response.body?.cancel()
      return jsonError({ error: `Upstream error: ${response.status}` }, response.status >= 500 ? 502 : response.status, allowedOrigin)
    }

    if (!isMediaContentType(response.headers.get('content-type'))) {
      await response.body?.cancel()
      return jsonError({ error: 'Upstream did not return an image' }, 502, allowedOrigin)
    }

    const contentType = response.headers.get('content-type') || 'image/jpeg'

    const proxyResponse = new Response(response.body, {
      status: 200,
      headers: {
        'Content-Type': contentType,
        // Booru files are content-addressed (hashed filenames) and never change.
        'Cache-Control': 'public, max-age=2592000, s-maxage=2592000, stale-while-revalidate=86400, immutable',
        'Access-Control-Allow-Origin': allowedOrigin,
        'X-RateLimit-Limit': String(RATE_LIMIT_MAX),
        'X-Content-Type-Options': 'nosniff',
      },
    })

    ctx.waitUntil(cache.put(cacheKey, proxyResponse.clone()))
    return proxyResponse
  } catch (err) {
    const timedOut = err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError')
    return jsonError({ error: timedOut ? 'Image fetch timed out' : 'Failed to fetch image' }, timedOut ? 504 : 502, allowedOrigin)
  }
}
