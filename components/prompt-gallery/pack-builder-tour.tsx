"use client"

/**
 * Guided tour of the classic builder. Rendered inside the builder's dialog, not with react-joyride:
 * a modal Radix Dialog blocks pointer events outside its content, so a tooltip portalled to <body>
 * would be unclickable. Steps whose `data-pack-tour` target isn't on screen are skipped.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react"
import { ArrowLeft, ArrowRight, Ban, Blocks, Clapperboard, Database, Dices, Image as ImageIcon, Layers, ListChecks, Lock, Package, Pin, Shirt, Shuffle, SlidersHorizontal, UserRound, Users, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { tCurrent, useI18n } from "@/lib/i18n/use-i18n"
import { cn } from "@/lib/utils"

export const PACK_TOUR_STORAGE_KEY = "pack_builder_tour_done"
/** Set once the source chip's hint has shown; a first visit gets the tour instead. */
export const PACK_SOURCE_HINT_STORAGE_KEY = "pack_source_hint_seen"

interface TourStep {
  /** `data-pack-tour` value to spotlight; omitted = centered card. */
  target?: string
  icon: ReactNode
  title: string
  body: ReactNode
  /** Wider card, for steps carrying an illustration. */
  wide?: boolean
  /** Readies the UI for this step (e.g. expands a panel) before it's measured. */
  prepare?: () => void
}

/** Event the tour's anchor category row listens to, to open its subcategory list. */
export const PACK_TOUR_OPEN_PARTS_EVENT = "pack-tour:open-parts"

/** An idempotent "open" event rather than a click on the toggle: effects can run twice (StrictMode). */
function expandParts() {
  window.dispatchEvent(new Event(PACK_TOUR_OPEN_PARTS_EVENT))
}

/** Side-by-side example of the two pool modes. */
function ModeExample() {
  return (
    <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
      <div className="rounded-lg border bg-muted/40 p-2.5">
        <div className="flex items-center gap-1.5 font-semibold text-foreground">
          <Shuffle className="w-3 h-3" /> {tCurrent("pack.tour.loose")}
        </div>
        <p className="mt-1 text-muted-foreground leading-snug">{tCurrent("pack.tour.looseBody")}</p>
        <p className="mt-1.5 font-mono text-foreground leading-snug">red beret, denim jacket, sneakers</p>
        <p className="mt-1.5 text-muted-foreground">{tCurrent("pack.tour.looseNote")}</p>
      </div>
      <div className="rounded-lg border bg-muted/40 p-2.5">
        <div className="flex items-center gap-1.5 font-semibold text-foreground">
          <Package className="w-3 h-3" /> {tCurrent("pack.tour.fullSets")}
        </div>
        <p className="mt-1 text-muted-foreground leading-snug">{tCurrent("pack.tour.fullSetsBody")}</p>
        <p className="mt-1.5 font-mono text-foreground leading-snug">witch hat, black dress, boots</p>
        <p className="mt-1.5 text-muted-foreground">{tCurrent("pack.tour.fullSetsNote")}</p>
      </div>
    </div>
  )
}

/** The whole idea in one picture: same base, different variations. */
function PackExample() {
  const rows = [
    ["school uniform", "sitting", "classroom"],
    ["kimono", "waving", "shrine"],
    ["swimsuit", "running", "beach"],
  ]
  return (
    <div className="mt-3 rounded-lg border bg-muted/40 p-3 font-mono text-xs leading-relaxed">
      <div className="flex items-center gap-1.5 text-xs font-sans font-semibold uppercase tracking-wider text-muted-foreground">
        <Lock className="w-3 h-3" /> {tCurrent("pack.tour.keptBase")}
      </div>
      <div className="text-muted-foreground">1girl, hatsune miku, long hair, twintails</div>
      <div className="mt-2 flex items-center gap-1.5 text-xs font-sans font-semibold uppercase tracking-wider text-muted-foreground">
        <Shuffle className="w-3 h-3" /> {tCurrent("pack.tour.varied")}
      </div>
      {rows.map((row, i) => (
        <div key={i} className="truncate">
          <span className="text-muted-foreground">{String(i + 1).padStart(2, "0")} … </span>
          {row.map((tag, j) => (
            <span key={tag}>
              <span className="font-semibold text-foreground">{tag}</span>
              {j < row.length - 1 && <span className="text-muted-foreground">, </span>}
            </span>
          ))}
        </div>
      ))}
    </div>
  )
}

