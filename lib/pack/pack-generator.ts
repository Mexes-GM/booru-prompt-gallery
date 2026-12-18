/** Pure, framework-free core for the Image Pack Builder: axis values extracted from booru posts, and prompt generation (axes to N distinct prompts). */
import { BooruPost } from "../booru/types"
import { TagCategory, classifyTag, classifyTags } from "../tag-classifier"
import { ExclusionSet, excludes, loadedTagRelations, needsCompany, requiredBy, type RelationRating, type TagRelations } from "../tag-relations"
import { ConflictChecker, resolveTagConflicts } from "../tag-conflicts"
import { conflictsWithBackground } from "./background-coherence"
import { applyWeights } from "../weight-utils"
import { normalize, buildPostMetaTagSet, isMetaTag } from "../cleanPrompt"
import {
  PACK_AXES,
  SLOT_CONSTRAINTS,
  SLOT_GROUP_CONSTRAINTS,
  getTagSlotFromOverrides,
  slotsOf,
  type PackAxis,
} from "../tag-taxonomy"
import { splitTags, splitCommaSeparatedTags, joinTags } from "../utils/tag-utils"

export type AxisTagMode = 'individual' | 'bundle'

export const MAX_MIN_TAGS_SLIDER = 30

export const MAX_MIN_PACKS_SLIDER = 10

/** Hard ceiling on prompts one generation can emit (slider max, promptCount clamp). */
export const MAX_PACK_PROMPTS = 100

/** Over-generate ceiling (use-pack-mode.ts regenerate): raw candidates go up to `promptCount * 3` so dedupe and cleaning can reject some and still reach it; never user-facing. */
export const MAX_PACK_OVERGENERATE = MAX_PACK_PROMPTS * 3

export { PACK_AXES }

/** Below this many sampled values, top up an axis pool with curated fallbacks. */
const SPARSE_POOL_THRESHOLD = 5
const MAX_FALLBACK_VALUES = 20

/** Merges sampled values with curated fallbacks when the pool is sparse: sampled come first, fallbacks fill up to MAX_FALLBACK_VALUES without duplicates. */
export function withAxisFallback(sampled: string[], fallback: string[] | undefined): string[] {
  if (sampled.length >= SPARSE_POOL_THRESHOLD || !fallback || fallback.length === 0) {
    return sampled
  }
  const seen = new Set(sampled)
  const extra: string[] = []
  for (const value of fallback) {
    if (seen.has(value)) continue
    seen.add(value)
    extra.push(value)
    if (extra.length >= MAX_FALLBACK_VALUES) break
  }
  return [...sampled, ...extra]
}

/** Normalize a raw booru tag to display form: lowercase, spaces, trimmed. */
export function normalizeTagForPack(tag: string): string {
  return tag.toLowerCase().replace(/_/g, " ").trim()
}

function normalizedTagList(tagString: string | undefined): string[] {
  if (!tagString) return []
  return splitTags(tagString).map(normalizeTagForPack).filter(Boolean)
}

/** Classifies a post's tags (character + general, meta-filtered) into category buckets. Character tags land in `appearance`; copyright and artist tags are dropped (an unknown name could land in any axis). */
export function classifyPostForPack(
  post: BooruPost,
  tagOverrides: Record<string, string> = {}
): Record<TagCategory, string[]> {
  const charTags = normalizedTagList(post.tag_string_character)
  // tag_string_meta covers Danbooru's meta category; isMetaTag's curated set covers what Danbooru files as general (signature, watermark...).
  const postMetaTags = buildPostMetaTagSet(post.tag_string_meta)
  const nameTags = new Set([
    ...normalizedTagList(post.tag_string_copyright),
    ...normalizedTagList(post.tag_string_artist),
  ])
  const generalTags = normalizedTagList(post.tag_string).filter(
    (t) => !isMetaTag(t, postMetaTags) && !nameTags.has(t)
  )
  const allTags = Array.from(new Set([...charTags, ...generalTags]))
  return classifyTags(allTags, tagOverrides, charTags)
}

/** Filters an `appearance` list down to `characterTags[0]`, keeping non-character tags: classifyPostForPack folds every character tag into `appearance`, so a multi-character base post would lock all those names into every prompt. `characterTags` must be the list it used. No-op with 0 or 1. */
export function filterAppearanceForPrimaryCharacter(
  appearanceTags: string[],
  characterTags: string[]
): string[] {
  if (characterTags.length <= 1) return appearanceTags
  const primary = characterTags[0]
  const others = new Set(characterTags.slice(1))
  return appearanceTags.filter((tag) => tag === primary || !others.has(tag))
}

/** Candidate values for one axis from the loaded posts, ranked by frequency (ties keep first-seen order), deduped, capped at `limit`. The cap is high on purpose: more posts give more variety. */
export function extractAxisValues(
  posts: BooruPost[],
  category: TagCategory,
  tagOverrides: Record<string, string> = {},
  limit = 200
): string[] {
  return extractAxisValuesWithCounts(posts, category, tagOverrides, limit).map((v) => v.value)
}

