"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import {
  type BooruPost,
  isAibooruPost,
  getPromptFromPost,
} from "@/lib/api-client"
import { cleanPrompt, type TagAppendRule } from "@/lib/cleanPrompt"
import { type BackgroundMode } from "@/lib/background-detector"
import { type MatchStrictness } from "@/lib/background-context"
import { type OutfitSettings } from "@/lib/outfit-swap"
import { classifyTags, computeRichnessScore, type ClassifiedTags, type RichnessScore } from "@/lib/tag-classifier"
import { splitCommaSeparatedTags } from "@/lib/utils/tag-utils"
import { derivePostPrompt, type DerivePostPromptResult } from "@/lib/prompt/derive-post-prompt"
import { useTagRelations } from "@/hooks/use-tag-relations"
import { useDatasetTags } from "@/hooks/use-dataset-tags"
import { getSiteSpelling, loadSiteSpelling, usesSiteSpelling, type SiteSpelling } from "@/lib/prompt/site-spelling-loader"

// Cards in the virtualized grid remount when scrolled back into view. The last result per post
// object (stable across pages) is reused while every input is unchanged. Random background modes
// are not cached: their output is meant to differ between derivations.
const derivedByPost = new WeakMap<BooruPost, { deps: readonly unknown[]; value: DerivePostPromptResult }>()

function sameDeps(a: readonly unknown[], b: readonly unknown[]) {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) if (!Object.is(a[i], b[i])) return false
  return true
}

export interface UseCardPromptArgs {
  post: BooruPost
  tagCounts?: Record<string, number>
  excludeInput: string
  addInput: string
  /** Search-bar query. Missing searched tags are appended after addInput. */
  searchTags?: string
  /** Whether missing search-bar tags get auto-appended. Defaults to true. */
  autoAppendSearchTags?: boolean
  /** Find & Replace "find" list (comma-separated, paired by index with replaceInput). */
  findInput?: string
  /** Find & Replace "replace" list (comma-separated, paired by index with findInput). */
  replaceInput?: string
  /** Grouped exact-match rules that append tags without replacing the source tag. */
  tagAppendRules?: TagAppendRule[]
  includeCharacters: boolean
  optimizeTags: boolean
  smartTagExclusion?: boolean
  /** Opt-in prompt rules that guess from indirect signals (see derivePostPrompt). */
  experimentalPromptRules?: boolean
  /** Prepends the post's first artist tag as "@artist," (Anima Pencil-XL family). No-op without an artist tag. */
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
  /** "Random outfit" bundle (see useOutfitSettings); undefined keeps clothing. */
  outfitSettings?: OutfitSettings
  tagOverrides?: Record<string, string>
  globalWeights?: Record<string, number>
  isGlobalWeightsEnabled?: boolean
  /** The card's booru, for the added-tags dataset (Danbooru only). */
  provider?: string
  /** "Fill in missing tags": add the dataset's tags to Danbooru posts. Off unless passed. */
  datasetTagsEnabled?: boolean
  /** Rewrite Rule34 and e621 tags in Danbooru's spelling. Defaults to true. */
  danbooruSpelling?: boolean
  /** Called when the displayed prompt changes substantially (new post/filters) so the caller can reset local edits. */
  onBaseContentChange?: () => void
}

/** The "prompt settings" subset of UseCardPromptArgs: everything except the per-card pieces, so shells can spread one settings bundle into each card. */
export type UseCardPromptOptions = Omit<
  UseCardPromptArgs,
  "post" | "tagCounts" | "globalWeights" | "isGlobalWeightsEnabled" | "onBaseContentChange" | "provider"
>

/** The Danbooru respelling while `wanted`, once its table has loaded (the card re-derives then). */
function useSiteSpelling(wanted: boolean): SiteSpelling | null {
  const [spelling, setSpelling] = useState<SiteSpelling | null>(getSiteSpelling)
  useEffect(() => {
    if (!wanted || spelling) return
    let active = true
    loadSiteSpelling().then((loaded) => { if (active) setSpelling(() => loaded) }).catch(() => {})
    return () => { active = false }
  }, [wanted, spelling])
  return wanted ? spelling ?? getSiteSpelling() : null
}

