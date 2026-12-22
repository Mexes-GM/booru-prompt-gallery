/**
 * Picking several characters at once for a pack: the most posted overall or of a series, by gender, as a random draw
 * from the top or most popular first.
 *
 * Source: a static index (public/character-index.json) of every character with a trait profile (public/natural-traits/):
 * series, post count, gender and Rule34's name where it differs. Picking makes no request, works on every site, and its
 * characters need no look search (lib/pack/source-plan.ts MAX_LOOK_SEARCHES).
 *
 * Content rule: the file leaves out characters the data marks as young (characterAllowed, at build time); reading it only
 * checks each name and series against the blocked themes. It holds only known characters (isKnownCharacter).
 *
 * Pure: no React, no requests.
 */
import type { BooruProvider } from '../booru/types'
import { createSeededRng, normalizeTagForPack } from './pack-generator'
import type { CastRole } from './scene/cast'
import { isBlockedTheme } from './scene/blocked'

const CHARACTER_INDEX_URL = '/character-index.json'
const CHARACTER_INDEX_VERSION = 1

export interface IndexedCharacter {
  tag: string
  /** The series they are from ("genshin impact"); null only in an index written by hand. */
  series: string | null
  /** Their posts on Danbooru when the index was built: the popularity order. */
  posts: number
  role: CastRole | null
  /** Rule34's name for them, when it differs from Danbooru's. */
  rule34?: string
}

export interface CharacterIndex {
  characters: IndexedCharacter[]
  series: SeriesEntry[]
}

export interface SeriesEntry {
  name: string
  characters: number
  posts: number
}

export interface StoredCharacterIndex {
  version: number
  /** Where the data comes from, for whoever opens the file. */
  source?: string
  series: string[]
  /** [tag, series index or -1, posts, 'g' | 'b' | '', rule34 name?] */
  characters: Array<[string, number, number, string] | [string, number, number, string, string]>
}

interface CharacterFacts {
  tag: string
  series?: string | null
  coreTags?: readonly string[]
  profile?: Readonly<Record<string, number>>
  /** Share of their posts Danbooru tags as drawing someone young of their gender ("loli" for a girl, "shota" for a boy; the larger when unknown). */
  youngShare?: number
}

const BLOCKED_PROFILE_SHARE = 0.1

/** Least `youngShare` that leaves a character out. Low on purpose: it also catches a few adults drawn small, which costs a pack nothing. */
export const YOUNG_SHARE = 0.015

/**
 * False for a character the data marks as young: a blocked-theme name or series, a blocked tag among their core tags or
 * on at least BLOCKED_PROFILE_SHARE of their posts, or `youngShare` of at least YOUNG_SHARE. No data has an age field:
 * a character none of these mark is let through.
 */
export function characterAllowed(facts: CharacterFacts): boolean {
  if (isBlockedTheme(facts.tag) || (facts.series && isBlockedTheme(facts.series))) return false
  if (facts.coreTags?.some(isBlockedTheme)) return false
  if ((facts.youngShare ?? 0) >= YOUNG_SHARE) return false
  for (const [tag, share] of Object.entries(facts.profile ?? {})) {
    if (share >= BLOCKED_PROFILE_SHARE && isBlockedTheme(tag)) return false
  }
  return true
}

/** A player's stand-in: a role the game gives the viewer ("admiral (kancolle)"), drawn as anyone, with no look of its own. */
const STAND_IN_RE = /^(admiral|doctor|trainer|commander|producer|captain|protagonist|sensei|master|player|manager)( \([^)]*\))+$/

/** True for a character of a known series with a look of their own: not original, not a player's stand-in. */
export function isKnownCharacter(tag: string, series: string | null | undefined): boolean {
  if (!series || series === 'original') return false
  return !STAND_IN_RE.test(tag)
}

const ROLE_OF: Record<string, CastRole> = { g: 'girl', b: 'boy' }

/** The index from its file, or null for anything else. Characters whose name or series is a blocked theme are dropped here too; the rest of the content rule was applied when the file was built. */
export function readCharacterIndex(raw: unknown): CharacterIndex | null {
  if (!raw || typeof raw !== 'object') return null
  const v = raw as Partial<StoredCharacterIndex>
  if (v.version !== CHARACTER_INDEX_VERSION || !Array.isArray(v.series) || !Array.isArray(v.characters)) return null
  const names = v.series.map((s) => (typeof s === 'string' ? normalizeTagForPack(s) : ''))
  const characters: IndexedCharacter[] = []
  const totals = new Map<string, SeriesEntry>()
  for (const row of v.characters) {
    if (!Array.isArray(row) || typeof row[0] !== 'string' || typeof row[2] !== 'number') continue
    const tag = normalizeTagForPack(row[0])
    const series = typeof row[1] === 'number' && row[1] >= 0 ? names[row[1]] || null : null
    if (!tag || !characterAllowed({ tag, series }) || !isKnownCharacter(tag, series)) continue
    const character: IndexedCharacter = { tag, series, posts: row[2], role: ROLE_OF[row[3] as string] ?? null }
    if (typeof row[4] === 'string' && row[4]) character.rule34 = normalizeTagForPack(row[4])
    characters.push(character)
    if (series) {
      const entry = totals.get(series) ?? { name: series, characters: 0, posts: 0 }
      entry.characters++
      entry.posts += character.posts
      totals.set(series, entry)
    }
  }
  characters.sort((a, b) => b.posts - a.posts || a.tag.localeCompare(b.tag))
  const series = [...totals.values()].sort((a, b) => b.posts - a.posts || a.name.localeCompare(b.name))
  return { characters, series }
}

