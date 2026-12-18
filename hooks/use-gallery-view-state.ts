"use client"

import { useCallback, useMemo } from "react"
import { usePersistentState } from "@/hooks/use-persistent-state"
import { userPreferences, STORAGE_KEYS } from "@/lib/storage"
import { trackScaleChange } from "@/lib/analytics"

export type CardScale = "small" | "medium" | "large"

const scaleToSlider = (scale: CardScale): number =>
  scale === "small" ? 1 : scale === "large" ? 3 : 2

const sliderToScale = (value: number): CardScale =>
  value <= 1 ? "small" : value >= 3 ? "large" : "medium"

/**
 * The persisted card scale and the slider value derived from it. `scaleValue` must stay a
 * projection of `cardScale`: separate state synced by two effects loops until React's
 * update-depth limit.
 */
export function useGalleryViewState() {
  const [cardScale, setCardScale] = usePersistentState<CardScale>(
    "medium",
    userPreferences.getCardScale,
    userPreferences.setCardScale,
    "cardScale",
    STORAGE_KEYS.CARD_SCALE
  )

  const scaleValue = useMemo<number[]>(() => [scaleToSlider(cardScale)], [cardScale])

  const setScaleValue = useCallback(
    (value: number[]) => {
      const next = sliderToScale(value[0])
      if (next !== cardScale) {
        trackScaleChange(next)
        setCardScale(next)
      }
    },
    [cardScale, setCardScale]
  )

  return {
    cardScale,
    setCardScale,
    scaleValue,
    setScaleValue,
  }
}
