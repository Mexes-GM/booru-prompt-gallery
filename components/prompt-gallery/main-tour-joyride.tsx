"use client"

import { useMemo } from "react"
import { useJoyride, ACTIONS, ORIGIN, STATUS, type Status, type Step } from "react-joyride"
import { Sparkles, Search, Copy, SlidersHorizontal, LayoutGrid, HelpCircle } from "lucide-react"
import { TourTooltip, TOUR_OPTIONS, type TourStepData } from "@/components/tour-tooltip"
import { useI18n } from "@/lib/i18n/use-i18n"

/** The Joyride half of MainTour, loaded only when the tour is about to run. */
export function MainTourJoyride({ run, onDone }: { run: boolean; onDone: () => void }) {
  const { t } = useI18n()
  /** One line per step, pointing only at what's easy to miss. */
  const steps = useMemo<Step[]>(() => [
    {
      target: "body",
      placement: "center",
      title: t("tour.main.welcomeTitle"),
      content: t("tour.main.welcomeBody"),
      data: { icon: <Sparkles />, primaryLabel: t("tour.main.showMe"), skipLabel: t("tour.main.notNow") } satisfies TourStepData,
    },
    {
      target: "[data-tour='search-row']",
      title: t("tour.main.searchTitle"),
      content: t("tour.main.searchBody"),
      placement: "bottom",
      data: { icon: <Search /> } satisfies TourStepData,
    },
    {
      target: "[data-tour='copy-options']",
      title: t("tour.main.copyTitle"),
      content: t("tour.main.copyBody"),
      placement: "top",
      data: { icon: <Copy /> } satisfies TourStepData,
    },
    {
      target: "[data-tour='controls']",
      title: t("tour.main.controlsTitle"),
      content: t("tour.main.controlsBody"),
      placement: "bottom",
      data: { icon: <SlidersHorizontal /> } satisfies TourStepData,
    },
    {
      target: "[data-tour='modes']",
      title: t("tour.main.modesTitle"),
      content: t("tour.main.modesBody"),
      placement: "bottom",
      data: { icon: <LayoutGrid /> } satisfies TourStepData,
    },
    {
      target: "[data-tour='help']",
      title: t("tour.main.endTitle"),
      content: t("tour.main.endBody"),
      placement: "bottom",
      data: { icon: <HelpCircle />, primaryLabel: t("tour.main.start") } satisfies TourStepData,
    },
  ], [t])

  const { Tour } = useJoyride({
    continuous: true,
    run,
    scrollToFirstStep: true,
    tooltipComponent: TourTooltip,
    // The offset clears the sticky bar. Tapping the overlay ends the tour:
    // mobile users got stuck under it, tapping everywhere but the buttons.
    options: { ...TOUR_OPTIONS, scrollOffset: 180, overlayClickAction: "close" },
    steps,
    onEvent: ({ action, origin, status }) => {
      if (
        ([STATUS.FINISHED, STATUS.SKIPPED] as Status[]).includes(status) ||
        (action === ACTIONS.CLOSE && origin === ORIGIN.OVERLAY)
      ) {
        onDone()
      }
    },
  })

  return <>{Tour}</>
}
