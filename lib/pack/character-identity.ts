/**
 * Pack Mode: who a character is, so a pack keeps them while everything else varies. Identity is what most of their posts
 * agree on (hair, eyes, signature accessories, body traits), read from their solo posts (typicalLook) or, when those are
 * too few, from their static trait profile (profileIdentity).
 */
import type { BooruPost, BooruProvider } from '../booru/types'
import { getProviderTagLimit } from '../booru/tag-limits'
import { getTagSlotFromOverrides, type TagCategory } from '../tag-taxonomy'
import { classifyPostForPack, normalizeTagForPack } from './pack-generator'
import { TRAIT_SHARE, isGroupCountTag, postCharacters } from './character-focus'
import { loadedTagBaseline, type TagBaseline } from './pack-vocabulary'
import { peopleVocabulary, postPeople } from './scene/people'

const MAX_IDENTITY_TAGS = 8

/** Posts showing the character alone needed before their typical look is trusted. */
const MIN_TYPICAL_POSTS = 5

/** A trait under half of a character's posts still counts at this share and DISTINCT_LIFT times its one-person baseline: taggers skip details. */
const DISTINCT_SHARE = 0.25
const DISTINCT_LIFT = 3
/** Posts a distinctive trait must be on, when the sample size is known: two posts can be one artist. */
const MIN_DISTINCT_POSTS = 3
/** Most hair tags in an identity, so eyes and body always fit under MAX_IDENTITY_TAGS. */
const MAX_HAIR_TAGS = 5

export type CharacterLook = 'typical' | 'card'

// Identity slots in prompt order. Head counts and demographics are left out.
const IDENTITY_ORDER = ['hair', 'eyes', 'signature', 'anatomy'] as const
const SIGNATURE_SLOTS = new Set(['accents', 'headwear', 'eyewear'])
/** A hair or eye colour on this share of posts leads even under half: taggers split one colour ("aqua", "blue"). */
const LEAD_COLOR_SHARE = 0.25
const HAIR_COLOR_RE = /^(aqua|black|blonde|blue|brown|green|grey|orange|pink|purple|red|silver|white) hair$/
// Bare bodies on explicit posts say what the picture shows, not who she is; "breasts" alone is on most women, a size can be hers.
const UNDRESSED_RE = /^(breasts|nipples|areolae?|pussy|vagina|clitoris|anus|ass|penis|testicles|navel|cleavage|thighs|nude|completely nude|collarbone|armpits|barefoot)$/
const SIZED_BREASTS_RE = /^((flat|small|medium|large|huge|gigantic) (breasts|chest))$/

const isSignatureSlot = (tag: string, overrides: Record<string, string>) => {
  const slot = getTagSlotFromOverrides(tag, overrides)
  return slot?.category === 'clothing' && !!slot.subcategory && SIGNATURE_SLOTS.has(slot.subcategory)
}

interface IdentityOptions {
  /** How common each tag is on pictures of one person; defaults to the loaded vocabulary's. Null: no distinctive traits. */
  baseline?: TagBaseline | null
  /** Posts the shares were measured on, when known. */
  posts?: number
}

/**
 * Who a character is, from how often each tag appears on them. Traits need half their posts, or a quarter when
 * distinctive; the leading hair and eye colour count under half too. One breast size at most. Hair and eyes come first
 * so the cap never cuts them for body tags.
 */
