import { useState, useEffect, useCallback } from 'react'
import { encryptForStorage, decryptFromStorage } from '@/lib/client-secret-storage'

export type LLMProvider = 'cloudflare' | 'openai' | 'gemini' | 'claude' | 'deepseek' | 'openrouter'

export interface LLMSettings {
  provider: LLMProvider
  apiKey: string
  customModel?: string
  /** When true, persists to localStorage. When false (default), uses sessionStorage (expires on tab close). */
  remember?: boolean
}

const DEFAULT_SETTINGS: LLMSettings = {
  provider: 'cloudflare',
  apiKey: '',
  customModel: '',
  remember: false,
}

const STORAGE_KEY = 'llm-settings'

/** On-disk shape: `apiKey` is replaced by its encrypted form before it ever reaches storage. */
type StoredLLMSettings = Omit<LLMSettings, 'apiKey'> & { encryptedApiKey?: string }

/**
 * Keys go to sessionStorage by default and to localStorage if the user opts in via "Remember".
 * They live client-side only (the worker proxies requests) and are encrypted at rest
 * (lib/client-secret-storage.ts); XSS can still decrypt them.
 */
export function useLLMSettings() {
  const [settings, setSettings] = useState<LLMSettings>(DEFAULT_SETTINGS)
  const [isLoaded, setIsLoaded] = useState(false)

  useEffect(() => {
    let cancelled = false

    const load = async () => {
      try {
        const sessionStored = sessionStorage.getItem(STORAGE_KEY)
        const localStored = !sessionStored ? localStorage.getItem(STORAGE_KEY) : null
        const raw = sessionStored ?? localStored
        if (raw) {
          const parsed: StoredLLMSettings = JSON.parse(raw)
          const apiKey = parsed.encryptedApiKey ? await decryptFromStorage(parsed.encryptedApiKey) : ''
          if (!cancelled) {
            setSettings({ ...DEFAULT_SETTINGS, ...parsed, apiKey, remember: !!localStored })
          }
        }
      } catch (e) {
        console.error('Failed to load LLM settings', e)
      }
      if (!cancelled) setIsLoaded(true)
    }

    load()
    return () => { cancelled = true }
  }, [])

  const saveSettings = useCallback(async (newSettings: LLMSettings) => {
    // In-memory state updates first so the UI doesn't wait on encryption.
    setSettings(newSettings)
    try {
      // Clear both storages so a stale copy can't win on load.
      sessionStorage.removeItem(STORAGE_KEY)
      localStorage.removeItem(STORAGE_KEY)

      const { apiKey, ...rest } = newSettings
      const toStore: StoredLLMSettings = {
        ...rest,
        encryptedApiKey: apiKey ? await encryptForStorage(apiKey) : undefined,
      }

      const target = newSettings.remember ? localStorage : sessionStorage
      target.setItem(STORAGE_KEY, JSON.stringify(toStore))
    } catch (e) {
      console.error('Failed to save LLM settings', e)
    }
  }, [])

  return { settings, saveSettings, isLoaded }
}
