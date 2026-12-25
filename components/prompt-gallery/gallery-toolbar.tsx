"use client"

import { startTransition, useId, useOptimistic } from "react"
import { track } from "@/lib/analytics"
import { motion, useReducedMotion } from "framer-motion"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { ChevronDown, GraduationCap, Heart, History, Sparkles, Wrench } from "lucide-react"
import { SEGMENT_PILL_SPRING } from "@/lib/motion"
import { cn } from "@/lib/utils"
import { CardScaleControl } from "@/components/prompt-gallery/card-scale-control"
import { preloadToolDialogs } from "@/components/prompt-gallery/gallery-modals-loader"
import { useComfyEnabled } from "@/hooks/use-comfyui-settings"
import { useI18n } from "@/lib/i18n/use-i18n"
import type { MessageKey } from "@/lib/i18n"

type Mode = "browse" | "merge" | "pack"

const MODES: { id: Mode; labelKey: MessageKey; hintKey: MessageKey }[] = [
  { id: "browse", labelKey: "toolbar.modes.browse", hintKey: "toolbar.hints.browse" },
  { id: "merge", labelKey: "toolbar.modes.merge", hintKey: "toolbar.hints.merge" },
  { id: "pack", labelKey: "toolbar.modes.pack", hintKey: "toolbar.hints.pack" },
]

interface GalleryToolbarProps {
  showFavorites: boolean
  toggleFavorites: () => void
  favoritesCount: number
  showHistory: boolean
  toggleHistory: () => void
  historyCount?: number
  isMergeMode: boolean
  enableMergeMode: () => void
  disableMergeMode: () => void
  isPackMode: boolean
  enablePackMode: () => void
  disablePackMode: () => void
  onOpenReverseParser: () => void
  onOpenQuickTeach: () => void
  /** A mode button was hovered, focused or pressed: fetch that mode's code early. */
  onModeIntent?: (mode: Mode) => void
  scaleValue: number[]
  setScaleValue: (value: number[]) => void
}