let indexTask: Promise<CharacterIndex | null> | null = null

export function loadCharacterIndex(fetcher: typeof fetch = fetch): Promise<CharacterIndex | null> {
  indexTask ??= fetcher(CHARACTER_INDEX_URL)
    .then((res) => (res.ok ? res.json() : null))
    .then(readCharacterIndex)
    .catch(() => {
      indexTask = null
      return null
    })
  return indexTask
}

/** Series whose name matches the query, best first: whole name, prefix, word prefix ("impact" finds "genshin impact"), then most posted. Empty under two letters. */
export function findSeries(index: Pick<CharacterIndex, 'series'>, query: string, limit = 8): SeriesEntry[] {
  const q = normalizeTagForPack(query)
  if (q.length < 2) return []
  const rank = (name: string): number => {
    if (name === q) return 0
    if (name.startsWith(q)) return 1
    if (name.split(/[\s:()/-]+/).some((word) => word.startsWith(q))) return 2
    if (name.includes(q)) return 3
    return -1
  }
  return index.series
    .map((entry) => ({ entry, rank: rank(entry.name) }))
    .filter((x) => x.rank >= 0)
    .sort((a, b) => a.rank - b.rank || b.entry.posts - a.entry.posts)
    .slice(0, limit)
    .map((x) => x.entry)
}

export type CastSource =
  | { kind: 'popular' }
  | { kind: 'series'; series: string }
  /** One of the visitor's own lists (character-lists.ts), with a copy of its characters. */
  | { kind: 'list'; id: string; name: string; tags: string[] }
export type CastGender = 'girls' | 'boys' | 'any'
export type CastOrder = 'random' | 'popular'

interface CastQuery {
  source: CastSource
  gender: CastGender
  /** Names already in the pack: never picked again (any site's spelling). */
  exclude?: readonly string[]
}

/** The characters a query can pick from, most posted first. "Any" keeps those of unknown gender too; Girls and Boys only those known to be one. */
/** "name (qualifier)" -> "name"; null without a qualifier. */
const QUALIFIER_RE = / \([^()]*\)$/

/** Tags of the index that are a form of another character of theirs ("x (1st costume)", "x (ghost)"): never drawn as someone else. */
const variantsOf = new WeakMap<readonly IndexedCharacter[], Set<string>>()
function variantTags(characters: readonly IndexedCharacter[]): Set<string> {
  let set = variantsOf.get(characters)
  if (!set) {
    const seriesOf = new Map(characters.map((c) => [c.tag, c.series]))
    set = new Set(
      characters.flatMap((c) => {
        if (!QUALIFIER_RE.test(c.tag)) return []
        const base = c.tag.replace(QUALIFIER_RE, '')
        return seriesOf.has(base) && seriesOf.get(base) === c.series ? [c.tag] : []
      })
    )
    variantsOf.set(characters, set)
  }
  return set
}

export function castCandidates(index: Pick<CharacterIndex, 'characters'>, query: CastQuery): IndexedCharacter[] {
  const variants = variantTags(index.characters)
  const excluded = new Set((query.exclude ?? []).map(normalizeTagForPack))
  const series = query.source.kind === 'series' ? normalizeTagForPack(query.source.series) : null
  const listed = query.source.kind === 'list' ? new Set(query.source.tags.map(normalizeTagForPack)) : null
  const role: CastRole | null = query.gender === 'girls' ? 'girl' : query.gender === 'boys' ? 'boy' : null
  return index.characters.filter((c) =>
    (series === null || c.series === series)
    && (role === null || c.role === role)
    // A list's characters were chosen one by one: a costume or form is there on purpose.
    && (listed ? listed.has(c.tag) : !variants.has(c.tag))
    && !excluded.has(c.tag) && !(c.rule34 && excluded.has(c.rule34)))
}

/** How far down the list a random draw of `count` reaches: three times the count, and at least 24. */
export const drawReach = (count: number): number => Math.max(24, count * 3)

/**
 * `count` of the candidates (most posted first): the first ones ('popular') or a seeded random draw from the top
 * `reach` ('random'; drawReach(count) by default). Either way they come back most posted first: a pack's first characters get their look read from their posts.
 */
export function drawCast(candidates: readonly IndexedCharacter[], count: number, order: CastOrder, seed: number, reach?: number): IndexedCharacter[] {
  const n = Math.max(0, Math.min(Math.floor(count), candidates.length))
  if (order === 'popular' || n === candidates.length) return candidates.slice(0, n)
  const top = candidates.slice(0, Math.min(candidates.length, reach ?? drawReach(n)))
  const rng = createSeededRng(seed)
  const picked: number[] = []
  const left = top.map((_, i) => i)
  for (let k = 0; k < n; k++) {
    const at = Math.floor(rng() * left.length)
    picked.push(left[at])
    left.splice(at, 1)
  }
  return picked.sort((a, b) => a - b).map((i) => top[i])
}

/** Danbooru-like sites name characters as Danbooru does; Rule34 has its own names for some. */
export function siteCharacterName(character: Pick<IndexedCharacter, 'tag' | 'rule34'>, provider: BooruProvider): string {
  return provider === 'rule34' && character.rule34 ? character.rule34 : character.tag
}

export function castMembers(picked: readonly IndexedCharacter[], provider: BooruProvider): Array<{ tag: string; role: CastRole | null }> {
  return picked.map((c) => ({ tag: siteCharacterName(c, provider), role: c.role }))
}
