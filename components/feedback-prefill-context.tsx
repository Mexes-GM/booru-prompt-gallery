"use client"

// Module-level store (like hooks/use-toast.ts) so any code, not just render, can open the
// FeedbackDialog pre-filled without a Context provider.
import * as React from "react"

interface PrefilledFeedback {
  type: "bug" | "feature" | "general"
  content: string
  /** Extra metadata merged into the feedback submission's `metadata` field. */
  metadata?: Record<string, unknown>
}

interface State {
  request: PrefilledFeedback | null
  /** Changes on every request, so the same content requested twice still reacts. */
  requestId: number
}

let memoryState: State = { request: null, requestId: 0 }
const listeners: Array<(state: State) => void> = []

function dispatch(state: State) {
  memoryState = state
  listeners.forEach((listener) => listener(memoryState))
}

export function openPrefilledFeedback(request: PrefilledFeedback): void {
  dispatch({ request, requestId: memoryState.requestId + 1 })
}

export function clearPrefilledFeedback(): void {
  dispatch({ request: null, requestId: memoryState.requestId })
}

export function useFeedbackPrefill(): State {
  const [state, setState] = React.useState<State>(memoryState)

  React.useEffect(() => {
    listeners.push(setState)
    return () => {
      const index = listeners.indexOf(setState)
      if (index > -1) listeners.splice(index, 1)
    }
  }, [])

  return state
}
