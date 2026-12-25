import { useEffect, useMemo, useRef } from "react"
import { useUser } from "@/hooks/use-user"
import { storage, STORAGE_KEYS, STORAGE_EVENT_NAME } from "@/lib/storage"
import { createClient } from "@/lib/supabase/client"
import { reportMessage } from "@/lib/error-reporting"

/** When true, suppresses PUSH-to-cloud during the initial PULL. */
let _cloudSyncInProgress = false

/**
 * Keys that must never go through the generic cloud-preferences blob.
 * - SEARCH_TAGS: transient per-session query state.
 * - SAVED_ARTISTS: has its own Supabase table (use-saved-artists.ts); double-syncing resurrects deleted artists.
 * - HISTORY: the generic merge-by-id resurrects items deleted on another device, and it embeds full BooruPost snapshots.
 * - PACK_LEARNING_MODEL: strictly local to this browser (lib/storage.ts).
 * - PACK_SAVED_CURRENT: up to 400,000 characters, which alone would exceed MAX_PREFERENCES_BYTES.
 * - UI_LOCALE: belongs to this browser, like the theme; synced keys are removed on sign-out, which would reset the language.
 * - COMFYUI_*: large workflow JSON and settings tied to the ComfyUI on this machine.
 */
export const EXCLUDED_FROM_CLOUD_SYNC: ReadonlySet<string> = new Set([
  STORAGE_KEYS.SEARCH_TAGS,
  STORAGE_KEYS.SAVED_ARTISTS,
  STORAGE_KEYS.HISTORY,
  STORAGE_KEYS.PACK_LEARNING_MODEL,
  STORAGE_KEYS.PACK_SAVED_CURRENT,
  STORAGE_KEYS.UI_LOCALE,
  STORAGE_KEYS.COMFYUI_WORKFLOWS,
  STORAGE_KEYS.COMFYUI_ACTIVE_WORKFLOW,
  STORAGE_KEYS.COMFYUI_URL,
  STORAGE_KEYS.COMFYUI_ENABLED,
  STORAGE_KEYS.COMFYUI_SETUP_DONE,
  STORAGE_KEYS.COMFYUI_VERSIONS,
  STORAGE_KEYS.COMFYUI_OVERRIDES,
])

export const SYNCED_KEYS: readonly string[] = Object.values(STORAGE_KEYS).filter(
  (key) => !EXCLUDED_FROM_CLOUD_SYNC.has(key)
)

/**
 * Which account the synced keys in this browser belong to, written after every successful PULL
 * (outside STORAGE_KEYS so it never syncs).
 *  - absent      → local values are anonymous: the first sign-in merges them into the account.
 *  - === user.id → local mirrors this account's cloud blob: cloud wins, so a value removed elsewhere stays removed.
 *  - !== user.id → another account's leftovers: discarded, never merged.
 */
const PREFS_OWNER_KEY = "prefs-cloud-owner"

/** Mirrors the CHECK constraint on profiles.preferences, so an oversized write is skipped here instead of failing server-side. */
const MAX_PREFERENCES_BYTES = 128 * 1024

function readOwner(): string | null {
  try {
    return localStorage.getItem(PREFS_OWNER_KEY)
  } catch {
    return null
  }
}

function writeOwner(userId: string | null) {
  try {
    if (userId) localStorage.setItem(PREFS_OWNER_KEY, userId)
    else localStorage.removeItem(PREFS_OWNER_KEY)
  } catch {
    // Storage unavailable — the next PULL just treats local values as unowned.
  }
}

/**
 * Removes every cloud-synced preference from this browser on explicit sign-out, so the next person
 * on a shared device neither sees nor inherits them. The cloud copy comes back on next sign-in.
 */
export function clearCloudSyncedPreferences() {
  _cloudSyncInProgress = true
  try {
    for (const key of SYNCED_KEYS) storage.remove(key)
    writeOwner(null)
  } finally {
    _cloudSyncInProgress = false
  }
}

function isEmptyValue(value: unknown): boolean {
  return value === undefined ||
    (Array.isArray(value) && value.length === 0) ||
    (typeof value === "object" && value !== null && Object.keys(value).length === 0)
}

/** First-sign-in merge of anonymous local values with the cloud: unions arrays/objects so nothing set up before signing in is lost. */
function mergeFirstSync(cloudValue: unknown, localValue: unknown): unknown {
  const isCloudEmpty = isEmptyValue(cloudValue)
  const isLocalEmpty = isEmptyValue(localValue)

  if (!isCloudEmpty && isLocalEmpty) return cloudValue
  if (isCloudEmpty) return localValue
  if (Array.isArray(cloudValue) && Array.isArray(localValue)) {
    if (typeof cloudValue[0] === "string" || typeof localValue[0] === "string") {
      return Array.from(new Set([...cloudValue, ...localValue]))
    }
    const map = new Map()
    for (const item of cloudValue) if (item && item.id) map.set(item.id, item)
    for (const item of localValue) if (item && item.id && !map.has(item.id)) map.set(item.id, item)
    const merged = Array.from(map.values()) as Array<Record<string, unknown>>
    if (merged.length > 0 && typeof merged[0] === "object" && merged[0] !== null && "timestamp" in merged[0]) {
      merged.sort((a, b) => {
        const aTime = typeof a.timestamp === "number" ? a.timestamp : 0
        const bTime = typeof b.timestamp === "number" ? b.timestamp : 0
        return bTime - aTime
      })
    }
    return merged
  }
  if (typeof cloudValue === "object" && cloudValue !== null && typeof localValue === "object" && localValue !== null) {
    return { ...cloudValue, ...localValue }
  }
  return cloudValue
}

