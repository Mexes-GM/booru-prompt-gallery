/** The brief: one record of what a pack asks for. Pure functions; each returns a new brief. */
import { getTagSlotFromOverrides } from '../tag-taxonomy'
import { splitCommaSeparatedTags } from '../utils/tag-utils'
import { readWeightedTag, writeWeight } from '../weight-utils'
import { normalizeTagForPack } from './pack-generator'
import { COUNT_TAG_RE, createPermanence, type Permanence } from './scene/permanence'
import { briefRouteOf, tagRole, type TagRole, type TagRoleContext } from './tag-role'
import { loadedTagRelations, type TagRelations } from '../tag-relations'
import { MAX_CAST, MAX_TURNS_CAST, type CastRole } from './scene/cast'
import type { PackPeople } from './scene/scene-pool'
import type { CastGender, CastSource } from './cast-picker'

/** What a requested tag is about. Decides how the engine treats it. */
export type RequestRole = 'wearing' | 'doing' | 'where' | 'also'

export interface PackRequest {
  tag: string
  role: RequestRole
  /** Wearing/Where: true = this exact tag goes in every prompt; otherwise a condition met with a different form per prompt (briefConditions). */
  exact?: true
  /** Where: time of day, weather, light ("night"). A condition by default; exact, it goes on whatever scene each prompt has (as Also). */
  ambience?: true
}

/** What differs from one prompt to the next. */
export type ChangesAxis = 'scene' | 'outfit' | 'pose' | 'place' | 'expression'

export interface BriefCharacter {
  /** Character tag, or null for an unnamed one (pasted prompt, original character). */
  tag: string | null
  role?: CastRole
  addedLook: string[]
  /** Look tags the user took off the character's usual look. */
  removedLook: string[]
}

export interface PackBrief {
  who: BriefCharacter[]        // 1 to castLimit(brief): MAX_CAST together, MAX_TURNS_CAST one per prompt
  requests: PackRequest[]      // in every prompt
  never: string[]              // in none
  /** The Style row: style, meta, artist and copyright tags, plus tags the taxonomy doesn't know (LoRA triggers). First in every prompt, as typed. */
  literal: string[]
  /** How the pack's non-character people look ("dark-skinned male"). */
  others: string[]
  people: PackPeople | null    // null: decided from the scenes
  changes: ChangesAxis         // default 'scene'
  leftOut: string[]            // ids of scenes the user removed
  /** With `changes` on one part: post id of the scene that repeats, if the user chose one. */
  baseScene?: number
  /** With `changes` on one part: ids of scenes whose part the user left out (apart from `leftOut`). */
  leftOutVariants?: string[]
  /** Wearing: outfit-library styles ("swimwear"); every prompt wears a whole outfit of one. */
  outfitStyles?: string[]
  /** How much of a library outfit goes in a prompt: main pieces ('simple', default) or all ('full'). */
  outfitDetail?: 'simple' | 'full'
  /** More make-ups mixed with `people` (ScenePackArgs.compositions). */
  peopleMix?: PackPeople[]
  /** With 2+ named characters: 'together' (default) puts all in every prompt; 'turns' gives each prompt one, in turn. */
  castMode?: CastMode
  /** No named character: each prompt gets a different known character (most posted or a series). Ends when one is named. */
  randomCast?: RandomCast
  /**
   * Weights typed with a tag ("(excessive cum:2)"), by normalized tag. The brief routes the bare tag;
   * writeBriefWeights writes the weight in every prompt, over the global one. Never 1, never on a Never tag.
   */
  weights?: Record<string, number>
}

/** Random known characters, one per prompt. */
export interface RandomCast {
  source: CastSource
  /** 'auto': the gender the People line leaves room for (randomCastGender). */
  gender: CastGender | 'auto'
  /** Characters drawn, in prompt order, as the pack's site names them; stored so a reload shows the same. Locked rows keep theirs on regenerate. */
  drawn: CastMember[]
}

/** How the named characters share a pack: all in every prompt, or one per prompt in turn. */
export type CastMode = 'together' | 'turns'

/** The engine's view of a brief. */
export interface SceneRequests {
  select: string[]    // role 'doing': the engine chooses scenes that have them
  wearing: string[]   // imposed; replace the character's and the scene's clothes
  where: string[]     // imposed; replace the scene's place
  also: string[]      // imposed; pass the same ownership rule
  literal: string[]   // first, as typed
  others?: string[]   // how the people who are not the characters look; only where the prompt has someone besides them
  /** Tags of `wearing` / `where` met as conditions: each prompt gets the tag or a qualified form ("white bikini"), a different one per prompt. Unlisted tags are exact. */
  conditions?: string[]
  /** Outfit-library styles ("summer"): every prompt wears a whole outfit of one, different per prompt. With `wearing` conditions, only outfits that meet them. */
  outfitStyles?: string[]
}

type BriefSceneRequests = SceneRequests

