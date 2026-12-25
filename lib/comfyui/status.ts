/**
 * One shared answer to "does ComfyUI work right now?" for the settings row,
 * the gallery's ComfyUI chip and the panel. Checks run on demand, never on a
 * timer: a caller asks, and a result younger than `STATUS_MAX_AGE_MS` is
 * reused. A check already running is shared instead of starting another. The
 * ComfyUI client loads with the first check, so pages that never check skip it.
 */
import { useCallback, useEffect, useSyncExternalStore } from "react"
import { tCurrent } from "@/lib/i18n/use-i18n"
import { BRIDGE_MANAGER_NAME, BRIDGE_NAME, MIN_BRIDGE_VERSION } from "./bridge"
import type { Diagnosis } from "./types"

/** How long a result counts as current. */
export const STATUS_MAX_AGE_MS = 30_000
const CHECK_TIMEOUT_MS = 4000

export interface ComfyStatus {
  /** The address the result is for. */
  url: string
  /** Null until the first check for `url` finishes. */
  diagnosis: Diagnosis | null
  /** When `diagnosis` was found (ms), 0 when there is none. */
  checkedAt: number
  checking: boolean
}

type Listener = () => void
type Diagnose = (url: string) => Promise<Diagnosis>

const EMPTY: ComfyStatus = { url: "", diagnosis: null, checkedAt: 0, checking: false }

let status: ComfyStatus = EMPTY
let inFlight: { url: string; promise: Promise<Diagnosis> } | null = null
const listeners = new Set<Listener>()

const defaultDiagnose: Diagnose = async (url) => {
  const { diagnose } = await import("./client")
  return diagnose(url, { minBridgeVersion: MIN_BRIDGE_VERSION, timeoutMs: CHECK_TIMEOUT_MS })
}
let runDiagnose: Diagnose = defaultDiagnose
let now: () => number = () => Date.now()

function set(next: ComfyStatus) {
  status = next
  for (const l of Array.from(listeners)) l()
}

export function subscribeComfyStatus(listener: Listener): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function getComfyStatus(): ComfyStatus {
  return status
}

/**
 * Checks `url` unless a result younger than `maxAgeMs` is already there.
 * Resolves with the result in use.
 */
export function checkComfyStatus(url: string, maxAgeMs: number = STATUS_MAX_AGE_MS): Promise<Diagnosis> {
  if (inFlight && inFlight.url === url) return inFlight.promise
  if (status.url === url && status.diagnosis && now() - status.checkedAt < maxAgeMs) {
    return Promise.resolve(status.diagnosis)
  }
  const keep = status.url === url ? status : { ...EMPTY, url }
  set({ ...keep, checking: true })
  const promise = runDiagnose(url)
    .catch((): Diagnosis => ({ state: "unreachable" }))
    .then((diagnosis) => {
      // A newer check (another address) owns the store now.
      if (inFlight?.promise === promise) {
        inFlight = null
        set({ url, diagnosis, checkedAt: now(), checking: false })
      }
      return diagnosis
    })
  inFlight = { url, promise }
  return promise
}

/** Checks now, whatever the age of the last result. */
export function refreshComfyStatus(url: string): Promise<Diagnosis> {
  return checkComfyStatus(url, 0)
}

/** Stores a result found elsewhere (a failed Send runs its own check). */
export function reportComfyStatus(url: string, diagnosis: Diagnosis): void {
  if (inFlight && inFlight.url === url) inFlight = null
  set({ url, diagnosis, checkedAt: now(), checking: false })
}

/** For tests: swaps the check and the clock, and empties the store. */
export function resetComfyStatusForTests(options: { diagnose?: Diagnose; now?: () => number } = {}): void {
  runDiagnose = options.diagnose ?? defaultDiagnose
  now = options.now ?? (() => Date.now())
  inFlight = null
  status = EMPTY
}

const getServerStatus = () => EMPTY

