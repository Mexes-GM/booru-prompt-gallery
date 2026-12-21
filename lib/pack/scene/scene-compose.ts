/**
 * Scene composition: the pack character's identity plus a scene, in a fixed order. `faithful` uses the
 * scene whole; `remix` swaps face, camera, place and outfit with those of compatible scenes.
 * Tags of one scene are not checked against each other (they co-occurred in a real post); conflicts
 * are checked where sources meet: scene against identity (identity wins) and swapped units against the rest.
 */
import { createSeededRng, shuffle } from '../pack-generator'
import { resolveTagConflicts } from '../../tag-conflicts'
import { getTagSlotFromOverrides } from '../../tag-taxonomy'
import { loadedTagRelations, needsCompany, relationKey, requiredBy, requiredSlots, type TagRelations } from '../../tag-relations'
import { isQualifiedVariant } from '../character-identity'
import { conflictsWithBackground, isEnvironmentTag, isPlainBackgroundTag, isSceneTag } from '../background-coherence'
import { selectScenes } from './scene-select'
import { SettingRotation, sceneSetting } from './scene-setting'
import { garmentRegion, inRegion } from './scene-conditions'
import type { ScenePool } from './scene-pool'
import { COUNT_TAG_RE, OPEN_COUNT_RE, isCompositionPattern, stem } from './permanence'
import {
  RATING_LEVEL,
  UNIT_ORDER,
  unitTags,
  type Scene,
  type SceneRating,
  type SceneUnits,
  type UnitName,
} from './scene'

export interface ComposeOptions {
  /** Fixed tags of the character, in order; they may include a people count ("1girl"). */
  identity: string[]
  subject: 'girl' | 'boy'
  mix: 'faithful' | 'remix'
  /** 'own': the identity brings the clothing, so the scene's outfit is left out. */
  clothing: 'scene' | 'own' | { library: string[][] }
  /** 'detailed': each scene's place gets light and mood from `settingPresets`, and a plain or missing one a whole setting (scene-setting.ts). */
  scenery: 'scene' | 'vary' | 'plain' | 'detailed'
  /** The "Detailed Random" presets (public/detailed-backgrounds.json, scenery only), for `scenery: 'detailed'`. */
  settingPresets?: readonly (readonly string[])[]
  extras: boolean
  count: number
  seed: number
  disabledSituations?: string[]
  /** tag (spaces) -> "category:subcategory"; used for conflict and garment checks. */
  overrides?: Record<string, string>
  /**
   * Own tags of the picked scenes (Scene ideas). A post with none of them lends only the person
   * (posture, gesture, expression, framing, outfit per the clothing option); places are never swapped in.
   */
  sceneIdeaTags?: readonly string[]
  /** Garments the user imposed (also in `identity`). The scene keeps its clothes only if they have every one (or a qualified form); else outfit and exposure go. */
  wearing?: readonly string[]
  /** Place the user imposed (also in `identity`): the scene's place is dropped, and pose tags tied to a support it doesn't name go. */
  where?: readonly string[]
  /** With `where`: a scene whose place already has every imposed place (or a qualified form) keeps it. Off: the imposed place always replaces. */
  whereKeepsPlace?: boolean
  /**
   * Exposure tags of `scene` that belong to an act the user asked for, unless `clothes` rule them out. They stay
   * whatever clothes the prompt ends with. Without it, exposure goes with its clothes.
   */
  actBody?: (scene: Scene, clothes: readonly string[]) => string[]
  /**
   * Requests are conditions (SceneRequests.conditions): garments of `wearing` the outfit lacks replace only their
   * region (garmentRegion), and exposure only when it covers the torso; a place with every `where` stays with its
   * supports. Off: the whole outfit gives way.
   */
  conditions?: boolean
}

export function sceneHasIdeaTag(scene: Scene, tags: readonly string[]): boolean {
  if (tags.length === 0) return false
  const wanted = new Set(tags)
  return unitTags(scene.units).some((tag) => wanted.has(tag))
}

