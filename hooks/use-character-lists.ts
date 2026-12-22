import { useCallback, useEffect, useState } from 'react'
import type { CharacterList } from '@/lib/pack/character-lists'
import { STORAGE_EVENT_NAME, STORAGE_KEYS, userPreferences } from '@/lib/storage'

/** The visitor's character lists, kept up to date with other tabs and the account's sync. Saving and removing return false when the browser couldn't store the change. */
export function useCharacterLists() {
  const [lists, setLists] = useState<CharacterList[]>(() => userPreferences.getCharacterLists())
  useEffect(() => {
    const reload = () => setLists(userPreferences.getCharacterLists())
    const onLocal = (e: Event) => { if ((e as CustomEvent).detail?.key === STORAGE_KEYS.PACK_CHARACTER_LISTS) reload() }
    const onOtherTab = (e: StorageEvent) => { if (e.key === STORAGE_KEYS.PACK_CHARACTER_LISTS || e.key === null) reload() }
    window.addEventListener(STORAGE_EVENT_NAME, onLocal)
    window.addEventListener('storage', onOtherTab)
    return () => {
      window.removeEventListener(STORAGE_EVENT_NAME, onLocal)
      window.removeEventListener('storage', onOtherTab)
    }
  }, [])

  /** Changes the list with this id, or adds it at the end. */
  const save = useCallback((list: CharacterList): boolean => {
    const stored = userPreferences.getCharacterLists()
    const known = stored.some((l) => l.id === list.id)
    return userPreferences.setCharacterLists(known ? stored.map((l) => (l.id === list.id ? list : l)) : [...stored, list])
  }, [])
  const remove = useCallback((id: string): boolean =>
    userPreferences.setCharacterLists(userPreferences.getCharacterLists().filter((l) => l.id !== id)), [])

  return { lists, save, remove }
}
