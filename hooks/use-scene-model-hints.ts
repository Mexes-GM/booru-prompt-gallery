import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { normalizeTagForPack } from '@/lib/pack/pack-generator'
import { sceneModelState, scoreSceneTags, subscribeSceneModel, suggestSceneTags, type SceneModelState } from '@/lib/scene-model/client'
import { inOrder, type SceneConditions } from '@/lib/scene-model/sampler'
import { hintsByRow, ideaCandidates, pairIdeas, unusualTags, type HintClassifier, type HintRow, type SceneIdea } from '@/lib/scene-model/hints'

/** Waits this long after the brief's last change before asking the model. */
const SETTLE_MS = 300
/** Suggestions asked for in one run, split by row afterwards. */
const SUGGEST_COUNT = 600
/** Activities that get a place of their own (one model run each). */
const IDEA_ACTIVITIES = 12
/** Places asked for each activity. */
const PLACES_PER_ACTIVITY = 150
const IDLE: SceneModelState = { status: 'idle' }
const NO_SET: ReadonlySet<string> = new Set()
const NO_PAGES: SceneIdea[][] = []

export interface UseSceneModelHintsArgs {
  /** The scene model's conditions for the pack (rating, people, characters, series); null: no hints. */
  conditions: SceneConditions | null
  /** The brief's tags the scene has: the characters' look and the requests (brief spelling). */
  tags: readonly string[]
  /** Never: not suggested, nor any tag implying one. */
  never: readonly string[]
  /** Tags not to suggest besides `tags` and `never` (Style, Others). */
  skip?: readonly string[]
  /** The request tags that may be marked as rarely seen with the rest (Doing, Where, Also). */
  scored: readonly string[]
  /** Where the brief puts a tag (briefHintClassifier). */
  classify: HintClassifier
  /** Scene ideas are wanted (the empty brief's ideas card is showing). */
  ideas: boolean
  /** Fetches the taxonomy slots of suggested tags the app doesn't know yet, so they can be placed in a row. */
  enrichTags?: (tags: string[]) => Promise<unknown>
}

export interface SceneModelHints {
  /** The model is loaded and the pack has conditions: hints can show. */
  ready: boolean
  /** The model's own state (idle until something loads it). */
  status: SceneModelState['status']
  /** Suggested tags per row; null until the first answer for this pack. */
  suggestions: Record<HintRow, string[]> | null
  /** Scene ideas, a few to a page. */
  ideas: SceneIdea[][]
  /** Request tags rarely seen with the rest of the pack (brief spelling, lower case). */
  unusual: ReadonlySet<string>
}

/**
 * The scene model's hints while the brief is filled in: suggestions per row, scene ideas and
 * request tags that don't fit. Only once the model is loaded (it never downloads it); debounced,
 * and an answer for an older brief is dropped. Uses suggest and score only: generateScenes
 * cancels older calls and belongs to invented scenes.
 */
