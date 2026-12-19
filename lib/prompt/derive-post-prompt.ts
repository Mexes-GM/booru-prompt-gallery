/**
 * Pure derivation of a card's final displayed prompt, shared by `useCardPrompt` and batch
 * callers (Bulk Send, Pack Mode) so they can never drift apart.
 */
import {
  type BooruPost,
  isAibooruPost,
  getPromptFromPost,
  removeLoRaTags as removeLoRaTagsUtil,
  removeQualityTags as removeQualityTagsUtil,
} from "@/lib/api-client"
import {
  cleanPrompt,
  normalize,
  META_TAGS_SET,
  type AppliedTagAppend,
  type AppliedWordReplacement,
  type TagAppendRule,
  type WordReplacementRule,
} from "@/lib/cleanPrompt"
import { type BackgroundMode, processBackgroundTags } from "@/lib/background-detector"
import { deriveBackgroundContext, type MatchStrictness } from "@/lib/background-context"
import { liveOutfitDescription, pickOutfit, swapOutfit, type OutfitSettings } from "@/lib/outfit-swap"
import { classifyTag } from "@/lib/tag-classifier"
import { applyWeights } from "@/lib/weight-utils"
import { resolveTagConflicts } from "@/lib/tag-conflicts"
import { relationRatingOf } from "@/lib/tag-relations"
import type { SiteSpelling } from "@/lib/prompt/site-spelling-loader"
import { splitCommaSeparatedTags } from "@/lib/utils/tag-utils"

export interface DerivePostPromptOptions {
  excludeInput: string
  addInput: string
  /** The search query; searched tags missing from the prompt are appended after `addInput`. */
  searchTags?: string
  /** Defaults to true. */
  autoAppendSearchTags?: boolean
  findInput?: string
  replaceInput?: string
  tagAppendRules?: TagAppendRule[]
  includeCharacters: boolean
  optimizeTags: boolean
  smartTagExclusion?: boolean
  /** Opt-in rules that guess from indirect signals (see ConflictOptions, dropMultiPanelTags). */
  experimentalPromptRules?: boolean
  prependAnimaArtist?: boolean
  removeLoRaTags?: boolean
  removeQualityTags?: boolean
  backgroundMode?: BackgroundMode
  simpleBackgroundReplacementTags?: string
  randomBackgroundPatterns?: boolean
  randomBackgroundIncludeGradients?: boolean
  detailedBackgroundsList?: string[][]
  /** How strictly Detailed Random gates its pick against the post's scene. */
  backgroundMatchStrictness?: MatchStrictness
  /** "Random outfit" settings; omitted or mode "keep" leaves clothing alone. */
  outfitSettings?: OutfitSettings
  tagOverrides?: Record<string, string>
  globalWeights?: Record<string, number>
  isGlobalWeightsEnabled?: boolean
  /**
   * Tags the image shows but the post lacks (underscore names, lib/added-tags.ts). They join
   * the general tags before cleaning, so every option treats them like any other tag. Ignored
   * on hand-written AI prompts.
   */
  datasetTags?: readonly string[]
  /**
   * Rewrites the post's tags in Danbooru's spelling (site-spelling-loader.ts), for sites that
   * spell them their own way. The searched tags are compared in that spelling too.
   */
  siteSpelling?: SiteSpelling | null
}

export interface DerivePostPromptResult {
  /** Tags of the outfit that replaced the post's clothing, or null. */
  outfitTags: string[] | null
  /** That outfit in sentences, for the natural-language formats; null without one or once its tags are excluded. */
  outfitDescription: string | null
  /** Final prompt (cleanPrompt + Smart Tag Exclusion + global weights). */
  displayContent: string
  /** The same without the added tags. */
  pureDisplayContent: string
  /** displayContent before global weights are applied. */
  baseContent: string
  /** pureDisplayContent before global weights are applied. */
  pureContent: string
  replacedTags: AppliedWordReplacement[]
  hasReplacements: boolean
  appendedTags: AppliedTagAppend[]
  hasAppends: boolean
  conflictingTags: { tag: string; reason: string }[]
  /** The dataset tags that made it into the final prompt (normalized, spaces). */
  datasetAddedTags: string[]
}

