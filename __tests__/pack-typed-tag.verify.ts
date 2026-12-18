/**
 * Where a tag added in a row of the pack's brief lands when the autocomplete said what it is.
 * A character picked from Who's suggestions goes to Who even when the taxonomy does not know the
 * name yet (it used to fall through to Style), and so does the same name typed in full.
 *
 * Run with: npx ts-node --project __tests__/tsconfig.json __tests__/pack-typed-tag.verify.ts
 */
import assert from "node:assert/strict"
import { routeTag } from "../lib/pack/brief"
import { landsIn, suggestedKind, suggestedKindFor } from "../components/prompt-gallery/pack/typed-tag"
import type { TagSuggestion } from "../components/prompt-gallery/pack/slots"

const overrides: Record<string, string> = {}
const noOthers = () => false
const LOONA: TagSuggestion = { name: "loona (helluva boss)", count: 587, kind: "Character" }
const WHO_LIST: TagSuggestion[] = [LOONA, { name: "loona (human) (helluva boss)", count: 30, kind: "Character" }]

let failed = 0
function test(name: string, fn: () => void) {
  try {
    fn()
    console.log(`ok   ${name}`)
  } catch (e) {
    failed++
    console.log(`FAIL ${name}\n     ${(e as Error).message}`)
  }
}

test("a name the taxonomy doesn't know routes to Style on its own (why the suggestion must count)", () => {
  assert.equal(routeTag(LOONA.name, overrides).kind, "literal")
  assert.equal(landsIn(LOONA.name, "who", overrides, noOthers), "style")
})

test("a Character suggestion reads as a character", () => {
  assert.equal(suggestedKind(LOONA), "character")
  assert.equal(suggestedKind({ name: "x", kind: "Artist" }), "artist")
  assert.equal(suggestedKind({ name: "x" }), "general")
})

test("picked from Who's suggestions, a character lands in Who", () => {
  const kind = suggestedKindFor(LOONA.name, "who", LOONA, WHO_LIST)
  assert.equal(kind, "character")
  assert.equal(landsIn(LOONA.name, "who", overrides, noOthers, kind), "who")
})

test("typed in full in Who without picking, a suggested character lands in Who", () => {
  const kind = suggestedKindFor("Loona_(Helluva_Boss)", "who", undefined, WHO_LIST)
  assert.equal(kind, "character")
  assert.equal(landsIn("loona (helluva boss)", "who", overrides, noOthers, kind), "who")
})

test("a typed name Who didn't suggest keeps the old route", () => {
  assert.equal(suggestedKindFor("someone unknown", "who", undefined, WHO_LIST), undefined)
  assert.equal(suggestedKindFor(LOONA.name, "style", undefined, WHO_LIST), undefined)
})

test("the picked suggestion speaks only for its own tag", () => {
  assert.equal(suggestedKindFor("another tag", "who", LOONA, WHO_LIST), undefined)
})

test("Never still wins over a Character suggestion", () => {
  assert.equal(landsIn(LOONA.name, "never", overrides, noOthers, "character"), "never")
})

if (failed) {
  console.log(`\n${failed} failed`)
  process.exit(1)
}
console.log("\nall passed")
