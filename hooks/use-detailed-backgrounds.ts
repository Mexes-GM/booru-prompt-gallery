import { useEffect, useState } from "react"

export type DetailedBackgroundsList = string[][]

/** Stable empty value so `list` keeps referential identity until data lands. */
const EMPTY: DetailedBackgroundsList = []

/** Retry budget for a failed load, including the first attempt. */
const MAX_LOAD_ATTEMPTS = 3
/** Base delay between retries; doubles per attempt. */
const RETRY_BASE_DELAY_MS = 1000

/**
 * In-flight / resolved load, shared process-wide: the dataset is immutable, and caching the
 * promise (not a per-hook ref) collapses concurrent and StrictMode-repeated mounts onto one fetch.
 * Cleared on failure so a later attempt retries instead of replaying the rejection.
 */
let pendingLoad: Promise<DetailedBackgroundsList> | null = null

/**
 * Maps the raw JSON to the scenery axis only: Detailed Random replaces the post's background, so
 * other axes would fight its own tags. Exported for tests (a resolved load is sticky).
 */
export function toSceneryList(data: unknown): DetailedBackgroundsList {
  if (!Array.isArray(data)) throw new Error("Invalid detailed-backgrounds.json format")
  return data.map((item) => {
    const scenery = (item as { scenery?: unknown } | null)?.scenery
    return Array.isArray(scenery) ? (scenery as string[]) : []
  })
}

/** Starts (or joins) the shared load. Exported for tests: concurrent calls share one request, a failure leaves the cache clear. */
export function loadDetailedBackgrounds(): Promise<DetailedBackgroundsList> {
  if (!pendingLoad) {
    pendingLoad = fetch("/detailed-backgrounds.json")
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status} fetching detailed-backgrounds.json`)
        return res.json()
      })
      .then(toSceneryList)
      .catch((err) => {
        pendingLoad = null
        throw err
      })
  }
  return pendingLoad
}

/**
 * Loads the `/detailed-backgrounds.json` scenery dataset once `enabled` (Detailed Random mode).
 * An empty list makes Detailed Random silently behave like "Remove All", so every failure must
 * end in data or a retry. No AbortController: aborting on unmount (StrictMode remount) cancelled
 * the only attempt and nothing retried. Dedupe is the module-level promise; retries are driven
 * by `attempt` state so a network failure re-runs the effect.
 */
export function useDetailedBackgrounds(enabled: boolean): DetailedBackgroundsList {
  const [list, setList] = useState<DetailedBackgroundsList>(EMPTY)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    if (!enabled) return

    let active = true
    let retryTimer: ReturnType<typeof setTimeout> | undefined

    loadDetailedBackgrounds()
      .then((data) => {
        if (active) setList(data)
      })
      .catch((err) => {
        if (!active) return
        console.error("Failed to load detailed backgrounds:", err)
        if (attempt < MAX_LOAD_ATTEMPTS - 1) {
          retryTimer = setTimeout(
            () => setAttempt((prev) => prev + 1),
            RETRY_BASE_DELAY_MS * 2 ** attempt,
          )
        }
      })

    return () => {
      active = false
      if (retryTimer) clearTimeout(retryTimer)
    }
  }, [enabled, attempt])

  return list
}
