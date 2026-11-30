/**
 * Key normalization for `auto_suggest_tags` lookups, whose `name` holds
 * Danbooru's spelling and is matched with an exact PostgREST `in` filter.
 * Raw provider tags miss it in two ways:
 *  1. Separators: Danbooru hyphenates some tags Gelbooru/Rule34 underscore
 *     (`self-upload` vs `self_upload`, `non-web_source`, `ai-generated`).
 *  2. HTML entities: Gelbooru/Rule34 serve names escaped (`bird&#039;s-eye_view`).
 * So candidate spellings are sent to PostgREST and the returned rows are
 * re-keyed through `toTagLookupKey`.
 *
 * Dependency-free: the Cloudflare Worker imports this file too.
 */

/** Named HTML entities that actually occur in booru tag names. */
const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  quot: '"',
  apos: "'",
  lt: '<',
  gt: '>',
  nbsp: ' ',
}

/**
 * Decodes the HTML entities Gelbooru/Rule34 embed in tag names. Hand-rolled
 * because Edge and Workers have no `document`. `&amp;` is resolved last so a
 * double-escaped `&amp;#039;` collapses instead of leaving `&#039;`.
 */
export function decodeTagEntities(value: string): string {
  if (!value || !value.includes('&')) return value

  return value
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) =>
      String.fromCodePoint(Number.parseInt(hex, 16))
    )
    .replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(Number.parseInt(dec, 10)))
    .replace(/&([a-z]+);/gi, (match, name: string) => NAMED_ENTITIES[name.toLowerCase()] ?? match)
    .replace(/&amp;/gi, '&')
}

/** Decoded, lowercased spelling with separators intact: the form `auto_suggest_tags.name` stores. */
export function toProviderSpelling(name: string): string {
  return decodeTagEntities(name).toLowerCase().trim().replace(/\s+/g, '_')
}

/** Separator- and case-insensitive key: `self_upload`, `self-upload` and `self upload` match. */
export function toTagLookupKey(name: string): string {
  return decodeTagEntities(name).toLowerCase().trim().replace(/[-_\s]+/g, '_')
}

/**
 * Observed divergences are a single hyphen, almost always in the first position,
 * so per-position swaps cover them; the cap keeps the PostgREST URL bounded.
 */
const MAX_SWAPPED_PARTS = 5

/**
 * Spellings to send to `auto_suggest_tags.name` for one tag: its own spelling
 * first (so names hyphenated in several positions, like `rx-78-2_gundam`, still
 * match exactly), then all-underscore, all-hyphen, and one flip per separator.
 */
export function toTagLookupCandidates(name: string): string[] {
  const asIs = toProviderSpelling(name)
  const key = toTagLookupKey(name)
  if (!key) return []

  const parts = key.split('_')
  if (parts.length === 1) return asIs === key ? [key] : [asIs, key]

  const candidates = new Set<string>([asIs, key, parts.join('-')])

  // Beyond the cap only the first position is flipped.
  const swapLimit = parts.length <= MAX_SWAPPED_PARTS ? parts.length - 1 : 1
  for (let i = 0; i < swapLimit; i++) {
    candidates.add(
      [...parts.slice(0, i), `${parts[i]}-${parts[i + 1]}`, ...parts.slice(i + 2)].join('_')
    )
  }

  return Array.from(candidates)
}

/**
 * Resolves categories for provider tags against `auto_suggest_tags`. `fetchRows`
 * is injected so this stays runtime-agnostic. Returns a map keyed by
 * `toTagLookupKey`; an exact-spelling row always wins over a separator-swapped
 * one, so widening can never reclassify a tag that already resolved.
 */
export async function resolveTagCategories(
  tags: Iterable<string>,
  fetchRows: (names: string[]) => Promise<{ name: string; category: number }[]>,
  chunkSize = 100
): Promise<Map<string, number>> {
  const candidates = new Set<string>()
  const exactSpellings = new Set<string>()

  for (const tag of tags) {
    const key = toTagLookupKey(tag)
    if (!key) continue
    exactSpellings.add(toProviderSpelling(tag))
    for (const candidate of toTagLookupCandidates(tag)) candidates.add(candidate)
  }

  if (candidates.size === 0) return new Map()

  const candidateList = Array.from(candidates)
  const chunks: string[][] = []
  for (let i = 0; i < candidateList.length; i += chunkSize) {
    chunks.push(candidateList.slice(i, i + chunkSize))
  }

  const byKey = new Map<string, number>()
  const exactByKey = new Map<string, number>()

  const results = await Promise.all(chunks.map((chunk) => fetchRows(chunk)))
  for (const rows of results) {
    for (const row of rows) {
      const key = toTagLookupKey(row.name)
      if (!key) continue
      const category = Number(row.category)
      if (Number.isNaN(category)) continue

      if (exactSpellings.has(row.name.toLowerCase())) exactByKey.set(key, category)
      else if (!byKey.has(key)) byKey.set(key, category)
    }
  }

  // Exact-spelling rows override the widened matches.
  for (const [key, category] of exactByKey) byKey.set(key, category)

  return byKey
}
