/**
 * The source plan: which booru searches a pack's posts come from. Only `SceneRequests.select` goes in a scene
 * search (clothes and places are imposed later and would shrink the pool); conditions get `donors` searches.
 * Every search fits the booru's tag limit; a tag that doesn't is reported in `leftOut`. Pure.
 */
import type { BooruProvider } from '../booru/types'
import { getProviderTagLimit, processTagsForAPI } from '../booru/tag-limits'
import type { PackRatingMode } from '../../hooks/use-pack-seed-search'
import { castTurns, toSceneRequests, type PackBrief } from './brief'
import { normalizeTagForPack } from './pack-generator'
import { castPeople, compositionQuery, holdsCast, type CastRole } from './scene/cast'
import type { PackPeople } from './scene/scene-pool'

/**
 * What a scene search looks for, in the order the plan prefers them:
 *  - own: the base character's posts: alone ("name, solo"), by name only ("name": alone or with anyone),
 *    or with the first requested pose ("name, pose");
 *  - group: pictures with the same mix of people (a cast, or a head count the user set);
 *  - gallery: the gallery's search, for a character without a name (a pasted prompt);
 *  - theme: the requested poses (and the head count, when there is one), without any name;
 *  - anchor: the first pose alone, for when `theme` asks for several at once and finds few posts.
 */
export type SceneSearchKind = 'own' | 'group' | 'gallery' | 'theme' | 'anchor'

interface PlannedSearch {
  /** Stable across plans while the search is the same: use it as the feed and cache key. */
  id: string
  /** Tags as the booru spells them (underscores). */
  tags: string[]
  query: string
}

export interface SceneSearch extends PlannedSearch {
  kind: SceneSearchKind
  poses: string[]
  /** The composition asked for, in a pack that mixes several; missing elsewhere (the plan's `people`). */
  people?: PackPeople
  /** One per prompt in turn (castTurns), with nothing asked for: the character this own search is of (brief spelling). */
  character?: string
  /** One per prompt with clothes or a place asked and no pose: the Wearing/Where tags this theme search looks for. */
  concept?: { role: 'wearing' | 'where'; tags: string[] }
  /** One per prompt with more characters than scene searches and nothing asked: the one search all their scenes come from. */
  everyone?: true
}

export interface AppearanceSearch extends PlannedSearch {
  character: string
  ratingFilter: string
  /** Most-liked posts first, the same read the cast's looks use. Takes one tag slot on Danbooru-like boorus. */
  order: 'popular'
}

/**
 * A search for posts that meet conditions (SceneRequests.conditions): all garments together ('wearing')
 * or all places ('where'), no name or head count. Its posts only lend that part (ScenePackArgs.donorPosts).
 */
export interface DonorSearch extends PlannedSearch {
  kind: 'wearing' | 'where'
  conditions: string[]
  /** The one rating it is fetched at (the plan's first). */
  ratingFilter: string
}

export interface LeftOutTag {
  tag: string
  /** A requested pose, a tag of the gallery's search (unnamed character), or a condition (garment or place). */
  from: 'pose' | 'gallery-search' | 'condition'
  reason: 'tag-limit'
}

/** A scene search the plan wanted and had no room for: a pack runs at most MAX_SCENE_SEARCHES. */
export interface LeftOutSearch {
  kind: SceneSearchKind
  query: string
  /** The composition it would have asked for (a mixed pack's), or null. */
  people: PackPeople | null
  reason: 'search-limit'
}

export interface SourcePlan {
  provider: BooruProvider
  rating: PackRatingMode
  /** Rating filters; every scene search is fetched once per rating. */
  ratings: string[]
  /** Safe pack: whether sensitive posts are drawn; 'unavailable' where the booru has no sensitive rating (e621). Null otherwise. */
  sensitive: 'included' | 'excluded' | 'unavailable' | null
  /** Scene searches, preferred first. Never empty, at most MAX_SCENE_SEARCHES. */
  scenes: SceneSearch[]
  /** One per named character whose look can't come from the pool (all unless `baseLookFromPool`); past the first MAX_LOOK_SEARCHES, those with a trait profile (env.profiled) get none. */
  appearance: AppearanceSearch[]
  /** The named characters (brief spelling) whose look comes from their trait profile, with no search. Missing when none. */
  lookFromProfile?: string[]
  /** Whether the pool gives the base character's look: only when every scene search shows them alone. A search by name also brings company, so the look comes from `appearance`. */
  baseLookFromPool: boolean
  /** Searches for the conditions' donors: at most MAX_DONOR_SEARCHES ('wearing' first). Empty without conditions. */
  donors: DonorSearch[]
  leftOut: LeftOutTag[]
  /** Scene searches past MAX_SCENE_SEARCHES, least preferred last. Empty but in a mixed pack with many compositions. */
  leftOutSearches: LeftOutSearch[]
  /** The head count the scene searches ask for, or null (the character's own posts, or any). */
  people: PackPeople | null
  /** A cast whose roles aren't all known yet: the base character's own search stands in until they are. */
  rolesPending: boolean
  /** Changes only when the scene searches or the ratings do: a new value means new posts to fetch. */
  sceneKey: string
  appearanceKey: string
  donorKey: string
  /** All of the above (scene and appearance keys only, without donors). */
  key: string
}