function RoleLine({ icon, name, text }: { icon: ReactNode; name: string; text: string }) {
  return (
    <li className="flex items-start gap-2">
      <span className="mt-0.5 text-muted-foreground [&_svg]:w-3.5 [&_svg]:h-3.5">{icon}</span>
      <span>
        <span className="font-semibold text-foreground">{name}</span> — {text}
      </span>
    </li>
  )
}

function classicSteps(): TourStep[] {
  return [
  {
    icon: <Package />,
    title: tCurrent("pack.tour.packTitle"),
    body: (
      <>
        {tCurrent("pack.tour.packBodyBefore")}{" "}
        <span className="font-medium text-foreground">{tCurrent("pack.tour.packBodyStrong")}</span>
        {tCurrent("pack.tour.packBodyAfter")}
        <PackExample />
      </>
    ),
  },
  {
    target: "base",
    icon: <UserRound />,
    title: tCurrent("pack.tour.baseTitle"),
    body: tCurrent("pack.tour.baseBody"),
  },
  {
    target: "source",
    icon: <Database />,
    title: tCurrent("pack.tour.sourceTitle"),
    body: tCurrent("pack.tour.sourceBody"),
  },
  {
    target: "category-role",
    icon: <Layers />,
    title: tCurrent("pack.tour.roleTitle"),
    body: (
      <ul className="space-y-1.5">
        <RoleLine icon={<Lock />} name={tCurrent("pack.category.keep")} text={tCurrent("pack.tour.keepLine")} />
        <RoleLine icon={<Shuffle />} name={tCurrent("pack.category.vary")} text={tCurrent("pack.tour.varyLine")} />
        <RoleLine icon={<Ban />} name={tCurrent("pack.category.off")} text={tCurrent("pack.tour.offLine")} />
      </ul>
    ),
  },
  {
    target: "category-parts",
    prepare: expandParts,
    icon: <Blocks />,
    title: tCurrent("pack.tour.partsTitle"),
    body: (
      <>
        {tCurrent("pack.tour.partsIntro")}
        <ul className="mt-2 space-y-1.5">
          <RoleLine icon={<Lock />} name={tCurrent("pack.category.keep")} text={tCurrent("pack.tour.partsKeep")} />
          <RoleLine icon={<Shuffle />} name={tCurrent("pack.category.vary")} text={tCurrent("pack.tour.partsVary")} />
          <RoleLine icon={<Ban />} name={tCurrent("pack.category.off")} text={tCurrent("pack.tour.partsOff")} />
        </ul>
        <p className="mt-2">
          {tCurrent("pack.tour.partsExampleBefore")}{" "}
          <span className="font-medium text-foreground">{tCurrent("pack.tour.partsExampleStrong")}</span>{" "}
          {tCurrent("pack.tour.partsExampleAfter")}
        </p>
      </>
    ),
  },
  {
    target: "category-mode",
    wide: true,
    icon: <Shirt />,
    title: tCurrent("pack.tour.poolModesTitle"),
    body: (
      <>
        {tCurrent("pack.tour.poolModesIntro")}
        <ModeExample />
        <p className="mt-2">{tCurrent("pack.tour.poolModesAfter")}</p>
      </>
    ),
  },
  {
    target: "category-pool",
    icon: <ListChecks />,
    title: tCurrent("pack.tour.poolTitle"),
    body: tCurrent("pack.tour.poolBody"),
  },
  {
    target: "batch",
    icon: <SlidersHorizontal />,
    title: tCurrent("pack.tour.batchTitle"),
    body: tCurrent("pack.tour.batchBody"),
  },
  {
    target: "results",
    icon: <Shuffle />,
    title: tCurrent("pack.tour.resultsTitle"),
    body: tCurrent("pack.tour.resultsBody"),
  },
  ]
}