/** Where a typed tag belongs in the brief. */
export type BriefRoute =
  | { kind: 'request'; role: RequestRole }
  | { kind: 'character' }   // a character-name tag
  | { kind: 'look' }        // a lasting trait: hair, eyes, body
  | { kind: 'people' }      // a people-count tag, or "solo"
  | { kind: 'composition' } // who is in the picture and how they pair up ("hetero", "male focus"): set by People, never a tag
  | { kind: 'literal' }     // how the picture is made (style, meta), a name of an artist or a work, or unknown

// ── Weighted tags ───────────────────────────────────────────────────────────────

/** A tag as typed, read once: `name` normalized without weight, `typed` the bare tag (Style keeps it so), `weight` as given. */
export function readBriefTag(raw: string): { name: string; typed: string; weight?: number } {
  const { tag, weight } = readWeightedTag(raw)
  return { name: normalizeTagForPack(tag), typed: tag, ...(weight !== undefined ? { weight } : {}) }
}

/** The brief's name of a typed tag: normalized, without a weight ("(Excessive_Cum:2)" -> "excessive cum"). */
export const briefTagName = (raw: string): string => readBriefTag(raw).name

/** Sets the weight of a tag on a brief being built (`next` is a clone): 1 clears it, undefined leaves it. */
function setWeight(next: PackBrief, name: string, weight: number | undefined): void {
  if (weight === undefined || !name) return
  const weights = { ...(next.weights ?? {}) }
  if (weight === 1) delete weights[name]
  else weights[name] = weight
  if (Object.keys(weights).length > 0) next.weights = weights
  else delete next.weights
}

/** The brief without weights for tags it no longer puts in the prompts (removed, or in Never). */
function pruneWeights(brief: PackBrief): PackBrief {
  if (!brief.weights) return brief
  const kept = new Set(briefTags(brief).map(normalizeTagForPack))
  const entries = Object.entries(brief.weights).filter(([name]) => kept.has(name))
  if (entries.length === Object.keys(brief.weights).length) return brief
  const next = { ...brief }
  if (entries.length > 0) next.weights = Object.fromEntries(entries)
  else delete next.weights
  return next
}

export const tagWeight = (brief: Pick<PackBrief, 'weights'>, tag: string): number | undefined =>
  brief.weights?.[briefTagName(tag)]

/** A tag as the brief shows and stores it in a list of typed tags (Style defaults): with its weight. */
export const weightedTag = (brief: Pick<PackBrief, 'weights'>, tag: string): string => writeWeight(tag, tagWeight(brief, tag))

/** A finished prompt with the brief's weights written on its tags; the brief's weight wins over the global one. */
export function writeBriefWeights(prompt: string, weights: Readonly<Record<string, number>> | undefined): string {
  if (!weights || Object.keys(weights).length === 0 || !prompt) return prompt
  let changed = false
  const out = prompt.split(',').map((piece) => {
    const token = piece.trim()
    if (!token) return piece
    const { tag } = readWeightedTag(token)
    const weight = weights[normalizeTagForPack(tag)]
    if (weight === undefined) return piece
    changed = true
    return writeWeight(tag, weight)
  })
  return changed ? out.map((t) => t.trim()).filter(Boolean).join(', ') : prompt
}

/** A pack prompt with the brief's weights written on it (writeBriefWeights); the same object without any. */
export function weighPrompt<P extends { prompt: string }>(prompt: P, brief: Pick<PackBrief, 'weights'>): P {
  const text = writeBriefWeights(prompt.prompt, brief.weights)
  return text === prompt.prompt ? prompt : { ...prompt, prompt: text }
}

/** For briefs stored before weights existed: weight syntax in tags becomes the bare tag plus its weight. Same object when none. */
export function liftBriefWeights(brief: PackBrief): PackBrief {
  const weighted = (t: string) => readWeightedTag(t).weight !== undefined
  const lists = [brief.never, brief.literal, brief.others, ...brief.who.map((c) => c.addedLook), brief.requests.map((r) => r.tag), brief.who.flatMap((c) => (c.tag ? [c.tag] : []))]
  if (!lists.some((list) => list.some(weighted))) return brief
  const next = cloneBrief(brief)
  const lift = (t: string, keep?: 'typed') => {
    const read = readBriefTag(t)
    if (read.weight === undefined) return t
    setWeight(next, read.name, read.weight)
    return keep ? read.typed : read.name
  }
  next.requests = next.requests.map((r) => ({ ...r, tag: lift(r.tag) }))
  next.literal = next.literal.map((t) => lift(t, 'typed'))
  next.others = next.others.map((t) => lift(t))
  next.who = next.who.map((c) => ({ ...c, tag: c.tag === null ? null : lift(c.tag), addedLook: c.addedLook.map((t) => lift(t)) }))
  next.never = next.never.map(briefTagName)
  return pruneWeights(next)
}

const same = (a: string, b: string) => normalizeTagForPack(a) === normalizeTagForPack(b)
const without = (list: readonly string[], tag: string) => list.filter((t) => !same(t, tag))
const has = (list: readonly string[], tag: string) => list.some((t) => same(t, tag))