/**
 * Dataset tags not on the post, not excluded, not typed by the user and (with Smart Tag
 * Exclusion) not contradicting them, as underscore names.
 */
function selectDatasetTags(
  post: Pick<BooruPost, "tag_string" | "rating">,
  datasetTags: readonly string[] | undefined,
  { exclude, userTags, smartTagExclusion, experimental }: { exclude: Set<string>; userTags: string[]; smartTagExclusion: boolean; experimental: boolean },
): string[] {
  if (!datasetTags || datasetTags.length === 0) return []
  const postTags = (post.tag_string || "").split(/\s+/).map((t) => normalize(t)).filter(Boolean)
  const taken = new Set([...postTags, ...userTags])
  const candidates: string[] = []
  for (const raw of datasetTags) {
    const norm = normalize(raw)
    if (!norm || taken.has(norm) || exclude.has(norm)) continue
    taken.add(norm)
    candidates.push(norm)
  }
  if (candidates.length === 0) return []
  const kept = smartTagExclusion
    ? resolveTagConflicts([...postTags, ...userTags], candidates, { experimental, rating: relationRatingOf(post.rating) }).validTags
    : candidates
  return kept.map((t) => t.replace(/ /g, "_"))
}

function buildWordReplacements(findInput: string, replaceInput: string): WordReplacementRule[] {
  const finds = splitCommaSeparatedTags(findInput)
  const replaces = splitCommaSeparatedTags(replaceInput)
  return finds.slice(0, Math.min(finds.length, replaces.length)).map((find, i) => ({ find, replace: replaces[i] }))
}

/** A search query's prompt tags: no negated tags, metatags ("rating:general") or meta tags; normalized, unique. */
export function extractSearchPromptTags(searchTags?: string): string[] {
  if (!searchTags || !searchTags.trim()) return []
  const raw = splitCommaSeparatedTags(searchTags)
  const result: string[] = []
  const seen = new Set<string>()

  for (const tag of raw) {
    const trimmed = tag.trim()
    if (!trimmed || trimmed.startsWith("-") || trimmed.includes(":")) continue

    const normalized = normalize(trimmed.replace(/\\/g, ""))
    if (!normalized || META_TAGS_SET.has(normalized)) continue

    if (!seen.has(normalized)) {
      seen.add(normalized)
      result.push(normalized)
    }
  }

  return result
}

/** The post's character, series and artist names, spaced: never respelled. */
function postNames(post: BooruPost): Set<string> {
  const fields = [post.tag_string_character, post.tag_string_copyright, post.tag_string_artist]
  return new Set(fields.flatMap((field) => (field ?? "").split(/\s+/)).filter(Boolean).map((tag) => tag.toLowerCase().replace(/_/g, " ")))
}

