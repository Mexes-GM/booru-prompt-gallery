import type { BooruPost, SearchOptions as BaseSearchOptions } from '../../../../../lib/booru/types'

export type { BooruPost }

export interface SearchOptions extends BaseSearchOptions {
  /** false → skip tag-category enrichment (caller enriches the batch once). */
  enrich?: boolean
}

export interface IBooruProvider {
  search(options: SearchOptions): Promise<BooruPost[]>
  /** Resolve artist/character/copyright/meta for flat-tag providers; identity otherwise. */
  enrich(posts: BooruPost[]): Promise<BooruPost[]>
}
