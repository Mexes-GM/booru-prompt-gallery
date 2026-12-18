import { PROVIDER_URLS, USER_AGENT } from "@/lib/constants"
import { apiUrl, buildDirectDanbooruUrl } from "./urls"
import { E621_POSTS_MODE } from "./e621-format"
import {
  getScoreFloor,
  isTagCountSupportedProvider,
  mapRatingForProvider,
  processTagsForAPI,
  type BooruProvider,
  type ScoreTier,
} from "./tag-limits"

/**
 * Everything that decides a gallery page's URL. No React or SWR here, so the first-page
 * prefetch builds the same URL without pulling gallery code into the first chunk.
 */
export interface PostsQuery {
  tags: string
  ratingFilter: string
  order: string
  randomSeed?: number
  provider: BooruProvider
  hasPrompt: boolean
  tagCountFilter?: string
  scoreTier: ScoreTier
  /**
   * The booru page for each SWR page index (non-random orders), stopping when it runs out:
   * Pack Mode samples pages across the whole result set this way.
   */
  pageOrder?: number[]
}

/**
 * The booru `tags` query (rating, tag count, score floor, the user's tags trimmed to the
 * limit) without the order metatag each provider appends. Other requests against the same
 * result set (Pack Mode's page-range probe) use it to match.
 */
export function buildBooruQuery(tags: string, ratingFilter: string, order: string, provider: BooruProvider, tagCountFilter?: string, scoreTier: ScoreTier = 'off'): string {
  const effectiveRating = mapRatingForProvider(ratingFilter, provider)

  const ratingPart = effectiveRating && effectiveRating !== 'all' ? `${effectiveRating} ` : ''
  const tagCountPart = (tagCountFilter && isTagCountSupportedProvider(provider)) ? `tagcount:>=${tagCountFilter.replace(/\D/g, '')} ` : ''

  const scoreFloor = getScoreFloor(provider, scoreTier)
  const scoreTierPart = scoreFloor != null ? `score:>=${scoreFloor} ` : ''

  // The order metatag appended later takes one slot of the tag limit.
  const systemOrderTagCount = (order === 'popular' || order === 'random') ? 1 : 0
  const processedTags = processTagsForAPI(tags, provider, systemOrderTagCount)

  return processedTags ? `${ratingPart}${tagCountPart}${scoreTierPart}${processedTags}` : `${ratingPart}${tagCountPart}${scoreTierPart}`.trim()
}

/** SWR-infinite key function: the URL for `pageIndex`, or null to stop paging. */
export function createPostsKey({
  tags,
  ratingFilter,
  order,
  randomSeed,
  provider,
  hasPrompt,
  tagCountFilter,
  scoreTier,
  pageOrder,
}: PostsQuery) {
  const query = buildBooruQuery(tags, ratingFilter, order, provider, tagCountFilter, scoreTier)
  const encodedQuery = encodeURIComponent(query)
  const pageAt = (pageIndex: number) => pageOrder ? pageOrder[pageIndex] : pageIndex + 1
  // Random orders always read page 1; a per-page seed keeps the SWR keys unique.
  const isRandomOrder = order === 'random' || /order:random|random:\d+/i.test(tags)

  return (pageIndex: number, previousPageData: unknown[] | null): string | null => {
    if (previousPageData && previousPageData.length === 0) {
      return null
    }
    if (pageOrder && pageIndex >= pageOrder.length) return null

    // Aibooru: fetched from the browser, since Vercel's IPs are blocked.
    if (provider === 'aibooru') {
      const promptFilter = hasPrompt ? 'has:prompt' : ''
      let finalTags: string

      // The raw query: URLSearchParams encodes it.
      if (order === 'recent') {
        finalTags = [query, promptFilter].filter(Boolean).join(' ').trim()
      } else if (order === 'random') {
        const randomCount = "60"
        finalTags = [query, promptFilter, `random:${randomCount}`].filter(Boolean).join(' ')
      } else {
        finalTags = [query, promptFilter, 'order:rank'].filter(Boolean).join(' ')
      }

      const isRandom = order === 'random'
      const effectivePage = isRandom ? "1" : pageAt(pageIndex).toString()

      const params = new URLSearchParams({
        limit: "60",
        only: "id,file_url,large_file_url,preview_file_url,tag_string,tag_string_artist,tag_string_character,tag_string_copyright,rating,score,ai_metadata,image_width,image_height",
        page: effectivePage,
        tags: finalTags
      })

      if (isRandom) {
        params.append("seed", `${randomSeed}_${pageIndex}`)
      }

      return `${PROVIDER_URLS.AIBOORU}/posts.json?${params.toString()}`
    }

    // Danbooru and the e621 engine are fetched from the browser: each user's own IP gets
    // the per-IP rate limit, instead of sharing ours.
    if (provider === 'danbooru') {
      const effectivePage = isRandomOrder ? 1 : pageAt(pageIndex)
      return buildDirectDanbooruUrl(query, String(effectivePage), order, randomSeed, pageIndex)
    }

    if (provider === 'e621' || provider === 'floofgens') {
      const effectivePage = isRandomOrder ? "1" : pageAt(pageIndex).toString()
      // Without an order metatag the engine returns its newest posts.
      const orderTag = order === 'random' ? 'order:random' : order === 'popular' ? 'order:rank' : ''
      const params = new URLSearchParams({
        limit: "60",
        page: effectivePage,
        tags: [query, orderTag].filter(Boolean).join(' '),
        // Tags grouped by category (lib/booru/e621-format.ts).
        mode: E621_POSTS_MODE,
        _client: USER_AGENT,
      })
      if (isRandomOrder) {
        params.append("seed", `${randomSeed}_${pageIndex}`)
      }
      return `${provider === 'floofgens' ? PROVIDER_URLS.FLOOFGENS : PROVIDER_URLS.E621}/posts.json?${params.toString()}`
    }

    // Other providers go through the Worker.
    const effectivePage = isRandomOrder ? 1 : pageIndex + 1
    const baseUrl = apiUrl(`/api/posts?page=${effectivePage}&tags=${encodedQuery}&order=${order}&provider=${provider}`)
    const seedParam = isRandomOrder && randomSeed ? `&seed=${randomSeed}_${pageIndex}` : ''
    return `${baseUrl}${seedParam}`
  }
}