function isPeopleTag(normalized: string): boolean {
  return normalized === 'solo' || COUNT_TAG_RE.test(normalized)
}

// ── The role of a tag (lib/pack/tag-role.ts) ──────────────────────────────────

/**
 * Permanence data for reading roles, once loaded; until then slot defaults apply. A call can pass its
 * own `permanence`: a start made before the data loaded is placed again with it (settleStart).
 */
let routePermanence: ((tag: string) => Permanence) | undefined
export function setRoutePermanence(permanence: ((tag: string) => Permanence) | undefined): void {
  routePermanence = permanence
}

// One context per set of data: tagRole caches its answers per context object.
let lastContext: { overrides: Record<string, string>; permanence?: (tag: string) => Permanence; relations: TagRelations | null; ctx: TagRoleContext } | null = null
const castContexts = new WeakMap<TagRoleContext, Map<string, TagRoleContext>>()
function routeContext(overrides: Record<string, string>, permanence: ((tag: string) => Permanence) | undefined = routePermanence): TagRoleContext {
  if (permanence && permanence !== routePermanence) return contextWith(overrides, permanence)
  const relations = loadedTagRelations()
  if (lastContext && lastContext.overrides === overrides && lastContext.permanence === routePermanence && lastContext.relations === relations) {
    return lastContext.ctx
  }
  const ctx: TagRoleContext = { overrides, permanence: routePermanence ?? lookStaysPermanence(overrides), relations }
  lastContext = { overrides, permanence: routePermanence, relations, ctx }
  return ctx
}
// A context for a permanence passed by the caller: one per permanence, rebuilt when the data it reads changes.
const explicitContexts = new WeakMap<(tag: string) => Permanence, TagRoleContext>()
function contextWith(overrides: Record<string, string>, permanence: (tag: string) => Permanence): TagRoleContext {
  const relations = loadedTagRelations()
  const found = explicitContexts.get(permanence)
  if (found && found.overrides === overrides && found.relations === relations) return found
  const ctx: TagRoleContext = { overrides, permanence, relations }
  explicitContexts.set(permanence, ctx)
  return ctx
}

/** Until permanence loads: slot defaults, except look tags (hair, eyes, body) stay traits; which looks belong to the picture ("navel") only the data says. */
const fallbackPermanences = new WeakMap<Record<string, string>, (tag: string) => Permanence>()
function lookStaysPermanence(overrides: Record<string, string>): (tag: string) => Permanence {
  let lookup = fallbackPermanences.get(overrides)
  if (lookup) return lookup
  const byDefault = createPermanence({}, overrides)
  lookup = (tag: string) => {
    const kind = byDefault(tag)
    return kind === 'state' && getTagSlotFromOverrides(normalizeTagForPack(tag), overrides)?.category === 'appearance' ? 'identity' : kind
  }
  fallbackPermanences.set(overrides, lookup)
  return lookup
}
function castContext(base: TagRoleContext, cast: readonly CastRole[]): TagRoleContext {
  const key = [...cast].sort().join('+')
  let byCast = castContexts.get(base)
  if (!byCast) castContexts.set(base, (byCast = new Map()))
  let ctx = byCast.get(key)
  if (!ctx) byCast.set(key, (ctx = { ...base, cast: [...cast] }))
  return ctx
}

export const briefRole = (tag: string, overrides: Record<string, string>, permanence?: (tag: string) => Permanence): TagRole =>
  tagRole(briefTagName(tag), routeContext(overrides, permanence))

/** Where a tag goes, from its role (briefRouteOf): one rule for every way in. People counts come first. `permanence`: see routePermanence. */
export function routeTag(tag: string, overrides: Record<string, string>, permanence?: (tag: string) => Permanence): BriefRoute {
  const normalized = briefTagName(tag)
  if (isPeopleTag(normalized)) return { kind: 'people' }
  return routeOfRole(briefRole(normalized, overrides, permanence))
}

const GRIP_PHRASE = /^(holding|carrying|wielding|riding)\s/

function routeOfRole(role: TagRole): BriefRoute {
  // "holding sword" stays Also: the engine's test fixes it there (an object asked for, not a pose that picks scenes). An action filed with objects ("reading") is Doing.
  if (role.kind === 'action' && GRIP_PHRASE.test(role.tag) && !role.slot?.startsWith('pose:')) return { kind: 'request', role: 'also' }
  switch (briefRouteOf(role)) {
    case 'Who': return role.kind === 'name' ? { kind: 'character' } : { kind: 'look' }
    // Without a cast nobody is "the others": isOthersTag decides it with the cast.
    case 'Others': return role.kind === 'aspect' && role.duration === 'state' ? { kind: 'request', role: 'also' } : { kind: 'look' }
    case 'Wearing': return { kind: 'request', role: 'wearing' }
    case 'Doing': return { kind: 'request', role: 'doing' }
    case 'Where':
    case 'Ambience': return { kind: 'request', role: 'where' }
    case 'Also': return { kind: 'request', role: 'also' }
    case 'People': return { kind: 'composition' }
    case 'Style': return { kind: 'literal' }
  }
}

