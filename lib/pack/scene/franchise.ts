/**
 * Clothing that belongs to a work: a named school's uniform, a garment named after its series ("kita high school
 * uniform (subarashiki hibi)") or after something of it ("mizutsune (armor)"). Like a hairstyle it is part of who
 * the donor is, so it never travels with a scene; generic garments ("school uniform") are not affected.
 * Told from the tag's own shape and the app's vocabulary, not a list:
 *  - a parenthesised suffix that is not a generic qualifier names a work;
 *  - a generic qualifier on a tag the taxonomy doesn't know as clothing (nor its base) marks a named item;
 *  - "<name> (school) uniform" where a word of the name is in no other vocabulary tag is a proper name.
 */
import { getTagSlotFromOverrides } from '../../tag-taxonomy'
import type { TagKind } from './scene'
import { wholeVocabulary } from './vocabulary'

/** Booru disambiguators that only say what kind of thing the tag is. */
const GENERIC_QUALIFIERS = new Set([
  'clothes', 'clothing', 'garment', 'accessory', 'object', 'fashion', 'headwear', 'hat', 'footwear', 'shoes',
  'jewelry', 'dress', 'armor', 'costume', 'uniform', 'outfit', 'swimsuit', 'mask', 'eyewear', 'glasses',
])
const PARENTHESISED = /^(.+) \(([^()]+)\)$/
const NAMED_UNIFORM = /^(.+?) (?:school )?uniform$/

const vocabularyCache = new WeakMap<Record<string, string>, Map<string, number>>()

function wordCounts(vocabulary: Record<string, string>): Map<string, number> {
  const overrides = wholeVocabulary(vocabulary)
  let counts = vocabularyCache.get(overrides)
  if (counts) return counts
  counts = new Map()
  const tags = new Set(Object.keys(overrides).map((tag) => tag.toLowerCase().replace(/_/g, ' ').trim()))
  for (const tag of tags) {
    for (const word of new Set(tag.split(' '))) counts.set(word, (counts.get(word) ?? 0) + 1)
  }
  vocabularyCache.set(overrides, counts)
  return counts
}

/** The words before a taxonomy garment at the end of a tag ("summer pockets" for "summer pockets school uniform"); null if none. */
export function garmentPrefix(tag: string, overrides: Record<string, string>): string | null {
  const words = tag.split(' ')
  for (let i = 1; i < words.length; i++) {
    const tail = words.slice(i).join(' ')
    if (getTagSlotFromOverrides(tail, overrides)?.category === 'clothing' && overrides[tail]) return words.slice(0, i).join(' ')
  }
  return null
}

/**
 * True for a garment tag that names a work or something of it (`tag` in spaced form). `kindOf` is what the booru says
 * a tag is; only a series prefix counts, since a character prefix is often a common word ("domino" mask).
 */
export function isFranchiseGarment(tag: string, overrides: Record<string, string>, kindOf?: (tag: string) => TagKind | undefined): boolean {
  const prefix = garmentPrefix(tag, overrides)
  if (prefix && (kindOf?.(prefix) === 'copyright' || getTagSlotFromOverrides(prefix, overrides)?.slot === 'other:copyright')) return true
  const parenthesised = PARENTHESISED.exec(tag)
  if (parenthesised) {
    const [, base, qualifier] = parenthesised
    if (!GENERIC_QUALIFIERS.has(qualifier)) return true
    // "pom pom (clothes)" is a garment the taxonomy knows; "mizutsune (armor)" names a monster.
    const known = (t: string) => getTagSlotFromOverrides(t, overrides)?.category === 'clothing'
    return !known(tag) && !known(base)
  }
  const uniform = NAMED_UNIFORM.exec(tag)
  if (!uniform) return false
  const counts = wordCounts(overrides)
  return uniform[1].split(' ').some((word) => (counts.get(word) ?? 0) <= 1)
}

/** True when the tag is a parenthesised item with a garment qualifier ("mizutsune (armor)"), whatever its slot. */
export function hasGarmentQualifier(tag: string): boolean {
  const parenthesised = PARENTHESISED.exec(tag)
  return !!parenthesised && GENERIC_QUALIFIERS.has(parenthesised[2])
}

/** The last parenthesised qualifier of a tag: "project moon" for "la manchaland (identity) (project moon)". */
export function lastQualifier(tag: string): string | null {
  const match = /\(([^()]+)\)\s*$/.exec(tag)
  return match ? match[1].trim() : null
}

/** True for a tag whose last qualifier is a work or character the booru knows: a name tied to that work. */
export function isQualifiedName(tag: string, kindOf?: (tag: string) => TagKind | undefined): boolean {
  const qualifier = lastQualifier(tag)
  if (!qualifier || !kindOf) return false
  const kind = kindOf(qualifier)
  return kind === 'copyright' || kind === 'character'
}
