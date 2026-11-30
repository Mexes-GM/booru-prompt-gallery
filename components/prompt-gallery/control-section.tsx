"use client"

import type React from "react"
import { lazy, Suspense, useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react"
import { ChevronDown, ChevronRight } from "lucide-react"
import { useIsMobile } from "@/hooks/use-mobile"
import { cn } from "@/lib/utils"

const loadDrawer = () => import("@/components/prompt-gallery/control-section-drawer")
const ControlSectionDrawer = lazy(() => loadDrawer().then((m) => ({ default: m.ControlSectionDrawer })))

interface ControlSectionProps {
  title: string
  /** The current state in one line, readable while collapsed. */
  summary: string
  icon: React.ReactNode
  accent?: boolean
  /** The desktop dropdown spans the nearest positioned ancestor (which must
   *  be `relative`) instead of just this header. */
  wide?: boolean
  open: boolean
  onOpenChange: (open: boolean) => void
  children: React.ReactNode
  /** Header hovered, focused or pressed: a chance to fetch the section's code. */
  onIntent?: () => void
  /** A control at the header's right; clicking it doesn't toggle the section. */
  accessory?: React.ReactNode
  "data-tour"?: string
}

/** Layers opened from inside the dropdown (dialogs, selects, menus, popovers)
 *  are portaled to <body>; clicks there must not count as "outside". */
const PORTALED_LAYER_SELECTOR =
  "[role='dialog'], [role='alertdialog'], [role='listbox'], [role='menu'], [data-radix-popper-content-wrapper]"

/**
 * An option group of the control panel. Desktop: a dropdown absolutely
 * positioned in the page flow (not portaled), so it scrolls natively with the
 * page without repositioning jitter. Mobile: a bottom drawer instead.
 */
export function ControlSection({
  title,
  summary,
  icon,
  accent,
  wide,
  open,
  onOpenChange,
  children,
  onIntent,
  accessory,
  "data-tour": dataTour,
}: ControlSectionProps) {
  const isMobile = useIsMobile()
  // The drawer mounts on first open and then stays, so it can animate closed.
  const [drawerMounted, setDrawerMounted] = useState(false)
  if (isMobile && open && !drawerMounted) setDrawerMounted(true)
  const rootRef = useRef<HTMLDivElement>(null)
  const panelRef = useRef<HTMLDivElement | null>(null)
  // Set once the panel renders: code-split content renders it only once loaded.
  const [panelEl, setPanelEl] = useState<HTMLDivElement | null>(null)
  const attachPanel = useCallback((el: HTMLDivElement | null) => {
    panelRef.current = el
    setPanelEl(el)
  }, [])
  const panelId = useId()
  const [placement, setPlacement] = useState<"bottom" | "top">("bottom")

  // Open upward only when the panel fits above in full; fitting neither way it
  // drops down and the page scrolls to show it. Measured on open and resize,
  // never while scrolling, so it doesn't flip under the cursor.
  useLayoutEffect(() => {
    if (!panelEl) return
    const measure = (revealOverflow: boolean) => {
      const panel = panelEl
      const anchor = panel?.offsetParent
      if (!panel || !anchor) return
      const gap = 8
      const rect = anchor.getBoundingClientRect()
      const height = panel.offsetHeight
      const spaceBelow = window.innerHeight - rect.bottom - gap
      const spaceAbove = rect.top - gap
      const fitsBelow = height <= spaceBelow
      setPlacement(fitsBelow || height > spaceAbove ? "bottom" : "top")
      if (revealOverflow && !fitsBelow && height > spaceAbove) {
        // Scroll the panel's bottom into view, but never past the anchor's top.
        const overflow = Math.min(height - spaceBelow + gap, rect.top - gap)
        if (overflow > 0) {
          const smooth = !window.matchMedia("(prefers-reduced-motion: reduce)").matches
          window.scrollBy({ top: overflow, behavior: smooth ? "smooth" : "auto" })
        }
      }
    }
    measure(true)
    const onResize = () => measure(false)
    window.addEventListener("resize", onResize)
    return () => window.removeEventListener("resize", onResize)
  }, [panelEl])

  // Outside pointerdown and Escape close it, unless a layer opened from inside
  // is on screen: that layer handles its own dismissal first.
  useEffect(() => {
    if (!open || isMobile) return
    // Layers inside an inert part of the page (a closed screen kept mounted) aren't open.
    const hasOpenLayer = () =>
      Array.from(document.querySelectorAll(PORTALED_LAYER_SELECTOR)).some((el) => !el.closest("[inert]"))
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Element | null
      if (!target) return
      if (rootRef.current?.contains(target) || panelRef.current?.contains(target)) return
      if (target.closest(PORTALED_LAYER_SELECTOR) || hasOpenLayer()) return
      onOpenChange(false)
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || hasOpenLayer()) return
      onOpenChange(false)
    }
    // Capture phase on window runs before Radix closes a nested dialog, so an
    // Escape meant for that dialog still sees it open.
    document.addEventListener("pointerdown", onPointerDown)
    window.addEventListener("keydown", onKeyDown, true)
    return () => {
      document.removeEventListener("pointerdown", onPointerDown)
      window.removeEventListener("keydown", onKeyDown, true)
    }
  }, [open, isMobile, onOpenChange])

  const handleIntent = () => {
    onIntent?.()
    if (isMobile) void loadDrawer()
  }

  // The whole row toggles the section: the button's ::after covers it, chevron
  // included. An accessory sits above that layer, so its clicks stay its own.
  const header = (
    <div className="relative flex w-full min-h-[60px] items-center gap-3 rounded-xl px-4 py-3 transition-[background-color,transform] duration-150 ease-out has-[[data-section-toggle]:hover]:bg-muted/40 has-[[data-section-toggle]:active]:scale-[0.99] motion-reduce:has-[[data-section-toggle]:active]:scale-100 has-[[data-section-toggle]:focus-visible]:ring-2 has-[[data-section-toggle]:focus-visible]:ring-ring">
      <button
        type="button"
        data-section-toggle
        onClick={() => onOpenChange(!open)}
        onPointerEnter={handleIntent}
        onPointerDown={handleIntent}
        onFocus={handleIntent}
        aria-expanded={isMobile ? undefined : open}
        aria-controls={isMobile ? undefined : panelId}
        aria-haspopup={isMobile ? "dialog" : undefined}
        className="flex min-w-0 flex-1 items-center gap-3 text-left focus-visible:outline-none after:absolute after:inset-0 after:rounded-xl"
      >
        <span
          className={cn(
            "flex h-9 w-9 shrink-0 items-center justify-center rounded-lg [&>svg]:h-[18px] [&>svg]:w-[18px]",
            accent ? "bg-primary/15 text-primary-text" : "bg-muted text-foreground/80"
          )}
        >
          {icon}
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="text-sm font-semibold text-foreground">{title}</span>
          <span className="truncate text-xs text-muted-foreground">{summary}</span>
        </span>
      </button>
      {accessory && <div className="relative z-10 flex min-w-0 shrink-0 items-center">{accessory}</div>}
      {isMobile ? (
        <ChevronRight aria-hidden className="pointer-events-none h-[18px] w-[18px] shrink-0 text-muted-foreground" />
      ) : (
        <ChevronDown
          aria-hidden
          className={cn("pointer-events-none h-[18px] w-[18px] shrink-0 text-muted-foreground transition-transform duration-200", open && "rotate-180")}
        />
      )}
    </div>
  )

  if (isMobile) {
    return (
      <div className="rounded-xl border border-border/60 bg-muted/20" data-tour={dataTour}>
        {header}
        {/* Opens once its code and content have loaded, never empty. */}
        <Suspense fallback={null}>
          {drawerMounted && (
            <ControlSectionDrawer
              title={title}
              summary={summary}
              open={open}
              onOpenChange={onOpenChange}
            >
              {children}
            </ControlSectionDrawer>
          )}
        </Suspense>
      </div>
    )
  }

  return (
    <div
      ref={rootRef}
      className={cn(
        "rounded-xl border bg-muted/20 transition-colors",
        !wide && "relative",
        open ? "border-primary/40 bg-muted/40" : "border-border/60"
      )}
      data-tour={dataTour}
    >
      {header}
      {/* Shown once the content has loaded, never empty. */}
      <Suspense fallback={null}>
        {open && (
          <div
            ref={attachPanel}
            id={panelId}
            role="region"
            aria-label={title}
            data-side={placement}
            style={placement === "bottom" ? { top: "calc(100% + 8px)" } : { bottom: "calc(100% + 8px)" }}
            className={cn(
              // Grows out of the header it hangs from; closing snaps (unmount).
              "absolute inset-x-0 z-40 rounded-xl border bg-popover px-4 pb-3 pt-4 text-popover-foreground shadow-xl animate-in fade-in-0 zoom-in-98 duration-150 ease-out-strong",
              placement === "bottom" ? "origin-top slide-in-from-top-1" : "origin-bottom slide-in-from-bottom-1"
            )}
          >
            {children}
          </div>
        )}
      </Suspense>
    </div>
  )
}
