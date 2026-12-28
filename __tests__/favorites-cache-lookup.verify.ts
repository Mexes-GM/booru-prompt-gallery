/**
 * Verification tests for loading many favorites from the shared post cache
 * (lib/favorites/cache-lookup.ts and hooks/use-booru-posts-by-ids.ts).
 *
 * Regression: all ids went into one request. A long list made the URL too long or
 * the answer was cut at PostgREST's page size, and every post left out was fetched
 * again from the booru.
 *
 * Run with: npm test -- favorites-cache-lookup
 */
import type { BooruPost } from "../lib/booru/types"
import {
  LOOKUP_IDS,
  SINGLE_STEP_IDS,
  planCacheLookups,
  runCacheLookups,
  type CacheLookup,
} from "../lib/favorites/cache-lookup"

let passed = 0
let failed = 0

function assert(condition: boolean, label: string) {
  if (condition) {
    passed++
  } else {
    failed++
    console.error(`FAIL: ${label}`)
  }
}

function assertDeepEqual(actual: unknown, expected: unknown, label: string) {
  const a = JSON.stringify(actual)
  const e = JSON.stringify(expected)
  assert(a === e, `${label} (got ${a?.slice(0, 200)}, expected ${e?.slice(0, 200)})`)
}

// Not in id order, as in a real list (newest favorite first).
const favs = (count: number, provider = "danbooru") =>
  Array.from({ length: count }, (_, i) => ({ provider, id: 1_000_000 + ((i * 7919) % 100_003) }))
const sizes = (lookups: CacheLookup[]) => lookups.map(l => l.ids.length)

// ── request plan ──
{
  const small = planCacheLookups(favs(3))
  assertDeepEqual(small, { first: [{ provider: "danbooru", ids: favs(3).map(f => f.id) }], rest: [] }, "small list: one request with every id")
  const stepSizes = (count: number) => {
    const { first, rest } = planCacheLookups(favs(count))
    return [sizes(first), sizes(rest)]
  }
  assertDeepEqual(stepSizes(LOOKUP_IDS), [[500], []], "a full request is not split")
  assertDeepEqual(stepSizes(LOOKUP_IDS + 1), [[500, 1], []], "one id over: two requests in the same step")
  assertDeepEqual(stepSizes(SINGLE_STEP_IDS), [[500, 500], []], "last size that loads in one step")
  assertDeepEqual(stepSizes(SINGLE_STEP_IDS + 1), [[60], [120, 240, 480, 101]], "long list: a small first step, then growing requests")

  for (const count of [SINGLE_STEP_IDS, SINGLE_STEP_IDS + 1, 1400, 1401, 10_000]) {
    const { first, rest } = planCacheLookups(favs(count))
    assertDeepEqual([...first, ...rest].flatMap(l => l.ids), favs(count).map(f => f.id), `${count} ids: each asked once, in order`)
    assert([...first, ...rest].every(l => l.ids.length > 0 && l.ids.length <= LOOKUP_IDS), `${count} ids: every request within the limit`)
  }

  const twoSmall = planCacheLookups([...favs(400), ...favs(400, "e621")])
  assertDeepEqual([twoSmall.first.map(l => l.provider), twoSmall.rest], [["danbooru", "e621"], []], "small providers: one request each")
  const mixed = planCacheLookups([...favs(30, "e621"), ...favs(1200)])
  assertDeepEqual(mixed.first.map(l => [l.provider, l.ids.length]), [["e621", 30], ["danbooru", 30]], "the first ids of the list go first, whatever the provider")
}

// ── the hook's fetcher, with React, SWR and the network replaced ──
type Lookup = { provider: string; ids: number[] }
let lookups: Lookup[] = []
let booruIds: number[][] = []
let upserts: number[][] = []
let progress: { loaded: number; total: number }[] = []
let shown: BooruPost[] | undefined
let answer: (lookup: Lookup) => { data: unknown[] | null; error: unknown }
let runFetcher: () => Promise<BooruPost[]>

const row = (provider: string, id: number) => ({
  provider, post_id: id, file_url: `https://img.test/${id}.jpg`, large_file_url: null, preview_file_url: null,
  rating: "g", score: 1, image_width: 10, image_height: 20,
  tag_string: { artist: ["someone"], general: ["sky"], character: [], copyright: [] },
  tag_string_artist: "someone", tag_string_character: null, tag_string_copyright: null, tag_string_meta: null, ai_metadata: null,
})
const allRows = ({ provider, ids }: Lookup) => ({ data: ids.map(id => row(provider, id)), error: null })

const supabase = {
  auth: { getSession: async () => ({ data: { session: {} } }) },
  from: () => {
    const lookup: Lookup = { provider: "", ids: [] }
    const query = {
      select: () => query,
      eq: (_: string, provider: string) => { lookup.provider = provider; return query },
      in: (_: string, ids: number[]) => { lookup.ids = ids; return query },
      then: (resolve: (value: unknown) => void) => { lookups.push(lookup); resolve(answer(lookup)) },
      upsert: async (rows: { post_id: number }[]) => { upserts.push(rows.map(r => r.post_id)); return { error: null } },
    }
    return query
  },
}

