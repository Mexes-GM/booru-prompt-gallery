/**
 * Random known characters, one per prompt (PackBrief.randomCast): Who names nobody, and each prompt gets a different
 * character of a known series, drawn from the most posted ones, from one series or from a list of the visitor's, of the gender the pack's people leave room for.
 * The draw comes from the character index (cast-picker.ts): every character in it has a trait profile, so no request
 * is needed, and none is an original character, a player's stand-in or marked young. The engine works from castBrief
 * (drawn characters in Who, as a hand-picked cast would be). Pure: no React, no requests.
 */
import type { BooruProvider } from '../booru/types'
import { briefCompositions, type CastMember, type PackBrief, type RandomCast } from './brief'
import { castCandidates, castMembers, drawCast, type CastGender, type CastSource, type CharacterIndex } from './cast-picker'
import { normalizeTagForPack } from './pack-generator'

/** The most characters a draw gives: the most prompts a pack has. */
const MAX_RANDOM_CAST = 100

/** The gender 'auto' means: the one every make-up of People has room for, girls first (none = a girl). "With 1 boy" has a girl too; only-boys make-ups give boys; mixed ones give any. */
export function randomCastGender(gender: RandomCast['gender'], brief: Pick<PackBrief, 'people' | 'peopleMix'>): CastGender {
  if (gender !== 'auto') return gender
  const makeUps = briefCompositions(brief)
  if (makeUps.length === 0 || makeUps.every((p) => p.girls >= 1)) return 'girls'
  if (makeUps.every((p) => p.boys >= 1)) return 'boys'
  return 'any'
}

interface DrawArgs {
  source: CastSource
  gender: CastGender
  count: number
  seed: number
  provider: BooruProvider
  /** Characters that stay (the locked rows'): first, and never drawn again. */
  keep?: readonly CastMember[]
}

/** `count` characters: `keep` first, then others at random from the top candidates (drawCast, same draw for the same seed), as the pack's site names them. Fewer when the source has fewer. */
export function drawRandomCast(index: Pick<CharacterIndex, 'characters'>, args: DrawArgs): CastMember[] {
  const keep = (args.keep ?? []).map((m) => ({ ...m }))
  const want = Math.max(0, Math.min(MAX_RANDOM_CAST, Math.floor(args.count)) - keep.length)
  const candidates = castCandidates(index, { source: args.source, gender: args.gender, exclude: keep.map((m) => m.tag) })
  // Everyone in a list is as likely, however popular.
  const reach = args.source.kind === 'list' ? candidates.length : undefined
  return [...keep, ...castMembers(drawCast(candidates, want, 'random', args.seed, reach), args.provider)]
}

export function setRandomCast(brief: PackBrief, randomCast: RandomCast | null): PackBrief {
  const next: PackBrief = { ...brief }
  if (randomCast) next.randomCast = { ...randomCast, drawn: randomCast.drawn.map((m) => ({ ...m })) }
  else delete next.randomCast
  return next
}

export const drawsCast = (brief: Pick<PackBrief, 'who' | 'randomCast'>): boolean =>
  !!brief.randomCast && !brief.who.some((c) => c.tag !== null)

/** The brief the engine works from: with random characters, Who holds the drawn ones (with gender), one per prompt, each keeping the unnamed character's look edits. Any other brief as is. */
export function castBrief(brief: PackBrief): PackBrief {
  if (!drawsCast(brief)) return brief
  const drawn = brief.randomCast!.drawn
  if (drawn.length === 0) return brief
  const unnamed = brief.who[0]
  const seen = new Set<string>()
  const who = drawn.flatMap((m) => {
    const tag = normalizeTagForPack(m.tag)
    if (!tag || seen.has(tag)) return []
    seen.add(tag)
    return [{ tag, ...(m.role ? { role: m.role } : {}), addedLook: [...(unnamed?.addedLook ?? [])], removedLook: [...(unnamed?.removedLook ?? [])] }]
  })
  return { ...brief, who, ...(who.length >= 2 ? { castMode: 'turns' as const } : {}) }
}

/** True when a pack of random characters must draw again: after a first generation, or when the draw is short of `needed`. */
export function needsRedraw(brief: Pick<PackBrief, 'who' | 'randomCast'>, needed: number, generatedBefore: boolean): boolean {
  if (!drawsCast(brief)) return false
  return generatedBefore || brief.randomCast!.drawn.length < needed
}

/** True when a new draw is worth using: it names someone beyond the kept ones (else Who would stay unnamed, so the pack keeps its draw). */
export const redrawUsable = (drawn: ReadonlyArray<unknown>, keep: ReadonlyArray<unknown>): boolean =>
  drawn.length > 0 && drawn.length > keep.length

/** A draw as a key: the characters' names in order, to tell when the engine has a draw's characters. */
export const drawKey = (members: ReadonlyArray<Pick<CastMember, 'tag'>>): string =>
  members.map((m) => normalizeTagForPack(m.tag)).filter(Boolean).join('|')
