/** Re-roll one prompt: picks the first candidate that is not an exact or near-duplicate of the other shown prompts. */
import type { PackPrompt } from './pack-generator'
import { NearDuplicateFilter, DEFAULT_SIMILARITY_THRESHOLD } from './prompt-similarity'

/**
 * @param candidates Raw output of generatePackPrompts (pre-clean).
 * @param others The current prompts' text, excluding the one being replaced.
 * @param clean Raw tags in, cleaned prompt (null if rejected) out.
 * @param lockedTags Ignored when comparing similarity, as in regenerate's NearDuplicateFilter.
 */
export function pickReplacement(
  candidates: PackPrompt[],
  others: string[],
  clean: (tags: string[]) => string | null,
  lockedTags: string[],
  threshold: number = DEFAULT_SIMILARITY_THRESHOLD
): PackPrompt | null {
  const seenExact = new Set(others)
  const dupFilter = new NearDuplicateFilter(threshold, lockedTags)
  others.forEach((other) => dupFilter.tryAccept(other))

  for (const raw of candidates) {
    const tags = raw.prompt.split(',').map((t) => t.trim()).filter(Boolean)
    const prompt = clean(tags)
    if (!prompt || seenExact.has(prompt)) continue
    if (!dupFilter.tryAccept(prompt)) continue
    return { prompt, values: raw.values, tagSlots: raw.tagSlots }
  }
  return null
}