type PackTourMethod = "classic" | "scenes"

/** The Scenes tour, in the order the panel is used. */
function sceneSteps(castSize: number): TourStep[] {
  return [
    {
      icon: <Clapperboard />,
      title: tCurrent("pack.tour.scenesTitle"),
      body: tCurrent("pack.tour.scenesBody"),
    },
    {
      target: "base",
      icon: <UserRound />,
      title: tCurrent("pack.tour.baseTitle"),
      body: tCurrent("pack.tour.sceneBaseBody"),
    },
    {
      target: "scene-characters",
      icon: <Pin />,
      title: tCurrent(castSize >= 2 ? "pack.tour.looksBoth" : "pack.tour.looksOne"),
      body: (
        <>
          {castSize >= 2 ? tCurrent("pack.tour.looksEach") : null}
          {tCurrent("pack.tour.selectTrait")}
          <ul className="mt-2 space-y-1.5">
            <RoleLine icon={<Pin />} name={tCurrent("pack.tour.pinned")} text={tCurrent("pack.tour.pinnedLine")} />
            <RoleLine icon={<Shuffle />} name={tCurrent("pack.tour.dashed")} text={tCurrent("pack.tour.dashedLine")} />
            <RoleLine icon={<X />} name={tCurrent("pack.tour.removed")} text={tCurrent("pack.tour.removedLine")} />
          </ul>
          <p className="mt-2">{tCurrent("pack.tour.addTrait")}</p>
        </>
      ),
    },
    {
      target: "source",
      icon: <Database />,
      title: tCurrent("pack.tour.sceneSourceTitle"),
      body: castSize >= 2
        ? tCurrent("pack.tour.sceneSourceBoth")
        : tCurrent("pack.tour.sceneSourceOne"),
    },
    {
      target: "scene-people",
      icon: <Users />,
      title: tCurrent("pack.tour.whoTitle"),
      body: tCurrent("pack.tour.whoBody"),
    },
    {
      target: "scene-situations",
      icon: <ImageIcon />,
      title: tCurrent("pack.scenes.situations"),
      body: tCurrent("pack.tour.situationsBody"),
    },
    {
      target: "scene-options",
      icon: <SlidersHorizontal />,
      title: tCurrent("pack.tour.sceneOptionsTitle"),
      body: tCurrent("pack.tour.sceneOptionsBody"),
    },
    {
      target: "batch",
      icon: <ListChecks />,
      title: tCurrent("pack.tour.generateTitle"),
      body: tCurrent("pack.tour.generateBody"),
    },
    {
      target: "results",
      icon: <Dices />,
      title: tCurrent("pack.tour.resultsTitle"),
      body: tCurrent("pack.tour.sceneResultsBody"),
    },
  ]
}

const stepsFor = (method: PackTourMethod, castSize: number): TourStep[] =>
  method === "scenes" ? sceneSteps(castSize) : classicSteps()

const CARD_WIDTH = 344
/** The centered intro card holds the example pack, so it gets more room. */
const WELCOME_WIDTH = 420
const GAP = 12
const PAD = 6

interface Rect { top: number; left: number; width: number; height: number }

/** `data-pack-tour` targets on screen in `container`, read when the tour starts. */
export function findPackTourTargets(container: HTMLElement | null, method: PackTourMethod = "classic"): string[] {
  if (!container) return []
  return stepsFor(method, 1).flatMap((s) => {
    const el = s.target ? container.querySelector(`[data-pack-tour="${s.target}"]`) : null
    return s.target && el && el.getClientRects().length > 0 ? [s.target] : []
  })
}

interface PackBuilderTourProps {
  /** The dialog content element the tour is laid out in. */
  containerRef: RefObject<HTMLElement | null>
  /** Other steps are skipped. */
  availableTargets: string[]
  method?: PackTourMethod
  /** The Scenes tour mentions a cast in its Characters step. */
  castSize?: number
  onClose: () => void
}

