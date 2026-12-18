"use client"

import { useDeferredValue } from "react"
import { usePersistentState } from "@/hooks/use-persistent-state"
import { useDebounce } from "@/hooks/use-debounce"
import { useDetailedBackgrounds } from "@/hooks/use-detailed-backgrounds"
import { userPreferences, STORAGE_KEYS } from "@/lib/storage"
import { type BackgroundMode } from "@/lib/background-detector"
import { type MatchStrictness } from "@/lib/background-context"

/**
 * Background-replacement settings: mode, replacement tags and random-background toggles. The
 * detailed-backgrounds dataset loads only in "Detailed Random" mode; the deferred mode and
 * debounced tags keep prompt re-derivation cheap.
 */
export function useBackgroundSettings() {
  const [backgroundMode, setBackgroundMode] = usePersistentState<BackgroundMode>(
    "keep",
    userPreferences.getBackgroundMode,
    userPreferences.setBackgroundMode,
    "backgroundMode",
    STORAGE_KEYS.BACKGROUND_MODE
  )
  const deferredBackgroundMode = useDeferredValue(backgroundMode)

  const detailedBackgroundsList = useDetailedBackgrounds(backgroundMode === "detailed_random")

  const [simpleBackgroundReplacementTags, setSimpleBackgroundReplacementTags] = usePersistentState(
    "simple background, white background",
    userPreferences.getSimpleBackgroundReplacementTags,
    userPreferences.setSimpleBackgroundReplacementTags,
    "simpleBackgroundReplacementTags",
    STORAGE_KEYS.SIMPLE_BACKGROUND_REPLACEMENT_TAGS
  )
  const debouncedSimpleBackgroundReplacementTags = useDebounce(simpleBackgroundReplacementTags, 500)

  const [randomBackgroundPatterns, setRandomBackgroundPatterns] = usePersistentState(
    true,
    userPreferences.getRandomBackgroundPatterns,
    userPreferences.setRandomBackgroundPatterns,
    "randomBackgroundPatterns",
    STORAGE_KEYS.RANDOM_BACKGROUND_PATTERNS
  )

  const [randomBackgroundIncludeGradients, setRandomBackgroundIncludeGradients] = usePersistentState(
    true,
    userPreferences.getRandomBackgroundIncludeGradients,
    userPreferences.setRandomBackgroundIncludeGradients,
    "randomBackgroundIncludeGradients",
    STORAGE_KEYS.RANDOM_BACKGROUND_INCLUDE_GRADIENTS
  )

  const [backgroundMatchStrictness, setBackgroundMatchStrictness] = usePersistentState<MatchStrictness>(
    "balanced",
    userPreferences.getBackgroundMatchStrictness,
    userPreferences.setBackgroundMatchStrictness,
    "backgroundMatchStrictness",
    STORAGE_KEYS.BACKGROUND_MATCH_STRICTNESS
  )

  return {
    backgroundMode,
    setBackgroundMode,
    deferredBackgroundMode,
    detailedBackgroundsList,
    simpleBackgroundReplacementTags,
    setSimpleBackgroundReplacementTags,
    debouncedSimpleBackgroundReplacementTags,
    randomBackgroundPatterns,
    setRandomBackgroundPatterns,
    randomBackgroundIncludeGradients,
    setRandomBackgroundIncludeGradients,
    backgroundMatchStrictness,
    setBackgroundMatchStrictness,
  }
}
