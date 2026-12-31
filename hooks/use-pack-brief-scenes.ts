"use client"

/**
 * The scenes engine for a pack's brief (the old builder keeps usePackScenes); the mapping
 * itself lives in lib/pack/brief-pack.ts.
 *
 * Order of calls (the engine's contract): pool of every composition (its scenes the
 * characters' own) -> poseCompositions -> packComposition with the poses and the user's
 * pick (exactly the characters unless company was asked) -> pool of that composition ->
 * sceneCandidatesAsync (deferred, never during render) and generateScenePackAsync on Generate.
 */
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react"
import type { BooruPost, BooruProvider } from "@/lib/booru/types"
import type { PackBrief } from "@/lib/pack/brief"
import { briefCompositions, briefConditions, isOthersTag, setRoutePermanence, toSceneRequests, turnBriefs, weighPrompt } from "@/lib/pack/brief"
import { assignTurns, generateTurnsAsync } from "@/lib/pack/cast-turns"
import { knownAliases, loadConditionAliases } from "@/lib/pack/condition-aliases"
import {
  briefIdentity,
  lookReplacedByWearing,
  conditionSupply,
  coreKeyOf,
  peopleChoices,
  type ConditionSupply,
  briefPackArgs,
  generateLayout,
  oneAxis,
  placeGenerated,
  leftOutPosts,
  rotationAfter,
  rotationPlan,
  opAfterEnd,
  placeRows,
  peopleLineState,
  resolveLook,
  sceneEstimate as estimateScenes,
  poseNeedsCompany,
  packComposition,
  packLibraryOutfits,
  packOutfitDetail,
  packOutfitStyles,
  pickedLibrary,
  POSTS_OUTFIT_STYLE,
  postsOutfits,
  unnamedRole,
  type BriefOutfit,
  type ResolvedLook,
} from "@/lib/pack/brief-pack"
import { chosenOutfit, outfitTags } from "@/lib/pack/character-outfits"
import { useDetailedBackgrounds } from "@/hooks/use-detailed-backgrounds"
import { poolSoloShare, profileIdentity, subjectForPool, typicalLook, typicalSubject } from "@/lib/pack/character-identity"
import { normalizeTagForPack, type PackPrompt } from "@/lib/pack/pack-generator"
import { packNaturalSource } from "@/lib/pack/pack-natural"
import type { SavedResult } from "@/lib/pack/saved-pack"
import { loadPackVocabulary, loadedTagBaseline, tagBaselineOf } from "@/lib/pack/pack-vocabulary"
import { resolutionForAspect } from "@/lib/pack/prompt-resolution"
import { MAX_LOOK_SEARCHES, planSources, sceneTrait, type AppearanceSearch, type SourcePlan } from "@/lib/pack/source-plan"
import { holdsCast, roleFromProfile, roleFromSubject, type CastRole } from "@/lib/pack/scene/cast"
import type { Permanence } from "@/lib/pack/scene/permanence"
import { buildScenePool, compositionOfIdentity, compositionsOf, createScenePoolCache, type PackPeople, type ScenePool } from "@/lib/pack/scene/scene-pool"
import {
  generateScenePackAsync,
  poseCompositions,
  postsForRating,
  rerollScenePrompt,
  sceneCandidatesAsync,
  tagKindsFromPosts,
  untypedTags,
  type AsyncControl,
  type LibraryOutfit,
  type PoseComposition,
  type SceneCandidate,
  type ScenePackArgs,
  type ScenePackIssue,
} from "@/lib/pack/scene-pack"
import type { NaturalPromptSource } from "@/lib/prompt/natural-format"
import { getCharacterTraits, getNoCharacterTraits, loadCharacterTraits, subscribeCharacterTraits } from "@/lib/prompt/natural-prompt-loader"
import { useCharacterLooks } from "./use-character-looks"
import { useInventedScenes, type InventedScenesStatus } from "./use-invented-scenes"
import { SCENE_MODEL_BASE_URL } from "@/lib/scene-model/client"
import { inventedScenesOn } from "@/lib/scene-model/protocol"
import type { Scene } from "@/lib/pack/scene/scene"
import { inventedOnlyPeople, inventedSceneSpec, inventedSceneTags, ratingPlan, scenesMissing, seriesOf } from "@/lib/pack/scene/invented"
import { sceneRatingsFor } from "@/lib/pack/scene-pack"
import type { SceneConditions } from "@/lib/scene-model/sampler"
import { yieldToPage } from "@/lib/utils/yield-to-page"
import { useDebounce } from "./use-debounce"
import { useOutfitLibrary } from "./use-outfit-settings"
import type { PackRatingMode } from "./use-pack-seed-search"
import {
  fromPeopleKey,
  peopleKeyOf,
  sceneCleaner,
  sceneRunControl,
  sizePrefs,
  useCharacterOutfitData,
  useGelbooruTagKinds,
  usePermanence,
  type UsePackScenesArgs,
} from "./use-pack-scenes"
import { useTagRelations } from "./use-tag-relations"

/** Edits wait this long before the source plan (and so the searches) follows them. */
export const PLAN_DELAY_MS = 400
/** Edits wait this long before the scenes that fit are worked out again. */
const CANDIDATES_DELAY_MS = 150
/** New posts wait at most this long for the slots of their tags before the pool takes them anyway. */
const SLOTS_WAIT_MS = 4000
const NO_POSES: PoseComposition[] = []
const NO_NAMES: string[] = []

export interface UsePackBriefScenesArgs {
  brief: PackBrief
  /** The source's posts (usePackSources' allPosts). */
  posts: readonly BooruPost[]
  /** Posts the source found as the character's own: their scenes go first. */
  preferredPosts: readonly number[]
  provider: BooruProvider
  rating: PackRatingMode
  includeSensitive: boolean
  /** The gallery's search, for a brief without a named character. */
  gallerySearch: string
  promptCount: number
  outfit: BriefOutfit
  overrides: Record<string, string>
  enrichTagSlots: (tags: string[]) => Promise<boolean>
  cleanOptions: UsePackScenesArgs["cleanOptions"]
  /** "Repeat general tags" in Customize prompt (ScenePackArgs.reinforce). */
  reinforceTags?: boolean
  globalWeights: Record<string, number>
  isGlobalWeightsEnabled: boolean
  /** Posts only the donor searches brought (they lend clothes or a place, never a scene of their own). */
  donorPosts?: readonly number[]
  /** A pack kept across a reload, made from `brief` and `outfit` as on the first render unless it says otherwise. Read once. */
  restored?: SavedResult | null
  /** The source isn't fetching or about to: a restored pack takes the pool then, not the first page's. */
  sourceSettled?: boolean
  /**
   * The source is still bringing pages because the pool can't have enough scenes yet: the scenes
   * that fit wait until it stops, worked out once for the batch instead of once per page.
   */
  deferCandidates?: boolean
  /** The source found no posts and won't bring any (or there is nothing to search): with invented scenes on, the pool is theirs alone. */
  noPosts?: boolean
}

/** How a pack was made, so a correction can make it again the same way. */
export interface PackMade {
  pool: ScenePool
  seed: number
  /** Prompts asked of the engine (the free rows). */
  genCount: number
  preferredPosts: readonly number[]
  /** Scenes of the rows locked at Generate: never used again. */
  lockedScenes: readonly number[]
  /** Scenes left aside because the last runs of the same brief used them (another set). */
  skipScenes?: readonly number[]
  /** The row each prompt of the engine went to. */
  slots: readonly number[]
  /** One-part pack: the scene that repeats. */
  baseScene?: number
  /** Rows re-rolled since, in order, each with its seed and the slot of its row (if any). */
  rerolls: ReadonlyArray<{ index: number; seed: number; slot?: number }>
  /** Where the posts came from (booru, rating, characters): another source makes another pack. */
  sourceKey: string
  /** Kept across a reload: `pool` is a stand-in until the source's posts are back. */
  restored?: true
  /** One character per prompt: the character (normalized tag) of each prompt the engine made, in order. */
  turns?: readonly string[]
}

// The pool of a pack kept across a reload until its posts are fetched again: nothing reads it then.
const NO_POOL: ScenePool = buildScenePool([], { overrides: {}, permanence: () => "identity", subject: "girl" })