/** Time of day, weather, light, effects: shown in Where, asked of the engine as Also. */
export const isAmbienceTag = (tag: string, overrides: Record<string, string>, permanence?: (tag: string) => Permanence): boolean =>
  briefRole(tag, overrides, permanence).kind === 'ambience'

/** A row of the brief a tag can be typed in. `style` is the row of `literal`. */
export type TypedRow = 'who' | RequestRole | 'style'

/** What a suggestion of the autocomplete said a tag is: a general tag, or an artist, a work, a meta tag. */
export type SuggestedKind = 'general' | 'artist' | 'copyright' | 'meta'

/**
 * The request role for `addTag` when a tag is typed in a row; undefined puts it in `literal` (Style).
 * A tag with a role goes where the role says. For unknown tags: "@name" goes to Style; a picked
 * suggestion follows its kind (general to Also, artist/work/meta to Style); otherwise Wearing, Doing
 * and Where stay, other rows go to Style.
 */
export function typedRole(tag: string, typedIn: TypedRow, overrides: Record<string, string>, suggested?: SuggestedKind): RequestRole | undefined {
  const route = routeTag(tag, overrides)
  if (route.kind === 'request') return route.role
  if (route.kind !== 'literal') return undefined
  if (briefRole(tag, overrides).kind !== 'unknown') return undefined
  if (readWeightedTag(tag).tag.startsWith('@')) return undefined
  if (suggested) return suggested === 'general' ? 'also' : undefined
  return typedIn === 'wearing' || typedIn === 'doing' || typedIn === 'where' ? typedIn : undefined
}

/**
 * True for a tag about the pack's people who are not its characters (owner `others`): a person of a
 * gender none of the characters has, the other gender's anatomy, or a comparison ("interracial").
 * Decided only when all characters share one gender (with both, a "male" tag may be one of them).
 */
export function isOthersTag(
  tag: string,
  castRoles: ReadonlyArray<CastRole | null | undefined>,
  overrides: Record<string, string>,
  permanence: (tag: string) => Permanence
): boolean {
  const cast = Array.from(new Set(castRoles.filter((r): r is CastRole => !!r)))
  if (cast.length !== 1) return false
  const name = briefTagName(tag)
  if (isPeopleTag(name)) return false
  const role = tagRole(name, castContext(routeContext(overrides, permanence), cast))
  if (role.owner === 'others') return role.kind !== 'composition'
  // The other sex's genitals are another person's ("huge penis" next to a girl).
  if (role.kind !== 'aspect') return false
  const other = cast[0] === 'girl' ? MALE_GENITALS : FEMALE_GENITALS
  return other.test(name)
}
const MALE_GENITALS = /\b(penis(es)?|testicles|scrotum|foreskin)\b/
const FEMALE_GENITALS = /\b(pussy|vulva|vagina|clitoris|labia)\b/

export function addOther(brief: PackBrief, tag: string): PackBrief {
  const { name, weight } = readBriefTag(tag)
  if (!name) return brief
  const next = cloneBrief(brief)
  next.never = without(next.never, name)
  next.who.forEach((c) => { c.addedLook = without(c.addedLook, name) })
  if (!has(next.others, name)) next.others.push(name)
  setWeight(next, name, weight)
  return next
}

function cloneBrief(brief: PackBrief): PackBrief {
  return {
    ...brief,
    who: brief.who.map((c) => ({ ...c, addedLook: [...c.addedLook], removedLook: [...c.removedLook] })),
    requests: brief.requests.map((r) => ({ ...r })),
    never: [...brief.never],
    literal: [...brief.literal],
    others: [...brief.others],
    people: brief.people ? { ...brief.people } : null,
    leftOut: [...brief.leftOut],
    ...(brief.leftOutVariants ? { leftOutVariants: [...brief.leftOutVariants] } : {}),
    ...(brief.outfitStyles ? { outfitStyles: [...brief.outfitStyles] } : {}),
    ...(brief.peopleMix ? { peopleMix: brief.peopleMix.map((p) => ({ ...p })) } : {}),
    ...(brief.randomCast ? { randomCast: { ...brief.randomCast, drawn: brief.randomCast.drawn.map((m) => ({ ...m })) } } : {}),
    ...(brief.weights ? { weights: { ...brief.weights } } : {}),
  }
}

/** True when each prompt has one named character, in turn: 'turns' with 2+ of them (with one, the pack is just theirs). */
export const castTurns = (brief: Pick<PackBrief, 'who' | 'castMode'>): boolean =>
  brief.castMode === 'turns' && brief.who.filter((c) => c.tag !== null).length >= 2

/** Most characters the brief can name: MAX_CAST together, MAX_TURNS_CAST one per prompt. */
export const castLimit = (brief: Pick<PackBrief, 'castMode'>): number => (brief.castMode === 'turns' ? MAX_TURNS_CAST : MAX_CAST)

const namedCount = (brief: Pick<PackBrief, 'who'>) => brief.who.filter((c) => c.tag !== null).length

