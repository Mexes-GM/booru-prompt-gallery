/**
 * Last rules a Scenes prompt goes through before the cleaner, from what image models draw well and what they turn
 * into noise:
 *   - objects too small to read at any usual framing (a cup, a phone, a condom) leave the scene;
 *   - hands touching each other (praying, interlocked fingers) leave: models fuse the fingers;
 *   - small accessories (earrings, rings, nail polish) leave a full-body or wide shot, where they are a speck;
 *   - a standing full-body shot on a tall picture becomes a cowboy shot: the figure gets squashed to fit;
 *   - a prompt with one person loses partner acts (sex, after sex, cum in pussy) the user didn't ask for.
 * And, as an option, reinforceTags: a generic form next to each specific garment or hair tag ("skirt, black skirt"),
 * which some models (Anima among them) follow more closely. Every rule spares what the user asked for. Pure.
 */
import { getTagSlotFromOverrides } from '../../tag-taxonomy'

/** Things a picture shows only as a few pixels: drawn as noise, or as a different thing. */
const MICRO_OBJECTS = new Set([
  'bottle', 'cup', 'mug', 'plate', 'cutlery', 'spoon', 'fork', 'chopsticks', 'phone', 'cellphone', 'smartphone', 'book',
  'seashell', 'shell', 'starfish', 'pebble', 'key', 'wallet', 'food', 'remote control', 'cocktail glass', 'drinking glass',
  'sunscreen', 'crab', 'driftwood', 'fishing rod', 'can', 'pen', 'pencil', 'tissue box', 'condom', 'condom wrapper',
  'used condom', 'drinking straw', 'coin', 'lipstick tube', 'bottle cap',
])
/** Poses where the hands touch: the fingers come out fused or miscounted. */
const HANDS_TOUCHING = new Set([
  'hands together', 'own hands together', 'own hands clasped', 'interlocked fingers', 'steepled fingers', 'praying',
  'hands on own knees', 'fingers together',
])
/** Accessories too small for a full-body or wide shot. */
const SMALL_ACCESSORY_RE = /(^|\s)(earrings?|ring|nail polish|toenail polish|fingernails|toenails|anklet|toe ring|bracelet|bangle|hairpin|hairclip)$/
const WIDE_SHOTS = new Set(['full body', 'wide shot', 'very wide shot'])
/** Acts that need a partner, and their aftermath. */
const PARTNER_ACTS = new Set([
  'sex', 'vaginal', 'anal', 'after sex', 'after vaginal', 'after anal', 'implied sex', 'cum in pussy', 'cum in ass',
  'internal cumshot', 'creampie', 'tentacle sex', 'fellatio', 'irrumatio', 'paizuri', 'handjob', 'footjob', 'cunnilingus',
  'deepthroat', 'sex from behind', 'doggystyle', 'missionary', 'cowgirl position', 'reverse cowgirl position',
  'mating press', 'group sex', 'gangbang', 'threesome', 'bukkake', 'facial', 'after fellatio', 'after paizuri',
])

export interface PromptRulesInput {
  /** The prompt's tags in order, pack-normalized. */
  tags: readonly string[]
  /** People in the picture (1 for a prompt of one person). */
  headcount: number
  /** width / height of the picture the prompt is for; unknown: the full-body rule doesn't apply. */
  aspect?: number
  /** True for a tag the user asked for in any form: it always stays. */
  asked: (tag: string) => boolean
}

/** `tags` under the rules above, in order. `replaced` maps a tag to the one that took its place. */
export function applyPromptRules(input: PromptRulesInput): { tags: string[]; removed: string[]; replaced: Map<string, string> } {
  const { tags, asked } = input
  const set = new Set(tags)
  const removed: string[] = []
  const replaced = new Map<string, string>()
  const tall = input.aspect !== undefined && input.aspect < 1
  // A standing figure filling a tall picture top to bottom comes out squashed.
  const squashed = tall && set.has('standing') && set.has('full body') && !asked('full body') && !set.has('cowboy shot')
  const wide = tags.some((tag) => WIDE_SHOTS.has(tag)) && !squashed
  const out: string[] = []
  for (const tag of tags) {
    if (squashed && tag === 'full body') {
      replaced.set(tag, 'cowboy shot')
      out.push('cowboy shot')
      continue
    }
    const drop =
      !asked(tag) &&
      (MICRO_OBJECTS.has(tag) ||
        HANDS_TOUCHING.has(tag) ||
        (wide && SMALL_ACCESSORY_RE.test(tag)) ||
        (input.headcount === 1 && PARTNER_ACTS.has(tag)))
    if (drop) removed.push(tag)
    else out.push(tag)
  }
  return { tags: out, removed, replaced }
}

/** Generic forms that say nothing on their own ("hair", "eyes"): never added. */
const TOO_GENERIC = new Set(['hair', 'eyes', 'clothes', 'shirt collar'])
const REINFORCED = new Set(['clothing', 'appearance'])

/**
 * `tags` with the generic form of each specific clothing or appearance tag written just before it, when the taxonomy
 * knows that form in the same category and the prompt doesn't have it yet: "skirt, black skirt", "long hair, low-tied
 * long hair". The generic form is the longest ending of the tag that is a tag of its own.
 */
export function reinforceTags(tags: readonly string[], overrides: Record<string, string>): string[] {
  const present = new Set(tags)
  const out: string[] = []
  for (const tag of tags) {
    const category = getTagSlotFromOverrides(tag, overrides)?.category
    if (category && REINFORCED.has(category)) {
      const words = tag.split(' ')
      for (let i = 1; i < words.length; i++) {
        const generic = words.slice(i).join(' ')
        if (TOO_GENERIC.has(generic)) break
        if (getTagSlotFromOverrides(generic, overrides)?.category !== category) continue
        if (!present.has(generic)) {
          present.add(generic)
          out.push(generic)
        }
        break
      }
    }
    out.push(tag)
  }
  return out
}
