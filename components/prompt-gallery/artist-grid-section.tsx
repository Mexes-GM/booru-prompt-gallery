"use client"

import { ArtistGrid } from "@/components/prompt-gallery/artist-card"
import type { SavedArtist } from "@/hooks/use-saved-artists"

interface ArtistGridSectionProps {
  show: boolean
  artists: SavedArtist[]
  onSearch: (tag: string, provider?: string) => void
  onRemove: (provider: string, artistTag: string) => void
}

/** The saved-artists grid of the "Artists" virtual favorites folder. */
export function ArtistGridSection({ show, artists, onSearch, onRemove }: ArtistGridSectionProps) {
  if (!show) return null

  return (
    <div className="mb-8 min-h-[500px] mt-4">
      <ArtistGrid
        artists={artists}
        onSearch={onSearch}
        onRemove={onRemove}
      />
    </div>
  )
}
