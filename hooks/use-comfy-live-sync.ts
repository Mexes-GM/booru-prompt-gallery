import { useSyncExternalStore } from "react"
import { createLiveSync, type LiveSync, type LiveSyncSnapshot, type SyncState } from "@/lib/comfyui/live-sync"
import { browserSyncStore } from "@/lib/comfyui/live-sync-store"

/**
 * One live sync per page, for the current ComfyUI address. The host component
 * starts and stops it; anything else only reads its state.
 */
let instance: LiveSync | null = null
let instanceUrl: string | null = null
let unbind: (() => void) | null = null
const listeners = new Set<() => void>()

function notify() {
  for (const l of Array.from(listeners)) l()
}

/** Starts the sync for `url` (replacing one for another address). */
export function startLiveSync(url: string): LiveSync {
  if (instance && instanceUrl === url) return instance
  stopLiveSync()
  instance = createLiveSync({ url, store: browserSyncStore })
  instanceUrl = url
  unbind = instance.subscribe(notify)
  void instance.start()
  notify()
  return instance
}

export function stopLiveSync() {
  if (!instance) return
  unbind?.()
  instance.stop()
  instance = null
  instanceUrl = null
  unbind = null
  notify()
}

export function getLiveSync(): LiveSync | null {
  return instance
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

const getSnapshot = (): LiveSyncSnapshot | null => instance?.getSnapshot() ?? null
const getServerSnapshot = () => null

/** The sync's state, or null while Send to ComfyUI is off. */
export function useLiveSyncSnapshot(): LiveSyncSnapshot | null {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot)
}

/** One workflow's sync state, or null while the sync isn't running. */
export function useWorkflowSyncState(workflowId: string | null | undefined): SyncState | null {
  const snap = useLiveSyncSnapshot()
  if (!snap || !workflowId) return null
  return snap.states[workflowId] ?? null
}
