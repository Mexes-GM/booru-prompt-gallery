/**
 * Pure core for Bulk Send's "Synthetic" mode: builds N pack-style prompts from seed posts, with the search-bar tags
 * locked and the other axes varying, then runs each through the same cleaner pipeline real cards use.
 */
import { BooruPost } from "../booru/types"
import { TagCategory, classifyTags } from "../tag-classifier"
import { cleanPrompt, type CleanPromptOptions } from "../cleanPrompt"
import { applyWeights } from "../weight-utils"
import { resolveTagConflicts } from "../tag-conflicts"
import { splitCommaSeparatedTags, splitTags } from "../utils/tag-utils"
import { NearDuplicateFilter, DEFAULT_SIMILARITY_THRESHOLD } from "./prompt-similarity"
import {
  PACK_AXES,
  MAX_PACK_PROMPTS,
  MAX_PACK_OVERGENERATE,
  classifyPostForPack,
  extractAxisValues,
  generatePackPrompts,
  withAxisFallback,
  normalizeTagForPack,
  type PackPrompt,
} from './pack-generator'

/** Subset of UseCardPromptOptions (hooks/use-card-prompt.ts), duplicated to keep this module free of React hook types. */
export interface BulkSendCleanOptions {
  excludeInput: string
  addInput: string
  findInput?: string
  replaceInput?: string
  includeCharacters: boolean
  optimizeTags: boolean
  smartTagExclusion?: boolean
  /** Opt-in rules that guess from indirect signals (see derivePostPrompt). */
  experimentalPromptRules?: boolean
  tagOverrides?: Record<string, string>
  globalWeights?: Record<string, number>
  isGlobalWeightsEnabled?: boolean
  /** Fallback for cleanSyntheticPrompt's `lockedTags` argument. */
  lockedTags?: string[]
}

interface SyntheticBulkPrompt {
  /** Final cleaned prompt. */
  prompt: string
  /** The sampled axis values (pre-clean) behind this prompt. */
  values: string[]
}

/** Normalizes the search bar into the "locked tags" kept constant across every synthetic prompt. */
export function extractLockedTagsFromSearch(searchTags: string): string[] {
  const raw = splitCommaSeparatedTags(searchTags)
  const normalized = raw
    .map(normalizeTagForPack)
    // Drop booru meta-operators ("order:random", "score:>=50", "-tag") that don't belong in a prompt.
    .filter((t) => t && !t.includes(":") && !t.startsWith("-"))
  return Array.from(new Set(normalized)).filter(Boolean)
}

/**
 * Single "character folder name" for the current search, used by the extension's Auto-Downloading subfolders.
 * Returns null unless the search is locked to exactly one character tag.
 */
export function detectSearchCharacterName(
  searchTags: string,
  seedPosts: BooruPost[],
  tagOverrides: Record<string, string> = {}
): string | null {
  const lockedTags = extractLockedTagsFromSearch(searchTags)
  if (lockedTags.length === 0) return null

  const characterTags = detectCharacterTags(lockedTags, seedPosts, tagOverrides)
  if (characterTags.length !== 1) return null

  return characterTagToFolderName(characterTags[0])
}

/** "mona_(genshin_impact)" -> "mona (genshin impact)". */
export function characterTagToFolderName(characterTag: string): string {
  return characterTag.replace(/_/g, " ").trim()
}

/** Per-axis candidate pools from the seed posts, excluding values already in lockedTags. */
export function buildAxesFromSeedPosts(
  seedPosts: BooruPost[],
  lockedTags: string[],
  tagOverrides: Record<string, string> = {}
): Partial<Record<TagCategory, string[]>> {
  const lockedSet = new Set(lockedTags.map(normalizeTagForPack))
  const axes: Partial<Record<TagCategory, string[]>> = {}
  for (const category of PACK_AXES) {
    const sampled = extractAxisValues(seedPosts, category, tagOverrides).filter(
      (v) => !lockedSet.has(v)
    )
    if (sampled.length > 0) axes[category] = withAxisFallback(sampled, undefined)
  }
  return axes
}

/**
 * Best-effort detection of which locked tags are the character's identity (so `includeCharacters` behaves as for a real card):
 * it appears in a seed post's tag_string_character, or in classifyPostForPack's "appearance" bucket.
 */
