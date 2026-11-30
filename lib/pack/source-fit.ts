/**
 * Whether a post already loaded for a pack belongs to a search of a plan, so a plan change keeps posts that
 * still count (hooks/use-pack-sources.ts). It fits when it comes from the plan's site, at one of its ratings,
 * with every required tag and none excluded. Ordering metatags are ignored; any other term the tags can't
 * confirm (score:, user:, wildcard, OR) means it doesn't fit.
 */
import type { BooruPost, BooruProvider } from '../booru/types'

export interface LoadedPost {
  /** Every tag of the post, as the site spells them (underscores), lower case (postTagSet). */
  tags: ReadonlySet<string>
  provider: BooruProvider
  /** The rating filters it was fetched under ("rating:general"). */
  ratings: readonly string[]
}

interface FitPlan {
  provider: BooruProvider
  ratings: readonly string[]
}

export function postTagSet(post: Pick<BooruPost, 'tag_string' | 'tag_string_character' | 'tag_string_copyright' | 'tag_string_artist' | 'tag_string_meta'>): Set<string> {
  const out = new Set<string>()
  for (const field of [post.tag_string, post.tag_string_character, post.tag_string_copyright, post.tag_string_artist, post.tag_string_meta]) {
    if (!field) continue
    for (const tag of field.split(/\s+/)) if (tag) out.add(tag.toLowerCase())
  }
  return out
}

/** Metatags that order the results and filter nothing. */
const ORDERING = /^(order|sort|random):/i

export function tagsFitSearch(tags: ReadonlySet<string>, searchTags: readonly string[]): boolean {
  for (const raw of searchTags) {
    const term = raw.trim().replace(/\s+/g, '_').toLowerCase()
    if (!term || ORDERING.test(term) || term.startsWith('rating:')) continue
    // Wildcards and OR terms: the post's tags alone can't say.
    if (term.includes('*') || term.startsWith('~') || term.startsWith('{')) return false
    if (term.startsWith('-')) {
      const excluded = term.slice(1)
      if (!excluded || excluded.includes('*') || tags.has(excluded)) return false
      continue
    }
    // A filtering metatag (score:>10, user:name) is no tag of the post: it can't be confirmed.
    if (!tags.has(term)) return false
  }
  return true
}

export function postFitsSearch(post: LoadedPost, search: { tags: readonly string[] }, plan: FitPlan): boolean {
  if (post.provider !== plan.provider) return false
  if (!post.ratings.some((r) => plan.ratings.includes(r))) return false
  return tagsFitSearch(post.tags, search.tags)
}

/** The first of `searches` the post fits (the plan's order is its preference), or -1. */
export function firstFittingSearch(post: LoadedPost, searches: ReadonlyArray<{ tags: readonly string[] }>, plan: FitPlan): number {
  return searches.findIndex((search) => postFitsSearch(post, search, plan))
}