export interface SourcePlanEnv {
  provider: BooruProvider
  rating: PackRatingMode
  /** Only read for a safe pack. */
  includeSensitive: boolean
  /** Roles of the named characters, in brief order (castMemberRole); missing or null falls back to the brief's role. */
  roles?: ReadonlyArray<CastRole | null | undefined>
  /** The gallery's current search: the source an unnamed character starts from. */
  gallerySearch?: string
  /** Tags of Wearing/Where met as conditions (same list as SceneRequests.conditions); each kind gets a donor search. */
  conditions?: readonly string[]
  /**
   * The compositions a pack mixes (ScenePackArgs.compositions), in ticked order, when two or more. Each
   * of 2+ people gets the search a pack of only it has, between the character's own search and the one
   * that reaches every composition; the plan keeps MAX_SCENE_SEARCHES and reports the rest in `leftOutSearches`.
   */
  compositions?: ReadonlyArray<PackPeople>
  /** Whether each named character, in brief order, has a trait profile their look can come from (missing: none). Past MAX_LOOK_SEARCHES, one with a profile gets no appearance search. */
  profiled?: ReadonlyArray<boolean>
}

/** Most characters whose look is read from their own posts when the rest have a trait profile; past them only those without one are searched. */
export const MAX_LOOK_SEARCHES = 3

/** Most scene searches a plan has (own, theme, anchor). */
export const MAX_SCENE_SEARCHES = 3
/** Most ratings a plan fetches ("both", or safe with sensitive). */
export const MAX_RATINGS = 2
/** Feeds a hook needs to run any plan: one per scene search and rating. */
export const MAX_FEEDS = MAX_SCENE_SEARCHES * MAX_RATINGS
/** Most donor searches a plan has (one for the garments, one for the places). */
export const MAX_DONOR_SEARCHES = 2
/** Feeds a hook needs for the donor searches: one rating each (planDonorFeeds). */
export const MAX_DONOR_FEEDS = MAX_DONOR_SEARCHES

const toBooru = (tag: string) => tag.trim().replace(/\s+/g, '_')

/** True for a metatag the booru doesn't count against its limit ("rating:", "score:"): with the whole Danbooru limit taken up front, only a free tag survives processTagsForAPI. */
const isFreeTag = (tag: string) => processTagsForAPI(tag, 'danbooru', getProviderTagLimit('danbooru')) !== ''

const countedTags = (tags: readonly string[]) => tags.filter((tag) => !isFreeTag(tag)).length

const sceneSearch = (provider: BooruProvider, kind: SceneSearchKind, tags: string[], poses: string[]): SceneSearch => ({
  id: `scene|${provider}|${tags.join(' ')}`,
  tags,
  query: tags.join(', '),
  kind,
  poses,
})

/** The rating filters for a pack rating; a safe pack adds sensitive posts when asked and the booru has them. */
export function planRatings(
  rating: PackRatingMode,
  includeSensitive: boolean,
  provider: BooruProvider
): Pick<SourcePlan, 'ratings' | 'sensitive'> {
  switch (rating) {
    case 'sfw': {
      // e621 and floofgens have no sensitive tier: their "safe" (what rating:general maps to) is all there is.
      if (provider === 'e621' || provider === 'floofgens') return { ratings: ['rating:general'], sensitive: 'unavailable' }
      return includeSensitive
        ? { ratings: ['rating:general', 'rating:sensitive'], sensitive: 'included' }
        : { ratings: ['rating:general'], sensitive: 'excluded' }
    }
    case 'questionable': return { ratings: ['rating:questionable'], sensitive: null }
    case 'explicit': return { ratings: ['rating:explicit'], sensitive: null }
    case 'both': return { ratings: ['rating:questionable', 'rating:explicit'], sensitive: null }
  }
}

