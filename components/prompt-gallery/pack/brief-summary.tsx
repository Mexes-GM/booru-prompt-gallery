"use client"

/** The card in one line while it is folded away; the whole line opens it again. */
import { memo } from "react"
import { ChevronDown } from "lucide-react"
import { cn } from "@/lib/utils"
import { tCurrent, useI18n } from "@/lib/i18n/use-i18n"
import { PREVIEW_TEXT } from "./pack-text"

interface BriefSummaryProps {
  /** The parts of the line, in order; see briefSummaryParts. */
  parts: readonly string[]
  onExpand: () => void
  expanded?: boolean
  className?: string
}

export const BriefSummary = memo(function BriefSummary({ parts, onExpand, expanded = false, className }: BriefSummaryProps) {
  useI18n()
  const line = parts.length ? parts.join(" · ") : PREVIEW_TEXT.anything
  return (
    <button
      type="button"
      onClick={onExpand}
      aria-expanded={expanded}
      className={cn(
        "flex min-h-12 w-full min-w-0 items-center gap-3 rounded-xl border border-border/70 bg-card px-4 py-2.5 text-left shadow-xs",
        "transition-[border-color,background-color] duration-150 ease-out-strong hover:border-foreground/25",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
        className,
      )}
    >
      <span className="sr-only">{tCurrent("pack.brief.editPack")} </span>
      <span className="min-w-0 flex-1 truncate text-sm font-medium text-foreground">
        {parts.length === 0 ? <span className="text-muted-foreground">{line}</span> : line}
      </span>
      <ChevronDown
        className={cn("size-4 shrink-0 text-muted-foreground transition-transform duration-200 ease-out-strong motion-reduce:transition-none", expanded && "rotate-180")}
        aria-hidden
      />
    </button>
  )
})

interface PackPreviewProps {
  /** The parts of the line, in order; see briefSummaryParts. */
  parts: readonly string[]
  /** Prompts Generate will make. */
  count: number
  className?: string
}

/** The card in one line, to read: on a wide window it heads the prompts' column before the first prompts. */
export const PackPreview = memo(function PackPreview({ parts, count, className }: PackPreviewProps) {
  useI18n()
  return (
    <section aria-label={PREVIEW_TEXT.label} className={cn("space-y-1 pb-1", className)}>
      <p className={cn("text-base font-semibold leading-snug text-pretty", parts.length ? "text-foreground" : "text-muted-foreground")}>
        {parts.length ? parts.join(" · ") : PREVIEW_TEXT.anything}
      </p>
      <p className="text-[13px] tabular-nums text-muted-foreground">{PREVIEW_TEXT.hint(count)}</p>
    </section>
  )
})
