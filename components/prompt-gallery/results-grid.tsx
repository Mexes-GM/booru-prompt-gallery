"use client"

import { MasonryGrid } from "@/components/masonry-grid"
import type { BooruPost } from "@/lib/api-client"
import type { CardScale } from "@/hooks/use-gallery-view-state"

interface ResultsGridProps {
  posts: BooruPost[]
  effectiveScale: CardScale
  renderItem: (post: BooruPost, width: number, height: number, index: number) => React.ReactNode
  expandedItemId?: number | string | null
}

/** `renderItem` is passed through unwrapped so its referential stability holds. */
export function ResultsGrid({ posts, effectiveScale, renderItem, expandedItemId }: ResultsGridProps) {
  return (
    <div id="results-anchor" data-tour="results" className="mb-8 min-h-[500px] scroll-mt-20 overflow-x-clip">
      <MasonryGrid
        items={posts}
        scale={effectiveScale}
        renderItem={renderItem}
        expandedItemId={expandedItemId}
      />
    </div>
  )
}
