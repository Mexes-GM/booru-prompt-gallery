import { useState, useCallback, useMemo, useEffect, useRef, useSyncExternalStore } from 'react'
import { BooruPost, BooruProvider } from '@/lib/booru/types'
import { TagCategory, classifyTag } from '@/lib/tag-classifier'
import { splitCommaSeparatedTags, splitTags } from '@/lib/utils/tag-utils'
import {
  PACK_AXES,
  MAX_PACK_PROMPTS,
  MAX_PACK_OVERGENERATE,
  MAX_MIN_TAGS_SLIDER,
  MAX_MIN_PACKS_SLIDER,
  classifyPostForPack,
  extractAllAxisValuesWithCounts,
  extractAllAxisBundlesWithCounts,
  canonicalizeBundleTags,
  generatePackPrompts,
  generatePackPromptsAsync,
  filterValuesBySlotState,
  groupValuesBySlot,
  maxValuesPerPrompt,
  withAxisFallback,
  normalizeTagForPack,
  postAspectLog,
  medianAspect,
  type PackPrompt,
  type AxisTagMode,
  type SlotGroup,
} from '@/lib/pack/pack-generator'
import { cleanSyntheticPrompt, detectCharacterTags, type BulkSendCleanOptions } from '@/lib/pack/bulk-send'
import { NearDuplicateFilter, DEFAULT_SIMILARITY_THRESHOLD } from '@/lib/pack/prompt-similarity'
import { classifyBasePrompt } from '@/lib/pack/base-prompt'
import { pickReplacement } from '@/lib/pack/reroll'
import { buildSoloCharacterProfiles, focusAppearanceOnCharacter, type CharacterProfile } from '@/lib/pack/character-focus'
import { finalizePackPrompt, parseAlwaysAddTags } from '@/lib/pack/always-add'
import {
  promptHasExplicitTag,
  ratingPasses,
  ratingRuleArgs,
  interleave,
  type RatingPass,
  type RatingRule,
} from '@/lib/pack/explicit-tags'
import type { PackRatingMode } from '@/hooks/use-pack-seed-search'
import { pickPromptAspect, resolutionForAspect } from '@/lib/pack/prompt-resolution'
import { clampMaxLongSide } from '@/lib/extension/generation-resolution'
import { userPreferences, type PackModeConfigV2 } from '@/lib/storage'
import { usePackLearning } from '@/hooks/use-pack-learning'
import { contextKeysFor } from '@/lib/pack/pack-learning'
import { DEFAULT_AXIS_MIN_COUNTS, migratePackConfig, migratePackPreferences, packEngineConfig, sanitizePackPreferences } from '@/lib/pack/pack-config-migration'
import { coherentPromptTags } from '@/lib/pack/prompt-coherence'
import { yieldToPage } from '@/lib/utils/yield-to-page'
import { addedTraitCategory, classicKeptTags, dashedAddedByCategory, pinnedConflicts, withoutKeptValues, withoutNeverTags } from '@/lib/pack/classic-chips'
import { activeSceneIdeas, sceneIdeaOwnTags, sceneIdeasInUse, type ActiveSceneIdeas, type SceneIdea, type SceneIdeaChipState } from '@/lib/pack/scene-ideas'
import type { ChipState, ScenePackSettings } from '@/lib/pack/scene-pack'
import { isCompositionPattern } from '@/lib/pack/scene/permanence'
import { isQualifiedVariant } from '@/lib/pack/character-identity'
import { castAddition, castFromNames, castMemberLook, castMemberRole, cleanProfileLook, roleFromProfile, roleFromSubject, type CastLookSource, type CastRole } from '@/lib/pack/scene/cast'
import { ConflictChecker } from '@/lib/tag-conflicts'
import { ALL_EXCLUSIONS, excludes, loadedTagRelations } from '@/lib/tag-relations'
import { collectPostTags, fetchSoloPosts } from '@/hooks/use-character-looks'
import { packRatingToFilters } from '@/hooks/use-pack-seed-search'
import { varietyPreset, presetCounts, presetModes, DEFAULT_VARIETY_LEVEL, type VarietyLevel, type VarietySetting } from '@/lib/pack/variety-presets'
import { estimateTagsPerPrompt, raiseCountsForMinTotal, type AxisBudget } from '@/lib/pack/min-tags'
import {
  emptyClassifiedTags,
  slotsOf,
  categoryOfSlot,
  getTagSlotFromOverrides,
} from '@/lib/tag-taxonomy'
import { useTagSlotEnrichment } from '@/hooks/use-tag-slot-enrichment'
import { useOutfitDescriptions, useOutfitLibrary } from '@/hooks/use-outfit-settings'
import { usePromptFormat } from '@/hooks/use-natural-prompt'
import { ADULT_OUTFIT_STYLES, outfitPackDraw, type Outfit, type OutfitDetail, type OutfitStyle } from '@/lib/outfit-swap'
import { packNaturalSource } from '@/lib/pack/pack-natural'
import type { NaturalPromptSource } from '@/lib/prompt/natural-format'
import {
  getCharacterTraits,
  getNoCharacterTraits,
  loadCharacterTraits,
  subscribeCharacterTraits,
} from '@/lib/prompt/natural-prompt-loader'
import {
  characterSearchTags,
  pinnedTagsFor,
  lookYieldingTo,
  poolSoloShare,
  profileIdentity,
  splitSignature,
  subjectForPool,
  subjectTags,
  typicalLook,
  typicalSubject,
  type CharacterLook,
} from '@/lib/pack/character-identity'
import { loadPackVocabulary, loadedTagBaseline, tagBaselineOf } from '@/lib/pack/pack-vocabulary'

const DEFAULT_PROMPT_COUNT = 10
export const MAX_MIN_TOTAL_TAGS = 60
/** Sampled full sets smaller than this are too thin to be worth a pick ("sword" alone isn't a set). */
export const DEFAULT_MIN_SET_TAGS = 3
export const MAX_MIN_SET_TAGS = 8

export type PackCategoryState = 'keep' | 'vary' | 'off'
export type PackSlotState = 'base' | 'vary' | 'off'

function countPromptTags(prompt: string): number {
  return prompt.split(',').filter((t) => t.trim()).length
}

type AxisCountsRecord = Partial<Record<TagCategory, Record<string, number>>>

/** Samples candidate pools for `categories`, classifying each post once per mode group. */
function sampleAxes(
  posts: BooruPost[],
  categories: readonly TagCategory[],
  modes: Partial<Record<TagCategory, AxisTagMode>>,
  overrides: Record<string, string>,
  fallbacks: Partial<Record<TagCategory, string[]>>
) {
  const values: Partial<Record<TagCategory, string[]>> = {}
  const counts: AxisCountsRecord = {}
  const aspects: AxisCountsRecord = {}
  const record = (cat: TagCategory, list: Array<{ value: string; count: number; aspect?: number }>, catValues: string[]) => {
    values[cat] = catValues
    counts[cat] = Object.fromEntries(list.map((v) => [v.value, v.count]))
    aspects[cat] = Object.fromEntries(list.flatMap((v) => (v.aspect ? [[v.value, v.aspect]] : [])))
  }

  const individual = categories.filter((cat) => modes[cat] !== 'bundle')
  if (individual.length > 0) {
    const sampled = extractAllAxisValuesWithCounts(posts, individual, overrides)
    individual.forEach((cat) => {
      const list = sampled[cat] ?? []
      record(cat, list, withAxisFallback(list.map((v) => v.value), fallbacks[cat]))
    })
  }

  const bundled = categories.filter((cat) => modes[cat] === 'bundle')
  if (bundled.length > 0) {
    const sampled = extractAllAxisBundlesWithCounts(posts, bundled, overrides)
    bundled.forEach((cat) => {
      const list = sampled[cat] ?? []
      record(cat, list, list.map((v) => v.value))
    })
  }
  return { values, counts, aspects }
}

const DEFAULT_OUTFIT_OPTIONS = { styles: [] as readonly OutfitStyle[], detail: 'simple' as OutfitDetail }
/** Outfits shown in the library clothing pool at once; Re-sample draws others. */
const LIBRARY_POOL_SIZE = 60

const chipKey = (character: string, tag: string) => `${character}\u0000${tag}`

const clampCount = (count: number, min: number, max: number) => Math.max(min, Math.min(max, Math.floor(count) || min))

function toggled<T>(set: ReadonlySet<T>, item: T): Set<T> {
  const next = new Set(set)
  if (next.has(item)) next.delete(item)
  else next.add(item)
  return next
}

/** `set` without `items`; the same set when it has none of them. */
function without<T>(set: Set<T>, items: readonly T[]): Set<T> {
  if (!items.some((item) => set.has(item))) return set
  const next = new Set(set)
  items.forEach((item) => next.delete(item))
  return next
}

/** `map` with `key` set to `value` (null deletes it); the same map when nothing changes. */
function withEntry<V>(map: ReadonlyMap<string, V>, key: string, value: V | null): ReadonlyMap<string, V> {
  if (value === null && !map.has(key)) return map
  const next = new Map(map)
  if (value === null) next.delete(key)
  else next.set(key, value)
  return next
}

/** Caps full-set categories' counts at the full-set slider's maximum. */
function capBundleCounts(prev: Partial<Record<TagCategory, number>>, categories: readonly TagCategory[]) {
  const over = categories.filter((cat) => (prev[cat] ?? 0) > MAX_MIN_PACKS_SLIDER)
  if (over.length === 0) return prev
  return { ...prev, ...Object.fromEntries(over.map((cat) => [cat, MAX_MIN_PACKS_SLIDER])) }
}

type CharacterTraitData = ReturnType<typeof getCharacterTraits>

const traitProfileOf = (traits: CharacterTraitData, character: string) =>
  traits.profiles[character] ?? traits.profiles[traits.aliases[character] ?? '']

/** The character chips both methods share (see usePackMode). */
export interface CharacterChipStore {
  /** Pin or dash per "<character>\u0000<tag>". */
  choices: ReadonlyMap<string, ChipState>
  /** Traits added by hand, per character. */
  added: ReadonlyMap<string, string[]>
  /** Sets (or, with null, forgets) a chip's pin or dash. */
  setChoice: (character: string, tag: string, state: ChipState | null) => void
  addTraits: (character: string, text: string) => string[]
  removeTrait: (character: string, tag: string) => void
}

/**
 * Scene ideas (lib/pack/scene-ideas.ts), in both methods. Added scenes keep their own
 * chips, apart from the character's.
 */
export interface SceneIdeaControls {
  /** Added scenes, in the order they were added (one entry per id). */
  applied: readonly SceneIdea[]
  /** The user's pin, dash or removal per tag (none: the scene's default). */
  states: ReadonlyMap<string, SceneIdeaChipState>
  add: (idea: SceneIdea) => void
  remove: (id: string) => void
  /** Null forgets the choice (back to the default, or restored). */
  setState: (tag: string, state: SceneIdeaChipState | null) => void
}

/** What Classic's category rows need of the chips. */
export interface ClassicChipControls {
  /** Traits added by hand, under the category the taxonomy gives them (else the row they came from). */
  addedByCategory: Partial<Record<TagCategory, string[]>>
  /** Added traits the user dashed: in the category's pool, not in every prompt. */
  dashed: ReadonlySet<string>
  /** A pinned tag that contradicts another tag every prompt keeps, with the tag it clashes with. */
  conflicts: Readonly<Record<string, string>>
  /** Removed base tags that "Always add" puts back (its text wins). */
  keptByAlwaysAdd: string[]
  /** Pins a base tag, or leaves it to the sampling when it's pinned. */
  toggle: (tag: string) => void
  /** Adds traits from a row, pinned. Returns the people-count tags it refused. */
  add: (category: TagCategory, text: string) => string[]
  remove: (tag: string) => void
}

export interface SceneCastMember {
  /** Pack-normalized character tag. */
  character: string
  /** Name, look and signature accessories, before the user's removals. */
  candidates: string[]
  role: CastRole | null
  /** Their own solo posts, still loading them, or (too few, or the request failed) their cleaned trait profile. */
  lookSource?: CastLookSource
}