/** Sets how named characters share the pack ('together' is the default, not stored). Together holds at most MAX_CAST: with more, the brief is unchanged. */
export function setCastMode(brief: PackBrief, mode: CastMode): PackBrief {
  if ((brief.castMode ?? 'together') === mode) return brief
  if (mode === 'together' && namedCount(brief) > MAX_CAST) return brief
  const next = cloneBrief(brief)
  if (mode === 'turns') next.castMode = 'turns'
  else delete next.castMode
  return next
}

/** A turns brief as one brief per named character, each alone in Who. */
export function turnBriefs(brief: PackBrief): PackBrief[] {
  return brief.who.filter((c) => c.tag !== null).map((c) => {
    const next = cloneBrief(brief)
    next.who = [{ ...c, addedLook: [...c.addedLook], removedLook: [...c.removedLook] }]
    delete next.castMode
    return next
  })
}

const unnamedCharacter = (): BriefCharacter => ({ tag: null, addedLook: [], removedLook: [] })

export function emptyBrief(): PackBrief {
  return { who: [unnamedCharacter()], requests: [], never: [], literal: [], others: [], people: null, changes: 'scene', leftOut: [] }
}

/**
 * Puts a typed tag where it belongs. `into` matters only for tags the taxonomy doesn't know: they
 * stay in that slot as a request. A known request keeps its own role; characters, looks and counts
 * go where they go. Counts are ignored here (People is decided elsewhere). `permanence`: see routePermanence.
 */
export function addTag(
  brief: PackBrief,
  tag: string,
  overrides: Record<string, string>,
  into?: RequestRole,
  permanence?: (tag: string) => Permanence
): PackBrief {
  const { name, typed, weight } = readBriefTag(tag)
  if (!name) return brief
  const route = routeTag(name, overrides, permanence)
  // A count sets People; a pairing ("hetero") or a focus is who is in the picture: neither is a tag of the brief.
  if (route.kind === 'people' || route.kind === 'composition') return brief

  const next = cloneBrief(brief)
  next.never = without(next.never, name)

  if (route.kind === 'character' || route.kind === 'look') {
    const added = route.kind === 'character' ? addCharacter(next, name) : addLook(next, next.who[0].tag, name)
    if (added === next) return next
    setWeight(added, name, weight)
    return pruneWeights(added)
  }

  const role: RequestRole | null = route.kind === 'request' ? route.role : into ?? null
  if (role) {
    const ambience = role === 'where' && isAmbienceTag(name, overrides, permanence)
    if (!next.requests.some((r) => same(r.tag, name))) next.requests.push(ambience ? { tag: name, role, ambience: true } : { tag: name, role })
  } else if (!has(next.literal, name)) {
    next.literal.push(typed)
  }
  setWeight(next, name, weight)
  return next
}

/**
 * Adds a character by name without asking the taxonomy (a searched name may not be in overrides yet).
 * Never repeated, capped at castLimit. The first named character takes over the unnamed one's look
 * and role, so a pasted single-character prompt doesn't become a group.
 */
export function addCharacter(brief: PackBrief, name: string): PackBrief {
  const { name: tag, weight } = readBriefTag(name)
  if (!tag) return brief
  const next = cloneBrief(brief)
  delete next.randomCast
  setWeight(next, tag, weight)
  if (next.who.some((c) => c.tag !== null && same(c.tag, tag))) return next
  const [first] = next.who
  if (next.who.length === 1 && first.tag === null) {
    next.who = [{ ...first, tag }]
  } else if (next.who.length < castLimit(next)) {
    next.who.push({ tag, addedLook: [], removedLook: [] })
  }
  return pruneWeights(next)
}

/** A character a quick cast adds: name and, when known, gender. */
export interface CastMember {
  tag: string
  role?: CastRole | null
}

/**
 * Adds several characters at once, as addCharacter does; names already in Who are skipped. With 2+
 * named after it the pack goes to castMode 'turns' (up to MAX_TURNS_CAST; the rest are left out);
 * the user can still pick Together while there are at most MAX_CAST.
 */
export function addCast(brief: PackBrief, members: readonly CastMember[]): PackBrief {
  const fresh = members.filter((m) => briefTagName(m.tag))
  if (fresh.length === 0) return brief
  let next = cloneBrief(brief)
  const wasTurns = next.castMode === 'turns'
  next.castMode = 'turns'
  for (const member of fresh) {
    const tag = briefTagName(member.tag)
    const had = namedCount(next)
    next = addCharacter(next, member.tag)
    if (namedCount(next) === had || !member.role) continue
    const added = next.who.find((c) => c.tag !== null && same(c.tag, tag))
    if (added && !added.role) added.role = member.role
  }
  // One character alone has no one to take turns with: the pack stays as it was.
  if (namedCount(next) < 2 && !wasTurns) delete next.castMode
  return next
}

const findCharacter = (brief: PackBrief, character: string | null) =>
  brief.who.find((c) => (character === null ? c.tag === null : c.tag !== null && same(c.tag, character)))

