import { useState, useEffect, useCallback, useRef, type Dispatch, type SetStateAction } from "react"
import { useUser } from "@/hooks/use-user"
import { createClient } from "@/lib/supabase/client"
import { favKey } from "@/lib/favorites-logic"
import { fetchAllPages } from "@/lib/supabase/fetch-all-pages"
import { reportError, reportMessage } from "@/lib/error-reporting"

export interface FavoriteFolder {
  id: string
  name: string
  icon?: string | null
}

interface DbFavoriteRow {
  provider: string
  post_id: number
  folder_ids: string[]
}

interface LocalStorageV2 {
  folders: FavoriteFolder[]
  favorites: Record<string, string | null>
}

interface LocalStorageV3 {
  folders: FavoriteFolder[]
  favorites: Record<string, string[]>
}

export interface UseFavoritesCoreReturn {
  favorites: Set<string>
  folderMap: Record<string, string[]>
  folders: FavoriteFolder[]
  loaded: boolean
  error: string | null
  syncFavorites: () => Promise<void>
  setFavorites: Dispatch<SetStateAction<Set<string>>>
  setFolderMap: Dispatch<SetStateAction<Record<string, string[]>>>
  setFolders: Dispatch<SetStateAction<FavoriteFolder[]>>
  notifyLocalMutation: () => void
}

const LS_V3 = "booruFavoritesV3"
const LS_V2 = "booruFavoritesV2"
const LS_LEGACY = "globalBooruFavorites"

const reportWarning = (e: unknown, action: string) =>
  reportError(e, { level: "warning", tags: { context: "use-favorites-core", action } })

const reportWarningMessage = (message: string, action: string) =>
  reportMessage(message, { level: "warning", tags: { context: "use-favorites-core", action } })

/**
 * Reads the stored anonymous favorites (V3, else V2 upgraded to V3 shape).
 * `keys` keeps insertion order separately from `map`, whose numeric-looking
 * legacy keys would otherwise be reordered. `legacy` is the pre-folders key
 * list (undefined when absent, [] when not an array); callers merge it.
 */
function readStoredFavorites() {
  const savedV3 = localStorage.getItem(LS_V3)
  const savedV2 = localStorage.getItem(LS_V2)
  const savedLegacy = localStorage.getItem(LS_LEGACY)

  let folders: FavoriteFolder[] = []
  const keys = new Set<string>()
  const map: Record<string, string[]> = {}

  if (savedV3) {
    const parsed: LocalStorageV3 = JSON.parse(savedV3)
    if (parsed.folders) folders = parsed.folders
    if (parsed.favorites) {
      for (const [key, folderIds] of Object.entries(parsed.favorites)) {
        keys.add(key)
        map[key] = folderIds
      }
    }
  } else if (savedV2) {
    const parsed: LocalStorageV2 = JSON.parse(savedV2)
    if (parsed.folders) folders = parsed.folders
    if (parsed.favorites) {
      for (const [key, folderId] of Object.entries(parsed.favorites)) {
        keys.add(key)
        map[key] = folderId ? [folderId] : []
      }
    }
  }

  let legacy: string[] | undefined
  if (savedLegacy) {
    const arr = JSON.parse(savedLegacy)
    legacy = Array.isArray(arr) ? arr : []
  }

  return { folders, keys, map, fromV2: !savedV3 && !!savedV2, legacy }
}

function rowsToState(rows: DbFavoriteRow[] | null) {
  const favorites = new Set<string>()
  const folderMap: Record<string, string[]> = {}
  rows?.forEach((item) => {
    const key = favKey(item.provider, item.post_id)
    favorites.add(key)
    folderMap[key] = item.folder_ids || []
  })
  return { favorites, folderMap }
}