/** What a correction's remake did: the caller closes its notice in every case. */
export type RecomposeOutcome =
  | { status: "done"; before: BriefPackResult; after: BriefPackResult }
  /** Another run replaced it before it landed. */
  | { status: "superseded" }
  /** Nothing to remake (no pack, no pool, roles missing, or the source changed). */
  | { status: "skipped" }
  | { status: "failed" }

export interface BriefPackResult {
  prompts: PackPrompt[]
  /** Rows that keep their prompt through corrections, re-rolls and Generate. */
  locked: number[]
  shortBy: number
  issues: ScenePackIssue[]
  /** The brief, count and outfit the prompts were made from. */
  brief: PackBrief
  count: number
  outfit: BriefOutfit
  made: PackMade
}

export interface UsePackBriefScenesResult {
  plan: SourcePlan
  /** Each named character's look as read (before the user's edits), keyed by brief tag. */
  looks: Readonly<Record<string, ResolvedLook>>
  identity: ReturnType<typeof briefIdentity>
  /** Per character, the tags of their look the garments in Wearing replace. */
  replacedLook: Readonly<Record<string, string[]>>
  /** True for a look tag about the people who are not the characters, wherever it is typed. */
  othersTag: (tag: string) => boolean
  /** Wearing and Where met as conditions, with the loaded pictures that meet them (for the fit line's forecast). */
  conditionSupply: readonly ConditionSupply[]
  /** Outfits of the library per style allowed at the pack's rating; empty until the library loads. */
  styleCounts: Readonly<Partial<Record<string, number>>>
  /** Each allowed style's outfits as the pack writes them (main pieces), for picking some by hand. */
  styleOutfits: Readonly<Partial<Record<string, readonly LibraryOutfit[]>>>
  allowedStyles: readonly string[]
  /** The first character's official outfits, by name. */
  officialOutfits: string[]
  /** The first character's outfit data has loaded. */
  usualOutfitKnown: boolean
  ready: boolean
  permanence: ((tag: string) => Permanence) | null
  loadFailed: boolean
  retryLoad: () => void
  /** The pool of the composition in use; null until it can be built. */
  pool: ScenePool | null
  /** What the requested poses offer. */
  poses: PoseComposition[]
  /** The composition in use. */
  people: PackPeople | null
  /** Every composition of the pool the characters fit in; null until the pool is built. */
  available: PoseComposition[] | null
  peopleLine: ReturnType<typeof peopleLineState>
  /** The make-ups the pack uses: the ones the brief marks, else the one the scenes give. */
  peopleSelected: readonly PackPeople[]
  /** Make-ups the scenes have with no room for the characters: shown, not offered. */
  peopleBlocked: readonly PoseComposition[]
  /** Scenes that fit (left-out ones included, so the builder can count them); null until worked out once. */
  candidates: SceneCandidate[] | null
  /** The scenes are being worked out again; `candidates` are the previous ones. */
  candidatesPending: boolean
  result: BriefPackResult | null
  isGenerating: boolean
  isCorrecting: boolean
  /** Any run is going on: re-roll and the tag menu wait for it. */
  busy: boolean
  /** The pack was made from another source: corrections and re-rolls need Generate first. */
  sourceChanged: boolean
  /** A restored pack whose posts aren't back yet: corrections and re-rolls wait for them. */
  poolPending: boolean
  /**
   * The most scenes that can fit, read from the pool alone; null when it can't be told cheaply.
   * Never below the scenes that fit: while it is below the count, more pages are needed.
   */
  sceneEstimate: number | null
  /** The source has posts the pool hasn't taken yet (their tag slots are being looked up). */
  poolBehind: boolean
  generate: () => void
  /** Scenes the model writes for the pack (brief.invented); `available` false where this deployment has no model. */
  invented: {
    available: boolean
    status: InventedScenesStatus
    inPool: number
    /** No real post: the pool is made of invented scenes alone. */
    only: boolean
  }
  /** The scene model's conditions for this pack's hints; null without a model, a named character or the people. */
  hintConditions: SceneConditions | null
  /** Remakes the pack for the brief as it is now (a correction from the results). */
  recompose: () => Promise<RecomposeOutcome>
  /** Puts a pack back as it was (Undo of a correction). */
  restore: (snapshot: BriefPackResult | null) => void
  toggleLock: (index: number) => void
  /** Replaces one prompt with another scene. False when there is none left. */
  reroll: (index: number) => boolean
  naturalSourceOf: (prompt: PackPrompt) => NaturalPromptSource
  /** Every named character's trait profile, and with their own outfit their outfits, have been looked for: their look won't change while it loads. */
  looksReady: boolean
}

/** Every appearance search, once. */
function mergeSearches(...lists: ReadonlyArray<readonly AppearanceSearch[]>): AppearanceSearch[] {
  const seen = new Set<string>()
  return lists.flat().filter((s) => (seen.has(s.id) ? false : (seen.add(s.id), true)))
}

/** Tags of the posts, display-normalized, for the slot lookup. */
function postTagNames(posts: readonly BooruPost[]): string[] {
  const out = new Set<string>()
  for (const post of posts) {
    for (const raw of [post.tag_string, post.tag_string_character]) {
      if (!raw) continue
      for (const tag of raw.split(/\s+/)) {
        const name = normalizeTagForPack(tag)
        if (name) out.add(name)
      }
    }
  }
  return Array.from(out)
}

/** The make-ups of the scenes that can be a prompt's scene: the donors' posts only lend, so they count in none. */
function compositionsWithoutDonors(pool: ScenePool, donorPosts: readonly number[] | undefined) {
  if (!donorPosts?.length) return pool.stats.compositions
  const donors = new Set(donorPosts)
  return compositionsOf((pool.allScenes ?? pool.scenes).filter((scene) => !donors.has(scene.postId)))
}

/** The scenes that fit, in slices (up to a second of work); null when cancelled or when working them out failed. */
async function candidatesOf(pool: ScenePool, args: ScenePackArgs, control: AsyncControl): Promise<SceneCandidate[] | null> {
  try {
    return await sceneCandidatesAsync(pool, args, control)
  } catch (err) {
    console.error("Working out the pack's scenes failed:", err)
    return null
  }
}

/** A run working out the scenes that fit `pool` and `args`. */
interface CandidateRun {
  pool: ScenePool
  args: ScenePackArgs
  list: Promise<SceneCandidate[] | null>
}

/** A run's scene choices on the engine's arguments: its preferred posts, and its locked and skipped scenes left out. */
function withRunScenes(args: ScenePackArgs, made: PackMade, preferredPosts: readonly number[]): ScenePackArgs {
  return {
    ...args,
    preferredPosts,
    removedScenes: [...(args.removedScenes ?? []), ...made.lockedScenes, ...(made.skipScenes ?? [])],
  }
}

/** Issues of a run, counted over the whole pack (rows it didn't remake included). */
function withKept(issues: ScenePackIssue[], kept: number): ScenePackIssue[] {
  return kept === 0 ? issues : issues.map((issue) =>
    issue.kind === "few-scenes" || issue.kind === "few-variations" ? { ...issue, prompts: issue.prompts + kept } : issue)
}

