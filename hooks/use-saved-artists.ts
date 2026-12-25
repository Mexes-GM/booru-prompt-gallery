import { createContext, createElement, useCallback, useContext, useEffect, useState, type ReactNode } from "react"
import { createClient } from "@/lib/supabase/client"
import { fetchAllPages } from "@/lib/supabase/fetch-all-pages"
import { useUser } from "@/hooks/use-user"
import { userPreferences, type SavedArtist } from "@/lib/storage"
import { toast } from "@/hooks/use-toast"
import { toastError } from "@/lib/toast-error"
import { canonicalProvider, migrateRetiredArtist } from "@/lib/booru/retired-providers"
import { useI18n } from "@/lib/i18n/use-i18n"

export type { SavedArtist }

// The local-to-cloud migration runs at most once per page lifetime.
let _migrationCompleted = false

interface DbSavedArtistRow {
  provider: string
  artist_tag: string
  thumbnail_url: string | null
  thumbnail_post_id: number | null
  created_at: string
}

export interface UseSavedArtistsReturn {
  savedArtists: SavedArtist[]
  isLoading: boolean
  loaded: boolean
  isSaved: (provider: string, artistTag: string) => boolean
  saveArtist: (artist: Omit<SavedArtist, "timestamp">) => Promise<void>
  removeArtist: (provider: string, artistTag: string) => Promise<void>
}

const buildKey = (provider: string, tag: string) => `${canonicalProvider(provider)}:${tag.toLowerCase()}`

// Rows saved on a retired provider (e6ai) read as the provider that replaced it.
function rowToArtist(row: DbSavedArtistRow): SavedArtist {
  return migrateRetiredArtist({
    provider: row.provider,
    artistTag: row.artist_tag,
    thumbnailUrl: row.thumbnail_url,
    thumbnailPostId: row.thumbnail_post_id,
    timestamp: row.created_at ? new Date(row.created_at).getTime() : Date.now(),
  })
}