export interface UsePackModeResult {
  isPackMode: boolean
  togglePackMode: () => void
  enablePackMode: () => void
  disablePackMode: () => void

  baseCard: BooruPost | null
  setBaseCard: (post: BooruPost | null) => void

  /** Free-text "From my prompt" base, mutually exclusive with baseCard. */
  basePrompt: string
  setBasePrompt: (text: string) => void
  /** "From my search" / "From a character": the character is the base, with no card. */
  setBaseFromCharacter: (character: string, others?: readonly string[]) => void
  baseFromCharacter: boolean
  /** Where a card base's look comes from: what most of the character's posts show, or the card. */
  baseLook: CharacterLook
  setBaseLook: (look: CharacterLook) => void
  /** A one-character card base whose character's typical look is known, so the card can offer it. */
  typicalLookAvailable: boolean
  hasBase: boolean

  /** 1..5 preset level, or 'custom' after a manual Advanced edit. */
  varietyLevel: VarietySetting
  setVarietyLevel: (level: VarietyLevel) => void

  lockedCategories: Set<TagCategory>

  /**
   * Slots locked inside a category that is NOT locked whole: their base tags join
   * lockedTags. A category whose every slot is locked is folded into lockedCategories.
   */
  lockedSlots: Set<string>
  /** Slots switched off: they neither vary nor contribute base tags. */
  mutedSlots: Set<string>

  /** Visible pool per axis grouped by slot, filtered by locked/muted slots, manual values included. */
  axisSlotGroups: Partial<Record<TagCategory, SlotGroup[]>>
  /** Pool size per slot BEFORE muting, so a muted slot's pill can still show its count. */
  axisSlotCounts: Partial<Record<TagCategory, Record<string, number>>>
  /** Most distinct values one prompt can take from each axis under the slot constraints. */
  axisMaxPerPrompt: Partial<Record<TagCategory, number>>

  /** tagOverrides merged with the per-tag slots fetched for the current pool. */
  effectiveTagOverrides: Record<string, string>
  /** Fetches the slots of tags effectiveTagOverrides doesn't cover yet. True if any arrived. */
  enrichTagSlots: (tags: string[]) => Promise<boolean>

  baseClassified: Record<TagCategory, string[]>
  hasMultipleCharacters: boolean
  /** The base's character tags, in on-post order. */
  baseCharacters: string[]
  /** The character the pack keeps (null while a multi-character base has none picked). */
  focusCharacter: string | null
  setFocusCharacter: (character: string | null) => void
  /** Multi-character base with no character picked yet: Generate does nothing until one is. */
  needsCharacterChoice: boolean
  /** The constant part of every prompt. */
  lockedTags: string[]
  activeAxisCategories: TagCategory[]

  /** 'individual' (single tags scrambled) or 'bundle' (whole outfits/sets kept intact). */
  axisTagModes: Partial<Record<TagCategory, AxisTagMode>>
  setAxisTagMode: (category: TagCategory, mode: AxisTagMode) => void
  setAllAxisTagModes: (mode: AxisTagMode) => void

  /** Clothing pool drawn from the outfit library (in the Outfit option's styles and detail) instead of the posts. */
  clothingFromLibrary: boolean
  setClothingFromLibrary: (on: boolean) => void
  /** Null until the library loads. */
  libraryOutfitCount: number | null

  /** Sampled values first, then the user's manual ones, deduped. Only manual values are persisted. */
  axisValues: Partial<Record<TagCategory, string[]>>
  addAxisValue: (category: TagCategory, value: string) => void
  removeAxisValue: (category: TagCategory, value: string) => void
  reseedAxis: (category: TagCategory, posts: BooruPost[], fallbackValues?: string[]) => void
  reseedAllAxes: (posts: BooruPost[], fallbacks?: Partial<Record<TagCategory, string[]>>) => void

  /** Minimum distinct values sampled per axis on each prompt (default 1). */
  axisMinCounts: Partial<Record<TagCategory, number>>
  setAxisMinCount: (category: TagCategory, minCount: number) => void

  /** "Always add" text, merged into lockedTags. */
  customBaseText: string
  setCustomBaseText: (text: string) => void

  /** Base tags the user removed: never kept, whatever the locks say. Reset on a new base. */
  excludedBaseTags: Set<string>
  toggleExcludedBaseTag: (tag: string) => void
  restoreExcludedBaseTags: (category?: TagCategory) => void

  /** Derived from locks + min counts. */
  categoryStates: Record<TagCategory, PackCategoryState>
  setCategoryState: (category: TagCategory, state: PackCategoryState) => void
  slotStateOf: (slot: string) => PackSlotState
  setSlotState: (slot: string, state: PackSlotState) => void

  /** 0 = no minimum; raises per-axis counts to reach it. */
  minTotalTags: number
  setMinTotalTags: (count: number) => void
  estimatedTagsPerPrompt: number

  /** Per-category minimum tags for a sampled full set; thinner ones are hidden. */
  minSetTags: Partial<Record<TagCategory, number>>
  setMinSetTags: (category: TagCategory, count: number) => void
  hiddenThinSets: Partial<Record<TagCategory, number>>

  promptCount: number
  setPromptCount: (count: number) => void

  /**
   * The source's rating: explicit packs carry an explicit tag in every prompt,
   * questionable/SFW packs never sample one, "both" is half and half. Null applies no rule.
   */
  contentRating: PackRatingMode | null
  setContentRating: (rating: PackRatingMode | null) => void

  generatedPrompts: PackPrompt[]
  /** What the natural-language formats convert for one prompt (see lib/pack/pack-natural.ts). */
  naturalSourceOf: (prompt: PackPrompt) => NaturalPromptSource
  regenerate: () => void
  /** Replaces one generated prompt with a fresh variation. Returns false if none was found. */
  rerollPrompt: (index: number) => boolean

  /** The user copied this exact prompt from generatedPrompts: the learning model's positive signal. */
  recordPromptCopied: (prompt: PackPrompt) => void

  /** 1 = fully as learned; higher flattens sampling toward uniform. Survives resetLearning. */
  explorationTemperature: number
  setExplorationTemperature: (temperature: number) => void
  resetLearning: () => void

  clearAll: () => void

  engine: 'scenes' | 'classic'
  setEngine: (engine: 'scenes' | 'classic') => void
  /** Options of the scenes engine (see hooks/use-pack-scenes.ts). */
  sceneSettings: ScenePackSettings
  setSceneSettings: (settings: ScenePackSettings) => void
  /** The rest of a card's or pasted prompt's look and clothing ("More from this card"). Empty for a named character. */
  sceneBaseExtras: string[]
  /** The base's own clothing, for the scenes engine's "From the base" clothing. */
  sceneBaseClothing: string[]
  /** A pasted prompt's tags outside every category, kept in every prompt (minus the user's removals). */
  sceneBaseFixed: string[]
  /** "Never include" (scenes engine), as typed. */
  neverIncludeText: string
  setNeverIncludeText: (text: string) => void
  chipStore: CharacterChipStore
  classicChips: ClassicChipControls
  sceneIdeas: SceneIdeaControls
  /** What the added scenes put in (or keep out of) the prompts, for the scenes engine. */
  activeSceneIdeas: ActiveSceneIdeas
  /** The base character first, then the ones added to a character base. A null role is the user's to pick. */
  sceneCast: SceneCastMember[]
  addCastMember: (character: string) => 'added' | 'duplicate' | 'full' | 'not-a-character-base'
  /** Removing the first makes the next one the base. */
  removeCastMember: (character: string) => void
  setCastRole: (character: string, role: CastRole) => void
  /** Character tags the cleaner sees (just the kept one on a multi-character base). */
  focusedCharacterTags: string[]
  /** "Always add" tags as typed. */
  alwaysAddTags: string[]
}

const omit = <T,>(record: Record<string, T>, key: string): Record<string, T> => {
  if (!(key in record)) return record
  const next = { ...record }
  delete next[key]
  return next
}

/**
 * Classic Pack builder: a base, some categories kept constant, candidate pools for the
 * others, and N generated prompts. Each raw prompt goes through cleanSyntheticPrompt with
 * `cleanOptions`, the same prompt settings every card uses.
 */
