import { useState, useCallback, useMemo } from 'react'
import { BooruPost } from '@/lib/booru/types'
import { TagCategory, classifyTags, classifyTag } from '@/lib/tag-classifier'
import { PACK_AXES, TAG_CATEGORY_IDS } from '@/lib/tag-taxonomy'
import { processBackgroundTags, type BackgroundMode } from '@/lib/background-detector'
import { deriveBackgroundContext, type MatchStrictness } from '@/lib/background-context'
import { applyWordReplacementsToList, buildPostMetaTagSet, isMetaTag, type WordReplacementRule } from '@/lib/cleanPrompt'
import { clampSharedPosts, filterBySharedCount, maxSharedPosts } from '@/lib/merge-shared-tags'

// `postMetaTags` (the post's own tag_string_meta) catches meta tags the curated list never enumerated.
const filterMetaTags = (tags: string[], postMetaTags?: ReadonlySet<string>) =>
  tags.filter(t => Boolean(t) && !isMetaTag(t, postMetaTags))

const splitAndTrimTags = (tagString: string): string[] =>
  tagString.split(' ').map(t => t.trim()).filter(Boolean)

// Classifies a post's tags into category buckets (raw + character tags, meta-filtered, word-replaced).
const classifyPostTags = (
  post: BooruPost,
  tagOverrides: Record<string, string>,
  wordReplacements: WordReplacementRule[]
) => {
  const rawTags = splitAndTrimTags(post.tag_string)
  const charTags = applyWordReplacementsToList(
    post.tag_string_character ? splitAndTrimTags(post.tag_string_character) : [],
    wordReplacements,
  )
  const postMetaTags = buildPostMetaTagSet(post.tag_string_meta)
  const tags = Array.from(new Set([...charTags, ...applyWordReplacementsToList(filterMetaTags(rawTags, postMetaTags), wordReplacements)]))
  return { charTags, classified: classifyTags(tags, tagOverrides, charTags) }
}

export interface SelectedPostParts {
    post: BooruPost
    parts: Set<TagCategory>
    previewTags: Record<TagCategory, string[]>
}

export type MergeModeType = 'merge' | 'variations'

export interface MergedPromptSegment {
    text: string
    display: string
    category: TagCategory
    postId?: number
    /** Selected posts this tag came from (merge mode only; UI-only, never in the copied prompt). */
    count?: number
}

const escapeParentheses = (s: string) => s.replace(/\(/g, "\\(").replace(/\)/g, "\\)")

function shuffled<T>(items: readonly T[]): T[] {
    const out = [...items]
    for (let i = out.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [out[i], out[j]] = [out[j], out[i]]
    }
    return out
}

export interface RandomSettings {
    postCount: number
    allowedCategories: TagCategory[]
}