/** Adds a look tag to a character and takes it off that character's removed look. Unknown character: unchanged. */
export function addLook(brief: PackBrief, character: string | null, tag: string): PackBrief {
  const { name, weight } = readBriefTag(tag)
  if (!name || !findCharacter(brief, character)) return brief
  const next = cloneBrief(brief)
  const target = findCharacter(next, character)!
  target.removedLook = without(target.removedLook, name)
  if (!has(target.addedLook, name)) target.addedLook.push(name)
  setWeight(next, name, weight)
  return next
}

/** Takes a look tag off a character: an added one just goes, a usual trait joins the removed look. Unknown character: unchanged. */
export function removeLook(brief: PackBrief, character: string | null, tag: string): PackBrief {
  const name = briefTagName(tag)
  if (!name || !findCharacter(brief, character)) return brief
  const next = cloneBrief(brief)
  const target = findCharacter(next, character)!
  if (has(target.addedLook, name)) target.addedLook = without(target.addedLook, name)
  else if (!has(target.removedLook, name)) target.removedLook.push(name)
  return pruneWeights(next)
}

/** Gives back a usual trait that was taken off a character. Unknown character: unchanged. */
export function restoreLook(brief: PackBrief, character: string | null, tag: string): PackBrief {
  if (!findCharacter(brief, character)) return brief
  const next = cloneBrief(brief)
  const target = findCharacter(next, character)!
  target.removedLook = without(target.removedLook, briefTagName(tag))
  return next
}

/** Takes a tag off the requests, the literals, the others' look and every character's added look. */
export function removeTag(brief: PackBrief, tag: string): PackBrief {
  return pruneWeights(dropTag(brief, briefTagName(tag)))
}

/** removeTag, keeping the weight (settleStart puts the tag back elsewhere). */
function dropTag(brief: PackBrief, name: string): PackBrief {
  const next = cloneBrief(brief)
  next.requests = next.requests.filter((r) => !same(r.tag, name))
  next.literal = without(next.literal, name)
  next.others = without(next.others, name)
  next.who.forEach((c) => { c.addedLook = without(c.addedLook, name) })
  return next
}

/** "Never include": the tag leaves everything the brief asks for and joins `never`, without a weight. */
export function addNever(brief: PackBrief, tag: string): PackBrief {
  const name = briefTagName(tag)
  if (!name) return brief
  const next = dropTag(brief, name)
  if (!has(next.never, name)) next.never.push(name)
  return pruneWeights(next)
}

export function removeNever(brief: PackBrief, tag: string): PackBrief {
  const next = cloneBrief(brief)
  next.never = without(next.never, briefTagName(tag))
  return next
}

/** Drops a character; the brief always keeps at least the unnamed one. */
export function removeCharacter(brief: PackBrief, tag: string): PackBrief {
  const next = cloneBrief(brief)
  next.who = next.who.filter((c) => c.tag === null || !same(c.tag, briefTagName(tag)))
  if (next.who.length === 0) next.who = [unnamedCharacter()]
  return pruneWeights(next)
}

/** Sets (or, with undefined, clears) the role of the character with this tag; null picks the unnamed one. */
export function setCharacterRole(brief: PackBrief, tag: string | null, role: CastRole | undefined): PackBrief {
  const next = cloneBrief(brief)
  for (const c of next.who) {
    const match = tag === null ? c.tag === null : c.tag !== null && same(c.tag, tag)
    if (!match) continue
    if (role) c.role = role
    else delete c.role
  }
  return next
}

/** Sets the one make-up of the pack (the others it mixed in go). */
export function setPeople(brief: PackBrief, people: PackPeople | null): PackBrief {
  const next: PackBrief = { ...cloneBrief(brief), people: people ? { ...people } : null }
  delete next.peopleMix
  return next
}

const samePeople = (a: PackPeople, b: PackPeople) => a.girls === b.girls && a.boys === b.boys

/** The make-ups the brief asks for: `people` and the ones mixed in; none while the scenes decide. */
export const briefCompositions = (brief: Pick<PackBrief, 'people' | 'peopleMix'>): PackPeople[] =>
  brief.people ? [brief.people, ...(brief.peopleMix ?? [])] : []

/** Marks or unmarks a make-up on People. `current` is the pack's make-up while the brief sets none (it becomes first). The last one marked can't be unmarked. */
export function toggleComposition(brief: PackBrief, option: PackPeople, current: PackPeople | null): PackBrief {
  const selected = brief.people ? briefCompositions(brief) : current ? [current] : []
  const marked = selected.some((p) => samePeople(p, option))
  if (marked && selected.length <= 1) return brief
  const list = marked ? selected.filter((p) => !samePeople(p, option)) : [...selected, option]
  const next = setPeople(brief, list[0] ?? null)
  if (list.length > 1) next.peopleMix = list.slice(1).map((p) => ({ ...p }))
  return next
}

export function setChanges(brief: PackBrief, changes: ChangesAxis): PackBrief {
  return { ...cloneBrief(brief), changes }
}

