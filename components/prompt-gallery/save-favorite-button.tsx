"use client"

import { useState, useMemo, useEffect } from "react"
import { motion, AnimatePresence } from "framer-motion"
import { useLowMotion } from "@/hooks/use-low-motion"
import { Check, ChevronDown, Folder, Plus, Heart, Loader2, Star, Bookmark, Flame, Zap, Sparkles, Image as ImageIcon, Moon, Sun, Ghost, Cat, Dog, Gamepad2, Music, Camera, Palette, type LucideIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import {
    Popover,
    PopoverContent,
    PopoverTrigger,
} from "@/components/ui/popover"
import {
    Command,
    CommandEmpty,
    CommandGroup,
    CommandInput,
    CommandItem,
    CommandList,
} from "@/components/ui/command"
import {
    Dialog,
    DialogContent,
    DialogHeader,
    DialogTitle,
    DialogFooter,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { FavoriteFolder } from "@/hooks/use-booru-favorites"
import { useI18n } from "@/lib/i18n/use-i18n"

const iconMap: Record<string, LucideIcon> = {
    Folder, Star, Heart, Bookmark, Flame, Zap, Sparkles, Image: ImageIcon, Moon, Sun, Ghost, Cat, Dog, Gamepad2, Music, Camera, Palette
}

export const renderIcon = (name?: string | null, props: Record<string, unknown> = {}) => {
    const Icon = iconMap[name || 'Folder'] || Folder
    return <Icon {...props} />
}

interface SaveFavoriteButtonProps {
    folders: FavoriteFolder[]
    selectedFolderIds?: string[]
    isFavorited: boolean
    onToggleFavorite: (folderId: string | null | undefined) => void
    onCreateFolder: (name: string, icon?: string | null) => Promise<FavoriteFolder | null>
    className?: string
}

export function SaveFavoriteButton({
    folders,
    selectedFolderIds = [],
    isFavorited,
    onToggleFavorite,
    onCreateFolder,
    className = ""
}: SaveFavoriteButtonProps) {
    const [open, setOpen] = useState(false)
    const [isCreating, setIsCreating] = useState(false)
    const lowMotion = useLowMotion()
    const { t } = useI18n()

    const [isModalOpen, setIsModalOpen] = useState(false)
    const [newFolderName, setNewFolderName] = useState("")
    const [newFolderIcon, setNewFolderIcon] = useState<string>("Folder")

    const handleOpenCreateModal = (query: string) => {
        setNewFolderName(query)
        setOpen(false)
        setIsModalOpen(true)
    }

    const handleCreateFolderModal = async () => {
        if (!newFolderName.trim() || isCreating) return
        setIsCreating(true)
        const newFolder = await onCreateFolder(newFolderName, newFolderIcon)
        if (newFolder) {
            onToggleFavorite(newFolder.id)
            setIsModalOpen(false)
            setNewFolderName("")
            setNewFolderIcon("Folder")
        }
        setIsCreating(false)
    }

    return (
        <div className={`flex items-stretch shadow-sm rounded-full ${className}`}>
            <Button
                variant="secondary"
                className={`touch-hit touch-hit-up relative rounded-none rounded-l-full h-8 px-2.5 transition-all ${isFavorited
                    ? "bg-mode-favorites text-mode-favorites-foreground hover:bg-mode-favorites/90"
                    : "bg-background/80 hover:bg-background/95 text-muted-foreground hover:text-foreground"
                    }`}
                aria-label={isFavorited ? t('favorite.remove') : t('favorite.add')}
                onClick={(e) => {
                    e.stopPropagation()
                    onToggleFavorite(undefined)
                }}
            >
                <motion.div
                    whileHover={lowMotion ? undefined : { scale: 1.15 }}
                    whileTap={{ scale: 0.85 }}
                    animate={isFavorited ? {
                        scale: [1, 1.4, 1],
                        rotate: [0, -15, 15, -10, 0]
                    } : { scale: 1, rotate: 0 }}
                    transition={{ duration: 0.5, ease: "easeOut" }}
                >
                    <Heart className={`h-4 w-4 ${isFavorited ? "fill-current" : ""}`} />
                </motion.div>
            </Button>

            <Popover open={open} onOpenChange={setOpen}>
                <PopoverTrigger asChild>
                    <Button
                        variant="secondary"
                        className={`touch-hit touch-hit-up relative rounded-none rounded-r-full h-8 px-1.5 pointer-coarse:px-2.5 border-l transition-all flex items-center justify-center ${isFavorited
                            ? "bg-mode-favorites text-mode-favorites-foreground hover:bg-mode-favorites/90 border-mode-favorites"
                            : "bg-background/80 hover:bg-background/95 text-muted-foreground hover:text-foreground border-border/50"
                            }`}
                        aria-label={t('favorite.chooseFolders')}
                        onClick={(e) => e.stopPropagation()}
                    >
                        <motion.div
                            whileHover={lowMotion ? undefined : { y: 2 }}
                            whileTap={{ scale: 0.9 }}
                            transition={{ type: "spring", stiffness: 400, damping: 10 }}
                        >
                            <ChevronDown className="h-3 w-3" />
                        </motion.div>
                    </Button>
                </PopoverTrigger>
                <PopoverContent
                    className="w-56 p-0 rounded-xl shadow-xl overflow-hidden"
                    align="end"
                    sideOffset={8}
                    collisionPadding={8}
                    avoidCollisions={true}
                    hideWhenDetached={true}
                    onClick={(e) => e.stopPropagation()}
                >
                    <FolderPopoverContent
                        folders={folders}
                        selectedFolderIds={selectedFolderIds}
                        isFavorited={isFavorited}
                        // Multi-select: picking a folder keeps the popover open.
                        onSelectFolder={onToggleFavorite}
                        onOpenCreateModal={handleOpenCreateModal}
                    />
                </PopoverContent>
            </Popover>

            <Dialog open={isModalOpen} onOpenChange={setIsModalOpen}>
                <DialogContent className="sm:max-w-[400px]">
                    <DialogHeader>
                        <DialogTitle>{t('favorite.createFolder')}</DialogTitle>
                    </DialogHeader>
                    <div className="flex flex-col gap-5 py-4">
                        <div className="flex flex-col gap-2">
                            <Label htmlFor="folder-name">{t('favorite.folderName')}</Label>
                            <Input
                                id="folder-name"
                                placeholder={t('favorite.folderNamePlaceholder')}
                                value={newFolderName}
                                onChange={e => setNewFolderName(e.target.value)}
                            />
                        </div>
                        <div className="flex flex-col gap-2">
                            <Label>{t('favorite.icon')}</Label>
                            <div className="grid grid-cols-8 gap-2 mt-1">
                                {Object.keys(iconMap).map(iconName => (
                                    <motion.div
                                        key={iconName}
                                        whileHover={lowMotion ? undefined : { scale: 1.1 }}
                                        whileTap={{ scale: 0.9 }}
                                    >
                                        <Button
                                            variant={newFolderIcon === iconName ? "default" : "outline"}
                                            size="icon"
                                            className={`h-9 w-9 w-full ${newFolderIcon === iconName ? "bg-mode-favorites hover:bg-mode-favorites/90 text-mode-favorites-foreground border-none shadow-md" : ""}`}
                                            onClick={() => setNewFolderIcon(iconName)}
                                        >
                                            {renderIcon(iconName, { className: "h-4 w-4" })}
                                        </Button>
                                    </motion.div>
                                ))}
                            </div>
                        </div>
                    </div>
                    <DialogFooter>
                        <Button
                            disabled={!newFolderName.trim() || isCreating}
                            onClick={handleCreateFolderModal}
                            className="bg-mode-favorites hover:bg-mode-favorites/90 text-mode-favorites-foreground"
                        >
                            {isCreating ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : null}
                            {t('favorite.create')}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </div>
    )
}

function FolderPopoverContent({
    folders,
    selectedFolderIds,
    isFavorited,
    onSelectFolder,
    onOpenCreateModal
}: {
    folders: FavoriteFolder[]
    selectedFolderIds: string[]
    isFavorited: boolean
    onSelectFolder: (id: string | null) => void
    onOpenCreateModal: (query: string) => void
}) {
    const [searchQuery, setSearchQuery] = useState("")
    const selectedFolderIdSet = useMemo(() => new Set(selectedFolderIds), [selectedFolderIds])
    const [activeValue, setActiveValue] = useState("")
    const { t } = useI18n()

    return (
        <Command
            shouldFilter={true}
            value={activeValue}
            onValueChange={setActiveValue}
        >
            <CommandInput
                placeholder={t('favorite.searchFolders')}
                value={searchQuery}
                onValueChange={setSearchQuery}
                className="border-none focus:ring-0 h-9 text-xs"
            />
            <CommandList
                className="max-h-[220px]"
                onMouseLeave={() => setActiveValue("clear-hover")}
            >
                <CommandEmpty className="px-2 py-3">
                    <p className="text-xs text-muted-foreground text-center">{t('favorite.noFolders')}</p>
                </CommandEmpty>
                <CommandItem value="clear-hover" className="hidden" aria-hidden="true" />
                <CommandGroup heading={t('favorite.allFolders')}>
                    <FolderOption
                        value={t('favorites.uncategorized')}
                        isSelected={selectedFolderIds.length === 0 && isFavorited}
                        onSelect={() => onSelectFolder(null)}
                    />
                    {folders.map((folder) => (
                        <FolderOption
                            key={folder.id}
                            value={folder.name}
                            icon={folder.icon}
                            isSelected={selectedFolderIdSet.has(folder.id) && isFavorited}
                            onSelect={() => onSelectFolder(folder.id)}
                            truncate
                        />
                    ))}
                </CommandGroup>
            </CommandList>
            <div className="p-1 border-t">
                <Button
                    size="sm"
                    variant="ghost"
                    className="w-full h-8 rounded-md justify-start flex items-center gap-2 text-xs font-semibold"
                    onClick={() => onOpenCreateModal(searchQuery)}
                >
                    <Plus className="h-3 w-3" />
                    {t('favorite.createFolder')}
                </Button>
            </div>
        </Command>
    )
}

function FolderOption({
    value,
    icon,
    isSelected,
    onSelect,
    truncate = false,
}: {
    value: string
    icon?: string | null
    isSelected: boolean
    onSelect: () => void
    truncate?: boolean
}) {
    return (
        <CommandItem
            value={value}
            onSelect={onSelect}
            className={`flex items-center gap-2 cursor-pointer py-1.5 rounded-md m-0.5 transition-colors ${isSelected ? "bg-primary/15 text-primary-text hover:bg-primary/25 data-[selected=true]:bg-primary/25" : "hover:bg-accent hover:text-accent-foreground data-[selected=true]:bg-accent data-[selected=true]:text-accent-foreground"}`}
        >
            <div className={`w-6 h-6 rounded-md flex items-center justify-center ${isSelected ? "bg-primary/20" : "bg-muted"}`}>
                {renderIcon(icon, { className: `h-3 w-3 ${isSelected ? "text-primary-text" : "text-muted-foreground"}` })}
            </div>
            <span className={`flex-1 font-medium text-xs${truncate ? " truncate" : ""}`}>{value}</span>
            <AnimatePresence>
                {isSelected && (
                    <motion.div
                        initial={{ scale: 0.95, opacity: 0 }}
                        animate={{ scale: 1, opacity: 1 }}
                        exit={{ scale: 0.95, opacity: 0 }}
                        transition={{ type: "spring", stiffness: 300, damping: 20 }}
                    >
                        <Check className="h-3 w-3 text-primary-text" />
                    </motion.div>
                )}
            </AnimatePresence>
        </CommandItem>
    )
}
