/**
 * Write guard for `public.tags`, the category-override table, which must hold only
 * descriptive vocabulary. Artist, copyright, character and meta names are rejected by
 * Danbooru's own categories (`auto_suggest_tags`), and names are stored in space form: the
 * only form `classifyTag`'s suffix lookup ("blue skirt" via "skirt") can match.
 */
import type { SupabaseClient } from '@supabase/supabase-js'
import { normalize } from '@/lib/cleanPrompt'
import { resolveTagCategories, toTagLookupKey } from '@/lib/booru/tag-lookup'

type TagRejectionReason = 'artist' | 'copyright' | 'character' | 'meta'

// Danbooru categories that never become rows. Character and copyright tags have their own
// routing (`knownCharacterTags`), which an override row would contradict.
const REASON_BY_CATEGORY: Record<number, TagRejectionReason> = {
  1: 'artist',
  3: 'copyright',
  4: 'character',
  5: 'meta',
}

interface RejectedTag {
  /** The name as it was submitted. */
  name: string
  reason: TagRejectionReason
}

interface TagWriteFilterResult {
  /** Submitted names that may be written, normalized to the storage convention. */
  writable: string[]
  normalizedByInput: Map<string, string>
  rejected: RejectedTag[]
  /** The lookup failed, so `rejected` is not authoritative; each caller decides what to do. */
  lookupFailed: boolean
}

// Separator-insensitive: Danbooru writes some tags with a hyphen where users and other boorus don't.
const toLookupKey = (name: string) => toTagLookupKey(normalize(name))

/** PostgREST `in` filters go into the URL. */
const CHUNK_SIZE = 100

/**
 * Splits submitted names into the storable ones and the rejected ones. Names unknown to
 * `auto_suggest_tags` are writable on purpose: it only covers Danbooru, not other boorus' vocabulary.
 */
export async function filterWritableTagNames(
  client: SupabaseClient,
  names: string[]
): Promise<TagWriteFilterResult> {
  const normalizedByInput = new Map<string, string>()
  for (const name of names) {
    const normalized = normalize(name)
    if (normalized) normalizedByInput.set(name, normalized)
  }

  const inputNames = Array.from(normalizedByInput.keys())
  if (inputNames.length === 0) {
    return { writable: [], normalizedByInput, rejected: [], lookupFailed: false }
  }

  let lookupFailed = false

  // Keyed by `toTagLookupKey`, so a row is found whatever separator it uses; an exact spelling still wins.
  const categoryByKey = await resolveTagCategories(
    inputNames.map((name) => toLookupKey(name)),
    async (lookupNames) => {
      const { data, error } = await client
        .from('auto_suggest_tags')
        .select('name, category')
        .in('name', lookupNames)

      if (error) {
        console.error('[tag-write-guard] auto_suggest_tags lookup failed:', error.message)
        lookupFailed = true
        return []
      }
      return (data ?? []) as { name: string; category: number }[]
    },
    CHUNK_SIZE
  )

  const writable: string[] = []
  const rejected: RejectedTag[] = []
  const seenWritable = new Set<string>()

  for (const [input, normalized] of normalizedByInput) {
    const category = categoryByKey.get(toLookupKey(input))
    const reason = category !== undefined ? REASON_BY_CATEGORY[category] : undefined

    if (reason && !lookupFailed) {
      rejected.push({ name: input, reason })
      continue
    }
    if (!seenWritable.has(normalized)) {
      seenWritable.add(normalized)
      writable.push(normalized)
    }
  }

  return { writable, normalizedByInput, rejected, lookupFailed }
}

/** Storage form for a tag name: lowercase, spaces (never underscores). */
export function toStorageTagName(name: string): string {
  return normalize(name)
}