/** `lead` plus as many `poses` as the limit leaves room for; the rest come back apart. */
function fill(lead: string[], poses: readonly string[], limit: number): { tags: string[]; taken: string[]; rest: string[] } {
  const room = Number.isFinite(limit) ? Math.max(0, limit - countedTags(lead)) : poses.length
  const taken = poses.slice(0, room)
  return { tags: [...lead, ...taken.map(toBooru)], taken, rest: poses.slice(room) }
}

/** Whether a plan with one named character and no pose also searches them alone ("name, solo"): the compositions include one person and the limit has room for both tags. */
function soloSearchFits(env: SourcePlanEnv, mixed: boolean, limit: number): boolean {
  if (limit < 2) return false
  return !mixed || (env.compositions ?? []).some((people) => people.girls + people.boys === 1)
}

function showsAlone(search: SceneSearch, character: string): boolean {
  return search.kind === 'own' && search.tags[0] === toBooru(character) && search.tags.includes('solo')
}

/** A character's solo posts for their look, within the limit left once the "popular" order takes its slot. */
function appearanceSearch(character: string, provider: BooruProvider, ratingFilter: string): AppearanceSearch {
  const limit = getProviderTagLimit(provider)
  const name = toBooru(character)
  // Same search as the cast's looks (characterSearchTags), less "solo" when the order tag leaves no room (the booru client would drop it; typicalLook keeps only solo posts anyway).
  const tags = !Number.isFinite(limit) || limit - 1 >= 2 ? [name, 'solo'] : [name]
  return {
    id: `look|${provider}|${ratingFilter}|${tags.join(' ')}`,
    tags,
    query: tags.join(', '),
    character,
    ratingFilter,
    order: 'popular',
  }
}

function gallerySearchTags(search: string, limit: number): { tags: string[]; rest: string[] } {
  const all = search.split(',').map((tag) => tag.trim()).filter(Boolean).map(toBooru)
  const tags: string[] = []
  const rest: string[] = []
  let used = 0
  for (const tag of all) {
    if (isFreeTag(tag)) tags.push(tag)
    else if (!Number.isFinite(limit) || used < limit) { tags.push(tag); used++ }
    else rest.push(tag)
  }
  return { tags, rest }
}

function groupPeople(brief: PackBrief, roles: ReadonlyArray<CastRole | null>): { people: PackPeople | null; rolesPending: boolean } {
  const set = brief.people
  if (set && set.girls + set.boys >= 2) return { people: { ...set }, rolesPending: false }
  if (roles.length < 2) return { people: null, rolesPending: false }
  if (roles.some((role) => !role)) return { people: null, rolesPending: true }
  return { people: castPeople(roles), rolesPending: false }
}

function groupLead(people: PackPeople, provider: BooruProvider, rating: PackRatingMode, firstPose: string | null): string[] {
  if (!firstPose) return compositionQuery(people, provider, '', rating).split(', ').filter(Boolean)
  const pose = toBooru(firstPose)
  // compositionQuery leaves room for one extra tag; the poses are added here so none is cut unreported.
  return compositionQuery(people, provider, pose, rating).split(', ').filter((tag) => tag && tag !== pose)
}

/** Compositions of a mixed pack that get their own search: 2+ people, room for every named character (and their roles once known), each once. */
function groupCompositions(compositions: ReadonlyArray<PackPeople>, roles: ReadonlyArray<CastRole | null>): PackPeople[] {
  const cast = roles.length > 0 && roles.every(Boolean) ? castPeople(roles) : null
  const out: PackPeople[] = []
  for (const people of compositions) {
    const size = people.girls + people.boys
    if (size < Math.max(2, roles.length)) continue
    if (cast && !holdsCast(people, cast)) continue
    if (out.some((have) => have.girls === people.girls && have.boys === people.boys)) continue
    out.push({ girls: people.girls, boys: people.boys })
  }
  return out
}

/**
 * Searches whose posts a pack uses first (ScenePackArgs.preferredPosts): the own searches plus a mixed
 * pack's composition searches without a pose. After the own ones, a composition's posts would only be
 * used once the character's ran out and it would get almost none of the pack. Without an own search, none.
 */
