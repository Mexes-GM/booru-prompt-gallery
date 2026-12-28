import useSWRInfinite from 'swr/infinite'
import { BooruPost, isAibooruPost as checkIsAibooruPost } from './booru/types'
import { prefetchTagCounts } from '@/hooks/use-tag-counts'
import { splitCommaSeparatedTags } from './utils/tag-utils'
import { PROVIDER_URLS } from '@/lib/constants'
import { apiUrl, urlHasHost } from './booru/urls'
import { buildBooruQuery, createPostsKey } from './booru/posts-key'
import { takePrefetchedPosts } from './booru/posts-prefetch'
import { getAuthHeader } from './booru/auth-header'
import { transformAibooruPost, transformDanbooruPost, transformE621Posts } from './booru/post-transformers'
import { relaxScoreFloorInUrl, SCORE_FLOOR_BY_PROVIDER, type BooruProvider as TagLimitsBooruProvider, type ScoreTier } from './booru/tag-limits'
import { sitePacer } from './booru/request-pacer'

export { apiUrl }
export type { BooruPost }

export const isAibooruPost = checkIsAibooruPost

export type BooruProvider = 'danbooru' | 'aibooru' | 'rule34' | 'e621' | 'floofgens' | 'gelbooru'

// Aibooru prompts sometimes arrive as JSON (plain or NovelAI v4 shape) instead of text.
const cleanPromptData = (promptData: string): string => {
  try {
    const parsed = JSON.parse(promptData)
    if (typeof parsed === 'object' && parsed.prompt) {
      return parsed.prompt
    }
    if (parsed.v4_prompt?.caption?.base_caption) {
      return parsed.v4_prompt.caption.base_caption
    }
    if (typeof parsed === 'string') {
      return parsed
    }
    return promptData
  } catch {
    return promptData
  }
}

const removeDuplicateTags = (prompt: string): string => {
  const tags = prompt.split(',').map(tag => tag.trim())
  const uniqueTags = [...new Set(tags)]
  return uniqueTags.join(', ')
}

export const removeLoRaTags = (prompt: string): string => {
  return prompt
    .replace(/<lora:[^>]+>/g, '') // <lora:name:weight>
    .replace(/<segment:[^>]+>/g, '') // <segment:yolo-face.pt, 0.6, 0.6//cid=11>
    .replace(/,\s*,/g, ',').trim()
}

const escapeRegex = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

const QUALITY_WORDS = new Set(['detailed', 'ultra', 'extremely', 'highly', 'very', 'best', 'high', 'highest', 'amazing', 'quality', 'masterpiece'])
const DETAIL_BODY_PARTS = ['eyes', 'face', 'hair', 'hands', 'body', 'skin', 'lips', 'nose']