export function PackBuilderTour({ containerRef, availableTargets, method = "classic", castSize = 1, onClose }: PackBuilderTourProps) {
  const { locale } = useI18n()
  const steps = useMemo(
    () => stepsFor(method, castSize).filter((s) => !s.target || availableTargets.includes(s.target)),
    [availableTargets, method, castSize, locale]
  )
  const [index, setIndex] = useState(0)
  const [rect, setRect] = useState<Rect | null>(null)
  const [box, setBox] = useState<{ width: number; height: number }>({ width: 0, height: 0 })
  const [cardHeight, setCardHeight] = useState(220)
  const cardRef = useRef<HTMLDivElement>(null)
  const primaryRef = useRef<HTMLButtonElement>(null)
  const step = steps[index]
  const isLast = index === steps.length - 1

  const measure = useCallback(() => {
    const container = containerRef.current
    if (!container) return
    const c = container.getBoundingClientRect()
    setBox({ width: c.width, height: c.height })
    if (cardRef.current) setCardHeight(cardRef.current.offsetHeight)
    const el = step?.target ? container.querySelector<HTMLElement>(`[data-pack-tour="${step.target}"]`) : null
    if (!el) {
      setRect(null)
      return
    }
    const r = el.getBoundingClientRect()
    // Clip to the container so a tall target (a long list) doesn't spill out.
    const top = Math.max(r.top, c.top) - c.top
    const bottom = Math.min(r.bottom, c.bottom) - c.top
    setRect({ top: top - PAD, left: r.left - c.left - PAD, width: r.width + PAD * 2, height: Math.max(0, bottom - top) + PAD * 2 })
  }, [containerRef, step])

  // Measured again once expansions and smooth scrolling settle.
  useLayoutEffect(() => {
    const container = containerRef.current
    step?.prepare?.()
    const el = step?.target ? container?.querySelector<HTMLElement>(`[data-pack-tour="${step.target}"]`) : null
    el?.scrollIntoView({ block: "nearest", inline: "nearest" })
    measure()
    const timers = [setTimeout(measure, 120), setTimeout(measure, 350)]
    return () => timers.forEach(clearTimeout)
  }, [step, containerRef, measure])

  useEffect(() => {
    const container = containerRef.current
    window.addEventListener("resize", measure)
    container?.addEventListener("scroll", measure, true)
    return () => {
      window.removeEventListener("resize", measure)
      container?.removeEventListener("scroll", measure, true)
    }
  }, [containerRef, measure])

  useEffect(() => {
    primaryRef.current?.focus({ preventScroll: true })
  }, [index])

  const next = useCallback(() => (isLast ? onClose() : setIndex((i) => i + 1)), [isLast, onClose])
  const back = useCallback(() => setIndex((i) => Math.max(0, i - 1)), [])

  // Capture phase on window runs before Radix's document listener, so Escape
  // closes the tour instead of the builder (whose Escape exits Pack Mode).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault()
        e.stopImmediatePropagation()
        onClose()
      } else if (e.key === "ArrowRight") {
        e.preventDefault()
        next()
      } else if (e.key === "ArrowLeft") {
        e.preventDefault()
        back()
      }
    }
    window.addEventListener("keydown", onKey, true)
    return () => window.removeEventListener("keydown", onKey, true)
  }, [next, back, onClose])

  // Below the target, else above, else beside it, else overlapping its bottom edge.

  const cardStyle = useMemo(() => {
    if (!rect) {
      const width = Math.min(WELCOME_WIDTH, box.width - GAP * 2)
      return { width, left: (box.width - width) / 2, top: Math.max(GAP, (box.height - cardHeight) / 2) }
    }
    const width = Math.min(step?.wide ? WELCOME_WIDTH : CARD_WIDTH, box.width - GAP * 2)
    const clampTop = (t: number) => Math.min(Math.max(GAP, t), box.height - cardHeight - GAP)
    const centeredLeft = Math.min(Math.max(GAP, rect.left + rect.width / 2 - width / 2), box.width - width - GAP)
    const below = rect.top + rect.height + GAP
    if (below + cardHeight <= box.height - GAP) return { width, left: centeredLeft, top: below }
    const above = rect.top - GAP - cardHeight
    if (above >= GAP) return { width, left: centeredLeft, top: above }
    const sideTop = clampTop(rect.top + rect.height / 2 - cardHeight / 2)
    if (rect.left - GAP - width >= GAP) return { width, left: rect.left - GAP - width, top: sideTop }
    if (rect.left + rect.width + GAP + width <= box.width - GAP) return { width, left: rect.left + rect.width + GAP, top: sideTop }
    return { width, left: centeredLeft, top: clampTop(rect.top + rect.height - cardHeight - GAP) }
  }, [rect, box, cardHeight, step])

  if (!step) return null

  return (
    <div className="absolute inset-0 z-[60]" role="dialog" aria-modal="true" aria-label={tCurrent("pack.tour.aria")}>
      {/* Dim everything; the spotlight is a transparent box with a huge shadow. */}
      {rect ? (
        <div
          aria-hidden
          className="absolute rounded-xl ring-2 ring-mode-pack transition-all duration-300 ease-out motion-reduce:transition-none pointer-events-none"
          style={{ ...rect, boxShadow: "0 0 0 9999px color-mix(in oklab, var(--overlay) 55%, transparent)" }}
        />
      ) : (
        <div aria-hidden className="absolute inset-0" style={{ background: "color-mix(in oklab, var(--overlay) 55%, transparent)" }} />
      )}

      <div
        ref={cardRef}
        className="absolute rounded-xl border bg-popover text-popover-foreground shadow-xl p-4 transition-[top,left] duration-300 ease-out motion-reduce:transition-none"
        style={cardStyle}
      >
        <div className="flex items-start gap-2.5">
          <span aria-hidden className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-mode-pack-soft text-mode-pack-text [&_svg]:h-4 [&_svg]:w-4">
            {step.icon}
          </span>
          <div className="min-w-0 flex-1 pt-0.5">
            <h3 className="text-[15px] font-semibold leading-tight text-foreground">{step.title}</h3>
            <div className="mt-1 text-sm leading-snug text-muted-foreground text-pretty">{step.body}</div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={tCurrent("pack.tour.close")}
            className="-mr-1.5 -mt-1.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 flex items-center justify-between gap-2">
          {index === 0 ? (
            <Button type="button" variant="ghost" size="sm" onClick={onClose} className="h-8 px-2.5 text-xs text-muted-foreground">
              {tCurrent("pack.tour.know")}
            </Button>
          ) : (
            <div className="flex items-center gap-1" aria-label={tCurrent("pack.tour.step", { step: index + 1, total: steps.length })}>
              {steps.map((_, i) => (
                <span key={i} className={cn("h-1.5 rounded-full transition-all", i === index ? "w-4 bg-mode-pack" : "w-1.5 bg-muted-foreground/30")} />
              ))}
            </div>
          )}
          <div className="flex items-center gap-1">
            {index > 0 && (
              <Button type="button" variant="ghost" size="icon" onClick={back} aria-label={tCurrent("pack.tour.previous")} className="h-8 w-8 text-muted-foreground">
                <ArrowLeft className="h-4 w-4" />
              </Button>
            )}
            <Button
              ref={primaryRef}
              type="button"
              size="sm"
              onClick={next}
              className="h-8 gap-1 px-3 text-xs font-semibold bg-mode-pack hover:bg-mode-pack/90 text-mode-pack-foreground"
            >
              {index === 0
                ? tCurrent("pack.tour.showMe")
                : isLast
                  ? tCurrent("pack.tour.gotIt")
                  : tCurrent("pack.tour.next")}
              {!isLast && <ArrowRight className="h-3.5 w-3.5" />}
            </Button>
          </div>
        </div>
      </div>
    </div>
  )
}
