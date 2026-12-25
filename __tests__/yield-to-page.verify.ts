/**
 * The pauses of Pack Mode's sliced generation (lib/utils/yield-to-page.ts): they
 * resolve whether or not the page paints, so Generate never waits on a hidden tab.
 *
 * Run with: npx ts-node --project __tests__/tsconfig.json __tests__/yield-to-page.verify.ts
 */
import { PAINT_WAIT_MS, nextPaint, yieldToPage } from "../lib/utils/yield-to-page"

let failed = 0
let passed = 0
const assert = (ok: unknown, label: string) => {
  if (ok) passed++
  else { failed++; console.log("FAIL: " + label) }
}
const g = globalThis as { requestAnimationFrame?: (cb: () => void) => number }

/** The fastest of several runs: one run can be late on a busy machine, all of them only if the code waits. */
async function fastest(run: () => Promise<void>): Promise<number> {
  let best = Infinity
  for (let i = 0; i < 10; i++) {
    const start = performance.now()
    await run()
    best = Math.min(best, performance.now() - start)
  }
  return best
}

;(async () => {
  assert(await fastest(yieldToPage) < PAINT_WAIT_MS / 2, "a pause between slices resolves right away")

  // A tab that isn't painted: requestAnimationFrame never calls back.
  g.requestAnimationFrame = () => 0
  const start = Date.now()
  await nextPaint()
  const waited = Date.now() - start
  assert(waited >= PAINT_WAIT_MS - 5 && waited < PAINT_WAIT_MS + 5000, `with no frame, the wait ends on its own (${waited}ms)`)

  // A painting page: the frame comes first.
  g.requestAnimationFrame = (cb) => { setTimeout(cb, 5); return 1 }
  assert(await fastest(() => nextPaint()) < PAINT_WAIT_MS / 2, "a frame ends the wait before the time limit")

  // No requestAnimationFrame at all (not a browser).
  delete g.requestAnimationFrame
  const ended = await Promise.race([nextPaint(10).then(() => true), new Promise((resolve) => setTimeout(resolve, 5000, false))])
  assert(ended, "without requestAnimationFrame it still resolves")

  console.log(`${passed} passed, ${failed} failed`)
  process.exit(failed > 0 ? 1 : 0)
})()