/** cleanPrompt -> Smart Tag Exclusion (added tags vs. base) -> cleanPrompt with the resolved added tags -> global weights. */
export function derivePostPrompt(
  post: BooruPost,
  options: DerivePostPromptOptions
): DerivePostPromptResult {
  const {
    excludeInput,
    addInput,
    searchTags,
    autoAppendSearchTags = true,
    findInput = "",
    replaceInput = "",
    tagAppendRules = [],
    includeCharacters,
    optimizeTags,
    smartTagExclusion = true,
    experimentalPromptRules = false,
    prependAnimaArtist = false,
    removeLoRaTags,
    removeQualityTags,
    backgroundMode,
    simpleBackgroundReplacementTags,
    randomBackgroundPatterns = true,
    randomBackgroundIncludeGradients = true,
    detailedBackgroundsList,
    backgroundMatchStrictness,
    outfitSettings,
    tagOverrides,
    globalWeights = {},
    isGlobalWeightsEnabled = false,
    datasetTags,
    siteSpelling,
  } = options

  const excludeList = splitCommaSeparatedTags(excludeInput)
  const addList = splitCommaSeparatedTags(addInput)
  const wordReplacements = buildWordReplacements(findInput, replaceInput)
  const isAiPost = isAibooruPost(post)
  const respell = !isAiPost && siteSpelling
    ? (tags: string) => siteSpelling(tags, tagOverrides ?? {}, postNames(post))
    : null
  const searched = autoAppendSearchTags ? extractSearchPromptTags(searchTags) : []
  const searchPromptTags = respell && searched.length > 0
    ? [...new Set(searched.map((tag) => respell(tag.replace(/ /g, "_")).replace(/_/g, " ")))]
    : searched

  let aiPrompt = isAiPost ? getPromptFromPost(post) : null
  if (aiPrompt && removeLoRaTags) aiPrompt = removeLoRaTagsUtil(aiPrompt)
  if (aiPrompt && removeQualityTags) aiPrompt = removeQualityTagsUtil(aiPrompt)

  // These options are hidden on Aibooru posts, so they must not apply there either.
  const effectiveIncludeCharacters = isAiPost ? false : includeCharacters
  const effectiveOptimizeTags = isAiPost ? false : optimizeTags
  const effectiveSmartTagExclusion = isAiPost ? false : smartTagExclusion
  const effectivePrependAnimaArtist = isAiPost ? false : prependAnimaArtist
  const effectiveExperimental = isAiPost ? false : experimentalPromptRules

  const normTag = (t: string) => normalize(t.replace(/\\/g, ""))
  const excludeListSet = new Set(excludeList.map(normTag).filter(Boolean))
  const datasetExtra = isAiPost ? [] : selectDatasetTags(post, datasetTags, {
    exclude: excludeListSet,
    userTags: [...addList, ...searchPromptTags].map(normTag).filter(Boolean),
    smartTagExclusion: effectiveSmartTagExclusion,
    experimental: effectiveExperimental,
  })
  const postTags = respell ? respell(post.tag_string) : post.tag_string
  const tagString = datasetExtra.length > 0 ? `${postTags} ${datasetExtra.join(" ")}` : postTags
  const datasetSet = new Set(datasetExtra.map((t) => normalize(t)))

  // Base pipeline with the background kept and no added tags, to resolve conflicts against.
  const sharedOpts = {
    includeCharacters: effectiveIncludeCharacters, includeCopyrights: false, optimizeTags: effectiveOptimizeTags,
    exclude: excludeList, addedTags: [] as string[], tagOverrides,
    backgroundMode: "keep" as BackgroundMode, simpleBackgroundReplacementTags,
    escapeOutput: false, metaTags: post.tag_string_meta,
    dropMultiPanelTags: effectiveExperimental,
    wordReplacements,
    tagAppendRules,
  }
  const sharedCleaned = aiPrompt
    ? cleanPrompt(aiPrompt, "", "", "", sharedOpts)
    : cleanPrompt(tagString, post.tag_string_artist, post.tag_string_character, post.tag_string_copyright, sharedOpts)

  // Derived once from sharedCleaned (which keeps the original scenery) so both pipelines
  // below pick the same background.
  const backgroundContext = backgroundMode === "detailed_random"
    ? deriveBackgroundContext({
        tags: sharedCleaned ? sharedCleaned.split(",").map((t) => t.trim()).filter(Boolean) : [],
        rating: post.rating,
      })
    : undefined

  // Picked once for the same reason; hand-written AI prompts are left as written.
  const picked = aiPrompt || !sharedCleaned
    ? null
    : pickOutfit(sharedCleaned.split(",").map((t) => t.trim()).filter(Boolean), outfitSettings, post.id)
  const outfit = picked?.tags ?? null

  const applyBackground = (content: string): string => {
    if (!content) return content
    if (outfit) content = swapOutfit(content.split(",").map((t) => t.trim()), outfit, tagOverrides).join(", ")
    if (backgroundMode === "keep" || backgroundMode === undefined) return content
    const tags = content.split(",").map((t) => t.trim())
    const processed = processBackgroundTags(
      tags, backgroundMode, simpleBackgroundReplacementTags, tagOverrides,
      { patternsEnabled: randomBackgroundPatterns, includeGradients: randomBackgroundIncludeGradients },
      detailedBackgroundsList, post.id, backgroundContext, backgroundMatchStrictness
    )
    return processed.join(", ")
  }

  const pureContent = applyBackground(sharedCleaned)

  // Searched tags missing from the prompt go after the user's added tags.
  const pureContentSet = new Set(pureContent ? pureContent.split(",").map(normTag).filter(Boolean) : [])
  const addListSet = new Set(addList.map(normTag).filter(Boolean))

  const missingSearchTags: string[] = []
  for (const searchedTag of searchPromptTags) {
    const norm = normTag(searchedTag)
    if (!norm || excludeListSet.has(norm) || addListSet.has(norm) || pureContentSet.has(norm)) continue
    // The outfit replaced the clothes the search asked for.
    if (outfit && classifyTag(norm, tagOverrides) === "clothing") continue
    missingSearchTags.push(searchedTag)
  }

  const effectiveAddedTags = [...addList, ...missingSearchTags]

  const conflictResolution = (!pureContent || effectiveAddedTags.length === 0 || !effectiveSmartTagExclusion)
    ? { validTags: effectiveAddedTags, conflictingTags: [] }
    // Checked against the post's own tags: a dataset guess never blocks a tag the user asked for.
    : resolveTagConflicts(pureContent.split(",").map((t) => t.trim()).filter((t) => !datasetSet.has(normalize(t))), effectiveAddedTags, { experimental: effectiveExperimental, rating: relationRatingOf(post.rating) })

  const firstArtistTag = (() => {
    if (!effectivePrependAnimaArtist) return undefined
    const raw = post.tag_string_artist?.trim().split(/\s+/).filter(Boolean)[0]
    return raw ? raw.replace(/_/g, " ") : undefined
  })()

  let captured: AppliedWordReplacement[] = []
  let capturedAppends: AppliedTagAppend[] = []
  const opts = {
    includeCharacters, includeCopyrights: false, optimizeTags,
    exclude: excludeList, addedTags: conflictResolution.validTags, tagOverrides,
    backgroundMode, simpleBackgroundReplacementTags,
    randomBackgroundPatterns, randomBackgroundIncludeGradients, detailedBackgroundsList,
    backgroundSeed: post.id,
    backgroundContext,
    backgroundMatchStrictness,
    outfitTags: outfit,
    metaTags: post.tag_string_meta,
    dropMultiPanelTags: effectiveExperimental,
    wordReplacements,
    tagAppendRules,
    prependArtistTag: firstArtistTag,
    onWordReplacementsApplied: (applied: AppliedWordReplacement[]) => { captured = applied },
    onTagAppendsApplied: (applied: AppliedTagAppend[]) => { capturedAppends = applied },
  }
  const baseContent = aiPrompt
    ? cleanPrompt(aiPrompt, "", "", "", opts)
    : cleanPrompt(tagString, post.tag_string_artist, post.tag_string_character, post.tag_string_copyright, opts)

  const displayContent = isGlobalWeightsEnabled && baseContent
    ? applyWeights(baseContent, globalWeights)
    : baseContent

  const pureDisplayContent = isGlobalWeightsEnabled && pureContent
    ? applyWeights(pureContent, globalWeights)
    : pureContent

  const datasetAddedTags = datasetSet.size === 0 || !baseContent
    ? []
    : baseContent.split(",").map(normTag).filter((t) => datasetSet.has(t))

  return {
    datasetAddedTags,
    displayContent,
    pureDisplayContent,
    baseContent,
    pureContent,
    replacedTags: captured,
    hasReplacements: captured.length > 0,
    appendedTags: capturedAppends,
    hasAppends: capturedAppends.length > 0,
    conflictingTags: conflictResolution.conflictingTags,
    outfitTags: outfit,
    // Only while the outfit's tags are still in the prompt (an exclusion can take them out).
    outfitDescription: liveOutfitDescription(baseContent, outfit, picked?.description ?? null) ?? null,
  }
}
