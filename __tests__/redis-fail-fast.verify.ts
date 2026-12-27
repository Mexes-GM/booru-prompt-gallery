/**
 * Verification script for the Worker's Redis fail-fast path
 * (workers/booru-image-proxy/src/lib/redis.ts + coalesce.ts):
 *   - an Upstash write rejected with 400 (quota exhausted) must not send
 *     coalesce() into its 5.1s loser poll — it fetches directly
 *   - after a failure getRedis() returns null for the cooldown, so routes take
 *     their no-Redis path without spending more Upstash calls
 *   - a thrown fetch (network error / timeout) is turned into a non-ok
 *     response instead of propagating
 *   - a healthy Redis still coalesces normally
 *   - keys keep every character of the search (`/`, `?`, `#`, `%`)
 *   - a seeded page (Shuffle) spends no command on the shared cache
 *
 * Run with: npx ts-node --project __tests__/tsconfig.json __tests__/redis-fail-fast.verify.ts
 */
import { getRedis, isRedisDown, resetRedisHealth } from '../workers/booru-image-proxy/src/lib/redis'
import { coalesce } from '../workers/booru-image-proxy/src/lib/coalesce'
import { postsHandler } from '../workers/booru-image-proxy/src/routes/posts'
import type { Env } from '../workers/booru-image-proxy/src/types'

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

const env = { UPSTASH_REDIS_REST_URL: 'https://redis.test', UPSTASH_REDIS_REST_TOKEN: 't' } as Env

// Upstash on an exhausted free tier: reads answer, writes get 400.
function mockQuotaExhausted(): { calls: number } {
  const log = { calls: 0 }
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    log.calls++
    const url = String(input)
    const command = init?.body ? (JSON.parse(String(init.body)) as string[])[0] : new URL(url).pathname.split('/')[1]
    const isWrite = command.toUpperCase() !== 'GET'
    if (isWrite) {
      return new Response(JSON.stringify({ error: 'ERR max requests limit exceeded. Limit: 500000, Usage: 500000.' }), { status: 400 })
    }
    return new Response(JSON.stringify({ result: null }), { status: 200 })
  }) as typeof fetch
  return log
}