/**
 * The shared status for `url`. While `active`, it checks on mount and when the
 * tab becomes visible again, both subject to `STATUS_MAX_AGE_MS`.
 */
export function useComfyStatus(url: string, active: boolean) {
  const current = useSyncExternalStore(subscribeComfyStatus, getComfyStatus, getServerStatus)

  useEffect(() => {
    if (!active) return
    void checkComfyStatus(url)
    const onVisible = () => {
      if (document.visibilityState === "visible") void checkComfyStatus(url)
    }
    document.addEventListener("visibilitychange", onVisible)
    return () => document.removeEventListener("visibilitychange", onVisible)
  }, [active, url])

  const refresh = useCallback(() => refreshComfyStatus(url), [url])
  const mine = current.url === url
  return {
    diagnosis: mine ? current.diagnosis : null,
    checking: mine ? current.checking : active,
    refresh,
  }
}

// --- Copy ---------------------------------------------------------------------

export type StatusTone = "ok" | "problem" | "checking"

/** One short line for the row and the chip: what is wrong, and what to do when it fits. */
export function shortStatusLine(d: Diagnosis | null): { tone: StatusTone; text: string } {
  if (!d) return { tone: "checking", text: tCurrent("comfy.status.checking") }
  switch (d.state) {
    case "ok":
      return { tone: "ok", text: tCurrent("comfy.status.connected") }
    case "unsupported-browser":
      return { tone: "problem", text: tCurrent("comfy.status.unsupportedShort") }
    case "invalid-url":
      return { tone: "problem", text: tCurrent("comfy.status.invalidUrlShort") }
    case "local-network-denied":
      return { tone: "problem", text: tCurrent("comfy.status.localDeniedShort") }
    case "unreachable":
      return { tone: "problem", text: tCurrent("comfy.status.unreachableShort") }
    case "bridge-missing":
      return {
        tone: "problem",
        text: tCurrent("comfy.status.bridgeMissingShort", { manager: BRIDGE_MANAGER_NAME }),
      }
    case "bridge-outdated":
    case "bridge-inactive":
      return {
        tone: "problem",
        text: tCurrent("comfy.status.bridgeUpdateShort", { bridge: BRIDGE_NAME }),
      }
  }
}

/** One line per connection state, with what to do about it. */
export function statusCopy(d: Diagnosis): { tone: "ok" | "problem"; text: string } {
  switch (d.state) {
    case "ok":
      return {
        tone: "ok",
        text: d.comfyVersion
          ? tCurrent("comfy.status.connectedVersion", { version: d.comfyVersion })
          : tCurrent("comfy.status.connectedGeneric"),
      }
    case "unsupported-browser":
      return { tone: "problem", text: tCurrent("comfy.status.unsupportedLong") }
    case "invalid-url":
      return { tone: "problem", text: tCurrent("comfy.status.invalidUrlLong") }
    case "local-network-denied":
      return {
        tone: "problem",
        text: tCurrent("comfy.status.localDeniedLong"),
      }
    case "unreachable":
      return {
        tone: "problem",
        text: d.localNetworkPrompt
          ? tCurrent("comfy.status.unreachablePromptLong")
          : tCurrent("comfy.status.unreachableLong"),
      }
    case "bridge-missing":
      return {
        tone: "problem",
        text: tCurrent("comfy.status.bridgeMissingLong", {
          step: tCurrent("comfy.bridge.installStep", { manager: BRIDGE_MANAGER_NAME }),
        }),
      }
    case "bridge-outdated":
      return {
        tone: "problem",
        text: tCurrent("comfy.status.bridgeOutdatedLong", { bridge: BRIDGE_NAME, version: d.version }),
      }
    case "bridge-inactive":
      return {
        tone: "problem",
        text: tCurrent("comfy.status.bridgeInactiveLong", { bridge: BRIDGE_NAME }),
      }
  }
}