export const removeQualityTags = (prompt: string): string => {
  const qualityTags = [
    'masterpiece',
    'best quality',
    'high quality',
    'highest quality',
    'amazing quality',
    'very aesthetic',
    'detailed',
    'beautiful color',
    'absurdres',
    'sensitive',
    'high_quality',
    'highres',
    'high_detail',
    'beautiful',
    '8k',
    'HDR',
    'ultra-detailed',
    'ultra detailed',
    'extremely detailed',
    'highly detailed',
    'very detailed',
    'good quality',
    'newest',
    'very awa',
    'quality details',
    '32k',
    'high resolution',
    'score_9',
    'score_8_up',
    'score_7_up',
    'score_6_up',
    'score_5_up',
    'score_4_up',
    'score_8',
    'score_7'
  ]

  // (tag:1.2), (tag:1.) and (tag) go first, so the split below sees no weight wrappers.
  let result = prompt
  qualityTags.forEach(tag => {
    const weightedRegex = new RegExp(`\\(\\s*${escapeRegex(tag)}\\s*:\\s*[0-9]*\\.?[0-9]*\\s*\\)`, 'gi')
    result = result.replace(weightedRegex, '')
    const simpleParenRegex = new RegExp(`\\(\\s*${escapeRegex(tag)}\\s*\\)`, 'gi')
    result = result.replace(simpleParenRegex, '')
  })

  let tags = splitCommaSeparatedTags(result)
  tags = tags.filter(tag => {
    const lowerTag = tag.toLowerCase()

    if (qualityTags.some(qualityTag => lowerTag === qualityTag.toLowerCase())) {
      return false
    }

    // "detailed" plus another quality word is pure quality; "detailed eyes" is kept unless
    // an "ultra/extremely/highly detailed" tag already covers it.
    const tagWords = lowerTag.split(' ')
    if (tagWords.includes('detailed')) {
      const hasOtherQualityWords = tagWords.some(word =>
        QUALITY_WORDS.has(word) && word !== 'detailed'
      )
      if (hasOtherQualityWords) {
        return false
      }
      if (tagWords.length === 2 && tagWords[0] === 'detailed' && DETAIL_BODY_PARTS.includes(tagWords[1])) {
        const hasUltraDetailed = tags.some(otherTag =>
          otherTag.toLowerCase().includes('ultra detailed') ||
          otherTag.toLowerCase().includes('extremely detailed') ||
          otherTag.toLowerCase().includes('highly detailed')
        )
        if (hasUltraDetailed) {
          return false
        }
      }
    }

    return true
  })

  result = tags.join(', ')
  qualityTags.forEach(tag => {
    const regex = new RegExp(`\\b${escapeRegex(tag)}\\b`, 'gi')
    result = result.replace(regex, '')
  })

  result = result
    .replace(/,\s*,+/g, ',')           // Multiple consecutive commas
    .replace(/,\s*,/g, ',')            // Double commas with spaces
    .replace(/\s*,\s*,\s*/g, ', ')     // Multiple commas with various spacing
    .replace(/^\s*,+\s*|\s*,+\s*$/g, '') // Leading/trailing commas
    .replace(/\s+/g, ' ')              // Multiple spaces
    .replace(/,\s*$/g, '')             // Trailing comma
    .replace(/^\s*,\s*/g, '')          // Leading comma with any spaces
    .replace(/>\s*,\s*/g, '> ')        // LoRa tag followed by a comma
    .trim()

  return result
}

export const getPromptFromPost = (post: BooruPost): string | null => {
  if (isAibooruPost(post) && post.ai_metadata?.prompt) {
    return removeDuplicateTags(cleanPromptData(post.ai_metadata.prompt))
  }
  return null
}

// Dedupes identical requests (Strict Mode double render, filter churn); a settled
// promise is kept 5s so rapid re-renders reuse it.
const inflightRequests = new Map<string, Promise<BooruPost[]>>()

// While state settles (default filter, saved preference, random seed) SWR can fire
// several page-1 URLs within 100ms; they are serialized 1s apart so they never burst
// through Danbooru's 10 req/s limit.
let page1Chain: Promise<unknown> = Promise.resolve()
const PAGE1_SPACING_MS = 1000
// When the last one settled, on the monotonic clock: a change of the system time can't shorten the gap.
let page1SettledAt = -Infinity

const waitForPage1Turn = async () => {
  const wait = Math.min(PAGE1_SPACING_MS, Math.ceil(page1SettledAt + PAGE1_SPACING_MS - performance.now()))
  if (wait > 0) await new Promise(r => setTimeout(r, wait))
}

// A page under a quarter of the per-page size (60) was cut short by the score:>=N floor
// rather than being the naturally shorter last page.
const RELAX_MIN_RESULTS = 15

const detectProviderFromUrl = (url: string): TagLimitsBooruProvider | null => {
  if (url.startsWith(PROVIDER_URLS.AIBOORU)) return 'aibooru'
  if (urlHasHost(url, 'danbooru.donmai.us')) return 'danbooru'
  if (urlHasHost(url, 'e621.net')) return 'e621'
  if (urlHasHost(url, 'floofgens.net')) return 'floofgens'
  if (url.includes('/api/posts')) {
    if (url.includes('provider=gelbooru')) return 'gelbooru'
    if (url.includes('provider=rule34')) return 'rule34'
    if (url.includes('provider=e621')) return 'e621'
    if (url.includes('provider=floofgens')) return 'floofgens'
    if (url.includes('provider=aibooru')) return 'aibooru'
    return 'danbooru'
  }
  return null
}

