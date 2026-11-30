import { useState, useEffect, useRef, Dispatch, SetStateAction } from 'react'
import { STORAGE_EVENT_NAME } from '@/lib/storage'
import { onSettingsChange } from '@/lib/settings-bridge'

/**
 * Syncs React state with localStorage via typed getter/setter pairs. Hydrates synchronously on
 * first render, writes back debounced (300ms, for sliders and rapid toggles), and adopts external
 * changes (cloud sync, other tabs, extension) only when the value differs. Own writes
 * (`isWritingRef`) and JSON comparison (`lastJsonRef`) prevent loops.
 */
export function usePersistentState<T>(
  initialValue: T,
  getter: () => T,
  setter: (value: T) => void,
  keyName: string,
  storageKey?: string
): [T, Dispatch<SetStateAction<T>>] {
  const [state, setState] = useState<T>(() => {
    if (typeof window === 'undefined') return initialValue
    try {
      const stored = getter()
      if (stored !== undefined && stored !== null) return stored
    } catch {
      // Fall through to initialValue
    }
    return initialValue
  })

  const isWritingRef = useRef(false)
  const lastJsonRef = useRef<string>(JSON.stringify(state))
  const pendingWriteRef = useRef<T | null>(null)
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  useEffect(() => {
    const stateJson = JSON.stringify(state)
    if (stateJson === lastJsonRef.current) return

    try {
      const storedJson = JSON.stringify(getter())
      if (storedJson === stateJson) {
        lastJsonRef.current = stateJson
        return
      }
    } catch {
      // Proceed with write if getter fails
    }

    pendingWriteRef.current = state

    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current)
    }

    debounceTimerRef.current = setTimeout(() => {
      const toWrite = pendingWriteRef.current
      if (toWrite === null) return

      const json = JSON.stringify(toWrite)
      if (json === lastJsonRef.current) return

      isWritingRef.current = true
      lastJsonRef.current = json
      try {
        setter(toWrite)
      } catch {
        // Silently fail on write errors
      }
      queueMicrotask(() => { isWritingRef.current = false })
      pendingWriteRef.current = null
    }, 300)

    return () => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current)
      }
    }
  }, [state, setter, getter])

  // Flush pending writes on page unload
  useEffect(() => {
    const handleBeforeUnload = () => {
      if (pendingWriteRef.current !== null) {
        const json = JSON.stringify(pendingWriteRef.current)
        if (json !== lastJsonRef.current) {
          try {
            setter(pendingWriteRef.current)
          } catch {
            // Last-chance write
          }
        }
      }
    }

    window.addEventListener('beforeunload', handleBeforeUnload)
    return () => window.removeEventListener('beforeunload', handleBeforeUnload)
  }, [setter])

  // Listen for external storage changes (cloud sync, other tabs)
  useEffect(() => {
    if (!storageKey) return

    const syncFromStorage = () => {
      if (isWritingRef.current) return
      try {
        const newValue = getter()
        const newJson = JSON.stringify(newValue)
        if (newJson !== lastJsonRef.current) {
          lastJsonRef.current = newJson
          setState(newValue)
        }
      } catch {
        // Ignore malformed storage data
      }
    }

    const handleStorageChange = (e: Event) => {
      if ((e as CustomEvent).detail?.key === storageKey) syncFromStorage()
    }

    const handleNativeStorageChange = (e: StorageEvent) => {
      if (e.key === storageKey) syncFromStorage()
    }

    window.addEventListener(STORAGE_EVENT_NAME, handleStorageChange)
    window.addEventListener('storage', handleNativeStorageChange)

    // BroadcastChannel: web app <-> extension.
    const unsubBC = onSettingsChange((key) => {
      if (key === storageKey) syncFromStorage()
    })

    return () => {
      window.removeEventListener(STORAGE_EVENT_NAME, handleStorageChange)
      window.removeEventListener('storage', handleNativeStorageChange)
      unsubBC()
    }
  }, [storageKey, getter])

  return [state, setState]
}
