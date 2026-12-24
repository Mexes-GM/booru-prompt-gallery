"use client"

/**
 * The classic builder's per-category editor: one row per pack axis, a line with its role (Keep,
 * Vary or Off) that opens on the base's tags, the subcategories and the pool. Rows set to Off
 * don't open. Deliberately neutral: the only accent is the Pack Mode colour on active controls.
 */
import { memo, useCallback, useEffect, useMemo, useState } from "react"
import { AnimatePresence, motion } from "framer-motion"
import { AlertTriangle, Ban, Check, ChevronDown, ChevronRight, Lock, Package, Pin, Plus, RefreshCw, RotateCcw, Shirt, Shuffle, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { TAG_CATEGORY_ICONS } from "@/components/tag-category-icon"
import { TagCategory } from "@/lib/tag-classifier"
import { MAX_MIN_TAGS_SLIDER, MAX_MIN_PACKS_SLIDER, type AxisTagMode, type SlotGroup } from "@/lib/pack/pack-generator"
import { poolEntriesFromInput, withoutKeptValues } from "@/lib/pack/classic-chips"
import { TAG_CATEGORIES, getTagSlotFromOverrides, slotsOf } from "@/lib/tag-taxonomy"
import { categoryLabel, subcategoryLabel } from "@/lib/i18n/tag-labels"
import { conflictReasonLabel } from "@/lib/i18n/conflict-labels"
import { DEFAULT_MIN_SET_TAGS, MAX_MIN_SET_TAGS, type ClassicChipControls, type PackCategoryState, type PackSlotState } from "@/hooks/use-pack-mode"
import { AddTagsField } from "./add-tags-field"
import { useLowMotion } from "@/hooks/use-low-motion"
import { getLocaleSnapshot, tCurrent, useI18n } from "@/lib/i18n/use-i18n"
import { Stepper } from "./count-stepper"
import { PACK_TOUR_OPEN_PARTS_EVENT } from "./pack-builder-tour"
import { PackSceneIdeas, previewTags } from "./pack-scene-ideas"
import type { PackBuilderStickyFooterProps } from "./pack-builder-sticky-footer"

const EMPTY_GROUPS: SlotGroup[] = []
const EMPTY_COUNTS: Record<string, number> = {}
const EMPTY_TAGS: string[] = []
const NO_MODES: Partial<Record<TagCategory, AxisTagMode>> = {}

function slotLabel(slot: string | null): string {
  return slot ? subcategoryLabel(slot.split(":")[1]) : tCurrent("pack.category.other")
}

const CATEGORY_STATE_OPTIONS: { value: PackCategoryState; label: string; hint: string }[] = [
  { value: "keep", get label() { return tCurrent("pack.category.keep") }, get hint() { return tCurrent("pack.category.keepHint") } },
  { value: "vary", get label() { return tCurrent("pack.category.vary") }, get hint() { return tCurrent("pack.category.varyHint") } },
  { value: "off", get label() { return tCurrent("pack.category.off") }, get hint() { return tCurrent("pack.category.offHint") } },
]

const SLOT_STATE_META: Record<PackSlotState, { label: string; icon: typeof Lock }> = {
  base: { get label() { return tCurrent("pack.category.keep") }, icon: Lock },
  vary: { get label() { return tCurrent("pack.category.vary") }, icon: Shuffle },
  off: { get label() { return tCurrent("pack.category.off") }, icon: Ban },
}

/** The remove X shows on hover or keyboard focus with a mouse, and always on touch screens. */
function TagChip({
  text,
  tone = "default",
  onRemove,
  removeLabel,
  onToggle,
  note,
  title,
  lowMotion,
}: {
  text: string
  tone?: "default" | "kept" | "faded"
  onRemove?: () => void
  removeLabel?: string
  /** Pins the tag in every prompt, or leaves it to the sampling. */
  onToggle?: () => void
  /** A short warning for this chip (a pin that contradicts another kept tag). */
  note?: string
  /** Tooltip of a chip that can't be switched, saying why. */
  title?: string
  lowMotion: boolean
}) {
  const toneClass =
    tone === "kept"
      ? "bg-foreground/[0.07] border-border text-foreground"
      : tone === "faded"
        ? "border-dashed border-border/60 text-faint-foreground"
        : "bg-muted/40 border-border/50 text-foreground/85"
  return (
    <motion.span
      layout={!lowMotion}
      initial={lowMotion ? { opacity: 0 } : { opacity: 0, scale: 0.85 }}
      animate={lowMotion ? { opacity: 1 } : { opacity: 1, scale: 1 }}
      exit={lowMotion ? { opacity: 0 } : { opacity: 0, scale: 0.85 }}
      transition={lowMotion ? { duration: 0.12 } : { type: "spring", stiffness: 500, damping: 32 }}
      className={`group inline-flex items-center gap-1 max-w-full rounded-md border px-1.5 py-0.5 font-mono text-xs leading-5 ${toneClass}`}
    >
      {onToggle ? (
        <button
          type="button"
          aria-pressed={tone === "kept"}
          aria-label={tCurrent("pack.category.pinAria", { tag: text })}
          title={tCurrent(tone === "kept" ? "pack.category.pinnedTitle" : "pack.category.unpinnedTitle")}
          onClick={onToggle}
          className="relative inline-flex items-center gap-1 min-w-0 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:after:absolute pointer-coarse:after:-inset-y-2.5 pointer-coarse:after:inset-x-0 pointer-coarse:after:content-['']"
        >
          {tone === "kept" && <Pin className="w-3 h-3 flex-shrink-0" aria-hidden />}
          <span className="truncate max-w-[16rem]">{text}</span>
        </button>
      ) : (
        <span className="inline-flex items-center gap-1 min-w-0" title={title ?? text}>
          {title && tone === "kept" && <Pin className="w-3 h-3 flex-shrink-0" aria-hidden />}
          <span className="truncate max-w-[16rem]">{text}</span>
        </span>
      )}
      {note && (
        <span title={note} role="img" aria-label={note} className="inline-flex">
          <AlertTriangle className="w-3 h-3 flex-shrink-0 text-warning-text" aria-hidden />
        </span>
      )}
      {onRemove && (
        <button
          type="button"
          onClick={onRemove}
          aria-label={removeLabel ?? tCurrent("pack.category.remove", { tag: text })}
          className="relative -mr-0.5 rounded p-0.5 text-faint-foreground opacity-0 group-hover:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100 pointer-coarse:px-2.5 pointer-coarse:after:absolute pointer-coarse:after:-inset-y-3.5 pointer-coarse:after:left-0 pointer-coarse:after:-right-3 pointer-coarse:after:content-[''] hover:text-destructive-text hover:bg-destructive-soft transition-[color,background-color,opacity]"
        >
          <X className="w-3 h-3" />
        </button>
      )}
    </motion.span>
  )
}

/** A base chip's pin can't be switched in a category on Keep. */
/** One sentence per pair of pinned tags that rarely go together ({tag: the one it clashes with}). */
export function pinnedConflictLines(conflicts: Readonly<Record<string, string>>, shown: readonly string[]): string[] {
  const seen = new Set<string>()
  const lines: string[] = []
  for (const tag of shown) {
    const other = conflicts[tag]
    if (!other) continue
    const otherText = conflictReasonLabel(other)
    const key = [tag, otherText].sort().join("\u0000")
    if (seen.has(key)) continue
    seen.add(key)
    lines.push(tCurrent("pack.category.conflict", { tag, other: otherText }))
  }
  return lines
}

/** Warnings for pinned tags that rarely go together. */
export function PinnedConflicts({ lines }: { lines: readonly string[] }) {
  if (lines.length === 0) return null
  return (
    <div className="space-y-0.5" aria-live="polite">
      {lines.map((line) => (
        <p key={line} className="flex items-start gap-1.5 text-xs text-warning-text">
          <AlertTriangle className="w-3 h-3 flex-shrink-0 mt-0.5" aria-hidden />
          <span>{line}</span>
        </p>
      ))}
    </div>
  )
}

export { Stepper as PackStepper }

function RowLabel({ pt = "pt-1", children }: { pt?: string; children: React.ReactNode }) {
  return <span className={`w-14 flex-shrink-0 ${pt} text-xs font-medium text-muted-foreground`}>{children}</span>
}

function ModeOption({ checked, onClick, title, icon: Icon, children }: { checked: boolean; onClick: () => void; title: string; icon?: typeof Lock; children: React.ReactNode }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={checked}
      onClick={onClick}
      title={title}
      className={`h-7 pointer-coarse:h-11 px-2 rounded text-xs ${Icon ? "inline-flex items-center gap-1 " : ""}${checked ? "bg-muted text-foreground font-semibold" : "hover:text-foreground"}`}
    >
      {Icon && <Icon className="w-3 h-3" />}
      {children}
    </button>
  )
}

