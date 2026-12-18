// Version skew: after a deploy (or a Vercel/Netlify failover, a different build) a tab
// opened on the old build gets 404s for lazy chunks. Only a full reload picks up the new
// manifest.

const RELOAD_KEY = "chunk_reload_at"
// Still failing right after a reload means the chunk is really broken: show the error.
const RELOAD_COOLDOWN_MS = 30_000

export function isChunkLoadError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false
  const { name, message } = error as { name?: unknown; message?: unknown }
  if (name === "ChunkLoadError") return true
  if (typeof message !== "string") return false
  return (
    message.includes("Failed to load chunk") ||
    /Loading (CSS )?chunk [\w-]+ failed/.test(message) ||
    message.includes("Failed to fetch dynamically imported module") ||
    message.includes("error loading dynamically imported module") ||
    message.includes("Importing a module script failed")
  )
}

/** True when it reloaded; false within the cooldown (handle the error normally). */
export function reloadForChunkError(): boolean {
  if (typeof window === "undefined") return false
  try {
    const last = Number(sessionStorage.getItem(RELOAD_KEY) ?? 0)
    if (Date.now() - last < RELOAD_COOLDOWN_MS) return false
    sessionStorage.setItem(RELOAD_KEY, String(Date.now()))
  } catch {
    // sessionStorage unavailable: without a guard we could loop, so don't reload.
    return false
  }
  window.location.reload()
  return true
}
