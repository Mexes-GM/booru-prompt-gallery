"use client"

import { AnimatePresence, motion, LayoutGroup } from "framer-motion"
import { ScrollArea, ScrollBar } from "@/components/ui/scroll-area"
import { X } from "lucide-react"
import { cn } from "@/lib/utils"
import { renderIcon } from "@/components/prompt-gallery/save-favorite-button"
import { useI18n } from "@/lib/i18n/use-i18n"
import type { MessageKey } from "@/lib/i18n"

interface FavoriteFolder {
  id: string
  name: string
  icon?: string | null
}

interface FavoritesFolderTabsProps {
  showFavorites: boolean
  favoriteFolderMap: Record<string, string[]>
  favoritesCount: number
  savedArtistsCount: number
  folders: FavoriteFolder[]
  activeFavoriteFolder: string | null | 'all' | 'artists'
  setActiveFavoriteFolder: (id: string | null | 'all' | 'artists') => void
  setFolderToDelete: (folder: { id: string; name: string } | null) => void
}

/** Counts come from `favoriteFolderMap`, not loaded posts, so they stay correct while favorites load. */
function buildTabs({ favoriteFolderMap, favoritesCount, savedArtistsCount, folders }: Pick<
  FavoritesFolderTabsProps,
  'favoriteFolderMap' | 'favoritesCount' | 'savedArtistsCount' | 'folders'
>, t: (key: MessageKey) => string) {
  const folderEntries = Object.entries(favoriteFolderMap || {})
  return [
    { id: 'all', name: t('favorites.all'), count: favoritesCount, icon: null, isArtists: false },
    { id: 'artists', name: t('favorites.artists'), count: savedArtistsCount, icon: 'Palette', isArtists: true },
    { id: null, name: t('favorites.uncategorized'), count: folderEntries.filter(([_, ids]) => ids.length === 0).length, icon: 'Folder', isArtists: false },
    ...folders.map(f => ({
      id: f.id as string | null | 'all' | 'artists',
      name: f.name,
      count: folderEntries.filter(([_, ids]) => ids.includes(f.id)).length,
      icon: f.icon,
      isArtists: false,
    }))
  ]
}

/** Folder tab strip of the favorites view. */
export function FavoritesFolderTabs({
  showFavorites,
  favoriteFolderMap,
  favoritesCount,
  savedArtistsCount,
  folders,
  activeFavoriteFolder,
  setActiveFavoriteFolder,
  setFolderToDelete,
}: FavoritesFolderTabsProps) {
  const { t } = useI18n()
  return (
    <AnimatePresence>
      {showFavorites && (
        <motion.div
          initial={{ opacity: 0, height: 0, marginBottom: 0 }}
          animate={{ opacity: 1, height: "auto", marginBottom: 24 }}
          exit={{ opacity: 0, height: 0, marginBottom: 0 }}
          className="flex flex-col gap-3 overflow-hidden"
        >
          <div className="flex items-center justify-between px-2 pt-2">
            <h2 className="text-lg font-semibold tracking-tight">{t('favorites.title')}</h2>
          </div>
          <ScrollArea className="w-full whitespace-nowrap pb-2 pt-1">
            <div className="flex w-max space-x-2 px-2">
              <LayoutGroup id="favoritesTabs">
                {buildTabs({ favoriteFolderMap, favoritesCount, savedArtistsCount, folders }, t).map((tab, i) => {
                  const isActive = activeFavoriteFolder === tab.id
                  const isArtistsTab = tab.isArtists
                  const deleteFolder = () => setFolderToDelete({ id: tab.id as string, name: tab.name })
                  return (
                    <motion.button
                      key={String(tab.id)}
                      initial={{ opacity: 0, x: -20 }}
                      animate={{ opacity: 1, x: 0 }}
                      transition={{ delay: i * 0.05, type: "spring", stiffness: 300, damping: 20 }}
                      whileHover={{ scale: 1.05 }}
                      whileTap={{ scale: 0.95 }}
                      onClick={() => setActiveFavoriteFolder(tab.id)}
                      className={cn(
                        "relative px-4 py-1.5 rounded-full text-sm font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 flex items-center gap-2",
                        isActive
                          ? cn("shadow-sm", isArtistsTab ? "text-primary-foreground" : "text-mode-favorites-foreground")
                          : isArtistsTab
                            ? "text-primary-text bg-primary/10 hover:bg-primary/20 border border-primary/40"
                            : "text-muted-foreground hover:text-foreground bg-secondary/50 hover:bg-secondary border border-border/50",
                      )}
                    >
                      {isActive && (
                        <motion.div
                          layoutId="activeFavoriteFolderBubble"
                          className={cn(
                            "absolute inset-0 rounded-full shadow-sm",
                            isArtistsTab
                              ? "bg-primary"
                              : "bg-mode-favorites",
                          )}
                          transition={{ type: "spring", bounce: 0.2, duration: 0.6 }}
                        />
                      )}
                      <span className="relative z-10 flex items-center gap-2">
                        {tab.icon && renderIcon(tab.icon, { className: `w-3.5 h-3.5 ${isActive ? "" : isArtistsTab ? "text-primary-text" : "opacity-80"}` })}
                        <span>{tab.name}</span>
                        <span className={cn(
                          "text-[10px] px-1.5 py-0.5 rounded-full font-mono",
                          isActive ? "bg-overlay/20" : isArtistsTab ? "bg-primary/15 text-primary-text" : "bg-background/80",
                        )}>{tab.count}</span>
                        {tab.id !== 'all' && tab.id !== null && tab.id !== 'artists' && (
                          <span
                            role="button"
                            tabIndex={0}
                            title={t('favorites.deleteFolder')}
                            onClick={(e) => {
                              e.stopPropagation()
                              deleteFolder()
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault()
                                e.stopPropagation()
                                deleteFolder()
                              }
                            }}
                            className={`ml-1 rounded-full p-1.5 min-w-[32px] min-h-[32px] flex items-center justify-center transition-[background-color,color,transform] duration-150 ease-out active:scale-90 motion-reduce:active:scale-100 cursor-pointer ${isActive ? "hover:bg-overlay/20" : "hover:bg-secondary-foreground/20 text-muted-foreground hover:text-foreground"}`}
                            aria-label={t('favorites.deleteFolderAria', { name: tab.name })}
                          >
                            <X className="w-3.5 h-3.5" />
                          </span>
                        )}
                      </span>
                    </motion.button>
                  )
                })}
              </LayoutGroup>
            </div>
            <ScrollBar orientation="horizontal" className="h-2.5" />
          </ScrollArea>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