function useSavedArtistsInternal(): UseSavedArtistsReturn {
  const { user, loading: userLoading } = useUser()
  const supabase = createClient()
  const { t } = useI18n()
  const [savedArtists, setSavedArtists] = useState<SavedArtist[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [loaded, setLoaded] = useState(false)

  const userId = user?.id

  const loadFromSupabase = useCallback(async () => {
    if (!userId || !supabase) return [] as SavedArtist[]
    const { data, error } = await fetchAllPages<DbSavedArtistRow>((from, to) =>
      supabase
        .from("saved_artists")
        .select("provider, artist_tag, thumbnail_url, thumbnail_post_id, created_at")
        .eq("user_id", userId)
        .order("created_at", { ascending: false })
        .order("artist_tag", { ascending: true })
        .range(from, to)
    )
    if (error) {
      console.warn("[useSavedArtists] fetch error:", error)
      return []
    }
    // Newest first: an artist saved on both e6ai and floofgens before the data moved keeps one entry.
    const seen = new Set<string>()
    return data.map((r) => rowToArtist(r)).filter((a) => {
      const key = buildKey(a.provider, a.artistTag)
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
  }, [userId, supabase])

  // Moves local artists to the cloud when a user signs in.
  const migrateLocalToCloud = useCallback(async () => {
    if (!userId || !supabase || _migrationCompleted) return
    const local = userPreferences.getSavedArtists()
    if (local.length === 0) {
      _migrationCompleted = true
      return
    }

    const rows = local.map(migrateRetiredArtist).map((a) => ({
      user_id: userId,
      provider: a.provider,
      artist_tag: a.artistTag,
      thumbnail_url: a.thumbnailUrl,
      thumbnail_post_id: a.thumbnailPostId,
    }))

    const { error } = await supabase
      .from("saved_artists")
      .upsert(rows, { onConflict: "user_id,provider,artist_tag", ignoreDuplicates: true })

    if (!error) {
      userPreferences.clearSavedArtists()
    } else {
      console.warn("[useSavedArtists] migration error:", error)
    }
    _migrationCompleted = true
  }, [userId, supabase])

  useEffect(() => {
    if (userLoading) return
    let isMounted = true
    ;(async () => {
      setIsLoading(true)
      try {
        if (userId) {
          await migrateLocalToCloud()
          const cloud = await loadFromSupabase()
          if (isMounted) setSavedArtists(cloud)
        } else {
          if (isMounted) setSavedArtists(userPreferences.getSavedArtists())
        }
        if (isMounted) setLoaded(true)
      } catch (error) {
        // Keep the current list; the next load can retry.
        console.warn("[useSavedArtists] load error:", error)
      } finally {
        if (isMounted) setIsLoading(false)
      }
    })()
    return () => {
      isMounted = false
    }
  }, [userId, userLoading, loadFromSupabase, migrateLocalToCloud])

  const isSaved = useCallback(
    (provider: string, artistTag: string) => {
      const k = buildKey(provider, artistTag)
      return savedArtists.some((a) => buildKey(a.provider, a.artistTag) === k)
    },
    [savedArtists],
  )

  const saveArtist = useCallback(
    async (artist: Omit<SavedArtist, "timestamp">) => {
      if (isSaved(artist.provider, artist.artistTag)) return

      const newArtist: SavedArtist = { ...artist, timestamp: Date.now() }
      setSavedArtists((prev) => [newArtist, ...prev])

      if (userId && supabase) {
        const { error } = await supabase.from("saved_artists").upsert(
          {
            user_id: userId,
            provider: canonicalProvider(artist.provider),
            artist_tag: artist.artistTag,
            thumbnail_url: artist.thumbnailUrl,
            thumbnail_post_id: artist.thumbnailPostId,
          },
          { onConflict: "user_id,provider,artist_tag", ignoreDuplicates: false },
        )
        if (error) {
          toastError({ title: t('artist.toast.saveFailedTitle'), description: t('common.tryAgain'), errorSource: "save_artist", context: { message: error.message } })
          setSavedArtists((prev) =>
            prev.filter((a) => buildKey(a.provider, a.artistTag) !== buildKey(artist.provider, artist.artistTag)),
          )
          return
        }
      } else {
        userPreferences.addSavedArtist(artist)
      }

      toast({ title: t('artist.toast.savedTitle'), description: artist.artistTag })
    },
    [userId, supabase, isSaved, t],
  )

  const removeArtist = useCallback(
    async (provider: string, artistTag: string) => {
      const key = buildKey(provider, artistTag)
      const before = savedArtists
      setSavedArtists((prev) => prev.filter((a) => buildKey(a.provider, a.artistTag) !== key))

      if (userId && supabase) {
        const { error } = await supabase
          .from("saved_artists")
          .delete()
          .eq("user_id", userId)
          .in("provider", canonicalProvider(provider) === "floofgens" ? ["floofgens", "e6ai"] : [provider])
          .eq("artist_tag", artistTag)
        if (error) {
          toastError({ title: t('artist.toast.removeFailedTitle'), description: t('common.tryAgain'), errorSource: "remove_artist", context: { message: error.message } })
          setSavedArtists(before)
          return
        }
      } else {
        userPreferences.removeSavedArtist(provider, artistTag)
      }

      toast({ title: t('artist.toast.removedTitle'), description: artistTag })
    },
    [userId, supabase, savedArtists, t],
  )

  return {
    savedArtists,
    isLoading,
    loaded,
    isSaved,
    saveArtist,
    removeArtist,
  }
}

// One shared source of truth, so every SaveArtistButton and the ArtistGrid stay in sync.

const SavedArtistsContext = createContext<UseSavedArtistsReturn | null>(null)

export function SavedArtistsProvider({ children }: { children: ReactNode }) {
  const value = useSavedArtistsInternal()
  return createElement(SavedArtistsContext.Provider, { value }, children)
}

export function useSavedArtists(): UseSavedArtistsReturn {
  const ctx = useContext(SavedArtistsContext)
  if (!ctx) {
    throw new Error("useSavedArtists must be used within a <SavedArtistsProvider>")
  }
  return ctx
}