/** What a post that doesn't match the picked scene lends of the person: posture, gesture, expression, framing. */
const PERSON_SLOTS = new Set(['pose:posture', 'pose:gesture', 'pose:expression', 'pose:camera'])
/** The light physiological states it may lend too: blush, sweat, tears. */
const LIGHT_STATE = /\b(blush(ing)?|sweat(ing|drop)?|tears?|teardrops?)\b/
/** Harm, dirt and intoxication: never lent, whatever their slot ("blood", "bloody", "injury", "drunk"). */
const HARM = /\b(blood\w*|bleeding|injur\w*|bruis\w*|wound\w*|dirt\w*|drunk)\b/

function isPersonTag(tag: string, overrides: Record<string, string>): boolean {
  if (HARM.test(tag)) return false
  const slot = getTagSlotFromOverrides(tag, overrides)?.slot
  if (!slot) return false
  if (slot === 'pose:physiological') return LIGHT_STATE.test(tag)
  return PERSON_SLOTS.has(slot)
}

/** `units` reduced to the person (isPersonTag slots, plus outfit and exposure for the clothing option), minus harm; no place, extras, hair state or unclassified tags. */
function personOnly(units: SceneUnits, overrides: Record<string, string>): void {
  units.place = []
  units.extras = []
  units.loose = []
  units.body = []
  for (const unit of ['skeleton', 'face', 'camera'] as const) units[unit] = units[unit].filter((tag) => isPersonTag(tag, overrides))
  for (const unit of ['outfit', 'exposure'] as const) {
    units[unit] = units[unit].filter((tag) => !HARM.test(tag) && !isEnvironmentTag(tag, overrides))
  }
}

export interface ScenePrompt {
  tags: string[]
  /** Header and identity tags: the cleaner must keep them as they are. */
  locked: string[]
  rating: SceneRating
  aspect?: number
  /** Post each unit came from; units other than `skeleton` appear only when swapped in. */
  sources: { skeleton: number; face?: number; camera?: number; place?: number; outfit?: number; pose?: number }
  /** With imposed garments (`ComposeOptions.wearing`): the scene's own clothes already have them, so they stayed. */
  sceneWears?: boolean
  /** With conditions (`ComposeOptions.conditions`) and not every garment worn: the garments the outfit has (they own nothing). */
  wears?: string[]
}

/** True when `outfit` has every garment of `wearing`, or a qualified form of it ("white bikini" for "bikini"). */
export function outfitWears(outfit: readonly string[], wearing: readonly string[]): boolean {
  return wearing.length > 0 && wearing.every((garment) => outfit.some((tag) => isQualifiedVariant(tag, garment)))
}


const PLAIN_BACKGROUND = 'simple background'
const SWAP_CHANCE = 0.5
const MAX_DONOR_TRIES = 6
/** Extra passes allowed to reach `count` prompts when the pool has fewer scenes. */
const ATTEMPTS_PER_PROMPT = 6

type SwapUnit = 'face' | 'camera' | 'place' | 'outfit'
/** Units that move together: exposure goes with the outfit it was shown with. */
const SWAP_PARTS: Record<SwapUnit, UnitName[]> = {
  face: ['face'],
  camera: ['camera'],
  place: ['place'],
  outfit: ['outfit', 'exposure'],
}

const countTag = (n: number, kind: 'girl' | 'boy'): string => `${n}${kind}${n > 1 ? 's' : ''}`
const isOpenCount = (tag: string): boolean => {
  const m = COUNT_TAG_RE.exec(tag)
  return OPEN_COUNT_RE.test(tag) || (!!m && (!!m[2] || m[3].startsWith('other')))
}
const exactCount = (tags: string[], kind: 'girl' | 'boy'): string | undefined =>
  tags.find((tag) => {
    const m = COUNT_TAG_RE.exec(tag)
    return !!m && !m[2] && m[3].startsWith(kind)
  })
