/**
 * Concurrency of the Worker's request coalescing (workers/booru-image-proxy/src/lib/coalesce.ts):
 * requests for the same key share one fetch, and none is left waiting or without data when the
 * one that fetches fails, dies or can't store its result.
 *
 * Run with: npx ts-node --project __tests__/tsconfig.json __tests__/worker-coalesce.verify.ts
 */
import assert from "node:assert/strict"
import { coalesce, peekCache } from "../workers/booru-image-proxy/src/lib/coalesce"
import type { Redis } from "../workers/booru-image-proxy/src/lib/redis"

// The clock runs 20 times faster: 300 ms between polls become 15.
const SPEED = 20
const realSetTimeout = globalThis.setTimeout
globalThis.setTimeout = ((fn: () => void, ms = 0) => realSetTimeout(fn, ms / SPEED)) as typeof setTimeout
const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

/** Runs each command at once, as Redis does, after `latency()` ms on the way there and back. */
class FakeRedis implements Redis {
  store = new Map<string, string>()
  commands: string[] = []
  refuseData = false
  constructor(private latency: () => number = () => 5) {}

  private async run<T>(name: string, command: () => T): Promise<T> {
    await wait(this.latency())
    this.commands.push(name)
    const reply = command()
    await wait(this.latency())
    return reply
  }
  get(key: string) {
    return this.run("GET", () => this.store.get(key) ?? null)
  }
  set(key: string, value: string, opts?: { ex?: number; nx?: boolean }) {
    return this.run("SET", () => {
      assert.ok(opts?.ex, "every key expires")
      if (opts?.nx && this.store.has(key)) return false
      if (!opts?.nx && this.refuseData) return false
      this.store.set(key, value)
      return true
    })
  }
  del(key: string) {
    return this.run("DEL", () => void this.store.delete(key))
  }
  incr(): Promise<number> { throw new Error("unused") }
  incrWithExpire(): Promise<number> { throw new Error("unused") }
  expire(): Promise<void> { throw new Error("unused") }
  eval(): Promise<unknown> { throw new Error("unused") }
}

let passed = 0
const check = async (name: string, fn: () => Promise<void>) => {
  try {
    await fn()
    passed++
  } catch (err) {
    console.error(`FAIL: ${name}`)
    throw err
  }
}

async function main() {
  await check("a lone request spends two commands and leaves the data", async () => {
    const redis = new FakeRedis()
    assert.deepEqual(await coalesce(redis, "k", async () => [1], 600), [1])
    assert.equal(redis.commands.join(), "SET,SET")
    assert.deepEqual(await peekCache(redis, "k"), [1])
  })

  await check("20 requests at once share one fetch", async () => {
    const redis = new FakeRedis()
    let fetches = 0
    const fetcher = async () => { fetches++; await wait(1500); return { id: fetches } }
    const results = await Promise.all(Array.from({ length: 20 }, () => coalesce(redis, "k", fetcher, 600)))
    assert.equal(fetches, 1)
    for (const result of results) assert.deepEqual(result, { id: 1 })
  })

  await check("data stored after the peek is used, not fetched again", async () => {
    const redis = new FakeRedis()
    assert.equal(await peekCache(redis, "k"), null)
    await coalesce(redis, "k", async () => "first", 600)
    assert.equal(await coalesce(redis, "k", async () => "second", 600), "first")
  })

  await check("a fetch in progress is not data for a peek", async () => {
    const redis = new FakeRedis()
    const pending = coalesce(redis, "k", async () => { await wait(1000); return "data" }, 600)
    await wait(300)
    assert.equal(redis.store.size, 1)
    assert.equal(await peekCache(redis, "k"), null)
    assert.equal(await pending, "data")
  })

  await check("when the fetch fails, one waiting request takes over for the rest", async () => {
    const redis = new FakeRedis()
    let fetches = 0
    const fetcher = async () => {
      const mine = ++fetches
      await wait(800)
      if (mine === 1) throw new Error("upstream down")
      return mine
    }
    const results = await Promise.allSettled(Array.from({ length: 10 }, () => coalesce(redis, "k", fetcher, 600)))
    assert.equal(fetches, 2)
    assert.equal(results.filter((r) => r.status === "rejected").length, 1, "only the request that failed reports it")
    for (const r of results) if (r.status === "fulfilled") assert.equal(r.value, 2)
  })

  await check("a failed fetch leaves nothing behind", async () => {
    const redis = new FakeRedis()
    await assert.rejects(coalesce(redis, "k", async () => { throw new Error("upstream down") }, 600), /upstream down/)
    assert.equal(redis.store.size, 0)
  })

  await check("a claim nobody releases delays the others about 5 s, not forever", async () => {
    const redis = new FakeRedis()
    void coalesce(redis, "k", () => new Promise<string>(() => {}), 600)
    await wait(100)
    const start = Date.now()
    assert.equal(await coalesce(redis, "k", async () => "own", 600), "own")
    const ms = (Date.now() - start) * SPEED
    assert.ok(ms >= 5000, `waits for the other request first (${ms} ms)`)
    assert.ok(redis.commands.length < 25, `few commands while waiting (${redis.commands.length})`)
  })

  await check("a result that can't be stored still reaches its request", async () => {
    const redis = new FakeRedis()
    redis.refuseData = true
    assert.equal(await coalesce(redis, "k", async () => "data", 600), "data")
  })

  await check("random timings: never two fetches at once, and everyone gets the data", async () => {
    let state = 7
    const random = () => (state = (state * 48271) % 2147483647) / 2147483647
    await Promise.all(Array.from({ length: 150 }, async (_, round) => {
      const redis = new FakeRedis(() => random() * 120)
      let running = 0
      let fetches = 0
      const failures = round % 3
      const fetcher = async () => {
        const mine = ++fetches
        assert.equal(++running, 1, `round ${round}: one fetch at a time`)
        await wait(random() * 600)
        running--
        if (mine <= failures) throw new Error("upstream down")
        return "data"
      }
      const results = await Promise.allSettled(Array.from({ length: 8 }, async () => {
        await wait(random() * 1500)
        return (await peekCache<string>(redis, "k")) ?? coalesce(redis, "k", fetcher, 600)
      }))
      assert.equal(fetches, failures + 1, `round ${round}: one good fetch`)
      assert.equal(results.filter((r) => r.status === "rejected").length, failures, `round ${round}: failures`)
      assert.ok(results.every((r) => r.status === "rejected" || r.value === "data"), `round ${round}: data`)
      assert.equal(await peekCache(redis, "k"), "data", `round ${round}: the data stays`)
    }))
  })

  console.log(`${passed} passed`)
}

main().then(() => process.exit(0), (err) => {
  console.error(err)
  process.exit(1)
})
