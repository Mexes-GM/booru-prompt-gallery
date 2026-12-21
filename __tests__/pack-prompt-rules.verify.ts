/**
 * Tests for lib/pack/scene/prompt-rules.ts: the last rules of a Scenes prompt and the optional reinforcement.
 *
 * Covers:
 *   M. Tiny objects and touching hands leave; what the user asked for stays.
 *   W. Small accessories leave a full-body or wide shot only.
 *   F. A standing full body on a tall picture becomes a cowboy shot; not on a wide one, not when asked, not unknown.
 *   P. Partner acts leave a prompt of one person only.
 *   R. reinforceTags writes the generic form before each specific garment and hair tag, once.
 *   E. The engine: a pack runs the rules, and `reinforce` makes it denser.
 *
 * Run with: npx ts-node --project __tests__/tsconfig.json __tests__/pack-prompt-rules.verify.ts
 */
import fs from "fs"
import path from "path"
import { applyPromptRules, reinforceTags } from "../lib/pack/scene/prompt-rules"
import { buildScenePool } from "../lib/pack/scene/scene-pool"
import { generateScenePack, DEFAULT_SCENE_SETTINGS, tagKindsFromPosts } from "../lib/pack/scene-pack"
import { createPermanence, type PermanenceData } from "../lib/pack/scene/permanence"
import { briefPackArgs } from "../lib/pack/brief-pack"
import { makeAssert, makePost } from "./fixtures/pack-scene-data"

const { assert, done } = makeAssert()
const root = path.join(__dirname, "..")
const CORE: Record<string, string> = JSON.parse(fs.readFileSync(path.join(root, "public/tags-core.json"), "utf8"))
const overrides: Record<string, string> = {}
for (const [tag, slot] of Object.entries(CORE)) overrides[tag.replace(/_/g, " ")] = slot
const none = () => false
const rules = (tags: string[], extra: { headcount?: number; aspect?: number; asked?: (t: string) => boolean } = {}) =>
  applyPromptRules({ tags, headcount: extra.headcount ?? 1, aspect: extra.aspect, asked: extra.asked ?? none })

// ── M ──
{
  const r = rules(["1girl", "sitting", "cup", "phone", "condom", "own hands together", "smile", "sunglasses"])
  assert(r.tags.join(", ") === "1girl, sitting, smile, sunglasses", "M1: tiny objects and touching hands leave, worn sunglasses stay: " + r.tags.join(", "))
  const asked = rules(["1girl", "cup", "praying"], { asked: (t) => t === "cup" || t === "praying" })
  assert(asked.tags.includes("cup") && asked.tags.includes("praying"), "M2: what the user asked for stays")
}

// ── W ──
{
  const wide = rules(["1girl", "sitting", "full body", "earrings", "teardrop earrings", "nail polish", "ring", "jewelry"])
  assert(wide.tags.join(", ") === "1girl, sitting, full body, jewelry", "W1: specks of jewelry leave a full-body shot: " + wide.tags.join(", "))
  const close = rules(["1girl", "upper body", "earrings", "nail polish"])
  assert(close.tags.includes("earrings") && close.tags.includes("nail polish"), "W2: they stay in a closer shot")
  assert(!rules(["1girl", "wide shot", "bracelet"]).tags.includes("bracelet"), "W3: a wide shot too")
}

// ── F ──
{
  const tall = rules(["1girl", "standing", "full body", "earrings", "boots"], { aspect: 2 / 3 })
  assert(tall.tags.includes("cowboy shot") && !tall.tags.includes("full body"), "F1: a standing full body on a tall picture becomes a cowboy shot")
  assert(tall.tags.includes("earrings") && tall.replaced.get("full body") === "cowboy shot", "F1: no longer a wide shot, so the earrings stay")
  assert(rules(["1girl", "standing", "full body"], { aspect: 1.5 }).tags.includes("full body"), "F2: a wide picture keeps its full body")
  assert(rules(["1girl", "sitting", "full body"], { aspect: 2 / 3 }).tags.includes("full body"), "F3: a sitting full body stays")
  assert(rules(["1girl", "standing", "full body"], { aspect: 2 / 3, asked: (t) => t === "full body" }).tags.includes("full body"), "F4: asked for, it stays")
  assert(rules(["1girl", "standing", "full body"]).tags.includes("full body"), "F5: an unknown size leaves it alone")
}

