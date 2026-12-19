/**
 * ComfyUI's `/object_info` (a few MB) cached per address for the page, so the
 * quick bar and the checks before sending ask for it once. A failed fetch is
 * not cached; `refresh` asks again (after installing a model, say).
 */
import { useEffect, useState } from "react"
import { createComfyClient } from "./client"
import type { ObjectInfo } from "./types"

const MAX_AGE_MS = 5 * 60_000
const cache = new Map<string, { at: number; info: Promise<ObjectInfo> }>()

export function loadObjectInfo(url: string, opts: { fresh?: boolean } = {}): Promise<ObjectInfo> {
  const hit = cache.get(url)
  if (hit && !opts.fresh && Date.now() - hit.at < MAX_AGE_MS) return hit.info
  const info = createComfyClient(url, { timeoutMs: 15000 }).objectInfo()
  cache.set(url, { at: Date.now(), info })
  info.catch(() => {
    if (cache.get(url)?.info === info) cache.delete(url)
  })
  return info
}

/** The node list while `active`, or null until it arrives (or when ComfyUI doesn't answer). */
export function useObjectInfoCached(url: string, active: boolean): { info: ObjectInfo | null; refresh: () => void } {
  const [state, setState] = useState<{ url: string; info: ObjectInfo } | null>(null)
  const [ticket, setTicket] = useState(0)
  useEffect(() => {
    if (!active) return
    let cancelled = false
    loadObjectInfo(url, { fresh: ticket > 0 }).then(
      (info) => {
        if (!cancelled) setState({ url, info })
      },
      () => {},
    )
    return () => {
      cancelled = true
    }
  }, [active, url, ticket])
  return { info: state?.url === url ? state.info : null, refresh: () => setTicket((t) => t + 1) }
}
