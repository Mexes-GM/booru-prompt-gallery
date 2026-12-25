"use client"

import { useCallback, useRef, useState } from "react"
import { getSuggestions, type TagSuggestion } from "@/app/actions/admin"
import { tCurrent } from "@/lib/i18n/use-i18n"

/** How many pending suggestions to pull per page from the server. */
const PAGE_SIZE = 100

/**
 * Queue of pending `tag_suggestions` rows for the Quick Review modal (same shape as
 * `useQuickTeachQueue`). Always re-fetches page 1 of the pending filter: each decision removes a
 * row and shifts the rest up, so offset paging would skip rows. Seen ids are filtered via `seenIdsRef`.
 */
export function useQuickReviewQueue() {
  const [queue, setQueue] = useState<TagSuggestion[]>([])
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [totalPending, setTotalPending] = useState<number | null>(null)

  const exhaustedRef = useRef(false)
  const seenIdsRef = useRef<Set<string>>(new Set())

  const refill = useCallback(async () => {
    setIsLoading(true)
    setError(null)
    try {
      const { data, pendingCount } = await getSuggestions(1, PAGE_SIZE, { status: "pending" })
      setTotalPending(pendingCount)

      const fresh = data.filter(s => !seenIdsRef.current.has(s.id))
      fresh.forEach(s => seenIdsRef.current.add(s.id))

      // Exhausted = no pending rows left, not merely no new rows in this page (more may sit further back).
      exhaustedRef.current = pendingCount === 0

      if (fresh.length > 0) {
        setQueue(prev => [...prev, ...fresh])
      }
      return fresh.length
    } catch (err) {
      console.error("[useQuickReviewQueue] refill failed:", err)
      setError(tCurrent("review.loadPendingFailed"))
      return 0
    } finally {
      setIsLoading(false)
    }
  }, [])

  const dequeue = useCallback(() => {
    setQueue(prev => prev.slice(1))
  }, [])

  /** Puts a suggestion back at the front of the queue (used by Undo). */
  const requeueFront = useCallback((suggestion: TagSuggestion) => {
    setQueue(prev => [suggestion, ...prev])
  }, [])

  const reset = useCallback(() => {
    exhaustedRef.current = false
    seenIdsRef.current = new Set()
    setQueue([])
    setError(null)
    setTotalPending(null)
  }, [])

  return {
    queue,
    current: queue[0] ?? null,
    remainingInBuffer: queue.length,
    totalPending,
    isLoading,
    error,
    isExhausted: exhaustedRef.current,
    refill,
    dequeue,
    requeueFront,
    reset,
  }
}
