"use client"

import { useCallback, useEffect, useRef, useState } from "react"

/**
 * "Copied" flag with a timed reset. `trigger()` sets it and restarts the timer (rapid re-copies
 * don't stack resets); `reset()` clears it and the timer immediately. The timer is cleared on unmount.
 */
export function useCopyFeedback(duration = 2000): [boolean, () => void, () => void] {
  const [isCopied, setIsCopied] = useState(false)
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const trigger = useCallback(() => {
    setIsCopied(true)
    if (timeoutRef.current) clearTimeout(timeoutRef.current)
    timeoutRef.current = setTimeout(() => {
      timeoutRef.current = null
      setIsCopied(false)
    }, duration)
  }, [duration])

  const reset = useCallback(() => {
    if (timeoutRef.current) {
      clearTimeout(timeoutRef.current)
      timeoutRef.current = null
    }
    setIsCopied(false)
  }, [])

  useEffect(() => {
    return () => {
      if (timeoutRef.current) clearTimeout(timeoutRef.current)
    }
  }, [])

  return [isCopied, trigger, reset]
}