function replaceModule(request: string, exports: object) {
  const file = require.resolve(request)
  require.cache[file] = { id: file, filename: file, loaded: true, exports } as unknown as NodeJS.Module
}
replaceModule("react", {
  useState: (initial: unknown) => [initial, (next: unknown) => { if (typeof next !== "function") progress.push(next as (typeof progress)[number]) }],
  useRef: (current: unknown) => ({ current }),
  useEffect: () => {},
  startTransition: (run: () => void) => run(),
})
replaceModule("swr", {
  __esModule: true,
  default: (key: string, fetcher: (key: string) => Promise<BooruPost[]>) => { runFetcher = () => fetcher(key); return {} },
  mutate: (_: string, posts: BooruPost[]) => { shown = posts },
  useSWRConfig: () => ({ cache: new Map() }),
})
replaceModule("@/hooks/use-api-status", { useApiStatus: () => ({ reportError: () => {} }) })
replaceModule("@/lib/supabase/client", { createClient: () => supabase })
replaceModule("@/lib/error-context", { addFavoritesBreadcrumb: () => {}, setFavoritesContext: () => {} })

globalThis.fetch = (async (url: string) => {
  const ids = new URL(url).searchParams.get("tags")!.replace("id:", "").split(",").map(Number)
  booruIds.push(ids)
  return Response.json(ids.map(id => ({ id, file_url: `https://img.test/${id}.jpg`, tag_string: "someone sky", tag_string_artist: "someone" })))
}) as typeof fetch
console.log = () => {}
console.warn = () => {}

async function load(items: ReturnType<typeof favs>, respond: typeof answer) {
  lookups = []; booruIds = []; upserts = []; progress = []; shown = undefined; answer = respond
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- loaded after the modules above are replaced
  const { useBooruPostsByIds } = require("../hooks/use-booru-posts-by-ids") as typeof import("../hooks/use-booru-posts-by-ids")
  // eslint-disable-next-line react-hooks/rules-of-hooks -- React is replaced above: this only hands over the fetcher
  useBooruPostsByIds(items)
  const returned = await runFetcher()
  await new Promise(resolve => setImmediate(resolve))
  // SWR ignores what the fetcher returns once mutate() changed the same key.
  return (shown ?? returned).map(p => p.id)
}

async function main() {
  // Small list: one request, nothing else.
  {
    const items = favs(200)
    const ids = await load(items, allRows)
    assertDeepEqual(ids, items.map(f => f.id), "small list: posts in favorites order")
    assertDeepEqual([lookups.length, booruIds.length, upserts.length], [1, 0, 0], "small list: one lookup, no booru request, nothing saved")
    assert(shown === undefined, "small list: no partial grid update")
    assertDeepEqual(progress, [{ loaded: 200, total: 200 }], "small list: progress")
  }

  // More than one page of ids, all cached.
  {
    const items = favs(2300)
    const ids = await load(items, allRows)
    assertDeepEqual(ids, items.map(f => f.id), "2300 cached: posts in favorites order")
    assertDeepEqual([booruIds.length, upserts.length], [0, 0], "2300 cached: no booru request, nothing saved")
    assert(progress.every((p, i) => p.loaded <= p.total && p.loaded >= (progress[i - 1]?.loaded ?? 0)), "2300 cached: progress never goes back or above the total")
    assertDeepEqual(progress.at(-1), { loaded: 2300, total: 2300 }, "2300 cached: progress ends complete")
  }

  // One request fails: only its ids go to the booru, and only those are saved.
  for (const count of [540, 1440]) {
    const items = favs(count)
    const missing = items.slice(-40).map(f => f.id)
    const ids = await load(items, l => (l.ids.includes(missing[0]) ? { data: null, error: { message: "down" } } : allRows(l)))
    assertDeepEqual(booruIds, [missing], "failed request: only its ids are fetched from the booru")
    assertDeepEqual(upserts, [missing], "failed request: only fetched posts are saved")
    assertDeepEqual(ids, items.map(f => f.id), "failed request: the grid is complete and in order")
    assertDeepEqual(progress.at(-1), { loaded: count, total: count }, "failed request: progress ends at the total")
  }

  // The same post twice in a long list: the count falls short, the grid must not.
  {
    const items = favs(1500)
    items.push(items[0])
    const ids = await load(items, allRows)
    assertDeepEqual(ids, items.map(f => f.id), "repeated post: hits held back by the throttle are shown")
  }

  // ── stopping early ──
  const large = planCacheLookups(favs(10_000))
  let calls = 0
  await runCacheLookups(large, async () => { calls++; return false })
  assertDeepEqual(calls, 1, "cache down from the start: the rest is not tried")

  calls = 0
  await runCacheLookups(large, async () => { if (++calls > 1) throw new Error("offline"); return true })
  assertDeepEqual(calls, 5, "cache lost midway: nothing is sent after the four requests in flight")

  calls = 0
  await runCacheLookups(large, async () => ++calls !== 2)
  assertDeepEqual(calls, 1 + large.rest.length, "one failed request: all the others still run")

  calls = 0
  const controller = new AbortController()
  await runCacheLookups(large, async () => { if (++calls === 3) controller.abort(); return true }, controller.signal)
  assert(calls <= 5, "aborted: no new requests")

  process.stdout.write(`${passed} passed, ${failed} failed\n`)
  process.exit(failed > 0 ? 1 : 0)
}

void main()