const countOf = (tag: string | undefined): number => (tag ? Number(COUNT_TAG_RE.exec(tag)![1]) : 0)

interface Header {
  /** Count and pairing tags, written before the identity. */
  tags: string[]
  identity: string[]
}

/** Count and pairing tags of the prompt: the identity's first, then what the scene adds. `solo` / `solo focus` never stay with more than one person. */
function buildHeader(identity: string[], scene: Scene, subject: 'girl' | 'boy', overrides: Record<string, string>): Header {
  const fromIdentity = identity.filter(isCompositionPattern)
  const rest = identity.filter((tag) => !isCompositionPattern(tag))

  let girls = exactCount(fromIdentity, 'girl')
  let boys = exactCount(fromIdentity, 'boy')
  if (scene.people) {
    girls ??= scene.people.girls > 0 ? countTag(scene.people.girls, 'girl') : undefined
    boys ??= scene.people.boys > 0 ? countTag(scene.people.boys, 'boy') : undefined
    if (subject === 'girl') girls ??= '1girl'
    else boys ??= '1boy'
  }
  const open = [...fromIdentity.filter(isOpenCount), ...scene.pairing.filter(isOpenCount)]
  const counts = [girls, boys].flatMap((tag) => (tag ? [tag] : []))
  const scenePeople = scene.people ? scene.people.girls + scene.people.boys : 0
  const crowd = open.length > 0 || scenePeople > 1 || countOf(girls) + countOf(boys) > 1

  const header = [...counts, ...open]
  const isSolo = (tag: string) => tag === 'solo' || tag === 'solo focus'
  const pairing = fromIdentity.filter((tag) => !COUNT_TAG_RE.test(tag) && !isOpenCount(tag))
  const listed = new Set(pairing)
  for (const tag of scene.pairing) {
    if (isOpenCount(tag) || listed.has(tag)) continue
    if (isSolo(tag) && crowd) continue
    const base = [...header, ...pairing]
    if (base.length > 0 && resolveTagConflicts(base, [tag]).conflictingTags.length > 0) continue
    pairing.push(tag)
    listed.add(tag)
  }
  header.push(...pairing.filter((tag) => !(isSolo(tag) && crowd)))
  return { tags: Array.from(new Set(header)), identity: rest }
}

const AFTER_GARMENT = /^(.+) (?:lift|lifted|pull|pulled|aside|tug|tugged|removed|down|up)$/
const BEFORE_GARMENT = /^(?:open|unbuttoned|torn) (.+)$/
const AROUND = /^(.+?) around .+$/
const GENERIC_CLOTHES = new Set(['clothes', 'clothing'])

/** Verbs only used with an object ("holding"). The measured relations cover most; these are too general to require one object kind, plus "dual wielding" (below the threshold). */
const OBJECT_VERBS = new Set(['holding', 'carrying', 'riding', 'wielding'])
const HANDLING_TAGS = new Set(['dual wielding'])
/** Stand-in until the measured relations load. */
const HANDLING_BEFORE_LOAD = new Set(['reverse grip'])
const OBJECT_CATEGORIES = new Set(['equipment', 'creature'])
/** Slots of things carried in the hand: what a generic grip verb ("holding") can refer to. */
export const HAND_SLOTS: ReadonlySet<string> = new Set(['equipment:handheld', 'equipment:weapon'])
const CREATURE_VERBS = new Set(['riding', 'carrying'])

/**
 * Whether `tag` can be what `verb` refers to: a hand object or weapon, a prop or creature the relations say people
 * hold (a flower, a rabbit; not a bed), or a creature for riding / carrying. Before the relations load, any object or creature.
 */
function canBeHeld(tag: string, verb: string, overrides: Record<string, string>, relations: TagRelations | null): boolean {
  const info = getTagSlotFromOverrides(tag, overrides)
  if (!relations) return OBJECT_CATEGORIES.has(info?.category ?? '')
  if (info?.slot && HAND_SLOTS.has(info.slot)) return true
  if (info?.category === 'creature' && CREATURE_VERBS.has(verb)) return true
  return relations.held.has(relations.index.get(relationKey(tag)) ?? -1)
}

