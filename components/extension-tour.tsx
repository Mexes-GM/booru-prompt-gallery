"use client"

import { EXTENSION_TOUR_STORAGE_KEY as TOUR_STORAGE_KEY } from "@/lib/onboarding"
import { useState, useEffect, useCallback, useMemo } from "react"
import { useJoyride, STATUS, type Status, type Step } from "react-joyride"
import { Crosshair, Send, Zap, Settings2 } from "lucide-react"
import { CompactTourTooltip, TOUR_OPTIONS, type TourStepData } from "@/components/tour-tooltip"
import { useI18n } from "@/lib/i18n/use-i18n"


interface ExtensionTourProps {
  /** Bump to (re)start the tour. */
  runSignal?: number
}

export function ExtensionTour({ runSignal }: ExtensionTourProps) {
  const { t } = useI18n()
  const [run, setRun] = useState(false)
  const steps = useMemo<Step[]>(() => [
    {
      target: "#extension-target-btn",
      title: t("tour.ext.targetTitle"),
      content: t("tour.ext.targetBody"),
      placement: "top",
      data: { icon: <Crosshair /> } satisfies TourStepData,
    },
    {
      target: ".pocket-card-send-btn",
      title: t("tour.ext.sendTitle"),
      content: t("tour.ext.sendBody"),
      placement: "top",
      data: { icon: <Send /> } satisfies TourStepData,
    },
    {
      target: "#extension-bulk-send",
      title: t("tour.ext.bulkTitle"),
      content: t("tour.ext.bulkBody"),
      placement: "top",
      data: { icon: <Zap /> } satisfies TourStepData,
    },
    {
      target: "#extension-settings-btn",
      title: t("tour.ext.settingsTitle"),
      content: t("tour.ext.settingsBody"),
      placement: "bottom",
      data: { icon: <Settings2 />, primaryLabel: t("tour.ext.gotIt") } satisfies TourStepData,
    },
  ], [t])

  // Auto-start on first visit only.
  useEffect(() => {
    if (localStorage.getItem(TOUR_STORAGE_KEY) === "1") return
    // Saved at auto-start, so an interrupted tour (reload, a missing target stalling Joyride) doesn't re-trigger.
    try { localStorage.setItem(TOUR_STORAGE_KEY, "1") } catch {}
    setRun(true)
  }, [])

  const markDone = useCallback(() => {
    try { localStorage.setItem(TOUR_STORAGE_KEY, "1") } catch {}
    setRun(false)
  }, [])

  useEffect(() => {
    if (runSignal && runSignal > 0) setRun(true)
  }, [runSignal])

  const { Tour } = useJoyride({
    continuous: true,
    run,
    scrollToFirstStep: true,
    tooltipComponent: CompactTourTooltip,
    options: TOUR_OPTIONS,
    steps,
    onEvent: ({ status }) => {
      if (([STATUS.FINISHED, STATUS.SKIPPED] as Status[]).includes(status)) {
        markDone()
      }
    },
  })

  return <>{Tour}</>
}
