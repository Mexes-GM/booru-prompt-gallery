import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { TagCategory } from '@/lib/tag-classifier'
import {
  createEmptyModel,
  applyFeedback,
  buildSamplingWeights,
  pruneModel,
  type PackLearningModel,
  type PackFeedbackEvent,
} from '@/lib/pack/pack-learning'
import { userPreferences } from '@/lib/storage'

export interface UsePackLearningResult {
  /** Explore/Exploit control: 1 = as learned, higher flattens sampling toward uniform. Persisted apart from the model, so resetting the model keeps it. */
  explorationTemperature: number
  setExplorationTemperature: (temperature: number) => void

  /**
   * Per-value sampling weights for one axis category: booru frequency combined with what the model
   * learned for `contextKeys` (most specific first). Aligned with `values`, normalized and floored.
   */
  weightsFor: (
    contextKeys: string[],
    category: TagCategory,
    values: Array<{ value: string; count: number }>
  ) => number[]

  /** Applies one feedback event; persistence is debounced internally. */
  recordFeedback: (event: PackFeedbackEvent) => void

  /** Clears all learned data (not explorationTemperature). */
  resetModel: () => void
}

/** Debounce for model writes, so bursts of feedback events coalesce into one. */
const PERSIST_DEBOUNCE_MS = 300

/**
 * Pack Mode's local learning model: loaded once on mount, updated through lib/pack/pack-learning.ts
 * and persisted debounced. Strictly local, no network calls.
 */
export function usePackLearning(): UsePackLearningResult {
  const [hydrated] = useState(() => {
    if (typeof window === 'undefined') return createEmptyModel()
    try {
      return userPreferences.getPackLearningModel()
    } catch {
      return createEmptyModel()
    }
  })
  const modelRef = useRef<PackLearningModel>(hydrated)

  const [explorationTemperature, setExplorationTemperatureRaw] = useState<number>(() => {
    if (typeof window === 'undefined') return 1
    try {
      return userPreferences.getPackLearningTemperature()
    } catch {
      return 1
    }
  })

  const persistTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const schedulePersist = useCallback(() => {
    if (typeof window === 'undefined') return
    if (persistTimerRef.current) clearTimeout(persistTimerRef.current)
    persistTimerRef.current = setTimeout(() => {
      try {
        // Prune here (debounced), not on every feedback event.
        modelRef.current = pruneModel(modelRef.current)
        userPreferences.setPackLearningModel(modelRef.current)
      } catch {
        // Best-effort: learning must never break generation.
      }
    }, PERSIST_DEBOUNCE_MS)
  }, [])

  useEffect(() => {
    return () => {
      if (persistTimerRef.current) clearTimeout(persistTimerRef.current)
    }
  }, [])

  const recordFeedback = useCallback(
    (event: PackFeedbackEvent) => {
      modelRef.current = applyFeedback(modelRef.current, event)
      schedulePersist()
    },
    [schedulePersist]
  )

  const weightsFor = useCallback(
    (contextKeys: string[], category: TagCategory, values: Array<{ value: string; count: number }>): number[] =>
      buildSamplingWeights(modelRef.current, contextKeys, category, values, { temperature: explorationTemperature }),
    [explorationTemperature]
  )

  const setExplorationTemperature = useCallback((temperature: number) => {
    const safe = Number.isFinite(temperature) && temperature > 0 ? temperature : 1
    setExplorationTemperatureRaw(safe)
    if (typeof window === 'undefined') return
    try {
      userPreferences.setPackLearningTemperature(safe)
    } catch {
      // Best-effort.
    }
  }, [])

  const resetModel = useCallback(() => {
    modelRef.current = createEmptyModel()
    if (persistTimerRef.current) clearTimeout(persistTimerRef.current)
    if (typeof window === 'undefined') return
    try {
      userPreferences.setPackLearningModel(modelRef.current)
    } catch {
      // Best-effort.
    }
  }, [])

  // Memoized: use-pack-mode's callbacks list `learning` in their deps, and the memo'd AxisEditor
  // relies on those staying stable.
  return useMemo(
    () => ({
      explorationTemperature,
      setExplorationTemperature,
      weightsFor,
      recordFeedback,
      resetModel,
    }),
    [explorationTemperature, setExplorationTemperature, weightsFor, recordFeedback, resetModel]
  )
}
