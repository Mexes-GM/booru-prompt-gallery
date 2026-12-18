// Pure favorites logic, testable without React, Supabase or SWR.

import type { BooruProvider } from "./booru/types"
import { canonicalProvider } from "./booru/retired-providers"

export interface FavoriteItem {
  provider: BooruProvider
  id: number
}

/**
 * The one favorites key builder: the provider is always canonical (lowercase, and a
 * retired id such as "e6ai" as its replacement), so keys built on load, realtime,
 * toggle and render always match.
 */
export function favKey(provider: string, id: number | string): string {
  return `${canonicalProvider(provider)}:${id}`
}

/**
 * `folder_ids` is a text[] column, not a foreign key, so no ON DELETE CASCADE strips a
 * deleted folder from it; a leftover id hides the favorite from "Uncategorized" and from
 * every folder. Returns the new map and the rows that changed, for the caller to persist.
 */
export function removeFolderFromFavorites(
  folderMap: Record<string, string[]>,
  folderId: string,
): {
  newMap: Record<string, string[]>
  affected: { key: string; folderIds: string[] }[]
} {
  const newMap: Record<string, string[]> = { ...folderMap }
  const affected: { key: string; folderIds: string[] }[] = []

  for (const [key, ids] of Object.entries(folderMap)) {
    if (ids.includes(folderId)) {
      const folderIds = ids.filter((id) => id !== folderId)
      newMap[key] = folderIds
      affected.push({ key, folderIds })
    }
  }

  return { newMap, affected }
}

export interface FavoriteUpsertRow {
  user_id: string
  provider: string
  post_id: number
  folder_ids: string[]
  position?: number
}

/**
 * `position` is stamped only on creation: a PostgREST upsert updates just the columns it
 * sends, so leaving it out of edits keeps a favorite from jumping to the top.
 */
export function buildFavoriteUpsertRow(params: {
  userId: string
  provider: string
  postId: number
  folderIds: string[]
  isNewFavorite: boolean
  now?: number
}): FavoriteUpsertRow {
  const row: FavoriteUpsertRow = {
    user_id: params.userId,
    provider: params.provider,
    post_id: params.postId,
    folder_ids: params.folderIds,
  }
  if (params.isNewFavorite) {
    row.position = (params.now ?? Date.now()) * -1
  }
  return row
}

/** `provider:postId` keys as FavoriteItem[] (for SWR cache keys); a bare id is Danbooru. */
export function favoritesSetToItems(favorites: Set<string> | string[]): FavoriteItem[] {
  const keys = Array.isArray(favorites) ? favorites : Array.from(favorites)
  return keys
    .map((key) => {
      const [p, idStr] = key.split(":")
      if (!idStr) return { provider: "danbooru" as BooruProvider, id: parseInt(key, 10) }
      return { provider: p as BooruProvider, id: parseInt(idStr, 10) }
    })
    .filter((item) => !isNaN(item.id))
}
