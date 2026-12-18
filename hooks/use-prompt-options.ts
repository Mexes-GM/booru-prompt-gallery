"use client"

import { usePersistentState } from "@/hooks/use-persistent-state"
import { userPreferences, STORAGE_KEYS, type PromptOptions } from "@/lib/storage"

/** Persisted prompt generation options, with per-field values and setters. */
export function usePromptOptions() {
  const [promptOptions, setPromptOptions] = usePersistentState(
    { includeCharacters: true, optimizeTags: true, smartTagExclusion: true, prependAnimaArtist: false, autoAppendSearchTags: true },
    userPreferences.getPromptOptions,
    userPreferences.setPromptOptions,
    "promptOptions",
    STORAGE_KEYS.PROMPT_OPTIONS
  )

  const { includeCharacters, optimizeTags, smartTagExclusion = true, prependAnimaArtist = false, autoAppendSearchTags = true, experimentalPromptRules = false, fillMissingTags = true } = promptOptions

  const setter = (key: keyof PromptOptions) => (val: boolean) =>
    setPromptOptions(prev => ({ ...prev, [key]: val }))

  const setIncludeCharacters = setter("includeCharacters")
  const setOptimizeTags = setter("optimizeTags")
  const setSmartTagExclusion = setter("smartTagExclusion")
  const setPrependAnimaArtist = setter("prependAnimaArtist")
  const setAutoAppendSearchTags = setter("autoAppendSearchTags")
  const setExperimentalPromptRules = setter("experimentalPromptRules")
  const setFillMissingTags = setter("fillMissingTags")

  return {
    promptOptions,
    setPromptOptions,
    includeCharacters,
    optimizeTags,
    smartTagExclusion,
    prependAnimaArtist,
    autoAppendSearchTags,
    experimentalPromptRules,
    fillMissingTags,
    setIncludeCharacters,
    setOptimizeTags,
    setSmartTagExclusion,
    setPrependAnimaArtist,
    setAutoAppendSearchTags,
    setExperimentalPromptRules,
    setFillMissingTags,
  }
}
