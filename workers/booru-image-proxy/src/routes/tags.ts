import { Env } from '../types'
import { getSupabase } from '../lib/supabase'
import { jsonResponse, getClientIp } from '../utils'
import { memoryRateLimit } from '../lib/rate-limit-cache'
import { WORKER_LIMITS } from '../lib/limits'

interface TagData {
  name: string
  category: number
}

const FALLBACK_TAGS: TagData[] = [
  { name: 'signature', category: 5 },
  { name: 'twitter username', category: 5 },
  { name: 'artist name', category: 1 },
  { name: 'watermark', category: 5 },
  { name: 'copyright', category: 5 },
  { name: 'artist', category: 1 },
  { name: 'unknown artist', category: 1 },
  { name: 'official art', category: 5 },
  { name: 'fan art', category: 5 },
  { name: 'commission', category: 5 },
]

let tagsCache: TagData[] | null = null
let cacheTimestamp = 0
const CACHE_DURATION = 24 * 60 * 60 * 1000

// Same as the unfiltered cache limit below.
const FILTERED_LIMIT = 3000

function toTagData(rows: any[]): TagData[] {
  return rows.map((t: any) => ({
    name: t.name,
    category: parseInt(t.category) || 0,
  }))
}

export async function tagsHandler(
  request: Request,
  env: Env
): Promise<Response> {
  const url = new URL(request.url)
  const category = url.searchParams.get('category')

  // A cached static list that never touches an origin: in-memory limit is enough.
  const clientIp = getClientIp(request)
  const allowed = memoryRateLimit(`tags:${clientIp}`, WORKER_LIMITS.tagsList.perIp.max, WORKER_LIMITS.tagsList.perIp.windowS * 1000)
  if (!allowed) {
    return jsonResponse(
      { error: 'Too many requests. Please wait a moment.' },
      429,
      { 'Retry-After': '10', 'Cache-Control': 'no-store', 'CDN-Cache-Control': 'no-store' }
    )
  }

  try {
    const now = Date.now()

    // A category filter goes into the query: the cache is an arbitrary slice of
    // the table, so filtering it in memory returns a near-random subset.
    const categoryNum = category !== null ? parseInt(category) : NaN
    if (!isNaN(categoryNum)) {
      const supabase = getSupabase(env)
      if (supabase) {
        const { data, error } = await supabase
          .from('auto_suggest_tags')
          .select('name, category')
          .eq('category', categoryNum)
          .order('post_count', { ascending: false })
          .limit(FILTERED_LIMIT)

        if (error) throw error

        const filtered = toTagData(data ?? [])

        return jsonResponse(filtered, 200, {
          'Cache-Control': 'public, s-maxage=86400, stale-while-revalidate=86400',
          'CDN-Cache-Control': 'public, s-maxage=86400',
          'X-Total-Count': String(filtered.length),
        })
      }
      // No Supabase: the fallback list below is still filtered by category.
    }

    if (!tagsCache || now - cacheTimestamp > CACHE_DURATION) {
      const supabase = getSupabase(env)

      if (!supabase) {
        tagsCache = FALLBACK_TAGS
        cacheTimestamp = now
      } else {
        try {
          const { data, error } = await supabase
            .from('auto_suggest_tags')
            .select('name, category')
            .limit(3000)

          if (error) throw error

          if (data && data.length > 0) {
            tagsCache = toTagData(data)
          } else {
            throw new Error('No tags in database')
          }
          cacheTimestamp = now
        } catch (error) {
          console.error('[tags] Supabase fetch failed, using fallback:', error)
          tagsCache = FALLBACK_TAGS
          cacheTimestamp = now
        }
      }
    }

    let filteredTags = tagsCache
    if (category) {
      const catNum = parseInt(category)
      if (!isNaN(catNum)) {
        filteredTags = tagsCache.filter((tag) => tag.category === catNum)
      }
    }

    return jsonResponse(filteredTags, 200, {
      'Cache-Control': 'public, s-maxage=86400, stale-while-revalidate=86400',
      'CDN-Cache-Control': 'public, s-maxage=86400',
      'X-Total-Count': String(filteredTags.length),
    })
  } catch (error) {
    return jsonResponse({ error: 'Internal server error' }, 500, {
      'Cache-Control': 'no-cache',
    })
  }
}