/** A one-word gerund ("carrying", "reading"): an action, whatever slot the taxonomy files it under. */
const GERUND = /^[a-z]{3,}ing$/

/** True for a tag that names an action rather than a thing: the grip verbs, and one-word gerunds. */
export function isVerbTag(tag: string): boolean {
  return OBJECT_VERBS.has(tag) || GERUND.test(tag)
}

/**
 * Whether the measured relations say `tag` needs an object (requires an equipment or creature slot). For interactions
 * between people it counts only when a thing backs it ("shared umbrella" needs "umbrella"; "princess carry" needs the
 * verb "carrying", and what is carried is the other person).
 */
export function needsObject(tag: string, overrides: Record<string, string>, relations: TagRelations | null): boolean {
  if (!relations) return false
  const slots = requiredSlots(relations, tag).filter((slot) => OBJECT_CATEGORIES.has(slot.slice(0, slot.indexOf(':'))))
  if (slots.length === 0) return false
  const interaction = needsCompany(relations, tag) || getTagSlotFromOverrides(tag, overrides)?.slot === 'pose:interaction'
  if (!interaction) return true
  const required = requiredBy(relations, tag)
  return slots.some((slot) => {
    const inSlot = required.filter((needed) => getTagSlotFromOverrides(needed, overrides)?.slot === slot)
    return inSlot.length === 0 || inSlot.some((needed) => !isVerbTag(needed))
  })
}

/** Whether `tag` is something `verb` can refer to: a holdable object, or a "verb X" tag ("holding sword"; "holding hands" is an interaction). */
function objectOf(verb: string, tag: string, overrides: Record<string, string>, relations: TagRelations | null): boolean {
  if (canBeHeld(tag, verb, overrides, relations)) return true
  return OBJECT_VERBS.has(verb) && tag.startsWith(`${verb} `) && getTagSlotFromOverrides(tag, overrides)?.category !== 'pose'
}

const lastWord = (phrase: string): string => phrase.slice(phrase.lastIndexOf(' ') + 1)

/** The garment a clothing-state tag refers to ("skirt lift" -> "skirt"), `*` for any clothing ("torn clothes"), or null. */
function garmentReferenced(tag: string, overrides: Record<string, string>): string | null {
  if (tag.startsWith('no ')) return null
  const phrase = AFTER_GARMENT.exec(tag)?.[1] ?? BEFORE_GARMENT.exec(tag)?.[1] ?? AROUND.exec(tag)?.[1]
  if (!phrase) return null
  const word = lastWord(phrase)
  if (GENERIC_CLOTHES.has(word)) return '*'
  const isClothing = getTagSlotFromOverrides(phrase, overrides)?.category === 'clothing'
  return isClothing ? stem(word) : null
}

/** The garment a tag refers to by the measured relations ("skirt lift" requires "skirt"); null when they don't say ("open shirt": the shape rules decide). */
function measuredGarment(tag: string, relations: TagRelations, overrides: Record<string, string>): string | null {
  if (tag.startsWith('no ')) return null
  // A tag that ends in a garment is one ("white shirt", "turtleneck shirt"), whatever it requires.
  if (getTagSlotFromOverrides(lastWord(tag), overrides)?.category === 'clothing') return null
  const words = new Set(tag.split(' ').map(stem))
  for (const needed of requiredBy(relations, tag)) {
    // Only a garment counts: "shirt lift" also requires "clothes lift", a state, not something worn.
    if (AFTER_GARMENT.test(needed) || BEFORE_GARMENT.test(needed) || AROUND.test(needed)) continue
    const word = stem(lastWord(needed))
    if (needed !== tag && words.has(word) && getTagSlotFromOverrides(needed, overrides)?.category === 'clothing') return word
  }
  return null
}