/** Chooses what changes. Another part resets the repeating scene and the left-out variants; left-out scenes of a whole-scene pack stay. */
export function chooseChanges(brief: PackBrief, changes: ChangesAxis): PackBrief {
  const next = { ...cloneBrief(brief), changes }
  if (changes === brief.changes) return next
  delete next.baseScene
  delete next.leftOutVariants
  return next
}

export function setBaseScene(brief: PackBrief, postId: number | undefined): PackBrief {
  const next = cloneBrief(brief)
  if (postId === undefined) delete next.baseScene
  else {
    next.baseScene = postId
    // The scene that repeats can't be left out.
    if (next.leftOutVariants) next.leftOutVariants = next.leftOutVariants.filter((x) => x !== String(postId))
  }
  return next
}

export function leaveOutVariant(brief: PackBrief, id: string): PackBrief {
  const next = cloneBrief(brief)
  const list = next.leftOutVariants ?? []
  next.leftOutVariants = list.includes(id) ? list : [...list, id]
  return next
}

export function restoreVariant(brief: PackBrief, id: string): PackBrief {
  const next = cloneBrief(brief)
  next.leftOutVariants = (next.leftOutVariants ?? []).filter((x) => x !== id)
  return next
}

export function leaveOutScene(brief: PackBrief, id: string): PackBrief {
  const next = cloneBrief(brief)
  if (!next.leftOut.includes(id)) next.leftOut.push(id)
  return next
}

export function restoreScene(brief: PackBrief, id: string): PackBrief {
  const next = cloneBrief(brief)
  next.leftOut = next.leftOut.filter((x) => x !== id)
  return next
}

/** Splits a pasted prompt into the brief; counts and "solo" come back apart. `permanence`: see routePermanence. */
export function briefFromPrompt(
  text: string,
  overrides: Record<string, string>,
  permanence?: (tag: string) => Permanence
): { brief: PackBrief; peopleTags: string[] } {
  let brief = emptyBrief()
  const peopleTags: string[] = []
  for (const tag of splitCommaSeparatedTags(text)) {
    const name = briefTagName(tag)
    if (!name) continue
    // Counts and pairings ("hetero") set People: kept apart, never lost.
    const kind = routeTag(name, overrides, permanence).kind
    if (kind === 'people' || kind === 'composition') {
      if (!peopleTags.includes(name)) peopleTags.push(name)
    } else {
      brief = addTag(brief, tag, overrides, undefined, permanence)
    }
  }
  return { brief, peopleTags }
}

/** The brief a gallery card starts: characters and look go in, its clothes and poses are only offered, the rest is dropped. `permanence`: see routePermanence. */
export function briefFromCard(
  tags: readonly string[],
  overrides: Record<string, string>,
  permanence?: (tag: string) => Permanence
): { brief: PackBrief; offered: { outfit: string[]; pose: string[] }; peopleTags: string[] } {
  let brief = emptyBrief()
  const offered = { outfit: [] as string[], pose: [] as string[] }
  const peopleTags: string[] = []
  const offer = (list: string[], name: string) => { if (!list.includes(name)) list.push(name) }
  for (const tag of tags) {
    const name = briefTagName(tag)
    if (!name) continue
    const route = routeTag(name, overrides, permanence)
    if (route.kind === 'people' || route.kind === 'composition') offer(peopleTags, name)
    else if (route.kind === 'character' || route.kind === 'look') brief = addTag(brief, tag, overrides, undefined, permanence)
    else if (route.kind === 'request' && route.role === 'wearing') offer(offered.outfit, name)
    else if (route.kind === 'request' && route.role === 'doing') offer(offered.pose, name)
  }
  return { brief, offered, peopleTags }
}

function placeOf(brief: PackBrief, tag: string): string | null {
  if (brief.who.some((c) => has(c.addedLook, tag))) return 'look'
  const request = brief.requests.find((r) => same(r.tag, tag))
  if (request) return `request:${request.role}${request.ambience ? ':ambience' : ''}`
  return has(brief.literal, tag) ? 'literal' : null
}

/**
 * Re-places a start made before the permanence data loaded (briefFromPrompt, briefFromCard): `start`
 * is what that start made, `settled` what it makes with the data, `current` the brief now. A tag the
 * two place differently ("navel") goes where `settled` has it, unless the user moved or removed it
 * since. Characters, people and Never stay.
 */
export function settleStart(start: PackBrief, settled: PackBrief, current: PackBrief): PackBrief {
  const looks = (b: PackBrief) => b.who.flatMap((c) => c.addedLook)
  const tags = [start, settled].flatMap((b) => [...looks(b), ...b.requests.map((r) => r.tag), ...b.literal])
  let next = current
  const seen = new Set<string>()
  for (const tag of tags) {
    const name = normalizeTagForPack(tag)
    if (seen.has(name)) continue
    seen.add(name)
    const was = placeOf(start, name)
    const now = placeOf(settled, name)
    if (was === now || placeOf(next, name) !== was) continue
    // Put elsewhere by the user (Never, Others) or a character: theirs.
    if (has(next.never, name) || has(next.others, name) || next.who.some((c) => c.tag !== null && same(c.tag, name))) continue
    next = dropTag(next, name)
    if (now === 'look') {
      const owner = settled.who.find((c) => has(c.addedLook, name))?.tag ?? null
      next = addLook(next, findCharacter(next, owner) ? owner : next.who[0].tag, name)
    } else if (now === 'literal') {
      next.literal.push(settled.literal.find((t) => same(t, name))!)
    } else if (now) {
      next.requests.push({ ...settled.requests.find((r) => same(r.tag, name))! })
    }
  }
  return pruneWeights(next)
}

