/** Collapses near-duplicate posts in Pack Mode's pool, so a series of the same outfit doesn't count as many votes. */
import type { BooruPost } from "../booru/types"
import { splitTags } from "../utils/tag-utils"

/** Share of tags two posts must have in common (Jaccard) to count as one. */
const NEAR_DUPLICATE_THRESHOLD = 0.8
/** Posts with fewer tags than this are never collapsed — too little to compare. */
const MIN_TAGS_TO_COMPARE = 8

function jaccard(a: Set<string>, b: Set<string>): number {
  let shared = 0
  const [small, large] = a.size <= b.size ? [a, b] : [b, a]
  small.forEach((tag) => { if (large.has(tag)) shared++ })
  return shared / (a.size + b.size - shared)
}

/** True when `post` is a near-copy of one of `others`, whatever their characters. */
export function isNearDuplicateOfAny(post: BooruPost, others: readonly BooruPost[], threshold = NEAR_DUPLICATE_THRESHOLD): boolean {
  const tags = new Set(splitTags(post.tag_string || ""))
  if (tags.size < MIN_TAGS_TO_COMPARE) return false
  return others.some((other) => jaccard(tags, new Set(splitTags(other.tag_string || ""))) >= threshold)
}

/** Keeps the first post of each near-identical group (order preserved). Only posts with the same character tags are compared, to stay well under quadratic. */
export function collapseNearDuplicates(posts: BooruPost[], threshold = NEAR_DUPLICATE_THRESHOLD): BooruPost[] {
  const keptByCharacter = new Map<string, Set<string>[]>()
  const out: BooruPost[] = []
  for (const post of posts) {
    const tags = new Set(splitTags(post.tag_string || ""))
    if (tags.size < MIN_TAGS_TO_COMPARE) {
      out.push(post)
      continue
    }
    const character = splitTags(post.tag_string_character || "").sort().join(" ")
    const kept = keptByCharacter.get(character) ?? []
    if (kept.some((other) => jaccard(tags, other) >= threshold)) continue
    kept.push(tags)
    keptByCharacter.set(character, kept)
    out.push(post)
  }
  return out
}
