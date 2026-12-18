"use client"

import { useLayoutEffect } from "react"

/**
 * Locks the page's scroll while `locked`, for a modal layer over a page that stays visible.
 * `overflow: hidden` on the root keeps position and width (the scrollbar gutter is kept, so nothing
 * reflows); unlocking restores the root styles and the scroll position if something moved it.
 * A layout effect, so the page never paints unlocked under an open layer.
 */
export function usePageScrollLock(locked: boolean): void {
  useLayoutEffect(() => {
    if (!locked) return
    const root = document.documentElement
    const top = window.scrollY
    const before = { overflow: root.style.overflow, gutter: root.style.scrollbarGutter, padding: root.style.paddingRight }
    const width = root.clientWidth
    root.style.overflow = "hidden"
    root.style.scrollbarGutter = "stable"
    // Where the browser drops the gutter anyway (custom scrollbars), its width is made up as padding.
    const grown = root.clientWidth - width
    if (grown > 0) root.style.paddingRight = `${grown}px`
    return () => {
      root.style.overflow = before.overflow
      root.style.scrollbarGutter = before.gutter
      root.style.paddingRight = before.padding
      if (Math.abs(window.scrollY - top) > 1) window.scrollTo({ top, behavior: "instant" })
    }
  }, [locked])
}
