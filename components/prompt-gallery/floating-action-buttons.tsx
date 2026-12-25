"use client"

import { Button } from "@/components/ui/button"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { ChevronUp, FileCheck2, Sparkles } from "lucide-react"
import { useI18n } from "@/lib/i18n/use-i18n"

function ModeToggle({ active, onClick, label, Icon }: {
  active: boolean
  onClick: () => void
  label: string
  Icon: typeof Sparkles
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          onClick={onClick}
          variant={active ? "default" : "secondary"}
          className={`rounded-full shadow-lg h-10 w-10 p-0 ${active ? "" : "hidden sm:inline-flex bg-background/80 backdrop-blur border"}`}
          aria-label={label}
        >
          <Icon className="h-5 w-5" />
        </Button>
      </TooltipTrigger>
      <TooltipContent side="left">
        {label}
      </TooltipContent>
    </Tooltip>
  )
}

interface FloatingActionButtonsProps {
  isMergeMode: boolean
  isAiConvertMode: boolean
  showBackToTop: boolean
  toggleAiConvertMode: () => void
  handleToggleMergeMode: () => void
  scrollToTop: () => void
}

/**
 * Bottom-right stack: AI convert and Merge toggles (always shown, whatever the scroll) and
 * scroll-to-top. It rises above the active mode's sticky footer. Below `sm` an inactive toggle is
 * hidden, since the stack covers the right column's card buttons; both modes stay reachable from
 * the mode bar, and an active toggle stays so it can be switched off.
 */
export function FloatingActionButtons({
  isMergeMode,
  isAiConvertMode,
  showBackToTop,
  toggleAiConvertMode,
  handleToggleMergeMode,
  scrollToTop,
}: FloatingActionButtonsProps) {
  const { t } = useI18n()
  return (
    <div className={`fixed ${isMergeMode ? 'bottom-[220px] sm:bottom-[200px]' : isAiConvertMode ? 'bottom-[200px] sm:bottom-[180px]' : 'bottom-[calc(1rem+env(safe-area-inset-bottom))] sm:bottom-[calc(1.5rem+env(safe-area-inset-bottom))]'} right-4 sm:right-6 z-50 transition-all duration-500 flex flex-col gap-3`}>
      <ModeToggle
        active={isAiConvertMode}
        onClick={toggleAiConvertMode}
        label={isAiConvertMode ? t('fab.exitAiConvert') : t('fab.turnOnAiConvert')}
        Icon={Sparkles}
      />
      <ModeToggle
        active={isMergeMode}
        onClick={handleToggleMergeMode}
        label={isMergeMode ? t('fab.exitMerge') : t('fab.turnOnMerge')}
        Icon={FileCheck2}
      />

      <Button
        onClick={scrollToTop}
        className={`rounded-full shadow-lg h-10 w-10 p-0 transition-all duration-500 ${showBackToTop ? 'opacity-100 translate-y-0 scale-100' : 'opacity-0 translate-y-4 scale-75 pointer-events-none hidden'}`}
        variant="secondary"
        aria-label={t('fab.scrollToTop')}
      >
        <ChevronUp className="h-5 w-5" />
      </Button>
    </div>
  )
}
