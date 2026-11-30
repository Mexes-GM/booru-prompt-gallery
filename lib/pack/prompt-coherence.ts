/**
 * The last pass every Pack Mode prompt goes through: a generic tag next to a qualified form of the same thing gives way
 * to it ("bra" next to "lace bra"), and tags that refer to something the prompt doesn't have go (a verb without its
 * object, a garment state without the garment). Measured relations (lib/tag-relations.ts) cover most; shape rules and short lists the rest.
 */
import { isQualifiedVariant } from './character-identity'
import { normalizeTagForPack } from './pack-generator'
import { dropDanglingReferences } from './scene/scene-compose'
import { loadedTagRelations, needsCompany, requiredBy, type TagRelations } from '../tag-relations'
import { COUNT_TAG_RE } from './scene/permanence'
import { getTagSlotFromOverrides } from '../tag-taxonomy'

/** Comparable form of a word: "earrings" and "earring" match. */
function stem(word: string): string {
  if (word.endsWith('ies')) return `${word.slice(0, -3)}y`
  return word.endsWith('s') && !word.endsWith('ss') ? word.slice(0, -1) : word
}
const lastWord = (tag: string): string => tag.slice(tag.lastIndexOf(' ') + 1)

/** True when `longer` says everything `shorter` does: a qualified form, a hyphenated-adjective form ("off-shoulder sweater"/"off shoulder"), or a kind of it by the measured relations. "blush stickers" is not "blush". */
function implies(longer: string, shorter: string, relations: TagRelations | null): boolean {
  if (longer === shorter) return false
  if (isQualifiedVariant(longer, shorter)) return true
  const words = shorter.split(' ')
  if (words.length > 1 && longer.split(' ').includes(words.join('-'))) return true
  return !!relations && stem(lastWord(longer)) === stem(lastWord(shorter)) && requiredBy(relations, longer).includes(shorter)
}

/** The shorter of "lace bra"/"bra" says nothing the longer doesn't, so it goes. Tags in `fixed` are never dropped. */
export function dropRedundantTags(tags: readonly string[], fixed: readonly string[], relations: TagRelations | null = loadedTagRelations()): string[] {
  const kept = new Set(fixed)
  const spaced = tags.map(normalizeTagForPack)
  return tags.filter((tag, i) => kept.has(tag) || !spaced.some((other, j) => j !== i && implies(other, spaced[i], relations)))
}

/** True when the prompt shows one person: it says "solo", or its exact people counts add up to one; false when it says nothing about how many. */
export function showsOnePerson(tags: readonly string[]): boolean {
  let people = 0
  let counted = false
  for (const raw of tags) {
    const tag = normalizeTagForPack(raw)
    if (tag === 'solo') return true
    const count = COUNT_TAG_RE.exec(tag)
    if (!count) continue
    if (count[2] || count[3].startsWith('other')) return false
    counted = true
    people += Number(count[1])
  }
  return counted && people === 1
}

/** Slots of what the people of a picture do: the people rule's scope. The measured `company` list also has layout, framing and body/people-relation tags ("multiple views", "eye contact", "sisters") that are not acts. */
const PEOPLE_SLOTS = new Set(['pose:interaction', 'pose:physiological', 'pose:posture', 'pose:combat', 'pose:gesture', 'pose:kinetic'])

/** True for an act that needs more than one person ("princess carry"): the measured `company` list within PEOPLE_SLOTS; false when relations aren't loaded. */
export function isCompanyAct(
  tag: string,
  overrides: Record<string, string>,
  relations: TagRelations | null = loadedTagRelations()
): boolean {
  const key = normalizeTagForPack(tag)
  return !!relations && needsCompany(relations, key) && PEOPLE_SLOTS.has(getTagSlotFromOverrides(key, overrides)?.slot ?? '')
}

/** Tags of a one-person prompt that need company (isCompanyAct), plus what requires them. Empty when the prompt isn't one person or relations aren't loaded. */
export function loneCompanyTags(
  tags: readonly string[],
  overrides: Record<string, string>,
  relations: TagRelations | null = loadedTagRelations()
): Set<string> {
  const out = new Set<string>()
  if (!relations || !showsOnePerson(tags)) return out
  tags.forEach((raw) => {
    if (isCompanyAct(raw, overrides, relations)) out.add(raw)
  })
  if (out.size === 0) return out
  const gone = new Set(Array.from(out).map(normalizeTagForPack))
  tags.forEach((tag) => {
    if (requiredBy(relations, normalizeTagForPack(tag)).some((needed) => gone.has(needed))) out.add(tag)
  })
  return out
}

interface CoherenceOptions {
  /** Tags that stay whatever they say (the header and identity of a scene, a Classic base). */
  keep: readonly string[]
  fixed?: readonly string[]
  overrides: Record<string, string>
  relations?: TagRelations | null
  /** The people rule: in a one-person prompt, a tag that needs company goes with what requires it, unless in `keep`. Off by default. */
  people?: boolean
}

/** `tags` after the last pass: redundant generics, tags that need company in a one-person prompt (opt-in), then dangling references, out. */
export function coherentPromptTags(tags: readonly string[], options: CoherenceOptions): string[] {
  const relations = options.relations === undefined ? loadedTagRelations() : options.relations
  let out = dropRedundantTags(tags, options.fixed ?? [], relations)
  if (options.people) {
    const lone = loneCompanyTags(out, options.overrides, relations)
    if (lone.size > 0) {
      const kept = new Set(options.keep)
      out = out.filter((tag) => kept.has(tag) || !lone.has(tag))
    }
  }
  return dropDanglingReferences(out, options.keep, options.overrides, relations)
}
