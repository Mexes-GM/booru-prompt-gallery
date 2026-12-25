"use client"

import { Button } from "@/components/ui/button"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { ZoomIn, ZoomOut } from "lucide-react"
import { cn } from "@/lib/utils"
import { useI18n } from "@/lib/i18n/use-i18n"

export const CARD_SCALE_STEPS = [
  { value: 1, labelKey: "scale.small", icon: ZoomOut },
  { value: 2, labelKey: "scale.medium", icon: null },
  { value: 3, labelKey: "scale.large", icon: ZoomIn },
] as const

interface CardScaleControlProps {
  scaleValue: number[]
  setScaleValue: (value: number[]) => void
  className?: string
}

/** Small / Medium / Large segmented control for the results grid's card size. */
export function CardScaleControl({ scaleValue, setScaleValue, className }: CardScaleControlProps) {
  const { t } = useI18n()
  return (
    <div className={cn("flex items-center gap-0.5 rounded-lg bg-muted/50 p-0.5", className)} role="group" aria-label={t('scale.label')}>
      {CARD_SCALE_STEPS.map((step) => {
        const Icon = step.icon
        const isActive = scaleValue[0] === step.value
        const label = t(step.labelKey)
        return (
          <Tooltip key={step.value}>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => setScaleValue([step.value])}
                aria-label={t('scale.cardsAria', { size: label })}
                aria-pressed={isActive}
                className={cn("h-8 w-8 rounded-md", isActive ? "bg-background shadow-sm text-foreground" : "text-muted-foreground hover:text-foreground")}
              >
                {Icon ? <Icon className="h-3.5 w-3.5" /> : <span className="text-[10px] font-bold">M</span>}
              </Button>
            </TooltipTrigger>
            <TooltipContent>{t('scale.cardsAria', { size: label })}</TooltipContent>
          </Tooltip>
        )
      })}
    </div>
  )
}