function objectVerbs(tags: readonly string[], overrides: Record<string, string>, relations: TagRelations | null): string[] {
  return tags.filter(
    (tag) =>
      OBJECT_VERBS.has(tag) ||
      HANDLING_TAGS.has(tag) ||
      (!relations && HANDLING_BEFORE_LOAD.has(tag)) ||
      needsObject(tag, overrides, relations)
  )
}

/** Tags that refer to something nothing else names (a lifted skirt without a skirt, a bare "holding"). Referring tags don't count as naming the garment. */
export function danglingReferences(
  tags: string[],
  overrides: Record<string, string>,
  relations: TagRelations | null = loadedTagRelations()
): Set<string> {
  const dangling = new Set<string>()
  for (const verb of objectVerbs(tags, overrides, relations)) {
    if (!tags.some((tag) => objectOf(verb, tag, overrides, relations))) dangling.add(verb)
  }
  const references = new Map<string, string>()
  for (const tag of tags) {
    const garment = (relations && measuredGarment(tag, relations, overrides)) ?? garmentReferenced(tag, overrides)
    if (garment) references.set(tag, garment)
  }
  if (references.size === 0) return dangling
  const naming = tags.filter((tag) => !references.has(tag) && !tag.startsWith('no '))
  const named = new Set(naming.map((tag) => stem(lastWord(tag))))
  const clothing = naming.filter((tag) => getTagSlotFromOverrides(tag, overrides)?.category === 'clothing')
  // A compound garment word names its base garment too: a miniskirt is a skirt, a sundress a dress.
  const clothingWords = clothing.map((tag) => stem(lastWord(tag)))
  const isNamed = (garment: string) => named.has(garment) || clothingWords.some((word) => word.endsWith(garment))
  references.forEach((garment, tag) => {
    if (garment === '*' ? clothing.length === 0 : !isNamed(garment)) dangling.add(tag)
  })
  return dangling
}

/** `tags` without references to garments nothing else names; tags in `keep` stay. For callers that change tags after composePack. */
export function dropDanglingReferences(
  tags: string[],
  keep: readonly string[],
  overrides: Record<string, string>,
  relations: TagRelations | null = loadedTagRelations()
): string[] {
  const dangling = danglingReferences(tags, overrides, relations)
  if (dangling.size === 0) return tags
  const kept = new Set(keep)
  return tags.filter((tag) => kept.has(tag) || !dangling.has(tag))
}

const peopleKey = (scene: Scene): string => (scene.people ? `${scene.people.girls}g${scene.people.boys}b` : 'open')

/** True when `donor` offers a place that supports the posture of `scene` without contradicting it. */
export function placeFits(scene: Scene, donor: Scene): boolean {
  if (donor.units.place.length === 0) return false
  const has = (tag: string) => donor.anchors.includes(tag) || donor.units.place.includes(tag)
  const covered = (anchor: string) =>
    donor.anchors.includes(anchor) || donor.units.place.some((tag) => tag === anchor || tag.endsWith(` ${anchor}`))
  const supports = scene.anchors.filter((anchor) => anchor !== 'indoors' && anchor !== 'outdoors')
  if (!supports.every(covered)) return false
  if (scene.anchors.includes('indoors') && has('outdoors')) return false
  if (scene.anchors.includes('outdoors') && has('indoors')) return false
  return true
}

export function composePack(pool: ScenePool, options: ComposeOptions): { prompts: ScenePrompt[]; shortBy: number } {
  const prompts = Array.from(composePackPrompts(pool, options))
  return { prompts, shortBy: Math.max(0, options.count - prompts.length) }
}

