/**
 * Taxonomy slots looked up on demand for tags the static overrides don't cover. Each builder owns its own
 * enricher so one builder's lookups never re-render the other.
 */

/** Fetches the slots of `names`; `onFailed` gets the names whose lookup failed (asked again later). */
export type TagSlotFetch = (names: string[], onFailed: (failed: string[]) => void) => Promise<Record<string, string>>

export interface TagSlotEnricher {
  /** Slots fetched so far (a new object after each lookup that brought something). */
  fetched: () => Record<string, string>
  /** Looks up tags not in `known` nor already fetched or asked. Resolves true if any slot arrived; failed tags can be asked again. */
  enrich: (tags: readonly string[], known: Readonly<Record<string, string>>) => Promise<boolean>
}

export function createTagSlotEnricher(fetch: TagSlotFetch, onChange: (fetched: Record<string, string>) => void): TagSlotEnricher {
  let fetched: Record<string, string> = {}
  const requested = new Set<string>()
  return {
    fetched: () => fetched,
    enrich: async (tags, known) => {
      const missing = tags.filter((t) => !requested.has(t) && !known[t] && !fetched[t])
      if (missing.length === 0) return false
      missing.forEach((t) => requested.add(t))
      try {
        // Failed tags are asked again on the next pass.
        const found = await fetch(missing, (failed) => {
          failed.forEach((name) => {
            requested.delete(name)
            requested.delete(name.replace(/_/g, ' '))
          })
        })
        if (Object.keys(found).length === 0) return false
        fetched = { ...fetched, ...found }
        onChange(fetched)
        return true
      } catch {
        // Best-effort: heuristics and the snapshot still classify these tags.
        missing.forEach((t) => requested.delete(t))
        return false
      }
    },
  }
}

/** The slots in use: the fetched ones under the static overrides (which win on conflict). */
export function withFetchedSlots(overrides: Record<string, string>, fetched: Record<string, string>): Record<string, string> {
  return Object.keys(fetched).length === 0 ? overrides : { ...fetched, ...overrides }
}