// Strongest floor first; tiers never share a number in SCORE_FLOOR_BY_PROVIDER.
const detectActiveScoreTier = (url: string, provider: TagLimitsBooruProvider): ScoreTier | null => {
  const floors = SCORE_FLOOR_BY_PROVIDER[provider]
  if (!floors) return null
  for (const tier of ['best', 'great', 'good'] as const) {
    const floor = floors[tier]
    const rawPattern = new RegExp(`score:>=${floor}(?=[\\s+&]|%20|$)`, 'i')
    const encodedPattern = new RegExp(`score(?:%3A|:)(?:%3E%3D|>=|%3E=|>%3D)${floor}(?=[\\s+&]|%20|$)`, 'i')
    if (rawPattern.test(url) || encodedPattern.test(url)) return tier
  }
  return null
}

// Retry-After header (exposed by the Worker), then a JSON `retryAfter`, else 5s; capped at 30s.
const getRetryAfterSeconds = async (res: Response): Promise<number> => {
  const header = Number(res.headers.get('Retry-After'))
  if (Number.isFinite(header) && header > 0) return Math.min(header, 30)
  try {
    const body = await res.json()
    if (typeof body?.retryAfter === 'number' && body.retryAfter > 0) return Math.min(body.retryAfter, 30)
  } catch { /* not JSON */ }
  return 5
}

const TRANSIENT_STATUSES = new Set([502, 503, 504])

// Raw Danbooru/Aibooru rows: drop deleted, file-less, tag-less and video posts.
const isUsablePost = (post: { id?: unknown; file_url?: string; large_file_url?: string; tag_string?: string; tags?: unknown }) =>
  post && post.id &&
  (post.file_url || post.large_file_url) &&
  !post.file_url?.includes("deleted") &&
  (post.tag_string || post.tags) &&
  !post.file_url?.match(/\.(mp4|webm|avi|mov|mkv)$/i)

