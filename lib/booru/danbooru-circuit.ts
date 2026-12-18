/**
 * After a direct Danbooru CDN image gets a 403 (the WAF blocks the user's IP), images go
 * through the proxy for 30 minutes, instead of every card trying twice.
 */

const DANBOORU_CB_KEY = "danbooru_direct_blocked"
const DANBOORU_CB_TTL_MS = 30 * 60 * 1000

export function isDanbooruCircuitOpen(): boolean {
  if (typeof window === "undefined") return false
  try {
    const entry = sessionStorage.getItem(DANBOORU_CB_KEY)
    if (!entry) return false
    const { ts } = JSON.parse(entry)
    return Date.now() - ts < DANBOORU_CB_TTL_MS
  } catch {
    return false
  }
}

export function openDanbooruCircuit(): void {
  if (typeof window === "undefined") return
  try {
    sessionStorage.setItem(DANBOORU_CB_KEY, JSON.stringify({ ts: Date.now() }))
  } catch {
    /* storage unavailable */
  }
}