/** Mode bar under the search row: Browse/Merge/Pack are mutually exclusive, so one segmented choice. */
export function GalleryToolbar({
  showFavorites,
  toggleFavorites,
  favoritesCount,
  showHistory,
  toggleHistory,
  historyCount,
  isMergeMode,
  enableMergeMode,
  disableMergeMode,
  isPackMode,
  enablePackMode,
  disablePackMode,
  onOpenReverseParser,
  onOpenQuickTeach,
  onModeIntent,
  scaleValue,
  setScaleValue,
}: GalleryToolbarProps) {
  const pillId = useId()
  const reduceMotion = useReducedMotion()
  const { t } = useI18n()

  const committedMode: Mode = isMergeMode ? "merge" : isPackMode ? "pack" : "browse"
  // Entering Merge/Pack re-renders most of the page; the optimistic value moves the pill
  // right away and the switch runs as a transition, so the pill's spring isn't frozen.
  const [mode, setOptimisticMode] = useOptimistic(committedMode)
  const activeMode = MODES.find((m) => m.id === mode)!
  const comfyMode = useComfyEnabled()
  // With Send to ComfyUI on, Browse's buttons send instead of copying.
  const modeHint = comfyMode && activeMode.id === "browse" ? t('toolbar.hints.comfyBrowse') : t(activeMode.hintKey)

  const selectMode = (next: Mode) => {
    // Pack again while in Pack Mode still opens the pack screen (it may be closed behind a bar).
    if (next === mode && next !== "pack") return
    const prev = committedMode
    startTransition(() => {
      setOptimisticMode(next)
      if (next === "browse") {
        if (isMergeMode) disableMergeMode()
        if (isPackMode) disablePackMode()
      } else if (next === "merge") {
        enableMergeMode()
      } else {
        enablePackMode()
      }
    })
    if (prev === "merge" || next === "merge") {
      track('merge_mode_toggled', { action: next === "merge" ? 'enable' : 'disable' })
    }
    if (prev === "pack" || next === "pack") {
      track('pack_mode_toggled', { action: next === "pack" ? 'enable' : 'disable' })
    }
  }

  const handleModeKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const delta = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0
    if (!delta) return
    e.preventDefault()
    const index = MODES.findIndex((m) => m.id === mode)
    const nextIndex = (index + delta + MODES.length) % MODES.length
    selectMode(MODES[nextIndex].id)
    e.currentTarget.querySelectorAll<HTMLButtonElement>("[role='radio']")[nextIndex]?.focus()
  }

  return (
    <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
      <div className="flex flex-col gap-1.5 sm:flex-row sm:items-center sm:gap-3" data-tour="modes">
        <span className="hidden text-sm font-medium text-muted-foreground sm:inline">{t('toolbar.modeLabel')}</span>
        <div
          role="radiogroup"
          aria-label={t('toolbar.modeLabel')}
          onKeyDown={handleModeKeyDown}
          className="grid h-11 grid-cols-3 gap-0.5 rounded-lg border border-input bg-muted/50 p-[3px] sm:h-10 sm:w-[264px]"
        >
          {MODES.map((m) => {
            const active = m.id === mode
            return (
              <button
                key={m.id}
                type="button"
                role="radio"
                data-mode={m.id}
                aria-checked={active}
                tabIndex={active ? 0 : -1}
                onClick={() => selectMode(m.id)}
                onPointerEnter={() => onModeIntent?.(m.id)}
                onPointerDown={() => onModeIntent?.(m.id)}
                onFocus={() => onModeIntent?.(m.id)}
                className={cn(
                  "relative rounded-md text-sm font-medium pointer-coarse:after:absolute pointer-coarse:after:inset-x-0 pointer-coarse:after:-inset-y-1 transition-[color,transform] duration-150 ease-out active:scale-[0.97] motion-reduce:active:scale-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  active ? "text-foreground" : "text-muted-foreground hover:text-foreground"
                )}
              >
                {active && (
                  <motion.span
                    layoutId={`${pillId}-mode-pill`}
                    aria-hidden="true"
                    className="absolute inset-0 rounded-md bg-background shadow-sm"
                    transition={reduceMotion ? { duration: 0 } : SEGMENT_PILL_SPRING}
                  />
                )}
                <span className="relative">{t(m.labelKey)}</span>
              </button>
            )
          })}
        </div>
        <span className="text-center text-xs text-muted-foreground sm:text-left">{modeHint}</span>
      </div>

      <div className="flex items-center justify-between gap-1 sm:justify-start">
        <Button
          type="button"
          variant="ghost"
          aria-pressed={showFavorites}
          onClick={() => {
            toggleFavorites()
            track('favorites_panel_toggled', { action: showFavorites ? 'close' : 'open' })
          }}
          className={cn("h-11 gap-1.5 px-1.5 sm:h-10 sm:gap-2 sm:px-3", showFavorites && "bg-primary/10 text-primary-text hover:bg-primary/15 hover:text-primary-text")}
        >
          <Heart className={cn("h-4 w-4", showFavorites && "fill-current")} />
          {t('toolbar.favorites')}
          <span className="text-xs text-muted-foreground tabular-nums">{favoritesCount}</span>
        </Button>
        <Button
          type="button"
          variant="ghost"
          aria-pressed={showHistory}
          onClick={() => {
            toggleHistory()
            track('history_panel_toggled', { action: showHistory ? 'close' : 'open' })
          }}
          className={cn("h-11 gap-1.5 px-1.5 sm:h-10 sm:gap-2 sm:px-3", showHistory && "bg-primary/10 text-primary-text hover:bg-primary/15 hover:text-primary-text")}
        >
          <History className="h-4 w-4" />
          {t('toolbar.history')}
          {!!historyCount && <span className="text-xs text-muted-foreground tabular-nums">{historyCount}</span>}
        </Button>

        <div className="mx-1 hidden h-5 w-px bg-border sm:block" />

        <DropdownMenu onOpenChange={(open) => { if (open) preloadToolDialogs() }}>
          <DropdownMenuTrigger asChild>
            <Button type="button" variant="outline" className="h-11 gap-1.5 px-2 sm:h-10 sm:gap-2 sm:px-3">
              <Wrench className="h-4 w-4" />
              {t('toolbar.tools')}
              <ChevronDown className="hidden h-3.5 w-3.5 text-muted-foreground min-[380px]:block" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-64">
            <DropdownMenuItem onSelect={onOpenReverseParser} className="cursor-pointer items-start gap-3 py-2">
              <Sparkles className="mt-0.5 h-4 w-4 shrink-0" />
              <span className="flex flex-col gap-0.5">
                <span className="font-medium">{t('toolbar.importClean')}</span>
                <span className="text-xs text-muted-foreground">{t('toolbar.importCleanHint')}</span>
              </span>
            </DropdownMenuItem>
            <DropdownMenuItem
              onSelect={() => {
                onOpenQuickTeach()
                track('quick_teach_opened')
              }}
              className="cursor-pointer items-start gap-3 py-2"
            >
              <GraduationCap className="mt-0.5 h-4 w-4 shrink-0" />
              <span className="flex flex-col gap-0.5">
                <span className="font-medium">{t('toolbar.quickTeach')}</span>
                <span className="text-xs text-muted-foreground">{t('toolbar.quickTeachHint')}</span>
              </span>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>

        {/* Mobile picks card size from the corner "⋯" menu (SiteCornerMenu). */}
        <div className="mx-1 hidden h-5 w-px bg-border sm:block" />
        <CardScaleControl scaleValue={scaleValue} setScaleValue={setScaleValue} className="hidden sm:flex" />
      </div>
    </div>
  )
}
