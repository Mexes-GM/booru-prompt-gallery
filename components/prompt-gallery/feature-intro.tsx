"use client"

import { useEffect, useState } from "react"
import dynamic from "next/dynamic"
import { safeTrack } from "@/lib/analytics"
import { FEATURE_VIDEOS, type FeatureVideoId } from "@/lib/feature-intro-videos"
import { MAIN_TOUR_STORAGE_KEY, isFeatureIntroPreview, isOverlayOpen } from "@/lib/onboarding"

const loadDialog = () => import("@/components/prompt-gallery/feature-intro-dialog")
const FeatureIntroDialog = dynamic(() => loadDialog().then((m) => m.FeatureIntroDialog), { ssr: false, loading: () => null })

/** The release this dialog presents; it also shows on the next minor, so a
 *  quick follow-up release doesn't hide it. */
export const FEATURE_INTRO_RELEASE = "10.9"
const FEATURE_INTRO_EXTRA_MINORS = 1
/** The poster the dialog opens on, fetched while it waits. */
const FEATURE_INTRO_POSTER = FEATURE_VIDEOS[0].poster

const SEEN_KEY = "feature_intro_seen"

/** After page load, so the dialog never competes with the first paint. */
const START_DELAY_MS = 500
/** Only open after this long without input: never mid-action. */
const QUIET_MS = 1000
const CHECK_EVERY_MS = 250
/** No chance to open this long after the gallery mounted: try again on the next visit. */
const GIVE_UP_MS = 5 * 60 * 1000

/** Another dialog, menu, popover or tour on screen, or the user is typing. */
function isBusy(): boolean {
  if (isOverlayOpen()) return true
  const el = document.activeElement
  return el instanceof HTMLElement && (el.isContentEditable || el.matches("input, textarea, select"))
}

/** "10.10.2" is within reach of release "10.9"; "10.11.0" is not. */
function isIntroVersion(version: string): boolean {
  const [major, minor] = version.split(".").map(Number)
  const [relMajor, relMinor] = FEATURE_INTRO_RELEASE.split(".").map(Number)
  return major === relMajor && minor >= relMinor && minor <= relMinor + FEATURE_INTRO_EXTRA_MINORS
}

function shouldOffer(version: string): boolean {
  // The browser extension embeds the site in a frame; it has its own onboarding.
  if (window.self !== window.top) return false
  if (!isIntroVersion(version)) return false
  try {
    if (localStorage.getItem(SEEN_KEY) === FEATURE_INTRO_RELEASE) return false
    // First visit: the welcome tour runs instead, and this waits for the next visit.
    return localStorage.getItem(MAIN_TOUR_STORAGE_KEY) === "1"
  } catch {
    // Storage blocked: the dismissal couldn't be remembered, so never show it.
    return false
  }
}

function markSeen() {
  try {
    localStorage.setItem(SEEN_KEY, FEATURE_INTRO_RELEASE)
  } catch {}
}

/** Opens the "what's new" dialog once per browser after page load, waiting
 *  for a pause in input; marked as seen the moment it opens. */
export function FeatureIntro({ version, onTry }: { version: string; onTry: (video: FeatureVideoId) => void }) {
  const [open, setOpen] = useState<boolean | null>(null)

  useEffect(() => {
    // Dev-only /?feature-intro: right away, unchecked, not marked as seen.
    if (isFeatureIntroPreview()) {
      const timer = setTimeout(() => setOpen(true), 0)
      return () => clearTimeout(timer)
    }
    if (!shouldOffer(version)) return

    // Opening without waiting for input means its poster can be that visit's LCP.
    const mountedAt = performance.now()
    let loadedAt = document.readyState === "complete" ? mountedAt : Infinity
    let lastInput = -Infinity
    let warmed = false
    const onInput = () => {
      lastInput = performance.now()
    }
    const listeners = new AbortController()
    for (const name of ["pointerdown", "keydown", "wheel", "touchstart", "scroll"]) {
      window.addEventListener(name, onInput, { capture: true, passive: true, signal: listeners.signal })
    }
    if (loadedAt === Infinity) {
      window.addEventListener("load", () => { loadedAt = performance.now() }, { once: true, signal: listeners.signal })
    }

    const check = setInterval(() => {
      const now = performance.now()
      if (now - mountedAt > GIVE_UP_MS) return stop()
      if (loadedAt === Infinity) return
      if (!warmed) {
        // Fetched during the delay, so it opens without a blank frame.
        warmed = true
        loadDialog().catch(() => {})
        new Image().src = FEATURE_INTRO_POSTER
      }
      if (now - loadedAt < START_DELAY_MS) return
      if (document.visibilityState !== "visible" || now - lastInput < QUIET_MS || isBusy()) return
      stop()
      markSeen()
      setOpen(true)
      safeTrack("feature_intro_shown", { release: FEATURE_INTRO_RELEASE })
    }, CHECK_EVERY_MS)

    const stop = () => {
      clearInterval(check)
      listeners.abort()
    }
    return stop
  }, [version])

  // null until it first opens; it then stays mounted so the close animation can play.
  if (open === null) return null
  return <FeatureIntroDialog open={open} onOpenChange={setOpen} onTry={onTry} />
}