function collectLocalPreferences(): Record<string, unknown> {
  const prefs: Record<string, unknown> = {}
  for (const key of SYNCED_KEYS) {
    const val = storage.get<unknown>(key, undefined)
    if (val !== undefined) prefs[key] = val
  }
  return prefs
}

function fitsSizeLimit(prefs: Record<string, unknown>): boolean {
  const bytes = new TextEncoder().encode(JSON.stringify(prefs)).length
  if (bytes <= MAX_PREFERENCES_BYTES) return true
  reportMessage(`Cloud preferences too large to sync (${bytes} bytes)`, {
    level: "warning",
    tags: { context: "use-preferences-sync", action: "size_limit" },
  })
  return false
}

/** Syncs local preferences with Supabase: PULL on login, then PUSH (debounced) on local changes. */
export function usePreferencesSync() {
  const { user } = useUser()
  const supabase = useMemo(() => createClient(), [])
  const hasSyncedRef = useRef(false)

  // PULL
  useEffect(() => {
    if (!user || !supabase) {
      hasSyncedRef.current = false
      return
    }

    // Once per session, to prevent repeated merge loops
    if (hasSyncedRef.current) return

    let isSubscribed = true
    let cloudSyncFlagTimer: ReturnType<typeof setTimeout> | undefined

    async function loadCloudPreferences() {
      if (!supabase) return
      const { data, error } = await supabase
        .from("profiles")
        .select("preferences")
        .eq("id", user!.id)
        .maybeSingle()

      if (!isSubscribed) return

      if (error) {
        console.error("Failed to load cloud preferences:", error.message || error, error.details || "")
        return
      }

      // Marked before applying changes to prevent re-entry
      hasSyncedRef.current = true

      const owner = readOwner()
      const cloudPrefs = (data?.preferences ?? {}) as Record<string, unknown>
      const pendingUpdates: Array<{ key: string; value: unknown }> = []
      const pendingRemovals: string[] = []
      const nextCloud: Record<string, unknown> = {}
      let needsCloudUpdate = false

      for (const key of SYNCED_KEYS) {
        const localValue = storage.get<unknown>(key, undefined)
        const cloudValue = cloudPrefs[key]
        let value: unknown

        if (owner && owner !== user!.id) {
          // Another account's leftovers: never let them reach this account.
          value = cloudValue
          if (value === undefined && localValue !== undefined) pendingRemovals.push(key)
        } else if (owner === user!.id) {
          // Returning device: cloud is authoritative; only keys it has never seen are seeded from local.
          value = cloudValue !== undefined ? cloudValue : localValue
          if (cloudValue === undefined && localValue !== undefined) needsCloudUpdate = true
        } else {
          value = mergeFirstSync(cloudValue, localValue)
          if (value !== undefined && JSON.stringify(value) !== JSON.stringify(cloudValue)) needsCloudUpdate = true
        }

        if (value !== undefined) {
          nextCloud[key] = value
          if (JSON.stringify(localValue) !== JSON.stringify(value)) pendingUpdates.push({ key, value })
        }
      }

      // Batched under the sync flag to prevent event cascades
      if (pendingUpdates.length > 0 || pendingRemovals.length > 0) {
        _cloudSyncInProgress = true
        try {
          for (const { key, value } of pendingUpdates) storage.set(key, value)
          for (const key of pendingRemovals) storage.remove(key)
        } finally {
          // Short delay so queued storage events settle before unblocking
          cloudSyncFlagTimer = setTimeout(() => {
            _cloudSyncInProgress = false
          }, 50)
        }
      }

      writeOwner(user!.id)

      if (needsCloudUpdate && isSubscribed && fitsSizeLimit(nextCloud)) {
        supabase.from("profiles").update({ preferences: nextCloud }).eq("id", user!.id).then()
      }
    }

    loadCloudPreferences()

    return () => {
      isSubscribed = false
      if (cloudSyncFlagTimer) clearTimeout(cloudSyncFlagTimer)
    }
  }, [user, supabase])

  // PUSH
  useEffect(() => {
    if (!user || !supabase) return

    let saveTimer: NodeJS.Timeout
    let isSubscribed = true

    const handleStorageChange = (e: Event) => {
      if (!isSubscribed) return

      if (_cloudSyncInProgress) return

      const customEvent = e as CustomEvent
      const key = customEvent.detail?.key
      if (!SYNCED_KEYS.includes(key)) return

      clearTimeout(saveTimer)
      saveTimer = setTimeout(async () => {
        if (!isSubscribed) return
        // Local values belong to another account until the PULL has run.
        if (readOwner() !== user.id) return

        const currentPrefs = collectLocalPreferences()
        if (!fitsSizeLimit(currentPrefs)) return

        const { error } = await supabase
          .from("profiles")
          .update({ preferences: currentPrefs })
          .eq("id", user.id)

        if (error) {
          console.error("Failed to save preferences to cloud:", error.message || error, error.details || "")
        }
      }, 2000)
    }

    window.addEventListener(STORAGE_EVENT_NAME, handleStorageChange)

    return () => {
      isSubscribed = false
      window.removeEventListener(STORAGE_EVENT_NAME, handleStorageChange)
      clearTimeout(saveTimer)
    }
  }, [user, supabase])
}
