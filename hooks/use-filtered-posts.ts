"use client"

import { useDeferredValue, useMemo } from "react"
import { type BooruPost, type BooruProvider } from "@/lib/api-client"
import { favKey } from "@/lib/favorites-logic"
import { isTagCountSupportedProvider } from "@/lib/booru/tag-limits"

export interface UseFilteredPostsArgs {
  /** All fetched posts for the current query (search.allPosts). */
  allPosts: BooruPost[]
  /** Fallback when a post lacks `_provider`. */
  booruProvider: BooruProvider
  /** Global tag blacklist (underscored or spaced, normalized internally). */
  blacklist: string[]
  /** Gates the character-count filter. */
  includeCharacters: boolean
  /** Applied "Minimum Character Posts" value (string, parsed as int). */
  appliedCharacterCountFilter: string
  /** Per-tag booru post counts (empty for providers without them). */
  tagCounts: Record<string, number>
  /**
   * Client-side tag count filter (extension only), applied only to providers without the
   * server-side `tagcount:>=N` metatag.
   */
  appliedTagCountFilter?: string
  /** Favorites integration (web app only); omitted behaves as favorites mode off. */
  favorites?: {
    showFavorites: boolean
    favoritePosts: BooruPost[] | undefined
    favoriteFolderMap: Record<string, string[]>
  }
  /** Active favorites folder filter (web app only; ignored without `favorites`). */
  activeFavoriteFolder?: string | null | "all" | "artists"
  /** History integration (web app only). When `showHistory`, `historyPosts` replaces `allPosts`/favorites as the source; never active together with favorites. */
  history?: {
    showHistory: boolean
    historyPosts: BooruPost[] | undefined
  }
}

// True when `next` is `prev` with more posts appended (same objects, same order).
function isAppendOf(prev: BooruPost[], next: BooruPost[]) {
  if (prev.length > next.length) return false
  for (let i = 0; i < prev.length; i++) if (prev[i] !== next[i]) return false
  return true
}

/**
 * Post-filtering pipeline shared by the web app and the Pocket: favorites/folder filter (web app
 * only) → blacklist → minimum character-post count → tag count → image-extension check.
 */
export function useFilteredPosts({
  allPosts,
  booruProvider,
  blacklist,
  includeCharacters,
  appliedCharacterCountFilter,
  tagCounts,
  appliedTagCountFilter,
  favorites,
  activeFavoriteFolder = "all",
  history,
}: UseFilteredPostsArgs): BooruPost[] {
  const filtered = useMemo(() => {
    const showFavorites = favorites?.showFavorites ?? false
    const showHistory = history?.showHistory ?? false
    let source = allPosts
    if (showHistory) {
      source = history?.historyPosts || []
    } else if (showFavorites) {
      source = favorites?.favoritePosts || []
    }

    // Folder filter is applied at render; history has no folders.
    const filterByFolder =
      !showHistory &&
      showFavorites &&
      activeFavoriteFolder !== "all" &&
      activeFavoriteFolder !== "artists"

    const normalizedBlacklist = blacklist.map(tag => tag.replace(/\s+/g, '_'))
    const normalizedBlacklistSet = new Set(normalizedBlacklist)

    return source.filter(post => {
      if (filterByFolder && favorites) {
        const key = favKey(post._provider || booruProvider, post.id)
        const postFolders = favorites.favoriteFolderMap[key] || []
        if (activeFavoriteFolder === null) {
          if (postFolders.length !== 0) return false
        } else {
          if (!postFolders.includes(activeFavoriteFolder)) return false
        }
      }

      if (post.tag_string) {
        const postTags = post.tag_string.split(' ')
        if (postTags.some(tag => normalizedBlacklistSet.has(tag))) {
          return false
        }
      }

      // Character count filter
      const minCharPostCount = (includeCharacters && parseInt(appliedCharacterCountFilter)) || 0
      if (minCharPostCount > 0) {
        // Needs per-tag counts: native on Danbooru/Aibooru, Danbooru-proxied for Gelbooru/Rule34;
        // other providers skip this filter.
        const postProvider = (post._provider as BooruProvider | undefined) || booruProvider
        const supportsCharCounts = postProvider === 'danbooru' || postProvider === 'aibooru'
          || postProvider === 'gelbooru' || postProvider === 'rule34'

        if (supportsCharCounts) {
          if (!post.tag_string_character) {
            return false
          }
          const charTags = post.tag_string_character.split(' ').filter(Boolean)
          let hasValidCount = false

          for (const tag of charTags) {
            const count = tagCounts[tag]
            if (count === undefined) {
              continue
            } else if (count >= minCharPostCount) {
              hasValidCount = true
              break
            }
          }

          if (!hasValidCount) {
            return false
          }
        }
      }

      // Fallback for providers without the server-side `tagcount:>=N` metatag.
      const minTagCount = parseInt(appliedTagCountFilter || '0') || 0
      if (minTagCount > 0) {
        const postProvider = (post._provider as BooruProvider | undefined) || booruProvider
        if (!isTagCountSupportedProvider(postProvider)) {
          const tagString = (post.tag_string || '').trim()
          const tagCount = tagString.split(/\s+/).filter(Boolean).length
          if (tagCount < minTagCount) return false
        }
      }

      if (showFavorites || showHistory) return true
      const fileUrl = post.large_file_url || post.file_url
      const match = fileUrl?.match(/\.(jpg|jpeg|png|gif|webp|avif)$/i)
      return !!match
    })
  }, [
    allPosts,
    booruProvider,
    blacklist,
    includeCharacters,
    appliedCharacterCountFilter,
    tagCounts,
    appliedTagCountFilter,
    favorites,
    favorites?.showFavorites,
    favorites?.favoritePosts,
    favorites?.favoriteFolderMap,
    activeFavoriteFolder,
    history,
    history?.showHistory,
    history?.historyPosts,
  ])

  // Mounting a freshly loaded page of cards takes one long frame: when posts were only appended,
  // keep the previous list and build the new cards time-sliced. Other changes apply immediately.
  const deferred = useDeferredValue(filtered)
  return deferred !== filtered && deferred.length > 0 && isAppendOf(deferred, filtered) ? deferred : filtered
}
