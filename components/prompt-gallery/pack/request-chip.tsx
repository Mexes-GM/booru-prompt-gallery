"use client"

/**
 * One thing the card asks for, as a chip: a `request`, a `never` (marked with an icon, not only by
 * colour), a character's usual-look `trait` (removed traits stay struck through so they can be put
 * back) or an `offered` suggestion (the whole chip adds it). Remove and Restore carry
 * `data-chip-action`, so the row can move focus to a neighbour when a chip goes away.
 */
import { memo } from "react"
import { AlertTriangle, Ban, CircleAlert, Plus, Repeat2, RotateCcw, X } from "lucide-react"
import { DEFAULTS_TEXT } from "./pack-text"
import { tCurrent, useI18n } from "@/lib/i18n/use-i18n"
import { CATEGORY_CHIP_CLASS } from "../category-chip-styles"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { cn } from "@/lib/utils"

type RequestChipVariant = "request" | "never" | "trait" | "offered"

/** The colour of a request: its row's prompt category (Wearing, Doing, Where), or plain. */
export type RequestChipTone = "plain" | "appearance" | "clothing" | "pose" | "scenery"

interface RequestChipProps {
  label: string
  variant?: RequestChipVariant
  /** For `trait`: taken off the character's look, shown struck through. */
  removed?: boolean
  /** For `trait`: clothing the garments in Wearing replace. Struck through, with no action. */
  replaced?: boolean
  /** Wearing and Where: any kind of the tag (a condition) or exactly it; the switch is on the chip. */
  mode?: { exact: boolean; onToggle: () => void; ambience?: boolean }
  /** Doesn't apply now: struck through, with the reason for screen readers and as a tooltip. */
  inactive?: string
  /** One of the tags every new pack starts with: a small mark that takes it out of them. */
  inDefaults?: { onRemove: () => void }
  /** Remove (request, never, trait) or put back (a removed trait). */
  onRemove?: () => void
  onRestore?: () => void
  /** For `offered`: adds it to the card. */
  onAccept?: () => void
  /** For `offered`: the tags it would add, shown after the label. */
  detail?: string
  conflict?: string
  /** A quieter mark than `conflict`: the tag rarely appears with the rest of the card (said as its tooltip). Never blocks anything. */
  unusual?: string
  /** Picked by a first Backspace in the field; a second one removes it. */
  selected?: boolean
  /** Bolder, in the pack's colour, for a character's name. */
  strong?: boolean
  /** For `request`: the row's category colour. */
  tone?: RequestChipTone
  className?: string
}

const BASE =
  "inline-flex max-w-full min-w-0 items-center gap-1 rounded-md border text-[13px] leading-none h-7 pointer-coarse:h-9"

const SURFACE: Record<Exclude<RequestChipVariant, "offered">, string> = {
  request: "border-transparent bg-secondary text-foreground",
  never: "border-destructive-border bg-destructive-soft text-destructive-text",
  trait: "border-border bg-background/40 text-muted-foreground",
}

// The gallery's category chips (category-chip-styles), so a garment reads the same here and on a card.
const TONE: Record<Exclude<RequestChipTone, "plain">, string> = {
  appearance: CATEGORY_CHIP_CLASS.appearance,
  clothing: CATEGORY_CHIP_CLASS.clothing,
  pose: CATEGORY_CHIP_CLASS.pose,
  scenery: CATEGORY_CHIP_CLASS.scenery,
}

const STRONG = "border-mode-pack-border bg-mode-pack-soft text-mode-pack-text"

// Small to look at, 44 px to touch: the touch area grows past the chip (pointer-coarse),
// so chips keep flowing several to a line on a phone.
const ICON_BUTTON =
  "relative grid size-6 shrink-0 place-items-center rounded-[6px] " +
  "pointer-coarse:after:absolute pointer-coarse:after:-inset-2.5 pointer-coarse:after:content-[''] " +
  "transition-[color,background-color] duration-150 ease-out-strong " +
  "hover:bg-current/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"

function ConflictMark({ note, quiet = false }: { note: string; quiet?: boolean }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span
          tabIndex={0}
          role="img"
          aria-label={note}
          className={cn(
            "grid size-5 shrink-0 place-items-center rounded-[6px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            quiet ? "opacity-70 hover:opacity-100" : "text-warning-text",
          )}
        >
          {quiet ? <CircleAlert className="size-3.5" aria-hidden /> : <AlertTriangle className="size-3.5" aria-hidden />}
        </span>
      </TooltipTrigger>
      <TooltipContent className="max-w-64 text-xs">{note}</TooltipContent>
    </Tooltip>
  )
}

