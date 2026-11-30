/**
 * Permanence: whether a tag describes who the subject IS or what a picture SHOWS; independent of the tag's slot.
 *
 *  - `identity`    stays with the character (hair colour, eye colour, species...).
 *  - `state`       depends on the picture (pose, clothing worn, exposure, place...).
 *  - `composition` how many people there are and how they pair up.
 *  - `signature`   an accessory that usually belongs to the character but a picture can also just show (glasses, a hat).
 *  - `relative`    only means something next to the donor: a comparison between the people of the picture or with the
 *                  donor's canon version (cosplay, alternate costume, genderswap); meaningless on another character.
 *
 * A tag in a list of the data file has that permanence whatever its slot; otherwise its slot's default applies:
 *  - appearance:hair | eyes | anatomy   identity (`state` lists exceptions).
 *  - appearance:demographics            state (`composition` and `identity` list exceptions).
 *  - clothing:headwear | eyewear | accents  state (`signature` lists exceptions).
 *  - any other slot, or none   state.
 */
import { getTagSlotFromOverrides } from '../../tag-taxonomy'

export type Permanence = 'identity' | 'state' | 'composition' | 'signature' | 'relative'

/** Shape of `public/tag-permanence.json`. Tags are in display form (spaces). */
export interface PermanenceData {
  version?: number
  state?: readonly string[]
  composition?: readonly string[]
  signature?: readonly string[]
  identity?: readonly string[]
  relative?: readonly string[]
}

export const COUNT_TAG_RE = /^(\d+)(\+?)\s?(girls?|boys?|others?)$/
/** Open-ended counts: "multiple girls", "6+boys". */
export const OPEN_COUNT_RE = /^(multiple (girls|boys|others)|\d+\+(girls|boys|others))$/
/** How many people and how they pair up, whatever the slot data says. */
const COMPOSITION_RE = new RegExp(
  [
    COUNT_TAG_RE.source,
    /^multiple (girls|boys|others)$/.source,
    /^solo$/.source,
    /^solo focus$/.source,
    /^(male|female) focus$/.source,
    /^hetero$/.source,
    /^yuri$/.source,
    /^yaoi$/.source,
    /^futa with .+$/.source,
    /^(couple|duo|trio|group)$/.source,
  ].join('|')
)

/** The donor compared with their canon version: cosplay, alternate costume/hairstyle/colouring, genderswap, aged-up. */
const CANON_RELATIVE_RE =
  /(^cosplay$|\(cosplay\)$|^(official )?alternate (costume|hairstyle|hair colou?r|hair length|eye colou?r|skin colou?r|breast size|species)\b|^adapted costume$|^costume switch$|^genderswap\b|^aged (up|down)$)/

/** Relationships between the people of a picture: part of the donor, never of the character. */
const KINSHIP_RE =
  /\b(mother|father|daughter|son|brothers?|sisters?|siblings?|aunt|uncle|niece|nephew|cousins?|grand(father|mother|son|daughter)|twins|triplets|quintuplets|sextuplets|incest)\b/

const IDENTITY_BY_DEFAULT = new Set(['appearance:hair', 'appearance:eyes', 'appearance:anatomy'])

const normalize = (tag: string): string => tag.toLowerCase().replace(/_/g, ' ').trim()

/** Comparable form of a word: "panties" and "panty", "ears" and "ear" match. */
export function stem(word: string): string {
  if (word.endsWith('ies')) return `${word.slice(0, -3)}y`
  return word.endsWith('s') && !word.endsWith('ss') ? word.slice(0, -1) : word
}

export function isCompositionPattern(tag: string): boolean {
  return COMPOSITION_RE.test(normalize(tag))
}

/** True for tags that describe the donor against their canon version ("x (cosplay)", "alternate costume"). */
export function isCanonRelativeTag(tag: string): boolean {
  return CANON_RELATIVE_RE.test(normalize(tag))
}

export function isKinshipTag(tag: string): boolean {
  return KINSHIP_RE.test(normalize(tag))
}

/** Builds the permanence lookup. `overrides` maps tag (spaces) to "category:subcategory"; slots resolve by suffix too ("blue skirt" has the slot of "skirt"). */
export function createPermanence(
  data: PermanenceData,
  overrides: Record<string, string>
): (tag: string) => Permanence {
  const state = new Set((data.state ?? []).map(normalize))
  const composition = new Set((data.composition ?? []).map(normalize))
  const signature = new Set((data.signature ?? []).map(normalize))
  const identity = new Set((data.identity ?? []).map(normalize))
  const relative = new Set((data.relative ?? []).map(normalize))
  const cache = new Map<string, Permanence>()

  const compute = (tag: string): Permanence => {
    if (COMPOSITION_RE.test(tag)) return 'composition'
    if (relative.has(tag) || CANON_RELATIVE_RE.test(tag)) return 'relative'
    // What the data names wins over the slot: "lion boy" is identity even where no slot is known.
    if (composition.has(tag)) return 'composition'
    if (identity.has(tag)) return 'identity'
    if (signature.has(tag)) return 'signature'
    if (state.has(tag)) return 'state'
    const slot = getTagSlotFromOverrides(tag, overrides)?.slot
    if (slot && IDENTITY_BY_DEFAULT.has(slot)) return 'identity'
    return 'state'
  }

  return (raw: string): Permanence => {
    const tag = normalize(raw)
    let result = cache.get(tag)
    if (!result) {
      result = compute(tag)
      cache.set(tag, result)
    }
    return result
  }
}
