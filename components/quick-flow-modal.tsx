"use client"

import type { ReactNode } from "react"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { motion } from "framer-motion"
import { BookOpenText, Loader2, PartyPopper, SkipForward, Undo2 } from "lucide-react"
import { getProviderWikiUrl } from "@/lib/constants"
import { tCurrent, useI18n } from "@/lib/i18n/use-i18n"
import { cn } from "@/lib/utils"

export type QuickFlowPhase = "welcome" | "playing" | "summary"

interface QuickFlowModalProps {
  open: boolean
  /** Owned by the caller, which also owns the queue and decisions. */
  phase: QuickFlowPhase
  onPhaseChange: (phase: QuickFlowPhase) => void
  onOpenChange: (open: boolean) => void
  /** True once at least one decision has been made this session. */
  hasProgress: boolean
  welcome: ReactNode
  playing: ReactNode
  summary: ReactNode
}

/** Shell shared by Quick Teach and Quick Review. Closing mid-play after a decision goes to the summary instead. */
export function QuickFlowModal({
  open,
  phase,
  onPhaseChange,
  onOpenChange,
  hasProgress,
  welcome,
  playing,
  summary,
}: QuickFlowModalProps) {
  const handleClose = (val: boolean) => {
    if (!val && phase === "playing" && hasProgress) {
      onPhaseChange("summary")
      return
    }
    onOpenChange(val)
  }

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent
        overlayClassName="backdrop-blur-none bg-background/60"
        className="max-w-lg w-full max-h-[90vh] flex flex-col p-0 gap-0 overflow-hidden sm:rounded-xl"
        showCloseButton={false}
      >
        {phase === "welcome" && welcome}
        {phase === "playing" && playing}
        {phase === "summary" && summary}
      </DialogContent>
    </Dialog>
  )
}

export function QuickFlowWelcomeScreen({
  icon: Icon,
  title,
  description,
  middle,
  onStart,
  startLabel,
  startIcon: StartIcon,
}: {
  icon: React.ComponentType<{ className?: string }>
  title: string
  description: ReactNode
  middle: ReactNode
  onStart: () => void
  startLabel: string
  startIcon: React.ComponentType<{ className?: string }>
}) {
  useI18n()
  return (
    <div className="flex flex-col items-center text-center p-6 sm:p-8 gap-6">
      <div className="w-16 h-16 rounded-2xl bg-primary/10 flex items-center justify-center">
        <Icon className="w-8 h-8 text-primary-text" />
      </div>

      <DialogHeader className="items-center gap-2">
        <DialogTitle className="text-xl sm:text-2xl">{title}</DialogTitle>
        <DialogDescription className="text-sm sm:text-base max-w-sm">
          {description}
        </DialogDescription>
      </DialogHeader>

      {middle}

      <div className="text-xs text-muted-foreground flex flex-wrap items-center justify-center gap-x-3 gap-y-1">
        <span className="inline-flex items-center gap-1"><kbd className="font-mono bg-muted rounded px-1.5 py-0.5 border">{tCurrent("quickFlow.space")}</kbd> {tCurrent("quickFlow.skip")}</span>
        <span className="inline-flex items-center gap-1"><kbd className="font-mono bg-muted rounded px-1.5 py-0.5 border">{tCurrent("quickFlow.z")}</kbd> {tCurrent("quickFlow.undo")}</span>
        <span className="inline-flex items-center gap-1"><kbd className="font-mono bg-muted rounded px-1.5 py-0.5 border">{tCurrent("quickFlow.esc")}</kbd> {tCurrent("quickFlow.finish")}</span>
      </div>

      <Button size="lg" onClick={onStart} className="w-full max-w-xs gap-2 active:scale-[0.96] transition-transform duration-150">
        <StartIcon className="w-4 h-4" />
        {startLabel}
      </Button>
    </div>
  )
}