export function identityTags(
  shares: Iterable<readonly [string, number]>,
  overrides: Record<string, string>,
  { baseline = loadedTagBaseline(), posts }: IdentityOptions = {}
): string[] {
  const groups = new Map<string, [string, number][]>()
  for (const [tag, share] of shares) {
    if (UNDRESSED_RE.test(tag)) continue
    const slot = getTagSlotFromOverrides(tag, overrides)
    const group = slot?.category === 'appearance' ? slot.subcategory
      : isSignatureSlot(tag, overrides) ? 'signature'
      : undefined
    if (!group || !(IDENTITY_ORDER as readonly string[]).includes(group)) continue
    if (!groups.has(group)) groups.set(group, [])
    groups.get(group)!.push([tag, share])
  }
  const lead = (entries: [string, number][]) => {
    const [top] = entries.filter(([, share]) => share >= LEAD_COLOR_SHARE)
    return top ? [top] : []
  }
  // A tag too rare for the vocabulary is rarer than any in it: distinctive.
  const distinct = (tag: string, share: number) =>
    !!baseline && share >= DISTINCT_SHARE && (posts === undefined || share * posts >= MIN_DISTINCT_POSTS - 1e-9) &&
    share >= DISTINCT_LIFT * (baseline.get(tag) ?? 0)
  const picked = IDENTITY_ORDER.flatMap((group) => {
    const entries = [...(groups.get(group) ?? [])].sort((a, b) => b[1] - a[1])
    const common = entries.filter(([tag, share]) => share >= TRAIT_SHARE || distinct(tag, share))
    if (group === 'eyes') return common.length ? common : lead(entries)
    if (group === 'hair') {
      const hair = common.some(([tag]) => HAIR_COLOR_RE.test(tag))
        ? common
        : [...common, ...lead(entries.filter(([tag]) => HAIR_COLOR_RE.test(tag)))]
      return hair.slice(0, MAX_HAIR_TAGS)
    }
    if (group === 'anatomy') {
      const [size] = common.filter(([tag]) => SIZED_BREASTS_RE.test(tag))
      return common.filter(([tag]) => !SIZED_BREASTS_RE.test(tag) || tag === size?.[0])
    }
    return common
  })
  // "black hairband" already says "hairband": keep the more specific of the two.
  const names = picked.map(([tag]) => tag)
  const specific = picked.filter(([tag]) => !names.some((other) => other !== tag && isQualifiedVariant(other, tag)))
  return specific.slice(0, MAX_IDENTITY_TAGS).map(([tag]) => tag)
}

// Kinds of trait a character has one of: a tag the user wrote of the same kind replaces theirs.
const TRAIT_KINDS: readonly RegExp[] = [
  HAIR_COLOR_RE,
  /^(aqua|black|blue|brown|green|grey|orange|pink|purple|red|yellow|white) eyes$/,
  SIZED_BREASTS_RE,
  /^(short|medium|long|very long|absurdly long) hair$/,
]

/** A character's look minus the traits the user's own tags replace ("white hair" drops "black hair"), so a prompt never says both. */
export function lookYieldingTo(look: readonly string[], userTags: readonly string[]): string[] {
  const typed = userTags.map(normalizeTagForPack)
  const replaced = TRAIT_KINDS.filter((kind) => typed.some((t) => kind.test(t)))
  if (replaced.length === 0) return [...look]
  return look.filter((tag) => typed.includes(tag) || !replaced.some((kind) => kind.test(tag)))
}

/** True when `tag` is `base` or a qualified form of it ("black hairband" / "hairband"). Tags in spaced form. */
export function isQualifiedVariant(tag: string, base: string): boolean {
  return tag === base || tag.endsWith(` ${base}`)
}

/** Trait profiles by character name (lowercase, spaces): tag → share of their posts. */
type TraitProfiles = Record<string, Record<string, number>>

/** A character's identity from their static trait profile. No profile, no traits: the character tag alone carries it. */
export function profileIdentity(
  character: string,
  profiles: TraitProfiles,
  overrides: Record<string, string>,
  aliases: Record<string, string> = {},
  baseline: TagBaseline | null = loadedTagBaseline()
): string[] {
  const name = normalizeTagForPack(character)
  const profile = profiles[name] ?? profiles[aliases[name] ?? '']
  if (!profile) return []
  return identityTags(Object.entries(profile).map(([tag, share]) => [normalizeTagForPack(tag), share] as const), overrides, { baseline })
}

const SUBJECT_RE = /^(\d+\+?(girls?|boys?|others?)|multiple (girls|boys|others)|solo|solo focus)$/
// An artist's style written as a tag ("rariatto (ganguri) (style)") is not the character's look.
const STYLE_TAG_RE = /\(style\)$/

/** Whether a tag describes a character's look: not a name, head count, artist style or demographic tag. */
export function isLookTag(tag: string, names: ReadonlySet<string>, overrides: Record<string, string>): boolean {
  if (names.has(tag) || SUBJECT_RE.test(tag) || STYLE_TAG_RE.test(tag)) return false
  return getTagSlotFromOverrides(tag, overrides)?.subcategory !== 'demographics'
}