export function usePackMode(
  tagOverrides: Record<string, string> = {},
  globalWeights: Record<string, number> = {},
  isGlobalWeightsEnabled: boolean = false,
  cleanOptions: Pick<
    BulkSendCleanOptions,
    'excludeInput' | 'addInput' | 'findInput' | 'replaceInput' | 'includeCharacters' | 'optimizeTags' | 'smartTagExclusion' | 'experimentalPromptRules'
  > = { excludeInput: '', addInput: '', includeCharacters: true, optimizeTags: true },
  booruProvider: BooruProvider = 'danbooru',
  /** Styles and detail of the Outfit option, used by the library clothing pool. */
  outfitOptions: { styles: readonly OutfitStyle[]; detail: OutfitDetail } = DEFAULT_OUTFIT_OPTIONS
): UsePackModeResult {
  const [isPackMode, setIsPackMode] = useState(false)
  const [baseCard, setBaseCardRaw] = useState<BooruPost | null>(null)
  const [basePrompt, setBasePromptRaw] = useState('')
  // A pasted prompt's characters are only known once seed posts arrive (see reseedAllAxes).
  const [promptCharacterTags, setPromptCharacterTags] = useState<string[]>([])
  // Multi-character base: the one character kept, and solo-post profiles deciding which traits are theirs.
  const [chosenCharacter, setChosenCharacter] = useState<string | null>(null)
  const [characterProfiles, setCharacterProfiles] = useState<Record<string, CharacterProfile>>({})
  // A character chosen by name is the base, written as a one-tag prompt.
  const [baseFromCharacter, setBaseFromCharacterFlag] = useState(false)
  const [baseLook, setBaseLook] = useState<CharacterLook>('typical')
  // Each character's typical look and subject tags ("1girl"), from the source's posts as they arrive.
  const [typicalLooks, setTypicalLooks] = useState<Record<string, { look: string[]; subject: string[] }>>({})
  // Cast members whose solo posts are on their way ('loading') or gave no look ('none': too few, or the request failed).
  const [soloLookStatus, setSoloLookStatus] = useState<Record<string, 'loading' | 'none'>>({})
  // Static trait profiles: a named character's look until enough of their posts arrive.
  const traitData = useSyncExternalStore(subscribeCharacterTraits, getCharacterTraits, getNoCharacterTraits)
  const learning = usePackLearning()

  // Read once via a lazy initializer so nothing reads storage during render.
  const [initialConfig] = useState<PackModeConfigV2>(() => {
    if (typeof window === 'undefined') return migratePackConfig(null, {}, 'character')
    try {
      return migratePackConfig(
        userPreferences.getPackModeConfigV2(),
        userPreferences.getPackModeConfig(),
        userPreferences.getPackModeLastKind()
      )
    } catch {
      return migratePackConfig(null, {}, 'character')
    }
  })

  const [lockedCategories, setLockedCategories] = useState<Set<TagCategory>>(
    new Set(initialConfig.lockedCategories)
  )
  const [initialEngine] = useState(() => packEngineConfig(initialConfig))
  const [engine, setEngine] = useState<'scenes' | 'classic'>(initialEngine.engine)
  const [sceneSettings, setSceneSettings] = useState<ScenePackSettings>(initialEngine.sceneSettings)
  // "Never include" is the new builder's Never default (one preference); the old config's text only seeds it once.
  const [neverIncludeText, setNeverIncludeTextState] = useState(() => sharedNeverText(initialConfig))
  const setNeverIncludeText = useCallback((text: string) => {
    setNeverIncludeTextState(text)
    try {
      const prefs = migratePackPreferences(userPreferences.getPackPreferences(), userPreferences.getPackModeConfigV2())
      userPreferences.setPackPreferences(sanitizePackPreferences({ ...prefs, neverDefaults: splitCommaSeparatedTags(text) }))
    } catch {
      // Storage unavailable: the text lasts this session.
    }
  }, [])
  // A character base's other characters (scenes engine), and the roles the user picked.
  const [castExtras, setCastExtras] = useState<string[]>([])
  const [castRoles, setCastRoles] = useState<Record<string, CastRole>>({})
  const [lockedSlots, setLockedSlots] = useState<Set<string>>(() => new Set(initialConfig.lockedSlots))
  const [mutedSlots, setMutedSlots] = useState<Set<string>>(() => new Set(initialConfig.mutedSlots))
  const [varietyLevel, setVarietyLevelRaw] = useState<VarietySetting>(initialConfig.varietyLevel)

  // Locking a slot of a whole-locked category turns it into a partial lock of all its
  // OTHER slots; locking the last varying slot folds it back into a whole lock.
  const toggleLockedSlot = useCallback((slot: string) => {
    const cat = categoryOfSlot(slot)
    if (!cat) return
    const all = slotsOf(cat)
    const categoryLocked = lockedCategories.has(cat)

    const nextSlots = new Set(lockedSlots)
    const nextCategories = new Set(lockedCategories)
    if (categoryLocked) {
      nextCategories.delete(cat)
      all.forEach((s) => { if (s !== slot) nextSlots.add(s) })
    } else if (nextSlots.has(slot)) {
      nextSlots.delete(slot)
    } else {
      nextSlots.add(slot)
      if (all.every((s) => nextSlots.has(s))) {
        all.forEach((s) => nextSlots.delete(s))
        nextCategories.add(cat)
      }
    }
    setLockedSlots(nextSlots)
    setLockedCategories(nextCategories)
    setMutedSlots((prev) => without(prev, [slot]))
  }, [lockedCategories, lockedSlots])

  // Slots fetched on demand for tags the static overrides don't cover; global tagOverrides win.
  const {
    overrides: effectiveOverrides,
    current: currentOverrides,
    enrich: enrichOverrides,
  } = useTagSlotEnrichment(tagOverrides)

  // Sampled pools are never persisted: they'd reference posts no longer in the pool.
  const [axisValues, setAxisValuesRaw] = useState<Partial<Record<TagCategory, string[]>>>({})
  // Cross-post frequency per sampled value; manual values have none (treated as 1).
  const [axisCounts, setAxisCounts] = useState<AxisCountsRecord>({})
  // Median aspect of the posts behind each sampled value, and the pool's (see lib/pack/prompt-resolution.ts).
  const [axisAspects, setAxisAspects] = useState<AxisCountsRecord>({})
  const [poolAspect, setPoolAspect] = useState<number | null>(null)
  // Share of the pool's posts tagged "solo": whether the character's base says "solo" (subjectForPool).
  const [soloShareOfPool, setSoloShareOfPool] = useState<number | null>(null)
  // How common each tag is anywhere: what tells a character's own traits from everyone's.
  const [tagBaseline, setTagBaseline] = useState(loadedTagBaseline)
  useEffect(() => {
    if (tagBaseline) return
    let cancelled = false
    void loadPackVocabulary().then((vocabulary) => {
      if (!cancelled && vocabulary) setTagBaseline(tagBaselineOf(vocabulary))
    })
    return () => {
      cancelled = true
    }
  }, [tagBaseline])
  // Values typed in by hand: persisted, unlike the sampled ones.
  const [manualAxisValues, setManualAxisValues] = useState<Partial<Record<TagCategory, string[]>>>(
    initialConfig.manualAxisValues
  )
  const [axisMinCounts, setAxisMinCounts] = useState<Partial<Record<TagCategory, number>>>(
    initialConfig.axisMinCounts
  )
  const [customBaseText, setCustomBaseText] = useState('')
  const [excludedBaseTags, setExcludedBaseTags] = useState<Set<string>>(() => new Set())
  // The character chips, per base: a pin or dash per chipKey, traits typed in by hand per
  // character, and the category row each was added from (kept when the taxonomy has none).
  const [chipChoices, setChipChoices] = useState<ReadonlyMap<string, ChipState>>(() => new Map())
  const [addedTraits, setAddedTraits] = useState<ReadonlyMap<string, string[]>>(() => new Map())
  const [addedHome, setAddedHome] = useState<ReadonlyMap<string, TagCategory>>(() => new Map())
  const [minTotalTags, setMinTotalTagsRaw] = useState(initialConfig.minTotalTags ?? 0)
  const [minSetTags, setMinSetTagsRaw] = useState<Partial<Record<TagCategory, number>>>(initialConfig.minSetTags ?? {})
  const [promptCount, setPromptCount] = useState(initialConfig.promptCount)
  const [axisTagModesRaw, setAxisTagModes] = useState<Partial<Record<TagCategory, AxisTagMode>>>(
    initialConfig.axisTagModes ?? {}
  )
  // Library clothing comes as whole outfits, so the axis always reads as full sets.
  const [clothingFromLibrary, setClothingFromLibraryRaw] = useState(initialConfig.clothingFromLibrary ?? false)
  const axisTagModes = useMemo<Partial<Record<TagCategory, AxisTagMode>>>(
    () => (clothingFromLibrary ? { ...axisTagModesRaw, clothing: 'bundle' } : axisTagModesRaw),
    [clothingFromLibrary, axisTagModesRaw]
  )
  const [librarySeed, setLibrarySeed] = useState(() => Math.floor(Math.random() * 1e9))
  const outfitLibrary = useOutfitLibrary(clothingFromLibrary)
  const cachedPostsRef = useRef<BooruPost[]>([])
  const cachedFallbacksRef = useRef<Partial<Record<TagCategory, string[]>>>({})
  // Plain state computed only by regenerate(): deriving it reactively re-ran generation
  // and Smart Tag Exclusion on every edit and pegged the CPU.
  const [generatedPrompts, setGeneratedPrompts] = useState<PackPrompt[]>([])
  // The running Classic generation: a newer Generate, or clearing the prompts, makes it stale.
  const classicRequestRef = useRef(0)
  // Driven by the source's rating (PromptGallery owns the source), never persisted.
  const [contentRating, setContentRating] = useState<PackRatingMode | null>(null)
  // Scene ideas: the added scenes and the user's chip state per tag. Not tied to the base.
  const [appliedIdeas, setAppliedIdeas] = useState<readonly SceneIdea[]>([])
  const [ideaStates, setIdeaStates] = useState<ReadonlyMap<string, SceneIdeaChipState>>(() => new Map())
  const activeIdeas = useMemo(
    () => activeSceneIdeas(appliedIdeas, (tag) => ideaStates.get(tag), contentRating),
    [appliedIdeas, ideaStates, contentRating]
  )
  // Classic uses them unless its Scenery category is Off (Off: no count; Keep: locked).
  const classicSceneryOff = !lockedCategories.has('scenery') && (axisMinCounts.scenery ?? 1) === 0
  const classicIdeas = useMemo(
    () => sceneIdeasInUse('classic', classicSceneryOff ? 'off' : 'on', activeIdeas),
    [classicSceneryOff, activeIdeas]
  )

  const togglePackMode = useCallback(() => setIsPackMode((prev) => !prev), [])
  const enablePackMode = useCallback(() => setIsPackMode(true), [])
  const disablePackMode = useCallback(() => setIsPackMode(false), [])

  // What every base change and clearAll drop: sampled pools, removals, chips and the
  // generated prompts. Manual axis values are independent of the base.
  const clearBaseDerived = useCallback(() => {
    setAxisValuesRaw({})
    setAxisCounts({})
    setAxisAspects({})
    setExcludedBaseTags(new Set())
    setChipChoices(new Map())
    setAddedTraits(new Map())
    setAddedHome(new Map())
    classicRequestRef.current++
    setGeneratedPrompts([])
  }, [])

  const setBaseCard = useCallback((post: BooruPost | null) => {
    setBaseCardRaw(post)
    setBaseFromCharacterFlag(false)
    setBaseLook('typical')
    // A real base card always wins over a pasted prompt base.
    if (post) setBasePromptRaw('')
    clearBaseDerived()
    setChosenCharacter(null)
    setCharacterProfiles({})
    setCastExtras([])
    setCastRoles({})
  }, [clearBaseDerived])

  const resetToPromptBase = useCallback((text: string, characters: string[]) => {
    setBasePromptRaw(text)
    setBaseCardRaw(null)
    setPromptCharacterTags(characters)
    clearBaseDerived()
    setChosenCharacter(null)
    setCharacterProfiles({})
    setCastExtras([])
    setCastRoles({})
  }, [clearBaseDerived])

  // An empty text clears the base but keeps the remembered prompt for the next "From my prompt".
  const setBasePrompt = useCallback((text: string) => {
    resetToPromptBase(text, [])
    setBaseFromCharacterFlag(false)
    if (!text.trim()) return
    try {
      userPreferences.setLastPackBasePrompt(text)
    } catch {
      // Best-effort, like every other storage write here.
    }
  }, [resetToPromptBase])

  // The name is known to be a character, so it doesn't wait for posts to say so.
  // `others` join it as its cast, as "Add a character" would add them.
  const setBaseFromCharacter = useCallback((character: string, others: readonly string[] = []) => {
    const name = normalizeTagForPack(character)
    if (!name) return
    resetToPromptBase(name.replace(/ /g, '_'), [name])
    setBaseFromCharacterFlag(true)
    const extras = castFromNames([name, ...others.map(normalizeTagForPack)]).slice(1)
    if (extras.length > 0) setCastExtras(extras)
  }, [resetToPromptBase])

  // Either way the category's partial slot locks are cleared.
  const toggleLockedCategory = useCallback((category: TagCategory) => {
    setLockedCategories((prev) => toggled(prev, category))
    setLockedSlots((prev) => without(prev, slotsOf(category)))
  }, [])

  const basePromptTags = useMemo(
    () => Array.from(new Set(splitCommaSeparatedTags(basePrompt).map(normalizeTagForPack).filter(Boolean))),
    [basePrompt]
  )

  // The base's own tags per category: its card's, or the pasted prompt's.
  const ownBaseClassified = useMemo<Record<TagCategory, string[]>>(() => {
    if (baseCard) return classifyPostForPack(baseCard, effectiveOverrides)
    if (basePromptTags.length > 0) {
      return classifyBasePrompt(basePrompt, effectiveOverrides, promptCharacterTags).classified
    }
    return emptyClassifiedTags()
  }, [baseCard, basePrompt, basePromptTags, effectiveOverrides, promptCharacterTags])

  useEffect(() => {
    if (baseCard) {
      void enrichOverrides(collectPostTags([baseCard]))
    } else if (basePromptTags.length > 0) {
      void enrichOverrides(basePromptTags)
    }
  }, [baseCard, basePromptTags, enrichOverrides])

  // Raw character tags of the base, in on-post/on-prompt order.
  const characterTags = useMemo(() => {
    if (baseCard) {
      return Array.from(new Set(splitTags(baseCard.tag_string_character || '').map(normalizeTagForPack).filter(Boolean)))
    }
    return promptCharacterTags
  }, [baseCard, promptCharacterTags])

  // classifyPostForPack folds every character's traits into `appearance`, so a
  // multi-character base must be narrowed to ONE (lib/pack/character-focus.ts).
  const hasMultipleCharacters = characterTags.length > 1
  const focusCharacter = hasMultipleCharacters
    ? (chosenCharacter && characterTags.includes(chosenCharacter) ? chosenCharacter : null)
    : characterTags[0] ?? null
  const needsCharacterChoice = hasMultipleCharacters && focusCharacter === null
  /** Character tags the cleaner and the learning model see: just the kept one. */
  const focusedCharacterTags = useMemo(
    () => (focusCharacter ? [focusCharacter] : hasMultipleCharacters ? [] : characterTags),
    [focusCharacter, hasMultipleCharacters, characterTags]
  )
  /** A multi-character base's appearance tags narrowed to the kept character. */
  const focusAppearance = useCallback(
    (tags: string[]) => focusAppearanceOnCharacter(
      tags,
      characterTags,
      focusCharacter,
      focusCharacter ? characterProfiles[focusCharacter] : undefined
    ),
    [characterTags, focusCharacter, characterProfiles]
  )

  useEffect(() => {
    if (baseFromCharacter && focusCharacter) void loadCharacterTraits([focusCharacter])
  }, [baseFromCharacter, focusCharacter])
  const profileTags = useMemo(() => {
    if (!baseFromCharacter || !focusCharacter) return []
    const profile = traitProfileOf(traitData, focusCharacter)
    return profile ? Object.keys(profile).map(normalizeTagForPack).filter(Boolean) : []
  }, [baseFromCharacter, focusCharacter, traitData])
  useEffect(() => {
    if (profileTags.length > 0) void enrichOverrides(profileTags)
  }, [profileTags, enrichOverrides])

  /**
   * A cast member's profile look without what it borrows from the others: their traits
   * go, and of traits one person can't have together only the most frequent stays.
   */
  const cleanCastProfile = useCallback(
    (character: string, look: string[], others: string[][]) => {
      const profile = traitProfileOf(traitData, character) ?? {}
      const weight = (tag: string) => profile[tag] ?? profile[tag.replace(/ /g, '_')] ?? 0
      const relations = loadedTagRelations()
      return cleanProfileLook(look, weight, others, (kept, tag) =>
        new ConflictChecker(kept).check(tag) !== null ||
        (!!relations && kept.some((k) => excludes(relations, k, tag, { people: 1 }, ALL_EXCLUSIONS))))
    },
    [traitData]
  )
  /**
   * The identity a one-character pack keeps: what most of the character's solo posts show.
   * A named character falls back to their trait profile, then to the name alone; a card
   * base to the card itself, which the user can also choose (baseLook). A pasted prompt
   * keeps its own look, and a multi-character card goes through focusAppearance.
   */
  const typical = focusCharacter && !hasMultipleCharacters ? typicalLooks[focusCharacter] : undefined
  const typicalLookAvailable = !!baseCard && !!typical?.look.length
  // The look leaves out who is in the picture ("1girl"): a card says it, a named character's posts do.
  const characterIdentity = useMemo<{ look: string[]; subject: string[] } | null>(() => {
    if (!focusCharacter) return null
    if (baseFromCharacter) {
      if (typical?.look.length) return typical
      const profileLook = profileTags.length > 0 ? profileIdentity(focusCharacter, traitData.profiles, effectiveOverrides, traitData.aliases, tagBaseline) : []
      // In a cast the profile would lend them their partner's traits (it counts every post
      // they are in): only the name while their own solo posts load, then the cleaned profile.
      if (castExtras.length === 0) return { look: profileLook, subject: typical?.subject ?? [] }
      if (soloLookStatus[focusCharacter] !== 'none') return { look: [], subject: typical?.subject ?? [] }
      const others = castExtras.map((c) => typicalLooks[c]?.look ?? [])
      return { look: cleanCastProfile(focusCharacter, profileLook, others), subject: typical?.subject ?? [] }
    }
    if (!baseCard || baseLook !== 'typical' || !typical?.look.length) return null
    const subject = subjectTags(ownBaseClassified.appearance ?? [], new Set(characterTags), effectiveOverrides)
    return { look: typical.look, subject }
  }, [focusCharacter, baseFromCharacter, baseCard, baseLook, typical, profileTags, castExtras, soloLookStatus, typicalLooks, cleanCastProfile, traitData, effectiveOverrides, ownBaseClassified, characterTags, tagBaseline])
  // "solo" follows the pool, not the character: a pool of group scenes keeps it out of the base.
  // A trait the user wrote in "Always add" ("gigantic breasts") replaces the character's own.
  const identity = useMemo(
    () => characterIdentity && {
      look: lookYieldingTo(characterIdentity.look, splitCommaSeparatedTags(customBaseText)),
      subject: subjectForPool(characterIdentity.subject, soloShareOfPool),
    },
    [characterIdentity, soloShareOfPool, customBaseText]
  )
  // Signature accessories (headphones, glasses…) belong in Clothing, where they stay while it varies.
  const identityParts = useMemo(
    () => splitSignature(identity?.look ?? [], effectiveOverrides),
    [identity, effectiveOverrides]
  )
  const baseClassified = useMemo<Record<TagCategory, string[]>>(() => {
    if (!identity || !focusCharacter) return ownBaseClassified
    return {
      ...ownBaseClassified,
      appearance: Array.from(new Set([focusCharacter, ...identity.subject, ...identityParts.look])),
      clothing: Array.from(new Set([...(ownBaseClassified.clothing ?? []), ...identityParts.signature])),
    }
  }, [identity, focusCharacter, identityParts, ownBaseClassified])

  // Base tags minus the ones the user removed: what locks actually draw from.
  const keptBaseClassified = useMemo<Record<TagCategory, string[]>>(() => {
    if (excludedBaseTags.size === 0) return baseClassified
    const out = { ...baseClassified }
    ;(Object.keys(out) as TagCategory[]).forEach((cat) => {
      out[cat] = (out[cat] || []).filter((tag) => !excludedBaseTags.has(tag))
    })
    return out
  }, [baseClassified, excludedBaseTags])

  const toggleExcludedBaseTag = useCallback((tag: string) => {
    setExcludedBaseTags((prev) => toggled(prev, tag))
  }, [])

  const restoreExcludedBaseTags = useCallback((category?: TagCategory) => {
    setExcludedBaseTags((prev) => {
      if (prev.size === 0) return prev
      if (!category) return new Set()
      const own = new Set(baseClassified[category] || [])
      return new Set(Array.from(prev).filter((tag) => !own.has(tag)))
    })
  }, [baseClassified])

  const lockedTags = useMemo(() => {
    const tags: string[] = []
    const baseClassified = keptBaseClassified
    const tagsOf = (cat: TagCategory) =>
      cat === 'appearance' ? focusAppearance(baseClassified[cat] || []) : baseClassified[cat] || []
    // A pasted prompt's tags outside every category were typed on purpose: always keep
    // them. A card's "other" bucket is unclassified noise instead.
    if (!baseCard) tags.push(...(baseClassified.other || []))
    lockedCategories.forEach((cat) => {
      tags.push(...tagsOf(cat))
    })
    // Partially locked categories: base tags in locked slots stay constant. Tags with no
    // known slot are kept too: they can't vary there, so dropping them would lose them.
    PACK_AXES.forEach((cat) => {
      if (lockedCategories.has(cat)) return
      if (!slotsOf(cat).some((s) => lockedSlots.has(s))) return
      tagsOf(cat).forEach((tag) => {
        const slot = getTagSlotFromOverrides(tag, effectiveOverrides)?.slot
        if (!slot || lockedSlots.has(slot)) tags.push(tag)
      })
    })
    // The character's signature accessories stay while Clothing varies.
    tags.push(...pinnedTagsFor(identityParts.signature, 'clothing', { lockedCategories, excludedBaseTags, mutedSlots, axisMinCounts }, effectiveOverrides))
    // The character chips: a pinned tag goes in every prompt whatever its category says;
    // a dashed one is left to the sampling; traits added by hand are pinned.
    const own = focusCharacter ?? ''
    const keptCategoryTags = new Set(Array.from(lockedCategories).flatMap(tagsOf))
    const kept = classicKeptTags(
      tags,
      PACK_AXES.flatMap(tagsOf),
      (tag) => chipChoices.get(chipKey(own, tag)),
      (addedTraits.get(own) ?? []).filter((tag) => !excludedBaseTags.has(tag)),
      (tag) => keptCategoryTags.has(tag)
    )
    if (customBaseText.trim()) {
      kept.push(...splitCommaSeparatedTags(customBaseText).map(normalizeTagForPack))
    }
    // The added scenes' pinned tags, after the character's.
    kept.push(...classicIdeas.pinned)
    return Array.from(new Set(kept.filter(Boolean)))
  }, [keptBaseClassified, baseCard, lockedCategories, lockedSlots, effectiveOverrides, customBaseText, focusAppearance, identityParts, excludedBaseTags, mutedSlots, axisMinCounts, focusCharacter, chipChoices, addedTraits, classicIdeas])

  /** "Always add" tags as typed: finalizePackPrompt puts them first, underscores intact. */
  const alwaysAddTags = useMemo(() => parseAlwaysAddTags(customBaseText), [customBaseText])

  const setChipChoice = useCallback((character: string, tag: string, state: ChipState | null) => {
    setChipChoices((prev) => withEntry(prev, chipKey(character, tag), state))
  }, [])
  /** Adds traits to a character by hand, pinned. Returns the people-count tags it refused. */
  const addTraits = useCallback((character: string, text: string, home?: TagCategory): string[] => {
    const tags = splitCommaSeparatedTags(text).map(normalizeTagForPack).filter(Boolean)
    const refused = tags.filter(isCompositionPattern)
    const accepted = tags.filter((tag) => !isCompositionPattern(tag))
    if (accepted.length > 0) {
      setAddedTraits((prev) => new Map(prev).set(character, Array.from(new Set([...(prev.get(character) ?? []), ...accepted]))))
      // Added tags start pinned, even one the base already had dashed.
      setChipChoices((prev) => {
        const next = new Map(prev)
        accepted.forEach((tag) => next.set(chipKey(character, tag), 'pinned'))
        return next
      })
      if (home) setAddedHome((prev) => {
        const next = new Map(prev)
        accepted.forEach((tag) => next.set(tag, home))
        return next
      })
    }
    return refused
  }, [])
  /** Takes back a trait added by hand: it simply goes, it isn't "removed". */
  const removeTrait = useCallback((character: string, tag: string) => {
    setAddedTraits((prev) => new Map(prev).set(character, (prev.get(character) ?? []).filter((t) => t !== tag)))
    setChipChoice(character, tag, null)
  }, [setChipChoice])
  const chipStore = useMemo<CharacterChipStore>(
    () => ({ choices: chipChoices, added: addedTraits, setChoice: setChipChoice, addTraits, removeTrait }),
    [chipChoices, addedTraits, setChipChoice, addTraits, removeTrait]
  )
  const sceneIdeas = useMemo<SceneIdeaControls>(() => ({
    applied: appliedIdeas,
    states: ideaStates,
    add: (idea) => setAppliedIdeas((prev) => (prev.some((o) => o.id === idea.id) ? prev : [...prev, idea])),
    remove: (id) => {
      const idea = appliedIdeas.find((o) => o.id === id)
      if (!idea) return
      // The choices made on its tags go with it, unless another added scene has the tag.
      const own = new Set(sceneIdeaOwnTags(idea, appliedIdeas))
      setIdeaStates((prev) => {
        if (!Array.from(prev.keys()).some((tag) => own.has(tag))) return prev
        return new Map(Array.from(prev).filter(([tag]) => !own.has(tag)))
      })
      setAppliedIdeas((prev) => prev.filter((o) => o.id !== id))
    },
    setState: (tag, state) => setIdeaStates((prev) => withEntry(prev, tag, state)),
  }), [appliedIdeas, ideaStates])

  /**
   * Tags no Classic prompt may have: removed base tags and "Never include", each with its
   * qualified variants ("jewelry" also rules out "gold jewelry"), wherever they'd come from.
   * A tag the user also put in "Always add" stays: that text is theirs, as typed.
   */
  const classicNeverTags = useMemo(() => {
    const always = new Set(alwaysAddTags.map(normalizeTagForPack))
    return Array.from(new Set([...excludedBaseTags, ...splitCommaSeparatedTags(neverIncludeText).map(normalizeTagForPack), ...classicIdeas.never]))
      .filter((tag) => tag && !always.has(tag))
  }, [excludedBaseTags, neverIncludeText, alwaysAddTags, classicIdeas])
  const isNeverTag = useCallback(
    (tag: string) => {
      const t = normalizeTagForPack(tag)
      return classicNeverTags.some((never) => isQualifiedVariant(t, never))
    },
    [classicNeverTags]
  )

  // Scenes engine: the identity is the character's look and signature accessories.
  const sceneIdentityCandidates = useMemo(
    () => Array.from(new Set([...focusAppearance(baseClassified.appearance || []), ...identityParts.signature].filter(Boolean))),
    [focusAppearance, baseClassified, identityParts]
  )
  // In a cast, every look comes from posts that show the character alone, read once per
  // character: a pool searched for the mix rarely has any, and the static trait profile
  // counts every post they are in (a man mostly drawn with his wife would get her hair).
  useEffect(() => {
    if (castExtras.length > 0) void loadCharacterTraits(castExtras)
  }, [castExtras])
  const soloRequestedRef = useRef<Set<string>>(new Set())
  useEffect(() => {
    if (castExtras.length === 0) return
    const ratingFilter = packRatingToFilters(contentRating ?? 'sfw')[0]
    for (const character of [...(baseFromCharacter && focusCharacter ? [focusCharacter] : []), ...castExtras]) {
      const key = `${booruProvider}|${ratingFilter}|${character}`
      if (typicalLooks[character]?.look.length || soloRequestedRef.current.has(key)) continue
      soloRequestedRef.current.add(key)
      setSoloLookStatus((prev) => ({ ...prev, [character]: 'loading' }))
      void fetchSoloPosts({ tags: characterSearchTags(character, booruProvider), ratingFilter, provider: booruProvider })
        .then(async (posts) => {
          const [, vocabulary] = await Promise.all([enrichOverrides(collectPostTags(posts)), loadPackVocabulary()])
          const overrides = currentOverrides()
          const look = typicalLook(posts, character, overrides, tagBaselineOf(vocabulary), booruProvider)
          if (look?.length) {
            const subject = typicalSubject(posts, character, overrides, booruProvider) ?? []
            setTypicalLooks((prev) => ({ ...prev, [character]: { look, subject } }))
          }
          setSoloLookStatus((prev) => (look?.length ? omit(prev, character) : { ...prev, [character]: 'none' }))
        })
        .catch(() => {
          setSoloLookStatus((prev) => ({ ...prev, [character]: 'none' }))
        })
    }
  }, [castExtras, baseFromCharacter, focusCharacter, typicalLooks, booruProvider, contentRating, enrichOverrides, currentOverrides])
  const sceneCast = useMemo<SceneCastMember[]>(() => {
    const primaryRole = (character: string | null) =>
      (character && castRoles[character]) ||
      roleFromSubject(identity?.subject ?? sceneIdentityCandidates) ||
      (character ? roleFromProfile(traitProfileOf(traitData, character)) : null)
    const lookSourceOf = (character: string | null): CastLookSource =>
      character && typicalLooks[character]?.look.length ? 'solo' : character && soloLookStatus[character] === 'none' ? 'profile' : 'loading'
    const primary: SceneCastMember = {
      character: focusCharacter ?? '',
      candidates: sceneIdentityCandidates,
      role: primaryRole(focusCharacter),
      ...(castExtras.length > 0 && baseFromCharacter ? { lookSource: lookSourceOf(focusCharacter) } : {}),
    }
    if (!baseFromCharacter) return [primary]
    const others = castExtras.map((character): SceneCastMember => {
      const typicalOfThem = typicalLooks[character]
      const lookSource = lookSourceOf(character)
      const otherLooks = [focusCharacter, ...castExtras].filter((c): c is string => !!c && c !== character).map((c) => typicalLooks[c]?.look ?? [])
      const look = lookSource === 'solo'
        ? typicalOfThem?.look
        : lookSource === 'profile'
          ? cleanCastProfile(character, profileIdentity(character, traitData.profiles, effectiveOverrides, traitData.aliases, tagBaseline), otherLooks)
          : undefined
      return {
        character,
        candidates: castMemberLook(character, look),
        role: castMemberRole(castRoles[character], typicalOfThem?.subject, traitProfileOf(traitData, character)),
        lookSource,
      }
    })
    return [primary, ...others]
  }, [focusCharacter, sceneIdentityCandidates, identity, castRoles, baseFromCharacter, castExtras, typicalLooks, soloLookStatus, cleanCastProfile, traitData, effectiveOverrides, tagBaseline])

  const addCastMember = useCallback((raw: string): 'added' | 'duplicate' | 'full' | 'not-a-character-base' => {
    const character = normalizeTagForPack(raw)
    if (!baseFromCharacter || !focusCharacter) return 'not-a-character-base'
    const result = castAddition([focusCharacter, ...castExtras], character)
    if (result === 'added') setCastExtras([...castExtras, character])
    return result
  }, [baseFromCharacter, focusCharacter, castExtras])

  const removeCastMember = useCallback((character: string) => {
    if (character !== focusCharacter) {
      setCastExtras((prev) => prev.filter((c) => c !== character))
      return
    }
    const [next, ...rest] = castExtras
    if (!next) return
    // The next character becomes the base; the rest stay in the cast, with their roles.
    setBaseFromCharacter(next)
    setCastExtras(rest)
    setCastRoles(castRoles)
  }, [focusCharacter, castExtras, castRoles, setBaseFromCharacter])

  const setCastRole = useCallback((character: string, role: CastRole) => {
    setCastRoles((prev) => ({ ...prev, [character]: role }))
  }, [])

  const sceneBaseExtras = useMemo(() => {
    if (baseFromCharacter) return []
    const own = new Set(sceneIdentityCandidates)
    const tags = [...focusAppearance(ownBaseClassified.appearance || []), ...(ownBaseClassified.clothing || [])]
    return Array.from(new Set(tags.filter((tag) => tag && !own.has(tag))))
  }, [baseFromCharacter, sceneIdentityCandidates, focusAppearance, ownBaseClassified])
  const sceneBaseClothing = useMemo(
    () => (baseFromCharacter ? [] : (ownBaseClassified.clothing || []).filter((tag) => !excludedBaseTags.has(tag))),
    [baseFromCharacter, ownBaseClassified, excludedBaseTags]
  )
  const sceneBaseFixed = useMemo(() => (baseCard ? [] : keptBaseClassified.other || []), [baseCard, keptBaseClassified])

  const hasBase = !!baseCard || basePrompt.trim() !== ''

  const activeAxisCategories = useMemo(
    () => PACK_AXES.filter((cat) => (!hasBase ? true : !lockedCategories.has(cat))),
    [hasBase, lockedCategories]
  )

  // Learning contexts: per base character, then per provider, then global. Not recomputed on axis edits.
  const learningContextKeys = useMemo(
    () => contextKeysFor(booruProvider, focusedCharacterTags),
    [booruProvider, focusedCharacterTags]
  )

  const slotState = useMemo(() => ({ lockedSlots, mutedSlots }), [lockedSlots, mutedSlots])
  // The pools must not depend on axisTagModes' identity: the Variety preset effect rewrites
  // that object whenever axisMaxPerPrompt changes, which is derived from the pools (a loop).
  const bundleCategoriesKey = PACK_AXES.filter((cat) => axisTagModes[cat] === 'bundle').join(',')
  const bundleCategories = useMemo(
    () => new Set(bundleCategoriesKey ? bundleCategoriesKey.split(',') : []),
    [bundleCategoriesKey]
  )
  // Adult styles stay out of a safe-for-work pack, whatever the Outfit option allows.
  const libraryStyles = useMemo(
    () => (contentRating === 'sfw' ? outfitOptions.styles.filter((s) => !ADULT_OUTFIT_STYLES.includes(s)) : outfitOptions.styles),
    [contentRating, outfitOptions.styles]
  )
  const libraryOutfitCount = useMemo(
    () => {
      if (!clothingFromLibrary || outfitLibrary.length === 0) return null
      const styles = new Set(libraryStyles)
      return outfitLibrary.filter((o) => styles.has(o.style)).length
    },
    [clothingFromLibrary, outfitLibrary, libraryStyles]
  )
  const libraryDraw = useMemo(
    () => (clothingFromLibrary && outfitLibrary.length > 0
      ? outfitPackDraw(outfitLibrary, libraryStyles, outfitOptions.detail, librarySeed, LIBRARY_POOL_SIZE)
          .map(({ outfit, tags }) => ({ outfit, value: canonicalizeBundleTags(tags) }))
      : null),
    [clothingFromLibrary, outfitLibrary, libraryStyles, outfitOptions.detail, librarySeed]
  )
  const libraryPool = useMemo(
    () => (libraryDraw ? Array.from(new Set(libraryDraw.map((o) => o.value))) : null),
    [libraryDraw]
  )
  // Where each axis's candidates come from: the collected posts, or the library for clothing.
  const sourceValues = useCallback(
    (cat: TagCategory) => (cat === 'clothing' && clothingFromLibrary ? libraryPool ?? [] : axisValues[cat] || []),
    [clothingFromLibrary, libraryPool, axisValues]
  )
  // Dashed tags (dashed added traits, a scene idea's optional tags) join their category's
  // pool at generation, without showing in the rows. A scene's clothing ones stay out
  // while the clothing comes from the outfit library.
  const classicDashed = useMemo(() => {
    const own = focusCharacter ?? ''
    const categoryOf = (tag: string) => addedTraitCategory(tag, classifyTag(tag, effectiveOverrides), addedHome.get(tag))
    const byCategory = dashedAddedByCategory(
      (addedTraits.get(own) ?? []).filter((tag) => !excludedBaseTags.has(tag)),
      (tag) => chipChoices.get(chipKey(own, tag)),
      categoryOf
    )
    classicIdeas.dashed.forEach((tag) => {
      const cat = categoryOf(tag)
      if (cat === 'clothing' && clothingFromLibrary) return
      ;(byCategory[cat] ??= []).push(tag)
    })
    return byCategory
  }, [focusCharacter, addedTraits, excludedBaseTags, chipChoices, effectiveOverrides, addedHome, classicIdeas, clothingFromLibrary])
  // Sampled values in locked/muted slots are hidden, so the chips are exactly what can be
  // sampled. Manual values bypass the filter: hiding them would look like Add failed.
  const buildPools = useCallback(
    (state: { lockedSlots: ReadonlySet<string>; mutedSlots: ReadonlySet<string> }) => {
      const merged: Partial<Record<TagCategory, string[]>> = {}
      PACK_AXES.forEach((cat) => {
        let sampled = filterValuesBySlotState(cat, sourceValues(cat), state, effectiveOverrides)
        // Full sets under the minimum are dropped after slot trimming. Typed-in sets are exempt.
        if (bundleCategories.has(cat)) {
          const min = minSetTags[cat] ?? DEFAULT_MIN_SET_TAGS
          sampled = sampled.filter((v) => splitCommaSeparatedTags(v).length >= min)
        }
        const seen = new Set(sampled)
        const extraManual = (manualAxisValues[cat] || []).filter((v) => {
          if (seen.has(v)) return false
          seen.add(v)
          return true
        })
        if (sampled.length === 0 && extraManual.length === 0) return
        merged[cat] = [...sampled, ...extraManual]
      })
      return merged
    },
    [sourceValues, manualAxisValues, effectiveOverrides, bundleCategories, minSetTags]
  )
  const mergedAxisValues = useMemo(() => buildPools(slotState), [buildPools, slotState])

  const hiddenThinSets = useMemo(() => {
    const out: Partial<Record<TagCategory, number>> = {}
    PACK_AXES.forEach((cat) => {
      if (!bundleCategories.has(cat)) return
      const min = minSetTags[cat] ?? DEFAULT_MIN_SET_TAGS
      const trimmed = filterValuesBySlotState(cat, sourceValues(cat), slotState, effectiveOverrides)
      const hidden = trimmed.filter((v) => splitCommaSeparatedTags(v).length < min).length
      if (hidden > 0) out[cat] = hidden
    })
    return out
  }, [bundleCategories, minSetTags, sourceValues, slotState, effectiveOverrides])

  const setMinSetTags = useCallback((category: TagCategory, count: number) => {
    setMinSetTagsRaw((prev) => ({ ...prev, [category]: clampCount(count, 1, MAX_MIN_SET_TAGS) }))
  }, [])

  const axisSlotGroups = useMemo(() => {
    const out: Partial<Record<TagCategory, SlotGroup[]>> = {}
    PACK_AXES.forEach((cat) => {
      const vals = mergedAxisValues[cat]
      if (vals) out[cat] = groupValuesBySlot(cat, vals, effectiveOverrides)
    })
    return out
  }, [mergedAxisValues, effectiveOverrides])

  const axisSlotCounts = useMemo(() => {
    const unmuted = buildPools({ lockedSlots, mutedSlots: new Set<string>() })
    const out: Partial<Record<TagCategory, Record<string, number>>> = {}
    PACK_AXES.forEach((cat) => {
      const counts: Record<string, number> = {}
      groupValuesBySlot(cat, unmuted[cat] || [], effectiveOverrides).forEach(({ slot, values }) => {
        if (slot) counts[slot] = values.length
      })
      out[cat] = counts
    })
    return out
  }, [buildPools, lockedSlots, effectiveOverrides])

  const axisMaxRaw = useMemo(() => {
    // Tags every prompt keeps take part of their category's room: a varying category
    // picks fewer values next to pinned ones (at least one, so it stays on).
    const kept: Partial<Record<TagCategory, number>> = {}
    lockedTags.forEach((tag) => {
      const cat = classifyTag(tag, effectiveOverrides)
      if ((PACK_AXES as readonly string[]).includes(cat)) kept[cat as TagCategory] = (kept[cat as TagCategory] ?? 0) + 1
    })
    const out: Partial<Record<TagCategory, number>> = {}
    PACK_AXES.forEach((cat) => {
      const max = maxValuesPerPrompt(axisSlotGroups[cat] || [], cat)
      out[cat] = max > 0 && !lockedCategories.has(cat) ? Math.max(1, max - (kept[cat] ?? 0)) : max
    })
    return out
  }, [axisSlotGroups, lockedTags, effectiveOverrides, lockedCategories])
  // The Variety preset effect depends on the ceilings, and they depend (through the kept
  // tags) on the counts that effect sets: only a change of value may count as a change.
  const axisMaxKey = PACK_AXES.map((cat) => axisMaxRaw[cat] ?? 0).join(',')
  const axisMaxPerPrompt = useMemo(() => {
    const values = axisMaxKey.split(',').map(Number)
    return Object.fromEntries(PACK_AXES.map((cat, i) => [cat, values[i]])) as Partial<Record<TagCategory, number>>
  }, [axisMaxKey])

  const setVarietyLevel = useCallback(
    (level: VarietyLevel) => {
      const preset = varietyPreset(level, activeAxisCategories, axisMaxPerPrompt)
      setAxisTagModes((prev) => presetModes(prev, preset.axisTagModes))
      setAxisMinCounts((prev) => presetCounts(prev, preset.axisMinCounts))
      learning.setExplorationTemperature(preset.temperature)
      setVarietyLevelRaw(level)
    },
    [activeAxisCategories, axisMaxPerPrompt, learning]
  )

  // Re-applies the current preset when the active axes or their ceilings change, so a
  // newly active axis gets the preset's mode. No-op while 'custom' (manual edits win).
  /* eslint-disable react-hooks/set-state-in-effect -- axisTagModes/axisMinCounts are
     independent state (a manual edit makes them 'custom'), not derivable during render;
     this mirrors the preset onto them while varietyLevel isn't 'custom'. */
  useEffect(() => {
    if (varietyLevel === 'custom') return
    const preset = varietyPreset(varietyLevel, activeAxisCategories, axisMaxPerPrompt)
    setAxisTagModes((prev) => presetModes(prev, preset.axisTagModes))
    setAxisMinCounts((prev) => presetCounts(prev, preset.axisMinCounts))
    learning.setExplorationTemperature(preset.temperature)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [varietyLevel, activeAxisCategories, axisMaxPerPrompt])
  /* eslint-enable react-hooks/set-state-in-effect */

  // value -> category over mergedAxisValues. A value sampled into several axes keeps the
  // last category PACK_AXES visits.
  const axisValueCategory = useMemo(() => {
    const map = new Map<string, TagCategory>()
    PACK_AXES.forEach((cat) => {
      (mergedAxisValues[cat] || []).forEach((value) => map.set(value, cat))
    })
    return map
  }, [mergedAxisValues])

  /** The values the learning model credits: those of an active axis, with their category. */
  const learnedValues = useCallback(
    (values: string[]) => values.flatMap((value) => {
      const category = axisValueCategory.get(value)
      return category && (activeAxisCategories as TagCategory[]).includes(category) ? [{ category, value }] : []
    }),
    [axisValueCategory, activeAxisCategories]
  )

  // Suggested size from the proportions of the posts a prompt's values came from, sized
  // with the extension's own "Max long side" / strict-cap settings.
  const withResolution = useCallback((prompt: PackPrompt): PackPrompt => {
    const aspect = pickPromptAspect({
      values: prompt.values,
      categoryOf: (value) => axisValueCategory.get(value),
      aspectOf: (category, value) => {
        const aspect = axisAspects[category]?.[value]
        return aspect ? { aspect, count: axisCounts[category]?.[value] ?? 1 } : undefined
      },
      baseAspect: baseCard?.width && baseCard.height ? baseCard.width / baseCard.height : null,
      poolAspect,
    })
    if (!aspect) return prompt
    let prefs = { maxLongSide: 1536, strictCap: false }
    try {
      prefs = {
        maxLongSide: clampMaxLongSide(userPreferences.getMatchResolutionMaxLongSide()),
        strictCap: userPreferences.getMatchResolutionStrictCap(),
      }
    } catch {
      // Defaults above.
    }
    const resolution = resolutionForAspect(aspect, prefs)
    return resolution ? { ...prompt, ...resolution } : prompt
  }, [axisValueCategory, axisAspects, axisCounts, baseCard, poolAspect])

  // Library outfit behind each clothing value as the pool shows it (slot-trimmed), so a
  // prompt can carry its outfit id for the natural formats.
  const libraryOutfitByValue = useMemo(() => {
    const map = new Map<string, number>()
    libraryDraw?.forEach(({ outfit, value }) => {
      const shown = filterValuesBySlotState('clothing', [value], slotState, effectiveOverrides)[0]
      if (shown && !map.has(shown)) map.set(shown, outfit.id)
    })
    return map
  }, [libraryDraw, slotState, effectiveOverrides])

  const annotatePrompt = useCallback((prompt: PackPrompt): PackPrompt => {
    const sized = withResolution(prompt)
    const outfitId = prompt.values.map((v) => libraryOutfitByValue.get(v)).find((id) => id !== undefined)
    return outfitId === undefined ? sized : { ...sized, outfitId }
  }, [withResolution, libraryOutfitByValue])

  // Outfit sentences only matter to the natural-language formats.
  const { format: promptFormat } = usePromptFormat()
  const outfitDescriptions = useOutfitDescriptions(clothingFromLibrary && promptFormat !== 'tags' && outfitLibrary.length > 0)
  const outfitsById = useMemo(() => new Map<number, Outfit>(outfitLibrary.map((o) => [o.id, o])), [outfitLibrary])
  const naturalSourceOf = useCallback(
    (prompt: PackPrompt) => packNaturalSource(prompt, {
      provider: baseCard?._provider || booruProvider,
      character: focusCharacter,
      copyrights: baseCard?.tag_string_copyright || undefined,
      contentRating,
      baseRating: baseCard?.rating,
      outfits: outfitsById,
      descriptions: outfitDescriptions,
    }),
    [baseCard, booruProvider, focusCharacter, contentRating, outfitsById, outfitDescriptions]
  )

  const addAxisValue = useCallback((category: TagCategory, value: string) => {
    let normalized: string
    if (axisTagModes[category] === 'bundle' || value.includes(',')) {
      normalized = canonicalizeBundleTags(splitCommaSeparatedTags(value))
    } else {
      normalized = value.trim().toLowerCase().replace(/_/g, ' ')
    }
    if (!normalized) return
    setManualAxisValues((prev) => {
      const existing = prev[category] || []
      if (existing.includes(normalized)) return prev
      return { ...prev, [category]: [...existing, normalized] }
    })
    learning.recordFeedback({
      kind: 'value_added',
      contextKey: learningContextKeys,
      values: [{ category, value: normalized }],
    })
  }, [axisTagModes, learning, learningContextKeys])

  const removeAxisValue = useCallback((category: TagCategory, value: string) => {
    // A chip can come from either pool; a bundle chip may be the slot-filtered form of a
    // raw sampled bundle, so match on that form too.
    const matches = (v: string) =>
      v === value ||
      (v.includes(',') && filterValuesBySlotState(category, [v], slotState, effectiveOverrides)[0] === value)
    setAxisValuesRaw((prev) => {
      const existing = prev[category] || []
      if (!existing.some(matches)) return prev
      return { ...prev, [category]: existing.filter((v) => !matches(v)) }
    })
    setManualAxisValues((prev) => {
      const existing = prev[category] || []
      if (!existing.includes(value)) return prev
      return { ...prev, [category]: existing.filter((v) => v !== value) }
    })
    // A moderate negative signal, not a veto: it may just mean "too many chips".
    learning.recordFeedback({
      kind: 'value_removed',
      contextKey: learningContextKeys,
      values: [{ category, value }],
    })
  }, [learning, learningContextKeys, slotState, effectiveOverrides])

  // Samples right away, then once more if the slot lookup for the pool's uncovered tags
  // brings anything new. The generation counter drops that pass if a newer one started.
  const resampleGenRef = useRef(0)
  const resample = useCallback(
    (
      posts: BooruPost[],
      categories: readonly TagCategory[],
      modes: Partial<Record<TagCategory, AxisTagMode>>,
      fallbacks: Partial<Record<TagCategory, string[]>>,
      replaceAll: boolean
    ) => {
      const gen = ++resampleGenRef.current
      const apply = () => {
        const { values, counts, aspects } = sampleAxes(posts, categories, modes, currentOverrides(), fallbacks)
        setAxisValuesRaw((prev) => (replaceAll ? values : { ...prev, ...values }))
        setAxisCounts((prev) => (replaceAll ? counts : { ...prev, ...counts }))
        setAxisAspects((prev) => (replaceAll ? aspects : { ...prev, ...aspects }))
        const logs = posts.map(postAspectLog).filter((l): l is number => l !== null)
        if (logs.length > 0) setPoolAspect(medianAspect(logs))
        setSoloShareOfPool(poolSoloShare(posts))
      }
      apply()
      void enrichOverrides(collectPostTags(posts)).then((changed) => {
        if (changed && gen === resampleGenRef.current) apply()
      })
    },
    [currentOverrides, enrichOverrides]
  )

  /** 0 deactivates the category; clamped to the pool size in generatePackPrompts. */
  const setAxisMinCount = useCallback((category: TagCategory, minCount: number) => {
    const val = Number.isFinite(minCount) ? Math.floor(minCount) : 1
    const maxCeiling = axisTagModes[category] === 'bundle' ? MAX_MIN_PACKS_SLIDER : MAX_MIN_TAGS_SLIDER
    setAxisMinCounts((prev) => ({ ...prev, [category]: Math.max(0, Math.min(maxCeiling, val)) }))
    setVarietyLevelRaw('custom')
  }, [axisTagModes])

  const setAxisTagMode = useCallback(
    (category: TagCategory, mode: AxisTagMode) => {
      if (category === 'clothing') setClothingFromLibraryRaw(false)
      setAxisTagModes((prev) => ({ ...prev, [category]: mode }))
      if (mode === 'bundle') setAxisMinCounts((prev) => capBundleCounts(prev, [category]))
      setVarietyLevelRaw('custom')
      const posts = cachedPostsRef.current
      if (!posts || posts.length === 0) return
      resample(posts, [category], { [category]: mode }, cachedFallbacksRef.current, false)
    },
    [resample]
  )

  const setAllAxisTagModes = useCallback(
    (mode: AxisTagMode) => {
      const nextModes: Partial<Record<TagCategory, AxisTagMode>> = Object.fromEntries(PACK_AXES.map((cat) => [cat, mode]))
      setAxisTagModes(nextModes)
      if (mode === 'bundle') setAxisMinCounts((prev) => capBundleCounts(prev, PACK_AXES))
      setVarietyLevelRaw('custom')
      const posts = cachedPostsRef.current
      if (!posts || posts.length === 0) return
      resample(posts, PACK_AXES, nextModes, cachedFallbacksRef.current, true)
    },
    [resample]
  )

  const reseedAxis = useCallback(
    (category: TagCategory, posts: BooruPost[], fallbackValues: string[] = []) => {
      cachedPostsRef.current = posts
      // Re-sample on library clothing draws other outfits.
      if (category === 'clothing' && clothingFromLibrary) {
        setLibrarySeed((seed) => seed + 1)
        return
      }
      resample(posts, [category], axisTagModes, { [category]: fallbackValues }, false)
    },
    [resample, axisTagModes, clothingFromLibrary]
  )

  const reseedAllAxes = useCallback(
    (posts: BooruPost[], fallbacks: Partial<Record<TagCategory, string[]>> = {}) => {
      cachedPostsRef.current = posts
      cachedFallbacksRef.current = fallbacks
      resample(posts, PACK_AXES, axisTagModes, fallbacks, true)
      if (!baseCard && basePromptTags.length > 0) {
        // Only tags the booru lists as characters count: detectCharacterTags also accepts
        // appearance tags (1girl, long hair…), and the multi-character filter dropped them.
        const booruCharacters = new Set<string>()
        posts.forEach((post) => {
          splitTags(post.tag_string_character || '').forEach((t) => booruCharacters.add(normalizeTagForPack(t)))
        })
        const detected = detectCharacterTags(basePromptTags, posts, currentOverrides()).filter((t) => booruCharacters.has(t))
        // A character chosen by name is known already, even before any post of them turns up.
        if (!baseFromCharacter || detected.length > 0) setPromptCharacterTags(detected)
        setCharacterProfiles(detected.length > 1 ? buildSoloCharacterProfiles(posts, detected) : {})
      } else if (characterTags.length > 1) {
        setCharacterProfiles(buildSoloCharacterProfiles(posts, characterTags))
      }
      const lookOwners = baseCard ? characterTags : basePromptTags
      void loadPackVocabulary().then((vocabulary) => {
        const baseline = tagBaselineOf(vocabulary)
        const looks: Record<string, { look: string[]; subject: string[] }> = {}
        lookOwners.forEach((c) => {
          const look = typicalLook(posts, c, currentOverrides(), baseline, booruProvider)
          if (look?.length) looks[c] = { look, subject: typicalSubject(posts, c, currentOverrides(), booruProvider) ?? [] }
        })
        if (Object.keys(looks).length > 0) setTypicalLooks((prev) => ({ ...prev, ...looks }))
      })
    },
    [resample, axisTagModes, baseCard, basePromptTags, baseFromCharacter, currentOverrides, characterTags, booruProvider]
  )

  const setClothingFromLibrary = useCallback((on: boolean) => {
    setClothingFromLibraryRaw(on)
    if (on) setLibrarySeed((seed) => seed + 1)
  }, [])

  const setPromptCountClamped = useCallback((count: number) => {
    setPromptCount(clampCount(count, 1, MAX_PACK_PROMPTS))
  }, [])

  const setMinTotalTags = useCallback((count: number) => {
    setMinTotalTagsRaw(clampCount(count, 0, MAX_MIN_TOTAL_TAGS))
  }, [])

  // A locked category is "keep"; an unlocked one with a min count of 0 is "off".
  const categoryStates = useMemo(() => {
    const out = {} as Record<TagCategory, PackCategoryState>
    PACK_AXES.forEach((cat) => {
      out[cat] = lockedCategories.has(cat) ? 'keep' : (axisMinCounts[cat] ?? 1) === 0 ? 'off' : 'vary'
    })
    return out
  }, [lockedCategories, axisMinCounts])

  const setCategoryState = useCallback((category: TagCategory, state: PackCategoryState) => {
    if (state === 'keep') {
      if (!lockedCategories.has(category)) toggleLockedCategory(category)
      return
    }
    if (lockedCategories.has(category)) toggleLockedCategory(category)
    // "Off" also drops partial slot locks, so no base tag of this category survives.
    setLockedSlots((prev) => (state === 'off' ? without(prev, slotsOf(category)) : prev))
    const current = axisMinCounts[category] ?? 1
    if (state === 'off' && current !== 0) setAxisMinCount(category, 0)
    if (state === 'vary' && current === 0) setAxisMinCount(category, 1)
  }, [lockedCategories, toggleLockedCategory, axisMinCounts, setAxisMinCount])

  const slotStateOf = useCallback((slot: string): PackSlotState => {
    const cat = categoryOfSlot(slot)
    if ((cat && lockedCategories.has(cat)) || lockedSlots.has(slot)) return 'base'
    if (mutedSlots.has(slot)) return 'off'
    return 'vary'
  }, [lockedCategories, lockedSlots, mutedSlots])

  const setSlotState = useCallback((slot: string, state: PackSlotState) => {
    const current = slotStateOf(slot)
    if (current === state) return
    // toggleLockedSlot flips base <-> not-base (and un-mutes the slot).
    if (current === 'base' || state === 'base') toggleLockedSlot(slot)
    if (state === 'off') {
      setMutedSlots((prev) => (prev.has(slot) ? prev : new Set(prev).add(slot)))
    } else if (current === 'off') {
      setMutedSlots((prev) => without(prev, [slot]))
    }
  }, [slotStateOf, toggleLockedSlot])

  // What each varying axis can add to one prompt: for the estimate and the min-tags raise.
  const axisBudgets = useMemo(() => {
    const out: Partial<Record<TagCategory, AxisBudget>> = {}
    activeAxisCategories.forEach((cat) => {
      const vals = mergedAxisValues[cat]
      if (!vals || vals.length === 0) return
      const bundle = axisTagModes[cat] === 'bundle'
      const cap = bundle
        ? Math.min(MAX_MIN_PACKS_SLIDER, vals.length)
        : Math.min(vals.length, axisMaxPerPrompt[cat] || vals.length)
      const tagsPerPick = bundle
        ? vals.reduce((sum, v) => sum + splitCommaSeparatedTags(v).length, 0) / vals.length
        : 1
      out[cat] = { count: axisMinCounts[cat] ?? 1, cap, tagsPerPick }
    })
    return out
  }, [activeAxisCategories, mergedAxisValues, axisTagModes, axisMaxPerPrompt, axisMinCounts])

  const raisedAxisCounts = useMemo(
    () => raiseCountsForMinTotal(minTotalTags, lockedTags.length, axisBudgets),
    [minTotalTags, lockedTags.length, axisBudgets]
  )

  const rawEstimatedTags = useMemo(() => {
    const raised: Partial<Record<TagCategory, AxisBudget>> = {}
    ;(Object.keys(axisBudgets) as TagCategory[]).forEach((cat) => {
      raised[cat] = { ...axisBudgets[cat]!, count: raisedAxisCounts[cat] ?? axisBudgets[cat]!.count }
    })
    return estimateTagsPerPrompt(lockedTags.length, raised)
  }, [axisBudgets, raisedAxisCounts, lockedTags.length])
  // The estimate can't see what conflicts, slots and the cleaner take out, so once a pack
  // exists for these settings its own average is shown.
  const [measuredTags, setMeasuredTags] = useState<{ estimate: number; mean: number } | null>(null)
  const estimatedTagsPerPrompt = measuredTags && measuredTags.estimate === rawEstimatedTags ? measuredTags.mean : rawEstimatedTags

  // Measured relations: Classic draws values that fit together, bringing what a value requires.
  const excludeInputText = cleanOptions.excludeInput
  const relationArgs = useMemo(() => {
    const excluded = new Set([...excludedBaseTags, ...splitCommaSeparatedTags(excludeInputText ?? '').map(normalizeTagForPack)])
    return {
      rating: contentRating,
      offCategories: PACK_AXES.filter((cat) => categoryStates[cat] === 'off'),
      userExcluded: (tag: string) => excluded.has(normalizeTagForPack(tag)) || isNeverTag(tag),
    }
  }, [contentRating, categoryStates, excludedBaseTags, excludeInputText, isNeverTag])

  // Generator args shared by regenerate() and rerollPrompt(). Learned weights are read
  // on every call: the model is a mutable ref inside usePackLearning, not state.
  const buildGenerationArgs = useCallback(() => {
    const axes: Partial<Record<TagCategory, string[]>> = {}
    // A removed or never-included tag leaves the pool; a full set that has it is used without it.
    // `originOf` keeps each value's sampling weight.
    const originOf = new Map<string, string>()
    // A value every prompt keeps already can't vary: it leaves the pool.
    const keptNow = new Set(lockedTags.map(normalizeTagForPack))
    activeAxisCategories.forEach((cat) => {
      const pool = mergedAxisValues[cat] ?? []
      const extra = (classicDashed[cat] ?? []).filter((tag) => !pool.includes(tag))
      const stripped = withoutNeverTags(withoutKeptValues([...pool, ...extra], (tag) => keptNow.has(normalizeTagForPack(tag))), isNeverTag)
      stripped.originOf.forEach((from, value) => originOf.set(value, from))
      if (stripped.values.length > 0) axes[cat] = stripped.values
    })

    // Booru cross-post frequency combined with what was learned for this context.
    const axisWeights: Partial<Record<TagCategory, Record<string, number>>> = {}
    activeAxisCategories.forEach((cat) => {
      const vals = axes[cat]
      if (!vals || vals.length === 0) return
      const countsForCat = axisCounts[cat] || {}
      const valuesWithCounts = vals.map((v) => ({ value: v, count: countsForCat[originOf.get(v) ?? v] ?? 1 }))
      const weights = learning.weightsFor(learningContextKeys, cat, valuesWithCounts)
      axisWeights[cat] = Object.fromEntries(vals.map((v, i) => [v, weights[i]]))
    })

    // Counts raised toward the "Min tags per prompt" target (see raisedAxisCounts).
    const effectiveAxisMinCounts: Partial<Record<TagCategory, number>> = { ...axisMinCounts, ...raisedAxisCounts }

    return (rule: RatingRule, count: number) => ({
      lockedTags,
      axes,
      axisMinCounts: effectiveAxisMinCounts,
      axisWeights,
      count,
      maxPrompts: count,
      globalWeights,
      isGlobalWeightsEnabled,
      // The slot whitelist is already applied to the pools, where manual values are exempt.
      tagOverrides: effectiveOverrides,
      ...relationArgs,
      ...ratingRuleArgs(rule),
    })
  }, [activeAxisCategories, mergedAxisValues, classicDashed, axisCounts, learning, learningContextKeys, axisMinCounts, raisedAxisCounts, isNeverTag, lockedTags, globalWeights, isGlobalWeightsEnabled, effectiveOverrides, relationArgs])

  // The cleaner's exclude list with the never tags, so nothing brings them back at the end.
  const classicCleanOptions = useMemo(
    () => ({ ...cleanOptions, excludeInput: [cleanOptions.excludeInput, ...classicNeverTags].filter((t) => t && t.trim()).join(', ') }),
    [cleanOptions, classicNeverTags]
  )

  // Classic's chips: the base's tags of each category row, plus what was added by hand.
  const classicOwner = focusCharacter ?? ''
  const classicChips = useMemo<ClassicChipControls>(() => {
    const added = addedTraits.get(classicOwner) ?? []
    const addedByCategory: Partial<Record<TagCategory, string[]>> = {}
    added.forEach((tag) => {
      const cat = addedTraitCategory(tag, classifyTag(tag, effectiveOverrides), addedHome.get(tag))
      ;(addedByCategory[cat] ??= []).push(tag)
    })
    const dashed = new Set(added.filter((tag) => chipChoices.get(chipKey(classicOwner, tag)) === 'scene'))
    // A pin the user chose that contradicts another tag every prompt keeps: allowed, but said.
    const userPinned = new Set([...added.filter((tag) => !dashed.has(tag)), ...lockedTags.filter((tag) => chipChoices.get(chipKey(classicOwner, tag)) === 'pinned')])
    const conflicts = pinnedConflicts(lockedTags, userPinned, (tag, others) => new ConflictChecker(others, { rating: contentRating }).check(tag))
    const always = new Set(alwaysAddTags.map(normalizeTagForPack))
    return {
      addedByCategory,
      dashed,
      conflicts,
      keptByAlwaysAdd: Array.from(new Set([...excludedBaseTags, ...splitCommaSeparatedTags(neverIncludeText).map(normalizeTagForPack)])).filter((tag) => always.has(tag)),
      toggle: (tag: string) => setChipChoice(classicOwner, tag, lockedTags.includes(tag) ? 'scene' : 'pinned'),
      add: (category: TagCategory, text: string) => addTraits(classicOwner, text, category),
      remove: (tag: string) => removeTrait(classicOwner, tag),
    }
  }, [addedTraits, classicOwner, effectiveOverrides, addedHome, lockedTags, chipChoices, contentRating, alwaysAddTags, excludedBaseTags, neverIncludeText, setChipChoice, addTraits, removeTrait])

  // The last pass Scenes uses too: a generic tag yields to its qualified form, and tags
  // that refer to something the prompt lacks ("holding" with nothing held) go. The base stays.
  const coherentClassicPrompt = useCallback(
    (prompt: string) => coherentPromptTags(prompt.split(',').map((t) => t.trim()).filter(Boolean), { keep: lockedTags, overrides: effectiveOverrides }).join(', '),
    [lockedTags, effectiveOverrides]
  )

  /** A raw combination through the same cleaner every card uses, then the Classic passes. */
  const cleanClassicTags = useCallback(
    (tags: string[]) => {
      const cleaned = cleanSyntheticPrompt(
        tags,
        focusedCharacterTags,
        { ...classicCleanOptions, tagOverrides: effectiveOverrides, globalWeights, isGlobalWeightsEnabled, lockedTags },
        lockedTags
      )
      return cleaned && finalizePackPrompt(coherentClassicPrompt(cleaned), alwaysAddTags)
    },
    [focusedCharacterTags, classicCleanOptions, effectiveOverrides, globalWeights, isGlobalWeightsEnabled, lockedTags, coherentClassicPrompt, alwaysAddTags]
  )

  const regenerate = useCallback(() => {
    // A pack needs some constant tags: a base, or (no base) the "Always add" text.
    if (!hasBase && lockedTags.length === 0) {
      classicRequestRef.current++
      setGeneratedPrompts([])
      return
    }
    if (needsCharacterChoice) return
    const argsFor = buildGenerationArgs()

    // Over-generate (up to MAX_PACK_OVERGENERATE, not the user-facing MAX_PACK_PROMPTS) so
    // the near-duplicate filter has room and still reaches promptCount. It runs AFTER
    // cleaning, which can bring two combinations closer together.
    // The result keeps generatePackPrompts' order: never sort by a learned score, or
    // position bias feeds on itself.
    // The rating splits generation into passes (two for "both", interleaved); dedup is shared.
    const seen = new Set<string>()
    const dupFilter = new NearDuplicateFilter(DEFAULT_SIMILARITY_THRESHOLD, lockedTags)
    const cleanPass = ({ rule, count }: RatingPass, rawPrompts: PackPrompt[]): PackPrompt[] => {
      // Re-check after cleaning only when the generator could enforce it in the first place.
      const enforceRequired = rule === 'require' && rawPrompts.some((p) => promptHasExplicitTag(p.prompt))

      const cleaned: PackPrompt[] = []
      // Prompts the cleaner shrank below "Min tags per prompt": they only top the list up
      // (longest first) if not enough full-size ones survive.
      const short: PackPrompt[] = []
      for (const raw of rawPrompts) {
        if (cleaned.length >= count) break
        const prompt = cleanClassicTags(raw.prompt.split(',').map((t) => t.trim()).filter(Boolean))
        if (!prompt || seen.has(prompt)) continue
        if (enforceRequired && !promptHasExplicitTag(prompt)) continue
        if (minTotalTags > 0 && countPromptTags(prompt) < minTotalTags) {
          short.push({ prompt, values: raw.values, tagSlots: raw.tagSlots })
          continue
        }
        if (!dupFilter.tryAccept(prompt)) continue
        seen.add(prompt)
        cleaned.push({ prompt, values: raw.values, tagSlots: raw.tagSlots })
      }
      if (cleaned.length < count && short.length > 0) {
        short.sort((a, b) => countPromptTags(b.prompt) - countPromptTags(a.prompt))
        for (const p of short) {
          if (cleaned.length >= count) break
          if (seen.has(p.prompt) || !dupFilter.tryAccept(p.prompt)) continue
          seen.add(p.prompt)
          cleaned.push(p)
        }
      }
      return cleaned
    }
    // Generation runs in slices that let the page respond, within a work budget, so no
    // setup can freeze the tab; a newer Generate replaces a running one.
    const id = ++classicRequestRef.current
    const cancelled = () => classicRequestRef.current !== id
    void (async () => {
      const outputs: PackPrompt[][] = []
      for (const pass of ratingPasses(contentRating, promptCount)) {
        const raw = await generatePackPromptsAsync(argsFor(pass.rule, Math.min(pass.count * 3, MAX_PACK_OVERGENERATE)), { pause: yieldToPage, cancelled })
        if (raw === null || cancelled()) return
        outputs.push(cleanPass(pass, raw))
      }
      const cleaned = interleave(outputs).map(annotatePrompt)
      setGeneratedPrompts(cleaned)
      if (cleaned.length === 0) return
      const mean = Math.round(cleaned.reduce((sum, p) => sum + countPromptTags(p.prompt), 0) / cleaned.length)
      setMeasuredTags({ estimate: rawEstimatedTags, mean })
      // The "shown" signal, once per generation, for the values in the final list only:
      // raw candidates can hold values the cleaner dropped and the user never saw.
      const shown = new Map(cleaned.flatMap((p) => learnedValues(p.values)).map((v) => [`${v.category}:${v.value}`, v] as const))
      if (shown.size > 0) {
        learning.recordFeedback({
          kind: 'prompts_shown',
          contextKey: learningContextKeys,
          values: Array.from(shown.values()),
        })
      }
    })().catch((err) => console.error('Pack generation failed:', err))
  }, [hasBase, lockedTags, needsCharacterChoice, buildGenerationArgs, cleanClassicTags, minTotalTags, contentRating, promptCount, annotatePrompt, rawEstimatedTags, learnedValues, learning, learningContextKeys])

  // Re-rolling isn't a negative signal for the learning model, just "try again".
  const rerollPrompt = useCallback(
    (index: number): boolean => {
      if (index < 0 || index >= generatedPrompts.length) return false
      const argsFor = buildGenerationArgs()
      // A "both" pack keeps each row on the half it came from.
      const rule: RatingRule = contentRating === 'both'
        ? (promptHasExplicitTag(generatedPrompts[index].prompt) ? 'require' : 'forbid')
        : ratingPasses(contentRating, 1)[0].rule
      const rawCandidates = generatePackPrompts(argsFor(rule, 12))
      const others = generatedPrompts.filter((_, i) => i !== index).map((p) => p.prompt)
      const replacement = pickReplacement(rawCandidates, others, cleanClassicTags, lockedTags)
      if (!replacement) return false
      setGeneratedPrompts((prev) => prev.map((p, i) => (i === index ? annotatePrompt(replacement) : p)))
      return true
    },
    [generatedPrompts, buildGenerationArgs, contentRating, cleanClassicTags, lockedTags, annotatePrompt]
  )

  const recordPromptCopied = useCallback(
    (prompt: PackPrompt) => {
      if (prompt.values.length === 0) return
      const withCategory = learnedValues(prompt.values)
      if (withCategory.length === 0) return
      learning.recordFeedback({
        kind: 'prompt_copied',
        contextKey: learningContextKeys,
        values: withCategory,
      })
    },
    [learning, learningContextKeys, learnedValues]
  )

  const clearAll = useCallback(() => {
    setBaseCardRaw(null)
    setBasePromptRaw('')
    setPromptCharacterTags([])
    clearBaseDerived()
    setManualAxisValues({})
    setAxisMinCounts({ ...DEFAULT_AXIS_MIN_COUNTS })
    setAxisTagModes({})
    cachedPostsRef.current = []
    setCustomBaseText('')
    setAppliedIdeas([])
    setIdeaStates(new Map())
    setMinTotalTagsRaw(0)
    setLockedCategories(new Set<TagCategory>(['appearance']))
    setLockedSlots(new Set())
    setMutedSlots(new Set())
    setVarietyLevelRaw(DEFAULT_VARIETY_LEVEL)
    setPromptCount(DEFAULT_PROMPT_COUNT)
    setBaseFromCharacterFlag(false)
    setBaseLook('typical')
    setTypicalLooks({})
  }, [clearBaseDerived])

  // Persist the builder config, debounced 300ms so rapid edits coalesce into one write.
  const persistTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const skipFirstPersistRef = useRef(true)
  useEffect(() => {
    if (typeof window === 'undefined') return
    // The mount run would only re-write what was just read from storage.
    if (skipFirstPersistRef.current) {
      skipFirstPersistRef.current = false
      return
    }
    if (persistTimerRef.current) clearTimeout(persistTimerRef.current)
    const snapshot: PackModeConfigV2 = {
      lockedCategories: Array.from(lockedCategories),
      lockedSlots: Array.from(lockedSlots),
      mutedSlots: Array.from(mutedSlots),
      varietyLevel,
      axisTagModes: axisTagModesRaw,
      axisMinCounts,
      promptCount,
      manualAxisValues,
      minTotalTags,
      minSetTags,
      clothingFromLibrary,
      engine,
      sceneSettings,
      neverIncludeText,
    }
    persistTimerRef.current = setTimeout(() => {
      try {
        userPreferences.setPackModeConfigV2(snapshot)
      } catch {
        // Best-effort.
      }
    }, 300)
    return () => {
      if (persistTimerRef.current) clearTimeout(persistTimerRef.current)
    }
  }, [lockedCategories, lockedSlots, mutedSlots, varietyLevel, axisMinCounts, promptCount, manualAxisValues, axisTagModesRaw, minTotalTags, minSetTags, clothingFromLibrary, engine, sceneSettings, neverIncludeText])

  return {
    isPackMode,
    togglePackMode,
    enablePackMode,
    disablePackMode,

    baseCard,
    setBaseCard,

    basePrompt,
    setBasePrompt,
    setBaseFromCharacter,
    baseFromCharacter,
    baseLook,
    setBaseLook,
    typicalLookAvailable,
    hasBase,

    varietyLevel,
    setVarietyLevel,

    lockedCategories,

    lockedSlots,
    mutedSlots,
    axisSlotGroups,
    axisSlotCounts,
    axisMaxPerPrompt,
    effectiveTagOverrides: effectiveOverrides,

    baseClassified,
    hasMultipleCharacters,
    baseCharacters: characterTags,
    focusCharacter,
    setFocusCharacter: setChosenCharacter,
    needsCharacterChoice,
    lockedTags,
    activeAxisCategories,

    axisTagModes,
    setAxisTagMode,
    setAllAxisTagModes,
    clothingFromLibrary,
    setClothingFromLibrary,
    libraryOutfitCount,

    axisValues: mergedAxisValues,
    addAxisValue,
    removeAxisValue,
    reseedAxis,
    reseedAllAxes,

    axisMinCounts,
    setAxisMinCount,

    customBaseText,
    setCustomBaseText,

    excludedBaseTags,
    toggleExcludedBaseTag,
    restoreExcludedBaseTags,

    categoryStates,
    setCategoryState,
    slotStateOf,
    setSlotState,

    minTotalTags,
    setMinTotalTags,
    estimatedTagsPerPrompt,

    minSetTags,
    setMinSetTags,
    hiddenThinSets,

    promptCount,
    setPromptCount: setPromptCountClamped,

    contentRating,
    setContentRating,

    generatedPrompts,
    naturalSourceOf,
    regenerate,
    rerollPrompt,

    recordPromptCopied,
    explorationTemperature: learning.explorationTemperature,
    setExplorationTemperature: learning.setExplorationTemperature,
    resetLearning: learning.resetModel,

    clearAll,

    engine,
    setEngine,
    sceneSettings,
    setSceneSettings,
    sceneBaseExtras,
    sceneBaseClothing,
    sceneBaseFixed,
    neverIncludeText,
    setNeverIncludeText,
    chipStore,
    classicChips,
    sceneIdeas,
    activeSceneIdeas: activeIdeas,
    focusedCharacterTags,
    alwaysAddTags,
    sceneCast,
    addCastMember,
    removeCastMember,
    setCastRole,
    enrichTagSlots: enrichOverrides,
  }
}

/** The "Never include" text the classic builder starts with: the shared Never defaults. */
function sharedNeverText(config: PackModeConfigV2): string {
  try {
    return migratePackPreferences(userPreferences.getPackPreferences(), config).neverDefaults.join(', ')
  } catch {
    return config.neverIncludeText ?? ''
  }
}
