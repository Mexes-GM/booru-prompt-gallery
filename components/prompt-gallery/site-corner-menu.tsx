"use client"

import { useState } from "react"
import dynamic from "next/dynamic"
import { useTheme } from "next-themes"
import { Button } from "@/components/ui/button"
import { UserNav } from "@/components/auth/user-nav"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Activity, HelpCircle, Info, MessageSquarePlus, MoreHorizontal, Shield } from "lucide-react"
import { CARD_SCALE_STEPS } from "@/components/prompt-gallery/card-scale-control"
import { preloadMainTour } from "@/components/prompt-gallery/main-tour-loader"
import { useFeedbackPrefill } from "@/components/feedback-prefill-context"
import { LanguageMenu } from "@/components/i18n/language-menu"
import { LanguageSuggestion } from "@/components/i18n/language-suggestion"
import { useI18n } from "@/lib/i18n/use-i18n"

const loadFeedbackDialog = () => import("@/components/feedback-dialog")
const FeedbackDialog = dynamic(() => loadFeedbackDialog().then(m => m.FeedbackDialog), { ssr: false, loading: () => null })

interface SiteCornerMenuProps {
  scaleValue: number[]
  setScaleValue: (value: number[]) => void
  onOpenTour: () => void
}

/**
 * The account button and a "⋯" menu for everything used rarely, in the page's
 * top-right corner. The legal links are here too because infinite scroll means
 * almost nobody reaches the footer.
 */
export function SiteCornerMenu({ scaleValue, setScaleValue, onOpenTour }: SiteCornerMenuProps) {
  const { theme, setTheme } = useTheme()
  const { t } = useI18n()
  const [feedbackOpen, setFeedbackOpen] = useState(false)
  // Mounts when first needed: from this menu, or an error toast's "Report"
  // button (it picks that request up on mount).
  const { request: feedbackRequest } = useFeedbackPrefill()
  const [feedbackMounted, setFeedbackMounted] = useState(false)
  if ((feedbackOpen || feedbackRequest) && !feedbackMounted) setFeedbackMounted(true)

  return (
    <div className="absolute right-4 top-3 z-30 flex items-center gap-1 sm:right-6 sm:top-4">
      <UserNav />
      <LanguageMenu />

      {/* Opening the menu fetches the tour's and feedback form's code. */}
      <DropdownMenu onOpenChange={(open) => { if (open) { preloadMainTour(); void loadFeedbackDialog() } }}>
        {/* No Tooltip: TooltipTrigger asChild + DropdownMenuTrigger asChild on one
            <button> triggers a Radix ref loop (React #185). */}
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" className="relative focus-ring pointer-coarse:after:absolute pointer-coarse:after:-inset-0.5" aria-label={t('corner.settingsAria')} data-tour="help">
            <MoreHorizontal className="h-5 w-5" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-56">
          <DropdownMenuLabel>{t('corner.theme')}</DropdownMenuLabel>
          <DropdownMenuRadioGroup value={theme ?? "system"} onValueChange={setTheme}>
            <DropdownMenuRadioItem value="light">{t('corner.themeLight')}</DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="dark">{t('corner.themeDark')}</DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="system">{t('corner.themeSystem')}</DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>

          {/* Desktop has the segmented control in the mode bar. */}
          <div className="sm:hidden">
            <DropdownMenuSeparator />
            <DropdownMenuLabel>{t('corner.cardSize')}</DropdownMenuLabel>
            <DropdownMenuRadioGroup value={String(scaleValue[0])} onValueChange={(v) => setScaleValue([Number(v)])}>
              {CARD_SCALE_STEPS.map((step) => (
                <DropdownMenuRadioItem key={step.value} value={String(step.value)}>{t(step.labelKey)}</DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </div>

          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={onOpenTour} className="cursor-pointer">
            <HelpCircle className="mr-2 h-4 w-4" />
            <span>{t('corner.replayTour')}</span>
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setFeedbackOpen(true)} className="cursor-pointer">
            <MessageSquarePlus className="mr-2 h-4 w-4" />
            <span>{t('corner.sendFeedback')}</span>
          </DropdownMenuItem>

          <DropdownMenuSeparator />
          <DropdownMenuLabel>{t('corner.information')}</DropdownMenuLabel>
          <DropdownMenuItem asChild>
            <a href="/about" className="cursor-pointer">
              <Info className="mr-2 h-4 w-4" />
              <span>{t('corner.about')}</span>
            </a>
          </DropdownMenuItem>
          <DropdownMenuItem asChild>
            <a href="/privacy" className="cursor-pointer">
              <Shield className="mr-2 h-4 w-4" />
              <span>{t('corner.privacy')}</span>
            </a>
          </DropdownMenuItem>
          <DropdownMenuItem asChild>
            <a href="/terms" className="cursor-pointer">
              <Shield className="mr-2 h-4 w-4" />
              <span>{t('corner.terms')}</span>
            </a>
          </DropdownMenuItem>
          <DropdownMenuItem asChild>
            <a href="https://stats.uptimerobot.com/YcL3JPgshk" target="_blank" rel="noopener noreferrer" className="cursor-pointer">
              <Activity className="mr-2 h-4 w-4" />
              <span>{t('corner.serviceStatus')}</span>
            </a>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <LanguageSuggestion />

      {/* Stays mounted: toastError() "Report" buttons open it pre-filled. */}
      {feedbackMounted && <FeedbackDialog triggerVariant="none" open={feedbackOpen} onOpenChange={setFeedbackOpen} />}
    </div>
  )
}