/** composePack one prompt at a time, in the same order, so callers can stop early or yield to the page. */
export function* composePackPrompts(pool: ScenePool, options: ComposeOptions): Generator<ScenePrompt> {
  const overrides = options.overrides ?? {}
  const rng = createSeededRng(options.seed)
  const base = selectScenes(pool, options.count, { rng, disabledSituations: options.disabledSituations })
  // Detailed settings draw from a generator of their own: the pack's other draws stay what they are without them.
  const settingRotation = new SettingRotation()
  if (base.length === 0) return

  const situationOf = new Map<number, string>()
  const members = new Map<string, Scene[]>()
  const byId = new Map(pool.scenes.map((scene) => [scene.postId, scene]))
  for (const situation of pool.situations) {
    members.set(situation.id, situation.sceneIds.flatMap((id) => (byId.has(id) ? [byId.get(id)!] : [])))
    for (const id of situation.sceneIds) situationOf.set(id, situation.id)
  }

  const donorsFor = (scene: Scene, unit: SwapUnit): Scene[] => {
    const others = (list: Scene[]) => list.filter((donor) => donor.postId !== scene.postId && donor.units[unit].length > 0)
    const sameSituation = others(members.get(situationOf.get(scene.postId) ?? '') ?? [])
    switch (unit) {
      case 'face': {
        if (sameSituation.length > 0) return sameSituation
        return others(pool.scenes).filter((donor) => donor.rating === scene.rating)
      }
      case 'camera':
        return sameSituation
      case 'place':
        return others(pool.scenes).filter((donor) => placeFits(scene, donor))
      case 'outfit':
        return others(pool.scenes).filter((donor) => donor.rating === scene.rating && peopleKey(donor) === peopleKey(scene))
    }
  }

  const composeOne = (scene: Scene): ScenePrompt => {
    const units: SceneUnits = {
      skeleton: scene.units.skeleton.slice(),
      face: scene.units.face.slice(),
      camera: scene.units.camera.slice(),
      outfit: scene.units.outfit.slice(),
      exposure: scene.units.exposure.slice(),
      body: scene.units.body.slice(),
      place: scene.units.place.slice(),
      extras: options.extras ? scene.units.extras.slice() : [],
      loose: scene.units.loose.slice(),
    }
    const sources: ScenePrompt['sources'] = { skeleton: scene.postId }
    let ratingLevel = RATING_LEVEL[scene.rating]
    const header = buildHeader(options.identity, scene, options.subject, overrides)
    const fixed = [...header.tags, ...header.identity]

    const ideaTags = options.sceneIdeaTags ?? []
    if (ideaTags.length > 0 && !sceneHasIdeaTag(scene, ideaTags)) personOnly(units, overrides)

    // What the scene's character showed went with their clothes: another outfit leaves it behind.
    if (options.clothing === 'own') {
      units.outfit = []
      units.exposure = []
    } else if (typeof options.clothing === 'object') {
      const library = options.clothing.library
      units.outfit = library.length > 0 ? library[Math.floor(rng() * library.length)].slice() : []
      units.exposure = []
    }
    if (options.scenery === 'plain') units.place = [PLAIN_BACKGROUND]
    // An imposed place replaces the scene's, with what the pose leaned on there.
    const where = options.where ?? []
    if (where.length > 0) {
      const atPlace = (options.whereKeepsPlace === true || options.conditions === true) && where.every((tag) => units.place.some((own) => isQualifiedVariant(own, tag)))
      if (!atPlace) units.place = []
      // With conditions, a kept place names its own supports too ("beach towel" at a beach with one).
      const naming = options.conditions === true ? [...where, ...units.place] : where
      const named = (noun: string) => naming.some((tag) => tag === noun || tag.endsWith(` ${noun}`))
      const lost = new Set(scene.anchors.filter((anchor) => anchor !== 'indoors' && anchor !== 'outdoors' && !named(anchor)))
      if (lost.size > 0) units.skeleton = units.skeleton.filter((tag) => ![...lost].some((noun) => tag.endsWith(` ${noun}`)))
    }

    const swap =(unit: SwapUnit, force: boolean) => {
      const roll = rng()
      const wanted = force || (options.mix === 'remix' && roll < SWAP_CHANCE)
      if (!wanted) return
      const parts = SWAP_PARTS[unit]
      const current = parts.flatMap((part) => units[part])
      const donors = shuffle(donorsFor(scene, unit), rng).slice(0, MAX_DONOR_TRIES)
      for (const donor of donors) {
        const candidate = parts.flatMap((part) => donor.units[part])
        if (candidate.join('|') === current.join('|')) continue
        const emptied = { ...units }
        for (const part of parts) emptied[part] = []
        const rest = [...fixed, ...unitTags(emptied)]
        const clash =
          resolveTagConflicts(rest, candidate).conflictingTags.length > 0 ||
          candidate.some((tag) => conflictsWithBackground(tag, rest, overrides))
        if (clash) continue
        for (const part of parts) units[part] = donor.units[part].slice()
        sources[unit] = donor.postId
        ratingLevel = Math.max(ratingLevel, RATING_LEVEL[donor.rating])
        return
      }
    }
    swap('face', false)
    swap('camera', false)
    if (options.scenery !== 'plain' && ideaTags.length === 0 && where.length === 0) swap('place', options.scenery === 'vary')
    if (options.clothing === 'scene') swap('outfit', false)

    if (options.scenery === 'detailed' && options.settingPresets && options.settingPresets.length > 0) {
      const settingRng = createSeededRng((Math.imul(options.seed, 7919) + scene.postId) >>> 0)
      const setting = sceneSetting(
        options.settingPresets,
        { tags: [...fixed, ...unitTags(units)], place: units.place, rating: scene.rating, placeImposed: where.length > 0 || ideaTags.length > 0, overrides },
        settingRng,
        settingRotation
      )
      // A detailed setting leaves no plain background behind, whatever else the place kept.
      if (setting.tags.length > 0) units.place = units.place.filter((tag) => !isPlainBackgroundTag(tag))
      units.place = [...units.place, ...setting.tags]
    }

    // Imposed garments: the scene's clothes stay only when they already are what was asked for.
    const wearing = options.wearing ?? []
    const sceneWears = outfitWears(units.outfit, wearing)
    // With conditions, the garments the outfit already has (or a form of them) own nothing.
    const wears = options.conditions === true ? wearing.filter((garment) => units.outfit.some((tag) => isQualifiedVariant(tag, garment))) : []
    if (wearing.length > 0 && !sceneWears) {
      // A missing garment takes only its part of the outfit; a whole-outfit garment takes all of it.
      const region = garmentRegion(wearing.filter((garment) => !wears.includes(garment)), overrides)
      const whole = region.slots.has('clothing:outfit')
      if (options.conditions === true || !whole) {
        units.outfit = units.outfit.filter((tag) => !inRegion(tag, region, overrides))
        if (region.torso) units.exposure = []
      } else {
        units.outfit = []
        units.exposure = []
      }
    }
    // What an asked-for act shows of the bodies stays with the act, whatever clothes replaced the scene's.
    if (options.actBody) {
      const shown = new Set(units.exposure)
      const act = options.actBody(scene, [...fixed, ...units.outfit]).filter((tag) => !shown.has(tag))
      if (act.length > 0) units.exposure = [...units.exposure, ...act]
    }

    const identityTags = new Set(fixed)
    for (const unit of UNIT_ORDER) units[unit] = units[unit].filter((tag) => !identityTags.has(tag))
    // Clothes that already are the imposed garments don't clash with them.
    const wearingSet = new Set(sceneWears ? wearing : wears)
    const rivals = wearingSet.size > 0 ? fixed.filter((tag) => !wearingSet.has(tag)) : fixed
    const clashing = new Set(
      resolveTagConflicts(rivals, unitTags(units)).conflictingTags.map((conflict) => conflict.tag)
    )
    if (clashing.size > 0) for (const unit of UNIT_ORDER) units[unit] = units[unit].filter((tag) => !clashing.has(tag))

    // A place the identity pins (a scene idea's "beach") wins over a plain background.
    if (fixed.some((tag) => isSceneTag(tag, overrides))) {
      for (const unit of UNIT_ORDER) units[unit] = units[unit].filter((tag) => !isPlainBackgroundTag(tag))
    }

    // A plain background leaves no room for surroundings that survived elsewhere.
    if (units.place.length === 1 && isPlainBackgroundTag(units.place[0])) {
      for (const unit of UNIT_ORDER) {
        if (unit !== 'place') units[unit] = units[unit].filter((tag) => !isEnvironmentTag(tag, overrides))
      }
    }

    const dangling = danglingReferences([...fixed, ...unitTags(units)], overrides)
    if (dangling.size > 0) for (const unit of UNIT_ORDER) units[unit] = units[unit].filter((tag) => !dangling.has(tag))

    // Each character's block stays whole, even where two blocks share a tag: they are different people.
    const fixedSet = new Set(fixed)
    const tags = [...fixed, ...Array.from(new Set(unitTags(units))).filter((tag) => !fixedSet.has(tag))]
    const rating = (['g', 's', 'q', 'e'] as const)[ratingLevel]
    return { tags, locked: fixed, rating, aspect: scene.aspect, sources, ...(sceneWears ? { sceneWears } : {}), ...(wears.length > 0 && !sceneWears ? { wears } : {}) }
  }

  const seen = new Set<string>()
  const fresh = (prompt: ScenePrompt) => {
    const key = prompt.tags.join('\u0000')
    if (seen.has(key)) return false
    seen.add(key)
    return true
  }
  if (options.mix === 'faithful') {
    for (const scene of base) {
      const prompt = composeOne(scene)
      if (fresh(prompt)) yield prompt
    }
    return
  }
  // With fewer scenes than prompts, skeletons come back with different swaps.
  let made = 0
  for (let i = 0; made < options.count && i < options.count * ATTEMPTS_PER_PROMPT; i++) {
    const prompt = composeOne(base[i % base.length])
    if (!fresh(prompt)) continue
    made++
    yield prompt
  }
}

