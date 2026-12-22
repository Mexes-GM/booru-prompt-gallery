/**
 * The visitor's own lists of characters, a source of random characters (CastSource 'list').
 *
 * A list holds names of the character index (cast-picker.ts) only: that is where the content rule is applied, and
 * every character in it has a known look, so a draw needs no request. Names the index doesn't have are never drawn,
 * wherever the list came from (another device, a saved pack).
 *
 * Pure: no React, no storage.
 */
import { splitCommaSeparatedTags } from '../utils/tag-utils'
import type { CastSource, CharacterIndex, IndexedCharacter } from './cast-picker'
import { normalizeTagForPack } from './pack-generator'

export interface CharacterList {
  id: string
  name: string
  /** Danbooru names, as the index has them, in the order they were added. */
  tags: string[]
}

/** The lists sync with the account's other preferences, which share one size limit: these keep them well under it. */
export const MAX_CHARACTER_LISTS = 20
export const MAX_LIST_CHARACTERS = 100
export const MAX_LIST_NAME = 40

/** The stored lists, dropping anything malformed. */
export function readCharacterLists(raw: unknown): CharacterList[] {
  if (!Array.isArray(raw)) return []
  const seen = new Set<string>()
  return raw.flatMap((v): CharacterList[] => {
    if (!v || typeof v !== 'object') return []
    const { id, name, tags } = v as Partial<CharacterList>
    if (typeof id !== 'string' || !id || seen.has(id) || typeof name !== 'string' || !Array.isArray(tags)) return []
    seen.add(id)
    const clean = tags.filter((t): t is string => typeof t === 'string').map(normalizeTagForPack).filter(Boolean)
    return [{ id, name: name.slice(0, MAX_LIST_NAME), tags: [...new Set(clean)].slice(0, MAX_LIST_CHARACTERS) }]
  })
}

/** The first of "List 1", "List 2"… no list has. */
export function nextListName(lists: readonly Pick<CharacterList, 'name'>[], base: string): string {
  const taken = new Set(lists.map((l) => l.name.trim().toLowerCase()))
  let n = 1
  while (taken.has(`${base} ${n}`.toLowerCase())) n++
  return `${base} ${n}`
}

const NO_MATCH = 5

const bareName = (name: string) => name.replace(/ \([^()]*\)$/, '')

/**
 * Characters whose name matches what is typed, best first: whole name, first word ("ada" finds
 * "ada wong" before "adachi rei"), prefix, every word typed starting a word of the
 * name or series ("tifa final" finds "tifa lockhart"), then anywhere in the name; most posted first within each.
 * Rule34's names count too. Empty under two letters.
 */
export function findCharacters(
  index: Pick<CharacterIndex, 'characters'>, query: string, exclude: readonly string[] = [], limit = 8
): IndexedCharacter[] {
  const q = normalizeTagForPack(query)
  if (q.length < 2) return []
  const typed = q.split(/[\s()]+/).filter(Boolean)
  const excluded = new Set(exclude)
  const rankName = (name: string, series: string | null): number => {
    if (name === q || bareName(name) === q) return 0
    if (name.startsWith(`${q} `)) return 1
    if (name.startsWith(q)) return 2
    const words = `${name} ${series ?? ''}`.split(/[\s:()/-]+/)
    if (typed.length > 0 && typed.every((t) => words.some((w) => w.startsWith(t)))) return 3
    return name.includes(q) ? 4 : NO_MATCH
  }
  const ranks: IndexedCharacter[][] = [[], [], [], [], [], []]
  // The index is most posted first, so each rank fills in that order.
  for (const c of index.characters) {
    if (excluded.has(c.tag)) continue
    ranks[Math.min(rankName(c.tag, c.series), c.rule34 ? rankName(c.rule34, c.series) : NO_MATCH)].push(c)
  }
  return ranks.slice(0, NO_MATCH).flat().slice(0, limit)
}

/** Pasted names, by comma or line, as the index's characters. A name without its series, or a first name alone ("tifa"), takes the most posted character called that. `unknown` are the names the index doesn't have, as typed. */
export function resolveCharacters(index: Pick<CharacterIndex, 'characters'>, text: string): { tags: string[]; unknown: string[] } {
  const byName = new Map<string, string>()
  const byBareName = new Map<string, string>()
  const byFirstName = new Map<string, string>()
  const note = (map: Map<string, string>, name: string, tag: string) => { if (!map.has(name)) map.set(name, tag) }
  for (const c of index.characters) {
    byName.set(c.tag, c.tag)
    note(byBareName, bareName(c.tag), c.tag)
    note(byFirstName, c.tag.split(' ')[0], c.tag)
  }
  for (const c of index.characters) {
    if (!c.rule34) continue
    note(byName, c.rule34, c.tag)
    note(byBareName, bareName(c.rule34), c.tag)
  }
  const tags = new Set<string>()
  const unknown = new Set<string>()
  for (const typed of text.split(/[\n\r]+/).flatMap((line) => splitCommaSeparatedTags(line))) {
    const name = normalizeTagForPack(typed.replace(/\\/g, ''))
    if (!name) continue
    const tag = byName.get(name) ?? byBareName.get(name) ?? byFirstName.get(name)
    if (tag) tags.add(tag)
    else unknown.add(typed.trim())
  }
  return { tags: [...tags], unknown: [...unknown] }
}

/** `tags` after the list's own, without repeats, up to MAX_LIST_CHARACTERS. */
export const withCharacters = (list: CharacterList, tags: readonly string[]): CharacterList =>
  ({ ...list, tags: [...new Set([...list.tags, ...tags])].slice(0, MAX_LIST_CHARACTERS) })

export const listSource = (list: CharacterList): CastSource =>
  ({ kind: 'list', id: list.id, name: list.name, tags: [...list.tags] })

/** A pack keeps a copy of its list, so it still works once the list is deleted; while the list exists (and isn't empty), its current characters count. */
export function currentSource(source: CastSource, lists: readonly CharacterList[]): CastSource {
  if (source.kind !== 'list') return source
  const list = lists.find((l) => l.id === source.id)
  return list && list.tags.length > 0 ? listSource(list) : source
}
