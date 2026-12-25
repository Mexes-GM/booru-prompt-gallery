"use client"

/**
 * "Choose outfits" beside Wearing while it has a library style: picks the outfits of each style the
 * pack may use. Each outfit shows its main pieces; a search narrows them by garment. With none
 * picked, a style uses all of its outfits.
 */
import { memo, useId, useMemo, useState } from "react"
import { Shirt } from "lucide-react"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Checkbox } from "@/components/ui/checkbox"
import { cn } from "@/lib/utils"
import { OUTFIT_PICK_TEXT as T, STYLE_TEXT } from "./pack-text"
import { useI18n } from "@/lib/i18n/use-i18n"

export interface OutfitPickerStyle {
  style: string
  /** The style's outfits, as the pack writes them. */
  outfits: readonly { outfitId: number; tags: readonly string[] }[]
  picked: readonly number[]
}

interface OutfitPickerProps {
  styles: readonly OutfitPickerStyle[]
  onChange: (style: string, ids: readonly number[]) => void
}

/** How many outfits the list shows before asking for a search. */
const SHOWN = 120

/** A tag as the list reads it: no weight, no escapes ("(black boots:1.2)" -> "black boots"). */
const plain = (tag: string) => tag.replace(/^\((.*):[\d.]+\)$/, "$1").replace(/\\(?=[()])/g, "")

export const OutfitPicker = memo(function OutfitPicker({ styles, onChange }: OutfitPickerProps) {
  useI18n()
  const [open, setOpen] = useState(false)
  const [chosen, setChosen] = useState<string | null>(null)
  const [query, setQuery] = useState("")
  const titleId = useId()
  const current = styles.find((s) => s.style === chosen) ?? styles[0]
  const picked = useMemo(() => new Set(current?.picked ?? []), [current])
  const search = query.trim().toLowerCase()
  const rows = useMemo(() => {
    if (!current) return []
    const words = search.split(/\s+/).filter(Boolean)
    const all = current.outfits.map((o) => ({ id: o.outfitId, text: o.tags.map(plain).join(", ") }))
    const found = words.length === 0 ? all : all.filter((r) => words.every((w) => r.text.includes(w)))
    // Picked ones first, so they stay in sight.
    return [...found.filter((r) => picked.has(r.id)), ...found.filter((r) => !picked.has(r.id))]
  }, [current, search, picked])
  if (!current) return null

  const toggle = (id: number) => {
    const next = picked.has(id) ? current.picked.filter((x) => x !== id) : [...current.picked, id]
    onChange(current.style, next)
  }
  const shown = rows.slice(0, SHOWN)
  const total = current.outfits.length

  return (
    <Popover open={open} onOpenChange={setOpen} closeOnScroll={false}>
      <PopoverTrigger
        aria-label={T.openSpoken}
        className={cn(
          "inline-flex h-7 max-w-full items-center gap-1 rounded-md px-2 text-xs font-medium text-foreground pointer-coarse:h-11",
          "transition-[background-color] duration-150 ease-out-strong",
          "hover:bg-muted data-[state=open]:bg-muted",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        )}
      >
        <Shirt className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
        <span className="truncate">{T.open}</span>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        collisionPadding={12}
        aria-labelledby={titleId}
        className="flex h-[min(30rem,var(--radix-popover-content-available-height))] w-[min(24rem,calc(100vw-1.5rem))] flex-col gap-3 p-4"
      >
        <div className="flex flex-col gap-1">
          <h3 id={titleId} className="text-sm font-semibold text-foreground">{STYLE_TEXT.chip(current.style)}</h3>
          <p className="text-xs text-muted-foreground text-pretty">{T.hint}</p>
        </div>
        {styles.length > 1 && (
          <div role="tablist" aria-label={T.openSpoken} className="flex flex-wrap gap-1">
            {styles.map((s) => (
              <button
                key={s.style}
                type="button"
                role="tab"
                aria-selected={s.style === current.style}
                onClick={() => { setChosen(s.style); setQuery("") }}
                className={cn(
                  "h-7 rounded-md px-2 text-xs font-medium pointer-coarse:h-11",
                  "transition-[color,background-color] duration-150 ease-out-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  s.style === current.style ? "bg-secondary text-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                {STYLE_TEXT.name(s.style)}
                {s.picked.length > 0 && <span className="ml-1 tabular-nums text-muted-foreground">{s.picked.length}</span>}
              </button>
            ))}
          </div>
        )}
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={T.search}
          aria-label={T.searchSpoken(current.style)}
          className="h-8 w-full rounded-md border border-input bg-background px-2.5 text-sm pointer-coarse:h-11 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
        <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
          <span className="tabular-nums" aria-live="polite">{T.count(current.picked.length, total)}</span>
          {current.picked.length > 0 && (
            <button
              type="button"
              onClick={() => onChange(current.style, [])}
              className="rounded px-1 font-medium text-foreground underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {T.all(total)}
            </button>
          )}
        </div>
        {rows.length === 0 && <p className="text-xs text-muted-foreground">{T.none(query.trim())}</p>}
        <ul className="-mx-1 min-h-0 flex-1 overflow-y-auto overscroll-contain" aria-label={STYLE_TEXT.chip(current.style)}>
          {shown.map((r) => (
            <li key={r.id}>
              <label className="flex cursor-pointer items-start gap-2 rounded-md px-1 py-1.5 text-[13px] leading-snug hover:bg-muted pointer-coarse:py-2.5">
                <Checkbox checked={picked.has(r.id)} onCheckedChange={() => toggle(r.id)} className="mt-0.5" />
                <span className="min-w-0 text-pretty">{r.text}</span>
              </label>
            </li>
          ))}
        </ul>
        {rows.length > SHOWN && <p className="text-xs text-muted-foreground">{T.more(SHOWN, rows.length)}</p>}
      </PopoverContent>
    </Popover>
  )
})