export function preferredSearchIds(plan: Pick<SourcePlan, 'scenes'>): string[] {
  const own = plan.scenes.filter((s) => s.kind === 'own')
  if (own.length === 0) return []
  return plan.scenes.filter((s) => s.kind === 'own' || (s.kind === 'group' && !!s.people)).map((s) => s.id)
}

/**
 * The plan for a brief, searches in preference order:
 *  - no pose: the cast's mix of people (a cast, or a user head count of 2+); else for one named
 *    character "name, solo" (when the compositions include them alone, soloSearchFits) and "name"
 *    (so the pool has every composition for the People line); for an unnamed one, the gallery's search;
 *  - poses: the base character with the first pose ("name, pose"), then the poses without a name (with
 *    the cast's head count), then the first pose alone when the theme search asks for several.
 * The first pose is the anchor: it goes in every pose search; later ones fill the room the limit leaves.
 * A mixed pack (env.compositions) asks no head count and adds one search per composition of 2+ people,
 * right after the character's own first search; past MAX_SCENE_SEARCHES the last go to `leftOutSearches`.
 */
export function planSources(brief: PackBrief, env: SourcePlanEnv): SourcePlan {
  const { provider, rating } = env
  const limit = getProviderTagLimit(provider)
  const { ratings, sensitive } = planRatings(rating, env.includeSensitive, provider)

  const named = brief.who.filter((c): c is typeof c & { tag: string } => !!c.tag)
  if (castTurns(brief)) return planTurns(brief, env, named.map((c) => c.tag))
  const roles = named.map((c, i) => env.roles?.[i] ?? c.role ?? null)
  const mixed = (env.compositions?.length ?? 0) >= 2
  const group = groupPeople(brief, roles)
  // A mixed pack has no one head count: each of its compositions gets a search (mixGroups below).
  const people = mixed ? null : group.people
  const rolesPending = mixed ? false : group.rolesPending

  const seen = new Set<string>()
  const poses = toSceneRequests(brief).select.filter((tag) => {
    const key = normalizeTagForPack(tag)
    if (!key || seen.has(key)) return false
    seen.add(key)
    return true
  })
  const anchor = poses[0] ?? null
  const base = named[0]?.tag ?? null

  const mixGroups = mixed ? groupCompositions(env.compositions ?? [], roles) : []
  const forGroup = (search: SceneSearch, group: PackPeople): SceneSearch => ({ ...search, people: { girls: group.girls, boys: group.boys } })

  const wanted: Array<{ search: SceneSearch; galleryRest?: string[] }> = []
  if (!anchor) {
    if (people) {
      wanted.push({ search: sceneSearch(provider, 'group', groupLead(people, provider, rating, null), []) })
    } else {
      if (base && named.length === 1 && soloSearchFits(env, mixed, limit)) wanted.push({ search: sceneSearch(provider, 'own', [toBooru(base), 'solo'], []) })
      for (const group of mixGroups) wanted.push({ search: forGroup(sceneSearch(provider, 'group', groupLead(group, provider, rating, null), []), group) })
      if (base) {
        wanted.push({ search: sceneSearch(provider, 'own', [toBooru(base)], []) })
      } else {
        const { tags, rest } = gallerySearchTags(env.gallerySearch ?? '', limit)
        wanted.push({ search: sceneSearch(provider, 'gallery', tags, []), galleryRest: rest })
      }
    }
  } else {
    if (base && named.length === 1) {
      const own = fill([toBooru(base)], [anchor], limit)
      if (own.taken.length > 0) wanted.push({ search: sceneSearch(provider, 'own', own.tags, own.taken) })
    }
    for (const group of mixGroups) {
      const own = fill(groupLead(group, provider, rating, anchor), poses, limit)
      wanted.push({ search: forGroup(sceneSearch(provider, 'theme', own.tags, own.taken), group) })
    }
    const lead = people ? groupLead(people, provider, rating, anchor) : []
    const theme = fill(lead, poses, limit)
    wanted.push({ search: sceneSearch(provider, 'theme', theme.tags, theme.taken) })
    if (theme.taken.length > 1) {
      const alone = fill(lead, [anchor], limit)
      wanted.push({ search: sceneSearch(provider, 'anchor', alone.tags, alone.taken) })
    }
  }

  return finishPlan(brief, env, { wanted, poses, people, rolesPending, ratings, sensitive, limit, base, named: named.map((c) => c.tag) })
}

