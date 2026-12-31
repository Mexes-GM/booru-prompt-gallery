"use client"

/** Under a pasted prompt: what the pack understood of it, in the pack's own rows, and which stay the same or vary. */
import { memo, useId, type ReactNode } from "react"
import { PROMPT_PARTS, type PromptPart } from "@/lib/pack/brief"
import type { PromptOverview as Overview } from "@/hooks/use-prompt-reading"
import { tCurrent, useI18n } from "@/lib/i18n/use-i18n"
import { cn } from "@/lib/utils"
import { ChoiceGroup, type Choice } from "./choice-group"
import { SLOTS, showTag, type SlotId } from "./slots"

type Keep = "same" | "varies"
const KEEP_CHOICES: Choice<Keep>[] = [
  { value: "same", get label() { return tCurrent("pack.reading.same") } },
  { value: "varies", get label() { return tCurrent("pack.reading.varies") } },
]

const PART_SLOT: Record<PromptPart, SlotId> = { outfit: "wearing", pose: "doing", place: "where" }

function Row({ slot, label, labelId, tags, children }: { slot: SlotId; label?: string; labelId?: string; tags: readonly string[]; children: ReactNode }) {
  const { icon: Icon, iconClass, label: slotLabel } = SLOTS[slot]
  const text = tags.map(showTag).join(", ")
  return (
    <li className="flex min-h-12 items-center gap-3 py-2">
      <Icon className={cn("size-4 shrink-0", iconClass)} aria-hidden />
      <div className="min-w-0 flex-1">
        <p id={labelId} className="text-[13px] font-medium leading-5 text-foreground">{label ?? slotLabel}</p>
        <p className="line-clamp-2 text-xs leading-4 text-muted-foreground" title={text || undefined}>
          {text || tCurrent("pack.reading.notInPrompt")}
        </p>
      </div>
      {children}
    </li>
  )
}

/** Where a part has nothing to choose, its answer lines up with the switches' text. */
const Settled = ({ children }: { children: ReactNode }) => <span className="shrink-0 pr-2.5 text-xs font-medium text-muted-foreground">{children}</span>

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
  const same = <Settled>{tCurrent("pack.reading.same")}</Settled>
  return (
    <section aria-labelledby={`${id}-heading`} aria-busy={busy}>
      <h3 id={`${id}-heading`} className="pb-1 text-xs text-muted-foreground">{tCurrent("pack.reading.heading")}</h3>
      <ul className={cn("divide-y divide-border/50 transition-opacity duration-150", busy && "opacity-60")}>
        {overview.character.length > 0 && <Row slot="who" tags={overview.character}>{same}</Row>}
        {PROMPT_PARTS.map((part) => {
          const tags = overview.parts[part]
          return (
            <Row key={part} slot={PART_SLOT[part]} labelId={`${id}-${part}`} tags={tags}>
              {tags.length > 0 ? (
                <ChoiceGroup
                  size="sm"
                  choices={KEEP_CHOICES}
                  value={varies.includes(part) ? "varies" : "same"}
                  labelledBy={`${id}-${part}`}
                  onChange={(value) => onVariesChange(part, value === "varies")}
                  className="shrink-0"
                />
              ) : (
                <Settled>{tCurrent("pack.reading.varies")}</Settled>
              )}
            </Row>
          )
        })}
        {overview.rest.length > 0 && <Row slot="style" label={tCurrent("pack.reading.rest")} tags={overview.rest}>{same}</Row>}
      </ul>
    </section>
  )
})