export function useSceneModelHints(args: UseSceneModelHintsArgs): SceneModelHints {
  const { conditions, tags, never, skip, scored, classify, ideas: ideasWanted, enrichTags } = args
  const model = useSyncExternalStore(subscribeSceneModel, sceneModelState, () => IDLE)
  const ready = model.status === 'ready' && conditions !== null

  // Keys say when a request would change; the arrays themselves may be new on every render.
  const tagList = useMemo(() => Array.from(new Set(tags.map(normalizeTagForPack).filter(Boolean))), [tags])
  const neverList = useMemo(() => Array.from(new Set(never.map(normalizeTagForPack).filter(Boolean))), [never])
  const scoredList = useMemo(() => Array.from(new Set(scored.map(normalizeTagForPack).filter(Boolean))), [scored])
  const condKey = conditions ? JSON.stringify(conditions) : ''
  const suggestKey = ready ? JSON.stringify([condKey, [...tagList].sort(), [...neverList].sort()]) : ''
  const scoreKey = ready && scoredList.length >= 2 ? JSON.stringify([condKey, [...tagList].sort(), [...scoredList].sort()]) : ''

  const [suggested, setSuggested] = useState<{ key: string; cond: string; tags: string[] } | null>(null)
  const [scores, setScores] = useState<{ cond: string; unusual: string[] } | null>(null)

  // Suggestions: one run for all rows (and the ideas' first step).
  useEffect(() => {
    if (!suggestKey || !conditions) return
    let active = true
    const timer = setTimeout(() => {
      suggestSceneTags({ conditions, tags: tagList, exclude: neverList, count: SUGGEST_COUNT })
        .then((list) => {
          if (!active) return
          const names = list.map((s) => normalizeTagForPack(s.tag))
          setSuggested({ key: suggestKey, cond: condKey, tags: names })
          void enrichTags?.(names)?.catch(() => undefined)
        })
        .catch(() => undefined)
    }, SETTLE_MS)
    return () => {
      active = false
      clearTimeout(timer)
    }
    // The key holds conditions, tags and never.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [suggestKey])

  // Request tags that don't fit the rest: one run per tag of the scene.
  useEffect(() => {
    if (!scoreKey || !conditions) return
    let active = true
    const timer = setTimeout(() => {
      scoreSceneTags({ conditions, tags: tagList })
        .then((result) => {
          if (active) setScores({ cond: condKey, unusual: unusualTags(result, scoredList) })
        })
        .catch(() => undefined)
    }, SETTLE_MS)
    return () => {
      active = false
      clearTimeout(timer)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scoreKey])

  const current = suggested && suggested.key === suggestKey ? suggested : null
  const ideaPages = useSceneIdeas({ wanted: ideasWanted, current, suggestKey, conditions, condKey, classify, tagList, neverList })

  // While a newer answer is on its way the last one stays (no flicker), as long as the pack's conditions are the same.
  const shownSuggestions = ready && suggested && suggested.cond === condKey ? suggested : null
  const suggestions = useMemo(
    () => (shownSuggestions ? hintsByRow(shownSuggestions.tags, classify, [...tagList, ...neverList, ...(skip ?? [])]) : null),
    [shownSuggestions, classify, tagList, neverList, skip]
  )
  const unusual = useMemo(() => {
    if (!scoreKey || !scores || scores.cond !== condKey) return NO_SET
    // An older answer for the same pack still marks the tags that are still there.
    const present = new Set(scoredList)
    const marked = scores.unusual.filter((t) => present.has(t))
    return marked.length > 0 ? new Set(marked) : NO_SET
  }, [scoreKey, scores, scoredList, condKey])
  // The same: ideas for these conditions stay until the next ones are worked out.
  const ideas = ready && ideasWanted && ideaPages && ideaPages.cond === condKey ? ideaPages.pages : NO_PAGES

  return useMemo(() => ({ ready, status: model.status, suggestions, ideas, unusual }), [ready, model.status, suggestions, ideas, unusual])
}

interface UseSceneIdeasArgs {
  wanted: boolean
  /** The current suggestions for this brief; null while they are on their way. */
  current: { tags: string[] } | null
  suggestKey: string
  conditions: SceneConditions | null
  condKey: string
  classify: HintClassifier
  tagList: string[]
  neverList: string[]
}

/** Scene ideas: the likeliest activities, each with the place the model expects next to it. */
function useSceneIdeas({ wanted, current, suggestKey, conditions, condKey, classify, tagList, neverList }: UseSceneIdeasArgs) {
  const [ideaPages, setIdeaPages] = useState<{ key: string; cond: string; pages: SceneIdea[][] } | null>(null)
  const candidates = useMemo(
    () => (wanted && current ? ideaCandidates(current.tags, classify, [...tagList, ...neverList]) : null),
    [wanted, current, classify, tagList, neverList]
  )
  const ideasKey = candidates && candidates.doing.length > 0 ? JSON.stringify([suggestKey, candidates.doing.slice(0, IDEA_ACTIVITIES), candidates.places]) : ''
  useEffect(() => {
    if (!ideasKey || !candidates || !conditions) return
    let active = true
    const activities = candidates.doing.slice(0, IDEA_ACTIVITIES)
    ;(async () => {
      const placesOf = new Map<string, string[]>()
      await inOrder(activities, async (act) => {
        const list = await suggestSceneTags({ conditions, tags: [...tagList, act], exclude: neverList, count: PLACES_PER_ACTIVITY })
        if (!active) return false
        // Only what the brief takes as a place.
        placesOf.set(act, ideaCandidates(list.map((s) => s.tag), classify).places)
        return true
      })
      if (active) setIdeaPages({ key: ideasKey, cond: condKey, pages: pairIdeas(activities, (d) => placesOf.get(d) ?? [], candidates.places) })
    })().catch(() => undefined)
    return () => {
      active = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ideasKey])
  return ideaPages
}