export function usePackBriefScenes(args: UsePackBriefScenesArgs): UsePackBriefScenesResult {
  const {
    brief, posts: livePosts, preferredPosts: livePreferred, provider, rating, includeSensitive, gallerySearch, promptCount, outfit, overrides,
    enrichTagSlots, cleanOptions, reinforceTags = false, globalWeights, isGlobalWeightsEnabled, donorPosts: liveDonors,
  } = args
  const restoredArgs = args.restored
  const sourceSettled = args.sourceSettled ?? true
  const deferCandidates = !!args.deferCandidates
  const relations = useTagRelations(true)

  // A page joins once the slots of its tags have been looked up (or after SLOTS_WAIT_MS): page and
  // slots arrive a moment apart and each would rebuild the pool; this way both change in one render.
  const [taken, setTaken] = useState(() => ({ posts: livePosts, preferredPosts: livePreferred, donorPosts: liveDonors }))
  useEffect(() => {
    let active = true
    const take = () => {
      if (!active) return
      active = false
      setTaken((prev) => (prev.posts === livePosts && prev.preferredPosts === livePreferred && prev.donorPosts === liveDonors
        ? prev
        : { posts: livePosts, preferredPosts: livePreferred, donorPosts: liveDonors }))
    }
    if (livePosts.length === 0) {
      take()
      return () => { active = false }
    }
    const timer = setTimeout(take, SLOTS_WAIT_MS)
    void enrichTagSlots(postTagNames(livePosts)).catch(() => false).then(take)
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [livePosts, livePreferred, liveDonors, enrichTagSlots])
  const { posts, preferredPosts: sourcePreferred, donorPosts } = taken
  const poolBehind = taken.posts !== livePosts

  // From a key, not from `brief.who`: every edit makes a new array, and everything downstream would be worked out again.
  const namedKey = brief.who.flatMap((c) => (c.tag ? [c.tag] : [])).join("|")
  const named = useMemo(() => (namedKey ? namedKey.split("|") : NO_NAMES), [namedKey])
  const sourceKey = `${provider}|${rating}|${rating === "sfw" ? includeSensitive : ""}|${namedKey}`
  const traitData = useSyncExternalStore(subscribeCharacterTraits, getCharacterTraits, getNoCharacterTraits)
  // Until a name's trait profile has been looked for, a character past MAX_LOOK_SEARCHES gets no
  // look search, so a profile that arrives a moment later costs none.
  const [traitsLooked, setTraitsLooked] = useState<ReadonlySet<string>>(() => new Set())
  useEffect(() => {
    if (!namedKey) return
    const names = namedKey.split("|")
    const done = () => setTraitsLooked((prev) => (names.every((n) => prev.has(n)) ? prev : new Set([...prev, ...names])))
    void loadCharacterTraits(names).then(done, done)
  }, [namedKey])
  const [baseline, setBaseline] = useState(loadedTagBaseline)
  useEffect(() => {
    if (baseline) return
    let active = true
    void loadPackVocabulary().then((v) => { if (active && v) setBaseline(tagBaselineOf(v)) }).catch(() => {})
    return () => { active = false }
  }, [baseline])

  const profileOf = useCallback(
    (character: string) => {
      const name = normalizeTagForPack(character)
      return traitData.profiles[name] ?? traitData.profiles[traitData.aliases[name] ?? ""]
    },
    [traitData]
  )
  const profileRoles = useMemo(() => {
    const out: Record<string, CastRole | null> = {}
    for (const c of named) out[c] = roleFromProfile(profileOf(c))
    return out
  }, [named, profileOf])
  const profileLooks = useMemo(() => {
    const out: Record<string, string[]> = {}
    for (const c of named) out[c] = profileOf(c) ? profileIdentity(c, traitData.profiles, overrides, traitData.aliases, baseline) : []
    return out
  }, [named, profileOf, traitData, overrides, baseline])
  useEffect(() => {
    const tags = Object.values(profileLooks).flat()
    if (tags.length > 0) void enrichTagSlots(tags).catch(() => false)
  }, [profileLooks, enrichTagSlots])

  // Edits settle before the searches follow them.
  const plannedBrief = useDebounce(brief, PLAN_DELAY_MS)
  const env = useMemo(() => ({ provider, rating, includeSensitive, gallerySearch }), [provider, rating, includeSensitive, gallerySearch])
  const plannedNamed = useMemo(() => plannedBrief.who.flatMap((c) => (c.tag ? [c] : [])), [plannedBrief])
  // Who has a trait profile, in brief order; one not looked for yet past the first MAX_LOOK_SEARCHES counts as having one.
  const profiledKey = plannedNamed.map((c, i) => (profileOf(c.tag!) || (i >= MAX_LOOK_SEARCHES && !traitsLooked.has(c.tag!)) ? "1" : "0")).join("")
  const profiled = useMemo(() => profiledKey.split("").map((x) => x === "1"), [profiledKey])
  const looksReady = named.every((n) => traitsLooked.has(n))
  // The appearance searches depend on the roles only for whether the pool is the base character's:
  // ask for both plans' searches, so a role that arrives later finds them.
  const lookSearches = useMemo(() => {
    const known = planSources(plannedBrief, { ...env, profiled, roles: plannedNamed.map((c) => c.role ?? profileRoles[c.tag!] ?? null) })
    const asGroup = plannedNamed.length >= 2 ? planSources(plannedBrief, { ...env, profiled, roles: plannedNamed.map(() => "girl" as const) }).appearance : []
    return mergeSearches(known.appearance, asGroup)
  }, [plannedBrief, plannedNamed, env, profileRoles, profiled])
  const soloLooks = useCharacterLooks({ searches: lookSearches, provider, overrides, enrichTagSlots })
  const soloOf = useCallback((character: string) => {
    const key = normalizeTagForPack(character)
    return soloLooks[character] ?? Object.entries(soloLooks).find(([name]) => normalizeTagForPack(name) === key)?.[1]
  }, [soloLooks])

  const plan = useMemo(() => {
    const roles = plannedNamed.map((c) => {
      const solo = soloOf(c.tag!)
      const fromSubject = solo?.status === "ready" ? roleFromSubject(solo.subject) : null
      return c.role ?? fromSubject ?? profileRoles[c.tag!] ?? null
    })
    // A pack mixing make-ups searches with no head count (one-part packs never mix).
    const mix = plannedBrief.changes === "scene" ? briefCompositions(plannedBrief) : []
    const unnamed = plannedNamed.length === 0 ? { kinTrait: sceneTrait(plannedBrief, overrides), subject: unnamedRole(plannedBrief) ?? "girl" as const } : {}
    return planSources(plannedBrief, { ...env, roles, profiled, conditions: briefConditions(plannedBrief, overrides), ...unnamed, ...(mix.length >= 2 ? { compositions: mix } : {}) })
  }, [plannedBrief, plannedNamed, env, soloOf, profileRoles, overrides, profiled])

  const base = named[0] ?? null
  // The pool reads the base character's look only when it shows them alone (the plan says so):
  // a search by name brings them with company too, other people's hair and eyes in the same posts.
  const poolIsOwn = plan.baseLookFromPool
  const soloShare = useMemo(() => poolSoloShare(posts), [posts])
  const poolLook = useMemo(() => {
    if (!poolIsOwn || !base || posts.length === 0) return null
    const look = typicalLook(posts, base, overrides, baseline, provider)
    if (!look?.length) return null
    return { look, subject: subjectForPool(typicalSubject(posts, base, overrides, provider) ?? [], soloShare) }
  }, [poolIsOwn, base, posts, overrides, baseline, soloShare, provider])
  const looks = useMemo(() => {
    const out: Record<string, ResolvedLook> = {}
    named.forEach((c, i) => {
      const solo = soloOf(c)
      out[c] = resolveLook({
        solo: solo ? { ...solo, subject: subjectForPool(solo.subject, soloShare) } : null,
        pool: i === 0 ? poolLook : null,
        profile: profileLooks[c],
        inCast: named.length >= 2,
      })
    })
    return out
  }, [named, soloOf, soloShare, poolLook, profileLooks])

  const { permanence, loadFailed, retryLoad } = usePermanence(true, overrides)
  // Where a typed tag goes reads the same permanence data (what lasts, what belongs to the picture).
  useEffect(() => { setRoutePermanence(permanence ?? undefined) }, [permanence])

  // Everything but the left-out scenes: leaving a scene out must not rebuild the pool or the candidates.
  // A one-part pack keeps the whole-scene choices (they rule out scenes) and its variants left out.
  const axis = oneAxis(brief)
  const coreKey = coreKeyOf(brief)
  const coreBrief = useMemo<PackBrief>(
    () => ({ ...brief, leftOut: axis ? brief.leftOut : [], leftOutVariants: [] }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [coreKey]
  )
  const identity = useMemo(
    () => briefIdentity({ brief: coreBrief, looks, profileRoles, permanence: permanence ?? (() => "identity"), overrides }),
    [coreBrief, looks, profileRoles, permanence, overrides]
  )
  const replacedLook = useMemo(() => {
    const out: Record<string, string[]> = {}
    for (const c of coreBrief.who) {
      if (c.tag) out[c.tag] = lookReplacedByWearing(coreBrief, looks[c.tag]?.look ?? [], overrides, permanence ?? (() => "identity"))
    }
    return out
  }, [coreBrief, looks, overrides, permanence])
  const castRoles = useMemo(() => identity.members.map((m) => m.role), [identity.members])
  const othersTag = useCallback(
    (tag: string) => !!permanence && isOthersTag(tag, castRoles, overrides, permanence),
    [castRoles, overrides, permanence]
  )
  const { subject, cast, castSize, missingRoles } = identity
  const castKey = peopleKeyOf(cast)
  const isCast = castSize >= 2

  const rated = useMemo(() => postsForRating(posts as BooruPost[], rating), [posts, rating])
  const postKinds = useMemo(() => tagKindsFromPosts(rated), [rated])
  const lookupNames = useMemo(() => (provider === "gelbooru" ? untypedTags(rated, postKinds, overrides) : null), [provider, rated, postKinds, overrides])
  const { waitingForLookup, tagKinds } = useGelbooruTagKinds(lookupNames, postKinds, false)

  const castPeopleMemo = useMemo(() => fromPeopleKey(castKey)!, [castKey])
  // Invented scenes (lib/pack/scene/invented.ts): written in the background for the pack's make-up,
  // then added to its pool like real posts. Only where this deployment has a scene model.
  const inventedOn = inventedScenesOn(coreBrief.invented, SCENE_MODEL_BASE_URL)
  // No real post at all (a character the site has none of, an original one): the pack is made of invented scenes.
  const inventedOnly = inventedOn && !!args.noPosts && rated.length === 0
  // One cache of scene work per source: a new page reads only its new posts. Entries are checked
  // before use, so it can outlive any change; another site starts a new one to free the memory.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const poolCache = useMemo(() => createScenePoolCache(), [provider])
  // Its scenes are the characters' own make-up (every make-up stays in `allScenes`): a pack never
  // falls back to the pool's most common one, which may have people nobody asked for.
  const basePool = useMemo(() => {
    if (!permanence || waitingForLookup) return null
    if (rated.length === 0) return inventedOnly ? buildScenePool([], { overrides, permanence, subject, cast: castPeopleMemo, people: castPeopleMemo, provider }) : null
    return buildScenePool(rated, { overrides, permanence, subject, cast: castPeopleMemo, tagKind: (tag) => tagKinds.get(tag), people: castPeopleMemo, provider, cache: poolCache })
  }, [permanence, waitingForLookup, rated, overrides, subject, castPeopleMemo, tagKinds, provider, poolCache, inventedOnly])

  const requests = useMemo(() => toSceneRequests(coreBrief), [coreBrief])
  const leftOutKey = brief.leftOut.join(",")
  const poseArgs = useMemo(
    // The donors' posts only lend: they count in no composition. With the permanence lookup, the
    // poses are read in the scenes' spelling by the engine's whole rule (spelling.ts).
    () => ({ requests, never: identity.never, overrides, permanence: permanence ?? undefined, removedScenes: [...(leftOutKey ? leftOutKey.split(",").map(Number) : []), ...(donorPosts ?? [])] }),
    // `relations` is read inside poseCompositions: a new value means new answers.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [requests, identity.never, overrides, permanence, leftOutKey, relations, donorPosts]
  )
  const poses = useMemo(() => (basePool ? poseCompositions(basePool, poseArgs) : NO_POSES), [basePool, poseArgs])

  const firstCandidates = identity.members[0]?.candidates ?? NO_NAMES
  const sceneCompositions = useMemo(() => (basePool ? compositionsWithoutDonors(basePool, donorPosts) : null), [basePool, donorPosts])
  // The make-ups with room for the characters, the requested poses' apart; those without room are
  // only shown. Null until the pool is built.
  const choices = useMemo(
    () => (sceneCompositions ? peopleChoices({ compositions: sceneCompositions, poses, cast: castPeopleMemo, hasPoses: requests.select.length > 0 }) : null),
    [sceneCompositions, poses, castPeopleMemo, requests.select.length]
  )
  const available = choices?.fitting ?? null
  // A requested act that needs someone else: the only company a pack adds without being asked.
  const companyPose = useMemo(
    () => requests.select.some((tag) => poseNeedsCompany(tag, overrides, permanence ?? undefined, relations)),
    [requests.select, overrides, permanence, relations]
  )
  const peopleKey = useMemo(() => {
    if (!basePool || !choices || missingRoles.length > 0) return ""
    const declared = isCast ? null : compositionOfIdentity(firstCandidates)
    // No scene to read the make-up from: the one the brief asks for, else the characters alone.
    if (inventedOnly) return peopleKeyOf(inventedOnlyPeople({ picked: brief.people, declared, cast: castPeopleMemo }))
    return peopleKeyOf(packComposition({ choices, cast: castPeopleMemo, isCast, subject, picked: brief.people, declared, companyPose }))
  }, [basePool, choices, missingRoles, isCast, castPeopleMemo, brief.people, firstCandidates, subject, companyPose, inventedOnly])
  const people = useMemo(() => fromPeopleKey(peopleKey), [peopleKey])

  // Every invented scene has the brief's poses, garments and places, so it counts as a scene that has them;
  // when the pack is short of real scenes, the model writes enough to fill it (`inventedMissing`, set below).
  const inventedRequired = useMemo(() => inventedSceneTags(requests, identity.never), [requests, identity.never])
  const [inventedMissing, setInventedMissing] = useState(0)
  const invented = useInventedScenes({
    enabled: inventedOn,
    posts: rated,
    contentRating: rating,
    people,
    identity: identity.identity,
    characters: named,
    fixed: identity.identity,
    never: identity.never,
    required: inventedRequired,
    // No real post: the invented scenes are the whole pool, so ask for twice the prompts (variety, and room for the pool's own filters).
    missing: inventedOnly ? Math.max(inventedMissing, promptCount * 2) : inventedMissing,
    enrichTags: enrichTagSlots,
  })
  const inventedPosts = invented.posts
  // The scene model's hints (use-scene-model-hints) read the pack as invented scenes do, at its most common rating.
  const hintConditions = useMemo<SceneConditions | null>(() => {
    // Nobody named: the model writes for no known character.
    if (SCENE_MODEL_BASE_URL === null || !people) return null
    const [main] = ratingPlan(rated.map((post) => post.rating), sceneRatingsFor(rating), 1)
    if (!main) return null
    return inventedSceneSpec({ rating: main, people, identity: identity.identity, characters: named, series: seriesOf(undefined, rated, named) }).conditions
  }, [people, named, rated, rating, identity.identity])
  const refreshInvented = invented.refresh
  // The source's own posts go first in a pack: invented scenes count as own, or a character with
  // many posts would never get one.
  const preferredPosts = useMemo(
    () => (inventedPosts.length > 0 && sourcePreferred.length > 0 ? [...sourcePreferred, ...inventedPosts.map((p) => p.id)] : sourcePreferred),
    [sourcePreferred, inventedPosts]
  )

  const pool = useMemo(() => {
    if (!basePool || !permanence) return null
    // Invented posts are new on every batch: they stay out of the source's cache.
    if (inventedPosts.length > 0 && people) {
      return buildScenePool([...rated, ...inventedPosts], { overrides, permanence, subject, cast: castPeopleMemo, tagKind: (tag) => tagKinds.get(tag), people, provider })
    }
    if (!people || peopleKey === peopleKeyOf(basePool.stats.composition)) return basePool
    return buildScenePool(rated, { overrides, permanence, subject, cast: castPeopleMemo, tagKind: (tag) => tagKinds.get(tag), people, provider, cache: poolCache })
  }, [basePool, permanence, people, peopleKey, rated, overrides, subject, castPeopleMemo, tagKinds, provider, poolCache, inventedPosts])

  const peopleLine = useMemo(
    () => peopleLineState({
      poses: requests.select,
      // In the scenes' spelling, as the engine asks it (poseSelection spells the pose first).
      needsCompany: (tag) => poseNeedsCompany(tag, overrides, permanence ?? undefined, relations),
      // Only the make-ups with room for the characters: "2 boys" is no option for one girl.
      compositions: choices?.fittingPoses ?? NO_POSES,
      current: people,
      picked: brief.people,
      available: available ?? undefined,
      // The pack uses one make-up: whenever the scenes have several, the line shows them.
      whenSeveral: true,
    }),
    [requests.select, overrides, permanence, relations, choices, people, brief.people, available]
  )
  // Several make-ups: the ones the brief marks with room for the characters, the first being `people`.
  const mixKey = JSON.stringify(axis ? [] : briefCompositions(coreBrief))
  const peopleSelected = useMemo<PackPeople[]>(() => {
    const marked = (JSON.parse(mixKey) as PackPeople[]).filter((p) => holdsCast(p, castPeopleMemo))
    return marked.length > 0 ? marked : people ? [people] : []
  }, [mixKey, castPeopleMemo, people])
  const peopleBlocked = choices?.blocked ?? NO_POSES

  // One character per prompt: each character's prompts come from the pool of their own composition,
  // as a pack of only them. The first character's is the pack's pool; the other gender gets its own.
  const turnIdentities = identity.turns
  const turnCharacters = useMemo(() => turnIdentities?.map((t) => t.members[0]?.character ?? "") ?? NO_NAMES, [turnIdentities])
  const otherPools = useMemo(() => {
    const out = new Map<"girl" | "boy", { pool: ScenePool; people: PackPeople | null }>()
    if (!turnIdentities || !permanence || waitingForLookup || rated.length === 0) return out
    for (const t of turnIdentities) {
      if (t.subject === subject || out.has(t.subject)) continue
      const ctx = { overrides, permanence, subject: t.subject, cast: t.cast, tagKind: (tag: string) => tagKinds.get(tag), provider, cache: poolCache }
      const base = buildScenePool(rated, { ...ctx, people: t.cast })
      const own = peopleChoices({ compositions: compositionsWithoutDonors(base, donorPosts), poses: poseCompositions(base, poseArgs), cast: t.cast, hasPoses: requests.select.length > 0 })
      const chosen = packComposition({ choices: own, cast: t.cast, isCast: false, subject: t.subject, picked: coreBrief.people, companyPose })
      const pool = chosen && peopleKeyOf(chosen) !== peopleKeyOf(base.stats.composition) ? buildScenePool(rated, { ...ctx, people: chosen }) : base
      out.set(t.subject, { pool, people: chosen })
    }
    return out
  }, [turnIdentities, permanence, waitingForLookup, rated, donorPosts, subject, overrides, tagKinds, provider, poolCache, poseArgs, requests.select.length, coreBrief.people, companyPose])
  /** A character's identity, pool and composition in a pack of one per prompt; null while their pool isn't built. */
  const turnOf = useCallback((character: string) => {
    const t = turnIdentities?.find((x) => x.members[0]?.character === character)
    if (!t) return null
    const own = t.subject === subject ? (pool ? { pool, people } : null) : otherPools.get(t.subject) ?? null
    return own ? { identity: t, pool: own.pool, people: own.people } : null
  }, [turnIdentities, subject, pool, people, otherPools])
  // The character's own posts among the preferred ones (posts that name them). Without own
  // searches the preferred posts are anyone's and stay as they are.
  const postCharacters = useMemo(() => {
    if (!turnIdentities) return null
    const out = new Map<number, Set<string>>()
    for (const post of posts) out.set(post.id, new Set((post.tag_string_character ?? "").split(/\s+/).map(normalizeTagForPack).filter(Boolean)))
    return out
  }, [turnIdentities, posts])
  const preferredFor = useCallback(
    (character: string, ids: readonly number[]): number[] =>
      postCharacters && preferredPosts.length > 0 ? ids.filter((id) => postCharacters.get(id)?.has(character)) : [...ids],
    [postCharacters, preferredPosts]
  )
  // The scenes that fit are some of the pool's scenes of the make-ups in use (with the poses, those
  // that have them all), less those left out and the donors'.
  const sceneEstimate = useMemo(
    () => (pool && missingRoles.length === 0
      ? estimateScenes({
          scenes: pool.scenes,
          allScenes: pool.allScenes,
          people,
          mix: peopleSelected,
          poses,
          hasPoses: requests.select.length > 0,
          removed: poseArgs.removedScenes,
          oneAxis: !!axis,
        })
      : null),
    [pool, people, axis, peopleSelected, missingRoles.length, requests.select.length, poses, poseArgs]
  )

  const outfitData = useCharacterOutfitData(namedKey, true)
  const firstOutfits = base ? outfitData.get(normalizeTagForPack(base)) ?? null : null
  const officialOutfits = useMemo(() => firstOutfits?.official.map((o) => o.name) ?? NO_NAMES, [firstOutfits])
  const usualOutfitKnown = !!firstOutfits
  // With their own outfit, a prompt made before a character's outfits are read would wear the scene's clothes.
  const outfitsLooked = (outfit.kind !== "usual" && outfit.kind !== "official") || named.every((n) => outfitData.has(normalizeTagForPack(n)))
  const characterOutfits = useMemo(() => {
    if (outfit.kind !== "usual" && outfit.kind !== "official") return undefined
    const map = new Map<string, string[]>()
    identity.blocks.forEach((block, i) => {
      const outfits = outfitData.get(block.character)
      if (!outfits) return
      const picked = i === 0 && outfit.kind === "official" ? chosenOutfit(outfits, outfit.name) : chosenOutfit(outfits, undefined)
      map.set(block.character, outfitTags(outfits, picked))
    })
    return map
  }, [outfit, identity.blocks, outfitData])

  // The library offers its styles in Wearing and lends outfits to the conditions: loaded with the pack.
  // Every style is offered (not the gallery's Random outfit choice), the adult ones only above Safe.
  const outfitLibrary = useOutfitLibrary(true)
  const libraryStyles = useMemo(() => packOutfitStyles(rating), [rating])
  // The outfits the pack's own posts wear, offered in Wearing as one more style.
  const fromPosts = useMemo(
    () => (basePool ? postsOutfits(basePool.allScenes ?? basePool.scenes, overrides) : []),
    [basePool, overrides]
  )
  const allowedStyles = useMemo<readonly string[]>(
    () => (fromPosts.length > 0 ? [...libraryStyles, POSTS_OUTFIT_STYLE] : libraryStyles),
    [libraryStyles, fromPosts]
  )
  const styleCounts = useMemo(() => {
    const out: Partial<Record<string, number>> = {}
    for (const o of outfitLibrary) if (libraryStyles.includes(o.style)) out[o.style] = (out[o.style] ?? 0) + 1
    if (fromPosts.length > 0) out[POSTS_OUTFIT_STYLE] = fromPosts.length
    return out
  }, [outfitLibrary, libraryStyles, fromPosts])
  // Every outfit allowed at the rating, whole or at the brief's detail when it asks for styles (packOutfitDetail).
  // The posts' outfits are whole either way: they are what the post shows.
  const libraries = useMemo<Readonly<Record<"simple" | "full", LibraryOutfit[]>>>(
    () => ({
      simple: [...packLibraryOutfits(outfitLibrary, libraryStyles, "simple"), ...fromPosts],
      full: [...packLibraryOutfits(outfitLibrary, libraryStyles, "full"), ...fromPosts],
    }),
    [outfitLibrary, libraryStyles, fromPosts]
  )
  const styleOutfits = useMemo(() => {
    const out: Partial<Record<string, LibraryOutfit[]>> = {}
    for (const o of libraries.simple) if (o.style) (out[o.style] ??= []).push(o)
    return out
  }, [libraries])
  const conditionLibrary = useMemo(() => pickedLibrary(libraries[packOutfitDetail(coreBrief)], coreBrief.outfitPicks), [libraries, coreBrief])
  const conditions = useMemo(() => briefConditions(coreBrief, overrides), [coreBrief, overrides])
  // Other names of the conditions: asked once, never waited for.
  const conditionsKey = conditions.map(normalizeTagForPack).sort().join("|")
  const [aliases, setAliases] = useState<{ key: string; names: Record<string, string[]> }>({ key: "", names: {} })
  useEffect(() => {
    if (!conditionsKey) return
    let active = true
    void loadConditionAliases(conditionsKey.split("|")).then((names) => { if (active) setAliases({ key: conditionsKey, names }) })
    return () => { active = false }
  }, [conditionsKey])
  const conditionAliases = useMemo(
    () => (aliases.key === conditionsKey ? aliases.names : knownAliases(conditions)),
    [aliases, conditionsKey, conditions]
  )
  // The forms of each condition the loaded scenes and the library offer, for the fit line before
  // generating: what condition-variety will count, at most.
  const supplyOf = useCallback((scenes: readonly Scene[] | null): ConditionSupply[] => {
    if (!scenes) return []
    const wearing = requests.wearing.filter((t) => conditions.includes(t))
    const where = requests.where.filter((t) => conditions.includes(t))
    const styles = (coreBrief.outfitStyles ?? []).filter((style) => allowedStyles.includes(style))
    // Outfits picked by hand in every style: few of them is the choice, not a shortage to warn about.
    const handPicked = styles.length > 0 && styles.every((style) => (coreBrief.outfitPicks?.[style]?.length ?? 0) > 0)
    // With the permanence lookup: conditions spelled as the scenes are, by the engine's rule.
    const base = { scenes, library: conditionLibrary, overrides, aliases: conditionAliases, permanence: permanence ?? undefined }
    return [
      ...(wearing.length > 0 || (styles.length > 0 && !handPicked) ? [conditionSupply({ ...base, role: "wearing", tags: wearing, styles })] : []),
      ...(where.length > 0 ? [conditionSupply({ ...base, role: "where", tags: where })] : []),
    ]
  }, [requests, conditions, coreBrief.outfitStyles, coreBrief.outfitPicks, allowedStyles, conditionLibrary, overrides, conditionAliases, permanence])
  const realSupply = useMemo(() => supplyOf(basePool ? basePool.allScenes ?? basePool.scenes : null), [basePool, supplyOf])
  // What the fit line counts: the invented scenes in the pool add their forms too.
  const supply = useMemo(() => {
    const inventedScenes = (pool?.allScenes ?? pool?.scenes ?? []).filter((scene) => scene.invented)
    if (!basePool || inventedScenes.length === 0) return realSupply
    return supplyOf([...(basePool.allScenes ?? basePool.scenes), ...inventedScenes])
  }, [basePool, pool, realSupply, supplyOf])

  const characterTags = useMemo(() => named.map(normalizeTagForPack), [named])
  // The characters a prompt names ("Include characters" puts their names in).
  const cleanFor = useCallback(
    (characters: readonly string[]) => sceneCleaner(characters, { cleanOptions, overrides, globalWeights, isGlobalWeightsEnabled }),
    [cleanOptions, overrides, globalWeights, isGlobalWeightsEnabled]
  )
  const clean = useMemo(() => cleanFor(characterTags), [cleanFor, characterTags])
  // Detailed settings for each prompt (brief-pack detailedSettings): the presets load unless the user keeps the scenes' backgrounds.
  const settingPresets = useDetailedBackgrounds(!brief.sceneBackgrounds)
  const envFor = useCallback(
    (forBrief: PackBrief, seed: number, count: number, baseScene: number | undefined, forPeople: PackPeople | null, preferred: readonly number[], cast: PackPeople, forClean: ScenePackArgs["clean"]) => {
      const prefs = sizePrefs()
      return {
        overrides,
        permanence: permanence ?? (() => "identity" as const),
        count,
        seed,
        people: forPeople,
        preferredPosts: preferred,
        outfit,
        characterOutfits,
        clean: forClean,
        resolution: (aspect: number) => resolutionForAspect(aspect, prefs),
        baseScene,
        conditions: briefConditions(forBrief, overrides),
        outfitStyles: (forBrief.outfitStyles ?? []).filter((style) => allowedStyles.includes(style)),
        donorPosts,
        outfitLibrary: [...pickedLibrary(libraries[packOutfitDetail(forBrief)], forBrief.outfitPicks)],
        conditionAliases,
        compositions: oneAxis(forBrief) ? [] : briefCompositions(forBrief).filter((p) => holdsCast(p, cast)),
        settingPresets,
        reinforce: reinforceTags,
      }
    },
    [overrides, permanence, outfit, characterOutfits, allowedStyles, donorPosts, libraries, conditionAliases, settingPresets, reinforceTags]
  )
  /** The engine's arguments; one character per prompt: those of a pack of only `character` (the first by default). */
  const argsFor = useCallback(
    (forBrief: PackBrief, seed: number, count: number, baseScene?: number, character?: string): ScenePackArgs => {
      if (turnIdentities) {
        const who = character ?? turnCharacters[0]
        const turn = turnOf(who)
        const solo = turnBriefs(forBrief).find((b) => normalizeTagForPack(b.who[0]?.tag ?? "") === who)
        if (turn && solo) {
          // Their own name only: the others aren't in their prompts.
          return briefPackArgs(solo, turn.identity, envFor(forBrief, seed, count, baseScene, turn.people, preferredFor(who, preferredPosts), turn.identity.cast, cleanFor([who])))
        }
      }
      return briefPackArgs(forBrief, identity, envFor(forBrief, seed, count, baseScene, people, preferredPosts, castPeopleMemo, clean))
    },
    [turnIdentities, turnCharacters, turnOf, preferredFor, envFor, identity, people, preferredPosts, castPeopleMemo, cleanFor, clean]
  )
  /** The pool a prompt for `character` comes from: the pack's for the first character's gender, else their own. */
  const poolFor = useCallback((character: string | undefined, packPool: ScenePool): ScenePool | null => {
    if (!turnIdentities || !character) return packPool
    const t = turnIdentities.find((x) => x.members[0]?.character === character)
    if (!t || t.subject === subject) return packPool
    return otherPools.get(t.subject)?.pool ?? null
  }, [turnIdentities, subject, otherPools])

  // A restored pack starts with its rows; its pool comes with the posts (below).
  const [result, setResult] = useState<BriefPackResult | null>(() => restoredArgs
    ? {
        prompts: restoredArgs.prompts,
        locked: restoredArgs.locked,
        shortBy: restoredArgs.shortBy,
        issues: restoredArgs.issues,
        count: restoredArgs.count,
        // The same objects as the pack's when the prompts were made from them: not out of date.
        brief: restoredArgs.brief ?? brief,
        outfit: restoredArgs.outfit ?? outfit,
        made: { ...restoredArgs.made, pool: NO_POOL, restored: true },
      }
    : null)
  // The posts are back, from the same source, and done loading: the pack is whole again.
  if (result?.made.restored && pool && sourceSettled && result.made.sourceKey === sourceKey) {
    const { restored: _done, ...made } = result.made
    void _done
    setResult({ ...result, made: { ...made, pool } })
  }
  const resultRef = useRef(result)
  useEffect(() => { resultRef.current = result }, [result])

  // A one-part pack with locked rows keeps repeating the scene those rows repeat.
  const keptBase = axis && result && result.locked.length > 0 ? result.made.baseScene : undefined
  const [candidateState, setCandidateState] = useState<{ pool: ScenePool; args: unknown; axis: string | null; list: SceneCandidate[] } | null>(null)
  const candidateArgs = useMemo(
    () => (pool && missingRoles.length === 0 ? argsFor(coreBrief, 1, 1, keptBase) : null),
    [pool, missingRoles, argsFor, coreBrief, keptBase]
  )
  // The run working out the scenes of the current pool and arguments: only its list is shown, and Generate pressed meanwhile waits for it.
  const candidateRunRef = useRef<CandidateRun | null>(null)
  useEffect(() => () => { candidateRunRef.current = null }, [pool, candidateArgs])
  const startCandidates = useCallback((forPool: ScenePool, forArgs: ScenePackArgs, control: AsyncControl): CandidateRun => {
    const run: CandidateRun = { pool: forPool, args: forArgs, list: candidatesOf(forPool, forArgs, control) }
    candidateRunRef.current = run
    void run.list.then((list) => {
      if (list && candidateRunRef.current === run) setCandidateState({ pool: forPool, args: forArgs, axis: forArgs.changes ?? null, list })
    })
    return run
  }, [])
  // While the source is still bringing the pages the pool needs, they wait (`deferCandidates`).
  // Any newer pool or arguments cancel the run on its way.
  useEffect(() => {
    if (!pool || !candidateArgs || deferCandidates) return
    let active = true
    const timer = setTimeout(() => {
      if (active) startCandidates(pool, candidateArgs, { pause: yieldToPage, cancelled: () => !active })
    }, CANDIDATES_DELAY_MS)
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [pool, candidateArgs, deferCandidates, startCandidates])
  const candidatesPending = !!pool && !!candidateArgs && (candidateState?.pool !== pool || candidateState?.args !== candidateArgs)
  // How many scenes the real posts leave the pack short of, for the model to write. Read from the last scenes worked out:
  // their real ones don't change when invented scenes join, so the number holds still once they arrive.
  if (!inventedOn) {
    if (inventedMissing !== 0) setInventedMissing(0)
  } else if (candidateState && (candidateState.axis ?? null) === (axis ?? null)) {
    const missingNow = scenesMissing({
      count: promptCount,
      candidates: candidateState.list,
      leftOut: new Set(axis ? brief.leftOutVariants ?? [] : brief.leftOut),
      poses: requests.select.length > 0 && !axis,
      conditions: realSupply,
    })
    if (missingNow !== inventedMissing) setInventedMissing(missingNow)
  }

  // A pack is a function of (brief, source, seed, locked rows, re-rolls): Generate draws a seed; a
  // correction remakes the free rows with the same seed, pool and scene order; a re-roll is replayed
  // with its own seed. Each operation has an id, only the newest is applied, and each clears its
  // own indicator in `finally`.
  const [op, setOp] = useState<{ id: number; kind: "generate" | "correct" } | null>(null)
  // The scenes used by the runs of one brief (another set each time; see generate).
  const rotationRef = useRef<{ brief: PackBrief; used: number[] } | null>(null)
  const opRef = useRef(0)
  const startOp = useCallback((kind: "generate" | "correct") => {
    const id = ++opRef.current
    setOp({ id, kind })
    return id
  }, [])
  // Only the operation that still owns the indicator clears it: one that replaced it keeps it.
  const endOp = useCallback((id: number) => setOp((cur) => opAfterEnd(cur, id)), [])

  /**
   * A run of `made`: the engine once, or with one character per prompt, once per character
   * (generateTurnsAsync), each with their share of `made.turns`, the run's scene choices and their own pool.
   */
  const runPack = useCallback(async (forBrief: PackBrief, made: PackMade, ctl: ReturnType<typeof sceneRunControl>) => {
    // The engine works on the bare tags; the brief's weights go on the finished prompts, over the global ones.
    const weigh = <R extends { prompts: PackPrompt[] }>(out: R | null): R | null =>
      out && forBrief.weights ? { ...out, prompts: out.prompts.map((p) => weighPrompt(p, forBrief)) } : out
    if (!made.turns) {
      const args = withRunScenes(argsFor(forBrief, made.seed, made.genCount, made.baseScene), made, made.preferredPosts)
      return weigh(await generateScenePackAsync(made.pool, args, ctl))
    }
    return weigh(await generateTurnsAsync(made.turns, (character) => {
      const from = poolFor(character, made.pool)
      if (!from) return null
      const args = argsFor(forBrief, made.seed, made.genCount, made.baseScene, character)
      return { character, pool: from, args: withRunScenes(args, made, preferredFor(character, made.preferredPosts)) }
    }, ctl))
  }, [poolFor, argsFor, preferredFor])

  /** The character a row is for, one per prompt: its own while still in Who, else whoever has fewest rows. */
  const rowCharacter = useCallback((rows: readonly PackPrompt[], index: number): string | undefined => {
    if (!turnIdentities) return undefined
    const own = rows[index]?.character
    if (own && turnCharacters.includes(own)) return own
    return assignTurns([index], turnCharacters, rows.filter((_, i) => i !== index).map((p) => p.character))[0]
  }, [turnIdentities, turnCharacters])

  /** Another scene for row `index` with `seed`, still the row's character's; null when none is left. */
  const rerollRow = useCallback((rows: readonly PackPrompt[], index: number, seed: number, made: PackMade, forBrief: PackBrief) => {
    const character = rowCharacter(rows, index)
    const from = poolFor(character, made.pool)
    const fresh = from ? rerollScenePrompt(from, rows, index, argsFor(forBrief, seed, made.genCount, made.baseScene, character)) : null
    const weighed = fresh && weighPrompt(fresh, forBrief)
    return weighed && character ? { ...weighed, character } : weighed
  }, [argsFor, rowCharacter, poolFor])

  /** Replays the re-rolls on fresh rows: each on the row its slot went to, if that row is still free. */
  const replayRerolls = useCallback((rows: PackPrompt[], locked: ReadonlySet<number>, slots: readonly number[], made: PackMade, forBrief: PackBrief) => {
    let out = rows
    const kept: PackMade["rerolls"][number][] = []
    for (const r of made.rerolls) {
      const index = r.slot !== undefined ? slots[r.slot] : r.index
      if (index === undefined || index >= out.length || locked.has(index)) continue
      const replacement = rerollRow(out, index, r.seed, made, forBrief)
      if (!replacement) continue
      out = out.map((p, i) => (i === index ? replacement : p))
      kept.push({ ...r, index })
    }
    return { rows: out, rerolls: kept }
  }, [rerollRow])

  // The first candidate of a one-part pack is the scene that repeats: the one Generate repeats.
  // Only from the list made for this pool, part and arguments (not one still being replaced).
  const fixedBase = axis && candidateState?.pool === pool && candidateState.axis === axis && candidateState.args === candidateArgs &&
    candidateState.list[0]?.axisRole === "base" ? candidateState.list[0].postId : undefined

  const generate = useCallback(() => {
    if (!pool || missingRoles.length > 0) return
    const id = startOp("generate")
    // The next pack gets new invented scenes; this one uses those already in the pool.
    if (inventedOn) refreshInvented()
    // Locked rows stay in their place, every other row is new, and none is made from a locked row's scene.
    const before = resultRef.current
    const previous = before?.prompts ?? []
    const locked = new Set((before?.locked ?? []).filter((i) => i < previous.length))
    const layout = generateLayout(locked, promptCount)
    const slots = layout.slots
    // A one-part pack repeats one scene: what a row holds of its own is its donor.
    const ownScene = (p: PackPrompt | undefined): number[] => {
      const scene = p?.scene
      if (!scene) return []
      const own = axis ? scene.donors?.find((d) => d !== scene.postId) : scene.postId
      return own !== undefined ? [own] : []
    }
    const lockedScenes = Array.from(locked).flatMap((i) => ownScene(previous[i]))
    // Generate again draws another set: for the same brief, the scenes the last runs used stay
    // aside while the rest are enough, then the cycle starts again. The source's own posts still
    // go first; in a one-part pack the variants turn, never the scene that repeats.
    let listed = candidateState?.pool === pool && (candidateState.axis ?? null) === (axis ?? null) ? candidateState.list : null
    // Pressed while the scenes that fit are being worked out for this very pack: it waits for them.
    const running = candidateRunRef.current
    const coming = !deferCandidates && candidateState?.args !== candidateArgs && running?.pool === pool && running.args === candidateArgs ? running : null
    const startedWith = { brief, count: promptCount, outfit }
    void (async () => {
      const ctl = sceneRunControl(() => opRef.current !== id)
      let repeats = fixedBase
      try {
        if (coming) {
          // Cancelled by a newer edit: this pack is still the one that was asked for.
          const list = (await coming.list) ?? (await candidatesOf(coming.pool, coming.args, ctl))
          if (ctl.cancelled()) return
          listed = list ?? listed
          if (axis && list?.[0]?.axisRole === "base") repeats = list[0].postId
        } else if (!listed && deferCandidates && candidateArgs) {
          // Generate while pages are still coming: the scenes that fit, held for the batch, are worked
          // out now, so the pack is the one these posts make.
          listed = await startCandidates(pool, candidateArgs, ctl).list
          if (ctl.cancelled()) return
        }
        const leftOutIds = new Set(leftOutPosts(brief))
        const lockedSet = new Set(lockedScenes)
        const available = (listed ? (axis ? listed.slice(1) : listed).map((c) => c.postId) : pool.scenes.map((sc) => sc.postId))
          .filter((pid) => !leftOutIds.has(pid) && !lockedSet.has(pid))
        const cycle = rotationRef.current?.brief === brief ? rotationRef.current.used : []
        const turn = rotationPlan({ available, used: cycle, needed: slots.length, own: preferredPosts })
        const made: PackMade = {
          pool,
          seed: Math.floor(Math.random() * 1e9),
          genCount: slots.length,
          preferredPosts: turn.preferred,
          lockedScenes,
          skipScenes: turn.exclude,
          slots,
          // With locked rows, the scene they repeat is the pack's; otherwise the brief's pick or the first candidate.
          baseScene: axis ? (locked.size > 0 ? before?.made.baseScene : undefined) ?? brief.baseScene ?? repeats : undefined,
          rerolls: [],
          sourceKey,
          // One character per prompt: whose each new row is, evenly with the locked rows counted in.
          ...(turnIdentities ? { turns: assignTurns(slots, turnCharacters, Array.from(locked).map((i) => previous[i]?.character)) } : {}),
        }
        const out = await runPack(brief, made, ctl)
        if (opRef.current !== id || !out) return
        rotationRef.current = { brief, used: rotationAfter(turn, cycle, out.prompts.flatMap((p) => ownScene(p))) }
        // Applied on the pack as it is now: a row locked meanwhile keeps its prompt.
        setResult((prev) => {
          const now = new Set(prev?.locked ?? [])
          const placed = placeGenerated(prev?.prompts ?? previous, layout, out.prompts, now)
          return {
            prompts: placed.rows,
            locked: placed.locked,
            shortBy: Math.max(0, promptCount - placed.rows.length),
            issues: withKept(out.issues, placed.rows.length - out.prompts.length),
            made: { ...made, slots: placed.slots, baseScene: axis ? made.baseScene ?? out.prompts[0]?.scene?.postId : undefined },
            ...startedWith,
          }
        })
      } catch (err) {
        console.error("Scene pack generation failed:", err)
      } finally {
        endOp(id)
      }
    })()
  }, [pool, missingRoles, startOp, endOp, promptCount, axis, preferredPosts, brief, fixedBase, sourceKey, outfit, runPack, candidateState, deferCandidates, candidateArgs, startCandidates, turnIdentities, turnCharacters, inventedOn, refreshInvented])

  /**
   * Same seed, same pool (unless the brief asks for other people), same scene order. Rows that are
   * locked, or that no slot remakes, stay. Says what happened, so the caller always closes its notice.
   */
  const recompose = useCallback(async (): Promise<RecomposeOutcome> => {
    const before = resultRef.current
    if (!before || !pool || missingRoles.length > 0 || before.made.restored || before.made.sourceKey !== sourceKey) return { status: "skipped" }
    const id = startOp("correct")
    const samePeople = peopleKeyOf(before.made.pool.stats.composition) === peopleKeyOf(pool.stats.composition)
    const kept = samePeople ? before.made : { ...before.made, pool }
    // One character per prompt: the same characters for the same rows while they are all still in Who.
    const turnsKept = !!kept.turns && kept.turns.every((c) => turnCharacters.includes(c))
    const others = before.prompts.filter((_, i) => !kept.slots.includes(i)).map((p) => p.character)
    const made: PackMade = !turnIdentities
      ? (kept.turns ? { ...kept, turns: undefined } : kept)
      : turnsKept ? kept : { ...kept, turns: assignTurns(kept.slots, turnCharacters, others) }
    try {
      const out = await runPack(brief, made, sceneRunControl(() => opRef.current !== id))
      if (opRef.current !== id || !out) return { status: "superseded" }
      // On the pack as it is now (locks changed meanwhile count).
      const now = resultRef.current ?? before
      const locked = new Set(now.locked)
      const placed = placeRows(now.prompts, locked, made.slots, out.prompts)
      const replayed = replayRerolls(placed.rows, new Set(placed.locked), placed.slots, made, brief)
      // A row whose text didn't change keeps its object: it doesn't redraw or convert again.
      const prompts = replayed.rows.map((p, i) => (now.prompts[i]?.prompt === p.prompt ? now.prompts[i] : p))
      const after: BriefPackResult = {
        prompts,
        locked: placed.locked,
        shortBy: Math.max(0, now.count - prompts.length),
        issues: withKept(out.issues, prompts.length - out.prompts.length),
        made: { ...made, slots: placed.slots, rerolls: replayed.rerolls },
        brief,
        count: now.count,
        outfit,
      }
      resultRef.current = after
      setResult(after)
      return { status: "done", before: now, after }
    } catch (err) {
      console.error("Remaking the pack failed:", err)
      return { status: "failed" }
    } finally {
      endOp(id)
    }
  }, [pool, missingRoles, sourceKey, startOp, endOp, brief, outfit, runPack, replayRerolls, turnIdentities, turnCharacters])

  /** Cancels a run on its way. */
  const restore = useCallback((snapshot: BriefPackResult | null) => {
    opRef.current++
    setOp(null)
    setResult(snapshot)
  }, [])

  // Locking works at any time: a run that lands later reads the locks it finds then.
  const toggleLock = useCallback((index: number) => {
    setResult((prev) => {
      if (!prev || index < 0 || index >= prev.prompts.length) return prev
      const locked = prev.locked.includes(index) ? prev.locked.filter((i) => i !== index) : [...prev.locked, index].sort((a, b) => a - b)
      return { ...prev, locked }
    })
  }, [])

  // A re-roll follows the brief as it is now, never touches a locked row, and waits for no
  // run (the interface offers it only when none is running and the source is the pack's).
  const reroll = useCallback((index: number): boolean => {
    const now = resultRef.current
    if (!now || op || index < 0 || index >= now.prompts.length || now.locked.includes(index)) return false
    if (now.made.sourceKey !== sourceKey || now.made.restored) return false
    const seed = Math.floor(Math.random() * 1e9)
    const replacement = rerollRow(now.prompts, index, seed, now.made, brief)
    if (!replacement) return false
    const slot = now.made.slots.indexOf(index)
    setResult((prev) => (prev ? {
      ...prev,
      prompts: prev.prompts.map((p, i) => (i === index ? replacement : p)),
      made: {
        ...prev.made,
        rerolls: [...prev.made.rerolls.filter((r) => r.index !== index), { index, seed, ...(slot >= 0 ? { slot } : {}) }],
      },
    } : prev))
    return true
  }, [op, sourceKey, brief, rerollRow])

  const naturalSourceOf = useCallback(
    (prompt: PackPrompt) => packNaturalSource(prompt, {
      provider,
      // One character per prompt: the prompt's own.
      character: prompt.character ?? characterTags[0] ?? null,
      characters: prompt.character ? [prompt.character] : characterTags,
      contentRating: rating,
    }),
    [provider, characterTags, rating]
  )

  const inventedStatus = invented.status
  const inventedInPool = pool?.stats.invented ?? 0
  const inventedState = useMemo(
    () => ({ available: SCENE_MODEL_BASE_URL !== null, status: inventedStatus, inPool: inventedInPool, only: inventedOnly }),
    [inventedStatus, inventedInPool, inventedOnly]
  )

  return useMemo(() => ({
    plan,
    looks,
    identity,
    replacedLook,
    othersTag,
    conditionSupply: supply,
    styleCounts,
    styleOutfits,
    allowedStyles,
    officialOutfits,
    usualOutfitKnown,
    ready: !!permanence,
    permanence,
    loadFailed: loadFailed && !permanence,
    retryLoad,
    pool,
    poses,
    people,
    available,
    peopleLine,
    peopleSelected,
    peopleBlocked,
    // Another part (or none) than the one asked for is another list. Nothing when there is nothing
    // to work them out from (roles missing, no pool).
    candidates: pool && candidateArgs && candidateState && candidateState.axis === (axis ?? null) ? candidateState.list : null,
    candidatesPending,
    result,
    isGenerating: op?.kind === "generate",
    isCorrecting: op?.kind === "correct",
    busy: !!op,
    sourceChanged: !!result && result.made.sourceKey !== sourceKey,
    poolPending: !!result?.made.restored,
    sceneEstimate,
    poolBehind,
    generate,
    recompose,
    restore,
    toggleLock,
    reroll,
    naturalSourceOf,
    looksReady: looksReady && outfitsLooked,
    invented: inventedState,
    hintConditions,
  }), [
    plan, looks, identity, replacedLook, othersTag, supply, styleCounts, styleOutfits, allowedStyles, officialOutfits, usualOutfitKnown, permanence, loadFailed, retryLoad, pool, poses, people, available, peopleLine, peopleSelected, peopleBlocked, candidateState, axis, candidateArgs,
    candidatesPending, result, op, sourceKey, sceneEstimate, poolBehind, generate, recompose, restore, toggleLock, reroll, naturalSourceOf, looksReady, outfitsLooked, inventedState,
    hintConditions,
  ])
}