/** Keeps MAX_SCENE_SEARCHES scene searches, reports what they leave out, and builds the rest of the plan. */
function finishPlan(brief: PackBrief, env: SourcePlanEnv, p: {
  wanted: Array<{ search: SceneSearch; galleryRest?: string[] }>
  poses: string[]
  people: PackPeople | null
  rolesPending: boolean
  ratings: string[]
  sensitive: SourcePlan['sensitive']
  limit: number
  /** The character the pool can give the look of when it shows only them alone; null: none. */
  base: string | null
  named: string[]
  /** Leaves out a donor search that asks what a scene search already does. */
  dedupeDonors?: boolean
}): SourcePlan {
  const { provider, rating } = env
  const { wanted, poses, people, rolesPending, ratings, sensitive, limit, base } = p
  const scenes: SceneSearch[] = []
  const leftOut: LeftOutTag[] = []
  const leftOutSearches: LeftOutSearch[] = []
  for (const { search, galleryRest } of wanted) {
    // Two compositions can make the same search (the same lead on a booru with few tags): one is enough.
    if (scenes.some((s) => s.id === search.id)) continue
    if (scenes.length >= MAX_SCENE_SEARCHES) {
      leftOutSearches.push({ kind: search.kind, query: search.query, people: search.people ?? null, reason: 'search-limit' })
      continue
    }
    scenes.push(search)
    galleryRest?.forEach((tag) => leftOut.push({ tag, from: 'gallery-search', reason: 'tag-limit' }))
  }
  const searched = new Set(scenes.flatMap((s) => s.poses))
  poses.filter((pose) => !searched.has(pose)).forEach((tag) => leftOut.push({ tag, from: 'pose', reason: 'tag-limit' }))

  // The pool gives the base look only when all of it shows them alone (a cast waiting for roles is read apart).
  const baseLookFromPool = !!base && scenes.every((s) => showsAlone(s, base))
  // Random characters (PackBrief.randomCast) are all drawn from their profile: no look search at all.
  const fromProfile = (i: number) => !!brief.randomCast || (i >= MAX_LOOK_SEARCHES && !!env.profiled?.[i])
  const appearance = p.named
    .filter((_, i) => !(baseLookFromPool && i === 0) && !fromProfile(i))
    .map((tag) => appearanceSearch(tag, provider, ratings[0]))
  const lookFromProfile = p.named.filter((_, i) => fromProfile(i))

  const allDonors = donorSearches(brief, env, ratings[0], limit, leftOut)
  const donors = p.dedupeDonors ? allDonors.filter((d) => !scenes.some((s) => s.query === d.query)) : allDonors
  const sceneKey = `${provider}|${ratings.join('+')}|${scenes.map((s) => s.id).join('||')}`
  const appearanceKey = appearance.map((s) => `${s.id}|${normalizeTagForPack(s.character)}`).join('||')
  const donorKey = donors.map((s) => s.id).join('||')
  return {
    provider,
    rating,
    ratings,
    sensitive,
    scenes,
    appearance,
    ...(lookFromProfile.length > 0 ? { lookFromProfile } : {}),
    baseLookFromPool,
    donors,
    leftOut,
    leftOutSearches,
    people,
    rolesPending,
    sceneKey,
    appearanceKey,
    donorKey,
    key: donorKey ? `${sceneKey}##${appearanceKey}##${donorKey}` : `${sceneKey}##${appearanceKey}`,
  }
}

/**
 * The plan of a pack with one character per prompt (castTurns). Scenes come from what the pack asks for, not from any one character:
 *  - a pose: the theme search (and the first pose alone, when several), with People's head count of 2+
 *    and each composition's theme search in a mixed pack;
 *  - no pose, but clothes or a place: a theme search for the first Wearing garment (else Where place);
 *    a donor search that asks the same is dropped (its posts are already scenes);
 *  - nothing asked: each character's own search ("name, solo" with a one-person make-up, else "name");
 *    with more characters than MAX_SCENE_SEARCHES, or random ones, one `everyone` search instead, so no
 *    character's scenes come from another's posts.
 * Looks come from appearance searches, past MAX_LOOK_SEARCHES see finishPlan.
 */
