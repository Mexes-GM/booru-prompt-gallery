"use client"

/** Under a pasted prompt: what the pack understood of it, and which parts stay the same or vary. */
import { memo, useId } from "react"
import { PROMPT_PARTS, type PromptPart } from "@/lib/pack/brief"
import type { PromptOverview as Overview } from "@/hooks/use-prompt-reading"
import { tCurrent, useI18n } from "@/lib/i18n/use-i18n"
import { cn } from "@/lib/utils"
import { ChoiceGroup, type Choice } from "./choice-group"
import { PART_TEXT } from "./pack-text"
import { showTag } from "./slots"

type Keep = "same" | "varies"
const KEEP_CHOICES: Choice<Keep>[] = [
  { value: "same", get label() { return tCurrent("pack.reading.same") } },
  { value: "varies", get label() { return tCurrent("pack.reading.varies") } },
]

/** Tags shown before "+N": the row says what was understood, the pack has them all. */
const SHOWN = 4

function Tags({ tags }: { tags: readonly string[] }) {
  const more = tags.length - SHOWN
  return (
    <span className="text-xs leading-snug text-muted-foreground text-pretty" title={tags.map(showTag).join(", ")}>
      {tags.slice(0, SHOWN).map(showTag).join(", ")}
      {more > 0 && ` +${more}`}
    </span>
  )
}

export const PromptOverview = memo(function PromptOverview({
  overview,
  varies,
  onVariesChange,
  busy,
}: {
  overview: Overview
  varies: readonly PromptPart[]
  onVariesChange: (part: PromptPart, varies: boolean) => void
  busy: boolean
}) {
  useI18n()
  const id = useId()
  const fixed = (label: string, tags: readonly string[]) => tags.length > 0 && (
    <li className="flex min-h-9 items-center gap-3 py-1.5">
      <span className="min-w-0 flex-1">
        <span className="block text-[13px] font-medium text-foreground">{label}</span>
        <Tags tags={tags} />
      </span>
      <span className="shrink-0 text-xs text-muted-foreground">{tCurrent("pack.reading.alwaysSame")}</span>
    </li>
  )
  return (
    <section aria-label={tCurrent("pack.reading.heading")} aria-busy={busy} className={cn("transition-opacity duration-150", busy && "opacity-70")}>
      <ul className="divide-y divide-border/50">
        {fixed(tCurrent("pack.reading.character"), overview.character)}
        {PROMPT_PARTS.map((part) => {
          const tags = overview.parts[part]
          return (
            <li key={part} className="flex min-h-9 items-center gap-3 py-1.5">
              <span className="min-w-0 flex-1">
                <span id={`${id}-${part}`} className="block text-[13px] font-medium text-foreground">{PART_TEXT[part]}</span>
                {tags.length > 0 ? <Tags tags={tags} /> : <span className="text-xs text-muted-foreground">{tCurrent("pack.reading.notInPrompt")}</span>}
              </span>
              {tags.length > 0 && (
                <ChoiceGroup
                  size="sm"
                  choices={KEEP_CHOICES}
                  value={varies.includes(part) ? "varies" : "same"}
                  labelledBy={`${id}-${part}`}
                  onChange={(value) => onVariesChange(part, value === "varies")}
                  className="shrink-0"
                />
              )}
            </li>
          )
        })}
        {fixed(tCurrent("pack.reading.rest"), overview.rest)}
      </ul>
    </section>
  )
})
