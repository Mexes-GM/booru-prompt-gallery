"use client"

/**
 * The pack builder made of the brief. It owns the pack's whole state, its source and the engine;
 * the gallery only gives it the environment and the start. A full-screen modal: while open the
 * gallery is hidden behind it and does no work, and focus stays inside until it closes.
 */
import { memo, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react"
import { AlertTriangle, ChevronDown, Info, Package, RefreshCw, Sparkles, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { TooltipProvider } from "@/components/ui/tooltip"
import { tCurrent, useI18n } from "@/lib/i18n/use-i18n"
import { toast } from "@/hooks/use-toast"
import { usePackBrief, type UsePackBriefResult } from "@/hooks/use-pack-brief"
import { usePackBriefScenes } from "@/hooks/use-pack-brief-scenes"
import { useSceneModelHints } from "@/hooks/use-scene-model-hints"
import { briefHintClassifier } from "@/lib/scene-model/hints"
import { SCENE_MODEL_BASE_URL, loadSceneModel } from "@/lib/scene-model/client"
import { usePackSources, type UsePackSourcesResult } from "@/hooks/use-pack-sources"
import { useTagSuggestions } from "@/hooks/use-tag-suggestions"
import { briefShown, summaryLineShown, useBuilderLayout } from "./builder-layout"
import { useStableCallback } from "@/hooks/use-stable-callback"
import { usePackComfySend } from "@/hooks/use-pack-comfy-send"
import { once, packSendRow, usePackAddResolution, usePromptBody, warnTagsCopied, warnTagsSent } from "./pack-results"
import { useNaturalPrompt, usePromptFormat } from "@/hooks/use-natural-prompt"
import { useTagSlotEnrichment } from "@/hooks/use-tag-slot-enrichment"
import { usePackPromptSettings } from "@/hooks/use-pack-prompt-settings"
import { PackPromptOptions } from "./prompt-options"
import { packPromptFormat } from "@/lib/pack/pack-config-migration"
import { storedPackRating, withPackRating } from "@/lib/pack/pack-rating"
import { safeTrack, track } from "@/lib/analytics"
import { recordPromptCopy } from "@/lib/support-prompt"
import { copyText } from "@/lib/clipboard"
import type { PackRatingMode } from "@/hooks/use-pack-seed-search"
import type { BooruPost, BooruProvider } from "@/lib/booru/types"
import {
  addLook as addLookInBrief,
  addNever,
  addOther as addOtherInBrief,
  addTagExactly,
  canBeCondition,
  briefCompositions,
  PROMPT_PARTS,
  partOf,
  type PromptPart,
  briefTagName,
  routeTag,
  typedRole,
  setPeople as setPeopleInBrief,
  castTurns,
  addCast,
  emptyBrief,
  type CastMember,
  type PackBrief,
} from "@/lib/pack/brief"
import { readWeightedTag } from "@/lib/weight-utils"
import { DEFAULT_ROWS, briefFromCharacters, rowDefaults, rowMatchesDefaults, type DefaultRow } from "@/lib/pack/brief-history"
import type { CastRole } from "@/lib/pack/scene/cast"
import type { Permanence } from "@/lib/pack/scene/permanence"
import type { PackPeople } from "@/lib/pack/scene/scene-pool"
import { normalizeTagForPack } from "@/lib/pack/pack-generator"
import { landsIn, suggestedKindFor } from "./typed-tag"
import { splitTags } from "@/lib/utils/tag-utils"
import {
  axisRequests,
  BRIEF_EXAMPLES,
  briefAsksNothing,
  briefWithExample,
  briefFromCardPost,
  briefFromPastedPrompt,
  correctionAfterBriefChange,
  briefFromSearch,
  castPeopleNote,
  keptRows,
  lookOwner,
  changedRows,
  oneAxis,
  issuesFit,
  packProviderChoices,
  packCopyText,
  promptSize,
  withWaiting,
  loadedState,
  lockedWithTag,
  peopleFromCountTags,
  pickedPeopleNote,
  predictFit,
  mergeFitNotes,
  withSearchProgress,
  preferredPostIds,
  promptTokens,
  shortConditionRoles,
  menuOutfit,
  NEW_PACK_OUTFIT,
  shownOutfit,
  type BriefOutfit,
  type ConditionSupply,
  type FitNote,
  leftOutPosts,
  POSTS_OUTFIT_STYLE,
} from "@/lib/pack/brief-pack"
import type { PackPrompt } from "@/lib/pack/pack-generator"
import { preferredSearchIds, type SourcePlan } from "@/lib/pack/source-plan"
import type { NaturalPromptSource } from "@/lib/prompt/natural-format"
import { preloadNaturalPrompt } from "@/lib/prompt/natural-prompt-loader"

import { PROMPT_FORMATS, PROMPT_FORMAT_KEYS, type PromptFormat } from "@/lib/prompt/prompt-format"
import { cn } from "@/lib/utils"
import { PROVIDERS, PROVIDER_LABELS } from "../provider-select"
import { getProviderTagLimit } from "@/lib/booru/tag-limits"
import { InventedScenesSwitch, SearchDetails } from "./search-details"
import { savedResultOf, type SavedPack } from "@/lib/pack/saved-pack"
import { BUILDER_SWITCH_TEXT } from "./builder-switch"
import type { EntryOption } from "./tag-entry"
import { BriefSummary, PackPreview } from "./brief-summary"
import type { Choice } from "./choice-group"
import { scenePostHref } from "./scene-ref"
import { FitLine } from "./fit-line"
import { GenerateBar, ResultsToolbar } from "./generate-bar"
import { PackBriefPanel } from "./pack-brief-panel"
import { BLOCKED, BUILDER_TEXT, CAST_MODE_TEXT, RANDOM_CAST_TEXT, CHANGES_OPTIONS, EXAMPLE_TEXT, HINT_TEXT, TIP_TEXT, fitText, CORRECTION_TEXT, WEARING_TEXT, copyFailed, copyNoteText, DEFAULTS_TEXT, examplesHeading, SIZE_TEXT, STYLE_TEXT, PEOPLE_TEXT, COMPOSITION_TEXT, RATING_OPTIONS, PART_TEXT, START_TEXT, VARY_TEXT, missingText, type FitState } from "./pack-text"
import type { BriefPackResult } from "@/hooks/use-pack-brief-scenes"
import type { BriefOffer } from "./pack-brief-panel"
import { ResultRow, type ResultRowProps } from "./result-row"

import { SLOTS, briefSummaryParts, characterName, companionsLabel, showTag, type CharacterInfo, type SlotId, type TagSuggestion } from "./slots"
import { UndoNotice } from "./undo-notice"
import { useCharacterIndex } from "./cast-picker"
import { currentSource } from "@/lib/pack/character-lists"
import { castBrief, drawKey, drawRandomCast, drawsCast, needsRedraw, randomCastGender, redrawUsable } from "@/lib/pack/random-cast"
import { PackEmptyState, type ExampleBrief } from "./pack-empty-state"
import { PackTip } from "./pack-tip"
import { userPreferences } from "@/lib/storage"

/** Where a pack starts from: each way into Pack Mode. */
export type PackBriefStart =
  | { kind: "restored"; saved: SavedPack }
  /** `cast`: several characters picked at once, each with their gender; the pack is one per prompt. */
  | { kind: "characters"; names: readonly string[]; cast?: readonly CastMember[] }
  | { kind: "card"; post: BooruPost }
  /** `varies`: the parts each prompt brings its own of. `slots`: what the tag library says of the prompt's words (usePromptReading). */
  | { kind: "prompt"; text: string; varies?: readonly PromptPart[]; slots?: Record<string, string> }
  | { kind: "search"; search: string; character: string | null }

/** A correction from the results: what it was, and the pack as it was before, for Undo. */
interface Correction {
  id: number
  kind: "always" | "never"
  tag: string
  snapshot: BriefPackResult
  format: PromptFormat
  /** briefAfter is null until the correction lands. */
  briefBefore: PackBrief
  briefAfter: PackBrief | null
  /** waiting: the brief has the change, the remake hasn't started; done: Undo offered. */
  status: "waiting" | "running" | "done"
  message: string | null
}

/** What a start brought to the brief, for the note under the header. */
type StartNote =
  | { kind: "restored"; dropped: boolean }
  | { kind: "characters" }
  | { kind: "card"; named: boolean; outfit: string[]; pose: string[] }
  | { kind: "prompt" }
  | { kind: "search"; skipped: string[] }

export interface PackBriefBuilderProps {
  /** A new start needs a new `key` on the builder. */
  start: PackBriefStart
  /** While hidden the pack stays as it is. */
  open: boolean
  /** Opens the entry dialog for another pack; this one stays if the user cancels. */
  onNewPack: () => void
  /** The app's tag slots; the builder looks up the ones they don't cover itself. */
  tagOverrides: Record<string, string>
  provider: BooruProvider
  /** The rating when none is saved; the builder keeps and saves its own, `onRatingChange` only hears of it. */
  initialRating: PackRatingMode
  onRatingChange?: (rating: PackRatingMode) => void
  /** For a brief without a named character. */
  gallerySearch: string
  onExit: () => void
  onOpenClassic?: () => void
}

/** The row each part of a pack is edited in. */
const PART_ROW: Record<PromptPart, "wearing" | "doing" | "where"> = { outfit: "wearing", pose: "doing", place: "where" }

/** The brief a start makes, and what to say about it. Pure. `permanence` remakes it once that data has loaded. */
function begin(
  start: PackBriefStart,
  overrides: Record<string, string>,
  permanence?: (tag: string) => Permanence,
): { brief: PackBrief; note: StartNote } {
  switch (start.kind) {
    case "restored":
      return { brief: start.saved.brief, note: { kind: "restored", dropped: !!start.saved.resultsDropped } }
    case "characters":
      return { brief: start.cast ? addCast(emptyBrief(), start.cast) : briefFromCharacters([...start.names]), note: { kind: "characters" } }
    case "card": {
      // From the post's own character field, known to the taxonomy or not.
      const characters = splitTags(start.post.tag_string_character ?? "")
      const tags = splitTags(`${start.post.tag_string ?? ""} ${start.post.tag_string_character ?? ""}`)
      const { brief, offered } = briefFromCardPost(tags, characters, overrides, permanence)
      return { brief, note: { kind: "card", named: characters.length > 0, outfit: offered.outfit, pose: offered.pose } }
    }
    case "prompt": {
      return { brief: briefFromPastedPrompt(start.text, start.slots ? { ...start.slots, ...overrides } : overrides, { varies: start.varies, permanence }), note: { kind: "prompt" } }
    }
    case "search": {
      const { brief, skipped } = briefFromSearch(start.search, overrides, start.character, permanence)
      return { brief, note: { kind: "search", skipped } }
    }
  }
}

/**
 * Closed, the screen stays mounted (the pack and its posts wait here) but inert, with its
 * environment held as it was, so nothing is fetched or worked out until it opens again.
 */
export const PackBriefBuilder = memo(function PackBriefBuilder(props: PackBriefBuilderProps) {
  useI18n()
  const { start, open, tagOverrides, onExit, onNewPack, onOpenClassic } = props
  // Kept here so the lookups every page of posts brings re-render the pack, never the gallery.
  const slots = useTagSlotEnrichment(tagOverrides)
  const [begun] = useState(() => ({
    ...begin(start, tagOverrides),
    remake: (permanence: (tag: string) => Permanence) => begin(start, tagOverrides, permanence).brief,
  }))
  // A pasted prompt's own phrases are read by the engine as the brief reads them.
  const promptSlots = start.kind === "prompt" ? start.slots : undefined
  const { phraseSlots } = begun.brief
  const overrides = useMemo(
    () => (phraseSlots || promptSlots ? { ...phraseSlots, ...promptSlots, ...slots.overrides } : slots.overrides),
    [phraseSlots, promptSlots, slots.overrides]
  )
  const pack = usePackBrief(overrides, begun.brief, { seeded: start.kind === "restored", remake: begun.remake })
  // The pack keeps the booru it started with, and the gallery search only when it started from it: another start
  // has nothing to do with what the gallery is showing. Only "New pack" takes the gallery's current ones.
  const [startSource, setStartSource] = useState(() => start.kind === "restored"
    ? { provider: start.saved.provider, gallerySearch: start.saved.gallerySearch }
    : { provider: props.provider, gallerySearch: start.kind === "search" ? props.gallerySearch : "" })
  const onProviderChange = useCallback((provider: BooruProvider) => setStartSource((s) => ({ ...s, provider })), [])
  // Saved in the preference the classic builder reads, never set in the gallery while open.
  const [rating, setRating] = useState<PackRatingMode>(() => {
    try {
      return storedPackRating(userPreferences.getPackSourceAnswers(), props.initialRating)
    } catch {
      return props.initialRating
    }
  })
  const { onRatingChange, gallerySearch: currentSearch } = props
  const changeRating = useCallback((next: PackRatingMode) => {
    setRating(next)
    try {
      userPreferences.setPackSourceAnswers(withPackRating(userPreferences.getPackSourceAnswers(), next, {
        ratingMode: next, tagsSource: "current", searchTags: currentSearch, booruProvider: startSource.provider,
      }))
    } catch {
      // Storage unavailable: the choice lasts this pack.
    }
    onRatingChange?.(next)
  }, [onRatingChange, startSource.provider, currentSearch])
  // While closed, the rest of the environment is held as it was when it closed.
  const [held, setHeld] = useState<PackBriefBuilderProps | null>(null)
  const [wasOpen, setWasOpen] = useState(open)
  if (wasOpen !== open) {
    setWasOpen(open)
    setHeld(open ? null : props)
  }
  const env = { ...(open || !held ? props : held), ...startSource, onProviderChange, overrides, enrichTagSlots: slots.enrich, rating }

  // The opener is read in a layout effect, before the browser moves focus off the hidden gallery.
  const headingRef = useRef<HTMLHeadingElement>(null)
  const screenRef = useRef<HTMLDivElement>(null)
  const returnRef = useRef<HTMLElement | null>(null)
  const wasOpenRef = useRef(false)
  const handingOverRef = useRef(false)
  const openClassic = useCallback(() => {
    handingOverRef.current = true
    onOpenClassic?.()
  }, [onOpenClassic])
  // Read as it gets focus, while a menu item is still in its open menu (it resolves to the trigger).
  const lastOutsideRef = useRef<HTMLElement | null>(null)
  useEffect(() => {
    if (open) return
    const onFocusIn = (e: FocusEvent) => {
      lastOutsideRef.current = returnTargetOf(e.target instanceof Element ? e.target : null)
    }
    document.addEventListener("focusin", onFocusIn)
    return () => document.removeEventListener("focusin", onFocusIn)
  }, [open])
  useLayoutEffect(() => {
    const wasOpen = wasOpenRef.current
    wasOpenRef.current = open
    if (open) {
      if (wasOpen) return
      const active = returnTargetOf(document.activeElement)
      const last = lastOutsideRef.current
      // An opener inside a menu or dialog that is closing gives way to the control read before.
      returnRef.current = active && !active.closest("[role='menu'], [role='dialog'], [role='alertdialog']") ? active : last ?? active
      return
    }
    if (!wasOpen) return
    // Another builder or dialog took over and places focus itself.
    const handedOver = handingOverRef.current
    handingOverRef.current = false
    if (handedOver || otherModalOpen(screenRef.current)) return
    // Without scrolling: the gallery puts its own scroll back right after this (PromptGallery).
    const back = returnRef.current
    returnRef.current = null
    if (back && isFocusable(back)) back.focus({ preventScroll: true })
    else document.querySelector<HTMLElement>('[role="radiogroup"][aria-label="Mode"] [data-mode="pack"]')?.focus({ preventScroll: true })
  }, [open])
  useEffect(() => {
    if (open) headingRef.current?.focus({ preventScroll: true })
  }, [open])
  // The guards at each end send Tab and Shift+Tab round to the other end.
  const focusEdge = useCallback((edge: "first" | "last") => {
    const items = tabbablesIn(screenRef.current)
    const item = edge === "first" ? items[0] : items[items.length - 1]
    ;(item ?? headingRef.current)?.focus({ preventScroll: true })
  }, [])
  const titleId = useId()

  // While open, focus that leaves for the page comes back to the last control used (or the title);
  // layers over the pack and the notifications keep theirs. Escape is heard on the document, after
  // anything inside that handles it first.
  const lastInsideRef = useRef<HTMLElement | null>(null)
  const onExitRef = useRef(onExit)
  useLayoutEffect(() => {
    onExitRef.current = onExit
  })
  useEffect(() => {
    if (!open) return
    const screen = screenRef.current
    if (!screen) return
    lastInsideRef.current = null
    const bringBack = () => {
      const last = lastInsideRef.current
      if (last && screen.contains(last) && isFocusable(last)) last.focus({ preventScroll: true })
      else headingRef.current?.focus({ preventScroll: true })
    }
    const onFocusIn = (e: FocusEvent) => {
      const target = e.target instanceof HTMLElement ? e.target : null
      if (target && screen.contains(target)) {
        if (!target.hasAttribute("data-focus-guard")) lastInsideRef.current = target
        return
      }
      if (!focusAllowedOutside(target)) bringBack()
    }
    let timer: ReturnType<typeof setTimeout> | undefined
    const onFocusOut = (e: FocusEvent) => {
      if (e.relatedTarget) return
      // Focus going to the body: checked once the move is over.
      clearTimeout(timer)
      timer = setTimeout(() => {
        const active = document.activeElement
        if (!active || active === document.body || !(screen.contains(active) || focusAllowedOutside(active))) bringBack()
      }, 0)
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return
      const target = e.target instanceof Element ? e.target : null
      const owner = target?.closest(LAYER)
      if (owner && owner !== screen) return
      onExitRef.current()
    }
    document.addEventListener("focusin", onFocusIn)
    document.addEventListener("focusout", onFocusOut, true)
    document.addEventListener("keydown", onKeyDown)
    return () => {
      clearTimeout(timer)
      document.removeEventListener("focusin", onFocusIn)
      document.removeEventListener("focusout", onFocusOut, true)
      document.removeEventListener("keydown", onKeyDown)
    }
  }, [open])

  // Shown until the closing animation ends; inert from the moment it closes.
  const [shown, setShown] = useState(open)
  if (open && !shown) setShown(true)
  useEffect(() => {
    if (open || !shown) return
    const timer = setTimeout(() => setShown(false), EXIT_MS)
    return () => clearTimeout(timer)
  }, [open, shown])
  // A backdrop click that started inside the panel (selecting text) doesn't close.
  const pressedBackdropRef = useRef(false)

  return (
    <TooltipProvider delayDuration={300}>
      <div
        data-state={open ? "open" : "closed"}
        className={cn(
          "group/pack fixed inset-0 z-50",
          !open && "pointer-events-none motion-reduce:hidden",
          !shown && "hidden",
        )}
      >
        <div
          aria-hidden
          onPointerDown={(e) => { pressedBackdropRef.current = e.target === e.currentTarget }}
          onClick={(e) => {
            if (pressedBackdropRef.current && e.target === e.currentTarget) onExit()
            pressedBackdropRef.current = false
          }}
          className={cn(
            "absolute inset-0 bg-overlay/40 backdrop-blur-[6px] dark:bg-overlay/60 max-sm:hidden",
            "group-data-[state=open]/pack:animate-in group-data-[state=open]/pack:fade-in-0 group-data-[state=open]/pack:duration-300",
            "group-data-[state=closed]/pack:animate-out group-data-[state=closed]/pack:fade-out-0 group-data-[state=closed]/pack:duration-150 group-data-[state=closed]/pack:fill-mode-forwards",
            "ease-out-strong motion-reduce:animate-none",
          )}
        />
        <div
          ref={screenRef}
          // A dialog only while open: the page's checks for an open dialog would find it closed too.
          role={open ? "dialog" : undefined}
          aria-modal={open ? true : undefined}
          aria-labelledby={open ? titleId : undefined}
          inert={!open}
          // A click on empty panel focuses the panel: otherwise focus falls to the page, is brought
          // back to the last control, and a list that click closed opens again.
          tabIndex={-1}
          className={cn(
            "outline-none",
            "absolute inset-0 flex flex-col overflow-clip bg-background",
            "max-sm:pt-[env(safe-area-inset-top)] max-sm:pl-[env(safe-area-inset-left)] max-sm:pr-[env(safe-area-inset-right)]",
            "sm:inset-4 sm:rounded-2xl sm:shadow-2xl sm:ring-1 sm:ring-foreground/10",
            "lg:inset-x-[max(3rem,calc(50vw-39rem))] lg:inset-y-[max(2rem,calc(50dvh-31rem))]",
            "group-data-[state=open]/pack:animate-in group-data-[state=open]/pack:fade-in-0 group-data-[state=open]/pack:slide-in-from-bottom-6 sm:group-data-[state=open]/pack:slide-in-from-bottom-3 sm:group-data-[state=open]/pack:zoom-in-[0.98] group-data-[state=open]/pack:duration-300",
            "group-data-[state=closed]/pack:animate-out group-data-[state=closed]/pack:fade-out-0 group-data-[state=closed]/pack:slide-out-to-bottom-3 sm:group-data-[state=closed]/pack:zoom-out-[0.98] group-data-[state=closed]/pack:duration-150 group-data-[state=closed]/pack:fill-mode-forwards",
            "ease-out-strong motion-reduce:animate-none",
          )}
        >
          <FocusGuard open={open} onFocus={() => focusEdge("last")} />
          <PackHeader
            titleId={titleId}
            headingRef={headingRef}
            provider={startSource.provider}
            rating={rating}
            onProviderChange={onProviderChange}
            onRatingChange={changeRating}
            onNewPack={onNewPack}
            onOpenClassic={onOpenClassic ? openClassic : undefined}
            onExit={onExit}
          />
          <BriefWorkspace {...env} open={open} pack={pack} startNote={begun.note} />
          <FocusGuard open={open} onFocus={() => focusEdge("first")} />
        </div>
      </div>
    </TooltipProvider>
  )
})

const FocusGuard = ({ open, onFocus }: { open: boolean; onFocus: () => void }) => (
  <span tabIndex={open ? 0 : -1} aria-hidden="true" data-focus-guard="" className="sr-only" onFocus={onFocus} />
)

/** Layers over or inside the pack that own their keys and their focus. */
const LAYER = "[role='menu'], [role='listbox'], [role='dialog'], [role='alertdialog'], [data-radix-popper-content-wrapper]"

/** Outside the screen, focus may rest in a layer over it or in the notifications, nowhere else. */
function focusAllowedOutside(el: Element | null): boolean {
  return !!el && el !== document.body && !!el.closest(`${LAYER}, [role='region'][aria-label^='Notifications']`)
}

/** A modal dialog open besides the pack's screen. */
function otherModalOpen(screen: HTMLElement | null): boolean {
  return Array.from(document.querySelectorAll("[role='dialog'][data-state='open'], [role='alertdialog'][data-state='open']")).some((el) => el !== screen)
}

const isFocusable = (el: HTMLElement) => el.isConnected && el !== document.body && !el.closest("[inert]") && el.getClientRects().length > 0

/** The element that opened the pack, or the control that opened the menu or dialog it was in. */
function returnTargetOf(active: Element | null): HTMLElement | null {
  if (!(active instanceof HTMLElement) || active === document.body) return null
  const layer = active.closest<HTMLElement>("[role='menu'], [role='dialog'], [role='alertdialog']")
  if (!layer) return active
  // The trigger names the layer it opens; a menu also names its trigger.
  const byControls = layer.id ? document.querySelector<HTMLElement>(`[aria-controls="${CSS.escape(layer.id)}"]`) : null
  const labelledBy = layer.getAttribute("role") === "menu" ? layer.getAttribute("aria-labelledby") : null
  const byLabel = labelledBy ? document.getElementById(labelledBy) : null
  return byControls ?? byLabel ?? active
}

const TABBABLE = "a[href], button:not([disabled]), input:not([disabled]):not([type='hidden']), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex='-1'])"

/** What Tab can reach inside `root`, in order: shown, not inert, and not the focus guards. */
function tabbablesIn(root: HTMLElement | null): HTMLElement[] {
  if (!root) return []
  return Array.from(root.querySelectorAll<HTMLElement>(TABBABLE)).filter(
    (el) => !el.hasAttribute("data-focus-guard") && !el.closest("[inert]") && el.getClientRects().length > 0
  )
}

/** The panel's exit animation. */
const EXIT_MS = 160

/** On a phone the title and Close share the first line and the rest wraps below, so Close stays in view. */
const PackHeader = memo(function PackHeader({
  titleId,
  headingRef,
  provider,
  rating,
  onProviderChange,
  onRatingChange,
  onNewPack,
  onOpenClassic,
  onExit,
}: {
  titleId: string
  headingRef: RefObject<HTMLHeadingElement | null>
  provider: BooruProvider
  rating: PackRatingMode
  onProviderChange: (provider: BooruProvider) => void
  onRatingChange: (rating: PackRatingMode) => void
  onNewPack: () => void
  onOpenClassic?: () => void
  onExit: () => void
}) {
  useI18n()
  return (
    <header className="flex-shrink-0 border-b border-border/60">
      <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3 sm:px-5">
        <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-mode-pack-soft text-mode-pack-text" aria-hidden>
          <Package className="size-[18px]" />
        </span>
        <h2 id={titleId} ref={headingRef} tabIndex={-1} className="text-base font-semibold leading-none tracking-[-0.01em] text-foreground focus-visible:outline-none">
          {BUILDER_TEXT.title}
        </h2>
        <div className="order-3 flex w-full min-w-0 flex-wrap items-center gap-1.5 sm:order-none sm:ml-auto sm:w-auto sm:flex-nowrap">
          <Button type="button" variant="ghost" size="sm" onClick={onNewPack} title={BUILDER_TEXT.newPackHint} className={HEADER_BUTTON}>
            {BUILDER_TEXT.newPack}
          </Button>
          {onOpenClassic && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={onOpenClassic}
              title={BUILDER_SWITCH_TEXT.classicHint}
              aria-label={BUILDER_SWITCH_TEXT.classic}
              className={HEADER_BUTTON}
            >
              <span className="sm:hidden">{BUILDER_SWITCH_TEXT.classicShort}</span>
              <span className="max-sm:hidden">{BUILDER_SWITCH_TEXT.classic}</span>
            </Button>
          )}
          <div className="flex h-8 items-stretch rounded-lg bg-muted/70 p-0.5 pointer-coarse:h-11 pointer-coarse:p-0">
            <ProviderMenu value={provider} rating={rating} onChange={onProviderChange} />
            <span aria-hidden className="my-1.5 w-px bg-border" />
            <RatingMenu value={rating} onChange={onRatingChange} />
          </div>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={onExit}
          aria-label={BUILDER_TEXT.close}
          title={BUILDER_TEXT.closeHint}
          className="ml-auto size-9 shrink-0 rounded-lg text-muted-foreground hover:text-foreground pointer-coarse:size-11 sm:ml-0"
        >
          <X className="size-[18px]" aria-hidden />
        </Button>
      </div>
    </header>
  )
})

const HEADER_BUTTON = "h-8 px-2.5 text-[13px] text-muted-foreground hover:text-foreground pointer-coarse:h-11"

const MENU_TRIGGER = cn(
  "inline-flex max-w-[12rem] items-center gap-1 rounded-md px-2.5 text-[13px] font-medium text-foreground",
  "transition-[background-color,box-shadow] duration-150 ease-out-strong",
  "hover:bg-background/70 data-[state=open]:bg-background data-[state=open]:shadow-sm",
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
)

function MenuTrigger({ label, name }: { label: string; name: string }) {
  return (
    <DropdownMenuTrigger aria-label={`${name}: ${label}`} className={MENU_TRIGGER}>
      <span className="truncate">{label}</span>
      <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
    </DropdownMenuTrigger>
  )
}

/** The site the scenes come from, as the gallery's menu lists them. */
const ProviderMenu = memo(function ProviderMenu({
  value,
  rating,
  onChange,
}: {
  value: BooruProvider
  rating: PackRatingMode
  onChange: (provider: BooruProvider) => void
}) {
  useI18n()
  // The gallery's adult-content confirmation, read when the menu opens.

  const [adultAcknowledged, setAdultAcknowledged] = useState(false)
  const choices = useMemo(() => packProviderChoices(PROVIDERS, rating, adultAcknowledged), [rating, adultAcknowledged])
  const label = PROVIDER_LABELS[value]
  return (
    <DropdownMenu
      modal={false}
      onOpenChange={(isOpen) => {
        if (isOpen) setAdultAcknowledged(userPreferences.getRule34Acknowledged())
      }}
    >
      <MenuTrigger label={label} name={BUILDER_TEXT.providerMenu} />
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuLabel className="text-xs font-medium text-muted-foreground">{BUILDER_TEXT.providerMenu}</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={value} onValueChange={(v) => onChange(v as BooruProvider)}>
          {choices.map((c) => {
            const detail = c.reason === "adult-consent" ? BUILDER_TEXT.providerNeedsConsent : c.note === "no-sensitive" ? BUILDER_TEXT.providerNoSensitive : null
            return (
              <DropdownMenuRadioItem
                key={c.provider}
                value={c.provider}
                disabled={!c.available}
                className="flex-col items-start gap-0.5 pointer-coarse:min-h-11"
              >
                <span>{PROVIDER_LABELS[c.provider]}</span>
                {detail && <span className="text-xs text-muted-foreground">{detail}</span>}
              </DropdownMenuRadioItem>
            )
          })}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
})

const RatingMenu = memo(function RatingMenu({ value, onChange }: { value: PackRatingMode; onChange: (rating: PackRatingMode) => void }) {
  useI18n()
  const label = RATING_OPTIONS.find((o) => o.value === value)?.label ?? RATING_OPTIONS[0].label
  return (
    <DropdownMenu modal={false}>
      <MenuTrigger label={label} name={BUILDER_TEXT.ratingMenu} />
      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuLabel className="text-xs font-medium text-muted-foreground">{BUILDER_TEXT.ratingMenu}</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={value} onValueChange={(v) => onChange(v as PackRatingMode)}>
          {RATING_OPTIONS.map((o) => (
            <DropdownMenuRadioItem key={o.value} value={o.value} className="pointer-coarse:min-h-11">
              {o.label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
})

// ── The source ───────────────────────────────────────────────────────────────────

/** Mounted only while the plan has something to search: usePackSources fetches page 1 of every search on mount. */
function BriefSource({
  plan,
  conditions,
  count,
  onResult,
}: {
  plan: SourcePlan
  /** A donor search pages only while its condition is short. */
  conditions: readonly ConditionSupply[]
  count: number
  onResult: (result: UsePackSourcesResult | null) => void
}) {
  const shortKey = shortConditionRoles(conditions, count).join(",")
  const shortConditions = useMemo(() => (shortKey ? (shortKey.split(",") as Array<"wearing" | "where">) : []), [shortKey])
  const result = usePackSources({ plan, shortConditions })
  useEffect(() => onResult(result), [result, onResult])
  useEffect(() => () => onResult(null), [onResult])
  return null
}

// ── The workspace ────────────────────────────────────────────────────────────────

const FORMATS: Choice<PromptFormat>[] = PROMPT_FORMATS.map((f) => ({
  value: f,
  get label() { return tCurrent(PROMPT_FORMAT_KEYS[f].label) },
}))
const NO_POSTS: never[] = []
const NO_IDS: string[] = []
const NO_PICKS: readonly number[] = []
const NO_PROGRESS: never[] = []
const NO_DONORS: number[] = []
const UNDO_MS = 6000

/** Clears an Undo notice after UNDO_MS. */
function useClearAfterUndo(value: object | null, set: (value: null) => void) {
  useEffect(() => {
    if (!value) return
    const timer = setTimeout(() => set(null), UNDO_MS)
    return () => clearTimeout(timer)
  }, [value, set])
}

/** Changes to the pack wait this long before it is saved for the next visit. */
const SAVE_DELAY_MS = 600

/** A sentence that ends with its stop, once. */
const sentence = (text: string) => (/[.!?…。！？]$/.test(text) ? text : text + tCurrent("common.sentenceEnd"))

/** A prompt's tag without weight or brackets ("kashima (kancolle)" keeps its qualifier). */
const bareToken = (token: string) => readWeightedTag(token).tag

interface WorkspaceEnv {
  onProviderChange: (provider: BooruProvider) => void
  /** The app's slots plus the ones looked up for this pack. */
  overrides: Record<string, string>
  enrichTagSlots: (tags: string[]) => Promise<boolean>
  rating: PackRatingMode
}

function BriefWorkspace({
  pack,
  overrides,
  enrichTagSlots,
  provider,
  rating,
  gallerySearch,
  onProviderChange,
  open,
  start,
  startNote,
}: PackBriefBuilderProps & WorkspaceEnv & { pack: UsePackBriefResult; startNote: StartNote }) {
  const { locale } = useI18n()
  const { brief, preferences } = pack
  // Random characters: the engine works from the brief with the drawn ones in Who.
  const engineBrief = useMemo(() => castBrief(brief), [brief])
  const count = preferences.promptCount
  const restored = start.kind === "restored" ? start.saved : null
  // A pack saved with the library as its outfit (no longer offered) reads as "each scene's".
  const [outfit, setOutfit] = useState<BriefOutfit>(() => (restored ? menuOutfit(restored.outfit) : NEW_PACK_OUTFIT))
  // A restored pack gets its pool back once the source is done loading (from the last render).
  const [sourceSettled, setSourceSettled] = useState(false)
  // The pool can't have enough scenes yet: pages keep coming and the scenes that fit are worked
  // out once they stop (from the last render).
  const [collecting, setCollecting] = useState(false)

  const [source, setSource] = useState<UsePackSourcesResult | null>(null)

  const posts = source?.allPosts ?? NO_POSTS
  const noPosts = !!source && source.noMoreResults && !source.isLoadingMore && posts.length === 0
  const named = engineBrief.who.some((c) => c.tag)
  // Nothing to search for such a pack (from the last render: it needs the plan).
  const [nothingToSearch, setNothingToSearch] = useState(false)
  const [ownKey, setOwnKey] = useState("")
  const originOf = source?.originOf
  const preferredPosts = useMemo(
    () => (originOf && ownKey ? preferredPostIds(originOf, new Set(ownKey.split("||"))) : []),
    [originOf, ownKey]
  )
  // Posts only the donor searches brought: they lend clothes or a place.
  const [donorKey, setDonorKey] = useState("")
  const donorPosts = useMemo(
    () => (originOf && donorKey ? preferredPostIds(originOf, new Set(donorKey.split("||"))) : NO_DONORS),
    [originOf, donorKey]
  )

  // The gallery's format until one is picked here; picking one never changes the gallery's cards.
  const { format: galleryFormat, fullDetail } = usePromptFormat()
  const [ownFormat, setFormat] = useState<PromptFormat | undefined>(undefined)
  const promptFormat = packPromptFormat({ promptFormat: ownFormat }, galleryFormat)
  const copy = useCallback((text: string, format: PromptFormat) => copyPackText(text, format, provider), [provider])
  // The app's prompt settings, the same ones the gallery uses: read and edited here.
  const { settings: promptSettings, cleanOptions, globalWeights, isGlobalWeightsEnabled, reinforceTags } = usePackPromptSettings()

  const engine = usePackBriefScenes({
    brief: engineBrief,
    posts,
    preferredPosts,
    donorPosts,
    restored: restored?.result ?? null,
    sourceSettled,
    deferCandidates: collecting,
    noPosts: noPosts || nothingToSearch,
    provider,
    rating,
    includeSensitive: preferences.includeSensitive,
    gallerySearch,
    promptCount: count,
    outfit,
    overrides,
    enrichTagSlots,
    cleanOptions,
    reinforceTags,
    globalWeights,
    isGlobalWeightsEnabled,
  })
  const { plan, identity, candidates, candidatesPending, result, isGenerating, othersTag } = engine
  // Tags placed before the permanence data loaded go where it says, once it has.
  const { placeWith } = pack
  const { permanence } = engine
  useEffect(() => {
    if (permanence) placeWith(permanence)
  }, [permanence, placeWith])
  // The character's own searches go first. Read from the previous render's plan (it needs the posts).
  const planOwnKey = preferredSearchIds(plan).join("||")
  if (planOwnKey !== ownKey) setOwnKey(planOwnKey)
  const planDonorKey = plan.donors.map((s) => s.id).join("||")
  if (planDonorKey !== donorKey) setDonorKey(planDonorKey)
  const searching = plan.scenes.some((s) => s.tags.length > 0)
  if ((!searching && !named) !== nothingToSearch) setNothingToSearch(!searching && !named)

  // One-part packs leave out variants, a list of their own: back on "Whole scene" the scenes left
  // out before are as they were.
  const axis = oneAxis(brief)
  const leftOutList = axis ? brief.leftOutVariants ?? NO_IDS : brief.leftOut
  const leftOut = useMemo(() => new Set(leftOutList), [leftOutList])
  const usable = useMemo(
    () => (candidates ? candidates.filter((c) => !leftOut.has(String(c.postId))) : noPosts && !engine.invented.only ? [] : null),
    [candidates, leftOut, noPosts, engine.invented.only]
  )
  const poses = pack.requests.select
  const have = usable ? (poses.length > 0 && !axis ? usable.filter((c) => c.hasPose).length : usable.length) : 0
  // By itself the pack stops at its automatic request cap; "Find more scenes" goes on from there.
  const canLoad = !!source && !source.noMoreResults && !source.failed && !source.sessionCapReached && source.requests < source.autoRequestCap
  // While the pool alone says there can't be enough scenes yet, the next page goes as soon as the
  // pool has taken the last one, without waiting for the scenes that fit.
  const collectingNow = open && canLoad && engine.sceneEstimate !== null && engine.sceneEstimate < count
  if (collectingNow !== collecting) setCollecting(collectingNow)
  const needMore = (collectingNow && !engine.poolBehind) || (!!usable && !candidatesPending && have < count)
  useEffect(() => {
    if (open && needMore && canLoad && source && !source.isLoadingMore && !source.waiting) source.loadMore()
  }, [open, needMore, canLoad, source])
  const loadingPosts = !!source?.isLoadingMore || (searching && !source)
  // Any failed load (the pack data or a page of posts): one line, one retry.
  const loadError = engine.loadFailed || !!source?.failed
  const rolesMissing = identity.missingRoles.length > 0
  const finding = !loadError && !rolesMissing && (loadingPosts || (needMore && canLoad) || (!candidates && searching && !noPosts))
  const settledNow = !!source && !finding && !source.waiting && !loadError
  // Invented scenes on and the model still writing while the pack is short: more scenes are on their way.
  const inventedOn = engine.invented.available && !!brief.invented
  const inventedBusy = inventedOn && (engine.invented.status.phase === "loading" || engine.invented.status.phase === "generating")
  const findingScenes = finding || (inventedBusy && have < count)
  // A pack short of scenes (or with none) where the model could write more: the fit line offers it.
  const { setInvented } = pack
  const turnOnInvented = useCallback(() => setInvented(true), [setInvented])
  const offerInvent = engine.invented.available && !brief.invented ? turnOnInvented : undefined
  if (settledNow !== sourceSettled) setSourceSettled(settledNow)
  const canOfferSensitive = rating === "sfw" && plan.sensitive === "excluded" && !finding
  // Nothing stops the loading for good: past the cap "Find more scenes" is on the loaded line.
  const paused = false
  const waiting = !!source?.waiting && !loadError
  // A page asked for by hand: `seen` once the request is in flight; `before` the scenes there were.
  const [manual, setManual] = useState<{ before: number; seen: boolean; nothingNew: boolean } | null>(null)
  const sourceLoading = !!source?.isLoadingMore
  const usableCount = usable?.length ?? 0
  if (manual && !manual.nothingNew) {
    if (sourceLoading && !manual.seen) setManual({ ...manual, seen: true })
    else if (!manual.seen && source?.failed) setManual(null)
    else if (manual.seen && !sourceLoading && !candidatesPending) {
      setManual(usableCount > manual.before ? null : { ...manual, nothingNew: true })
    }
  }
  const [manualPlan, setManualPlan] = useState(plan.sceneKey)
  if (manualPlan !== plan.sceneKey) {
    setManualPlan(plan.sceneKey)
    setManual(null)
  }
  const loadOnePage = useCallback(() => {
    if (source?.loadMore()) setManual({ before: usableCount, seen: false, nothingNew: false })
  }, [source, usableCount])
  const loadedNow = source
    ? loadedState({
        posts: posts.length,
        noMoreResults: source.noMoreResults,
        failed: source.failed,
        sessionCapReached: source.sessionCapReached,
        paused: waiting,
        finding,
        loading: sourceLoading || (!!manual && !manual.nothingNew),
      })
    : null
  const loadedPosts = loadedNow?.posts ?? 0
  const loadedAll = !!loadedNow?.all
  const loadedMore = !!loadedNow?.more
  const loaded = useMemo(
    () =>
      loadedPosts > 0
        ? {
            // The donors apart: the same numbers "How it searches" adds up.
            text: BUILDER_TEXT.loadedFrom(loadedPosts - donorPosts.length, PROVIDER_LABELS[provider], loadedAll, donorPosts.length),
            onFindMore: loadedMore ? loadOnePage : undefined,
          }
        : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the texts follow the language
    [loadedPosts, loadedAll, loadedMore, provider, loadOnePage, donorPosts.length, locale]
  )
  const searchesId = useId()
  const [searchesOpen, setSearchesOpen] = useState(false)
  const toggleSearches = useCallback(() => setSearchesOpen((v) => !v), [])
  const searchesToggle = useMemo(
    () => (searching && !loadError ? { open: searchesOpen, onToggle: toggleSearches, controls: searchesId } : null),
    [searching, loadError, searchesOpen, toggleSearches, searchesId]
  )
  const firstTag = brief.who[0]?.tag ?? null
  const firstName = firstTag ? characterName(firstTag) : null
  const axisNote = useMemo(() => (axis ? { axis, requested: axisRequests(brief, axis) } : null), [axis, brief])
  const peopleNote = pickedPeopleNote({ picked: brief.people, available: engine.available, using: engine.people, cast: identity.cast })

  // A correction remakes the prompts itself: no "generate again" for it while it runs.
  const [correction, setCorrection] = useState<Correction | null>(null)
  const correcting = !!correction && correction.status !== "done"
  const stale = !!result && (engine.sourceChanged || (!correcting && (result.brief !== engineBrief || result.count !== count || result.outfit !== outfit)))
  const notes: FitNote[] = useMemo(() => {
    const castNote = castPeopleNote(brief.people, identity.cast)
    const lead = [peopleNote, castNote].filter((n): n is FitNote => !!n)
    const progress = {
      loading: (sourceLoading || (!!manual && !manual.nothingNew)) && !loadError,
      found: have,
      nothingNew: manual?.nothingNew ? { exhausted: !!source?.noMoreResults } : null,
    }
    if (loadError) return []
    const predicted = () => predictFit({ candidates: usable, count, poses, finding: findingScenes, canOfferSensitive, paused, axis: axisNote, conditions: engine.conditionSupply })
    if (!result) return mergeFitNotes(withSearchProgress([...lead, ...predicted()], progress))
    // Out of date: the last pack's notes are about another brief.
    if (stale) return mergeFitNotes(withSearchProgress([{ kind: "stale" }, ...lead, ...predicted()], progress))
    const after = issuesFit({
      issues: result.issues,
      count: result.count,
      made: result.prompts.length,
      cast: identity.cast,
      scenes: usable ? have : null,
      canOfferSensitive,
      paused,
      axis: oneAxis(result.brief),
    })
    return mergeFitNotes(withSearchProgress([...lead, ...after], progress))
  }, [result, usable, count, poses, findingScenes, canOfferSensitive, paused, axisNote, peopleNote, brief.people, identity.cast, have, stale, sourceLoading, manual, loadError, source?.noMoreResults, engine.conditionSupply])
  // A page waiting for the pace limit is said in place of "Finding scenes…".
  const lineNotes = useMemo(() => withWaiting(notes, waiting), [notes, waiting])
  const { setIncludeSensitive } = pack
  const includeSensitive = useCallback(() => setIncludeSensitive(true), [setIncludeSensitive])
  const fitStates = useMemo<FitState[]>(
    () => lineNotes.map((n): FitState =>
      n.kind === "few-rated"
        ? { kind: "few-rated", onInclude: includeSensitive }
        : n.kind === "paused"
          ? { kind: "paused", onLoadMore: loadOnePage, waiting: !!source?.scrollLimited, nothingNew: n.nothingNew }
          : n),
    [lineNotes, includeSensitive, loadOnePage, source?.scrollLimited]
  )

  const layout = useBuilderLayout()
  const columns = layout === "columns"
  // One column: a restored pack with prompts comes back folded, as a made pack does.
  const [folded, setFolded] = useState(() => !!restored?.result?.prompts.length)
  const [openedFromSummary, setOpenedFromSummary] = useState(false)
  const [wasGenerating, setWasGenerating] = useState(false)
  const [briefOpenNarrow, setBriefOpenNarrow] = useState(false)
  if (wasGenerating !== isGenerating) {
    setWasGenerating(isGenerating)
    if (!isGenerating && result) {
      setFolded(true)
      setBriefOpenNarrow(false)
      setOpenedFromSummary(false)
    }
  }
  const expand = useCallback(() => {
    setFolded(false)
    setOpenedFromSummary(true)
  }, [])
  const narrow = layout === "line"
  const toggleBriefNarrow = useCallback(() => setBriefOpenNarrow((v) => !v), [])
  const showBrief = briefShown(layout, { folded, lineOpen: briefOpenNarrow })
  const resultsRef = useRef<HTMLDivElement>(null)
  const wasGeneratingRef = useRef(false)
  useEffect(() => {
    if (wasGeneratingRef.current && !isGenerating) {
      // In columns this scrolls only the right column; in one column the brief is folded by now.
      scrollerOf(resultsRef.current)?.scrollTo({ top: 0 })
      resultsRef.current?.focus({ preventScroll: true })
    }
    wasGeneratingRef.current = isGenerating
  }, [isGenerating])

  const [routed, setRouted] = useState<{ slot: SlotId | "people"; key: number } | null>(null)
  const suggestions = useTagSuggestions(overrides)
  const { add, addCharacter, addOther, never, remove, unnever, removeCharacter, setRole, removeLook, restoreLook, setPeople, undo } = pack
  const cast = identity.cast
  const onAddTags = useCallback((tags: string[], slot: SlotId, picked?: TagSuggestion) => {
    let elsewhere: SlotId | "people" | null = null
    const counts: string[] = []
    for (const tag of tags) {
      const kind = suggestedKindFor(tag, slot, picked, suggestions.suggestions)
      const dest = landsIn(tag, slot, overrides, othersTag, kind)
      // A typed count ("2girls", "solo") sets People.
      if (dest === null) {
        counts.push(tag)
        continue
      }
      if (dest === "people") {
        toast({ description: COMPOSITION_TEXT.setByPeople(showTag(tag)), duration: 5000 })
        elsewhere = "people"
        continue
      }
      if (slot === "never") never(tag)
      // Suggestions spell names as the booru does ("loona_(helluva_boss)"); the brief uses spaces.
      else if (kind === "character") addCharacter(tag.replace(/_/g, " "))
      else if (dest === "others") addOther(tag)
      else add(tag, typedRole(tag, slot === "others" ? "style" : slot, overrides, kind))
      if (dest !== slot) elsewhere = dest
    }
    const people = peopleFromCountTags(counts, cast)
    if (people) {
      setPeople(people)
      elsewhere = "people"
    }
    if (elsewhere) setRouted({ slot: elsewhere, key: Date.now() })
  }, [add, addCharacter, addOther, never, setPeople, overrides, cast, othersTag, suggestions.suggestions])
  const [undoFor, setUndoFor] = useState<object | null>(null)
  const [providerUndo, setProviderUndo] = useState<{ from: BooruProvider; to: BooruProvider } | null>(null)
  const [seenBrief, setSeenBrief] = useState(brief)
  // A brief that came back through Undo opens no notice: the one before would name an older change.
  const [undoing, setUndoing] = useState(false)
  if (seenBrief !== brief) {
    setSeenBrief(brief)
    // The correction's own change has its own notice; any other change retires it.
    const next = correctionAfterBriefChange(correction, brief)
    const own = next.own
    if (next.correction !== correction) setCorrection(next.correction)
    setUndoFor(pack.canUndo && !undoing && !own ? brief : null)
    if (undoing) setUndoing(false)
    setProviderUndo(null)
  }
  // Undoing a site change opens no notice of its own.
  const [seenProvider, setSeenProvider] = useState(provider)
  const [undoingProvider, setUndoingProvider] = useState(false)
  if (seenProvider !== provider) {
    setSeenProvider(provider)
    setProviderUndo(undoingProvider ? null : { from: seenProvider, to: provider })
    if (undoingProvider) setUndoingProvider(false)
    setUndoFor(null)
  }
  if (!open && providerUndo) setProviderUndo(null)
  // Never and Style defaults are not part of the brief's Undo: their notice has its own.
  const { setRowDefaults, removeRowDefault } = pack
  const [defaultsUndo, setDefaultsUndo] = useState<{ row: DefaultRow; before: string[]; message: string } | null>(null)
  if (!open && defaultsUndo) setDefaultsUndo(null)
  useClearAfterUndo(defaultsUndo, setDefaultsUndo)
  const rowDefaultsProps = useMemo(() => {
    const prefs = pack.preferences
    const make = (row: DefaultRow, label: string) => {
      // By the bare tag: a default saved as "(masterpiece:1.2)" marks the chip "masterpiece".
      const saved = new Set(rowDefaults(prefs, row).map(briefTagName))
      const tags = DEFAULT_ROWS[row].tagsOf(brief)
      return {
        has: (tag: string) => saved.has(briefTagName(tag)),
        matches: rowMatchesDefaults(brief, prefs, row),
        empty: tags.length === 0,
        onUse: () => {
          const before = setRowDefaults(row, tags)
          setDefaultsUndo({ row, before, message: tags.length === 0 ? DEFAULTS_TEXT.cleared(label) : DEFAULTS_TEXT.saved(label) })
        },
        onRemove: (tag: string) => {
          const before = removeRowDefault(row, tag)
          setDefaultsUndo({ row, before, message: DEFAULTS_TEXT.removed(showTag(tag)) })
        },
      }
    }
    return { never: make("never", SLOTS.never.label), style: make("style", SLOTS.style.label) }
  }, [pack.preferences, brief, setRowDefaults, removeRowDefault])
  const onUndoDefaults = useCallback(() => {
    if (!defaultsUndo) return
    setRowDefaults(defaultsUndo.row, defaultsUndo.before)
    setDefaultsUndo(null)
  }, [defaultsUndo, setRowDefaults])
  useClearAfterUndo(providerUndo, setProviderUndo)
  const onUndoProvider = useCallback(() => {
    if (!providerUndo) return
    setUndoingProvider(true)
    setProviderUndo(null)
    onProviderChange(providerUndo.from)
  }, [providerUndo, onProviderChange])
  // Closed: no notices and no timers.
  if (!open && (undoFor || correction)) {
    setUndoFor(null)
    setCorrection(null)
  }
  useClearAfterUndo(undoFor, setUndoFor)
  const showUndo = undoFor === brief && !!pack.lastChange
  const onUndo = useCallback(() => {
    if (undo() !== null) setUndoing(true)
    setUndoFor(null)
  }, [undo])

  // A correction from the results' tag menu remakes the pack at once with the same seed and
  // scenes; Undo puts brief, prompts, locks and format back.
  const correctionIdRef = useRef(0)
  const { addLook, addExactly } = pack
  const correct = useCallback((kind: "always" | "never", raw: string) => {
    if (!result || engine.busy || engine.sourceChanged || engine.poolPending) return
    const tag = bareToken(raw)
    const route = routeTag(tag, overrides)
    let next: PackBrief
    let apply: () => void
    if (kind === "never") {
      next = addNever(brief, tag)
      apply = () => never(tag)
    } else if (route.kind === "composition") {
      toast({ description: COMPOSITION_TEXT.setByPeople(showTag(tag)), duration: 5000 })
      return
    } else if (route.kind === "people") {
      const people = peopleFromCountTags([tag], cast)
      if (!people) return
      next = setPeopleInBrief(brief, people)
      apply = () => setPeople(people)
    } else if (othersTag(tag)) {
      // "dark-skinned male" next to girls is how the others look.
      next = addOtherInBrief(brief, tag)
      apply = () => addOther(tag)
    } else if (route.kind === "look" && (identity.castSize >= 2 || !!identity.turns)) {
      // With several characters a look tag goes to the one it came from, never to a guess.
      const owner = lookOwner(tag, identity.blocks)
      const ownerTag = owner ? engineBrief.who.find((c) => c.tag && normalizeTagForPack(c.tag) === owner)?.tag ?? null : null
      if (!ownerTag) {
        toast({ description: CORRECTION_TEXT.lookWhose(showTag(tag)), duration: 5000 })
        return
      }
      next = addLookInBrief(brief, ownerTag, tag)
      apply = () => addLook(ownerTag, tag)
    } else {
      // As if typed in Also, but exact: Always on a prompt's garment asks for that tag, not any form of it.
      const role = typedRole(tag, "also", overrides)
      next = addTagExactly(brief, tag, overrides, role)
      apply = () => addExactly(tag, role)
    }
    if (JSON.stringify(next) === JSON.stringify(brief)) return
    setCorrection({
      id: ++correctionIdRef.current, kind, tag, snapshot: result, format: promptFormat,
      briefBefore: brief, briefAfter: null, status: "waiting", message: null,
    })
    apply()
  }, [result, engine.busy, engine.sourceChanged, engine.poolPending, overrides, brief, engineBrief.who, cast, identity.castSize, identity.turns, identity.blocks, promptFormat, never, setPeople, addLook, addExactly, othersTag, addOther])
  // Stable: `correct` changes with every page of posts, and the rows would all render again.
  const onAlways = useStableCallback((tag: string) => correct("always", tag))
  const onNever = useStableCallback((tag: string) => correct("never", tag))
  // Runs once the brief has the change. Done offers Undo; any other outcome closes the notice.
  const { recompose, restore } = engine
  const runningRef = useRef(0)
  useEffect(() => {
    if (!correction || correction.status !== "waiting" || correction.briefAfter !== brief || runningRef.current === correction.id) return
    runningRef.current = correction.id
    const { id, kind, tag } = correction
    void recompose().then((outcome) => {
      if (outcome.status !== "done") {
        setCorrection((cur) => (cur?.id === id ? null : cur))
        return
      }
      const { before, after } = outcome
      const changed = changedRows(before.prompts, after.prompts)
      const kept = keptRows(after.prompts.length, new Set(after.locked), after.made.slots)
      const parts = [CORRECTION_TEXT[kind](tag, changed)]
      if (kind === "never") {
        const locked = lockedWithTag(after.prompts, kept.locked, tag)
        const older = lockedWithTag(after.prompts, kept.older, tag)
        if (locked > 0) parts.push(CORRECTION_TEXT.lockedKeep(locked))
        if (older > 0) parts.push(CORRECTION_TEXT.olderKeep(older))
      }
      setCorrection((cur) => (cur?.id === id ? { ...cur, status: "done", message: parts.join(tCurrent("common.sentenceJoin")) } : cur))
    })
  }, [correction, brief, recompose])
  const undoCorrection = useCallback(() => {
    if (!correction || correction.status !== "done") return
    // Any other change would have retired this notice: the last change is the correction's.
    if (undo() !== null) setUndoing(true)
    restore(correction.snapshot)
    setFormat(correction.format)
    setCorrection(null)
  }, [correction, undo, restore, setFormat])
  useEffect(() => {
    if (correction?.status !== "done") return
    const timer = setTimeout(() => setCorrection((cur) => (cur?.id === correction.id ? null : cur)), UNDO_MS)
    return () => clearTimeout(timer)
  }, [correction])
  // Locking and re-rolling are changes too: a correction's Undo must not throw them away.
  const { toggleLock, reroll } = engine
  const onToggleLock = useCallback((index: number) => {
    setCorrection(null)
    toggleLock(index)
  }, [toggleLock])
  // Stable for the rows: `reroll` follows the engine's arguments, which change with every page.
  const onReroll = useStableCallback((index: number) => {
    const done = reroll(index)
    if (done) setCorrection(null)
    return done
  })
  const { generate } = engine
  // Random characters: Generate again (or a draw too short) draws others, keeping the locked rows'
  // characters, and generates once the engine has them and their looks.
  const castIndex = useCharacterIndex(drawsCast(brief))
  const [pendingDraw, setPendingDraw] = useState<string | null>(null)
  const { redrawCast } = pack
  const onGenerate = useCallback(() => {
    setCorrection(null)
    if (castIndex && brief.randomCast && needsRedraw(brief, count, !!result?.prompts.length)) {
      const lockedCharacters = new Set((result?.locked ?? []).flatMap((i) => (result?.prompts[i]?.character ? [result.prompts[i].character!] : [])))
      const keep = brief.randomCast.drawn.filter((m) => lockedCharacters.has(normalizeTagForPack(m.tag)))
      const source = currentSource(brief.randomCast.source, userPreferences.getCharacterLists())
      const drawn = drawRandomCast(castIndex, {
        source,
        gender: randomCastGender(brief.randomCast.gender, brief),
        count,
        seed: Math.floor(Math.random() * 0x7fffffff),
        provider,
        keep,
      })
      // A draw with nobody new would leave Who unnamed: generate with the current one instead.
      if (redrawUsable(drawn, keep)) {
        redrawCast(drawn, source)
        setPendingDraw(drawKey(drawn))
        return
      }
    }
    generate()
  }, [generate, castIndex, brief, count, result, provider, redrawCast])
  const drawing = pendingDraw !== null
  const engineDraw = drawKey(identity.members.map((m) => ({ tag: m.character })))
  useEffect(() => {
    if (pendingDraw === null || engineDraw !== pendingDraw || !engine.looksReady || !engine.pool || engine.busy) return
    // The engine has the draw (worked out over renders): the wait ends and the run starts.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setPendingDraw(null)
    generate()
  }, [pendingDraw, engineDraw, engine.looksReady, engine.pool, engine.busy, generate])
  const onRemoveCharacter = useCallback((tag: string | null) => { if (tag) removeCharacter(tag) }, [removeCharacter])
  const addCast = pack.addCast
  const castPicker = useMemo(() => ({ provider, onAdd: addCast }), [provider, addCast])
  const { setRandomCast } = pack
  const autoGender = randomCastGender("auto", brief)
  const randomCastControl = useMemo(() => ({ autoGender, onChange: setRandomCast }), [autoGender, setRandomCast])

  // The card's outfit and pose are offered, never copied: a request is a condition.
  const { addTags } = pack
  const has = useCallback((tag: string) => brief.requests.some((r) => r.tag === normalizeTagForPack(tag)), [brief.requests])
  const { setPartKept } = pack
  const offers = useMemo<BriefOffer[]>(() => {
    const out: BriefOffer[] = PROMPT_PARTS.flatMap((part) => {
      const tags = (brief.aside ?? []).filter((r) => partOf(r, overrides) === part).map((r) => r.tag)
      if (tags.length === 0) return []
      return [{ id: `aside-${part}`, slot: PART_ROW[part], label: VARY_TEXT.keep, detail: tags.map(showTag).join(", "), onAccept: () => setPartKept(part, true, PART_TEXT[part]) }]
    })
    if (startNote.kind !== "card") return out
    const outfit = startNote.outfit.filter((t) => !has(t))
    const pose = startNote.pose.filter((t) => !has(t))
    if (outfit.length > 0) {
      out.push({ id: "card-outfit", slot: "wearing", label: BUILDER_TEXT.cardOutfit, detail: outfit.map(showTag).join(", "), onAccept: () => addTags(outfit, "wearing") })
    }
    if (pose.length > 0) {
      out.push({ id: "card-pose", slot: "doing", label: BUILDER_TEXT.cardPose, detail: pose.map(showTag).join(", "), onAccept: () => addTags(pose, "doing") })
    }
    return out
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the texts follow the language
  }, [startNote, has, addTags, locale, brief.aside, overrides, setPartKept])
  // Only whole-scene packs vary every part; in a one-part pack "Changes" says which one does.
  const varyRow = useMemo(() => {
    if (axis) return undefined
    const out: Partial<Record<SlotId, () => void>> = {}
    for (const part of PROMPT_PARTS) {
      if (brief.requests.some((r) => partOf(r, overrides) === part)) out[PART_ROW[part]] = () => setPartKept(part, false, PART_TEXT[part])
    }
    return out
  }, [axis, brief.requests, overrides, setPartKept])
  // Said until the first change.
  const startText = pack.canUndo ? null : startNoteText(startNote, engine.poolPending)
  // A restored pack's note stays in view with the brief folded: it explains the prompts.
  const showStartText = !!startText && (showBrief || startNote.kind === "restored")

  // Saved a moment after each change; a change still waiting is written when the page goes or
  // the pack is replaced.

  const pendingSave = useRef<(() => void) | null>(null)
  useEffect(() => {
    const write = () => {
      try {
        userPreferences.setSavedPack({ brief, outfit, provider, gallerySearch, result: result ? savedResultOf(result, engineBrief, outfit) : null })
      } catch {
        // Storage unavailable: the pack lasts this visit.
      }
    }
    pendingSave.current = write
    const timer = setTimeout(() => {
      pendingSave.current = null
      write()
    }, SAVE_DELAY_MS)
    return () => clearTimeout(timer)
  }, [brief, engineBrief, outfit, provider, gallerySearch, result])
  useEffect(() => {
    const flush = () => {
      const write = pendingSave.current
      pendingSave.current = null
      write?.()
    }
    window.addEventListener("pagehide", flush)
    return () => {
      window.removeEventListener("pagehide", flush)
      flush()
    }
  }, [])

  const characterInfo = useMemo(() => {
    const out: Record<string, CharacterInfo> = {}
    for (const c of brief.who) if (c.tag) out[c.tag] = { usualLook: engine.looks[c.tag]?.look ?? [], replacedLook: engine.replacedLook[c.tag] }
    return out
  }, [brief.who, engine.looks, engine.replacedLook])
  // With several characters, the role the pack assumes for each one.
  const assumedRoles = useMemo(() => {
    const out: Record<string, CastRole | null> = {}
    brief.who.forEach((c, i) => { if (c.tag) out[c.tag] = identity.members[i]?.role ?? null })
    return out
  }, [brief.who, identity.members])
  const { setChanges } = pack
  const changesControl = useMemo(() => ({ value: brief.changes, onChange: setChanges }), [brief.changes, setChanges])
  // Several make-ups can be marked; a one-part pack keeps one (its scene that repeats sets it).
  const { toggleComposition } = pack
  const enginePeople = engine.people
  const onTogglePeople = useCallback((option: PackPeople) => toggleComposition(option, enginePeople), [toggleComposition, enginePeople])
  const people = engine.peopleLine
    ? {
        options: engine.peopleLine.options,
        value: engine.peopleLine.value,
        onChange: setPeople,
        cast: identity.cast,
        poseNeeds: engine.peopleLine.poseNeeds,
        ...(axis
          ? { note: PEOPLE_TEXT.axis }
          : { selected: engine.peopleSelected, onToggle: onTogglePeople, blocked: engine.peopleBlocked }),
      }
    : null
  // Every garment, and a place, is met with a different form per prompt unless made exact.
  const exactness = useMemo(() => {
    const out: Record<string, boolean> = {}
    for (const r of brief.requests) if (canBeCondition(r, overrides)) out[r.tag] = !!r.exact
    return out
  }, [brief.requests, overrides])
  const { addStyle, removeStyle } = pack
  const chosenStyles = brief.outfitStyles ?? NO_IDS
  const styleOptions = useMemo<EntryOption[]>(
    () => engine.allowedStyles
      .filter((style) => !chosenStyles.includes(style) && (engine.styleCounts[style] ?? 0) > 0)
      .map((style) => ({
        id: style,
        label: STYLE_TEXT.name(style),
        detail: STYLE_TEXT.count(engine.styleCounts[style] ?? 0),
        onPick: () => addStyle(style, STYLE_TEXT.chip(style)),
      })),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the texts follow the language
    [engine.allowedStyles, engine.styleCounts, chosenStyles, addStyle, locale]
  )
  const picks = brief.outfitPicks
  const styleChips = useMemo(
    () => chosenStyles.map((style) => ({
      style,
      label: picks?.[style]?.length ? STYLE_TEXT.picked(style, picks[style].length) : STYLE_TEXT.chip(style),
      inactive: engine.allowedStyles.includes(style) ? undefined : style === POSTS_OUTFIT_STYLE ? STYLE_TEXT.noPostsOutfits : STYLE_TEXT.notAtRating,
      onRemove: () => removeStyle(style, STYLE_TEXT.chip(style)),
    })),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the texts follow the language
    [chosenStyles, engine.allowedStyles, removeStyle, picks, locale]
  )
  const { setOutfitPicks } = pack
  const outfitPicker = useMemo(() => ({
    styles: chosenStyles
      .filter((style) => engine.allowedStyles.includes(style))
      .map((style) => ({ style, outfits: engine.styleOutfits[style] ?? [], picked: picks?.[style] ?? NO_PICKS }))
      .filter((s) => s.outfits.length > 0),
    onChange: (style: string, ids: readonly number[]) => setOutfitPicks(style, ids, STYLE_TEXT.chip(style).toLowerCase()),
  }), [chosenStyles, engine.allowedStyles, engine.styleOutfits, picks, setOutfitPicks])
  const { setOutfitDetail } = pack
  const engineInvented = engine.invented
  const inventedSwitch = useMemo(
    () => (engineInvented.available ? { on: !!brief.invented, status: engineInvented.status, inPool: engineInvented.inPool, onToggle: setInvented } : null),
    [engineInvented, brief.invented, setInvented]
  )
  const outfitDetail = useMemo(() => ({ value: brief.outfitDetail ?? "simple", onChange: setOutfitDetail }), [brief.outfitDetail, setOutfitDetail])
  const { setSceneBackgrounds } = pack
  // Only whole-scene packs vary the place; a one-part pack keeps its base scene's.
  const background = useMemo(
    () => (brief.changes === "scene" ? { keepScene: !!brief.sceneBackgrounds, onChange: setSceneBackgrounds } : undefined),
    [brief.changes, brief.sceneBackgrounds, setSceneBackgrounds]
  )
  const unusedStyles = chosenStyles.filter((style) => style !== POSTS_OUTFIT_STYLE && !engine.allowedStyles.includes(style))
  const styleNote = unusedStyles.length > 0 ? STYLE_TEXT.unused(unusedStyles) : undefined

  // Others shows once the make-up has someone besides the characters.
  const composition = engine.people ?? brief.people
  const othersApply = composition ? composition.girls + composition.boys > identity.cast.girls + identity.cast.boys : null
  const othersRow = useMemo(() => ({ applies: othersApply }), [othersApply])
  const summary = useMemo(() => {
    // Several make-ups: "with 2 boys or with 3 boys".
    const label = brief.people ? briefCompositions(brief).map((p) => companionsLabel(p, identity.cast)).join(" or ") : null
    const own = briefSummaryParts(brief, label, characterInfo)
    const parts = drawsCast(brief) ? [RANDOM_CAST_TEXT.open.toLowerCase(), ...own] : own
    const changes = CHANGES_OPTIONS.find((o) => o.value === brief.changes)
    const withTurns = castTurns(brief) ? [...parts, CAST_MODE_TEXT.turns.toLowerCase()] : parts
    return axis && changes ? [...withTurns, changes.label.toLowerCase()] : withTurns
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the texts follow the language
  }, [brief, identity.cast, characterInfo, axis, locale])
  // Each character's name as the card shows it, by brief tag.
  const characterNames = useMemo(() => {
    const out: Record<string, string> = {}
    for (const c of engineBrief.who) if (c.tag) out[c.tag] = characterName(c.tag, characterInfo[c.tag])
    return out
  }, [engineBrief.who, characterInfo])

  const { loadFailed: dataFailed, retryLoad } = engine
  const retryAll = useCallback(() => {
    if (dataFailed) retryLoad()
    if (source?.failed) source.retry()
  }, [dataFailed, retryLoad, source])

  const { changeTo } = pack
  const showExamples = showBrief && !result && briefAsksNothing(brief)
  const examples = useMemo<ExampleBrief[]>(
    () => BRIEF_EXAMPLES.map((ex) => ({ id: ex.id, parts: [EXAMPLE_TEXT[ex.id]?.title ?? ex.id, EXAMPLE_TEXT[ex.id]?.detail ?? ""] })),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the texts follow the language
    [locale]
  )
  const pickExample = useCallback((id: string) => {
    const ex = BRIEF_EXAMPLES.find((e) => e.id === id)
    if (!ex) return
    const label =
      ex.tags.length > 0
        ? tCurrent("pack.brief.addedTags", {
            tags: ex.tags.map((t) => t.tag).join(", "),
          })
        : tCurrent("pack.brief.changedVaries")
    changeTo(briefWithExample(brief, ex, overrides), label)
  }, [brief, overrides, changeTo])

  // The scene model's hints (only once it is loaded): suggestions under Doing, Where and Also, scene
  // ideas for the character in place of the fixed examples, and request tags that don't fit the rest.
  const hintClassify = useMemo(() => briefHintClassifier(overrides, permanence ?? undefined), [overrides, permanence])
  const hintTags = useMemo(() => [...identity.identity, ...brief.requests.map((r) => r.tag)], [identity.identity, brief.requests])
  const hintNever = useMemo(() => [...brief.never, ...identity.never], [brief.never, identity.never])
  const hintSkip = useMemo(() => [...brief.literal, ...brief.others], [brief.literal, brief.others])
  const hintScored = useMemo(() => brief.requests.filter((r) => r.role !== "wearing").map((r) => r.tag), [brief.requests])
  const hints = useSceneModelHints({
    conditions: engine.hintConditions,
    tags: hintTags,
    never: hintNever,
    skip: hintSkip,
    scored: hintScored,
    classify: hintClassify,
    ideas: showExamples,
    enrichTags: enrichTagSlots,
  })
  const [ideaPage, setIdeaPage] = useState(0)
  const ideaList = hints.ideas.length > 0 ? hints.ideas[ideaPage % hints.ideas.length] : null
  const ideaCards = useMemo<ExampleBrief[] | null>(
    () => ideaList?.map((idea, i) => ({ id: String(i), parts: [`${idea.doing} · ${idea.where}`] })) ?? null,
    [ideaList]
  )
  const pickIdea = useCallback((id: string) => {
    const idea = ideaList?.[Number(id)]
    if (!idea) return
    const tags = [{ tag: idea.doing, role: "doing" as const }, { tag: idea.where, role: "where" as const }]
    changeTo(
      briefWithExample(brief, { id: "idea", tags }, overrides),
      tCurrent("pack.brief.addedIdea", { doing: idea.doing, where: idea.where }),
    )
  }, [ideaList, brief, overrides, changeTo])
  const hintRows = hints.ready ? hints.suggestions : null
  // Ideas need the model: with a named character, the examples offer to load it.
  const offerIdeas = SCENE_MODEL_BASE_URL !== null && !ideaCards && (hints.status === "idle" || hints.status === "failed" || hints.status === "loading")
  // The builder no longer lists scenes to leave out one by one, so a saved pack's are offered back at once.
  const leftOutKey = leftOutPosts(brief).join(",")
  const poolScenes = engine.pool?.scenes
  const leftOutInPool = useMemo(() => {
    if (!leftOutKey || !poolScenes) return 0
    const inPool = new Set(poolScenes.map((sc) => sc.postId))
    return [...new Set(leftOutKey.split(",").map(Number))].filter((id) => inPool.has(id)).length
  }, [leftOutKey, poolScenes])
  const putBackScenes = useCallback(() => {
    const { leftOutVariants, ...rest } = brief
    void leftOutVariants
    changeTo({ ...rest, leftOut: [] }, BUILDER_TEXT.putBackDone(leftOutInPool))
  }, [brief, changeTo, leftOutInPool])
  const putBack = useMemo(() => (leftOutInPool > 0 ? { count: leftOutInPool, onPutBack: putBackScenes } : undefined), [leftOutInPool, putBackScenes])
  // Each tip shows the first time it is useful, and never again.
  const [tipsSeen] = useState<ReadonlySet<string>>(() => {
    try {
      return new Set(userPreferences.getPackTipsSeen())
    } catch {
      return new Set()
    }
  })
  const [tipsClosed, setTipsClosed] = useState<ReadonlySet<string>>(() => new Set())
  const tipOn = (id: string, when: boolean) => open && when && !tipsSeen.has(id) && !tipsClosed.has(id)
  const resultsTip = tipOn("results", !!result && result.prompts.length > 0)
  useEffect(() => {
    const shown = [resultsTip && "results"].filter((id): id is string => !!id)
    try {
      shown.forEach((id) => userPreferences.markPackTipSeen(id))
    } catch {
      // Storage unavailable: the tip may show again next time.
    }
  }, [resultsTip])
  const closeTip = useCallback((id: string) => setTipsClosed((prev) => new Set(prev).add(id)), [])

  // A name is never needed: a pack is blocked only while (or because) there are no scenes to make it from.
  const blockedReason = drawing || (drawsCast(brief) && (!named || !engine.looksReady))
      ? BLOCKED.waiting
    : identity.missingRoles.length > 0
      ? BLOCKED.roles
      : noPosts && !engine.invented.only
        ? offerInvent ? BLOCKED.noScenesInvent : BLOCKED.noScenes
        : !engine.pool
        ? BLOCKED.waiting
        : usable && usable.length === 0 && !findingScenes
          ? offerInvent ? BLOCKED.noScenesInvent : BLOCKED.noScenes
          : usable && usable.length === 0
            ? BLOCKED.waiting
            : undefined

  const hasPrompts = !!result && result.prompts.length > 0
  // Columns, before the first prompts: what the pack will make heads the prompts' column.
  const preview = columns && !hasPrompts

  const promptsColumn = (
    <div
      className={cn(
        "space-y-4 px-4 pb-6 pt-4 sm:px-6",
        columns ? "min-h-0 flex-1 overflow-y-auto overscroll-contain pt-5" : "mx-auto max-w-4xl",
      )}
    >
      {loadError && (
        <div role="alert" className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-destructive-border bg-destructive-soft px-3.5 py-3 text-sm text-destructive-text">
          <AlertTriangle className="size-4 shrink-0" aria-hidden />
          <span className="min-w-0 flex-1 text-pretty">{BUILDER_TEXT.loadFailed}</span>
          <Button type="button" variant="outline" size="sm" onClick={retryAll} className="h-8 bg-background px-3 text-xs pointer-coarse:h-11">
            {BUILDER_TEXT.retry}
          </Button>
        </div>
      )}

      {preview && <PackPreview parts={summary} count={count} />}

      {/* One live region for the fit line and the run. */}
      <p className="sr-only" role="status" aria-live="polite">
        {isGenerating ? BUILDER_TEXT.generatingSpoken : fitStates.map((st) => sentence(fitText(st).spoken)).join(" ")}
      </p>
      {fitStates.length > 0 && (
        <div className="space-y-1.5">
          {fitStates.map((state, i) => (
            <FitLine
              key={`${state.kind}:${"tag" in state ? state.tag : i}`}
              lead={i === 0}
              announce={false}
              state={state}
              onIncludeSensitive={includeSensitive}
              onInvent={offerInvent}
              putBack={i === 0 ? putBack : undefined}
              loaded={i === fitStates.length - 1 && !isGenerating ? loaded ?? undefined : undefined}
              searches={i === fitStates.length - 1 && searchesToggle ? searchesToggle : undefined}
            />
          ))}
        </div>
      )}
      {inventedSwitch && <InventedScenesSwitch id={`${searchesId}-invented`} {...inventedSwitch} />}
      {searchesToggle?.open && (
        <SearchDetails
          id={searchesId}
          plan={plan}
          progress={source?.searches ?? NO_PROGRESS}
          character={firstName}
          characterNames={characterNames}
          site={PROVIDER_LABELS[provider]}
          limit={getProviderTagLimit(provider)}
        />
      )}
      {showExamples && (
        ideaCards ? (
          <PackEmptyState
            heading={HINT_TEXT.ideasHeading(firstName)}
            examples={ideaCards}
            onPick={pickIdea}
            footer={hints.ideas.length > 1 ? (
              <button type="button" onClick={() => setIdeaPage((p) => p + 1)} className={QUIET_ACTION}>
                <RefreshCw className="size-3.5" aria-hidden />
                {HINT_TEXT.moreIdeas}
              </button>
            ) : undefined}
          />
        ) : (
          <PackEmptyState
            heading={examplesHeading()}
            examples={examples}
            onPick={pickExample}
            footer={offerIdeas ? (
              hints.status === "loading" ? (
                <p role="status" className="text-xs text-muted-foreground">{HINT_TEXT.loading}</p>
              ) : (
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <button type="button" onClick={loadSceneModel} className={QUIET_ACTION}>
                    <Sparkles className="size-3.5" aria-hidden />
                    {HINT_TEXT.getIdeas(firstName)}
                  </button>
                  <span className="text-xs text-muted-foreground">
                    {hints.status === "failed" ? HINT_TEXT.failed : HINT_TEXT.getIdeasNote}
                  </span>
                </div>
              )
            ) : undefined}
          />
        )
      )}
      {resultsTip && <PackTip text={TIP_TEXT.results} onDismiss={() => closeTip("results")} />}
      {result && hasPrompts && (
        <Results
          containerRef={resultsRef}
          prompts={result.prompts}
          locked={result.locked}
          missing={result.shortBy}
          copyNote={copyNoteText({ missing: result.shortBy, stale })}
          onToggleLock={onToggleLock}
          busy={engine.busy || engine.sourceChanged || engine.poolPending}
          busyReason={engine.sourceChanged ? BUILDER_TEXT.busySource : engine.poolPending ? BUILDER_TEXT.busyReloading : BUILDER_TEXT.busyRunning}
          naturalSourceOf={engine.naturalSourceOf}
          overrides={overrides}
          format={promptFormat}
          fullDetail={fullDetail}
          onFormatChange={setFormat}
          onCopy={copy}
          onReroll={onReroll}
          onAlways={onAlways}
          onNever={onNever}
          // After a change of source, no links until Generate.
          postProvider={engine.sourceChanged ? undefined : provider}
        />
      )}
    </div>
  )

  // Generate and the Undo notices stay in view whatever is scrolled.
  const footer = (
    <footer className="flex-shrink-0 border-t border-border/60 bg-background px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-6 sm:pb-3">
      <div className="mb-3 empty:hidden">
        {correction?.status === "done" && correction.message ? (
          <UndoNotice message={correction.message} onUndo={undoCorrection} onDismiss={() => setCorrection(null)} />
        ) : correcting ? (
          <p role="status" className="text-sm text-muted-foreground">{CORRECTION_TEXT.working}</p>
        ) : showUndo && pack.lastChange ? (
          <UndoNotice message={pack.lastChange} onUndo={onUndo} onDismiss={() => setUndoFor(null)} />
        ) : defaultsUndo ? (
          <UndoNotice message={defaultsUndo.message} onUndo={onUndoDefaults} onDismiss={() => setDefaultsUndo(null)} />
        ) : providerUndo ? (
          <UndoNotice message={BUILDER_TEXT.providerChanged(PROVIDER_LABELS[providerUndo.to])} onUndo={onUndoProvider} onDismiss={() => setProviderUndo(null)} />
        ) : null}
      </div>
      <GenerateBar
        count={count}
        onCountChange={pack.setPromptCount}
        onGenerate={onGenerate}
        generating={isGenerating}
        blockedReason={blockedReason}
        locked={result?.locked.length ?? 0}
      />
    </footer>
  )

  return (
    <>
      <div
        data-pack-scroll=""
        className={cn(
          "min-h-0 flex-1",
          columns ? "grid grid-cols-[minmax(0,26rem)_minmax(0,1fr)] overflow-hidden" : "overflow-y-auto overscroll-contain",
        )}
      >
        <div
          className={cn(
            "space-y-4 px-4 pt-4 sm:px-6",
            columns
              ? "overflow-y-auto overscroll-contain border-r border-border/60 bg-card/60 pb-6 pt-5"
              : "mx-auto max-w-4xl",
          )}
        >
          {showStartText && (
            <p className="flex items-start gap-2 text-[13px] leading-snug text-muted-foreground text-pretty">
              <Info className="mt-0.5 size-3.5 shrink-0 text-info-text" aria-hidden />
              {startText}
            </p>
          )}
          {summaryLineShown(layout, folded) && (
            <BriefSummary parts={summary} onExpand={narrow ? toggleBriefNarrow : expand} expanded={narrow && briefOpenNarrow} />
          )}
          {showBrief && (
            <PackBriefPanel
              brief={brief}
              characterInfo={characterInfo}
              autoFocus={openedFromSummary && !narrow}
              routed={routed}
              onAddTags={onAddTags}
              onRemoveTag={remove}
              onRemoveNever={unnever}
              onRemoveCharacter={onRemoveCharacter}
              onSetRole={setRole}
              onRemoveTrait={removeLook}
              onRestoreTrait={restoreLook}
              outfitSource={shownOutfit(outfit, engine.usualOutfitKnown)}
              onOutfitSourceChange={setOutfit}
              officialOutfits={engine.officialOutfits}
              outfitNote={axis === "outfit" ? WEARING_TEXT.changes : undefined}
              assumedRoles={assumedRoles}
              onCastModeChange={pack.setCastMode}
              castPicker={castPicker}
              promptCount={count}
              randomCast={randomCastControl}
              changes={changesControl}
              people={people}
              others={othersRow}
              exactness={exactness}
              onSetExact={pack.setExact}
              styleOptions={styleOptions}
              styleChips={styleChips}
              outfitPicker={outfitPicker}
              styleNote={styleNote}
              outfitDetail={outfitDetail}
              background={background}
              rowDefaults={rowDefaultsProps}
              offers={offers}
              onVary={varyRow}
              suggestions={suggestions.suggestions}
              suggestionStatus={suggestions.status}
              hints={hintRows}
              unusual={hints.unusual}
              onQueryChange={suggestions.onQueryChange}
            />
          )}
          {showBrief && <PackPromptOptions settings={promptSettings} />}
        </div>

        {columns ? (
          <div className="flex min-h-0 flex-col">
            {promptsColumn}
            {footer}
          </div>
        ) : (
          promptsColumn
        )}
      </div>

      {!columns && footer}

      {searching && (
        <BriefSource plan={plan} conditions={engine.conditionSupply} count={count} onResult={setSource} />
      )}
    </>
  )
}

/** A quiet text button under the examples (More ideas, Get scene ideas). */
const QUIET_ACTION = cn(
  "-ml-2 inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-xs font-medium text-muted-foreground pointer-coarse:h-11",
  "transition-[color,background-color] duration-150 ease-out-strong hover:bg-muted hover:text-foreground",
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
)

/** The nearest ancestor of `el` that scrolls. */
function scrollerOf(el: HTMLElement | null): HTMLElement | null {
  for (let node = el?.parentElement ?? null; node; node = node.parentElement) {
    const { overflowY } = getComputedStyle(node)
    if ((overflowY === "auto" || overflowY === "scroll") && node.scrollHeight > node.clientHeight) return node
  }
  return null
}

function startNoteText(note: StartNote, poolPending: boolean): string | null {
  switch (note.kind) {
    case "restored":
      return note.dropped ? START_TEXT.restoredDropped : poolPending ? START_TEXT.restoredLoading : START_TEXT.restored
    case "characters":
      return null
    case "card": {
      const who = note.named ? START_TEXT.cardNamed : START_TEXT.cardUnnamed
      return note.outfit.length + note.pose.length > 0 ? `${who} ${START_TEXT.cardOffers}` : who
    }
    case "prompt":
      return START_TEXT.prompt
    case "search":
      return note.skipped.length > 0 ? `${START_TEXT.search} ${START_TEXT.searchSkipped(note.skipped)}` : START_TEXT.search
  }
}

/** Copies without the gallery (no card is marked copied); the rows and the toolbar say how it went. */
async function copyPackText(text: string, format: PromptFormat, provider: BooruProvider): Promise<boolean> {
  try {
    await copyText(text)
  } catch {
    safeTrack("error_shown", { error_source: "copy_to_clipboard", provider, postId: 0, isPrompt: true })
    return false
  }
  track("prompt_copied", {
    copy_type: "ai_text",
    booru_source: provider,
    has_translated_tags: text.includes("Masterpiece"),
    prompt_format: format,
  })
  recordPromptCopy()
  return true
}

function Results({
  containerRef,
  prompts,
  busy,
  busyReason,
  locked,
  missing,
  copyNote,
  onToggleLock,
  naturalSourceOf,
  overrides,
  format,
  fullDetail,
  onFormatChange: setFormat,
  onCopy,
  onReroll,
  onAlways,
  onNever,
  postProvider,
}: {
  /** Where focus goes after a pack is made. */
  containerRef?: RefObject<HTMLDivElement | null>
  prompts: PackPrompt[]
  /** Re-roll and the tag menu wait. */
  busy: boolean
  busyReason: string
  locked: readonly number[]
  /** Prompts asked for and not made. */
  missing: number
  copyNote?: string
  onToggleLock: (index: number) => void
  naturalSourceOf: (prompt: PackPrompt) => NaturalPromptSource
  overrides: Record<string, string>
  format: PromptFormat
  fullDetail: boolean
  onFormatChange: (format: PromptFormat) => void
  onCopy: (text: string, format: PromptFormat) => Promise<boolean>
  onReroll: (index: number) => boolean
  onAlways: (tag: string) => void
  onNever: (tag: string) => void
  /** The site of the posts the prompts came from, for the links to them. */
  postProvider?: BooruProvider
}) {
  const lockedSet = useMemo(() => new Set(locked), [locked])
  // Text on screen per row, so a copy matches what is shown.
  const shownRef = useRef(new Map<number, string>())

  const bodyOf = usePromptBody(format, fullDetail, naturalSourceOf, overrides)
  const [withSize, changeWithSize] = usePackAddResolution()
  const sizeOption = useMemo(() => ({ value: withSize, onChange: changeWithSize }), [withSize, changeWithSize])

  // One live region for every row's copy.
  const [copySaid, setCopySaid] = useState("")
  const copyOne = useCallback(async (index: number) => {
    const p = prompts[index]
    if (!p) return false
    const body = await bodyOf(p, shownRef.current.get(index))
    if (body.failed) warnTagsCopied()
    const { text, unsized } = packCopyText([p], [body.text], withSize)
    const ok = await onCopy(text, body.failed ? "tags" : format)
    setCopySaid(
      ok
        ? tCurrent(
            withSize && unsized === 0
              ? "pack.brief.promptCopiedWithSize"
              : "pack.brief.promptCopied",
            { count: index + 1 },
          )
        : copyFailed(),
    )
    return ok
  }, [prompts, bodyOf, onCopy, format, withSize])

  // Stable for the rows: it follows the slots, which grow with every page of posts.
  const copyRow = useStableCallback(copyOne)

  // Renewed only when the prompts change or a slot of one of their tags does: slots looked up for
  // later pages are about other posts, and every row would be converted again for them.
  const promptTags = useMemo(() => {
    const out = new Set<string>()
    for (const p of prompts) for (const raw of p.prompt.split(",")) {
      const tag = bareToken(raw).toLowerCase()
      if (tag) out.add(tag).add(tag.replace(/ /g, "_"))
    }
    return out
  }, [prompts])
  const [rowSlots, setRowSlots] = useState({ prompts, overrides })
  if (rowSlots.overrides !== overrides && (rowSlots.prompts !== prompts || Array.from(promptTags).some((t) => rowSlots.overrides[t] !== overrides[t]))) {
    setRowSlots({ prompts, overrides })
  }
  const rowOverrides = rowSlots.overrides

  const [unsizedCopied, setUnsizedCopied] = useState(0)
  const copyAll = useCallback(async () => {
    const bodies = await Promise.all(prompts.map((p, i) => bodyOf(p, shownRef.current.get(i))))
    const failed = bodies.some((b) => b.failed)
    if (failed) warnTagsCopied()
    const { text, unsized } = packCopyText(prompts, bodies.map((b) => b.text), withSize)
    setUnsizedCopied(unsized)
    return onCopy(text, failed ? "tags" : format)
  }, [prompts, bodyOf, onCopy, format, withSize])
  const allCopyNote = [copyNote, unsizedCopied > 0 ? SIZE_TEXT.unsized(unsizedCopied) : null].filter(Boolean).join(" ") || undefined

  const comfy = usePackComfySend()
  const { sendOne, sendAll: sendRows, dismiss: dismissSend } = comfy
  const sendRowOf = useCallback(
    (index: number, p: PackPrompt, warn: () => void, copyInstead: () => void) =>
      packSendRow(index, p, () => bodyOf(p, shownRef.current.get(index)), warn, copyInstead),
    [bodyOf]
  )
  const sendRow = useStableCallback((index: number) => {
    const p = prompts[index]
    if (p) sendOne(sendRowOf(index, p, warnTagsSent, () => void copyOne(index)))
  })
  const sendAll = useCallback(() => {
    const warn = once(warnTagsSent)
    const copyInstead = () => void copyAll()
    void sendRows(prompts.map((p, i) => sendRowOf(i, p, warn, copyInstead)))
  }, [prompts, sendRowOf, sendRows, copyAll])
  const sendOption = useMemo(
    () => (comfy.enabled ? { state: comfy.all, onSendAll: sendAll } : undefined),
    [comfy.enabled, comfy.all, sendAll],
  )

  const reroll = useStableCallback((index: number) => {
    if (!onReroll(index)) toast({ description: BUILDER_TEXT.rerollFailed, duration: 3000 })
  })

  const onFormatChange = useCallback((next: PromptFormat) => {
    if (next !== "tags") preloadNaturalPrompt()
    setFormat(next)
  }, [setFormat])

  return (
    <div ref={containerRef} tabIndex={-1} aria-label={BUILDER_TEXT.resultsLabel} className="space-y-2 focus-visible:outline-none">
      <p className="sr-only" role="status" aria-live="polite">{copySaid}</p>
      <ResultsToolbar
        formats={FORMATS}
        format={format}
        onFormatChange={onFormatChange}
        count={prompts.length}
        onCopyAll={copyAll}
        copyNote={allCopyNote}
        withSize={sizeOption}
        send={sendOption}
      >
        {missing > 0 && <span className="text-xs tabular-nums text-warning-text">{missingText(missing)}</span>}
      </ResultsToolbar>
      <div className="space-y-1.5">
        {prompts.map((p, i) => (
          <BriefResultRow
            // By position: a row whose prompt changes keeps focus.
            key={`row-${i}`}
            index={i}
            prompt={p}
            format={format}
            fullDetail={fullDetail}
            naturalSourceOf={naturalSourceOf}
            overrides={rowOverrides}
            shownRef={shownRef}
            locked={lockedSet.has(i)}
            busy={busy}
            busyReason={busyReason}
            onToggleLock={onToggleLock}
            onCopy={copyRow}
            onReroll={reroll}
            onAlways={onAlways}
            onNever={onNever}
            postProvider={postProvider}
            onSend={comfy.enabled ? sendRow : undefined}
            sendJob={comfy.enabled ? comfy.jobOf(i, p.prompt) : null}
            sending={comfy.enabled && comfy.sending.has(i)}
            onDismissSend={dismissSend}
          />
        ))}
      </div>
    </div>
  )
}

/** A result row in the chosen format: tags, or the prompt converted the way a gallery card is. */
const BriefResultRow = memo(function BriefResultRow({
  prompt,
  format,
  fullDetail,
  naturalSourceOf,
  overrides,
  shownRef,
  postProvider,
  ...row
}: Pick<ResultRowProps, "index" | "locked" | "busy" | "busyReason" | "onToggleLock" | "onCopy" | "onReroll" | "onAlways" | "onNever" | "onSend" | "sendJob" | "sending" | "onDismissSend"> & {
  postProvider?: BooruProvider
  prompt: PackPrompt
  format: PromptFormat
  fullDetail: boolean
  naturalSourceOf: (prompt: PackPrompt) => NaturalPromptSource
  overrides: Record<string, string>
  shownRef: RefObject<Map<number, string>>
}) {
  const { index } = row
  const source = useMemo(() => naturalSourceOf(prompt), [naturalSourceOf, prompt])
  const natural = useNaturalPrompt({ enabled: true, format, fullDetail, source, overrides })
  const text = natural.prompt?.text
  useEffect(() => {
    const shown = shownRef.current
    if (text) shown.set(index, text)
    else shown.delete(index)
  }, [shownRef, index, text])
  const tokens = useMemo(() => promptTokens(prompt), [prompt])
  return (
    <ResultRow
      {...row}
      character={prompt.character ? characterName(prompt.character) : undefined}
      tokens={tokens}
      text={text}
      postId={prompt.scene?.postId}
      postHref={scenePostHref(postProvider, prompt.scene)}
      postSite={postProvider ? PROVIDER_LABELS[postProvider] : undefined}
      inventedScene={!!prompt.scene?.invented}
      size={promptSize(prompt)}
      width={prompt.width}
      height={prompt.height}
      pending={format !== "tags" && natural.status === "loading"}
      announce={false}
    />
  )
})
