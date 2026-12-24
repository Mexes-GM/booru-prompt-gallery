"use client"

import { useMemo, useRef, useState, useSyncExternalStore } from "react"
import { AnimatePresence, motion, useReducedMotion, type Variants } from "framer-motion"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { PixelMascot, PixelPuff } from "@/components/prompt-gallery/pixel-mascot"
import { cn } from "@/lib/utils"
import { PANEL_TAB_CLASS } from "@/components/prompt-gallery/panel-tab-styles"
import { trackExternalLink } from "@/lib/analytics"
import { SOCIAL_URLS } from "@/lib/constants"
import { ArrowUpRight, ChevronRight, Sparkles, TrendingUp, Wrench, type LucideIcon } from "lucide-react"
import { earlierReleases, releasesToShow, type NoteKind, type UpdateNote } from "./update-notes"
import { getReleasesForLocale } from "./localized-update-notes"
import { useI18n } from "@/lib/i18n/use-i18n"
import type { MessageKey, MessageParams } from "@/lib/i18n"

// Color only in the kind label, so the grid stays even whatever the mix. `order` puts fixes last.
const KIND_META: Record<NoteKind, { labelKey: MessageKey; summaryKey: MessageKey; icon: LucideIcon; tone: string; order: number }> = {
  new: { labelKey: 'updateNotes.kind.new', summaryKey: 'updateNotes.summary.new', icon: Sparkles, tone: 'text-primary-text', order: 0 },
  improved: { labelKey: 'updateNotes.kind.improved', summaryKey: 'updateNotes.summary.improved', icon: TrendingUp, tone: 'text-success-text', order: 1 },
  fixed: { labelKey: 'updateNotes.kind.fixed', summaryKey: 'updateNotes.summary.fixed', icon: Wrench, tone: 'text-info-text', order: 2 },
}

const sortedNotes = (notes: readonly UpdateNote[]) => [...notes].sort((a, b) => KIND_META[a.kind].order - KIND_META[b.kind].order)

// "1 improved · 3 fixed" for the popover header.
function kindSummary(notes: readonly UpdateNote[], t: (key: MessageKey, params?: MessageParams) => string): string {
  const parts: string[] = []
  for (const kind of Object.keys(KIND_META) as NoteKind[]) {
    const count = notes.filter((n) => n.kind === kind).length
    if (count > 0) parts.push(t('updateNotes.summaryItem', { count, label: t(KIND_META[kind].summaryKey) }))
  }
  return parts.join(' · ')
}

const SEEN_KEY = 'update_notes_seen_version'

// Room the popover needs below the tab without an inner scrollbar (~360px at 2 columns). With
// less, the page scrolls first so the tab sits just under the sticky header.
const POPOVER_ROOM_PX = 400
const SCROLL_TOP_OFFSET_PX = 88

// External store over localStorage: no setState-in-effect, and the server snapshot ("seen")
// can differ from the client's without a hydration mismatch.
const seenListeners = new Set<() => void>()

function subscribeSeen(listener: () => void) {
  seenListeners.add(listener)
  return () => { seenListeners.delete(listener) }
}

function readSeenVersion(): string | null {
  try {
    return localStorage.getItem(SEEN_KEY)
  } catch {
    // Storage unavailable (private mode).
    return null
  }
}

function markSeen(version: string) {
  try {
    localStorage.setItem(SEEN_KEY, version)
  } catch {
    // Non-fatal: the alert just comes back next visit.
  }
  seenListeners.forEach((l) => l())
}

// Whole-frame jumps like a sprite. Transforms only: opacity runs on WAAPI, which can't take a JS
// easing function (it stays stuck at its start value).
const stepped = (frames: number) => (t: number) => Math.min(1, Math.floor(t * frames) / frames)

// The parent only holds the timeline open until the children's exit (hop + puff) finishes.
const MASCOT_VARIANTS: Variants = {
  hidden: {},
  shown: {},
  gone: { opacity: 1, transition: { duration: 0.65 } },
}

// Drops in on arrival; on exit hops up and blinks out as the puff appears.
const BODY_VARIANTS: Variants = {
  hidden: { y: -14, opacity: 0 },
  shown: {
    y: 0,
    opacity: 1,
    transition: { y: { duration: 0.3, ease: stepped(4) }, opacity: { duration: 0.1, ease: "linear" } },
  },
  gone: {
    y: [0, -8, -8],
    opacity: [1, 1, 0],
    transition: {
      y: { duration: 0.36, times: [0, 0.6, 1], ease: stepped(3) },
      opacity: { duration: 0.36, times: [0, 0.75, 1], ease: "linear" },
    },
  },
}

const PUFF_VARIANTS: Variants = {
  hidden: { opacity: 0, scale: 0.6 },
  shown: { opacity: 0, scale: 0.6 },
  gone: {
    opacity: [0, 0, 1, 1, 0],
    scale: [0.6, 0.6, 1, 1.2, 1.35],
    transition: {
      scale: { duration: 0.65, times: [0, 0.4, 0.5, 0.8, 1], ease: stepped(6) },
      opacity: { duration: 0.65, times: [0, 0.4, 0.45, 0.8, 1], ease: "linear" },
    },
  },
}