const fetcher = async (url: string, skipPage1Queue = false) => {
  const inflight = inflightRequests.get(url)
  if (inflight) {
    return inflight
  }

  const isDanbooruApi = url.includes('/api/posts') || urlHasHost(url, 'danbooru.donmai.us')
  const isDanbooruPage1 = isDanbooruApi && url.includes('page=1')

  const doFetch = async (): Promise<BooruPost[]> => {
    // The only client-side retry layer (SWR's is off): one retry for a network error, a 429,
    // or a transient 5xx from a direct provider call. Worker 5xx are not retried: the Worker
    // already retried the provider, and stacked layers multiply upstream calls.
    const MAX_RETRIES = 1

    for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
      try {
        const isDirectAibooru = url.startsWith(PROVIDER_URLS.AIBOORU)
        // The auth token (adaptive limits per user) goes only to our own /api/posts: on a
        // direct booru call an Authorization header forces a CORS preflight those APIs reject.
        const isOwnInfra = url.includes('/api/posts')
        const authHeader = isOwnInfra ? await getAuthHeader() : {}

        // No 'User-Agent': it is a forbidden header, and Firefox puts it in the CORS
        // preflight, which fails unless Access-Control-Allow-Headers matches exactly.
        const headers: HeadersInit = isDirectAibooru
          ? {}
          : {
            'Accept': 'application/json',
            ...authHeader,
          }

        // A first page prefetched before the gallery chunk loaded stands in for attempt 0.
        // Anonymous only: the prefetch was sent without an Authorization header.
        const prefetched = attempt === 0 && Object.keys(authHeader).length === 0
          ? takePrefetchedPosts(url)
          : undefined
        const res = await (prefetched ?? fetch(url, { headers }))

        if (res.status === 429 && attempt < MAX_RETRIES) {
          const retryAfter = await getRetryAfterSeconds(res)
          await new Promise(r => setTimeout(r, retryAfter * 1000))
          continue
        }

        // Direct provider calls have no server-side retry layer.
        if (!isOwnInfra && TRANSIENT_STATUSES.has(res.status) && attempt < MAX_RETRIES) {
          await new Promise(r => setTimeout(r, 2000))
          continue
        }

        if (!res.ok) {
          const error = new Error('Failed to fetch data') as Error & { info?: unknown; status?: number }
          try { error.info = await res.json() } catch { error.info = { message: res.statusText } }
          error.status = res.status
          throw error
        }

        const data = await res.json()

        let resultPosts = data
        let identifiedProvider: 'danbooru' | 'aibooru' | 'e621' | 'floofgens' | null = null

        if (isDirectAibooru) {
          identifiedProvider = 'aibooru'
          resultPosts = Array.isArray(data) ? data.filter(isUsablePost).map(transformAibooruPost) : []
        } else if (urlHasHost(url, 'danbooru.donmai.us') && !url.includes('/api/')) {
          identifiedProvider = 'danbooru'
          resultPosts = Array.isArray(data) ? data.filter(isUsablePost).map(transformDanbooruPost) : []
        } else if (urlHasHost(url, 'e621.net') || urlHasHost(url, 'floofgens.net')) {
          const e621Family = urlHasHost(url, 'floofgens.net') ? 'floofgens' : 'e621'
          identifiedProvider = e621Family
          resultPosts = transformE621Posts(data, e621Family)
        } else if (
          url.includes('/api/posts') ||
          url.includes('/api/favorites') ||
          (url.includes('api/booru/search') && url.includes('provider=danbooru'))
        ) {
          identifiedProvider = 'danbooru'
        }

        if (identifiedProvider && Array.isArray(resultPosts)) {
          queueMicrotask(() => {
            try { prefetchTagCounts(resultPosts as BooruPost[], identifiedProvider) }
            catch (error) { console.error('[ApiClient] Background tag prefetch error:', error) }
          })
        }

        // A page starved by the score floor (niche tag) is retried once a tier lower. An empty
        // page still means "no more results" regardless of the floor.
        if (
          attempt === 0 &&
          Array.isArray(resultPosts) &&
          resultPosts.length > 0 &&
          resultPosts.length < RELAX_MIN_RESULTS
        ) {
          const provider = detectProviderFromUrl(url)
          const activeTier = provider ? detectActiveScoreTier(url, provider) : null
          if (provider && activeTier) {
            const relaxedUrl = relaxScoreFloorInUrl(url, provider, activeTier)
            if (relaxedUrl && relaxedUrl !== url) {
              try {
                // Bypasses the page-1 queue: it would otherwise wait on its own parent request.
                const relaxedPosts = await fetcher(relaxedUrl, true)
                if (Array.isArray(relaxedPosts) && relaxedPosts.length > resultPosts.length) {
                  return relaxedPosts
                }
              } catch {
                // Keep the starved page rather than losing it.
              }
            }
          }
        }

        return resultPosts
      } catch (fetchError: unknown) {
        // TypeError = network failure (connection refused, DNS).
        if (fetchError instanceof TypeError && attempt < MAX_RETRIES) {
          await new Promise(r => setTimeout(r, 2000))
          continue
        }

        if (!(fetchError instanceof Response && fetchError.status === 404)) {
          console.error('[ApiClient] Fetch Error:', fetchError)
        }
        throw fetchError
      }
    }

    throw new Error('Failed to fetch data')
  }

  // A page-1 request waits for the previous one to settle, then for what is left of the 1s since.
  let promise: Promise<BooruPost[]>
  if (isDanbooruPage1 && !skipPage1Queue) {
    promise = page1Chain.then(waitForPage1Turn).then(doFetch)
    page1Chain = promise.then(
      () => { page1SettledAt = performance.now() },
      // Still limited after the retry: the next one waits the full second, however late it comes.
      (error) => { page1SettledAt = error?.status === 429 ? Infinity : performance.now() },
    )
  } else {
    promise = doFetch()
  }

  inflightRequests.set(url, promise)
  // The cleanup chain must not rethrow, or every failed page logs "Uncaught (in promise)".
  const forget = () => {
    setTimeout(() => inflightRequests.delete(url), 5000)
  }
  promise.then(forget, forget)

  return promise
}