function planTurns(brief: PackBrief, env: SourcePlanEnv, named: string[]): SourcePlan {
  const { provider, rating } = env
  const limit = getProviderTagLimit(provider)
  const { ratings, sensitive } = planRatings(rating, env.includeSensitive, provider)
  const requests = toSceneRequests(brief)
  const seen = new Set<string>()
  const poses = requests.select.filter((tag) => {
    const key = normalizeTagForPack(tag)
    if (!key || seen.has(key)) return false
    seen.add(key)
    return true
  })
  const mixed = (env.compositions?.length ?? 0) >= 2
  const set = brief.people
  const people = !mixed && set && set.girls + set.boys >= 2 ? { girls: set.girls, boys: set.boys } : null
  // Each composition of two or more of a mixed pack, once: every prompt has one named person.
  const mixGroups: PackPeople[] = []
  for (const group of mixed ? env.compositions ?? [] : []) {
    if (group.girls + group.boys < 2 || mixGroups.some((g) => g.girls === group.girls && g.boys === group.boys)) continue
    mixGroups.push({ girls: group.girls, boys: group.boys })
  }
  const forGroup = (search: SceneSearch, group: PackPeople): SceneSearch => ({ ...search, people: { girls: group.girls, boys: group.boys } })

  const wanted: Array<{ search: SceneSearch }> = []
  const anchor = poses[0] ?? null
  const conceptRole: 'wearing' | 'where' | null = requests.wearing.length > 0 ? 'wearing' : requests.where.length > 0 ? 'where' : null
  const conceptTag = conceptRole ? requests[conceptRole][0] : null
  if (anchor) {
    for (const group of mixGroups) {
      const own = fill(groupLead(group, provider, rating, anchor), poses, limit)
      wanted.push({ search: forGroup(sceneSearch(provider, 'theme', own.tags, own.taken), group) })
    }
    const lead = people ? groupLead(people, provider, rating, anchor) : []
    const theme = fill(lead, poses, limit)
    wanted.push({ search: sceneSearch(provider, 'theme', theme.tags, theme.taken) })
    if (theme.taken.length > 1) {
      const alone = fill(lead, [anchor], limit)
      wanted.push({ search: sceneSearch(provider, 'anchor', alone.tags, alone.taken) })
    }
  } else if (conceptRole && conceptTag) {
    const concept = (lead: string[]): SceneSearch | null => {
      const theme = fill(lead, [conceptTag], limit)
      return theme.taken.length > 0 ? { ...sceneSearch(provider, 'theme', theme.tags, []), concept: { role: conceptRole, tags: theme.taken } } : null
    }
    for (const group of mixGroups) {
      const search = concept(groupLead(group, provider, rating, conceptTag))
      if (search) wanted.push({ search: forGroup(search, group) })
    }
    const search = concept(people ? groupLead(people, provider, rating, conceptTag) : [])
    if (search) wanted.push({ search })
  }
  if (wanted.length === 0) {
    const onePerson = mixed ? (env.compositions ?? []).some((g) => g.girls + g.boys === 1) : !people
    const alone = limit >= 2 && onePerson
    if (named.length > MAX_SCENE_SEARCHES || brief.randomCast) {
      // More characters than searches, or random ones: one search the scenes of all of them come from.
      for (const group of mixGroups) wanted.push({ search: { ...forGroup(sceneSearch(provider, 'theme', groupLead(group, provider, rating, null), []), group), everyone: true } })
      const lead = people ? groupLead(people, provider, rating, null) : onePerson ? ['solo'] : []
      if (lead.length > 0 || wanted.length === 0) wanted.push({ search: { ...sceneSearch(provider, 'theme', lead, []), everyone: true } })
    } else {
      for (const tag of named) {
        wanted.push({ search: { ...sceneSearch(provider, 'own', alone ? [toBooru(tag), 'solo'] : [toBooru(tag)], []), character: tag } })
      }
    }
  }
  return finishPlan(brief, env, { wanted, poses, people, rolesPending: false, ratings, sensitive, limit, base: null, named, dedupeDonors: true })
}

