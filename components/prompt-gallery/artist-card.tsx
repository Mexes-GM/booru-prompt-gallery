"use client"

import { useState, useMemo, type MouseEvent as ReactMouseEvent } from "react"
import Image from "next/image"
import { motion, AnimatePresence } from "framer-motion"
import { Palette, Search, ExternalLink, Trash2, ImageOff } from "lucide-react"

import { Card } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { getProviderSearchUrl } from "@/lib/constants"
import type { SavedArtist } from "@/hooks/use-saved-artists"
import { getDanbooruProxyUrl } from "@/lib/proxy-url"
import { useI18n } from "@/lib/i18n/use-i18n"

interface ArtistCardProps {
    artist: SavedArtist
    onSearch: (tag: string, provider: string) => void
    onRemove: (provider: string, artistTag: string) => void
}

const PROVIDER_LABELS: Record<string, string> = {
    danbooru: "Danbooru",
    aibooru: "Aibooru",
    rule34: "Rule34",
    gelbooru: "Gelbooru",
    e621: "e621",
    floofgens: "Floofgens",
}

function ArtistCard({ artist, onSearch, onRemove }: ArtistCardProps) {
    const [imageError, setImageError] = useState(false)
    const { t } = useI18n()

    const displayName = artist.artistTag.replace(/_/g, " ")
    const providerLabel = PROVIDER_LABELS[artist.provider.toLowerCase()] || artist.provider

    const thumbnailUrl = useMemo(() => {
        const url = artist.thumbnailUrl
        if (!url) return url
        return artist.provider === 'danbooru' || url.includes('donmai.us') ? getDanbooruProxyUrl(url) : url
    }, [artist.thumbnailUrl, artist.provider])

    const handleSearch = () => onSearch(artist.artistTag, artist.provider)
    const handleOpenProvider = () => {
        const url = getProviderSearchUrl(artist.provider, artist.artistTag)
        window.open(url, "_blank", "noopener,noreferrer")
    }
    const handleRemoveClick = (e: ReactMouseEvent<HTMLButtonElement>) => {
        e.preventDefault()
        e.stopPropagation()
        onRemove(artist.provider, artist.artistTag)
    }

    return (
        <motion.div
            layout
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.9 }}
            transition={{ type: "spring", stiffness: 260, damping: 22 }}
        >
            <Card
                className="w-full overflow-hidden card-hover group flex flex-col relative transition-all duration-300 cursor-pointer"
                onClick={handleSearch}
                role="button"
                tabIndex={0}
                aria-label={t('artist.searchAria', { name: displayName })}
                onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault()
                        handleSearch()
                    }
                }}
            >
                <div className="relative bg-muted overflow-hidden aspect-[3/4]">
                    {thumbnailUrl && !imageError ? (
                        <Image
                            src={thumbnailUrl}
                            alt={t('artist.artworkAlt', { name: displayName })}
                            fill
                            className="object-cover transition-transform duration-500 group-hover:scale-[1.03]"
                            sizes="(max-width: 640px) 50vw, (max-width: 1024px) 33vw, 20vw"
                            unoptimized
                            loading="lazy"
                            decoding="async"
                            onError={() => setImageError(true)}
                        />
                    ) : (
                        <div className="w-full h-full flex flex-col items-center justify-center gap-1 bg-gradient-to-br from-primary/10 to-muted/50 text-muted-foreground">
                            {imageError ? (
                                <>
                                    <ImageOff className="w-8 h-8 opacity-40" />
                                    <span className="text-xs opacity-60">{t('card.imageUnavailable')}</span>
                                </>
                            ) : (
                                <Palette className="w-12 h-12 opacity-30" />
                            )}
                        </div>
                    )}

                    <div className="absolute top-2 left-2 pointer-events-none">
                        <Badge
                            variant="secondary"
                            className="px-2 py-0.5 text-[10px] font-medium bg-overlay/55 backdrop-blur-sm text-overlay-foreground/95 border-0 flex items-center gap-1"
                        >
                            <Palette className="w-3 h-3" />
                            {providerLabel}
                        </Badge>
                    </div>

                    <div
                        className="absolute top-2 right-2 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <Tooltip>
                            <TooltipTrigger asChild>
                                <Button
                                    size="icon"
                                    variant="secondary"
                                    onClick={handleRemoveClick}
                                    aria-label={t('artist.removeAria', { name: displayName })}
                                    className="glass-effect h-7 w-7 transition-all text-muted-foreground hover:text-destructive-text"
                                >
                                    <Trash2 className="w-3.5 h-3.5" />
                                </Button>
                            </TooltipTrigger>
                            <TooltipContent side="left">{t('artist.remove')}</TooltipContent>
                        </Tooltip>
                    </div>

                    <div className="absolute inset-x-0 bottom-0 p-2.5">
                        <h3 className="text-overlay-foreground font-semibold text-sm leading-tight line-clamp-2 drop-shadow-[0_1px_2px_color-mix(in_oklab,var(--overlay)_90%,transparent)]">
                            {displayName}
                        </h3>
                    </div>
                </div>

                <div className="p-2 flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
                    <Tooltip>
                        <TooltipTrigger asChild>
                            <Button
                                size="sm"
                                variant="secondary"
                                onClick={handleSearch}
                                className="flex-1 h-8 gap-1.5 text-xs"
                                aria-label={t('artist.searchPostsAria', { name: displayName })}
                            >
                                <Search className="w-3.5 h-3.5" />
                                {t('artist.search')}
                            </Button>
                        </TooltipTrigger>
                        <TooltipContent side="top">{t('artist.sendToSearchBar')}</TooltipContent>
                    </Tooltip>
                    <Tooltip>
                        <TooltipTrigger asChild>
                            <Button
                                size="icon"
                                variant="ghost"
                                onClick={handleOpenProvider}
                                className="h-8 w-8 focus-ring"
                                aria-label={t('artist.openOnAria', { name: displayName, provider: providerLabel })}
                            >
                                <ExternalLink className="w-3.5 h-3.5" />
                            </Button>
                        </TooltipTrigger>
                        <TooltipContent side="top">{t('artist.openOn', { provider: providerLabel })}</TooltipContent>
                    </Tooltip>
                </div>
            </Card>
        </motion.div>
    )
}

interface ArtistGridProps {
    artists: SavedArtist[]
    onSearch: (tag: string, provider: string) => void
    onRemove: (provider: string, artistTag: string) => void
}

export function ArtistGrid({ artists, onSearch, onRemove }: ArtistGridProps) {
    const { t } = useI18n()
    if (artists.length === 0) {
        return (
            <div className="flex flex-col items-center justify-center py-16 px-4 text-center">
                <div className="relative mb-4">
                    <div className="absolute inset-0 blur-2xl bg-primary/20 rounded-full" />
                    <Palette className="relative w-16 h-16 text-primary-text/60" strokeWidth={1.5} />
                </div>
                <h3 className="text-lg font-semibold mb-2">{t('artist.emptyTitle')}</h3>
                <p className="text-sm text-muted-foreground max-w-md">
                    {t('artist.emptyBody')}
                </p>
            </div>
        )
    }

    return (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3 sm:gap-4 mb-8">
            <AnimatePresence mode="popLayout">
                {artists.map((artist) => (
                    <ArtistCard
                        key={`${artist.provider}:${artist.artistTag}`}
                        artist={artist}
                        onSearch={onSearch}
                        onRemove={onRemove}
                    />
                ))}
            </AnimatePresence>
        </div>
    )
}
