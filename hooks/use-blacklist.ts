"use client"

import { usePersistentState } from "@/hooks/use-persistent-state"
import { userPreferences, STORAGE_KEYS } from "@/lib/storage"
import { useToast } from "@/hooks/use-toast"
import { DEFAULT_BLACKLIST } from "@/lib/constants"
import { tCurrent } from "@/lib/i18n/use-i18n"

export function useBlacklist() {
  const [blacklist, setBlacklist] = usePersistentState<string[]>(
    [...DEFAULT_BLACKLIST],
    userPreferences.getBlacklist,
    userPreferences.setBlacklist,
    "blacklist",
    STORAGE_KEYS.BLACKLIST
  )
  const { toast } = useToast()

  const addTag = (tag: string) => {
    const cleanTag = tag.trim().toLowerCase().replace(/\s+/g, '_')
    if (!cleanTag) return

    if (blacklist.includes(cleanTag)) {
      toast({
        title: tCurrent("blacklist.toast.existsTitle"),
        description: tCurrent("blacklist.toast.existsBody", { tag: cleanTag }),
      })
      return
    }

    setBlacklist(prev => [...prev, cleanTag])
    toast({
      title: tCurrent("blacklist.toast.addedTitle"),
      description: tCurrent("blacklist.toast.addedBody", { tag: cleanTag }),
    })
  }

  const removeTag = (tag: string) => {
    setBlacklist(prev => prev.filter(t => t !== tag))
    toast({
      title: tCurrent("blacklist.toast.removedTitle"),
      description: tCurrent("blacklist.toast.removedBody", { tag }),
    })
  }

  const resetBlacklist = () => {
    const defaults = [...DEFAULT_BLACKLIST]
    setBlacklist(defaults)
    toast({
      title: tCurrent("blacklist.toast.resetTitle"),
      description: tCurrent("blacklist.toast.resetBody"),
    })
  }

  // Empties the list entirely (the no-results "Clear blacklist" action).
  // resetBlacklist instead restores the defaults.
  const clearBlacklist = () => {
    setBlacklist([])
    toast({
      title: tCurrent("blacklist.toast.clearedTitle"),
      description: tCurrent("blacklist.toast.clearedBody"),
    })
  }

  return {
    blacklist,
    addTag,
    removeTag,
    resetBlacklist,
    clearBlacklist
  }
}