export function QuickFlowSummaryScreen({
  title,
  description,
  stats,
  onKeepGoing,
  keepGoingLabel,
  onDone,
}: {
  title: string
  description: ReactNode
  stats: ReactNode
  onKeepGoing: () => void
  keepGoingLabel: string
  onDone: () => void
}) {
  useI18n()
  return (
    <div className="flex flex-col items-center text-center p-6 sm:p-8 gap-6">
      <div className="w-16 h-16 rounded-2xl bg-primary/10 flex items-center justify-center">
        <PartyPopper className="w-8 h-8 text-primary-text" />
      </div>

      <DialogHeader className="items-center gap-2">
        <DialogTitle className="text-xl sm:text-2xl">{title}</DialogTitle>
        <DialogDescription className="text-sm sm:text-base">
          {description}
        </DialogDescription>
      </DialogHeader>

      <div className="grid grid-cols-2 gap-3 w-full max-w-xs">
        {stats}
      </div>

      <div className="flex flex-col sm:flex-row gap-2 w-full">
        <Button variant="outline" onClick={onKeepGoing} className="flex-1 active:scale-[0.96] transition-transform duration-150">
          {keepGoingLabel}
        </Button>
        <Button onClick={onDone} className="flex-1 active:scale-[0.97] transition-transform duration-150">
          {tCurrent("quickFlow.done")}
        </Button>
      </div>
    </div>
  )
}

export function QuickFlowStatBlock({ value, label, highlight }: { value: number; label: string; highlight?: boolean }) {
  return (
    <div className={cn("rounded-lg border p-3 flex flex-col items-center gap-0.5", highlight ? "border-primary/40 bg-primary/5" : "bg-muted/30")}>
      <span className={cn("text-2xl font-bold tabular-nums", highlight && "text-primary-text")}>{value}</span>
      <span className="text-[10px] text-muted-foreground uppercase tracking-wide">{label}</span>
    </div>
  )
}

export function QuickFlowTopBar({ badgesClassName, onFinish, children }: { badgesClassName: string; onFinish: () => void; children: ReactNode }) {
  useI18n()
  return (
    <div className="flex items-center justify-between gap-3 p-4 pb-3 border-b bg-muted/20 shrink-0">
      <div className={badgesClassName}>{children}</div>
      <Button variant="ghost" size="sm" onClick={onFinish} className="h-7 text-xs text-muted-foreground active:scale-[0.96] transition-transform duration-150">
        {tCurrent("quickFlow.finish")}
      </Button>
    </div>
  )
}

/** The stage's content while there is no card: loading, an error, or nothing left. */
export function QuickFlowEmptyState({ isLoading, error, loadingText, doneText }: { isLoading: boolean; error: string | null; loadingText: string; doneText: string }) {
  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      className="flex flex-col items-center gap-3 text-muted-foreground"
    >
      {isLoading ? (
        <>
          <Loader2 className="w-8 h-8 animate-spin" />
          <span className="text-sm">{loadingText}</span>
        </>
      ) : error ? (
        <span className="text-sm text-center max-w-xs">{error}</span>
      ) : (
        <span className="text-sm">{doneText}</span>
      )}
    </motion.div>
  )
}

export function QuickFlowWikiLink({ tag, className }: { tag: string; className?: string }) {
  useI18n()
  return (
    <Button
      asChild
      type="button"
      variant="ghost"
      size="sm"
      className={cn("h-7 text-xs gap-1.5 text-muted-foreground hover:text-foreground active:scale-[0.96] transition-transform duration-150", className)}
    >
      <a
        href={getProviderWikiUrl("danbooru", tag)}
        target="_blank"
        rel="noopener noreferrer"
        onClick={(e) => e.stopPropagation()}
      >
        <BookOpenText className="w-3.5 h-3.5" />
        {tCurrent("quickFlow.wiki")}
      </a>
    </Button>
  )
}

export function QuickFlowSkipUndo({
  className,
  skipDisabled,
  undoDisabled,
  onSkip,
  onUndo,
}: {
  className: string
  skipDisabled: boolean
  undoDisabled: boolean
  onSkip: () => void
  onUndo: () => void
}) {
  useI18n()
  return (
    <div className={className}>
      <Button type="button" variant="secondary" size="sm" disabled={skipDisabled} onClick={onSkip} className="flex-1 gap-1.5 active:scale-[0.96] transition-transform duration-150">
        <SkipForward className="w-3.5 h-3.5" />
        {tCurrent("quickFlow.skip")}
        <kbd className="ml-1 text-[10px] font-mono opacity-60">{tCurrent("quickFlow.space")}</kbd>
      </Button>
      <Button type="button" variant="secondary" size="sm" disabled={undoDisabled} onClick={onUndo} className="flex-1 gap-1.5 active:scale-[0.96] transition-transform duration-150">
        <Undo2 className="w-3.5 h-3.5" />
        {tCurrent("quickFlow.undo")}
        <kbd className="ml-1 text-[10px] font-mono opacity-60">{tCurrent("quickFlow.z")}</kbd>
      </Button>
    </div>
  )
}
