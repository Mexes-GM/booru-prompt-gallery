"use client"

/** The scene model's suggestions under a row of the card: small quiet buttons that add the tag as if typed. */
import { memo } from "react"
import { Plus } from "lucide-react"
import { cn } from "@/lib/utils"
import { HINT_TEXT } from "./pack-text"
import { showTag } from "./slots"
import { useI18n } from "@/lib/i18n/use-i18n"

interface HintChipsProps {
  tags: readonly string[]
  /** The row's name ("Doing"), for screen readers. */
  row: string
  onAdd: (tag: string) => void
}

export const HintChips = memo(function HintChips({ tags, row, onAdd }: HintChipsProps) {
  useI18n()
  if (tags.length === 0) return null
  return (
    <ul aria-label={HINT_TEXT.suggestions(row)} className="flex min-w-0 flex-wrap items-center gap-0.5">
      {tags.map((tag) => (
        <li key={tag} className="min-w-0">
          <button
            type="button"
            data-chip-offer=""
            onClick={() => onAdd(tag)}
            aria-label={HINT_TEXT.add(showTag(tag), row)}
            title={HINT_TEXT.suggestionHint}
            className={cn(
              "inline-flex h-6 max-w-full items-center gap-0.5 rounded-md px-2.5 text-xs text-muted-foreground pointer-coarse:h-9",
              "transition-[color,background-color] duration-150 ease-out-strong hover:bg-muted hover:text-foreground",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            )}
          >
            <Plus className="size-3 shrink-0" aria-hidden />
            <span className="truncate">{showTag(tag)}</span>
          </button>
        </li>
      ))}
    </ul>
  )
})