/** Splits an identity list into the look (Character) and signature accessories (Clothing, see pinnedTagsFor). */
export function splitSignature(tags: readonly string[], overrides: Record<string, string>): { look: string[]; signature: string[] } {
  return {
    look: tags.filter((t) => !isSignatureSlot(t, overrides)),
    signature: tags.filter((t) => isSignatureSlot(t, overrides)),
  }
}

const PERSON_COUNT_RE = /^1(girl|boy|other)$/

/**
 * Whether the post's tags put more than one person in the picture, read in the vocabulary of its site
 * (lib/pack/scene/people.ts). Rule34 writes one girl "1girls" and marks company with gender and group tags, so the
 * Danbooru reading would take every Rule34 post for a group. A post whose tags say nothing about people counts as one.
 */
function showsSeveralPeople(post: BooruPost, provider?: BooruProvider): boolean {
  const tags = (post.tag_string || '').split(/\s+/).filter(Boolean).map(normalizeTagForPack)
  if (peopleVocabulary(provider) !== 'rule34') {
    return tags.some(isGroupCountTag) || new Set(tags.filter((t) => PERSON_COUNT_RE.test(t))).size > 1
  }
  const { people, atLeast, reason } = postPeople(tags, provider)
  if (people) return people.girls + people.boys > 1
  // No composition: an open count, tags that disagree, or more than one person known for sure is company.
  return reason === 'open' || reason === 'contradiction' || atLeast.girls + atLeast.boys > 1
}

const namesOnly = (post: BooruPost, name: string) => {
  const people = postCharacters(post)
  return people.length === 1 && people[0] === name
}

function postsAlone(posts: readonly BooruPost[], name: string, provider?: BooruProvider): BooruPost[] {
  return posts.filter((p) => namesOnly(p, name) && !showsSeveralPeople(p, provider))
}

/**
 * Share of posts naming only `character` and tagged "solo" that postsAlone keeps; null when there are none. A low share
 * means the people tags are misread and the remaining posts are an odd few (see resolveLook). Posts without "solo" stay
 * out: a search by name alone brings real company too.
 */
export function postsAloneShare(posts: readonly BooruPost[], character: string, provider?: BooruProvider): number | null {
  const name = normalizeTagForPack(character)
  const solo = posts.filter((p) => namesOnly(p, name) && (p.tag_string || '').split(/\s+/).includes('solo'))
  return solo.length === 0 ? null : postsAlone(solo, name, provider).length / solo.length
}

/**
 * A character's typical look: what their solo posts agree on (identityTags). Null when too few posts show them alone.
 * `provider` sets the vocabulary used to read who is in each picture (Danbooru's when omitted).
 */
export function typicalLook(
  posts: readonly BooruPost[],
  character: string,
  overrides: Record<string, string>,
  baseline: TagBaseline | null = loadedTagBaseline(),
  provider?: BooruProvider
): string[] | null {
  const name = normalizeTagForPack(character)
  const alone = postsAlone(posts, name, provider)
  if (alone.length < MIN_TYPICAL_POSTS) return null
  const seen = new Map<string, number>()
  for (const post of alone) {
    const names = new Set([name, ...postCharacters(post)])
    const { appearance, clothing } = classifyPostForPack(post, overrides)
    const look = tidyCardLook([...appearance, ...clothing].filter((t) => isLookTag(t, names, overrides)))
    look.forEach((t) => seen.set(t, (seen.get(t) ?? 0) + 1))
  }
  return identityTags([...seen].map(([tag, n]) => [tag, n / alone.length] as const), overrides, { baseline, posts: alone.length })
}

/** Tags of an appearance list that say who is in the picture ("1girl", "female") rather than how they look; the prompt still needs them. */
export function subjectTags(tags: readonly string[], names: ReadonlySet<string>, overrides: Record<string, string>): string[] {
  return tags.filter((t) => !names.has(t) && !STYLE_TAG_RE.test(t) && !isLookTag(t, names, overrides))
}

const SOLO_RE = /^(solo|solo focus)$/
/** Share of a pool's posts tagged `solo` from which its prompts say "solo". High so mixed pools don't lose poses involving others. */
const SOLO_POOL_SHARE = 0.8

