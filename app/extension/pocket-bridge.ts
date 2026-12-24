"use client"

import { useEffect, useRef } from "react"
import type { Locale } from "@/lib/i18n"

// The host's origin is browser-dependent (chrome-extension://<id> or moz-extension://<id>), so we
// post with "*" and rely on the parent checking event.source + event.origin. Incoming messages are
// trusted only from window.parent with one of those schemes or a known web host.
const TARGET_ORIGIN = "*"
const ALLOWED_ORIGINS = ["https://tensor.art", "https://seaart.ai"]

export function isTrustedParentMessage(event: MessageEvent): boolean {
  if (event.source !== window.parent) return false
  if (typeof event.origin !== "string") return false
  return (
    event.origin.startsWith("chrome-extension://") ||
    event.origin.startsWith("moz-extension://") ||
    ALLOWED_ORIGINS.includes(event.origin)
  )
}

export function isEmbedded(): boolean {
  try {
    return typeof window !== "undefined" && window.parent !== window
  } catch {
    return true
  }
}

export type QueueAction =
  | { action: "target"; targetKind?: "prompt" | "generate" | "queue" | "width" | "height" }
  | { action: "clear" | "pause" | "resume" | "export_job_ledger" | "requeue_lost_jobs" | "clear_batch_report" }
  | { action: "set_auto_download" | "set_character_subfolders" | "set_background_generation"; value: boolean }
  | { action: "capture_busy_signal"; step: "idle" | "busy" }
  | { action: "set_concurrency_limit"; value: number; unlimited?: boolean }

export type PocketToHostMessage =
  | { type: "INJECT_PROMPT"; prompt: string; width?: number; height?: number; character?: string }
  | ({ type: "QUEUE_ACTION" } & QueueAction)
  | { type: "REQUEST_QUEUE_STATUS" }
  | { type: "REQUEST_SITE_PROFILE_STATUS" }
  | { type: "THEME_CHANGE"; theme: "dark" | "light" }
  | { type: "LOCALE_CHANGE"; locale: Locale }
  | { type: "POCKET_READY" }

export function postToParent(message: PocketToHostMessage): void {
  if (!isEmbedded()) return
  try {
    window.parent.postMessage(message, TARGET_ORIGIN)
  } catch {
    /* parent unavailable */
  }
}

export function sendQueueAction(action: QueueAction): void {
  postToParent({ type: "QUEUE_ACTION", ...action } as PocketToHostMessage)
}

/** Subscribes to trusted host messages of `type`; the handler lives in a ref so inline functions don't resubscribe. */
export function useHostMessage<T = Record<string, unknown>>(
  type: string,
  handler: (data: T & { type: string }) => void
): void {
  const handlerRef = useRef(handler)
  useEffect(() => {
    handlerRef.current = handler
  })
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (!isTrustedParentMessage(event)) return
      if (!event.data || event.data.type !== type) return
      handlerRef.current(event.data)
    }
    window.addEventListener("message", onMessage)
    return () => window.removeEventListener("message", onMessage)
  }, [type])
}