export function detectCharacterTags(
  lockedTags: string[],
  seedPosts: BooruPost[],
  tagOverrides: Record<string, string> = {}
): string[] {
  const lockedSet = new Set(lockedTags.map(normalizeTagForPack))
  const characterTags = new Set<string>()

  for (const post of seedPosts) {
    // tag_string_character is space-separated with underscores inside tags; splitTags keeps normalized tags intact.
    const fromCharField = splitTags(post.tag_string_character || "").map(normalizeTagForPack).filter(Boolean)
    for (const t of fromCharField) {
      if (lockedSet.has(t)) characterTags.add(t)
    }

    const classified = classifyPostForPack(post, tagOverrides)
    for (const t of classified.appearance) {
      if (lockedSet.has(t)) characterTags.add(t)
    }
  }

  return Array.from(characterTags)
}

/** Runs one generated tag combination through the cleaner pipeline a real card uses, so cleaner settings apply as for a real post. */
export function cleanSyntheticPrompt(
  tags: string[],
  characterTags: string[],
  options: BulkSendCleanOptions,
  lockedTags?: string[]
): string {
  const effectiveLocked = (lockedTags && lockedTags.length > 0)
    ? lockedTags
    : (options.lockedTags && options.lockedTags.length > 0 ? options.lockedTags : [])

  const {
    excludeInput,
    addInput,
    findInput = "",
    replaceInput = "",
    includeCharacters,
    optimizeTags,
    smartTagExclusion = true,
    experimentalPromptRules = false,
    tagOverrides,
    globalWeights = {},
    isGlobalWeightsEnabled = false,
  } = options

  const excludeList = splitCommaSeparatedTags(excludeInput)
  const addList = splitCommaSeparatedTags(addInput)

  const finds = splitCommaSeparatedTags(findInput)
  const replaces = splitCommaSeparatedTags(replaceInput)
  const pairCount = Math.min(finds.length, replaces.length)
  const wordReplacements = Array.from({ length: pairCount }, (_, i) => ({
    find: finds[i],
    replace: replaces[i],
  }))

  const characterSet = new Set(characterTags.map(normalizeTagForPack))

  // Locked tags bypass destructive cleaner rules (optimizeTags, combineSharedNounTags, scenery reordering, exclude list).
  if (effectiveLocked.length > 0) {
    const activeLocked = includeCharacters === false
      ? effectiveLocked.filter((t) => !characterSet.has(normalizeTagForPack(t)))
      : effectiveLocked

    const lockedNormSet = new Set(activeLocked.map(normalizeTagForPack))

    const sampledTags = tags.filter((t) => !lockedNormSet.has(normalizeTagForPack(t)))
    const generalSampledTags = sampledTags.filter((t) => !characterSet.has(normalizeTagForPack(t)))

    const sharedOpts: CleanPromptOptions = {
      includeCharacters,
      includeCopyrights: false,
      optimizeTags,
      exclude: excludeList,
      addedTags: [],
      tagOverrides,
      backgroundMode: "keep",
      escapeOutput: false,
      wordReplacements,
      dropMultiPanelTags: experimentalPromptRules,
    }
    // Joined with commas: display-normalized names ("hatsune miku") would parse back as ONE tag if space-joined.
    const cleanedSampledContent = generalSampledTags.length > 0
      ? cleanPrompt(generalSampledTags.join(", "), "", characterTags.join(", "), "", sharedOpts)
      : ""

    const cleanedSampledList = cleanedSampledContent
      ? cleanedSampledContent
          .split(",")
          .map((t) => t.trim())
          .filter((t) => Boolean(t) && !lockedNormSet.has(normalizeTagForPack(t)))
      : []

    const combinedForConflictCheck = [...activeLocked, ...cleanedSampledList]
    const conflictResolution = !combinedForConflictCheck.length || addList.length === 0 || !smartTagExclusion
      ? { validTags: addList, conflictingTags: [] }
      : resolveTagConflicts(combinedForConflictCheck, addList, { experimental: experimentalPromptRules })

    const finalTags = [
      ...conflictResolution.validTags,
      ...activeLocked,
      ...cleanedSampledList,
    ]

    const baseContent = finalTags.join(", ")
    return isGlobalWeightsEnabled && baseContent ? applyWeights(baseContent, globalWeights) : baseContent
  }

  // Character tags go through the dedicated characterTags arg; general tags exclude them to avoid double counting.
  const generalTags = tags.filter((t) => !characterSet.has(normalizeTagForPack(t)))

  const sharedOpts: CleanPromptOptions = {
    includeCharacters,
    includeCopyrights: false,
    optimizeTags,
    exclude: excludeList,
    addedTags: [],
    tagOverrides,
    backgroundMode: "keep",
    escapeOutput: false,
    wordReplacements,
    dropMultiPanelTags: experimentalPromptRules,
  }
  const pureContent = cleanPrompt(generalTags.join(", "), "", characterTags.join(", "), "", sharedOpts)

  const conflictResolution = !pureContent || addList.length === 0 || !smartTagExclusion
    ? { validTags: addList, conflictingTags: [] }
    : resolveTagConflicts(pureContent.split(",").map((t) => t.trim()), addList, { experimental: experimentalPromptRules })

  const finalOpts: CleanPromptOptions = {
    ...sharedOpts,
    addedTags: conflictResolution.validTags,
  }
  const baseContent = cleanPrompt(generalTags.join(", "), "", characterTags.join(", "), "", finalOpts)

  return isGlobalWeightsEnabled && baseContent ? applyWeights(baseContent, globalWeights) : baseContent
}