interface CategoryRowProps {
  category: TagCategory
  state: PackCategoryState
  onSetState: (category: TagCategory, state: PackCategoryState) => void
  /** Removed ones included, see excludedBaseTags. */
  baseTags: string[]
  keptTags: ReadonlySet<string>
  excludedBaseTags: ReadonlySet<string>
  onToggleExcludedBaseTag: (tag: string) => void
  onRestoreExcluded: (category: TagCategory) => void
  slotStateOf: (slot: string) => PackSlotState
  onSetSlotState: (slot: string, state: PackSlotState) => void
  tagOverrides: Record<string, string>
  values: string[]
  groups: SlotGroup[]
  slotCounts: Record<string, number>
  maxPerPrompt: number
  minCount: number
  mode: AxisTagMode
  onMinCountChange: (category: TagCategory, count: number) => void
  onModeChange?: (category: TagCategory, mode: AxisTagMode) => void
  /** Clothing only: the pool comes from the outfit library. */
  fromLibrary?: boolean
  onLibraryChange?: (on: boolean) => void
  libraryCount?: number | null
  onAdd: (category: TagCategory, value: string) => void
  onRemove: (category: TagCategory, value: string) => void
  onReseed: (category: TagCategory) => void
  isCollecting: boolean
  note?: string
  minSetTags: number
  onMinSetTagsChange: (category: TagCategory, count: number) => void
  hiddenThinSets: number
  /** Marks this row's controls as the Pack Builder tour's anchors. */
  tourRole?: boolean
  tourPool?: boolean
  chips?: ClassicChipControls
  /** Scenery only: the scene picker, and the picked scenes' titles for the summary. */
  scenePicker?: React.ReactNode
  pickedScenes?: string
}

