import type { FavoriteItem } from "@/lib/favorites/cache"

/** Ids per request: keeps the URL near 6 KB and the answer under PostgREST's default 1000-row page. */
export const LOOKUP_IDS = 500
/** Lists up to this many ids per provider load in one step; longer ones appear as they arrive. */
export const SINGLE_STEP_IDS = 1000
/** Ids in the first step of a long list, so a slow connection shows the first cards early. */
export const FIRST_LOOKUP_IDS = 60
const PARALLEL_LOOKUPS = 4
/** Slower than this for the first step: one request at a time, else all the answers arrive together at the end. */
const SLOW_FIRST_STEP_MS = 1000
/** Failed requests after which the shared cache counts as down and the remaining lookups are skipped. */
const MAX_FAILED_LOOKUPS = 2

export interface CacheLookup {
  provider: string
  ids: number[]
}

export interface CacheLookupPlan {
  first: CacheLookup[]
  rest: CacheLookup[]
}

export function groupByProvider(items: FavoriteItem[]): Map<string, FavoriteItem[]> {
  const groups = new Map<string, FavoriteItem[]>()
  items.forEach(f => {
    const group = groups.get(f.provider)
    if (group) group.push(f)
    else groups.set(f.provider, [f])
  })
  return groups
}

/** Requests of `size` ids per provider, each twice as large as the one before up to LOOKUP_IDS. */
function toLookups(items: FavoriteItem[], size: number): CacheLookup[] {
  const lookups: CacheLookup[] = []
  groupByProvider(items).forEach((group, provider) => {
    const ids = group.map(f => f.id)
    for (let start = 0, count = size; start < ids.length; start += count, count = Math.min(count * 2, LOOKUP_IDS)) {
      lookups.push({ provider, ids: ids.slice(start, start + count) })
    }
  })
  return lookups
}

/** Splits the ids to look up into requests, all of them in `first` unless a provider has a long list. */
export function planCacheLookups(items: FavoriteItem[]): CacheLookupPlan {
  const isLong = [...groupByProvider(items).values()].some(group => group.length > SINGLE_STEP_IDS)
  if (!isLong) return { first: toLookups(items, LOOKUP_IDS), rest: [] }
  return {
    first: toLookups(items.slice(0, FIRST_LOOKUP_IDS), FIRST_LOOKUP_IDS),
    rest: toLookups(items.slice(FIRST_LOOKUP_IDS), FIRST_LOOKUP_IDS * 2),
  }
}

/**
 * Runs `first` together, then `rest` a few at a time. `lookup` resolves to false (or rejects) when
 * its request failed: the others still run, unless all of `first` or several of `rest` fail.
 */
export async function runCacheLookups(
  { first, rest }: CacheLookupPlan,
  lookup: (request: CacheLookup) => Promise<boolean>,
  signal?: AbortSignal,
): Promise<void> {
  const run = (request: CacheLookup) => lookup(request).catch(() => false)

  const startedAt = Date.now()
  const firstResults = await Promise.all(first.map(run))
  if (!firstResults.includes(true)) return
  const parallel = Date.now() - startedAt > SLOW_FIRST_STEP_MS ? 1 : PARALLEL_LOOKUPS

  let next = 0
  let failed = 0
  const worker = async () => {
    while (next < rest.length && failed < MAX_FAILED_LOOKUPS && !signal?.aborted) {
      if (await run(rest[next++])) continue
      failed++
      // The requests in flight tell whether the cache is down: do not send another one meanwhile.
      if (parallel > 1) return
    }
  }
  await Promise.all(Array.from({ length: parallel }, worker))
}