/** Donor searches: the Wearing conditions together in one (a donor must meet them together), the Where ones in another. The first tags written fill the limit; the rest go to `leftOut`. */
function donorSearches(brief: PackBrief, env: SourcePlanEnv, ratingFilter: string, limit: number, leftOut: LeftOutTag[]): DonorSearch[] {
  const conditions = new Set((env.conditions ?? []).map(normalizeTagForPack).filter(Boolean))
  if (conditions.size === 0) return []
  const requests = toSceneRequests(brief)
  const out: DonorSearch[] = []
  for (const kind of ['wearing', 'where'] as const) {
    const seen = new Set<string>()
    const tags = requests[kind].filter((tag) => {
      const key = normalizeTagForPack(tag)
      if (!conditions.has(key) || seen.has(key)) return false
      seen.add(key)
      return true
    })
    if (tags.length === 0) continue
    const { tags: query, taken, rest } = fill([], tags, limit)
    rest.forEach((tag) => leftOut.push({ tag, from: 'condition', reason: 'tag-limit' }))
    if (taken.length === 0) continue
    out.push({
      id: `donor|${env.provider}|${ratingFilter}|${query.join(' ')}`,
      tags: query,
      query: query.join(', '),
      kind,
      conditions: taken,
      ratingFilter,
    })
  }
  return out.slice(0, MAX_DONOR_SEARCHES)
}

/** The feeds of the donor searches, one rating each, garments first (MAX_DONOR_FEEDS slots). */
export function planDonorFeeds(plan: Pick<SourcePlan, 'donors'>, sessionSeed: number): FeedSpec[] {
  return plan.donors.slice(0, MAX_DONOR_SEARCHES).map((search) => ({
    feedId: `${search.id}|${search.ratingFilter}`,
    searchId: search.id,
    query: search.query,
    ratingFilter: search.ratingFilter,
    seed: feedSeed(search.id, sessionSeed),
  }))
}

/** One feed of a plan: a scene search at one rating. */
export interface FeedSpec {
  /** `<search id>|<rating>`. */
  feedId: string
  searchId: string
  query: string
  ratingFilter: string
  seed: number
}

export interface FeedSlot extends FeedSpec {
  /** False: the slot is unused and keeps the last spec it had, so it fetches nothing new. */
  active: boolean
}

/** A per-search seed: stable for a session, so a search that comes back finds its cached pages. */
export function feedSeed(searchId: string, sessionSeed: number): number {
  let hash = 0
  for (let i = 0; i < searchId.length; i++) hash = (Math.imul(hash, 31) + searchId.charCodeAt(i)) | 0
  return (sessionSeed + hash) >>> 0
}

/** The feeds a plan needs, preferred search first and its ratings in order. */
export function planFeeds(plan: Pick<SourcePlan, 'scenes' | 'ratings'>, sessionSeed: number): FeedSpec[] {
  return plan.scenes.slice(0, MAX_SCENE_SEARCHES).flatMap((search) =>
    plan.ratings.slice(0, MAX_RATINGS).map((ratingFilter) => ({
      feedId: `${search.id}|${ratingFilter}`,
      searchId: search.id,
      query: search.query,
      ratingFilter,
      seed: feedSeed(search.id, sessionSeed),
    }))
  )
}

/**
 * Places the wanted feeds in fixed slots (hooks can't be called in a loop). A feed already in a slot
 * stays, keeping its pages; a freed slot keeps its last spec (switching it would reset or fetch).
 * On the first call, unused slots copy the first feed (same request, deduped).
 */
export function assignFeedSlots(prev: readonly FeedSlot[] | null, wanted: readonly FeedSpec[], count: number = MAX_FEEDS): FeedSlot[] {
  const slots: Array<FeedSlot | null> = prev
    ? Array.from({ length: count }, (_, i) => (prev[i] ? { ...prev[i], active: false } : null))
    : Array.from({ length: count }, () => null)
  const taken = new Set<number>()
  const placed = new Set<number>()

  wanted.slice(0, count).forEach((feed, w) => {
    const i = slots.findIndex((slot, j) => !taken.has(j) && slot?.feedId === feed.feedId)
    if (i < 0) return
    slots[i] = { ...feed, active: true }
    taken.add(i)
    placed.add(w)
  })
  wanted.slice(0, count).forEach((feed, w) => {
    if (placed.has(w)) return
    const i = slots.findIndex((_, j) => !taken.has(j))
    if (i < 0) return
    slots[i] = { ...feed, active: true }
    taken.add(i)
  })

  const filler: FeedSlot = wanted[0]
    ? { ...wanted[0], active: false }
    : { feedId: '', searchId: '', query: '', ratingFilter: 'rating:general', seed: 0, active: false }
  return slots.map((slot) => slot ?? { ...filler })
}
