/** What the character chips (scene-pack.ts's chip model, shared with Scenes) mean for Classic's prompts: kept tags, never tags, where an added trait is shown. */
import type { TagCategory } from '../tag-classifier'
import { PACK_AXES } from '../tag-taxonomy'
import { splitCommaSeparatedTags } from '../utils/tag-utils'
import type { ChipState } from './scene-pack'

/**
 * The tags every Classic prompt keeps: `defaults` (what the categories say) plus pinned chips, minus dashed ones;
 * added traits are pinned unless dashed. A category on Keep wins over a dash (`inKeptCategory`): nothing would
 * pick the tag there, so its chip stays pinned until the category varies again.
 */
export function classicKeptTags(
  defaults: readonly string[],
  baseTags: readonly string[],
  choiceOf: (tag: string) => ChipState | undefined,
  added: readonly string[],
  inKeptCategory: (tag: string) => boolean = () => false
): string[] {
  const kept = defaults.filter((tag) => choiceOf(tag) !== 'scene' || inKeptCategory(tag))
  baseTags.forEach((tag) => { if (choiceOf(tag) === 'pinned') kept.push(tag) })
  // An added trait is pinned unless the user dashed it (then it is one of the pool's values).
  kept.push(...added.filter((tag) => choiceOf(tag) !== 'scene'))
  return Array.from(new Set(kept.filter(Boolean)))
}

/** Pool values without the tags no prompt may have: a single tag goes, a full set stays without it. `originOf` maps each value to the one it came from (to keep its sampling weight). */
export function withoutNeverTags(values: readonly string[], isNever: (tag: string) => boolean): { values: string[]; originOf: Map<string, string> } {
  const originOf = new Map<string, string>()
  const out: string[] = []
  for (const value of values) {
    const tags = value.includes(',') ? splitCommaSeparatedTags(value) : [value]
    const kept = tags.filter((tag) => !isNever(tag))
    if (kept.length === 0) continue
    const next = kept.length === tags.length ? value : kept.join(', ')
    if (originOf.has(next)) continue
    originOf.set(next, value)
    out.push(next)
  }
  return { values: out, originOf }
}

/** Pinned tags that contradict another pinned tag, each with the one it clashes with (from the resolver's reason). */
export function pinnedConflicts(
  pinned: readonly string[],
  candidates: Iterable<string>,
  reasonOf: (tag: string, others: string[]) => string | null
): Record<string, string> {
  const out: Record<string, string> = {}
  for (const tag of candidates) {
    const reason = reasonOf(tag, pinned.filter((t) => t !== tag))
    if (reason) out[tag] = /'([^']+)'/.exec(reason)?.[1] ?? reason
  }
  return out
}

/** Where an added trait is shown: the category the taxonomy gives it, else the row it was added from. */
export function addedTraitCategory(tag: string, taxonomyCategory: string, home: TagCategory | undefined): TagCategory {
  return (PACK_AXES as readonly string[]).includes(taxonomyCategory) ? (taxonomyCategory as TagCategory) : home ?? 'appearance'
}

/** Added traits the user dashed (a scene idea's optional tags), by category row: Classic offers them to that category's sampling instead of every prompt. */
export function dashedAddedByCategory(
  added: readonly string[],
  choiceOf: (tag: string) => ChipState | undefined,
  categoryOf: (tag: string) => TagCategory
): Partial<Record<TagCategory, string[]>> {
  const out: Partial<Record<TagCategory, string[]>> = {}
  for (const tag of added) {
    if (choiceOf(tag) !== 'scene') continue
    ;(out[categoryOf(tag)] ??= []).push(tag)
  }
  return out
}

/** Pool values that can still vary: one whose every tag each prompt already keeps would only waste a pick, so it leaves the pool. A full set with one kept tag stays. */
export function withoutKeptValues(values: readonly string[], isKept: (tag: string) => boolean): string[] {
  return values.filter((value) => {
    const tags = value.includes(',') ? splitCommaSeparatedTags(value) : [value]
    return !tags.every((tag) => isKept(tag))
  })
}

/** What typing `text` into a pool adds: one value per tag, or one whole set for a pool of full sets. */
export function poolEntriesFromInput(text: string, mode: 'individual' | 'bundle'): string[] {
  if (mode === 'bundle') {
    const set = splitCommaSeparatedTags(text)
    return set.length > 0 ? [set.join(', ')] : []
  }
  return Array.from(new Set(splitCommaSeparatedTags(text)))
}
