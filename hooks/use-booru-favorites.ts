import { useState, useEffect, useMemo, useCallback, useRef } from "react"
import { mutate } from "swr"
import { reportError } from "@/lib/error-reporting"
import {
  BooruProvider,
  FavoriteItem,
  useBooruPostsByIds,
  BooruPost,
  getFavoritesCacheKey,
  apiUrl,
  persistToCache,
} from "@/lib/api-client"
import { toast } from "@/hooks/use-toast"
import { toastError } from "@/lib/toast-error"
import { useI18n } from "@/lib/i18n/use-i18n"
import { trackFavorite, safeTrack } from "@/lib/analytics"
import { useUser } from "@/hooks/use-user"
import { createClient } from "@/lib/supabase/client"
import { useFavoritesCore, FavoriteFolder } from "@/hooks/use-favorites-core"
import { useFavoritesSync } from "@/hooks/use-favorites-sync"
import { booruPostToCacheRow } from "@/lib/cache-utils"
import {
  removeFolderFromFavorites,
  buildFavoriteUpsertRow,
  favoritesSetToItems,
  favKey,
} from "@/lib/favorites-logic"

export type { FavoriteFolder }

const generateLocalId = () => Math.random().toString(36).substring(2, 9)

function saveLocalFavorites(folders: FavoriteFolder[], favorites: Record<string, string[]>) {
  try {
    localStorage.setItem("booruFavoritesV3", JSON.stringify({ folders, favorites }))
  } catch (e) {
    console.warn("Error saving favorites to localStorage:", e)
  }
}

export interface UseBooruFavoritesReturn {
  favorites: Set<string>
  folders: FavoriteFolder[]
  favoriteFolderMap: Record<string, string[]>
  favoritesLoaded: boolean
  showFavorites: boolean
  favoritePosts: BooruPost[] | undefined
  favoritesProgress: { loaded: number; total: number }
  isRefreshing: boolean
  favoritesError: string | null
  postsError: boolean

  toggleFavorite: (postId: number, providerOverride?: string, folderId?: string | null, postData?: BooruPost) => Promise<void>
  createFolder: (name: string, icon?: string | null) => Promise<FavoriteFolder | null>
  deleteFolder: (folderId: string) => Promise<void>
  toggleShowFavorites: () => void
  syncFavorites: () => Promise<void>
  retryLoadFavorites: () => void
  injectRecoveredPosts: (posts: BooruPost[]) => Promise<void>
  favoriteItems: FavoriteItem[]
  isLoading: boolean
}

