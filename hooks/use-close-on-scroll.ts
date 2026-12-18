"use client"

import { useEffect, useRef } from "react"

/** Page movement (px) tolerated before closing, so layout shifts or momentum right after opening don't count. */
const SCROLL_TOLERANCE = 8

/**
 * Closes a non-modal floating layer when the page scrolls while it is open. Radix repositions
 * fixed layers from JS a frame behind the native scroll, so they jitter against their trigger.
 * Skip it (`enabled = false`) for triggers that don't move with the page, e.g. in a sticky footer.
 */
export function useCloseOnScroll(open: boolean, close: () => void, enabled = true) {
  const closeRef = useRef(close)
  closeRef.current = close

  useEffect(() => {
    if (!open || !enabled) return
    const startX = window.scrollX
    const startY = window.scrollY

    const onScroll = () => {
      if (Math.abs(window.scrollY - startY) > SCROLL_TOLERANCE || Math.abs(window.scrollX - startX) > SCROLL_TOLERANCE) {
        closeRef.current()
      }
    }

    // Window only: scrolling inside the layer or other scroll regions never fires on window.
    window.addEventListener("scroll", onScroll, { passive: true })
    return () => window.removeEventListener("scroll", onScroll)
  }, [open, enabled])
}
