/**
 * A cast: the one to three named characters of a pack, each with a role (girl or boy) that says where they go in a scene
 * and which scenes can hold them. A two-person scene is rarely found by searching both names, so the search asks for the
 * mix of people ("hetero", "yuri") and the user adds the theme.
 */
import type { BooruProvider } from '../../booru/types'
import { getProviderTagLimit } from '../../booru/tag-limits'
import { splitTags } from '../../utils/tag-utils'
import type { PackPeople } from './scene-pool'
import { isCompositionPattern } from './permanence'

export type CastRole = 'girl' | 'boy'

/** Most characters a pack names together, all of them in every prompt. */
export const MAX_CAST = 3

/**
 * Most characters a pack names one per prompt (PackBrief.castMode 'turns'). Scenes don't limit it; look searches do
 * (source-plan.ts MAX_LOOK_SEARCHES): 15 keeps the worst case at 15 and gives each character 3 or more prompts of a 50-prompt pack.
 */
export const MAX_TURNS_CAST = 15

export function castPeople(roles: ReadonlyArray<CastRole | null>): PackPeople {
  return {
    girls: roles.filter((role) => role === 'girl').length,
    boys: roles.filter((role) => role === 'boy').length,
  }
}

export function holdsCast(people: PackPeople, cast: PackPeople): boolean {
  return people.girls >= cast.girls && people.boys >= cast.boys
}

/**
 * A role from a character's trait profile: how often their solo posts carry 1boy against 1girl, or, without enough solo
 * posts, all their posts with a much clearer ratio (there the count is often the partner). Null when in doubt.
 */
export function roleFromProfile(profile: Record<string, number> | undefined): CastRole | null {
  if (!profile) return null
  const soloBoy = profile['solo 1boy'] ?? 0
  const soloGirl = profile['solo 1girl'] ?? 0
  if (soloBoy + soloGirl >= 0.5) {
    // Two to one is clear: a man's solo posts still carry some "1girl" (genderswap, art of someone else).
    const ratio = soloBoy / Math.max(soloGirl, 0.01)
    return ratio >= 2 ? 'boy' : ratio <= 0.5 ? 'girl' : null
  }
  const boy = profile['1boy'] ?? 0
  const girl = profile['1girl'] ?? 0
  if (Math.max(boy, girl) < 0.5) return null
  const ratio = boy / Math.max(girl, 0.01)
  return ratio >= 2 ? 'boy' : ratio <= 0.5 ? 'girl' : null
}

/** A cast member's role: the user's pick, else their solo posts ("1boy"), else their trait profile. Null only when none knows: then the panel asks. */
export function castMemberRole(
  picked: CastRole | null | undefined,
  soloSubject: readonly string[] | null | undefined,
  profile: Record<string, number> | undefined
): CastRole | null {
  return picked ?? roleFromSubject(soloSubject ?? []) ?? roleFromProfile(profile)
}

export function roleFromSubject(tags: readonly string[]): CastRole | null {
  const set = new Set(tags.map((tag) => tag.toLowerCase().replace(/_/g, ' ').trim()))
  const girl = set.has('1girl')
  const boy = set.has('1boy')
  return girl === boy ? null : girl ? 'girl' : 'boy'
}

type Vocabulary = 'danbooru' | 'rule34' | 'e621'

function vocabularyOf(provider: BooruProvider): Vocabulary {
  if (provider === 'e621' || provider === 'floofgens') return 'e621'
  if (provider === 'rule34') return 'rule34'
  return 'danbooru'
}

/** Pairing tags per booru, by "<girls>g<boys>b". Tag names as each site spells them. */
const PAIRINGS: Record<Vocabulary, Record<string, string>> = {
  danbooru: { '2g0b': 'yuri', '1g1b': 'hetero', '0g2b': 'yaoi', '3g0b': 'fff_threesome', '2g1b': 'ffm_threesome', '1g2b': 'mmf_threesome' },
  rule34: { '2g0b': 'yuri', '1g1b': 'hetero', '0g2b': 'yaoi', '3g0b': 'fff_threesome', '2g1b': 'ffm_threesome', '1g2b': 'mmf_threesome' },
  e621: { '2g0b': 'female/female', '1g1b': 'male/female', '0g2b': 'male/male' },
}

function countTags(people: PackPeople, provider: BooruProvider): string[] {
  const vocab = vocabularyOf(provider)
  const total = people.girls + people.boys
  if (vocab === 'e621') return [total === 2 ? 'duo' : total === 3 ? 'trio' : 'solo']
  // Rule34 spells one girl "1girls".
  const girl = people.girls === 1 ? (vocab === 'rule34' ? '1girls' : '1girl') : `${people.girls}girls`
  const boy = people.boys === 1 ? '1boy' : `${people.boys}boys`
  return [...(people.girls > 0 ? [girl] : []), ...(people.boys > 0 ? [boy] : [])]
}

/** For a group of one gender, the count tags of the other to leave out: most explicit "2girls" posts also have a boy. Empty for a mixed group and on e621. */
function exclusionTags(people: PackPeople, provider: BooruProvider): string[] {
  const vocab = vocabularyOf(provider)
  if (vocab === 'e621') return []
  if (people.boys === 0) return ['-1boy', '-2boys']
  if (people.girls === 0) return [vocab === 'rule34' ? '-1girls' : '-1girl', '-2girls']
  return []
}

function pairingTag(people: PackPeople, provider: BooruProvider, safe: boolean): string | null {
  const pairing = PAIRINGS[vocabularyOf(provider)][`${people.girls}g${people.boys}b`]
  // Threesome pairings exist almost only on non-safe posts (a few dozen at a safe rating).
  return pairing && (!safe || !pairing.includes('threesome')) ? pairing : null
}

