/**
 * The pause between first-page requests (lib/api-client.ts): at least 1s after the
 * previous one settles, and nothing on top of it when that second has already passed.
 * The clock is simulated, so nothing here waits.
 *
 * Run with: npx ts-node --project __tests__/tsconfig.json __tests__/page1-spacing.verify.ts
 */
import { fetchPostsPage } from "../lib/api-client"

delete process.env.NEXT_PUBLIC_SUPABASE_URL // signed out

let failed = 0
let passed = 0
const assert = (ok: unknown, label: string) => {
  if (ok) passed++
  else { failed++; console.error("FAIL: " + label) }
}

// ── Simulated clock ──
let now = 5000
let systemTime = 1_700_000_000_000
let timers: { at: number; run: () => void }[] = []
performance.now = () => now
Date.now = () => systemTime + now
globalThis.setTimeout = ((run: () => void, ms = 0) => { timers.push({ at: now + ms, run }) }) as unknown as typeof setTimeout
const settle = async () => { for (let i = 0; i < 5; i++) await new Promise((resolve) => setImmediate(resolve)) }
async function advance(ms: number) {
  const end = now + ms
  await settle()
  for (;;) {
    const due = timers.filter((t) => t.at <= end).sort((a, b) => a.at - b.at)[0]
    if (!due) break
    timers = timers.filter((t) => t !== due)
    now = Math.max(now, due.at)
    due.run()
    await settle()
  }
  now = end
}

// ── Simulated site: every answer takes LATENCY ms ──
const LATENCY = 100
let sent: { at: number; tags: string }[] = []
let answers: (() => Response)[] = []
globalThis.fetch = (async (input: string) => {
  sent.push({ at: now, tags: new URL(input, "https://app.test").searchParams.get("tags") ?? "" })
  const answer = answers.shift() ?? (() => new Response("[]"))
  await new Promise<void>((resolve) => setTimeout(resolve, LATENCY))
  return answer()
}) as typeof fetch
const limited = (seconds: number) => () => new Response("{}", { status: 429, headers: { "Retry-After": String(seconds) } })
const networkError = () => { throw new TypeError("Failed to fetch") }

console.error = ((log) => (...args: unknown[]) => { if (args[0] !== "[ApiClient] Fetch Error:") log(...args) })(console.error)

;(async () => {
  type Provider = Parameters<typeof fetchPostsPage>[0]["provider"]
  const search = (tags: string, provider: Provider = "gelbooru") => {
    fetchPostsPage({ tags, ratingFilter: "all", order: "recent", provider, hasPrompt: false, scoreTier: "off" }).catch(() => {})
  }
  /** Starts a case long after the previous one, and returns when it started. */
  const begin = async () => {
    await advance(60_000)
    sent = []
    answers = []
    return now
  }
  const times = (start: number) => sent.map((r) => r.at - start).join()

  let start = now
  search("first")
  await advance(0)
  assert(times(start) === "0", `the first search goes at once (${times(start)})`)

  for (const provider of ["gelbooru", "danbooru", "rule34"] as const) {
    start = await begin()
    search(`late_${provider}`, provider)
    await advance(5000)
    assert(times(start) === "0", `${provider}: a search long after the last one goes at once (${times(start)})`)
  }

  start = await begin()
  search("a")
  await advance(LATENCY + 400)
  search("b")
  await advance(5000)
  assert(times(start) === "0,1100", `400ms after the last answer, only the rest of the second is waited (${times(start)})`)

  start = await begin()
  for (const tags of ["a1", "b1", "c1", "d1"]) search(tags)
  await advance(10_000)
  assert(times(start) === "0,1100,2200,3300", `a burst keeps 1s after each answer (${times(start)})`)
  assert(sent.map((r) => r.tags).join() === "a1,b1,c1,d1", "a burst keeps its order, one request each")

  // The system clock jumps an hour ahead right after an answer, then an hour back.
  for (const jump of [3_600_000, -3_600_000]) {
    start = await begin()
    search(`clock_a${jump}`)
    await advance(LATENCY)
    systemTime += jump
    search(`clock_b${jump}`, "rule34")
    await advance(jump > 0 ? 5000 : 3_700_000)
    const gap = sent[1].at - sent[0].at
    assert(jump > 0 ? gap === 1100 : gap >= 1100, `a system clock change doesn't shorten the gap (${gap})`)
  }

  start = await begin()
  answers = [networkError, networkError]
  search("down")
  search("after_down")
  await advance(20_000)
  // Sent at 0, retried 2s after failing, fails again at 2200.
  assert(times(start) === "0,2100,3200", `a failed search is followed 1s after it gave up (${times(start)})`)

  start = await begin()
  answers = [limited(7)]
  search("limited")
  search("after_limited")
  await advance(20_000)
  assert(times(start) === "0,7100,8200", `Retry-After holds the next search too (${times(start)})`)

  start = await begin()
  answers = [limited(7), limited(7)]
  search("still_limited")
  await advance(7200 + 3000)
  search("after_still_limited")
  await advance(20_000)
  assert(times(start) === "0,7100,11200", `still limited after the retry: the next search waits a full second (${times(start)})`)

  console.log(`${passed} passed, ${failed} failed`)
  process.exit(failed > 0 ? 1 : 0)
})()