/** Derives the full prompt pipeline for a single masonry card (cleanPrompt, background, conflict resolution, global weights, tag classification). */
export function useCardPrompt({
  post,
  tagCounts,
  excludeInput,
  addInput,
  searchTags,
  autoAppendSearchTags = true,
  findInput = "",
  replaceInput = "",
  tagAppendRules,
  includeCharacters,
  optimizeTags,
  smartTagExclusion = true,
  experimentalPromptRules = false,
  prependAnimaArtist = false,
  removeLoRaTags,
  removeQualityTags,
  backgroundMode,
  simpleBackgroundReplacementTags,
  randomBackgroundPatterns = false,
  randomBackgroundIncludeGradients = true,
  detailedBackgroundsList,
  backgroundMatchStrictness,
  outfitSettings,
  tagOverrides,
  globalWeights = {},
  isGlobalWeightsEnabled = false,
  provider,
  datasetTagsEnabled = false,
  danbooruSpelling = true,
  onBaseContentChange,
}: UseCardPromptArgs) {
  const excludeList = useMemo(() => splitCommaSeparatedTags(excludeInput), [excludeInput])

  // The derivation lives in the hook-free derivePostPrompt so Bulk Send's "Real posts" mode runs
  // the exact same pipeline. Smart Tag Exclusion needs measured relations only when there are
  // tags to add (searched tags appended alone use the built-in rules); it recomputes when they load.
  const relations = useTagRelations(smartTagExclusion && addInput.trim() !== "", "idle")
  // Requested on mount (the grid only mounts cards near the viewport); re-derives on arrival.
  const datasetTags = useDatasetTags(post, provider, datasetTagsEnabled)
  const siteSpelling = useSiteSpelling(danbooruSpelling && usesSiteSpelling(post._provider || provider))
  const derivationDeps = [
    relations, datasetTags, siteSpelling,
    excludeInput, addInput, searchTags, autoAppendSearchTags, findInput, replaceInput, tagAppendRules,
    includeCharacters, optimizeTags, smartTagExclusion, experimentalPromptRules, prependAnimaArtist,
    removeLoRaTags, removeQualityTags,
    backgroundMode, simpleBackgroundReplacementTags,
    randomBackgroundPatterns, randomBackgroundIncludeGradients, detailedBackgroundsList,
    backgroundMatchStrictness, outfitSettings,
    tagOverrides, globalWeights, isGlobalWeightsEnabled,
  ]
  const cacheable = !randomBackgroundPatterns && backgroundMode !== "random" && backgroundMode !== "detailed_random"
  const derived = useMemo(() => {
    if (cacheable) {
      const hit = derivedByPost.get(post)
      if (hit && sameDeps(hit.deps, derivationDeps)) return hit.value
    }
    const value = derivePostPrompt(post, {
      excludeInput, addInput, searchTags, autoAppendSearchTags, findInput, replaceInput, tagAppendRules,
      includeCharacters, optimizeTags, smartTagExclusion, experimentalPromptRules, prependAnimaArtist,
      removeLoRaTags, removeQualityTags,
      backgroundMode, simpleBackgroundReplacementTags,
      randomBackgroundPatterns, randomBackgroundIncludeGradients, detailedBackgroundsList,
      backgroundMatchStrictness, outfitSettings,
      tagOverrides, globalWeights, isGlobalWeightsEnabled,
      datasetTags,
      siteSpelling,
    })
    if (cacheable) derivedByPost.set(post, { deps: derivationDeps, value })
    return value
    // derivationDeps is both the dependency list and the cache key.
    // eslint-disable-next-line react-hooks/exhaustive-deps, react-hooks/use-memo
  }, [post, ...derivationDeps])

  const {
    displayContent,
    pureDisplayContent,
    baseContent,
    pureContent,
    replacedTags,
    hasReplacements,
    appendedTags,
    hasAppends,
    conflictingTags: conflictResolutionConflictingTags,
    outfitTags,
    outfitDescription,
    datasetAddedTags,
  } = derived

  const isAiPost = isAibooruPost(post)
  const aiPromptForTeach = isAiPost ? getPromptFromPost(post) : null

  // Find & Replace rules, for the Teach-modal pipeline only (derivePostPrompt builds its own).
  const wordReplacements = useMemo(() => {
    const finds = splitCommaSeparatedTags(findInput)
    const replaces = splitCommaSeparatedTags(replaceInput)
    const pairCount = Math.min(finds.length, replaces.length)
    const rules: { find: string; replace: string }[] = []
    for (let i = 0; i < pairCount; i++) {
      rules.push({ find: finds[i], replace: replaces[i] })
    }
    return rules
  }, [findInput, replaceInput])

  // Fires on displayContent, not on global-weight changes.
  useEffect(() => {
    onBaseContentChange?.()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [displayContent])

  // Danbooru's escaping: backslashes first (so they aren't misread as part of an escaped paren),
  // then parens, e.g. "hakurei_reimu_(cosplay)" -> "hakurei reimu \(cosplay\)".
  const characterTagsArray = useMemo(() => (post.tag_string_character ? post.tag_string_character.split(' ') : [])
    .map(t => t.replace(/_/g, ' ').toLowerCase().replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)")), [post.tag_string_character])

  // Lazy: only computed when the Teach modal opens.
  const getClassifiedTeachTags = useCallback(() => {
    const raw = aiPromptForTeach
      ? cleanPrompt(aiPromptForTeach, "", "", "", {
        includeCharacters, includeCopyrights: false, optimizeTags: false,
        exclude: excludeList, tagOverrides,
        backgroundMode: 'keep', simpleBackgroundReplacementTags,
        escapeOutput: false, metaTags: post.tag_string_meta,
        wordReplacements,
        tagAppendRules,
      })
      : cleanPrompt(post.tag_string, post.tag_string_artist, post.tag_string_character, post.tag_string_copyright, {
        includeCharacters, includeCopyrights: false, optimizeTags: false,
        exclude: excludeList, tagOverrides,
        backgroundMode: 'keep', simpleBackgroundReplacementTags,
        escapeOutput: false, metaTags: post.tag_string_meta,
        wordReplacements,
        tagAppendRules,
      })
    const teachTags = raw ? raw.split(',').map(t => t.trim()) : []
    const normalizeForMatch = (s: string) => s.toLowerCase().replace(/_/g, " ").replace(/\\(?=[()\\])/g, "").trim()
    const charTagsSet = new Set(characterTagsArray.map(normalizeForMatch))
    const filteredTags = teachTags.filter(t => !charTagsSet.has(normalizeForMatch(t)))
    return classifyTags(filteredTags, tagOverrides, [])
  }, [aiPromptForTeach, post.tag_string, post.tag_string_artist, post.tag_string_character, post.tag_string_copyright, post.tag_string_meta, includeCharacters, excludeList, tagOverrides, simpleBackgroundReplacementTags, characterTagsArray, wordReplacements, tagAppendRules])

  // Uses pureDisplayContent so added tags don't inflate the category counts.
  const tagsForClassification = useMemo(() => pureDisplayContent ? pureDisplayContent.split(',').map(t => t.trim()) : [], [pureDisplayContent])

  const totalTagsCount = useMemo(() => tagsForClassification.filter(t => t.length > 0).length, [tagsForClassification])

  const tagCountIndicator = useMemo(() => {
    if (!tagCounts || characterTagsArray.length === 0) return null

    let maxCount = 0

    // The top character's count; characterTagsArray has spaces, the dictionary may use underscores
    for (const rawTag of characterTagsArray) {
      const withSpaces = rawTag.replace(/\\/g, '') // remove escapes
      const withUnderscores = withSpaces.replace(/\s+/g, '_')

      const count = tagCounts[withUnderscores] ?? tagCounts[withSpaces] ?? 0
      if (count > maxCount) maxCount = count
    }

    if (maxCount === 0) return null

    return Intl.NumberFormat('en', { notation: 'compact' }).format(maxCount)
  }, [tagCounts, characterTagsArray])

  const classifiedTags: ClassifiedTags = useMemo(() => {
    const allTagsForClassification = Array.from(new Set([...characterTagsArray, ...tagsForClassification]))
    return classifyTags(allTagsForClassification, tagOverrides, characterTagsArray)
  }, [characterTagsArray, tagsForClassification, tagOverrides])

  // Reuses classifiedTags: no extra classification pass.
  const richnessScore: RichnessScore = useMemo(() => computeRichnessScore(classifiedTags), [classifiedTags])

  // Smart Tag Exclusion actively blocked tags from being added
  const hasActiveOptions = conflictResolutionConflictingTags.length > 0

  return {
    isAiPost,
    aiPrompt: aiPromptForTeach,
    pureContent,
    baseContent,
    displayContent,
    pureDisplayContent,
    characterTagsArray,
    getClassifiedTeachTags,
    totalTagsCount,
    tagCountIndicator,
    classifiedTags,
    richnessScore,
    hasActiveOptions,
    conflictingTags: conflictResolutionConflictingTags,
    replacedTags,
    hasReplacements,
    appendedTags,
    hasAppends,
    outfitTags,
    outfitDescription,
    datasetAddedTags,
  }
}
