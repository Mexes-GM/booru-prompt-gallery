"use client"

import { SavedArtistsProvider } from "@/hooks/use-saved-artists"
import { PromptGallery } from "@/components/prompt-gallery/prompt-gallery"

/** The provider lives here, not in the page: it pulls in the Supabase client,
 *  which would otherwise ship ahead of the first paint. */
export function GalleryRoot() {
  return (
    <SavedArtistsProvider>
      <PromptGallery />
    </SavedArtistsProvider>
  )
}
