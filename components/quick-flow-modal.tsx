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
import { PartyPopper } from "lucide-react"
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
        <span className="inline-flex items-center gap-1"><kbd className="font-mono bg-muted rounded px-1.5 py-0.5 border">Space</kbd> Skip</span>
        <span className="inline-flex items-center gap-1"><kbd className="font-mono bg-muted rounded px-1.5 py-0.5 border">Z</kbd> Undo</span>
        <span className="inline-flex items-center gap-1"><kbd className="font-mono bg-muted rounded px-1.5 py-0.5 border">Esc</kbd> Finish</span>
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
          Done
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