export function useFavoritesCore(): UseFavoritesCoreReturn {
  const [favorites, setFavorites] = useState<Set<string>>(new Set())
  const [folderMap, setFolderMap] = useState<Record<string, string[]>>({})
  const [folders, setFolders] = useState<FavoriteFolder[]>([])
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const syncVersionRef = useRef(0)
  // Detect local toggles that race the initial load, so the DB snapshot does
  // not silently revert a mutation that was in flight while the load ran.
  const loadingRef = useRef(false)
  const mutationDuringLoadRef = useRef(false)

  const { user, loading: userLoading } = useUser()
  const supabase = createClient()

  const notifyLocalMutation = useCallback(() => {
    if (loadingRef.current) mutationDuringLoadRef.current = true
  }, [])

  // Load favorites from Supabase (authenticated) or localStorage (anonymous)
  useEffect(() => {
    if (userLoading) return

    let cancelled = false

    const applyLoaded = (
      newFolders: FavoriteFolder[],
      newSet: Set<string>,
      newMap: Record<string, string[]>,
    ) => {
      setFolders(newFolders)
      setFavorites(newSet)
      setFolderMap(newMap)
      setLoaded(true)
    }

    async function loadFavorites() {
      setError(null)
      loadingRef.current = true
      mutationDuringLoadRef.current = false

      if (user && supabase) {
        // One-shot migration: localStorage → Supabase
        const isMigrated = user.user_metadata?.favorites_migrated === 'v2'

        const migrateFromLocalStorage = async () => {
          if (typeof window === "undefined") return

          try {
            const { folders: localFolders, map: favMap, legacy } = readStoredFavorites()
            legacy?.forEach((k) => {
              if (!favMap[k]) favMap[k] = []
            })

            if (Object.keys(favMap).length === 0 && localFolders.length === 0) return

            if (!user) return // narrow user for the upserts below

            // Migrate folders first, mapping local ids → Supabase UUIDs
            const folderIdMap: Record<string, string> = {}
            for (const folder of localFolders) {
              if (cancelled) return
              try {
                const { data, error: folderErr } = await supabase
                  .from("favorite_folders")
                  .upsert(
                    { user_id: user.id, name: folder.name, icon: folder.icon || null },
                    { onConflict: "user_id,name" }
                  )
                  .select("id")
                  .single()

                if (!folderErr && data) {
                  folderIdMap[folder.id] = data.id
                }
              } catch (e) {
                reportWarning(e, "migrate_folder")
              }
            }

            const rows: { user_id: string; provider: string; post_id: number; folder_ids: string[] }[] = []

            for (const [key, localFolderIds] of Object.entries(favMap)) {
              const [provider, postIdStr] = key.split(":")
              const postId = parseInt(postIdStr, 10)
              if (!provider || isNaN(postId)) continue

              rows.push({
                user_id: user.id,
                provider,
                post_id: postId,
                folder_ids: localFolderIds
                  .map(localId => folderIdMap[localId])
                  .filter((id): id is string => !!id),
              })
            }

            if (rows.length === 0) return

            const { error: insertErr } = await supabase
              .from("favorites")
              .upsert(rows, { onConflict: "user_id,provider,post_id" })

            if (insertErr) {
              reportWarningMessage(`Migration insert failed: ${insertErr.message}`, "migrate_insert")
            } else {
              // Remove the local copies so a later logout can't resurrect
              // stale anonymous favorites.
              try {
                localStorage.removeItem(LS_V3)
                localStorage.removeItem(LS_V2)
                localStorage.removeItem(LS_LEGACY)
              } catch (e) {
                reportWarning(e, "migrate_cleanup_localstorage")
              }
            }
          } catch (e) {
            reportWarning(e, "migrate_localstorage")
          }
        }

        const setMigratedFlag = async (failMessage: string, action: string) => {
          try {
            const { error: updateErr } = await supabase.auth.updateUser({
              data: { favorites_migrated: 'v2' }
            })
            if (updateErr) reportWarningMessage(`${failMessage}: ${updateErr.message}`, action)
          } catch (updateEx) {
            reportWarning(updateEx, action)
          }
        }

        if (!isMigrated) {
          try {
            const { count, error: countErr } = await supabase
              .from("favorites")
              .select("*", { count: "exact", head: true })
              .eq("user_id", user.id)

            if (cancelled) return

            if (!countErr) {
              if ((count ?? 0) > 0) {
                await setMigratedFlag("Failed to set favorites_migrated flag", "set_migration_flag")
              } else {
                await migrateFromLocalStorage()
                // Best-effort: the count>0 check prevents re-migrating next login
                await setMigratedFlag(
                  "Failed to set favorites_migrated flag after migration",
                  "set_migration_flag_post_migrate",
                )
              }
            }
          } catch (countEx) {
            reportWarning(countEx, "check_migration_count")
          }
        }

        try {
          const [
            { data: dbFolders, error: foldersErr },
            { data: dbFavorites, error: favsErr },
          ] = await Promise.all([
            fetchAllPages<FavoriteFolder>((from, to) =>
              supabase
                .from("favorite_folders")
                .select("id, name, icon")
                .eq("user_id", user.id)
                .order("created_at", { ascending: true })
                .order("id", { ascending: true })
                .range(from, to)
            ),
            fetchAllPages<DbFavoriteRow>((from, to) =>
              supabase
                .from("favorites")
                .select("provider, post_id, folder_ids")
                .eq("user_id", user.id)
                .order("position", { ascending: true, nullsLast: true })
                .order("provider", { ascending: true })
                .order("post_id", { ascending: true })
                .range(from, to)
            ),
          ])

          if (cancelled) return

          if (foldersErr || favsErr) {
            setError(foldersErr?.message || favsErr?.message || "Failed to load favorites")
          }

          const state = rowsToState(dbFavorites)
          applyLoaded(dbFolders || [], state.favorites, state.folderMap)

          // A local toggle during the load may have been reverted by this
          // snapshot; it also persisted to the DB, so re-sync from there.
          loadingRef.current = false
          if (mutationDuringLoadRef.current) {
            mutationDuringLoadRef.current = false
            syncFavorites()
          }
        } catch (e) {
          if (!cancelled) {
            setError(e instanceof Error ? e.message : "Failed to load favorites")
            setLoaded(true)
          }
          loadingRef.current = false
        }
      } else {
        if (typeof window === "undefined") return

        try {
          const { folders: newFolders, keys: newSet, map: newMap, fromV2, legacy } = readStoredFavorites()
          let shouldSave = fromV2

          if (legacy) {
            legacy.forEach((k) => {
              if (!newSet.has(k)) {
                newSet.add(k)
                newMap[k] = []
                shouldSave = true
              }
            })
            if (shouldSave) localStorage.removeItem(LS_LEGACY)
          }

          if (cancelled) return

          applyLoaded(newFolders, newSet, newMap)
          loadingRef.current = false

          if (shouldSave) {
            localStorage.setItem(LS_V3, JSON.stringify({ folders: newFolders, favorites: newMap }))
            localStorage.removeItem(LS_V2)
          }
        } catch (e) {
          if (!cancelled) {
            setError(e instanceof Error ? e.message : "Failed to load local favorites")
            setLoaded(true)
          }
          loadingRef.current = false
        }
      }
    }

    loadFavorites()

    return () => {
      cancelled = true
    }
  }, [user?.id, userLoading, supabase])

  // Manual sync from Supabase (authenticated users only)
  const syncFavorites = useCallback(async () => {
    if (!user || !supabase || userLoading) return

    const version = ++syncVersionRef.current

    setError(null)

    try {
      const { data: dbFolders, error: foldersErr } = await supabase
        .from("favorite_folders")
        .select("id, name, icon")
        .order("created_at", { ascending: true })
        .limit(10000)

      const { data: dbFavorites, error: favsErr } = await supabase
        .from("favorites")
        .select("provider, post_id, folder_ids")
        .order("position", { ascending: true, nullsLast: true })
        .order("post_id", { ascending: true })
        .limit(10000)

      if (syncVersionRef.current !== version) return

      if (foldersErr || favsErr) {
        setError(foldersErr?.message || favsErr?.message || "Sync failed")
      }

      const state = rowsToState(dbFavorites)
      setFolders(dbFolders || [])
      setFavorites(state.favorites)
      setFolderMap(state.folderMap)
      setLoaded(true)
    } catch (e) {
      if (syncVersionRef.current !== version) return
      setError(e instanceof Error ? e.message : "Sync failed")
      setLoaded(true)
    }
  }, [user?.id, userLoading, supabase])

  return {
    favorites,
    folderMap,
    folders,
    loaded,
    error,
    syncFavorites,
    setFavorites,
    setFolderMap,
    setFolders,
    notifyLocalMutation,
  }
}