function OfferedChip({ label, detail, onAccept, className }: Pick<RequestChipProps, "label" | "detail" | "onAccept" | "className">) {
  return (
    <button
      type="button"
      data-chip-offer=""
      onClick={onAccept}
      className={cn(
        "inline-flex min-h-7 max-w-full items-start gap-1 rounded-md border border-dashed border-border px-2 py-1.5 text-left text-[13px] leading-tight text-muted-foreground pointer-coarse:min-h-11 pointer-coarse:items-center",
        "transition-[color,background-color,border-color] duration-150 ease-out-strong",
        "hover:border-foreground/30 hover:bg-secondary/60 hover:text-foreground",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        className,
      )}
    >
      <Plus className="mt-px size-3.5 shrink-0" aria-hidden />
      <span className="min-w-0 text-pretty">
        <span className="font-medium">{label}</span>
        {detail && <span className="font-normal"> · {detail}</span>}
      </span>
    </button>
  )
}

/** What Any and Exactly mean on a chip, said as its tooltip. */
const MODE_HINT: Record<"kind" | "ambience", Record<"any" | "exact", Parameters<typeof tCurrent>[0]>> = {
  kind: {
    any: "pack.chip.mode.anyKind",
    exact: "pack.chip.mode.exactKind",
  },
  ambience: {
    any: "pack.chip.mode.anyAmbience",
    exact: "pack.chip.mode.exactAmbience",
  },
} as const

function RequestChipInner({
  label,
  variant = "request",
  removed = false,
  replaced = false,
  mode,
  inactive,
  inDefaults,
  onRemove,
  onRestore,
  onAccept,
  detail,
  conflict,
  unusual,
  selected = false,
  strong = false,
  tone = "plain",
  className,
}: RequestChipProps) {
  useI18n()
  if (variant === "offered") return <OfferedChip label={label} detail={detail} onAccept={onAccept} className={className} />

  const struck = (variant === "trait" && (removed || replaced)) || !!inactive
  const restorable = variant === "trait" && removed
  const action = replaced && !removed ? undefined : restorable ? onRestore : onRemove
  return (
    <span
      title={inactive}
      className={cn(
        BASE,
        variant === "request" && strong ? STRONG : variant === "request" && tone !== "plain" && !inactive ? TONE[tone] : SURFACE[variant],
        mode ? "pl-0.5" : "pl-2",
        action ? "pr-0.5" : "pr-2",
        conflict && "border-warning-border",
        struck && "border-dashed",
        selected && "ring-2 ring-ring ring-offset-1 ring-offset-background",
        className,
      )}
    >
      {variant === "never" && <Ban className="size-3.5 shrink-0" aria-hidden />}
      {mode && (
        <button
          type="button"
          onClick={mode.onToggle}
          aria-pressed={mode.exact}
          aria-label={tCurrent("pack.chip.exactlyAria", { label })}
          title={tCurrent(MODE_HINT[mode.ambience ? "ambience" : "kind"][mode.exact ? "exact" : "any"])}
          className={cn(
            "relative h-6 shrink-0 rounded-[6px] px-1.5 text-[11px] font-medium",
            "pointer-coarse:after:absolute pointer-coarse:after:-inset-2.5 pointer-coarse:after:content-['']",
            "transition-[color,background-color] duration-150 ease-out-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            // In the chip's own colour: Exactly is filled, Any is plain text.
            mode.exact ? "bg-current/15 hover:bg-current/20" : "hover:bg-current/10",
          )}
        >
          {tCurrent(mode.exact ? "pack.chip.exactly" : "pack.chip.any")}
        </button>
      )}
      <span className={cn("truncate py-1", strong ? "font-semibold" : "font-medium", struck && "line-through")}>
        {variant === "never" && <span className="sr-only">{tCurrent("pack.chip.never")}</span>}
        {label}
        {struck && (
          <span className="sr-only">
            {inactive
              ? tCurrent("pack.chip.inactive", { reason: inactive })
              : removed
                ? tCurrent("pack.chip.removed")
                : tCurrent("pack.chip.replaced")}
          </span>
        )}
      </span>
      {conflict ? <ConflictMark note={conflict} /> : unusual && <ConflictMark note={unusual} quiet />}
      {inDefaults && (
        <button
          type="button"
          onClick={inDefaults.onRemove}
          aria-label={DEFAULTS_TEXT.removeOne(label)}
          title={DEFAULTS_TEXT.markHint}
          className={cn(ICON_BUTTON, "size-5 opacity-70 hover:opacity-100")}
        >
          <Repeat2 className="size-3" aria-hidden />
        </button>
      )}
      {action && (
        <button
          type="button"
          data-chip-action=""
          onClick={action}
          aria-label={tCurrent(restorable ? "pack.chip.restoreAria" : "pack.chip.removeAria", {
            label,
          })}
          className={ICON_BUTTON}
        >
          {restorable ? <RotateCcw className="size-3.5" aria-hidden /> : <X className="size-3.5" aria-hidden />}
        </button>
      )}
    </span>
  )
}

export const RequestChip = memo(RequestChipInner)