// ── P ──
{
  const solo = rules(["1girl", "solo", "after sex", "cum in pussy", "tentacle sex", "masturbation", "lying"])
  assert(solo.tags.join(", ") === "1girl, solo, masturbation, lying", "P1: partner acts leave a prompt of one: " + solo.tags.join(", "))
  const pair = rules(["1girl", "1boy", "sex", "vaginal"], { headcount: 2 })
  assert(pair.tags.includes("sex") && pair.tags.includes("vaginal"), "P2: a prompt of two keeps them")
  assert(rules(["1girl", "sex"], { asked: (t) => t === "sex" }).tags.includes("sex"), "P3: asked for, it stays")
}

// ── R ──
{
  const r = reinforceTags(["1girl", "low-tied long hair", "red eyes", "black skirt", "suspender skirt", "white tank top", "fingerless gloves", "standing"], overrides)
  assert(r.join(", ") === "1girl, long hair, low-tied long hair, red eyes, skirt, black skirt, suspender skirt, tank top, white tank top, gloves, fingerless gloves, standing", "R1: generic forms before their specific tag, once each: " + r.join(", "))
  const kept = reinforceTags(["skirt", "black skirt"], overrides)
  assert(kept.join(", ") === "skirt, black skirt", "R2: a generic form already there isn't repeated")
  assert(reinforceTags(["standing", "looking at viewer"], overrides).length === 2, "R3: pose tags are left alone")
}

// ── E ──
{
  const PERMANENCE: PermanenceData = JSON.parse(fs.readFileSync(path.join(root, "public/tag-permanence.json"), "utf8"))
  const permanence = createPermanence(PERMANENCE, overrides)
  const posts = [
    makePost(701, "1girl solo sitting smile cup table cafe indoors white_shirt black_skirt pleated_skirt looking_at_viewer"),
    makePost(702, "1girl solo standing own_hands_together blush bedroom indoors red_dress frilled_dress cowboy_shot"),
  ]
  const pool = buildScenePool(posts, { overrides, permanence, subject: "girl", minStateTags: 1, tagKind: (tag) => tagKindsFromPosts(posts).get(tag) })
  const base = {
    identity: ["1girl", "test heroine"], alwaysAdd: [], subject: "girl" as const, settings: DEFAULT_SCENE_SETTINGS, count: 2, seed: 3,
    overrides, permanence: () => "state" as const, clean: (tags: readonly string[]) => tags.join(", "),
  }
  const plain = generateScenePack(pool, base as never).prompts.map((p) => p.prompt)
  assert(plain.length === 2 && plain.every((p) => !/\b(cup|own hands together)\b/.test(p)), "E1: the pack runs the rules: " + plain.join(" | "))
  const dense = generateScenePack(pool, { ...base, reinforce: true } as never).prompts.map((p) => p.prompt)
  assert(dense.some((p) => /\bskirt, black skirt\b/.test(p) || /\bdress, red dress\b/.test(p)), "E2: reinforce writes the generic forms: " + dense.join(" | "))
  // The brief's arguments carry the option to the engine.
  const brief = { who: [{ tag: "test heroine", addedLook: [], removedLook: [] }], requests: [], never: [], literal: [], others: [], people: null, changes: "scene", leftOut: [] }
  const who = { identity: ["test heroine"], members: [], blocks: [], cast: { girls: 1, boys: 0 } }
  const env = { overrides, count: 2, seed: 1, clean: base.clean, permanence: base.permanence, outfit: { kind: "scene" } }
  assert((briefPackArgs as any)(brief, who, { ...env, reinforce: true }).reinforce === true, "E3: briefPackArgs passes reinforce on")
  assert((briefPackArgs as any)(brief, who, env).reinforce === undefined, "E3: and leaves it out when off")
}

done()