function rankAxisCounts(
  counts: Map<string, number>,
  firstSeen: Map<string, number>,
  limit: number,
  aspectLogs?: Map<string, number[]>
): Array<{ value: string; count: number; aspect?: number }> {
  return Array.from(counts.keys())
    .sort((a, b) => {
      const diff = (counts.get(b) ?? 0) - (counts.get(a) ?? 0)
      if (diff !== 0) return diff
      return (firstSeen.get(a) ?? 0) - (firstSeen.get(b) ?? 0)
    })
    .slice(0, limit)
    .map((value) => {
      const logs = aspectLogs?.get(value)
      return logs && logs.length > 0
        ? { value, count: counts.get(value) ?? 0, aspect: medianAspect(logs) }
        : { value, count: counts.get(value) ?? 0 }
    })
}

export function postAspectLog(post: BooruPost): number | null {
  return post.width && post.height && post.width > 0 && post.height > 0
    ? Math.log(post.width / post.height)
    : null
}

export function medianAspect(logs: number[]): number {
  const sorted = [...logs].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  const median = sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
  return Math.exp(median)
}

function pushAspect(target: Map<string, number[]>, value: string, log: number | null) {
  if (log === null) return
  const list = target.get(value)
  if (list) list.push(log)
  else target.set(value, [log])
}

type AxisCount = { value: string; count: number; aspect?: number }

/** Counts, per category, the keys `keysOf` gives each post's tags (classifying each post once); `withAspects` adds each value's median width / height. */
function tallyAxes(
  posts: BooruPost[],
  categories: readonly TagCategory[],
  tagOverrides: Record<string, string>,
  limit: number,
  keysOf: (tags: string[]) => Iterable<string>,
  withAspects: boolean
): Partial<Record<TagCategory, AxisCount[]>> {
  const tallies = new Map(categories.map((cat) => [cat, { counts: new Map<string, number>(), firstSeen: new Map<string, number>(), aspects: new Map<string, number[]>() }]))

  for (const post of posts) {
    const classified = classifyPostForPack(post, tagOverrides)
    const aspectLog = postAspectLog(post)
    for (const cat of categories) {
      const { counts, firstSeen, aspects } = tallies.get(cat)!
      for (const key of keysOf(classified[cat] ?? [])) {
        counts.set(key, (counts.get(key) ?? 0) + 1)
        pushAspect(aspects, key, aspectLog)
        if (!firstSeen.has(key)) firstSeen.set(key, firstSeen.size)
      }
    }
  }

  const result: Partial<Record<TagCategory, AxisCount[]>> = {}
  for (const cat of categories) {
    const { counts, firstSeen, aspects } = tallies.get(cat)!
    result[cat] = rankAxisCounts(counts, firstSeen, limit, withAspects ? aspects : undefined)
  }
  return result
}

/** Each tag once per post, so one post can't inflate a tag's frequency. */
const uniqueTags = (tags: string[]): Iterable<string> => new Set(tags)

function bundleKeys(tags: string[]): string[] {
  const key = canonicalizeBundleTags(tags)
  return key ? [key] : []
}

export function extractAxisValuesWithCounts(
  posts: BooruPost[],
  category: TagCategory,
  tagOverrides: Record<string, string> = {},
  limit = 200
): Array<{ value: string; count: number }> {
  return tallyAxes(posts, [category], tagOverrides, limit, uniqueTags, false)[category]!
}

export function extractAllAxisValuesWithCounts(
  posts: BooruPost[],
  categories: readonly TagCategory[],
  tagOverrides: Record<string, string> = {},
  limit = 200
): Partial<Record<TagCategory, AxisCount[]>> {
  return tallyAxes(posts, categories, tagOverrides, limit, uniqueTags, true)
}

export function canonicalizeBundleTags(tags: string[]): string {
  const normalized = Array.from(new Set(tags.map(normalizeTagForPack).filter(Boolean)))
  normalized.sort()
  return normalized.join(", ")
}

export function extractAxisBundlesWithCounts(
  posts: BooruPost[],
  category: TagCategory,
  tagOverrides: Record<string, string> = {},
  limit = 200
): Array<{ value: string; count: number }> {
  return tallyAxes(posts, [category], tagOverrides, limit, bundleKeys, false)[category]!
}

export function extractAllAxisBundlesWithCounts(
  posts: BooruPost[],
  categories: readonly TagCategory[],
  tagOverrides: Record<string, string> = {},
  limit = 200
): Partial<Record<TagCategory, AxisCount[]>> {
  return tallyAxes(posts, categories, tagOverrides, limit, bundleKeys, true)
}