async function main() {
  // ── Quota exhausted: coalesce fetches directly, no 5s poll ──
  {
    resetRedisHealth()
    mockQuotaExhausted()
    const redis = getRedis(env)
    assert(redis !== null, 'Redis is used while healthy')
    let fetches = 0
    const start = Date.now()
    const result = await coalesce(redis, 'posts:test', async () => { fetches++; return [1, 2, 3] }, 600)
    const ms = Date.now() - start
    assert(JSON.stringify(result) === '[1,2,3]', 'fetcher result is returned')
    assert(fetches === 1, `fetcher runs exactly once (ran ${fetches})`)
    assert(ms < 1000, `no loser poll when the lock SET fails (took ${ms}ms)`)
    assert(isRedisDown(), 'a rejected write marks Redis down')
  }

  // ── While down: getRedis() hands routes the no-Redis path, zero calls ──
  {
    const log = mockQuotaExhausted()
    assert(getRedis(env) === null, 'getRedis returns null during the cooldown')
    const result = await coalesce(getRedis(env), 'posts:test2', async () => 'direct')
    assert(result === 'direct' && log.calls === 0, 'no Upstash calls during the cooldown')
  }

  // ── Network failure: no throw, Redis marked down ──
  {
    resetRedisHealth()
    globalThis.fetch = (async () => { throw new TypeError('fetch failed') }) as typeof fetch
    const redis = getRedis(env)!
    let threw = false
    let value: string | null = 'x'
    try {
      value = await redis.get('k')
    } catch {
      threw = true
    }
    assert(!threw && value === null, 'a thrown fetch becomes a miss, not an exception')
    assert(isRedisDown(), 'a network failure marks Redis down')
  }

  // ── Healthy Redis: winner path still caches and returns ──
  {
    resetRedisHealth()
    const store = new Map<string, string>()
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const parts = init?.body
        ? (JSON.parse(String(init.body)) as string[]).map((part, i) => (i === 0 ? part.toLowerCase() : part))
        : new URL(String(input)).pathname.split('/').filter(Boolean).map(decodeURIComponent)
      const [cmd, key, value] = parts
      if (cmd === 'get') return new Response(JSON.stringify({ result: store.get(key) ?? null }), { status: 200 })
      if (cmd === 'set') {
        if (parts.includes('NX') && store.has(key)) return new Response(JSON.stringify({ result: null }), { status: 200 })
        store.set(key, value)
        return new Response(JSON.stringify({ result: 'OK' }), { status: 200 })
      }
      if (cmd === 'del') {
        store.delete(key)
        return new Response(JSON.stringify({ result: 1 }), { status: 200 })
      }
      return new Response(JSON.stringify({ result: null }), { status: 200 })
    }) as typeof fetch
    let fetches = 0
    const first = await coalesce(getRedis(env), 'posts:ok', async () => { fetches++; return 'fresh' }, 600)
    const second = await coalesce(getRedis(env), 'posts:ok', async () => { fetches++; return 'again' }, 600)
    assert(first === 'fresh' && second === 'fresh' && fetches === 1, 'healthy Redis serves the second call from cache')
    assert(!isRedisDown(), 'healthy calls never mark Redis down')
  }

  // ── set: the value goes in the body, so a long one fits ──
  {
    resetRedisHealth()
    const calls: { url: string; body: unknown }[] = []
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      calls.push({ url: String(input), body: JSON.parse(String(init?.body)) })
      return new Response(JSON.stringify({ result: 'OK' }), { status: 200 })
    }) as typeof fetch
    const value = 'x'.repeat(200_000)
    const stored = await getRedis(env)!.set('k', value, { ex: 60, nx: true })
    assert(stored, 'set reports success')
    assert(calls[0]?.url === env.UPSTASH_REDIS_REST_URL, `the value stays out of the URL (got ${calls[0]?.url.length} chars)`)
    assert(
      JSON.stringify(calls[0]?.body) === JSON.stringify(['SET', 'k', value, 'EX', '60', 'NX']),
      'set sends value and options as one command'
    )
  }

  // ── eval: the command goes out as a JSON array POSTed to the REST root ──
  {
    resetRedisHealth()
    const calls: { url: string; body: unknown }[] = []
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      calls.push({ url: String(input), body: JSON.parse(String(init?.body)) })
      return new Response(JSON.stringify({ result: [3, 7] }), { status: 200 })
    }) as typeof fetch
    const result = await getRedis(env)!.eval('return {1,2}', ['a', 'b'], ['60'])
    assert(calls[0]?.url === env.UPSTASH_REDIS_REST_URL, `eval posts to the REST root (got ${calls[0]?.url})`)
    assert(
      JSON.stringify(calls[0]?.body) === JSON.stringify(['EVAL', 'return {1,2}', '2', 'a', 'b', '60']),
      'eval sends script, key count, keys and args as one command'
    )
    assert(JSON.stringify(result) === '[3,7]', 'eval returns the script result')
    assert(!isRedisDown(), 'a healthy eval never marks Redis down')
  }

  // ── keys: a search's own characters never split or cut the key ──
  {
    resetRedisHealth()
    const store = new Map<string, string>()
    // Upstash's rules: a path is split on "/" into the command's arguments, "?" and "#" end it,
    // and a wrong number of arguments answers 400.
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const [name, ...args] = init?.body
        ? (JSON.parse(String(init.body)) as string[])
        : new URL(String(input)).pathname.split('/').filter(Boolean).map(decodeURIComponent)
      const cmd = name.toUpperCase()
      const reply = (result: unknown) => new Response(JSON.stringify({ result }), { status: 200 })
      if ((cmd === 'GET' || cmd === 'DEL') && args.length !== 1) {
        return new Response(JSON.stringify({ error: `ERR wrong number of arguments for '${cmd}' command` }), { status: 400 })
      }
      if (cmd === 'GET') return reply(store.get(args[0]) ?? null)
      if (cmd === 'DEL') return reply(store.delete(args[0]) ? 1 : 0)
      if (cmd === 'SET') {
        if (args.includes('NX') && store.has(args[0])) return reply(null)
        store.set(args[0], args[1])
        return reply('OK')
      }
      return reply(null)
    }) as typeof fetch
    for (const tag of ['fate/grand_order', 'is_this_real?', 'c#', '100%']) {
      const key = `posts:gelbooru-${tag}-1-recent`
      let fetches = 0
      await coalesce(getRedis(env), key, async () => { fetches++; return 'fresh' }, 600)
      const second = await coalesce(getRedis(env), key, async () => { fetches++; return 'again' }, 600)
      assert(second === 'fresh' && fetches === 1, `${tag}: the second search comes from the cache`)
      assert(!isRedisDown(), `${tag}: Redis stays in use`)
      assert(store.get(`coalesce:v2:${key}`) === '"fresh"', `${tag}: the result replaces the claim`)
    }
  }

  // ── posts route: a seeded page skips the shared cache, a plain one uses it ──
  {
    const commands: string[] = []
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      if (!String(input).startsWith(env.UPSTASH_REDIS_REST_URL!)) return new Response('[]', { status: 200, headers: { 'Content-Type': 'application/json' } })
      const [name] = JSON.parse(String(init?.body)) as string[]
      commands.push(name)
      return new Response(JSON.stringify({ result: name === 'SET' ? 'OK' : name === 'EVAL' ? 1 : null }), { status: 200 })
    }) as typeof fetch
    ;(globalThis as any).caches = { default: { match: async () => undefined, put: async () => {} } }
    const ctx = { waitUntil() {}, passThroughOnException() {} } as unknown as ExecutionContext
    const ask = async (query: string) => {
      resetRedisHealth()
      commands.length = 0
      const response = await postsHandler(new Request(`https://worker.test/api/posts?provider=rule34&tags=solo&page=1${query}`), env, ctx)
      assert(response.status === 200, `posts${query}: answers 200 (got ${response.status})`)
      return commands.join()
    }
    const seeded = await ask('&order=random&seed=123_1')
    assert(seeded === 'EVAL', `a seeded page only spends its rate limit (got ${seeded})`)
    const plain = await ask('&order=recent')
    assert(plain === 'GET,EVAL,SET,SET', `a plain page looks in the shared cache, then claims and fills it (got ${plain})`)
  }

  console.log(`${passed} passed, ${failed} failed`)
  // Exit now: fetchUpstream leaves its 12 s timeout running after a successful response.
  process.exit(failed > 0 ? 1 : 0)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
