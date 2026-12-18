import { useEffect, useMemo, useState } from "react"
import type { TagCategory } from "@/lib/tag-classifier"
import { PACK_AXES, slotsOf } from "@/lib/tag-taxonomy"
import type { PackRatingMode } from "@/hooks/use-pack-seed-search"
import { isExplicitTag } from "@/lib/pack/explicit-tags"
import { loadPackVocabulary, loadedPackVocabulary, type PackVocabulary, type VocabularyEntry } from "@/lib/pack/pack-vocabulary"

export type PackAxisFallbacks = Partial<Record<TagCategory, string[]>>

/** Slots never used to top up an SFW pack, whatever each tag's own flag says. */
const SFW_EXCLUDED_SLOTS = new Set(["clothing:underwear", "pose:physiological"])
/** Fallback candidates offered per category (withAxisFallback adds at most 20 of them). */
const FALLBACKS_PER_CATEGORY = 60

/** Explicit tags first; the vocabulary's own NSFW flag is a substring match ("butterfly") so it isn't used for ordering. */
function explicitFirst(entries: VocabularyEntry[]): VocabularyEntry[] {
  return [...entries.filter((e) => isExplicitTag(e[0])), ...entries.filter((e) => !isExplicitTag(e[0]))]
}

/**
 * Safety net for sparse Pack pools: the most-used approved tags of each slot
 * (lib/pack/pack-vocabulary.ts), fetched once while Pack Mode is on. Slots are interleaved so a
 * topped-up pool spans subcategories; SFW skips flagged tags and explicit-prone slots,
 * Questionable skips explicit tags, Explicit gets them first.
 */
export function usePackAxisFallbacks(enabled: boolean, ratingMode: PackRatingMode): PackAxisFallbacks {
  const [vocabulary, setVocabulary] = useState<PackVocabulary | null>(loadedPackVocabulary)

  useEffect(() => {
    if (!enabled || vocabulary) return
    let cancelled = false
    void loadPackVocabulary().then((data) => {
      if (!cancelled && data) setVocabulary(data)
    })
    return () => {
      cancelled = true
    }
  }, [enabled, vocabulary])

  return useMemo(() => {
    if (!vocabulary) return {}
    const sfw = ratingMode === "sfw"
    const out: PackAxisFallbacks = {}
    PACK_AXES.forEach((cat) => {
      const lists = slotsOf(cat)
        .filter((slot) => !(sfw && SFW_EXCLUDED_SLOTS.has(slot)))
        .map((slot) => {
          const entries = vocabulary[slot] ?? []
          if (sfw) return entries.filter((entry) => entry[2] !== 1)
          if (ratingMode === "questionable") return entries.filter((entry) => !isExplicitTag(entry[0]))
          return ratingMode === "explicit" ? explicitFirst(entries) : entries
        })
      const picked: string[] = []
      for (let i = 0; picked.length < FALLBACKS_PER_CATEGORY; i++) {
        let any = false
        for (const list of lists) {
          if (i < list.length) {
            any = true
            picked.push(list[i][0])
          }
        }
        if (!any) break
      }
      if (picked.length > 0) out[cat] = picked.slice(0, FALLBACKS_PER_CATEGORY)
    })
    return out
  }, [vocabulary, ratingMode])
}
