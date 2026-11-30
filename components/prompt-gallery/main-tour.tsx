"use client"

import { useState, useEffect, useCallback } from "react"
import dynamic from "next/dynamic"
import { loadMainTourJoyride, preloadMainTour } from "@/components/prompt-gallery/main-tour-loader"
import { MAIN_TOUR_STORAGE_KEY as TOUR_STORAGE_KEY, isFeatureIntroPreview, isOverlayOpen } from "@/lib/onboarding"

/** Let the page settle (hero, results skeleton) before spotlighting anything. */
const AUTO_START_DELAY_MS = 700

const MainTourJoyride = dynamic(() => loadMainTourJoyride().then((m) => m.MainTourJoyride), { ssr: false, loading: () => null })

/** Welcome tour: auto-starts once per browser; bump `runSignal` to replay it. */
export function MainTour({ runSignal }: { runSignal?: number }) {
  const [run, setRun] = useState(false)
  const [hasRun, setHasRun] = useState(false)
  if (run && !hasRun) setHasRun(true)

  useEffect(() => {
    if (localStorage.getItem(TOUR_STORAGE_KEY) === "1") return
    if (isFeatureIntroPreview()) return
    preloadMainTour()
    const timer = setTimeout(() => {
      // Never cover something already open; the flag stays unset, so the tour
      // starts on the next visit instead.
      if (isOverlayOpen()) return
      // Set at start, not only on finish, so an interrupted tour doesn't return
      // every visit; inside the timeout so a StrictMode double-mount still runs it.
      try {
        localStorage.setItem(TOUR_STORAGE_KEY, "1")
      } catch {}
      setRun(true)
    }, AUTO_START_DELAY_MS)
    return () => clearTimeout(timer)
  }, [])

  const markDone = useCallback(() => {
    try {
      localStorage.setItem(TOUR_STORAGE_KEY, "1")
    } catch {}
    setRun(false)
  }, [])

  useEffect(() => {
    if (runSignal && runSignal > 0) {
      setRun(true)
    }
  }, [runSignal])

  // Mounted from the first run on and kept mounted, so a replay reuses it.
  if (!hasRun) return null
  return <MainTourJoyride run={run} onDone={markDone} />
}
