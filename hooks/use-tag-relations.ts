import { useEffect, useSyncExternalStore } from 'react'
import { loadTagRelations, loadedTagRelations, subscribeTagRelations, type TagRelations } from '@/lib/tag-relations'

/** The measured tag relations (null until loaded), loading while `enabled`. `when: 'idle'` waits for an idle moment so the load doesn't compete with first paint. */
export function useTagRelations(enabled: boolean, when: 'now' | 'idle' = 'now'): TagRelations | null {
  const relations = useSyncExternalStore(subscribeTagRelations, loadedTagRelations, () => null)
  useEffect(() => {
    if (!enabled || loadedTagRelations()) return
    if (when === 'now') {
      void loadTagRelations()
      return
    }
    const idle = typeof window !== 'undefined' && 'requestIdleCallback' in window
    const handle = idle
      ? window.requestIdleCallback(() => void loadTagRelations(), { timeout: 4000 })
      : window.setTimeout(() => void loadTagRelations(), 1500)
    return () => {
      if (idle) window.cancelIdleCallback(handle)
      else window.clearTimeout(handle)
    }
  }, [enabled, when])
  return relations
}