const CategoryRow = memo(function CategoryRow({
  category,
  state,
  onSetState,
  baseTags,
  keptTags,
  excludedBaseTags,
  onToggleExcludedBaseTag,
  onRestoreExcluded,
  slotStateOf,
  onSetSlotState,
  tagOverrides,
  values,
  groups,
  slotCounts,
  maxPerPrompt,
  minCount,
  mode,
  onMinCountChange,
  onModeChange,
  fromLibrary = false,
  onLibraryChange,
  libraryCount = null,
  onAdd,
  onRemove,
  onReseed,
  isCollecting,
  note,
  minSetTags,
  onMinSetTagsChange,
  hiddenThinSets,
  tourRole,
  tourPool,
  chips,
  scenePicker,
  pickedScenes,
}: CategoryRowProps) {
  useI18n()
  const lowMotion = useLowMotion()
  const [adding, setAdding] = useState(false)
  const added = chips?.addedByCategory[category] ?? EMPTY_TAGS
  const [expanded, setExpanded] = useState(false)
  const [showSlots, setShowSlots] = useState(false)
  // The Pack Builder tour opens this row and its subcategories when it explains them.
  useEffect(() => {
    if (!tourPool) return
    const open = () => {
      setExpanded(true)
      setShowSlots(true)
    }
    window.addEventListener(PACK_TOUR_OPEN_PARTS_EVENT, open)
    return () => window.removeEventListener(PACK_TOUR_OPEN_PARTS_EVENT, open)
  }, [tourPool])
  const Icon = TAG_CATEGORY_ICONS[category]
  const def = TAG_CATEGORIES[category]
  const label = category === "appearance" ? tCurrent("pack.category.character") : categoryLabel(category)
  const isOpen = expanded && state !== "off"
  const bodyId = `pack-category-${category}`

  const visibleBase = baseTags.filter((t) => !excludedBaseTags.has(t))
  const removedCount = baseTags.length - visibleBase.length
  // A pool value every prompt keeps already moves to the Base line: it no longer varies.
  const poolValues = useMemo(() => withoutKeptValues(values, (tag) => keptTags.has(tag)), [values, keptTags])
  const poolGroups = useMemo(
    () => {
      if (poolValues.length === values.length) return groups
      const left = new Set(poolValues)
      return groups.map((g) => ({ ...g, values: g.values.filter((v) => left.has(v)) })).filter((g) => g.values.length > 0)
    },
    [groups, poolValues, values.length]
  )

  // Base tags per slot, for the subcategory list's "n on base" hints.
  const baseSlotCounts = useMemo(() => {
    const out: Record<string, number> = {}
    visibleBase.forEach((tag) => {
      const slot = getTagSlotFromOverrides(tag, tagOverrides)?.slot
      if (slot) out[slot] = (out[slot] ?? 0) + 1
    })
    return out
  }, [visibleBase, tagOverrides])

  const slots = slotsOf(category)
  const slotStates = slots.map((slot) => slotStateOf(slot))
  const customizedSlots = slots.filter((slot, i) => {
    const expected: PackSlotState = state === "keep" ? "base" : "vary"
    return state !== "off" && slotStates[i] !== expected
  }).length

  const ceiling = mode === "bundle" ? MAX_MIN_PACKS_SLIDER : Math.min(MAX_MIN_TAGS_SLIDER, maxPerPrompt > 0 ? maxPerPrompt : MAX_MIN_TAGS_SLIDER)
  const maxPicks = Math.max(1, Math.min(poolValues.length, ceiling))
  const picks = Math.max(1, Math.min(minCount, maxPicks))

  // A "full set" is an outfit for clothing; elsewhere (weapons, poses…) just a set.
  const unitKind = mode === "bundle" ? (category === "clothing" ? "outfit" : "set") : "tag"
  const unitLabel = (count: number) =>
    tCurrent(
      (`pack.category.unit.${unitKind}${count === 1 ? "One" : "Many"}`) as
        | "pack.category.unit.outfitOne"
        | "pack.category.unit.outfitMany"
        | "pack.category.unit.setOne"
        | "pack.category.unit.setMany"
        | "pack.category.unit.tagOne"
        | "pack.category.unit.tagMany",
    )

  const kept = visibleBase.filter((t) => keptTags.has(t))
  const conflictLines = chips ? pinnedConflictLines(chips.conflicts, [...kept, ...added]) : []
  // A pin outlives Off: those tags still go in every prompt, and the row says so.
  const pinnedHere = [...kept, ...added.filter((tag) => !chips?.dashed.has(tag))]
  const summary =
    state === "off"
      ? pinnedHere.length > 0
        ? tCurrent("pack.category.leftOutPinned", { tags: previewTags(pinnedHere, 3) })
        : tCurrent("pack.category.leftOut")
      : state === "keep"
        ? kept.length > 0
          ? previewTags(kept, 3)
          : tCurrent("pack.category.nothingKeep")
        : poolValues.length === 0
          ? isCollecting
            ? tCurrent("pack.category.collecting")
            : tCurrent("pack.category.noTags")
          : `${kept.length > 0 ? tCurrent("pack.category.alwaysPrefix", { tags: previewTags(kept, 3) }) : ""}${tCurrent("pack.category.countPicks", {
              count: poolValues.length,
              unit: unitLabel(poolValues.length),
              picks,
            })}`
  const summaryExtra =
    customizedSlots > 0
      ? tCurrent(
          customizedSlots === 1
            ? "pack.category.partChangedOne"
            : "pack.category.partChangedMany",
          { count: customizedSlots },
        )
      : ""

  // Commas separate tags, except in full sets, where they make one set.
  const addToPool = (text: string) => {
    poolEntriesFromInput(text, mode).forEach((value) => onAdd(category, value))
    return false
  }

  const showGrouping = mode === "individual" && poolGroups.some((g) => g.slot !== null)

  return (
    <section
      className={`rounded-xl border transition-colors ${state === "off" ? "border-border/40 bg-card/30" : "border-border/70 bg-card/70"}`}
      aria-label={label}
    >
      <div className="flex items-center gap-2 pr-2 sm:pr-3">
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          disabled={state === "off"}
          aria-expanded={state === "off" ? undefined : isOpen}
          aria-controls={state === "off" ? undefined : bodyId}
          className="flex items-center gap-2.5 min-w-0 flex-1 self-stretch px-3 sm:px-4 py-2.5 pointer-coarse:py-3 text-left rounded-l-xl hover:bg-muted/40 disabled:hover:bg-transparent disabled:cursor-default transition-colors"
        >
          <ChevronRight
            aria-hidden
            className={`w-3.5 h-3.5 flex-shrink-0 text-muted-foreground transition-transform ${isOpen ? "rotate-90" : ""} ${state === "off" ? "invisible" : ""}`}
          />
          <Icon className={`w-4 h-4 flex-shrink-0 ${state === "off" ? "text-faint-foreground" : "text-muted-foreground"}`} />
          <span className="min-w-0 flex-1">
            <span className={`block text-sm font-semibold leading-tight ${state === "off" ? "text-muted-foreground" : ""}`}>{label}</span>
            <span className={`block text-xs truncate ${state === "keep" && kept.length > 0 ? "font-mono text-foreground/80" : "text-muted-foreground"}`}>
              {pickedScenes && state !== "off" && (
                <span className="font-sans">{tCurrent("pack.category.scene", { scenes: pickedScenes })}</span>
              )}
              {summary}
              {pickedScenes && state === "off" && (
                <span className="font-sans">{tCurrent("pack.category.scenePaused")}</span>
              )}
              {summaryExtra && <span className="font-sans text-mode-pack-text">{summaryExtra}</span>}
            </span>
          </span>
        </button>

        <div
          className="inline-flex flex-shrink-0 rounded-lg border border-border/60 bg-muted/40 p-0.5"
          role="radiogroup"
          aria-label={tCurrent("pack.category.roleAria", { category: label })}
          data-pack-tour={tourRole ? "category-role" : undefined}
        >
          {CATEGORY_STATE_OPTIONS.map((opt) => {
            const active = state === opt.value
            return (
              <Tooltip key={opt.value}>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => onSetState(category, opt.value)}
                    className={`h-7 pointer-coarse:h-11 px-2.5 text-xs font-medium rounded-md transition-colors ${
                      active
                        ? opt.value === "off"
                          ? "bg-background text-foreground shadow-xs"
                          : "bg-mode-pack text-mode-pack-foreground shadow-xs"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {opt.label}
                  </button>
                </TooltipTrigger>
                <TooltipContent>{opt.hint}</TooltipContent>
              </Tooltip>
            )
          })}
        </div>
      </div>

      {isOpen && (
        <div id={bodyId} className="px-3 sm:px-4 pb-4 pt-1 space-y-3 border-t border-border/40">
          {note && <p className="pt-2 text-xs text-muted-foreground">{note}</p>}

          {(baseTags.length > 0 || chips) && (
            <div className="flex items-start gap-3 pt-2">
              <RowLabel>{tCurrent("pack.category.base")}</RowLabel>
              <div className="flex flex-wrap items-center gap-1.5 pointer-coarse:gap-x-3.5 pointer-coarse:gap-y-5 flex-1 min-w-0">
                <AnimatePresence initial={false} mode="popLayout">
                  {visibleBase.map((tag) => (
                    <TagChip
                      key={tag}
                      text={tag}
                      tone={keptTags.has(tag) ? "kept" : "faded"}
                      onToggle={chips && state !== "keep" ? () => chips.toggle(tag) : undefined}
                      title={chips && state === "keep" ? tCurrent("pack.category.keepTitle") : undefined}
                      note={chips?.conflicts[tag] ? tCurrent("pack.category.rarelyWith", { other: conflictReasonLabel(chips.conflicts[tag]) }) : undefined}
                      onRemove={() => onToggleExcludedBaseTag(tag)}
                      removeLabel={tCurrent("pack.category.removeEvery", { tag })}
                      lowMotion={lowMotion}
                    />
                  ))}
                  {added.map((tag) => (
                    <TagChip
                      key={`added:${tag}`}
                      text={tag}
                      tone={chips?.dashed.has(tag) ? "faded" : "kept"}
                      onToggle={chips ? () => chips.toggle(tag) : undefined}
                      note={chips?.conflicts[tag] ? tCurrent("pack.category.rarelyWith", { other: conflictReasonLabel(chips.conflicts[tag]) }) : undefined}
                      onRemove={() => chips?.remove(tag)}
                      removeLabel={tCurrent("pack.category.takeBack", { tag })}
                      lowMotion={lowMotion}
                    />
                  ))}
                </AnimatePresence>
                {chips && !adding && (
                  <button
                    type="button"
                    onClick={() => setAdding(true)}
                    aria-label={tCurrent("pack.category.addTo", { category: label })}
                    className="inline-flex items-center gap-1 min-h-7 pointer-coarse:min-h-11 px-1.5 text-xs text-muted-foreground hover:text-foreground"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    {tCurrent("pack.category.add")}
                  </button>
                )}
                {removedCount > 0 && (
                  <button
                    type="button"
                    onClick={() => onRestoreExcluded(category)}
                    className="inline-flex items-center gap-1 px-1.5 text-xs text-muted-foreground hover:text-foreground"
                  >
                    <RotateCcw className="w-3 h-3" />
                    {tCurrent("pack.category.removedRestore", { count: removedCount })}
                  </button>
                )}
                {visibleBase.length > 0 && state === "vary" && !visibleBase.some((t) => keptTags.has(t)) && (
                  <span className="self-center text-xs text-muted-foreground italic">{tCurrent("pack.category.replaced")}</span>
                )}
              </div>
            </div>
          )}
          {chips && adding && (
            <AddTagsField
              label={tCurrent("pack.category.addTo", { category: label })}
              onAdd={(text) => chips.add(category, text).length > 0}
              onDone={() => setAdding(false)}
              refusedMessage={tCurrent("pack.category.refused")}
            />
          )}
          {chips && <PinnedConflicts lines={conflictLines} />}

          {chips && (visibleBase.length > 0 || added.length > 0) && (
            <p className="text-xs text-muted-foreground">
              {tCurrent("pack.category.pinnedHint")}
            </p>
          )}

          {scenePicker && (
            <div className="flex items-start gap-3">
              <RowLabel>{tCurrent("pack.category.sceneLabel")}</RowLabel>
              <div className="flex-1 min-w-0">{scenePicker}</div>
            </div>
          )}

          <div className="flex items-start gap-3" data-pack-tour={tourPool ? "category-parts" : undefined}>
            <RowLabel>{tCurrent("pack.category.parts")}</RowLabel>
            <div className="flex-1 min-w-0">
              <button
                type="button"
                onClick={() => setShowSlots((v) => !v)}
                aria-expanded={showSlots}
                data-pack-tour={tourPool ? "category-parts-toggle" : undefined}
                className="inline-flex items-center gap-1.5 min-h-7 pointer-coarse:min-h-10 text-xs text-muted-foreground hover:text-foreground"
              >
                {tCurrent("pack.category.subcategories", { count: slots.length })}
                {customizedSlots > 0 && (
                  <span className="rounded-full bg-mode-pack-soft text-mode-pack-text border border-mode-pack-border px-1.5 text-xs font-semibold">
                    {tCurrent(
                      customizedSlots === 1
                        ? "pack.category.changedOne"
                        : "pack.category.changedMany",
                      { count: customizedSlots },
                    )}
                  </span>
                )}
                <ChevronDown className={`w-3.5 h-3.5 transition-transform ${showSlots ? "rotate-180" : ""}`} />
              </button>
              {showSlots && (
                <div className="mt-2 grid grid-cols-1 @md:grid-cols-2 @3xl:grid-cols-3 gap-1.5">
                  {slots.map((slot, i) => {
                    const slotState = slotStates[i]
                    const meta = SLOT_STATE_META[slotState]
                    const StateIcon = meta.icon
                    const onBase = baseSlotCounts[slot] ?? 0
                    const inPool = slotCounts[slot] ?? 0
                    const empty = onBase === 0 && inPool === 0
                    return (
                      <DropdownMenu key={slot}>
                        <DropdownMenuTrigger asChild>
                          <button
                            type="button"
                            className={`flex items-center gap-2 rounded-lg border px-2.5 py-1.5 pointer-coarse:py-2.5 text-left text-xs transition-colors hover:bg-muted/60 ${
                              slotState === "off" ? "border-dashed border-border/60 text-muted-foreground" : "border-border/60 bg-background/60"
                            } ${empty ? "opacity-50" : ""}`}
                          >
                            <StateIcon className={`w-3.5 h-3.5 flex-shrink-0 ${slotState === "vary" ? "text-mode-pack-text" : "text-muted-foreground"}`} />
                            <span className="font-medium capitalize truncate">{slotLabel(slot)}</span>
                            <span className="ml-auto text-xs text-muted-foreground tabular-nums whitespace-nowrap">
                              {onBase > 0 && tCurrent("pack.category.onBase", { count: onBase })}
                              {onBase > 0 && inPool > 0 && " · "}
                              {inPool > 0 && tCurrent("pack.category.inPool", { count: inPool })}
                            </span>
                          </button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="start" className="w-52">
                          <DropdownMenuLabel className="capitalize">{slotLabel(slot)}</DropdownMenuLabel>
                          <DropdownMenuSeparator />
                          <DropdownMenuRadioGroup value={slotState} onValueChange={(v) => onSetSlotState(slot, v as PackSlotState)}>
                            {(Object.keys(SLOT_STATE_META) as PackSlotState[]).map((s) => {
                              const ItemIcon = SLOT_STATE_META[s].icon
                              return (
                                <DropdownMenuRadioItem key={s} value={s} className="gap-2">
                                  <ItemIcon className="w-3.5 h-3.5 text-muted-foreground" />
                                  {SLOT_STATE_META[s].label}
                                </DropdownMenuRadioItem>
                              )
                            })}
                          </DropdownMenuRadioGroup>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    )
                  })}
                </div>
              )}
              {showSlots && (
                <p className="mt-2 flex items-center gap-x-3 gap-y-1 flex-wrap text-xs text-muted-foreground">
                  <span>{tCurrent("pack.category.pickPart")}</span>
                  <span className="inline-flex items-center gap-1"><Lock className="w-3 h-3" /> {tCurrent("pack.category.hintKeep")}</span>
                  <span className="inline-flex items-center gap-1"><Shuffle className="w-3 h-3 text-mode-pack-text" /> {tCurrent("pack.category.hintVary")}</span>
                  <span className="inline-flex items-center gap-1"><Ban className="w-3 h-3" /> {tCurrent("pack.category.hintOff")}</span>
                </p>
              )}
            </div>
          </div>

          {state === "vary" && (
            <div className="flex items-start gap-3" data-pack-tour={tourPool ? "category-pool" : undefined}>
              <RowLabel pt="pt-1.5">{tCurrent("pack.category.pool")}</RowLabel>
              <div className="flex-1 min-w-0 space-y-2">
                <div className="flex items-center gap-x-3 gap-y-2 flex-wrap text-xs text-muted-foreground">
                  {poolValues.length > 0 && (
                    <div className="flex items-center gap-1.5">
                      <span>{tCurrent("pack.category.perPrompt")}</span>
                      <Stepper
                        value={picks}
                        min={1}
                        max={maxPicks}
                        onChange={(v) => onMinCountChange(category, v)}
                        ariaLabel={tCurrent("pack.category.poolAria", { category: label, unit: unitLabel(picks) })}
                      />
                    </div>
                  )}
                  {onModeChange && (
                    <div className="inline-flex rounded-md border border-border/60 p-0.5" role="radiogroup" aria-label={tCurrent("pack.category.poolModeAria", { category: label })} data-pack-tour={tourPool ? "category-mode" : undefined}>
                      <ModeOption checked={mode === "individual" && !fromLibrary} onClick={() => onModeChange(category, "individual")} title={tCurrent("pack.category.looseTitle")}>
                        {tCurrent("pack.category.loose")}
                      </ModeOption>
                      <ModeOption checked={mode === "bundle" && !fromLibrary} onClick={() => onModeChange(category, "bundle")} title={tCurrent("pack.category.fullSetsTitle")} icon={Package}>
                        {tCurrent("pack.category.fullSets")}
                      </ModeOption>
                      {onLibraryChange && (
                        <ModeOption
                          checked={fromLibrary}
                          onClick={() => onLibraryChange(true)}
                          title={tCurrent("pack.category.outfitLibraryTitle")}
                          icon={Shirt}
                        >
                          {tCurrent("pack.category.outfitLibrary")}
                        </ModeOption>
                      )}
                    </div>
                  )}
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <button
                        type="button"
                        onClick={() => onReseed(category)}
                        className="inline-flex items-center gap-1 h-7 pointer-coarse:h-11 rounded px-1.5 hover:text-foreground hover:bg-muted"
                      >
                        <RefreshCw className="w-3 h-3" />
                        {tCurrent("pack.category.resample")}
                      </button>
                    </TooltipTrigger>
                    <TooltipContent>{tCurrent(fromLibrary ? "pack.category.resampleLibrary" : "pack.category.resamplePosts")}</TooltipContent>
                  </Tooltip>
                  {mode === "bundle" && (
                    <div className="flex items-center gap-1.5">
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <button type="button" className="cursor-default rounded-sm focus-ring">{tCurrent("pack.category.minPerSet")}</button>
                        </TooltipTrigger>
                        <TooltipContent className="max-w-xs">
                          {tCurrent("pack.category.minPerSetHint")}
                        </TooltipContent>
                      </Tooltip>
                      <Stepper
                        value={minSetTags}
                        min={1}
                        max={MAX_MIN_SET_TAGS}
                        onChange={(v) => onMinSetTagsChange(category, v)}
                        ariaLabel={tCurrent("pack.category.minSetAria", { category: label })}
                      />
                      {hiddenThinSets > 0 && (
                        <span className="tabular-nums text-muted-foreground">{tCurrent("pack.category.hidden", { count: hiddenThinSets })}</span>
                      )}
                    </div>
                  )}
                </div>

                {fromLibrary && (
                  <p className="text-xs text-muted-foreground">
                    {libraryCount === null
                      ? tCurrent("pack.category.libraryLoading")
                      : libraryCount === 0
                        ? tCurrent("pack.category.libraryEmpty")
                        : tCurrent("pack.category.libraryCount", {
                            count: poolValues.length,
                            total: libraryCount.toLocaleString(getLocaleSnapshot()),
                          })}
                  </p>
                )}
                <div className="flex flex-wrap gap-1.5 content-start">
                  <AnimatePresence initial={false} mode="popLayout">
                    {(showGrouping ? poolGroups : [{ slot: null, values: poolValues }]).flatMap((group) => [
                      showGrouping ? (
                        <motion.span
                          key={`h:${group.slot ?? "none"}`}
                          layout={!lowMotion}
                          className="basis-full flex items-center gap-2 pt-1 first:pt-0 text-xs font-medium text-muted-foreground capitalize"
                        >
                          {slotLabel(group.slot)}
                          <span className="h-px flex-1 bg-border/50" />
                        </motion.span>
                      ) : null,
                      ...group.values.map((value) => (
                        <TagChip
                          key={value}
                          text={value}
                          onToggle={chips ? () => chips.add(category, value) : undefined}
                          onRemove={() => onRemove(category, value)}
                          lowMotion={lowMotion}
                        />
                      )),
                    ])}
                  </AnimatePresence>
                  {poolValues.length === 0 && isCollecting &&
                    [56, 72, 48, 88, 64, 52].map((w, i) => (
                      <span key={i} className="h-6 rounded-md bg-muted animate-pulse" style={{ width: w }} />
                    ))}
                  {poolValues.length === 0 && !isCollecting && !fromLibrary && (
                    <span className="text-xs text-muted-foreground italic py-1">
                      {tCurrent("pack.category.nothingFound")}
                    </span>
                  )}
                </div>

                {chips && poolValues.length > 0 && (
                  <p className="text-xs text-muted-foreground">{tCurrent("pack.category.pinHint")}</p>
                )}

                <div className="max-w-md">
                  <AddTagsField
                    label={tCurrent("pack.category.addPool", { category: label })}
                    labelHidden
                    autoFocus={false}
                    onAdd={addToPool}
                    placeholder={
                      mode === "bundle"
                        ? tCurrent("pack.category.addSetPlaceholder")
                        : tCurrent("pack.category.addTagsPlaceholder", { category: label })
                    }
                  />
                </div>
              </div>
            </div>
          )}

          {state === "keep" && visibleBase.length === 0 && (
            <p className="text-xs text-muted-foreground italic flex items-center gap-1.5">
              <Check className="w-3 h-3" />
              {tCurrent("pack.category.baseEmpty", { category: label })}
            </p>
          )}
        </div>
      )}
    </section>
  )
})

type PackCategoryListProps = Pick<
  PackBuilderStickyFooterProps,
  | "categoryStates" | "onSetCategoryState" | "baseClassified" | "lockedTags" | "excludedBaseTags" | "onToggleExcludedBaseTag"
  | "onRestoreExcludedBaseTags" | "slotStateOf" | "onSetSlotState" | "tagOverrides" | "axisValues" | "axisSlotGroups"
  | "axisSlotCounts" | "axisMaxPerPrompt" | "axisMinCounts" | "axisTagModes" | "onSetAxisMinCount" | "onSetAxisTagMode"
  | "clothingFromLibrary" | "onSetClothingFromLibrary" | "libraryOutfitCount" | "onAddAxisValue" | "onRemoveAxisValue"
  | "onReseedAxis" | "hasMultipleCharacters" | "minSetTags" | "onSetMinSetTags" | "hiddenThinSets" | "classicChips"
  | "sceneIdeas" | "contentRating"
> & {
  categories: readonly TagCategory[]
  isCollecting: boolean
}

export function PackCategoryList({
  categories,
  categoryStates,
  onSetCategoryState,
  baseClassified,
  lockedTags,
  excludedBaseTags,
  onToggleExcludedBaseTag,
  onRestoreExcludedBaseTags: onRestoreExcluded,
  slotStateOf,
  onSetSlotState,
  tagOverrides,
  axisValues,
  axisSlotGroups,
  axisSlotCounts,
  axisMaxPerPrompt,
  axisMinCounts,
  axisTagModes = NO_MODES,
  onSetAxisMinCount,
  onSetAxisTagMode,
  clothingFromLibrary = false,
  onSetClothingFromLibrary,
  libraryOutfitCount = null,
  onAddAxisValue,
  onRemoveAxisValue,
  onReseedAxis,
  isCollecting,
  hasMultipleCharacters,
  minSetTags,
  onSetMinSetTags,
  hiddenThinSets,
  classicChips: chips,
  sceneIdeas,
  contentRating = null,
}: PackCategoryListProps) {
  useI18n()
  const keptTags = useMemo(() => new Set(lockedTags), [lockedTags])
  // One element, so the Scenery row only re-renders when the scenes or the rating change.
  const scenePicker = useMemo(
    () => (sceneIdeas ? <PackSceneIdeas controls={sceneIdeas} rating={contentRating} /> : undefined),
    [sceneIdeas, contentRating]
  )
  const pickedScenes = sceneIdeas?.applied.map((idea) => idea.title).join(", ") || undefined
  const firstVarying = categories.find((c) => categoryStates[c] === "vary")
  const handleRestore = useCallback((category: TagCategory) => onRestoreExcluded(category), [onRestoreExcluded])

  return (
    <div className="@container space-y-2">
      {categories.map((cat) => (
        <CategoryRow
          key={cat}
          category={cat}
          state={categoryStates[cat]}
          onSetState={onSetCategoryState}
          baseTags={baseClassified[cat] ?? EMPTY_TAGS}
          keptTags={keptTags}
          excludedBaseTags={excludedBaseTags}
          onToggleExcludedBaseTag={onToggleExcludedBaseTag}
          onRestoreExcluded={handleRestore}
          slotStateOf={slotStateOf}
          onSetSlotState={onSetSlotState}
          tagOverrides={tagOverrides}
          values={axisValues[cat] ?? EMPTY_TAGS}
          groups={axisSlotGroups[cat] ?? EMPTY_GROUPS}
          slotCounts={axisSlotCounts[cat] ?? EMPTY_COUNTS}
          maxPerPrompt={axisMaxPerPrompt[cat] ?? 0}
          minCount={axisMinCounts[cat] ?? 1}
          mode={axisTagModes[cat] ?? "individual"}
          onMinCountChange={onSetAxisMinCount}
          onModeChange={onSetAxisTagMode}
          fromLibrary={cat === "clothing" && clothingFromLibrary}
          onLibraryChange={cat === "clothing" ? onSetClothingFromLibrary : undefined}
          libraryCount={cat === "clothing" ? libraryOutfitCount : null}
          onAdd={onAddAxisValue}
          onRemove={onRemoveAxisValue}
          onReseed={onReseedAxis}
          isCollecting={isCollecting}
          minSetTags={minSetTags[cat] ?? DEFAULT_MIN_SET_TAGS}
          onMinSetTagsChange={onSetMinSetTags}
          hiddenThinSets={hiddenThinSets[cat] ?? 0}
          tourRole={cat === categories[0]}
          tourPool={cat === firstVarying}
          chips={chips}
          scenePicker={cat === "scenery" ? scenePicker : undefined}
          pickedScenes={cat === "scenery" ? pickedScenes : undefined}
          note={
            cat === "appearance" && hasMultipleCharacters
              ? tCurrent("pack.category.appearanceNote")
              : undefined
          }
        />
      ))}
    </div>
  )
}