export function useBooruFavorites(
  booruProvider: BooruProvider,
): UseBooruFavoritesReturn {
  const { user } = useUser()
  const supabase = createClient()

  const core = useFavoritesCore()
  const { t } = useI18n()

  const [showFavorites, setShowFavorites] = useState(false)
  const [favoritesError, setFavoritesError] = useState<string | null>(null)
  useEffect(() => {
    setFavoritesError(core.error)
  }, [core.error])

  // Refs keep toggleFavorite stable without stale closures (React.memo'd items).
  const favoritesRef = useRef(core.favorites)
  const favoriteFolderMapRef = useRef(core.folderMap)
  const favoritePostsRef = useRef<BooruPost[] | undefined>(undefined)
  useEffect(() => { favoritesRef.current = core.favorites }, [core.favorites])
  useEffect(() => { favoriteFolderMapRef.current = core.folderMap }, [core.folderMap])

  useFavoritesSync({
    userId: user?.id,
    setFavorites: core.setFavorites,
    setFavoriteFolderMap: core.setFolderMap,
    setFolders: core.setFolders,
  })

  // Debounced auto-save for anonymous users. Never after a load error: the
  // in-memory state is then empty and would wipe the recoverable stored data.
  useEffect(() => {
    if (!user && core.loaded && !core.error && typeof window !== "undefined") {
      const timeoutId = setTimeout(() => saveLocalFavorites(core.folders, core.folderMap), 1000)
      return () => clearTimeout(timeoutId)
    }
  }, [user, core.loaded, core.error, core.folders, core.folderMap])

  const createFolder = useCallback(
    async (name: string, icon?: string | null): Promise<FavoriteFolder | null> => {
      const trimmed = name.trim()
      if (!trimmed) return null

      if (core.folders.some((f) => f.name.toLowerCase() === trimmed.toLowerCase())) {
        toast({
          title: t('favorite.toast.categoryExistsTitle'),
          description: t('favorite.toast.categoryExistsBody'),
          variant: "destructive",
        })
        return null
      }

      let newFolder: FavoriteFolder

      if (user && supabase) {
        const { data, error } = await supabase
          .from("favorite_folders")
          .upsert({ user_id: user.id, name: trimmed, icon: icon || null }, { onConflict: "user_id,name" })
          .select()
          .single()

        if (error || !data) {
          toastError({
            title: t('favorite.toast.createFailedTitle'),
            description: t('common.tryAgain'),
            errorSource: "create_favorite_folder",
            context: { message: error?.message ?? "no data returned" },
          })
          return null
        }
        newFolder = { id: data.id, name: data.name, icon: data.icon }
      } else {
        newFolder = { id: generateLocalId(), name: trimmed, icon: icon || null }
      }

      core.setFolders((prev) => [...prev, newFolder])
      toast({ title: t('favorite.toast.createdTitle'), description: t('favorite.toast.createdBody', { name: trimmed }) })
      return newFolder
    },
    [core.folders, user, supabase, core.setFolders, t],
  )

  const deleteFolder = useCallback(
    async (folderId: string) => {
      const prevFolders = core.folders
      const prevMap = core.folderMap

      const newFolders = prevFolders.filter((f) => f.id !== folderId)
      const { newMap, affected } = removeFolderFromFavorites(prevMap, folderId)

      core.setFolders(newFolders)
      core.setFolderMap(newMap)

      if (user && supabase) {
        try {
          // ON DELETE CASCADE can't strip ids from the text[] folder_ids, so
          // each affected row is updated explicitly (independent rows, in parallel).
          await Promise.all(affected.map(async ({ key, folderIds }) => {
            const [provider, postIdStr] = key.split(":")
            const postId = parseInt(postIdStr, 10)
            if (!provider || isNaN(postId)) return
            const { error } = await supabase
              .from("favorites")
              .update({ folder_ids: folderIds })
              .match({ user_id: user.id, provider, post_id: postId })
            if (error) throw error
          }))

          const { error: deleteErr } = await supabase
            .from("favorite_folders")
            .delete()
            .match({ id: folderId })
          if (deleteErr) throw deleteErr
        } catch (e: any) {
          reportError(e, {
            level: "warning",
            tags: { context: "use-booru-favorites", action: "delete_folder" },
          })
          core.setFolders(prevFolders)
          core.setFolderMap(prevMap)
          toastError({
            title: t('favorite.toast.deleteFailedTitle'),
            description: t('common.tryAgain'),
            errorSource: "delete_favorite_folder",
            context: { folderId, message: e?.message ?? "unknown error" },
          })
          return
        }
      }

      toast({ title: t('favorite.toast.deletedTitle'), description: t('favorite.toast.deletedBody') })
    },
    [core.folders, core.folderMap, user, supabase, core.setFolders, core.setFolderMap, t],
  )

  const toggleFavorite = useCallback(
    async (postId: number, providerOverride?: string, folderId?: string | null, postData?: BooruPost) => {
      const targetProvider = providerOverride || booruProvider
      const uniqueKey = favKey(targetProvider, postId)
      const currentFavorites = favoritesRef.current
      const currentFolderMap = favoriteFolderMapRef.current
      const currentFavoritePosts = favoritePostsRef.current
      const isCurrentlyFavorited = currentFavorites.has(uniqueKey)
      const currentlyInFolders = currentFolderMap[uniqueKey] || []
      const isAddingNewFavorite = !isCurrentlyFavorited
      let isRemovingEntirely = false

      const newFavorites = new Set(
        !isCurrentlyFavorited ? [uniqueKey, ...currentFavorites] : currentFavorites,
      )
      const newMap = { ...currentFolderMap }

      if (folderId === undefined) {
        // Toggle the entire favorite (main heart button)
        if (isCurrentlyFavorited) {
          isRemovingEntirely = true
          newFavorites.delete(uniqueKey)
          delete newMap[uniqueKey]
          toast({ title: t('favorite.toast.removedTitle'), description: t('favorite.toast.removedBody') })
          trackFavorite(postId, "remove")
        } else {
          newMap[uniqueKey] = []
          toast({ title: t('favorite.toast.savedTitle'), description: t('favorite.toast.savedBody') })
          trackFavorite(postId, "add")
        }
      } else if (folderId === null) {
        // Uncategorized: clear all folders, keep favorited
        newMap[uniqueKey] = []
        toast({ title: t('favorite.toast.savedTitle'), description: t('favorite.toast.savedBody') })
      } else {
        newMap[uniqueKey] = currentlyInFolders.includes(folderId)
          ? currentlyInFolders.filter((id) => id !== folderId)
          : [...currentlyInFolders, folderId]
      }

      // SWR keys of the favorites grid before and after this toggle.
      const cacheKeys = () => ({
        newKey: getFavoritesCacheKey(favoritesSetToItems(newFavorites)),
        currentKey: getFavoritesCacheKey(favoritesSetToItems(currentFavorites)),
      })
      // Optimistic grid update under both keys; skipped when the new set is empty.
      const showOptimisticPosts = (posts: BooruPost[]) => {
        const { newKey, currentKey } = cacheKeys()
        if (!newKey) return
        mutate(newKey, posts, { revalidate: false })
        if (currentKey) mutate(currentKey, posts, { revalidate: false })
      }

      if (isRemovingEntirely && currentFavoritePosts) {
        showOptimisticPosts(currentFavoritePosts.filter((p: any) => {
          const k = `${p._provider || p.provider}:${p.id}`
          return k !== uniqueKey
        }))
      }

      if (isAddingNewFavorite && currentFavoritePosts && postData) {
        const enrichedPost = { ...postData, _provider: postData._provider || targetProvider }
        showOptimisticPosts([enrichedPost, ...currentFavoritePosts])
      }

      core.notifyLocalMutation()
      core.setFavorites(newFavorites)
      core.setFolderMap(newMap)

      // Fire-and-forget: cache the post's metadata (postData, else hydrated via
      // /api/favorites). booru_posts_cache RLS only accepts authenticated writes.
      if (isAddingNewFavorite && user && supabase) {
        const cachePost = (post: BooruPost) => {
          const row = booruPostToCacheRow(post, targetProvider)
          supabase.from("booru_posts_cache").upsert(row, {
            onConflict: "provider,post_id",
          }).then(() => {}, () => {})
        }

        if (postData) {
          cachePost(postData)
        } else {
          fetch(apiUrl("/api/favorites"), {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ favorites: [{ id: postId, provider: targetProvider }] }),
          })
            .then((res) => (res.ok ? res.json() : null))
            .then((posts) => {
              if (posts?.[0]) cachePost(posts[0])
            })
            .catch(() => {
              // Silent: cached on the next lazy load instead
            })
        }
      }

      if (user && supabase) {
        try {
          if (isRemovingEntirely) {
            const { error } = await supabase
              .from("favorites")
              .delete()
              .match({ user_id: user.id, provider: targetProvider, post_id: postId })
            if (error) throw error
          } else {
            // `position` is stamped only for new favorites, so folder edits keep the order.
            const row = buildFavoriteUpsertRow({
              userId: user.id,
              provider: targetProvider,
              postId,
              folderIds: newMap[uniqueKey] || [],
              isNewFavorite: !isCurrentlyFavorited,
            })
            const { error } = await supabase
              .from("favorites")
              .upsert(row, { onConflict: "user_id,provider,post_id" })
            if (error) throw error
          }
        } catch (dbError: any) {
          toastError({
            title: t('favorite.toast.saveFailedTitle'),
            description: t('common.tryAgain'),
            errorSource: "toggle_favorite",
            context: { message: dbError?.message ?? "unknown error" },
          })
          core.setFavorites(currentFavorites)
          core.setFolderMap(currentFolderMap)

          // Revert the optimistic grid too, so no phantom post lingers.
          if ((isRemovingEntirely || isAddingNewFavorite) && currentFavoritePosts) {
            const { newKey, currentKey } = cacheKeys()
            if (isAddingNewFavorite && newKey) mutate(newKey, currentFavoritePosts, { revalidate: false })
            if (currentKey) mutate(currentKey, currentFavoritePosts, { revalidate: false })
          }
          return
        }
      } else {
        // Anonymous: save now, the debounced auto-save may not run before a
        // fast tab close / navigation.
        if (typeof window !== "undefined") saveLocalFavorites(core.folders, newMap)
      }
    },
    [booruProvider, user, supabase, core.folders, core.notifyLocalMutation, core.setFavorites, core.setFolderMap, t],
  )

  const toggleShowFavorites = useCallback(() => {
    setShowFavorites((prev) => {
      const next = !prev
      safeTrack("toggle_favorites_view", { show: next, count: core.favorites.size })
      return next
    })
  }, [core.favorites.size])

  const retryLoadFavorites = useCallback(() => {
    setFavoritesError(null)
    core.syncFavorites()
  }, [core.syncFavorites])

  // All favorites, unfiltered (folders filter in the UI), so the SWR key stays
  // stable across folder switches.
  const favoriteItems: FavoriteItem[] = useMemo(() => favoritesSetToItems(core.favorites), [core.favorites])

  const {
    posts: favoritePosts,
    isLoading: favoritesLoading,
    isValidating: isRefreshing,
    progress: favoritesProgress,
    mutate: mutateFavoritePosts,
  } = useBooruPostsByIds(favoriteItems)

  const injectRecoveredPosts = useCallback(async (recovered: BooruPost[]) => {
    if (recovered.length === 0) return
    // Into booru_posts_cache first, so the re-fetch finds them without the booru API.
    await persistToCache(recovered)
    await mutateFavoritePosts()
  }, [mutateFavoritePosts])

  useEffect(() => {
    favoritePostsRef.current = favoritePosts
  }, [favoritePosts])

  // The post fetch finished with nothing despite having items to load.
  const postsError = useMemo(() => {
    return (
      core.loaded &&
      !core.error &&
      !favoritesLoading &&
      favoritesProgress.total > 0 &&
      favoritesProgress.loaded === favoritesProgress.total &&
      (!favoritePosts || favoritePosts.length === 0)
    )
  }, [core.loaded, core.error, favoritesLoading, favoritesProgress, favoritePosts])

  return {
    favorites: core.favorites,
    folders: core.folders,
    favoriteFolderMap: core.folderMap,
    favoritesLoaded: core.loaded,
    showFavorites,
    favoritePosts,
    favoritesProgress,
    isRefreshing,
    favoritesError,
    postsError,

    toggleFavorite,
    createFolder,
    deleteFolder,
    toggleShowFavorites,
    syncFavorites: core.syncFavorites,
    retryLoadFavorites,
    injectRecoveredPosts,
    favoriteItems,
    isLoading: favoritesLoading,
  }
}