export function useMergeMode(
    globalWeights: Record<string, number> = {},
    isGlobalWeightsEnabled: boolean = false,
    addedTagsInput: string = "",
    tagOverrides: Record<string, string> = {},
    backgroundMode: BackgroundMode = 'keep',
    simpleBackgroundReplacementTags: string = "simple background, white background",
    wordReplacements: WordReplacementRule[] = [],
    /** Scenery dataset for 'detailed_random'. Without it that mode can only strip the background (like "Remove All"). */
    detailedBackgroundsList: string[][] = [],
    backgroundMatchStrictness: MatchStrictness = 'balanced'
) {
    const [isMergeMode, setIsMergeMode] = useState(false)
    const [mergeModeType, setMergeModeType] = useState<MergeModeType>('merge')
    const [selectedPosts, setSelectedPosts] = useState<Map<number, SelectedPostParts>>(new Map())
    const [randomSettings, setRandomSettings] = useState<RandomSettings>({
        postCount: 3,
        allowedCategories: [...PACK_AXES]
    })

    const toggleMergeMode = useCallback(() => {
        setIsMergeMode(prev => !prev)
    }, [])

    const toggleVariationsMode = useCallback(() => {
        setMergeModeType(prev => prev === 'merge' ? 'variations' : 'merge')
    }, [])

    const enableVariationMode = useCallback(() => {
        setIsMergeMode(true)
        setMergeModeType('variations')
    }, [])

    const enableMergeMode = useCallback(() => {
        setIsMergeMode(true)
        setMergeModeType('merge')
    }, [])

    const disableMergeMode = useCallback(() => {
        setIsMergeMode(false)
    }, [])

    const togglePostPart = useCallback((post: BooruPost, part: TagCategory) => {
        setSelectedPosts(prev => {
            const next = new Map(prev)
            const existing = next.get(post.id)

            if (existing) {
                const newParts = new Set(existing.parts)
                if (newParts.has(part)) {
                    newParts.delete(part)
                } else {
                    newParts.add(part)
                }

                if (newParts.size === 0) {
                    next.delete(post.id)
                } else {
                    next.set(post.id, {
                        ...existing,
                        parts: newParts
                    })
                }
            } else {
                const { classified } = classifyPostTags(post, tagOverrides, wordReplacements)

                next.set(post.id, {
                    post,
                    parts: new Set([part]),
                    previewTags: classified
                })
            }
            return next
        })
    }, [tagOverrides, wordReplacements])

    const removePost = useCallback((postId: number) => {
        setSelectedPosts(prev => {
            const next = new Map(prev)
            next.delete(postId)
            return next
        })
    }, [])

    const setRandomSelection = useCallback((availablePosts: BooruPost[]) => {
        if (!availablePosts || availablePosts.length === 0) return
        if (randomSettings.allowedCategories.length === 0) return

        const next = new Map<number, SelectedPostParts>()
        const categories = randomSettings.allowedCategories
        const categoriesSet = new Set(categories)

        // Keep existing selections for categories that are not randomized
        selectedPosts.forEach((data, postId) => {
            const keptParts = new Set<TagCategory>()
            data.parts.forEach(p => {
                if (!categoriesSet.has(p)) {
                    keptParts.add(p)
                }
            })
            if (keptParts.size > 0) {
                next.set(postId, { ...data, parts: keptParts })
            }
        })

        const numPostsToPick = Math.min(availablePosts.length, randomSettings.postCount)
        const pickedPosts = shuffled(availablePosts).slice(0, numPostsToPick)

        if (mergeModeType === 'merge') {
            pickedPosts.forEach((post, i) => {
                const { classified } = classifyPostTags(post, tagOverrides, wordReplacements)

                const addPart = (cat: TagCategory) => {
                    if (next.has(post.id)) {
                        next.get(post.id)!.parts.add(cat)
                    } else {
                        next.set(post.id, { post, parts: new Set([cat]), previewTags: classified })
                    }
                }

                // Force coverage: the first `categories.length` posts get categories[i], the rest a random one.
                const targetCat = i < categories.length
                    ? categories[i]
                    : categories[Math.floor(Math.random() * categories.length)]

                if (classified[targetCat] && classified[targetCat].length > 0) {
                    addPart(targetCat)
                } else {
                    // Fallback: any category that has tags
                    const availableCats = categories.filter(c => classified[c] && classified[c].length > 0)
                    if (availableCats.length > 0) {
                        addPart(availableCats[Math.floor(Math.random() * availableCats.length)])
                    }
                }
            })
        } else {
            pickedPosts.forEach(post => {
                const { classified } = classifyPostTags(post, tagOverrides, wordReplacements)

                const numCatsToPick = Math.floor(Math.random() * categories.length) + 1
                const pickedCats = shuffled(categories).slice(0, numCatsToPick)

                const activeParts = new Set<TagCategory>()
                pickedCats.forEach(cat => {
                    if (classified[cat] && classified[cat].length > 0) {
                        activeParts.add(cat)
                    }
                })

                if (activeParts.size > 0) {
                    if (next.has(post.id)) {
                        const existingParts = next.get(post.id)!.parts
                        activeParts.forEach(p => existingParts.add(p))
                    } else {
                        next.set(post.id, {
                            post,
                            parts: activeParts,
                            previewTags: classified
                        })
                    }
                }
            })
        }

        setSelectedPosts(next)
    }, [mergeModeType, tagOverrides, randomSettings, selectedPosts, wordReplacements])

    const [excludedTags, setExcludedTags] = useState<Set<string>>(new Set())

    // Merge mode only: keep tags found in at least this many selected posts. Clamped when posts are
    // removed so the stepper never shows a value the selection can't reach.
    const [minSharedPosts, setMinSharedPostsRaw] = useState(1)
    const sharedPostsMax = maxSharedPosts(selectedPosts.size)
    const effectiveMinSharedPosts = clampSharedPosts(minSharedPosts, selectedPosts.size)
    if (minSharedPosts !== effectiveMinSharedPosts) setMinSharedPostsRaw(effectiveMinSharedPosts)
    const setMinSharedPosts = useCallback((value: number) => {
        setMinSharedPostsRaw(Math.max(1, Math.floor(value)))
    }, [])

    const excludeTag = useCallback((tag: string) => {
        setExcludedTags(prev => {
            const next = new Set(prev)
            next.add(tag.toLowerCase())
            return next
        })
    }, [])

    const { segments: mergedPromptSegments, hiddenCount: hiddenByMinShared } = useMemo(() => {
        let segments: MergedPromptSegment[] = []
        let hiddenCount = 0
        const seenTags = new Set<string>()
        // Post-derived segment per tag, so repeats across posts bump its count
        const postSegments = new Map<string, MergedPromptSegment>()

        const displayOf = (text: string) => {
            const escaped = escapeParentheses(text)
            if (!isGlobalWeightsEnabled) return escaped
            const w = globalWeights[text]
            return w !== undefined && w !== 1.0 ? `(${escaped}:${w})` : escaped
        }

        const rawAddedTags = addedTagsInput.split(',').map(t => t.trim()).filter(Boolean)
        const classifiedAddedTags = classifyTags(rawAddedTags, tagOverrides)

        const categories = TAG_CATEGORY_IDS

        // Added tags first (across all categories) so they sit at the top
        categories.forEach(cat => {
            const addedForCat = classifiedAddedTags[cat] || []
            addedForCat.forEach(t => {
                const normalized = t.toLowerCase().replace(/_/g, ' ')
                if (!seenTags.has(normalized) && !excludedTags.has(normalized)) {
                    seenTags.add(normalized)
                    segments.push({
                        text: normalized,
                        display: displayOf(normalized),
                        category: cat
                    })
                }
            })
        })

        // Then the selected posts' tags
        categories.forEach(cat => {
            selectedPosts.forEach((data) => {
                if (data.parts.has(cat)) {
                    const tags = data.previewTags[cat] || []
                    tags.forEach(t => {
                        const normalized = t.toLowerCase().replace(/_/g, ' ')
                        // Variations mode keeps the same tag across posts: each post is its own block
                        const key = mergeModeType === 'variations' ? `${data.post.id}-${normalized}` : normalized;
                        if (seenTags.has(key)) {
                            const existing = postSegments.get(key)
                            if (existing && existing.postId !== data.post.id) existing.count = (existing.count ?? 1) + 1
                        } else if (!excludedTags.has(normalized)) {
                            seenTags.add(key)

                            const segment: MergedPromptSegment = {
                                text: normalized,
                                display: displayOf(normalized),
                                category: cat,
                                postId: data.post.id,
                                count: 1
                            }
                            postSegments.set(key, segment)
                            segments.push(segment)
                        }
                    })
                }
            })
        })

        // Keep only tags shared by enough posts (merge mode). Runs before the background step so
        // Detailed Random takes its location hints from the scenery that survives.
        if (mergeModeType === 'merge') {
            const filtered = filterBySharedCount(segments, effectiveMinSharedPosts)
            segments = filtered.kept
            hiddenCount = filtered.hiddenCount
        }

        // Background processing (merge mode only)
        if (backgroundMode !== 'keep' && mergeModeType === 'merge') {
            const rawTextArray = segments.map(s => s.text);
            // Seed from the sorted selected post ids: this memo re-runs on every "Tags to add"
            // keystroke, and without a seed processBackgroundTags would re-roll the background each time.
            const backgroundSeed = Array.from(selectedPosts.keys())
                .sort((a, b) => a - b)
                .reduce((acc, id) => (Math.imul(acc, 31) + id) | 0, 0);
            // Detailed Random context: explicitness from the FULL tags of every selected post (one post
            // with act tags gates the whole merge); location hints only from the scenery the user KEPT,
            // since deselecting a post's scenery asks for a new location.
            const backgroundContext = backgroundMode === 'detailed_random'
                ? {
                    explicitness: deriveBackgroundContext({
                        tags: Array.from(selectedPosts.values()).flatMap(d => splitAndTrimTags(d.post.tag_string)),
                    }).explicitness,
                    locationHints: deriveBackgroundContext({ tags: rawTextArray }).locationHints,
                }
                : undefined;
            const processedTextArray = processBackgroundTags(
                rawTextArray,
                backgroundMode,
                simpleBackgroundReplacementTags,
                tagOverrides,
                undefined,
                detailedBackgroundsList,
                backgroundSeed,
                backgroundContext,
                backgroundMatchStrictness,
            );

            // Existing tags keep their display and category; injected ones (e.g. force_simple) get new segments
            const originalSegmentsMap = new Map(segments.map(s => [s.text, s]));
            const finalSegments: MergedPromptSegment[] = processedTextArray.map(pt =>
                originalSegmentsMap.get(pt) ?? { text: pt, display: displayOf(pt), category: classifyTag(pt, tagOverrides) }
            );
            return { segments: finalSegments, hiddenCount };
        }

        return { segments, hiddenCount }
    }, [selectedPosts, excludedTags, globalWeights, isGlobalWeightsEnabled, addedTagsInput, tagOverrides, backgroundMode, simpleBackgroundReplacementTags, mergeModeType, detailedBackgroundsList, backgroundMatchStrictness, effectiveMinSharedPosts])

    const mergedPrompt = useMemo(() => {
        if (mergeModeType === 'merge') {
            return mergedPromptSegments.map(s => s.display).join(', ')
        } else {
            // Variations mode: common (added) tags, then per category `{ post1 tags | post2 tags }`
            const commonTags = mergedPromptSegments.filter(s => !s.postId).map(s => s.display)
            const dynamicBlocks: string[] = []

            TAG_CATEGORY_IDS.forEach(cat => {
                const catSegments = mergedPromptSegments.filter(s => s.postId && s.category === cat)
                if (catSegments.length === 0) return;

                const postGroups = new Map<number, string[]>()
                catSegments.forEach(s => {
                    if (!postGroups.has(s.postId!)) postGroups.set(s.postId!, [])
                    postGroups.get(s.postId!)!.push(s.display)
                })

                const variations = Array.from(postGroups.values()).map(tags => tags.join(', '))
                dynamicBlocks.push(variations.length === 1 ? variations[0] : `{ ${variations.join(' | ')} }`)
            })

            const finalParts = []
            if (commonTags.length > 0) finalParts.push(commonTags.join(', '))
            if (dynamicBlocks.length > 0) finalParts.push(dynamicBlocks.join(', '))

            return finalParts.join(', ')
        }
    }, [mergedPromptSegments, mergeModeType])

    const clearAll = useCallback(() => {
        setSelectedPosts(new Map())
        setExcludedTags(new Set())
    }, [])

    return {
        isMergeMode,
        toggleMergeMode,
        mergeModeType,
        setMergeModeType,
        toggleVariationsMode,
        enableVariationMode,
        enableMergeMode,
        disableMergeMode,
        selectedPosts,
        togglePostPart,
        removePost,
        clearAll,
        setRandomSelection,
        randomSettings,
        setRandomSettings,
        mergedPrompt,
        mergedPromptSegments,
        excludeTag,
        minSharedPosts: effectiveMinSharedPosts,
        maxSharedPosts: sharedPostsMax,
        setMinSharedPosts,
        hiddenByMinShared
    }
}
