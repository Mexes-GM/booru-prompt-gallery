"use client"

/**
 * Shared client-side anti-abuse guard for "load another page" actions: a sliding-window burst
 * limiter (with a fixed cooldown once tripped) plus a per-session page cap. Only decision logic
 * and timers: callers own their `size` state and call `canLoadMore()` before requesting a page.
 * Used by use-booru-search and use-pack-seed-search so both enforce the same limits.
 */
import { useCallback, useEffect, useRef, useState } from "react"

const WINDOW_MS = 10_000
const MAX_LOADS_PER_WINDOW = 2
const SCROLL_COOLDOWN_MS = 5_000
export const MAX_SESSION_PAGE_LOADS = 35

export interface UseScrollRateLimiterOptions {
  /** Called once when the session cap is newly reached. */
  onSessionCapReached?: () => void
  /** Called once when the burst limiter newly trips. */
  onScrollLimited?: () => void
}

export interface UseScrollRateLimiterResult {
  /** True while the burst cap is cooling down. */
  scrollLimited: boolean
  /** True once `size` has reached MAX_SESSION_PAGE_LOADS. */
  sessionCapReached: boolean
  /** Checks `size` (SWR page count) against both guards; true means the load may proceed and is recorded in the burst window. */
  canLoadMore: (size: number) => boolean
  /** Ms until the burst window would allow a load (0 now), without recording or refusing anything. */
  msUntilAllowed: () => number
  /** Resets both guards; call when the search/session resets (new tags, provider, filters). */
  reset: () => void
}

export function useScrollRateLimiter(options: UseScrollRateLimiterOptions = {}): UseScrollRateLimiterResult {
  const { onSessionCapReached, onScrollLimited } = options

  const [scrollLimited, setScrollLimited] = useState(false)
  const [sessionCapReached, setSessionCapReached] = useState(false)
  const scrollLimitedRef = useRef(false)
  const loadTimestampsRef = useRef<number[]>([])
  const throttleRetryRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  /** When a tripped cooldown ends. */
  const cooldownUntilRef = useRef(0)

  useEffect(() => {
    return () => {
      if (throttleRetryRef.current) clearTimeout(throttleRetryRef.current)
    }
  }, [])

  const canLoadMore = useCallback((size: number): boolean => {
    if (size >= MAX_SESSION_PAGE_LOADS) {
      setSessionCapReached((prev) => {
        if (!prev) onSessionCapReached?.()
        return true
      })
      return false
    }

    const now = Date.now()
    loadTimestampsRef.current = loadTimestampsRef.current.filter((t) => now - t < WINDOW_MS)

    if (loadTimestampsRef.current.length >= MAX_LOADS_PER_WINDOW) {
      const wasAlreadyLimited = scrollLimitedRef.current
      scrollLimitedRef.current = true
      setScrollLimited(true)
      if (!wasAlreadyLimited) onScrollLimited?.()

      if (throttleRetryRef.current) clearTimeout(throttleRetryRef.current)
      cooldownUntilRef.current = now + SCROLL_COOLDOWN_MS
      throttleRetryRef.current = setTimeout(() => {
        throttleRetryRef.current = null
        scrollLimitedRef.current = false
        setScrollLimited(false)
        loadTimestampsRef.current = []
      }, SCROLL_COOLDOWN_MS)
      return false
    }

    scrollLimitedRef.current = false
    setScrollLimited(false)
    loadTimestampsRef.current.push(now)
    return true
  }, [onSessionCapReached, onScrollLimited])

  const msUntilAllowed = useCallback((): number => {
    const now = Date.now()
    if (scrollLimitedRef.current) return Math.max(0, cooldownUntilRef.current - now)
    const recent = loadTimestampsRef.current.filter((t) => now - t < WINDOW_MS)
    if (recent.length < MAX_LOADS_PER_WINDOW) return 0
    return Math.max(0, Math.min(...recent) + WINDOW_MS - now)
  }, [])

  const reset = useCallback(() => {
    setSessionCapReached(false)
    setScrollLimited(false)
    scrollLimitedRef.current = false
    loadTimestampsRef.current = []
    if (throttleRetryRef.current) {
      clearTimeout(throttleRetryRef.current)
      throttleRetryRef.current = null
    }
  }, [])

  return { scrollLimited, sessionCapReached, canLoadMore, msUntilAllowed, reset }
}
