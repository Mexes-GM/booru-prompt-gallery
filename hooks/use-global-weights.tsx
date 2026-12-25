"use client"

import { useCallback, useEffect, useState } from "react"
import { usePersistentState } from "@/hooks/use-persistent-state"
import { userPreferences, STORAGE_KEYS } from "@/lib/storage"
import { ToastAction } from "@/components/ui/toast"
import type { useToast } from "@/hooks/use-toast"
import { tCurrent } from "@/lib/i18n/use-i18n"

type ToastFn = ReturnType<typeof useToast>["toast"]

/**
 * Global tag weights (synced via localStorage), their paused state, the modal open state and the
 * change/clear/remove handlers. `toast` is injected so the hook doesn't depend on where
 * `useToast` is mounted.
 *
 * Weights apply whenever they exist; "enabled" only means "not paused". A pause with no weights
 * left is dropped, so the next weight created applies right away.
 */
export function useGlobalWeights(toast: ToastFn) {
  const [globalWeights, setGlobalWeights] = usePersistentState<Record<string, number>>(
    {},
    userPreferences.getGlobalWeights,
    userPreferences.setGlobalWeights,
    "globalWeights",
    STORAGE_KEYS.GLOBAL_WEIGHTS
  )

  const [isGlobalWeightsEnabled, setIsGlobalWeightsEnabled] = usePersistentState(
    true,
    userPreferences.getGlobalWeightsEnabled,
    userPreferences.setGlobalWeightsEnabled,
    "globalWeightsEnabled",
    STORAGE_KEYS.GLOBAL_WEIGHTS_ENABLED
  )

  const globalWeightCount = Object.keys(globalWeights).length
  const isGlobalWeightsPaused = !isGlobalWeightsEnabled && globalWeightCount > 0

  useEffect(() => {
    if (!isGlobalWeightsEnabled && globalWeightCount === 0) setIsGlobalWeightsEnabled(true)
  }, [isGlobalWeightsEnabled, globalWeightCount, setIsGlobalWeightsEnabled])

  const [isGlobalWeightsModalOpen, setIsGlobalWeightsModalOpen] = useState(false)

  const handleGlobalWeightChange = useCallback((tag: string, weight: number) => {
    // Keys are lowercase; a weight of 1.0 is kept until removed explicitly.
    setGlobalWeights(prev => ({ ...prev, [tag.toLowerCase()]: weight }))
  }, [setGlobalWeights])

  // Undoable from the toast: the list can hold many hand-tuned weights.
  const handleClearGlobalWeights = useCallback(() => {
    const snapshot = { weights: globalWeights, enabled: isGlobalWeightsEnabled }
    setGlobalWeights({})
    toast({
      title: tCurrent("globalWeights.toast.clearedTitle"),
      action: (
        <ToastAction
          altText={tCurrent("globalWeights.toast.undoAria")}
          onClick={() => {
            setGlobalWeights(snapshot.weights)
            setIsGlobalWeightsEnabled(snapshot.enabled)
          }}
        >
          {tCurrent("common.undo")}
        </ToastAction>
      ),
    })
  }, [toast, globalWeights, isGlobalWeightsEnabled, setGlobalWeights, setIsGlobalWeightsEnabled])

  const handleRemoveGlobalWeight = useCallback((tag: string) => {
    setGlobalWeights(prev => {
      const next = { ...prev }
      delete next[tag]
      return next
    })
  }, [setGlobalWeights])

  const toggleGlobalWeights = useCallback((enabled: boolean) => {
    setIsGlobalWeightsEnabled(enabled)
  }, [setIsGlobalWeightsEnabled])

  return {
    globalWeights,
    setGlobalWeights,
    globalWeightCount,
    isGlobalWeightsEnabled,
    setIsGlobalWeightsEnabled,
    isGlobalWeightsPaused,
    isGlobalWeightsModalOpen,
    setIsGlobalWeightsModalOpen,
    handleGlobalWeightChange,
    handleClearGlobalWeights,
    handleRemoveGlobalWeight,
    toggleGlobalWeights,
  }
}
