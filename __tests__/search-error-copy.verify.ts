/**
 * A failed search becomes a short user-facing toast message key instead of the
 * raw fetch error text; technical details remain in telemetry.
 *
 * Run with: npx ts-node --project __tests__/tsconfig.json __tests__/search-error-copy.verify.ts
 */
import assert from "node:assert/strict"
import { searchErrorBodyKey } from "../lib/booru/search-error-copy"

const httpError = (status: number, info?: { error?: string }) =>
  Object.assign(new Error("Failed to fetch data"), { status, info })

let passed = 0
const check = (fn: () => void) => { fn(); passed++ }

check(() => {
  assert.equal(searchErrorBodyKey(new TypeError("Failed to fetch")), "errors.networkBody")
  assert.equal(searchErrorBodyKey(Object.assign(new Error("late"), { name: "TimeoutError" })), "errors.timeoutBody")
  assert.equal(searchErrorBodyKey(Object.assign(new Error("html"), { name: "SyntaxError" })), "errors.invalidResponseBody")
})

check(() => {
  assert.equal(searchErrorBodyKey(httpError(429)), "errors.rateLimitedBody")
  assert.equal(searchErrorBodyKey(httpError(429, { error: "saturated" })), "errors.saturatedBody")
  assert.equal(searchErrorBodyKey(httpError(401)), "errors.authRequiredBody")
  assert.equal(searchErrorBodyKey(httpError(403)), "errors.forbiddenBody")
  assert.equal(searchErrorBodyKey(httpError(502)), "errors.serverBody")
  assert.equal(searchErrorBodyKey(httpError(400)), "errors.unknownBody")
})

check(() => {
  assert.equal(searchErrorBodyKey(new Error("unknown")), "errors.unknownBody")
  assert.equal(searchErrorBodyKey(null), "errors.unknownBody")
})

console.log(`search-error-copy: ${passed} checks passed`)
