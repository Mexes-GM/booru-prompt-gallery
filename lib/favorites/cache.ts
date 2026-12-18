import type { BooruPost } from "@/lib/booru/types"
import { createClient } from "@/lib/supabase/client"
import { booruPostToCacheRow } from "@/lib/cache-utils"
import { favKey } from "@/lib/favorites-logic"
import { migrateRetiredPost } from "@/lib/booru/retired-providers"

// localStorage cache of favorites posts (no React or SWR).

export interface FavoriteItem {
  id: number
  provider: string
}

const FAV_CACHE_PREFIX = 'booru_fav_cache_'
const MAX_CACHE_ENTRIES = 5
const MAX_CACHE_SIZE = 2_000_000 // 2MB per entry

export function getFavoritesCacheKey(favorites: FavoriteItem[]) {
  if (favorites.length === 0) return null
  const sorted = favorites
    .slice()
    .sort((a, b) => {
      const pDiff = a.provider.localeCompare(b.provider)
      return pDiff !== 0 ? pDiff : a.id - b.id
    })

  let hash = 5381
  for (const f of sorted) {
    const s = `${f.provider}:${f.id}`
    for (let i = 0; i < s.length; i++) {
      hash = ((hash << 5) + hash + s.charCodeAt(i)) | 0
    }
  }
  return `favorites-${favorites.length}-${(hash >>> 0).toString(36)}`
}

export function getCachedFavorites(key: string): BooruPost[] | null {
  if (typeof window === 'undefined') return null
  try {
    const allKeys = Object.keys(localStorage).filter(k => k.startsWith(FAV_CACHE_PREFIX) && k.endsWith(key))
    // Keys carry a timestamp, so the last one sorted is the newest.
    allKeys.sort()
    const raw = allKeys.length > 0 ? localStorage.getItem(allKeys[allKeys.length - 1]) : null
    if (!raw) return null
    const parsed = JSON.parse(raw)
    if (Array.isArray(parsed) && parsed.length > 0) return (parsed as BooruPost[]).map(migrateRetiredPost)
  } catch { /* corrupt entry */ }
  return null
}

export function setCachedFavorites(key: string, data: BooruPost[]): void {
  if (typeof window === 'undefined' || data.length === 0) return
  try {
    const serialized = JSON.stringify(data)
    if (serialized.length > MAX_CACHE_SIZE) return
    localStorage.setItem(`${FAV_CACHE_PREFIX}${Date.now()}_${key}`, serialized)
    const allKeys = Object.keys(localStorage)
      .filter(k => k.startsWith(FAV_CACHE_PREFIX))
      .sort()
    if (allKeys.length > MAX_CACHE_ENTRIES) {
      const toRemove = allKeys.slice(0, allKeys.length - MAX_CACHE_ENTRIES)
      toRemove.forEach(k => localStorage.removeItem(k))
    }
  } catch {
    // localStorage full — clear all favorites cache
    try {
      Object.keys(localStorage)
        .filter(k => k.startsWith(FAV_CACHE_PREFIX))
        .forEach(k => localStorage.removeItem(k))
    } catch { /* hopeless */ }
  }
}

/**
 * Posts from every cache entry: adding one favorite changes the cache key, but the
 * other posts are still valid and need no refetch.
 */
export function getMergedCachedFavorites(favorites: FavoriteItem[]): BooruPost[] {
  if (typeof window === 'undefined') return []
  const postMap = new Map<string, BooruPost>()
  const allKeys = Object.keys(localStorage)
    .filter(k => k.startsWith(FAV_CACHE_PREFIX))
    // Newest last, so they overwrite older ones.
    .sort()

  for (const key of allKeys) {
    try {
      const raw = localStorage.getItem(key)
      if (!raw) continue
      const posts = JSON.parse(raw)
      if (!Array.isArray(posts)) continue
      for (const post of posts) {
        if (post && post._provider && post.id) {
          const entryKey = favKey(post._provider as string, post.id)
          postMap.set(entryKey, migrateRetiredPost(post as BooruPost))
        }
      }
    } catch { /* corrupt entry, skip */ }
  }

  return favorites
    .map(f => postMap.get(favKey(f.provider, f.id)))
    .filter((p): p is BooruPost => p !== undefined)
}

// Supabase booru_posts_cache rows (the BooruPost -> row direction is in lib/cache-utils.ts).

export interface CachedPostRow {
  provider: string
  post_id: number
  file_url: string | null
  large_file_url: string | null
  preview_file_url: string | null
  rating: string
  score: number
  image_width: number
  image_height: number
  tag_string: { general: string[]; artist: string[]; character: string[]; copyright: string[] } | string | null
  tag_string_artist: string | null
  tag_string_character: string | null
  tag_string_copyright: string | null
  tag_string_meta: string | null
  ai_metadata: Record<string, unknown> | null
}

export function cachedRowToBooruPost(row: CachedPostRow): BooruPost {
  let tagStr = ''
  if (row.tag_string) {
    if (typeof row.tag_string === 'string') {
      tagStr = row.tag_string
    } else {
      const all: string[] = []
      Object.values(row.tag_string).forEach(arr => { if (Array.isArray(arr)) all.push(...arr) })
      tagStr = all.join(' ')
    }
  }
  return migrateRetiredPost({
    id: row.post_id,
    file_url: row.file_url || '',
    large_file_url: row.large_file_url || row.file_url || '',
    preview_file_url: row.preview_file_url || row.file_url || '',
    tag_string: tagStr,
    tag_string_artist: row.tag_string_artist || '',
    tag_string_character: row.tag_string_character || '',
    tag_string_copyright: row.tag_string_copyright || '',
    tag_string_meta: row.tag_string_meta || undefined,
    rating: row.rating || 'q',
    score: row.score || 0,
    width: row.image_width || 0,
    height: row.image_height || 0,
    _provider: row.provider,
    ai_metadata: row.ai_metadata as BooruPost['ai_metadata'] || undefined,
  })
}

export async function persistToCache(posts: BooruPost[]): Promise<void> {
  if (posts.length === 0) return
  try {
    const supabase = createClient()
    if (!supabase) return
    // RLS only accepts signed-in writes (else a 401); getSession() reads local storage.
    const { data: { session } } = await supabase.auth.getSession()
    if (!session) return
    const rows = posts.map(p => booruPostToCacheRow(p, p._provider || 'danbooru'))
    // An upsert hitting the same conflict key twice fails (SQLSTATE 21000, a 500), and the
    // same favorite can appear more than once: keep the last of each.
    const deduped = Array.from(
      new Map(rows.map(r => [favKey(r.provider, r.post_id), r])).values()
    )
    const { error } = await supabase.from('booru_posts_cache').upsert(deduped, {
      onConflict: 'provider,post_id',
      ignoreDuplicates: false,
    })
    if (error) console.warn('[persistToCache] Upsert failed:', error.message)
  } catch (e) {
    console.warn('[persistToCache] Failed:', e)
  }
}
