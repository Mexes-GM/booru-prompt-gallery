/**
 * Near-duplicate prompt detection for Bulk Send and Pack Mode: Jaccard similarity over each prompt's tag set
 * (weights/brackets stripped; lowercase, underscores as spaces so "blue_eyes" and "blue eyes" match). Pure, no React/DOM.
 */

/** Strip weighting syntax ("(tag:1.2)", "((tag))", "[tag]") down to the bare tag text. */
function stripWeightSyntax(rawTag: string): string {
  let tag = rawTag.trim()
  // Brackets come off first: the weight number lives inside them ("(blue_eyes:1.3)").
  tag = tag.replace(/^[([{<]+/, "").replace(/[)\]}>]+$/, "")
  // Drop a trailing ":<number>" weight left exposed after unwrapping.
  tag = tag.replace(/:\s*[\d.]+\s*$/, "")
  // Second unwrap pass for a weight still wrapped in an inner bracket layer, e.g. "((tag):1.2)".
  tag = tag.replace(/^[([{<]+/, "").replace(/[)\]}>]+$/, "")
  return tag.trim()
}

function normalizeTagForSimilarity(rawTag: string): string {
  return stripWeightSyntax(rawTag).toLowerCase().replace(/_/g, " ").trim()
}

/** Comma-separated prompt to a normalized, deduped tag set. */
export function promptToTagSet(prompt: string): Set<string> {
  const tags = prompt
    .split(",")
    .map(normalizeTagForSimilarity)
    .filter(Boolean)
  return new Set(tags)
}

/** Jaccard similarity |intersection| / |union| in [0, 1]; two empty sets count as 1 (rare: callers filter empty prompts upstream). */
export function jaccardSimilarity(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 && b.size === 0) return 1
  if (a.size === 0 || b.size === 0) return 0

  let intersectionSize = 0
  for (const tag of a) {
    if (b.has(tag)) intersectionSize++
  }
  const unionSize = a.size + b.size - intersectionSize
  return unionSize === 0 ? 1 : intersectionSize / unionSize
}

/** Default similarity threshold above which two prompts are considered near-duplicates. */
export const DEFAULT_SIMILARITY_THRESHOLD = 0.85

/** Incremental near-duplicate filter: accepted prompts are remembered, so later candidates are compared against all of them, not just adjacent ones. */
export class NearDuplicateFilter {
  private readonly threshold: number
  private readonly acceptedTagSets: Set<string>[] = []
  private readonly ignored: Set<string>

  /** `ignoreTags` (tags every candidate shares, e.g. the locked base) are left out: a large shared base would drown the varying part (30 shared + 1 differing scores ~0.94). */
  constructor(threshold: number = DEFAULT_SIMILARITY_THRESHOLD, ignoreTags: Iterable<string> = []) {
    this.threshold = threshold
    this.ignored = new Set(Array.from(ignoreTags, normalizeTagForSimilarity))
  }

  /** Records and returns true if the prompt is not a near-duplicate of an accepted one. */
  tryAccept(prompt: string): boolean {
    const tagSet = promptToTagSet(prompt)
    this.ignored.forEach((tag) => tagSet.delete(tag))
    for (const existing of this.acceptedTagSets) {
      if (jaccardSimilarity(tagSet, existing) >= this.threshold) return false
    }
    this.acceptedTagSets.push(tagSet)
    return true
  }
}
