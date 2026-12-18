import type { HTMLAttributeReferrerPolicy } from "react"

// Image routing per booru:
//   Aibooru, e621, Floofgens: direct <img> (permissive CORS, no Referer needed).
//   Danbooru: donmai's Cloudflare WAF blocks cross-origin browser loads for everyone and
//     cross-Cloudflare Worker fetches, so CloudFront when configured, else /api/download
//     (Netlify's AWS IP reaches it).
//   Gelbooru: needs Referer: https://gelbooru.com/ (else a 302 to hotlink.php). CloudFront
//     when configured, else the Worker: every Worker image hit spends the daily Workers
//     request quota, cache hits included.
//   Rule34: the Worker (only the pocket view proxies it).

const CLOUDFLARE_WORKER_URL = process.env.NEXT_PUBLIC_IMAGE_PROXY_URL || ''

const PROXY_AVAILABLE = Boolean(CLOUDFLARE_WORKER_URL)

// CloudFront in front of cdn.donmai.us (Referer injection + edge cache).
const CDN_PROXY_URL = (process.env.NEXT_PUBLIC_CDN_PROXY_URL || '').replace(/\/$/, '')

// CloudFront in front of img4.gelbooru.com; separate so it can be switched off on its own.
const GELBOORU_CDN_URL = (process.env.NEXT_PUBLIC_GELBOORU_CDN_URL || '').replace(/\/$/, '')

const DIRECT_DOMAINS = [
  'aibooru.online',
  'cdn.aibooru.download',
  'e621.net',
  'static1.e621.net',
  'floofgens.net',
  'static1.floofgens.net',
]

const NETLIFY_PROXY_DOMAINS = [
  'cdn.donmai.us',
  'danbooru.donmai.us',
]

function isDomain(url: string, domains: string[]): boolean {
  try {
    const hostname = new URL(url).hostname
    return domains.some(d => hostname === d || hostname.endsWith(`.${d}`))
  } catch {
    return false
  }
}

// weserv.nl (free resize + WebP/AVIF) fetches from its own servers, so only DIRECT_DOMAINS
// qualify: Danbooru's WAF and Gelbooru's Referer check would fail. Opt-in with
// NEXT_PUBLIC_WESERV_ENABLED=1; otherwise URLs are returned untouched.
const WESERV_ENABLED = process.env.NEXT_PUBLIC_WESERV_ENABLED === '1'
const WESERV_BASE = 'https://images.weserv.nl/'

interface ImageOptimizeOptions {
  /** Target width in px. Images are never upscaled (`we` flag). */
  width?: number
  height?: number
  format?: 'webp' | 'avif' | 'jpg' | 'png' | 'original'
  /** Quality 1-100 (ignored for png). Default 80. */
  quality?: number
  /** Default 'inside' (preserve aspect ratio, no crop). */
  fit?: 'cover' | 'contain' | 'fill' | 'inside' | 'outside'
}

function canUseWeserv(url: string): boolean {
  if (!WESERV_ENABLED) return false
  if (!/^https?:\/\//i.test(url)) return false
  return isDomain(url, DIRECT_DOMAINS)
}

/** The URL through weserv.nl, or unchanged when weserv is off or can't fetch that origin. */
function optimizeImageUrl(url: string, opts: ImageOptimizeOptions = {}): string {
  if (!url || !canUseWeserv(url)) return url

  // weserv canonical form: drop the scheme, prefix https sources with `ssl:`.
  const stripped = url.replace(/^https:\/\//i, 'ssl:').replace(/^http:\/\//i, '')

  const params = new URLSearchParams()
  params.set('url', stripped)
  if (opts.width) params.set('w', String(opts.width))
  if (opts.height) params.set('h', String(opts.height))
  params.set('fit', opts.fit ?? 'inside')
  if ((opts.format ?? 'webp') !== 'original') {
    params.set('output', opts.format ?? 'webp')
  }
  params.set('q', String(opts.quality ?? 80))
  // `we` = without enlargement.
  params.set('we', '')

  return `${WESERV_BASE}?${params.toString()}`
}

/** The same path and query on `base` when the URL is exactly on `host`; null otherwise. */
function rehost(imageUrl: string, host: string, base: string): string | null {
  if (!base || !imageUrl) return null
  try {
    const u = new URL(imageUrl)
    if (u.hostname === host) {
      return `${base}${u.pathname}${u.search}`
    }
  } catch {
    // not an absolute URL
  }
  return null
}

/** A cdn.donmai.us URL on the CloudFront host; null when unconfigured or another host. */
export function getDanbooruCdnUrl(imageUrl: string): string | null {
  return rehost(imageUrl, 'cdn.donmai.us', CDN_PROXY_URL)
}

/**
 * An img4.gelbooru.com URL on the CloudFront host; null when unconfigured or another
 * host. img4 is the only host the Gelbooru API returns today, old posts and videos too.
 */
export function getGelbooruCdnUrl(imageUrl: string): string | null {
  return rehost(imageUrl, 'img4.gelbooru.com', GELBOORU_CDN_URL)
}

function workerUrl(imageUrl: string): string {
  return `${CLOUDFLARE_WORKER_URL}?url=${encodeURIComponent(imageUrl)}`
}

/**
 * Where to retry a Gelbooru image that failed on CloudFront: the Worker, which
 * also falls back from /samples/ to /images/. Undefined when CloudFront was not
 * used (the first attempt already was the Worker) or no Worker is configured.
 */
export function getGelbooruFallbackUrl(imageUrl: string): string | undefined {
  return PROXY_AVAILABLE && getGelbooruCdnUrl(imageUrl) ? workerUrl(imageUrl) : undefined
}

function proxyUrl(imageUrl: string): string {
  if (isDomain(imageUrl, NETLIFY_PROXY_DOMAINS)) {
    return getDanbooruCdnUrl(imageUrl) ?? `/api/download?url=${encodeURIComponent(imageUrl)}&inline=1`
  }
  if (isDomain(imageUrl, DIRECT_DOMAINS)) return optimizeImageUrl(imageUrl)
  const gelbooruCdnUrl = getGelbooruCdnUrl(imageUrl)
  if (gelbooruCdnUrl) return gelbooruCdnUrl
  if (PROXY_AVAILABLE) return workerUrl(imageUrl)
  return optimizeImageUrl(imageUrl)
}

/**
 * Most CDNs load with no Referer (privacy; the Worker gates on Sec-Fetch-Dest instead).
 * e621's CDN rejects image loads with no Referer at all, so Aibooru and the e621 engine
 * get the default policy, which sends only our origin cross-site.
 */
export function imageReferrerPolicy(provider: string | undefined): HTMLAttributeReferrerPolicy | undefined {
  return provider === 'aibooru' || provider === 'e621' || provider === 'floofgens' ? undefined : 'no-referrer'
}

export function getDanbooruProxyUrl(imageUrl: string): string {
  return proxyUrl(imageUrl)
}

export function getGelbooruProxyUrl(imageUrl: string): string {
  return proxyUrl(imageUrl)
}

/**
 * Thumbnail for a post shown outside its card (Merge and Pack footers). Routes on the
 * image host, not `_provider`: fresh Gelbooru search results have none, saved ones do.
 */
export function getPostThumbnailUrl(imageUrl: string): string {
  if (isDomain(imageUrl, ['gelbooru.com'])) return getGelbooruProxyUrl(imageUrl)
  if (isDomain(imageUrl, NETLIFY_PROXY_DOMAINS)) return getDanbooruProxyUrl(imageUrl)
  return imageUrl
}
