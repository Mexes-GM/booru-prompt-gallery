import type { BooruProvider, BooruPost } from "./booru/types"
import { favKey } from "./favorites-logic"

/**
 * History keys without duplicates, newest first (the first occurrence wins). The snapshot's
 * `_provider` beats `item.provider`, which older entries may have from the active tab
 * rather than the post. Must derive keys like hooks/use-history-posts.ts, or entries vanish.
 */
export function dedupeHistoryKeys(history: { provider: BooruProvider; postId: number; post?: BooruPost }[]): string[] {
  const seen = new Set<string>()
  const keys: string[] = []
  for (const item of history) {
    const provider = item.post?._provider || item.provider
    const key = favKey(provider, item.postId)
    if (!seen.has(key)) {
      seen.add(key)
      keys.push(key)
    }
  }
  return keys
}