const REDUCED_BODY_VARIANTS: Variants = {
  hidden: { opacity: 0 },
  shown: { opacity: 1, transition: { duration: 0.15 } },
  gone: { opacity: 0, transition: { duration: 0.15 } },
}

function NoteCard({ note, grouped }: { note: UpdateNote; grouped: boolean }) {
  const { t } = useI18n()
  const { labelKey, icon: Icon, tone } = KIND_META[note.kind]
  // Under a version heading, a level below it.
  const Title = grouped ? "h5" : "h4"
  return (
    <article className="flex h-full flex-col gap-1.5 rounded-lg border border-border/60 bg-muted/30 p-3.5">
      <span className={cn("inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide", tone)}>
        <Icon className="h-3.5 w-3.5" aria-hidden="true" />
        {t(labelKey)}
      </span>
      <Title className="text-sm font-semibold leading-snug text-foreground text-balance">{note.title}</Title>
      <p className="text-xs leading-relaxed text-muted-foreground text-pretty">{note.body}</p>
    </article>
  )
}

/**
 * Folder-style tab on the search panel that opens the notes in a popover. While they're unseen a
 * pixel mascot stands on the tab; opening marks them seen, and on close she hops off in a puff.
 */
export function UpdateNotesTab({ version }: { version: string }) {
  const { t, locale } = useI18n()
  const [open, setOpen] = useState(false)
  const seenVersion = useSyncExternalStore(subscribeSeen, readSeenVersion, () => version)
  const seen = seenVersion === version
  const releases = useMemo(() => getReleasesForLocale(locale), [locale])
  // The version seen before this visit's first opening: what the panel lists stays the same when it is reopened.
  const [seenBefore, setSeenBefore] = useState<string | null | undefined>(undefined)
  const shown = useMemo(() => releasesToShow(releases, seenBefore === undefined ? seenVersion : seenBefore), [releases, seenBefore, seenVersion])
  const shownNotes = useMemo(() => shown.flatMap((r) => r.notes), [shown])
  const earlier = useMemo(() => earlierReleases(releases, shown), [releases, shown])
  // Version headings whenever more than one release is on the panel.
  const grouped = shown.length > 1 || earlier.length > 0

  const reduceMotion = useReducedMotion()
  // True while the popover that first revealed these notes is open; reopening doesn't bring her back.
  const [presenting, setPresenting] = useState(false)
  const showMascot = !seen || presenting
  // Keeps her space until the exit finishes, so the label doesn't slide under the hop/puff.
  const [exiting, setExiting] = useState(false)

  const triggerRef = useRef<HTMLButtonElement>(null)

  const applyOpen = (next: boolean) => {
    setOpen(next)
    if (next && !seen) {
      setSeenBefore(seenVersion)
      setPresenting(true)
      markSeen(version)
    } else if (!next && presenting) {
      setPresenting(false)
      setExiting(true)
    }
  }

  // Near the viewport bottom, scroll to make room first and open once the scroll settles: the
  // Popover closes itself on page scroll, so opening mid-scroll would snap it shut.
  const handleOpenChange = (next: boolean) => {
    const el = triggerRef.current
    if (!next || !el) return applyOpen(next)
    const { top, bottom } = el.getBoundingClientRect()
    const roomBelow = window.innerHeight - bottom
    // Clamp to what the page can scroll: a zero-distance scroll never fires `scrollend`.
    const maxDelta = document.documentElement.scrollHeight - window.innerHeight - window.scrollY
    const delta = Math.min(top - SCROLL_TOP_OFFSET_PX, maxDelta)
    if (roomBelow >= POPOVER_ROOM_PX || delta <= 0) return applyOpen(true)

    let done = false
    const finish = () => {
      if (done) return
      done = true
      window.removeEventListener('scrollend', finish)
      applyOpen(true)
    }
    const smooth = !reduceMotion
    if (smooth && 'onscrollend' in window) {
      window.addEventListener('scrollend', finish)
      // Safety net only; long enough that it never beats a real smooth scroll.
      setTimeout(finish, 1500)
    } else {
      // Instant scroll, or no `scrollend` (Safari): give it time to settle.
      setTimeout(finish, smooth ? 700 : 50)
    }
    window.scrollBy({ top: delta, behavior: smooth ? 'smooth' : 'auto' })
  }

  // More than 4 notes get a 3rd column, so the popover grows wider instead of taller.
  const wide = shownNotes.length > 4 || earlier.some((r) => r.highlight && r.notes.length > 4)

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger asChild>
        <button
          ref={triggerRef}
          type="button"
          aria-label={t(seen ? 'updateNotes.aria' : 'updateNotes.ariaNew', { version })}
          className={cn(
            PANEL_TAB_CLASS,
            "transition-[color,padding] duration-200 ease-out data-[state=open]:text-foreground motion-reduce:transition-none",
            (showMascot || exiting) && "pl-12 sm:pl-12",
          )}
        >
          <AnimatePresence onExitComplete={() => setExiting(false)}>
            {showMascot && (
              <motion.span
                key="mascot"
                className="pointer-events-none absolute left-2 bottom-0"
                variants={MASCOT_VARIANTS}
                initial="hidden"
                animate="shown"
                exit="gone"
              >
                <motion.span className="block" variants={reduceMotion ? REDUCED_BODY_VARIANTS : BODY_VARIANTS}>
                  <PixelMascot
                    alert={!seen}
                    className="transition-transform duration-150 ease-out group-hover:-translate-y-0.5 motion-reduce:transition-none motion-reduce:group-hover:translate-y-0"
                  />
                </motion.span>
                {!reduceMotion && (
                  <motion.span className="absolute left-1/2 top-1 -ml-[11px]" variants={PUFF_VARIANTS}>
                    <PixelPuff className="pixel-sticker" />
                  </motion.span>
                )}
              </motion.span>
            )}
          </AnimatePresence>
          {t('updateNotes.button')}
          <span className="hidden tabular-nums text-muted-foreground sm:inline">v{version}</span>
          {!seen && <span className="size-1.5 rounded-full bg-primary" aria-hidden="true" />}
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        sideOffset={6}
        collisionPadding={16}
        className={cn(
          "max-h-(--radix-popover-content-available-height) overflow-y-auto p-0",
          wide ? "w-[min(calc(100vw-2rem),64rem)]" : "w-[min(calc(100vw-2rem),52rem)]",
        )}
      >
        <header className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b px-4 py-3">
          <div className="flex items-center gap-2">
            <span className="flex h-6 w-6 items-center justify-center rounded-md bg-primary/10">
              <Sparkles className="h-3.5 w-3.5 text-primary-text" aria-hidden="true" />
            </span>
            <h3 className="text-sm font-semibold tracking-tight">{t('updateNotes.whatsNew')}</h3>
            <span className="rounded-md border border-border/60 px-1.5 py-0.5 font-mono text-[11px] leading-none text-muted-foreground">
              v{version}
            </span>
          </div>
          <div className="ml-auto flex items-center gap-3 text-xs text-muted-foreground">
            <span>{kindSummary(shownNotes, t)}</span>
            <span className="h-3 w-px bg-border" aria-hidden="true" />
            <a
              href={SOCIAL_URLS.CIVITAI_ARTICLE}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => trackExternalLink(SOCIAL_URLS.CIVITAI_ARTICLE, 'changelog')}
              className="relative inline-flex items-center gap-1 rounded-sm font-medium pointer-coarse:after:absolute pointer-coarse:after:-inset-x-1 pointer-coarse:after:-inset-y-3.5 transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {t('updateNotes.fullChangelog')}
              <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
            </a>
          </div>
        </header>
        {/* Several releases since the last visit: each under its version, newest first. */}
        {shown.map((release) => (
          <section key={release.version} aria-label={grouped ? `v${release.version}` : undefined} className={cn(grouped && "border-b border-border/50 last:border-b-0")}>
            {grouped && (
              <h4 className="px-4 pt-3 font-mono text-[11px] leading-none text-muted-foreground">v{release.version}</h4>
            )}
            <div className={cn("grid grid-cols-1 gap-2.5 p-3 sm:grid-cols-2", wide && "lg:grid-cols-3")}>
              {sortedNotes(release.notes).map((note) => (
                <NoteCard key={note.title} note={note} grouped={grouped} />
              ))}
            </div>
          </section>
        ))}
        {/* Releases already seen, folded; a highlighted one starts open. */}
        {earlier.length > 0 && (
          <section aria-labelledby="update-notes-earlier" className="border-t border-border/60 pb-1.5">
            <h4 id="update-notes-earlier" className="px-4 pb-1 pt-3 text-xs font-semibold text-muted-foreground">{t('updateNotes.earlier')}</h4>
            {earlier.map((release) => (
              <details key={release.version} open={release.highlight} className="group/release">
                <summary className="mx-2 flex cursor-pointer list-none items-center gap-2 rounded-md px-2 py-1.5 text-xs text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
                  <ChevronRight className="h-3.5 w-3.5 transition-transform duration-150 group-open/release:rotate-90 motion-reduce:transition-none" aria-hidden="true" />
                  <span className="font-mono text-[11px]">v{release.version}</span>
                  <span>{kindSummary(release.notes, t)}</span>
                </summary>
                <div className={cn("grid grid-cols-1 gap-2.5 px-3 pb-3 pt-1.5 sm:grid-cols-2", wide && "lg:grid-cols-3")}>
                  {sortedNotes(release.notes).map((note) => (
                    <NoteCard key={note.title} note={note} grouped />
                  ))}
                </div>
              </details>
            ))}
          </section>
        )}
      </PopoverContent>
    </Popover>
  )
}