/**
 * Over-generate, clean each prompt, exact-dedup, near-duplicate filter, cut at N. Shared by Synthetic Bulk Send and
 * `hooks/use-pack-mode.ts`'s `regenerate()`. Near-duplicates are filtered AFTER cleaning because cleaning can pull raw
 * combinations closer together; the exact-string `seen` check is a cheap short-circuit first.
 */
interface GenerateAndFilterPromptsArgs {
  lockedTags: string[]
  axes: Partial<Record<TagCategory, string[]>>
  /** Passed to cleanSyntheticPrompt as its characterTags. */
  characterTags: string[]
  count: number
  cleanOptions: BulkSendCleanOptions
  /** Minimum distinct values sampled per axis category. Pack Mode only. */
  axisMinCounts?: Partial<Record<TagCategory, number>>
  /** Per-axis sampling weights (learning model). Pack Mode only. */
  axisWeights?: Partial<Record<TagCategory, Record<string, number>>>
  /** Over-generate ceiling. */
  overGenerateCount: number
  /** Skips near-duplicate filtering when false (Bulk Send's "avoid similar prompts" toggle). Defaults to true. */
  filterNearDuplicates?: boolean
  similarityThreshold?: number
  rng?: () => number
}

export function generateAndFilterPrompts(args: GenerateAndFilterPromptsArgs): PackPrompt[] {
  const {
    lockedTags,
    axes,
    characterTags,
    count,
    cleanOptions,
    axisMinCounts,
    axisWeights,
    overGenerateCount,
    filterNearDuplicates = true,
    similarityThreshold = DEFAULT_SIMILARITY_THRESHOLD,
    rng,
  } = args

  const rawPrompts = generatePackPrompts({
    lockedTags,
    axes,
    axisMinCounts,
    axisWeights,
    count: overGenerateCount,
    maxPrompts: Math.min(overGenerateCount, MAX_PACK_OVERGENERATE),
    globalWeights: cleanOptions.globalWeights,
    isGlobalWeightsEnabled: cleanOptions.isGlobalWeightsEnabled,
    rng,
  })

  const seen = new Set<string>()
  const dupFilter = filterNearDuplicates ? new NearDuplicateFilter(similarityThreshold) : null
  const results: PackPrompt[] = []

  for (const raw of rawPrompts) {
    if (results.length >= count) break
    const tags = raw.prompt.split(",").map((t) => t.trim()).filter(Boolean)
    const prompt = cleanSyntheticPrompt(tags, characterTags, { ...cleanOptions, lockedTags }, lockedTags)
    if (!prompt || seen.has(prompt)) continue
    if (dupFilter && !dupFilter.tryAccept(prompt)) continue
    seen.add(prompt)
    results.push({ prompt, values: raw.values })
  }

  return results
}

/**
 * Builds up to `count` distinct cleaned synthetic prompts for the search query, seeded from `seedPosts`.
 * Returns fewer when the combination space can't support it; callers should report the actual number.
 */
export function buildSyntheticPrompts(
  seedPosts: BooruPost[],
  searchTags: string,
  count: number,
  cleanOptions: BulkSendCleanOptions,
  rng?: () => number
): SyntheticBulkPrompt[] {
  const lockedTags = extractLockedTagsFromSearch(searchTags)
  if (lockedTags.length === 0 && seedPosts.length === 0) return []

  const tagOverrides = cleanOptions.tagOverrides ?? {}
  const axes = buildAxesFromSeedPosts(seedPosts, lockedTags, tagOverrides)
  const characterTags = detectCharacterTags(lockedTags, seedPosts, tagOverrides)

  return generateAndFilterPrompts({
    lockedTags,
    axes,
    characterTags,
    count,
    cleanOptions,
    overGenerateCount: Math.min(count, MAX_PACK_PROMPTS),
    filterNearDuplicates: false,
    rng,
  })
}