export function poolSoloShare(posts: readonly BooruPost[]): number | null {
  if (posts.length === 0) return null
  const solo = posts.filter((p) => (p.tag_string || '').split(/\s+/).includes('solo')).length
  return solo / posts.length
}

/**
 * A character's subject tags for a pack built from a pool. "solo" comes from the pool, not the character's own posts
 * (searched with "solo"): kept when nearly all pool posts are solo, dropped otherwise.
 */
export function subjectForPool(subject: readonly string[], soloShare: number | null): string[] {
  const own = subject.filter((t) => !SOLO_RE.test(t))
  return soloShare !== null && soloShare >= SOLO_POOL_SHARE ? [...own, 'solo'] : own
}

/** The subject tags most of a character's solo posts carry ("1girl"), most common first. Null when too few posts show them alone. */
export function typicalSubject(
  posts: readonly BooruPost[],
  character: string,
  overrides: Record<string, string>,
  provider?: BooruProvider
): string[] | null {
  const name = normalizeTagForPack(character)
  const alone = postsAlone(posts, name, provider)
  if (alone.length < MIN_TYPICAL_POSTS) return null
  const seen = new Map<string, number>()
  for (const post of alone) {
    const names = new Set([name, ...postCharacters(post)])
    const own = subjectTags(classifyPostForPack(post, overrides).appearance, names, overrides)
    new Set(own).forEach((t) => seen.set(t, (seen.get(t) ?? 0) + 1))
  }
  return [...seen]
    .filter(([, n]) => n / alone.length >= TRAIT_SHARE)
    .sort((a, b) => b[1] - a[1])
    .map(([tag]) => tag)
}

// Other boorus' spellings of one Danbooru tag. Kept short: the prose converter's full alias table is too large for code every page loads.
const LOOK_SYNONYMS: Record<string, string> = {
  boobs: 'breasts', tits: 'breasts', titties: 'breasts', 'big boobs': 'large breasts', 'big breasts': 'large breasts',
  'big tits': 'large breasts', 'huge boobs': 'huge breasts', 'huge tits': 'huge breasts', butt: 'ass', 'big butt': 'huge ass',
  'big ass': 'huge ass', 'pink nipples': 'nipples', 'exposed nipples': 'nipples', 'nipples outside': 'nipples',
}
// Card details that don't make the character ("red nails", "toes") and labels that repeat the head count ("female").
const MINOR_LOOK_RE = /(^|\s)(nails|nail polish|fingernails|toenails|toenail polish)$|^(toes|feet|soles|chest|female|girl|woman|light skin|light-skinned female|fair skin)$/

export function isNoiseLookTag(tag: string): boolean {
  return MINOR_LOOK_RE.test(tag) || tag in LOOK_SYNONYMS
}

export function tidyCardLook(tags: readonly string[]): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  for (const raw of tags) {
    const tag = LOOK_SYNONYMS[raw] ?? raw
    if (MINOR_LOOK_RE.test(tag) || seen.has(tag)) continue
    seen.add(tag)
    out.push(tag)
  }
  return out
}

/** Tags that stay while their category varies (signature accessories). Off takes them out, like muting their part or removing the tag. */
export function pinnedTagsFor(
  tags: readonly string[],
  category: TagCategory,
  state: {
    lockedCategories: ReadonlySet<TagCategory>
    excludedBaseTags: ReadonlySet<string>
    mutedSlots: ReadonlySet<string>
    axisMinCounts: Partial<Record<TagCategory, number>>
  },
  overrides: Record<string, string>
): string[] {
  if (!state.lockedCategories.has(category) && state.axisMinCounts[category] === 0) return []
  return tags.filter((tag) => {
    const slot = getTagSlotFromOverrides(tag, overrides)?.slot
    return !state.excludedBaseTags.has(tag) && !(slot && state.mutedSlots.has(slot))
  })
}

/** The search for a character's own posts: their tag plus `solo` when the booru's tag limit leaves room. */
export function characterSearchTags(character: string, provider: BooruProvider): string {
  const tag = character.trim().replace(/\s+/g, '_')
  return getProviderTagLimit(provider) >= 2 ? `${tag}, solo` : tag
}