export { hasMultipleTags, getProviderTagLimit, isTagCountSupportedProvider, isRandomOrderSafeProvider } from './booru/tag-limits'
export { getFinalQueryTagsWithMeta, detectMisusedMetatags } from './booru/tag-limits'
export type { ScoreTier } from './booru/tag-limits'

export { buildBooruQuery }

/**
 * One page of posts for a query, outside SWR (the same fetcher, retries and
 * request dedupe): Pack Mode reads a cast member's own solo posts with it.
 */
export async function fetchPostsPage(query: Parameters<typeof createPostsKey>[0]): Promise<BooruPost[]> {
  const url = createPostsKey(query)(0, null)
  if (!url) return []
  // A shared in-flight request sends nothing, so it must not spend or wait for a pacer token.
  if (inflightRequests.has(url)) return fetcher(url)
  await sitePacer(query.provider).acquire()
  return fetcher(url)
}

const PAUSED_KEY = () => null

/**
 * `pageOrder`: see PostsQuery in lib/booru/posts-key.ts. `paused`: fetch nothing yet
 * (Pack Mode holds a feed's first page until its pace allows it).
 */
export const useInfinitePosts = (tags: string, ratingFilter: string = 'rating:general', order: string = 'popular', randomSeed?: number, provider: BooruProvider = 'danbooru', hasPrompt: boolean = false, tagCountFilter?: string, scoreTier: ScoreTier = 'off', pageOrder?: number[], paused = false) => {
  return useSWRInfinite<BooruPost[]>(
    paused ? PAUSED_KEY : createPostsKey({ tags, ratingFilter, order, randomSeed, provider, hasPrompt, tagCountFilter, scoreTier, pageOrder }),
    fetcher,
    {
      revalidateFirstPage: false,
      revalidateAll: false,
      persistSize: false,
      revalidateOnFocus: false,
      revalidateOnReconnect: false,
      dedupingInterval: 15000, // random order uses unique seed keys, so it is unaffected
      // Retries live in the fetcher only; stacking SWR's on top multiplied upstream calls.
      shouldRetryOnError: false,
      parallel: false,
    }
  )
}

export { getFavoritesCacheKey, persistToCache } from './favorites/cache'
export type { FavoriteItem } from './favorites/cache'
export { useBooruPostsByIds } from '@/hooks/use-booru-posts-by-ids'

/** Post counts for a batch of character tags; `{}` for providers without a tags endpoint. */
export async function fetchBatchTagCounts(
  tags: string[],
  provider: BooruProvider
): Promise<Record<string, number> | null> {
  if (!tags.length) return {}

  // Gelbooru/Rule34 have no tag count API; character names match Danbooru's, so it stands in.
  const effectiveProvider: BooruProvider =
    (provider === 'gelbooru' || provider === 'rule34') ? 'danbooru' : provider

  if (effectiveProvider !== 'danbooru' && effectiveProvider !== 'aibooru') {
    return {}
  }

  try {
    const params = new URLSearchParams({
      tags: tags.join(','),
      provider: effectiveProvider
    })
    const authHeader = await getAuthHeader()
    const response = await fetch(apiUrl(`/api/booru/tags?${params.toString()}`), { headers: authHeader })
    if (!response.ok) {
      console.error(`Failed to fetch tag counts: ${response.status}`)
      return null
    }
    return await response.json()
  } catch (error) {
    console.error('Error fetching batch tag counts:', error)
    return null
  }
}