export function createSeededRng(seed: number): () => number {
  let a = seed >>> 0
  return function () {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function shuffle<T>(arr: T[], rng: () => number): T[] {
  const out = arr.slice()
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

function cartesian<T>(lists: T[][]): T[][] {
  return lists.reduce<T[][]>(
    (acc, list) => {
      const next: T[][] = []
      for (const combo of acc) {
        for (const value of list) next.push([...combo, value])
      }
      return next
    },
    [[]]
  )
}

/** All k-combinations of `values`: k <= 0 gives one empty combination, k >= n the whole pool. */
function combinations<T>(values: T[], k: number): T[][] {
  if (k <= 0) return [[]]
  if (k >= values.length) return [values.slice()]
  const result: T[][] = []
  const combo: T[] = []
  const build = (start: number) => {
    if (combo.length === k) {
      result.push(combo.slice())
      return
    }
    for (let i = start; i < values.length; i++) {
      combo.push(values[i])
      build(i + 1)
      combo.pop()
    }
  }
  build(0)
  return result
}

/** Largest combination space enumerated exhaustively; above it, sample randomly (bounds memory and time). */
const ENUMERATE_THRESHOLD = 5000

/** C(n, k) without building the combinations, saturating at `cap + 1`, so the caller can pick enumerate vs sample without an OOM (C(40, 20) ≈ 1.4e11). */
function combinationCount(n: number, k: number, cap = Number.MAX_SAFE_INTEGER): number {
  if (k <= 0 || k >= n) return 1
  const kk = Math.min(k, n - k)
  let result = 1
  for (let i = 0; i < kk; i++) {
    result = (result * (n - i)) / (i + 1)
    if (result > cap) return cap + 1
  }
  return Math.round(result)
}

/** Picks `k` distinct values uniformly without enumerating C(n, k) (partial Fisher-Yates); same edge cases as `combinations`. */
function sampleCombination<T>(values: T[], k: number, rng: () => number): T[] {
  if (k <= 0) return []
  if (k >= values.length) return values.slice()
  const pool = values.slice()
  for (let i = 0; i < k; i++) {
    const j = i + Math.floor(rng() * (pool.length - i))
    ;[pool[i], pool[j]] = [pool[j], pool[i]]
  }
  return pool.slice(0, k)
}

/** Temperature on positive weights: `w^(1/T)`; T=1 is a no-op, T > 1 flattens toward uniform, T < 1 sharpens. Non-finite or non-positive weights count as 1 so one bad input can't zero or NaN the distribution. */
function applyTemperature(weights: number[], temperature: number): number[] {
  if (!Number.isFinite(temperature) || temperature <= 0 || temperature === 1) {
    return weights.map((w) => (Number.isFinite(w) && w > 0 ? w : 1))
  }
  const exponent = 1 / temperature
  return weights.map((w) => {
    const safe = Number.isFinite(w) && w > 0 ? w : 1
    return Math.pow(safe, exponent)
  })
}

/** Picks `k` distinct values without replacement, biased by `weights`, without enumerating C(n, k): Efraimidis-Spirakis (key `rng()^(1/weight)`, take the k largest); uniform when weights are absent or all non-positive. */
function sampleWeightedCombination<T>(
  values: T[],
  k: number,
  weights: number[] | undefined,
  rng: () => number
): T[] {
  if (k <= 0) return []
  if (k >= values.length) return values.slice()
  if (!weights || weights.length !== values.length || weights.every((w) => !(w > 0))) {
    return sampleCombination(values, k, rng)
  }

  const keyed = values.map((value, i) => {
    const w = Number.isFinite(weights[i]) && weights[i] > 0 ? weights[i] : 1e-9
    // rng() is in [0, 1): clamp away from exactly 0.
    const u = Math.max(rng(), Number.EPSILON)
    const key = Math.pow(u, 1 / w)
    return { value, key }
  })
  keyed.sort((a, b) => b.key - a.key)
  return keyed.slice(0, k).map((entry) => entry.value)
}

interface GeneratePackPromptsArgs {
  lockedTags: string[]
  axes: Partial<Record<TagCategory, string[]>>
  count: number
  axisMinCounts?: Partial<Record<TagCategory, number>>
  axisWeights?: Partial<Record<TagCategory, Record<string, number>>>
  /** Temperature on axisWeights (`weight^(1/temperature)`): 1 as-is, > 1 flatter, < 1 sharper. No effect without axisWeights. */
  weightTemperature?: number
  globalWeights?: Record<string, number>
  isGlobalWeightsEnabled?: boolean
  rng?: () => number
  maxPrompts?: number
  tagOverrides?: Record<string, string>
  /** Every prompt must contain a tag passing this test (e.g. explicit for an Explicit source): otherwise a pick is swapped for a passing value of the same axis (pose first), or the selection is dropped. Ignored when the base already passes or no axis has one. */
  requiredTag?: (tag: string) => boolean
  /** Values with a tag passing this test are never sampled (a bundle is dropped whole, see withoutForbiddenTags). The base (`lockedTags`) is left alone. */
  forbiddenTag?: (tag: string) => boolean
  /** Measured tag relations (lib/tag-relations.ts), default the loaded ones: each axis draws only values that don't contradict the base or earlier draws, and a value that requires a tag brings it. Without them the conflict resolver cleans up after. */
  relations?: TagRelations | null
  rating?: RelationRating | null
  offCategories?: readonly TagCategory[]
  userExcluded?: (tag: string) => boolean
  budgetMs?: number
}

/** Work budget of one generatePackPrompts call: a pathological setup returns what it has instead of freezing the page. */
const DEFAULT_GENERATION_BUDGET_MS = 4000
const MAX_CANDIDATES_PER_PICK = 60

interface Compatibility {
  relations: TagRelations
  context: { people: number; rating?: RelationRating | null }
  /** The base says the picture is of one person alone ("solo"): tags that need company aren't drawn. */
  onePerson: boolean
  off: ReadonlySet<TagCategory>
  userExcluded: (tag: string) => boolean
  overrides?: Record<string, string>
}

const tagsOfValue = (value: string): string[] =>
  (value.includes(",") ? splitCommaSeparatedTags(value) : [value]).map(normalizeTagForPack).filter(Boolean)

const PEOPLE_RE = /^(\d+)\+?(girl|boy|other)s?$/
function peopleIn(tags: readonly string[]): number {
  let n = 0
  for (const tag of tags) {
    const m = PEOPLE_RE.exec(tag.replace(/ /g, ""))
    if (m) n += Number(m[1])
    else if (/^multiple (girls|boys|others)$/.test(tag)) n += 2
  }
  return n
}

/** True when a tag of `tags` and one of `chosen` (almost) never meet. */
function clashes(c: Compatibility, tags: readonly string[], chosen: readonly string[]): boolean {
  return tags.some((tag) => chosen.some((other) => excludes(c.relations, other, tag, c.context)))
}

function exclusionsOf(c: Compatibility, tags: readonly string[]): ExclusionSet {
  const set = new ExclusionSet(c.relations, c.context)
  tags.forEach((tag) => set.add(tag))
  return set
}

/** "pleated skirt" names a skirt: a requirement counts as met when a tag ends with it. */
const names = (present: readonly string[], tag: string) => present.some((p) => p === tag || p.endsWith(` ${tag}`))

/** Tags `tags` require that `present` lacks, to add with them; null when one can't be added (category Off, user-excluded, contradicts what's there, or slot full). A full set's requirements come with no slot limit (`slotLimits` false). */
function requirements(c: Compatibility, tags: readonly string[], present: readonly string[], slotLimits = true): string[] | null {
  const added: string[] = []
  for (const tag of tags) {
    for (const needed of requiredBy(c.relations, tag)) {
      if (names(present, needed) || names(tags, needed) || added.includes(needed)) continue
      if (c.userExcluded(needed) || c.off.has(classifyTag(needed, c.overrides))) return null
      const around = [...present, ...tags, ...added]
      if (clashes(c, [needed], around) || (slotLimits && !checkSlotConstraints(needed, around, c.overrides))) return null
      added.push(needed)
    }
  }
  return added
}

function weightedOrder<T>(values: T[], weights: number[] | undefined, rng: () => number): T[] {
  const usable = !!weights && weights.length === values.length && weights.some((w) => w > 0)
  return values
    .map((value, i) => {
      const w = usable && Number.isFinite(weights![i]) && weights![i] > 0 ? weights![i] : usable ? 1e-9 : 1
      return { value, key: Math.pow(Math.max(rng(), Number.EPSILON), 1 / w) }
    })
    .sort((a, b) => b.key - a.key)
    .map((entry) => entry.value)
}

export interface PackPrompt {
  prompt: string
  values: string[]
  tagSlots?: Record<string, string>
  width?: number
  height?: number
  outfitId?: number
  /** Scenes engine: the post the scene was built on, its situation, every post a part came from; `invented`: written by the scene model (no post, no image). */
  scene?: { postId: number; preview?: string; situation?: string; donors?: number[]; invented?: boolean }
  sceneRating?: 'g' | 's' | 'q' | 'e'
  character?: string
}

export function checkSlotConstraints(
  candidateTag: string,
  existingTags: string[],
  tagOverrides?: Record<string, string>
): boolean {
  if (!tagOverrides) return true
  const candidateSlotInfo = getTagSlotFromOverrides(candidateTag, tagOverrides)
  if (!candidateSlotInfo?.slot) return true

  const candidateSlot = candidateSlotInfo.slot
  const candidateConstraint = SLOT_CONSTRAINTS[candidateSlot]

  const existingSlots: string[] = []
  for (const t of existingTags) {
    const info = getTagSlotFromOverrides(t, tagOverrides)
    if (info?.slot) existingSlots.push(info.slot)
  }

  if (candidateConstraint?.incompatibleWith) {
    for (const inc of candidateConstraint.incompatibleWith) {
      if (existingSlots.includes(inc)) return false
    }
  }

  for (const exSlot of existingSlots) {
    const exConstraint = SLOT_CONSTRAINTS[exSlot]
    if (exConstraint?.incompatibleWith?.includes(candidateSlot)) {
      return false
    }
  }

  if (candidateConstraint?.maxCount !== undefined) {
    const currentCount = existingSlots.filter((s) => s === candidateSlot).length
    if (currentCount >= candidateConstraint.maxCount) {
      return false
    }
  }

  for (const group of Object.values(SLOT_GROUP_CONSTRAINTS)) {
    if (group.slots.includes(candidateSlot)) {
      const currentGroupCount = existingSlots.filter((s) => group.slots.includes(s)).length
      if (currentGroupCount >= group.maxTotal) {
        return false
      }
    }
  }

  return true
}

interface SlotState {
  lockedSlots: ReadonlySet<string>
  mutedSlots: ReadonlySet<string>
}

/** Drops values that must not vary: tags in a locked or muted slot and, with the category partially locked, tags with an unknown slot. Bundles keep only surviving tags (re-canonicalized) and vanish if none remain. */
export function filterValuesBySlotState(
  category: TagCategory,
  values: string[],
  state: SlotState,
  tagOverrides?: Record<string, string>
): string[] {
  const partiallyLocked = slotsOf(category).some((s) => state.lockedSlots.has(s))
  if (!partiallyLocked && state.mutedSlots.size === 0) return values
  const keep = (tag: string) => {
    const slot = getTagSlotFromOverrides(tag, tagOverrides)?.slot
    if (!slot) return !partiallyLocked
    return !state.lockedSlots.has(slot) && !state.mutedSlots.has(slot)
  }
  const out = new Set<string>()
  for (const value of values) {
    if (!value.includes(',')) {
      if (keep(value)) out.add(value)
      continue
    }
    const kept = splitCommaSeparatedTags(value).filter(keep)
    if (kept.length > 0) out.add(canonicalizeBundleTags(kept))
  }
  return Array.from(out)
}

export interface SlotGroup {
  /** "category:subcategory", or null for bundles and tags with no known slot. */
  slot: string | null
  values: string[]
}

export function groupValuesBySlot(
  category: TagCategory,
  values: string[],
  tagOverrides?: Record<string, string>
): SlotGroup[] {
  const order = slotsOf(category)
  const bySlot = new Map<string | null, string[]>()
  for (const value of values) {
    const slot = value.includes(',') ? null : getTagSlotFromOverrides(value, tagOverrides)?.slot ?? null
    const list = bySlot.get(slot)
    if (list) list.push(value)
    else bySlot.set(slot, [value])
  }
  const rank = (slot: string | null) => {
    if (slot === null) return Number.MAX_SAFE_INTEGER
    const i = order.indexOf(slot)
    return i === -1 ? order.length : i
  }
  return Array.from(bySlot, ([slot, vals]) => ({ slot, values: vals })).sort((a, b) => rank(a.slot) - rank(b.slot))
}

function budgetedTotal(perSlot: ReadonlyMap<string, number>): number {
  let total = 0
  const budgeted = new Set<string>()
  for (const group of Object.values(SLOT_GROUP_CONSTRAINTS)) {
    let sum = 0
    for (const slot of group.slots) {
      sum += perSlot.get(slot) ?? 0
      budgeted.add(slot)
    }
    total += Math.min(sum, group.maxTotal)
  }
  perSlot.forEach((n, slot) => {
    if (!budgeted.has(slot)) total += n
  })
  return total
}

export function categoryCapacity(category: TagCategory): number {
  const perSlot = new Map<string, number>()
  for (const slot of slotsOf(category)) perSlot.set(slot, SLOT_CONSTRAINTS[slot]?.maxCount ?? 1)
  return budgetedTotal(perSlot)
}

/** Most distinct values one prompt can take from these groups under the slot constraints; the "Min tags" slider and Chaotic preset top out here. Unslotted values fill at most the room the category has left. */
export function maxValuesPerPrompt(groups: SlotGroup[], category?: TagCategory): number {
  const perSlot = new Map<string, number>()
  let unslotted = 0
  for (const { slot, values } of groups) {
    if (slot === null) {
      unslotted += values.length
      continue
    }
    perSlot.set(slot, Math.min(values.length, SLOT_CONSTRAINTS[slot]?.maxCount ?? values.length))
  }
  const slotted = budgetedTotal(perSlot)
  const room = category ? Math.max(0, categoryCapacity(category) - slotted) : unslotted
  return slotted + Math.min(unslotted, room)
}

/** Axis values with no tag passing `forbidden`. A bundle with one is dropped whole, not trimmed: trimmed values missing from the weight map would sample at weight 1, far above the normalized ones. */
export function withoutForbiddenTags(values: string[], forbidden: (tag: string) => boolean): string[] {
  return values.filter((value) => !splitCommaSeparatedTags(value).some(forbidden))
}

/** Generates up to `count` distinct pack prompts: lockedTags + `axisMinCounts[category]` sampled values per active axis (default 1; 0 deactivates; clamped to the pool), conflict-resolved, then global weights; distinctness is enforced on the final string. A space under ENUMERATE_THRESHOLD is enumerated and shuffled, else sampled. */
export function generatePackPrompts(args: GeneratePackPromptsArgs): PackPrompt[] {
  // Never longer than the work budget, however the pools and minimums are set.
  const deadline = Date.now() + (args.budgetMs ?? DEFAULT_GENERATION_BUDGET_MS)
  const steps = packPromptSteps(args, () => Date.now() > deadline)
  for (;;) {
    const step = steps.next()
    if (step.done) return step.value
  }
}

/** `generatePackPrompts` in slices: pauses between attempts so the page keeps responding, stops at the work budget, resolves to null when cancelled. */
export async function generatePackPromptsAsync(
  args: GeneratePackPromptsArgs,
  control: { pause: () => Promise<void>; cancelled: () => boolean; slice?: number }
): Promise<PackPrompt[] | null> {
  const budget = args.budgetMs ?? DEFAULT_GENERATION_BUDGET_MS
  let worked = 0
  let started = Date.now()
  // Only time spent working counts against the budget, not time paused for the page.
  const steps = packPromptSteps(args, () => worked + (Date.now() - started) > budget)
  const slice = control.slice ?? 12
  for (;;) {
    const step = steps.next()
    if (step.done) return step.value
    if (Date.now() - started >= slice) {
      worked += Date.now() - started
      await control.pause()
      if (control.cancelled()) return null
      started = Date.now()
    }
  }
}

function* packPromptSteps(args: GeneratePackPromptsArgs, stop: () => boolean): Generator<void, PackPrompt[], void> {
  const {
    lockedTags,
    axes,
    count,
    axisMinCounts = {},
    axisWeights,
    weightTemperature = 1,
    globalWeights = {},
    isGlobalWeightsEnabled = false,
    rng = Math.random,
    maxPrompts = MAX_PACK_PROMPTS,
    tagOverrides,
    requiredTag,
    forbiddenTag,
    relations = loadedTagRelations(),
    rating,
    offCategories = [],
    userExcluded = () => false,
  } = args

  const normalizedLocked = Array.from(
    new Set(lockedTags.map(normalizeTagForPack).filter(Boolean))
  )

  // The k-combinations are never materialized: C(poolSize, k) explodes (C(40, 20) ≈ 1.4e11) and crashed the tab.
  // Count them (capped), then enumerate if the space is small or sample random subsets.
  const activeAxes = PACK_AXES.map((cat) => {
    const rawVals = axes[cat]
    if (!Array.isArray(rawVals) || rawVals.length === 0) return null
    const allowed = forbiddenTag ? withoutForbiddenTags(rawVals, forbiddenTag) : rawVals
    const vals = Array.from(new Set(allowed.map(normalizeTagForPack).filter(Boolean)))
    if (vals.length === 0) return null

    const requestedMin = axisMinCounts[cat] ?? 1
    if (requestedMin <= 0) return null
    const k = Math.max(1, Math.min(requestedMin, vals.length))
    // Per-value weight aligned with `vals`; missing entries are neutral 1, not 0, so a partial map never zeroes out values.
    const rawWeights = axisWeights?.[cat]
    const weights = rawWeights
      ? applyTemperature(vals.map((v) => rawWeights[v] ?? 1), weightTemperature)
      : undefined
    return {
      cat,
      vals,
      k,
      weights,
      comboCount: combinationCount(vals.length, k, ENUMERATE_THRESHOLD),
    }
  }).filter(
    (axis): axis is { cat: PackAxis; vals: string[]; k: number; weights: number[] | undefined; comboCount: number } =>
      axis !== null
  )

  const compat: Compatibility | null = relations
    ? {
        relations,
        context: { people: peopleIn(normalizedLocked) >= 2 ? 2 : 1, rating },
        // "1girl" doesn't say alone ("1boy", group scenes): only "solo" with no head count above one does.
        onePerson: normalizedLocked.includes("solo") && peopleIn(normalizedLocked) <= 1,
        off: new Set(offCategories),
        userExcluded,
        overrides: tagOverrides,
      }
    : null

  const targetCap = Math.max(0, Math.min(count, maxPrompts))
  if (targetCap === 0) return []

  if (activeAxes.length === 0) {
    if (normalizedLocked.length === 0) return []
    const built = buildPrompt(normalizedLocked, [], globalWeights, isGlobalWeightsEnabled, tagOverrides, rating)
    return built ? [built] : []
  }

  const theoreticalMax = activeAxes.reduce((acc, axis) => acc * axis.comboCount, 1)
  const target = Math.min(targetCap, theoreticalMax)

  const hasWeights = activeAxes.some((axis) => axis.weights !== undefined)

  let selections: string[][][]
  if (theoreticalMax <= ENUMERATE_THRESHOLD) {
    const pools = activeAxes.map((axis) => combinations(axis.vals, axis.k))
    if (hasWeights) {
      // Order selections by an Efraimidis-Spirakis key over the enumerated space; an axis's weight is the sum of its picked values' weights.
      const valueWeight = (cat: number, value: string): number => {
        const axis = activeAxes[cat]
        if (!axis.weights) return 1
        const idx = axis.vals.indexOf(value)
        return idx >= 0 ? axis.weights[idx] : 1
      }
      const keyed = cartesian(pools).map((combo) => {
        const totalWeight = combo.reduce(
          (sum, picked, axisIdx) => sum + picked.reduce((s, v) => s + valueWeight(axisIdx, v), 0),
          0
        )
        const u = Math.max(rng(), Number.EPSILON)
        const key = Math.pow(u, 1 / Math.max(totalWeight, 1e-9))
        return { combo, key }
      })
      keyed.sort((a, b) => b.key - a.key)
      selections = keyed.map((entry) => entry.combo)
    } else {
      selections = shuffle(cartesian(pools), rng)
    }
    if (compat) {
      const coherent = selections.filter((picked) => {
        const chosen = exclusionsOf(compat, normalizedLocked)
        for (const tags of picked.flat().map(tagsOfValue)) {
          if (tags.some((tag) => chosen.blocks(tag) || (compat.onePerson && needsCompany(compat.relations, tag)))) return false
          tags.forEach((tag) => chosen.add(tag))
        }
        return true
      })
      if (coherent.length > 0) selections = coherent
    }
  } else {
    selections = []
  }

  const seenPrompts = new Set<string>()
  const results: PackPrompt[] = []

  // requiredTag: the axes that can supply a passing value, pose first (where most rating-defining tags live).
  // Empty when the base already passes or no axis can help (enforcing would drop every prompt).
  const passes = (values: string[]) =>
    !!requiredTag && values.some((v) => splitCommaSeparatedTags(v).some(requiredTag))
  const requiredSources = !requiredTag || passes(normalizedLocked)
    ? []
    : activeAxes
        .map((axis, idx) => ({ idx, cat: axis.cat, vals: axis.vals.filter((v) => passes([v])) }))
        .filter((source) => source.vals.length > 0)
        .sort((a, b) => Number(b.cat === 'pose') - Number(a.cat === 'pose'))

  const withRequiredTag = (picked: string[][]): string[][] | null => {
    if (passes(picked.flat())) return picked
    for (const source of requiredSources) {
      const current = picked[source.idx]
      const options = source.vals.filter((v) => !current.includes(v))
      if (options.length === 0) continue
      const replacement = options[Math.floor(rng() * options.length)]
      const slot = Math.floor(rng() * current.length)
      const next = picked.slice()
      next[source.idx] = current.map((v, i) => (i === slot ? replacement : v))
      return next
    }
    return null
  }

  const trySelection = (rawPicked: string[][]) => {
    const picked = requiredSources.length > 0 ? withRequiredTag(rawPicked) : rawPicked
    if (!picked) return
    let flatValues = picked.flat()
    let withSets: string[] = []
    if (compat) {
      const looseTags = flatValues.filter((v) => !v.includes(",")).flatMap(tagsOfValue)
      const setTags = flatValues.filter((v) => v.includes(",")).flatMap(tagsOfValue)
      const needed = requirements(compat, looseTags, [...normalizedLocked, ...setTags])
      if (!needed) return
      const setNeeds = requirements(compat, setTags, [...normalizedLocked, ...looseTags, ...needed], false)
      if (!setNeeds) return
      withSets = setNeeds
      flatValues = [...flatValues, ...needed, ...withSets]
    }
    const built = buildPrompt(normalizedLocked, flatValues, globalWeights, isGlobalWeightsEnabled, tagOverrides, rating, new Set(withSets))
    if (!built) return
    // Conflict resolution can still drop the swapped-in value.
    if (requiredSources.length > 0 && !passes(built.prompt.split(','))) return
    if (seenPrompts.has(built.prompt)) return
    seenPrompts.add(built.prompt)
    results.push(built)
  }

  // Measured relations: each axis draws, in weighted random order, only values compatible with the base and earlier draws; an axis where nothing fits falls back to a plain draw.
  // Looks at MAX_CANDIDATES_PER_PICK values per place at most; a place where nothing fits stays empty.
  const sampleCompatible = (c: Compatibility): string[][] => {
    const chosen = [...normalizedLocked]
    const blocked = exclusionsOf(c, normalizedLocked)
    return activeAxes.map((axis) => {
      const take: string[] = []
      let looked = 0
      for (const value of weightedOrder(axis.vals, axis.weights, rng)) {
        if (take.length >= axis.k || looked >= MAX_CANDIDATES_PER_PICK * axis.k) break
        looked++
        const tags = tagsOfValue(value)
        if (tags.some((tag) => blocked.blocks(tag) || (c.onePerson && needsCompany(c.relations, tag))) || !requirements(c, tags, chosen, !value.includes(","))) continue
        take.push(value)
        chosen.push(...tags)
        tags.forEach((tag) => blocked.add(tag))
      }
      return take
    })
  }

  if (selections.length > 0) {
    for (const picked of selections) {
      if (results.length >= target || stop()) break
      trySelection(picked)
      yield
    }
  } else {
    const maxTries = target * 40
    let tries = 0
    while (results.length < target && tries < maxTries && !stop()) {
      tries++
      const picked = compat
        ? sampleCompatible(compat)
        : activeAxes.map((axis) => sampleWeightedCombination(axis.vals, axis.k, axis.weights, rng))
      trySelection(picked)
      yield
    }
  }

  return results
}

/** Combines base + sampled values into one conflict-resolved, optionally weighted prompt; null if empty. Smart Tag Exclusion runs against the locked base, then among the picks, plus slot constraints. */
function buildPrompt(
  lockedTags: string[],
  pickedValues: string[],
  globalWeights: Record<string, number>,
  isGlobalWeightsEnabled: boolean,
  tagOverrides?: Record<string, string>,
  rating?: RelationRating | null,
  setRequirements: ReadonlySet<string> = new Set()
): PackPrompt | null {
  const lockedSet = new Set(lockedTags.map(normalize))

  const itemToTags = new Map<string, string[]>()
  const flatPickedTags: string[] = []

  for (const item of pickedValues) {
    const rawTags = item.includes(",") ? splitCommaSeparatedTags(item) : [item]
    const cleanTags = Array.from(
      new Set(rawTags.map(normalizeTagForPack).filter(Boolean))
    ).filter((t) => !lockedSet.has(normalize(t)))

    itemToTags.set(item, cleanTags)
    for (const t of cleanTags) {
      if (!flatPickedTags.includes(t)) {
        flatPickedTags.push(t)
      }
    }
  }

  const { validTags: validAgainstBase } = resolveTagConflicts(lockedTags, flatPickedTags, { rating })

  // Tags of one full set appeared together on a real post: they aren't checked against each other nor the slot limits; relations and hand rules still check them against the base and other values.
  const setsOf = new Map<string, Set<string>>()
  for (const [item, tags] of itemToTags) {
    if (!item.includes(",")) continue
    for (const t of tags) {
      const sets = setsOf.get(t) ?? new Set<string>()
      sets.add(item)
      setsOf.set(t, sets)
    }
  }
  const shareSet = (a: string, b: string) => {
    const setsA = setsOf.get(a)
    const setsB = setsOf.get(b)
    if (!setsA || !setsB) return false
    for (const item of setsA) if (setsB.has(item)) return true
    return false
  }

  const validTags: string[] = []
  const contextTags = [...lockedTags]
  // One checker for the whole prompt and one per full set (everything but its own tags); kept tags join them, so a candidate isn't re-checked against every rule.
  const checker = new ConflictChecker(lockedTags, { rating })
  const checkerOutside = new Map<string, ConflictChecker>()
  for (const item of itemToTags.keys()) if (item.includes(",")) checkerOutside.set(item, new ConflictChecker(lockedTags, { rating }))
  for (const candidate of validAgainstBase) {
    const sets = setsOf.get(candidate)
    let conflict: string | null
    let around: string[] = contextTags
    if (!sets) {
      conflict = checker.check(candidate)
    } else {
      around = contextTags.filter((t) => !shareSet(t, candidate))
      // A tag in two picked sets ("blush" in both) is checked against what is outside both.
      const [only] = sets
      const outside = sets.size === 1 ? checkerOutside.get(only) : undefined
      conflict = (outside ?? new ConflictChecker(around, { rating })).check(candidate)
    }
    if (
      conflict === null &&
      (!!sets || setRequirements.has(candidate) || checkSlotConstraints(candidate, contextTags, tagOverrides)) &&
      !conflictsWithBackground(candidate, around, tagOverrides)
    ) {
      validTags.push(candidate)
      contextTags.push(candidate)
      checker.add(candidate)
      for (const [item, outside] of checkerOutside) if (!sets?.has(item)) outside.add(candidate)
    }
  }

  const validTagsSet = new Set(validTags.map(normalize))
  const finalTags = Array.from(new Set([...lockedTags, ...validTags]))
  if (finalTags.length === 0) return null

  let prompt = joinTags(finalTags)
  if (isGlobalWeightsEnabled) {
    prompt = applyWeights(prompt, globalWeights)
  }
  if (!prompt) return null

  const survivingValues = new Set<string>()
  for (const item of pickedValues) {
    const itemTags = itemToTags.get(item) ?? []
    if (itemTags.some((t) => validTagsSet.has(normalize(t)))) {
      survivingValues.add(item)
    }
  }
  for (const tag of validTags) {
    survivingValues.add(tag)
  }

  const tagSlots: Record<string, string> = {}
  if (tagOverrides) {
    for (const tag of finalTags) {
      const slotInfo = getTagSlotFromOverrides(tag, tagOverrides)
      if (slotInfo?.slot) {
        tagSlots[tag] = slotInfo.slot
      }
    }
  }

  return { prompt, values: Array.from(survivingValues), tagSlots }
}
