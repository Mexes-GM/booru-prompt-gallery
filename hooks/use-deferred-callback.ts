import { startTransition, useCallback, useEffect, useRef } from "react"

/**
 * Runs an expensive callback (e.g. committing a search filter) in a transition, `delay` ms after
 * the LAST `schedule` call; rapid calls collapse into one with the latest value. A pending call
 * is flushed (not dropped) on unmount.
 */
export function useDeferredCallback<T>(callback: (value: T) => void, delay: number) {
  const callbackRef = useRef(callback)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pendingRef = useRef<{ value: T } | null>(null)

  useEffect(() => {
    callbackRef.current = callback
  })

  const flush = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current)
      timerRef.current = null
    }
    const pending = pendingRef.current
    if (!pending) return
    pendingRef.current = null
    startTransition(() => callbackRef.current(pending.value))
  }, [])

  const schedule = useCallback((value: T) => {
    pendingRef.current = { value }
    if (timerRef.current) clearTimeout(timerRef.current)
    timerRef.current = setTimeout(flush, delay)
  }, [delay, flush])

  useEffect(() => flush, [flush])

  return { schedule, flush }
}
