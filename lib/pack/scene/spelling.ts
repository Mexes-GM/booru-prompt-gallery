/**
 * The Danbooru spelling of another booru's tag (Rule34 "vaginal penetration" -> "vaginal"), from
 * Danbooru's alias table (TAG_ALIASES via canonicalTag). The taxonomy decides when it has a say:
 *  - a tag it doesn't file under its own name takes the alias, with the alias's slot and permanence;
 *  - a tag it files under its own name takes the alias only when slot and permanence match
 *    ("big ass" -> "huge ass" does, "cock" -> "penis" does not).
 */
import { getTagSlotFromOverrides } from '../../tag-taxonomy'
// Not from natural/relations or natural/tag-relations: those bring the implication table, which
// only the natural formats use and load on demand.
import { canonicalTag } from '../../prompt/tag-spelling'
import { TAG_ALIASES } from '../../prompt/natural/tag-aliases'
import type { Permanence } from './permanence'

/** `tag` (pack form) in Danbooru's spelling, or itself. */
export function canonicalSpelling(tag: string, overrides: Record<string, string>, permanence: (tag: string) => Permanence): string {
  const own = overrides[tag]
  const alias = TAG_ALIASES[tag]
  // A tag the taxonomy knows under its own name is Danbooru's spelling of itself: its words stay as they are.
  const to = alias ?? (own ? tag : canonicalTag(tag, (respelled) => !!overrides[respelled]))
  if (to === tag) return tag
  if (!own) return to
  const slot = (t: string) => getTagSlotFromOverrides(t, overrides)?.slot
  return slot(to) === slot(tag) && permanence(to) === permanence(tag) ? to : tag
}

/** A requested tag in the scenes' spelling, for comparing (the prompt keeps what the user wrote). Without `permanence`, only tags the taxonomy doesn't file are respelled. */
export function requestSpelling(raw: string, overrides: Record<string, string>, permanence?: (tag: string) => Permanence): string {
  const tag = raw.toLowerCase().replace(/_/g, ' ').trim()
  if (!tag) return tag
  if (!permanence) return overrides[tag] ? tag : canonicalSpelling(tag, overrides, () => 'state')
  return canonicalSpelling(tag, overrides, permanence)
}