/** Where a lent unit's scene is recorded in ScenePrompt.sources. */
export type LentSource = Exclude<keyof ScenePrompt['sources'], 'skeleton'>

/** Supports that `units` still lean on, among `anchors`: a noun a pose or place tag names, indoors / outdoors when tagged. */
function anchorsIn(units: SceneUnits, anchors: readonly string[]): string[] {
  const tags = [...units.skeleton, ...units.place]
  const all = new Set(unitTags(units))
  return Array.from(new Set(anchors)).filter((anchor) =>
    anchor === 'indoors' || anchor === 'outdoors' ? all.has(anchor) : tags.some((tag) => tag === anchor || tag.endsWith(` ${anchor}`))
  )
}

/** `base` with the units in `parts` taken from `donor`: a scene of its own, rated as the higher of the two. */
export function lentScene(base: Scene, donor: Scene, parts: readonly UnitName[]): Scene {
  const units: SceneUnits = { ...base.units }
  for (const part of parts) units[part] = donor.units[part].slice()
  const rating = RATING_LEVEL[donor.rating] > RATING_LEVEL[base.rating] ? donor.rating : base.rating
  return { ...base, units, rating, anchors: anchorsIn(units, [...base.anchors, ...donor.anchors]) }
}

/** `base` with `parts` from `donor` (null: unchanged), composed as a Faithful prompt with the usual steps and no swaps; `source` records the donor. Null when the composer gives nothing. */
export function composeLent(
  pool: ScenePool,
  base: Scene,
  donor: Scene | null,
  parts: readonly UnitName[],
  source: LentSource,
  options: ComposeOptions
): ScenePrompt | null {
  const scene = donor ? lentScene(base, donor, parts) : base
  const single: ScenePool = {
    ...pool,
    scenes: [scene],
    allScenes: undefined,
    situations: [{ id: 'lent', label: [], sceneIds: [scene.postId], previews: [] }],
  }
  const first = composePackPrompts(single, { ...options, mix: 'faithful', count: 1, disabledSituations: undefined }).next()
  if (first.done) return null
  return donor ? { ...first.value, sources: { ...first.value.sources, [source]: donor.postId } } : first.value
}