function rarerCount(people: PackPeople, provider: BooruProvider): string {
  const counts = countTags(people, provider)
  return people.boys > 0 && people.boys <= people.girls ? counts[counts.length - 1] : counts[0]
}

/**
 * The search for scenes with these people, best first among those that fit the
 * booru's tag limit with room for the user's theme. Measured on Gelbooru at every
 * rating (share of the top posts with exactly these people, and how many posts):
 *  - a mixed group: the count tags ("1girl 1boy", "2girls 1boy") match as often as
 *    the pairing tags and find several times more posts; threesome tags have only a
 *    few dozen posts at a safe rating;
 *  - one gender: the count alone is poor ("2girls" posts mostly have a boy too at
 *    an explicit rating), the count without the other gender's counts is best
 *    ("2girls -1boy -2boys"), then the pairing ("yuri").
 * The exact head count is checked on the posts afterwards. `extraTags` (the theme)
 * are appended while the limit allows; ratings are left to the source.
 */
export function compositionQuery(
  people: PackPeople,
  provider: BooruProvider,
  extraTags = '',
  rating: 'sfw' | 'questionable' | 'explicit' | 'both' = 'explicit'
): string {
  const limit = getProviderTagLimit(provider)
  const counts = countTags(people, provider)
  const exclusions = exclusionTags(people, provider)
  const pairing = pairingTag(people, provider, rating === 'sfw')
  const extras = splitTags(extraTags.replace(/,/g, ' ')).filter((tag) => !tag.startsWith('rating:'))
  const candidates: string[][] = exclusions.length > 0
    ? [[...counts, ...exclusions], [...counts, exclusions[0]], ...(pairing ? [[pairing]] : []), counts]
    : [counts, [pairing ?? rarerCount(people, provider)]]
  const fits = (lead: string[]) => !Number.isFinite(limit) || lead.length + (extras.length > 0 ? 1 : 0) <= limit
  const lead = candidates.find(fits) ?? [pairing ?? rarerCount(people, provider)]
  const own = new Set(lead)
  const room = Number.isFinite(limit) ? Math.max(0, limit - lead.length) : extras.length
  return [...lead, ...extras.filter((tag) => !own.has(tag)).slice(0, room)].join(', ')
}

/** The theme of a user-written source for the cast's group search: its tags less character names, people counts, pairing and ratings ("yor_briar, solo, beach" -> "beach"). */
export function castTheme(sourceTags: string, castNames: readonly string[], isCharacter: (tag: string) => boolean = () => false): string {
  const names = new Set(castNames.map((name) => name.toLowerCase().replace(/_/g, ' ').trim()))
  return splitTags(sourceTags.replace(/,/g, ' '))
    .filter((raw) => {
      const tag = raw.toLowerCase().replace(/_/g, ' ').trim()
      return !!tag && !tag.startsWith('rating:') && !names.has(tag) && !isCompositionPattern(tag) && !isCharacter(tag)
    })
    .join(', ')
}

type CastAddition = 'added' | 'duplicate' | 'full'

export function castAddition(members: readonly string[], character: string): CastAddition {
  if (members.includes(character)) return 'duplicate'
  return members.length >= MAX_CAST ? 'full' : 'added'
}

/** The cast that typing several names makes (pack-normalized, base character first): repeats, names past MAX_CAST and empty ones are left out. */
export function castFromNames(names: readonly string[]): string[] {
  const cast: string[] = []
  for (const name of names) {
    if (name && castAddition(cast, name) === 'added') cast.push(name)
  }
  return cast
}

/** The search set up for a character base: their own posts alone (`soloSearch`), or for a cast of two or more the same mix of people. Null while a role is unknown. */
export function castDefaultSearch(
  roles: ReadonlyArray<CastRole | null>,
  soloSearch: string,
  provider: BooruProvider,
  rating: 'sfw' | 'questionable' | 'explicit' | 'both' = 'explicit'
): string | null {
  if (roles.length < 2) return soloSearch
  if (roles.some((role) => !role)) return null
  return compositionQuery(castPeople(roles), provider, '', rating)
}

/**
 * A cast member's look comes only from posts that show them alone: the static trait profile counts every post they are in
 * and borrows their partner's hair and eyes. `soloLook` is typicalLook over their solo posts, null until those arrive or when too few.
 */
export function castMemberLook(character: string, soloLook: readonly string[] | null | undefined): string[] {
  return Array.from(new Set([character, ...(soloLook ?? [])]))
}

export type CastLookSource = 'solo' | 'loading' | 'profile'

/**
 * A cast member's look when too few posts show them alone: their trait profile minus what it borrows from the people
 * they're drawn with (a trait another member's look has goes) and, among traits one person never has together (two hair
 * colours), only the most frequent. `weightOf` is a tag's share of posts; `conflicts` says whether one person can't have both.
 */
export function cleanProfileLook(
  look: readonly string[],
  weightOf: (tag: string) => number,
  othersLooks: ReadonlyArray<readonly string[]>,
  conflicts: (kept: readonly string[], tag: string) => boolean
): string[] {
  const others = new Set(othersLooks.flat())
  const kept: string[] = []
  const ranked = look
    .map((tag, i) => ({ tag, i }))
    .filter(({ tag }) => !others.has(tag))
    .sort((a, b) => weightOf(b.tag) - weightOf(a.tag) || a.i - b.i)
  for (const { tag } of ranked) if (!conflicts(kept, tag)) kept.push(tag)
  return look.filter((tag) => kept.includes(tag))
}
