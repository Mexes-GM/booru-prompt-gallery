/**
 * The Pack engine loads with the gallery, so it must not bring in the implication table
 * (lib/prompt/natural/tag-relations.ts): only the natural formats use it, loaded on demand.
 *
 * Run with: npx ts-node --project __tests__/tsconfig.json __tests__/pack-engine-imports.verify.ts
 */
import assert from "node:assert/strict"
import { sep } from "node:path"
import "../lib/pack/scene-pack"
import "../lib/pack/brief-pack"
import "../lib/cleanPrompt"

const loaded = Object.keys(require.cache).map((file) => file.split(sep).join("/"))
assert.ok(loaded.some((file) => file.endsWith("lib/pack/scene/spelling.ts")), "the engine loads its spelling module")
assert.deepEqual(loaded.filter((file) => file.endsWith("lib/prompt/natural/tag-relations.ts")), [])

console.log("pack-engine-imports: 2 checks passed")
