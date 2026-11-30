/**
 * "Min tags per prompt" helpers (pure). A prompt's size is the locked base plus, per varying axis,
 * `count` picks of `tagsPerPick` tags each.
 */
import type { TagCategory } from "../tag-classifier"

export interface AxisBudget {
  /** Picks per prompt currently requested for this axis (0 = axis off). */
  count: number
  /** Most picks this axis can take per prompt (pool size / slot constraints). */
  cap: number
  tagsPerPick: number
}

export function estimateTagsPerPrompt(
  lockedCount: number,
  axes: Partial<Record<TagCategory, AxisBudget>>
): number {
  let total = lockedCount
  for (const axis of Object.values(axes)) {
    if (!axis || axis.count <= 0) continue
    total += Math.min(axis.count, axis.cap) * axis.tagsPerPick
  }
  return Math.round(total)
}

/** Raises pick counts one at a time, round-robin (fewest picks first), until the estimate reaches `minTotal` or all active axes are capped. Axes at 0 are never touched: "Off" is a user choice. */
export function raiseCountsForMinTotal(
  minTotal: number,
  lockedCount: number,
  axes: Partial<Record<TagCategory, AxisBudget>>
): Partial<Record<TagCategory, number>> {
  const counts: Partial<Record<TagCategory, number>> = {}
  const entries = Object.entries(axes) as Array<[TagCategory, AxisBudget | undefined]>
  entries.forEach(([cat, axis]) => {
    if (axis) counts[cat] = Math.min(axis.count, axis.cap)
  })
  if (minTotal <= 0) return counts

  const current = () =>
    entries.reduce((sum, [cat, axis]) => (axis ? sum + (counts[cat] ?? 0) * axis.tagsPerPick : sum), lockedCount)

  const growable = () =>
    entries.filter(([cat, axis]) => axis && axis.count > 0 && (counts[cat] ?? 0) < axis.cap)

  while (current() < minTotal) {
    const candidates = growable()
    if (candidates.length === 0) break
    // Axis with the fewest picks so far gets the next one (ties: taxonomy order).
    candidates.sort((a, b) => (counts[a[0]] ?? 0) - (counts[b[0]] ?? 0))
    const [cat] = candidates[0]
    counts[cat] = (counts[cat] ?? 0) + 1
  }
  return counts
}