export function toSceneRequests(brief: PackBrief): BriefSceneRequests {
  // An exact ambience goes on the scene each prompt has (Also, after its own tags); any other is a place condition, asked as Where.
  const onScene = (r: PackRequest) => !!r.ambience && !!r.exact
  const of = (role: RequestRole) => brief.requests.filter((r) => r.role === role && !onScene(r)).map((r) => r.tag)
  const ambience = brief.requests.filter(onScene).map((r) => r.tag)
  const requests = { select: of('doing'), wearing: of('wearing'), where: of('where'), also: [...of('also'), ...ambience], literal: [...brief.literal] }
  return brief.others.length > 0 ? { ...requests, others: [...brief.others] } : requests
}

/** Every tag the brief puts in the prompts (never excluded), without repeats. */
export function briefTags(brief: PackBrief): string[] {
  const all = [
    ...brief.who.flatMap((c) => (c.tag ? [c.tag] : [])),
    ...brief.who.flatMap((c) => c.addedLook),
    ...brief.requests.map((r) => r.tag),
    ...brief.literal,
    ...brief.others,
  ]
  const seen = new Set<string>()
  return all.filter((t) => {
    const key = normalizeTagForPack(t)
    if (seen.has(key) || has(brief.never, key)) return false
    seen.add(key)
    return true
  })
}

// ── Wearing and Where as conditions ─────────────────────────────────────────────

/** Places a condition can vary; the time of day, the weather and the things in a place ("night", "bed") stay exact. */
const CONDITION_PLACE_SLOTS = new Set(['scenery:setting'])

/** True when a request can be met as a condition (a different form per prompt): any garment, and a place of Where. Atmosphere and props stay as typed. */
export function canBeCondition(request: Pick<PackRequest, 'tag' | 'role' | 'ambience'>, overrides: Record<string, string>): boolean {
  if (request.role === 'wearing') return true
  if (request.role !== 'where') return false
  if (request.ambience) return true
  const found = getTagSlotFromOverrides(normalizeTagForPack(request.tag), overrides)
  return !found?.slot || CONDITION_PLACE_SLOTS.has(found.slot)
}

/** The brief's Wearing and Where tags met as conditions (SceneRequests.conditions): those not marked exact. */
export function briefConditions(brief: Pick<PackBrief, 'requests'>, overrides: Record<string, string>): string[] {
  return brief.requests.filter((r) => !r.exact && canBeCondition(r, overrides)).map((r) => r.tag)
}

/** Marks a Wearing or Where tag exact (the same tag in every prompt) or back to a condition. */
export function setRequestExact(brief: PackBrief, raw: string, exact: boolean): PackBrief {
  const tag = briefTagName(raw)
  if (!brief.requests.some((r) => same(r.tag, tag))) return brief
  const next = cloneBrief(brief)
  next.requests = next.requests.map((r) => {
    if (!same(r.tag, tag)) return r
    const { exact: _drop, ...rest } = r
    void _drop
    return exact ? { ...rest, exact: true } : rest
  })
  return next
}

export function addOutfitStyle(brief: PackBrief, style: string): PackBrief {
  if (brief.outfitStyles?.includes(style)) return brief
  return { ...cloneBrief(brief), outfitStyles: [...(brief.outfitStyles ?? []), style] }
}

export function removeOutfitStyle(brief: PackBrief, style: string): PackBrief {
  if (!brief.outfitStyles?.includes(style)) return brief
  const next = cloneBrief(brief)
  const rest = (brief.outfitStyles ?? []).filter((s) => s !== style)
  if (rest.length > 0) next.outfitStyles = rest
  else delete next.outfitStyles
  return next
}

/** Sets how much of each library outfit the pack's styles put in a prompt (PackBrief.outfitDetail). */
export function setOutfitDetail(brief: PackBrief, detail: 'simple' | 'full'): PackBrief {
  if (brief.outfitDetail === detail) return brief
  return { ...cloneBrief(brief), outfitDetail: detail }
}

/** addTag, and a garment or place it adds is exact: this tag in every prompt, not any form of it. */
export function addTagExactly(brief: PackBrief, tag: string, overrides: Record<string, string>, into?: RequestRole): PackBrief {
  const next = addTag(brief, tag, overrides, into)
  const name = briefTagName(tag)
  const added = next.requests.find((r) => same(r.tag, name))
  return added && (added.role === 'wearing' || added.role === 'where') ? setRequestExact(next, name, true) : next
}
