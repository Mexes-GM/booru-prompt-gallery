/**
 * Tests for invented scenes filling a short pack (lib/pack/scene/invented.ts).
 *
 * Covers:
 *   1. How many to ask for: the usual share, or enough to cover the missing scenes (with a margin, up to MAX_FILL_SCENES).
 *   2. What is missing: counted on real scenes only (invented ones never change the number), left-out scenes and scenes
 *      without the poses don't count, a short Wearing or Where condition counts, a library style doesn't.
 *   3. The tags every invented scene must have: Doing, Wearing and Where, normalized, once, none of Never.
 *   4. The people of a pack with no real post: the People pick with room for the characters, else the declared count, else the cast.
 *   5. With the engine: an invented scene with the requested pose counts as having it, also when the pool has no real post,
 *      and its places count as forms of a Where condition.
 *
 * Run with: npx ts-node --project __tests__/tsconfig.json __tests__/pack-invented-fill.verify.ts
 */
import {
  inventedOnlyPeople, inventedPost, inventedSceneCount, inventedSceneSpec, inventedSceneTags, scenesMissing,
  MAX_FILL_SCENES, MAX_INVENTED_SCENES, MIN_INVENTED_SCENES,
} from "../lib/pack/scene/invented"
import { buildScenePool } from "../lib/pack/scene/scene-pool"
import { createPermanence } from "../lib/pack/scene/permanence"
import { DEFAULT_SCENE_SETTINGS, sceneCandidates, type ScenePackArgs } from "../lib/pack/scene-pack"
import { conditionSupply } from "../lib/pack/brief-pack"
import { OVERRIDES, PERMANENCE_DATA, makeAssert, makePost } from "./fixtures/pack-scene-data"

const { assert, done } = makeAssert()

// ── 1. How many ──
assert(inventedSceneCount(80) === 20 && inventedSceneCount(80, 0) === 20, "nothing missing: the usual share")
assert(inventedSceneCount(0, 10) === 13, "no posts, 10 missing: 10 and a margin")
assert(inventedSceneCount(0, 2) === MIN_INVENTED_SCENES, "never fewer than the usual share")
assert(inventedSceneCount(1000, 4) === MAX_INVENTED_SCENES, "a large pool keeps its share when few are missing")
assert(inventedSceneCount(0, 100) === MAX_FILL_SCENES && MAX_FILL_SCENES <= 40, "capped for the browser")

// ── 2. What is missing ──
{
  const none = new Set<string>()
  const real = (id: number, hasPose = true) => ({ postId: id, hasPose })
  const invented = (id: number) => ({ postId: id, hasPose: true, invented: true })
  const candidates = [real(1), real(2), real(3, false), invented(-1), invented(-2)]
  assert(scenesMissing({ count: 10, candidates, leftOut: none, poses: false, conditions: [] }) === 7, "invented scenes don't count")
  assert(scenesMissing({ count: 10, candidates, leftOut: none, poses: true, conditions: [] }) === 8, "with poses, only real scenes that have them")
  assert(scenesMissing({ count: 10, candidates, leftOut: new Set(["2"]), poses: false, conditions: [] }) === 8, "left-out scenes don't count")
  assert(scenesMissing({ count: 2, candidates, leftOut: none, poses: false, conditions: [] }) === 0, "enough: nothing missing")
  assert(scenesMissing({ count: 0, candidates: [], leftOut: none, poses: false, conditions: [] }) === 0, "never below zero")
  assert(scenesMissing({ count: 10, candidates: [], leftOut: none, poses: false, conditions: [] }) === 10, "no real scene: the whole pack")
  const where = { tags: ["beach"], variants: 2 }
  assert(scenesMissing({ count: 3, candidates, leftOut: none, poses: false, conditions: [where] }) === 1, "a condition with fewer forms than prompts")
  const style = { tags: [], styles: ["casual"], variants: 0 }
  const both = { tags: ["skirt"], styles: ["casual"], variants: 0 }
  assert(scenesMissing({ count: 3, candidates, leftOut: none, poses: false, conditions: [style, both] }) === 0, "library styles: invented scenes can't add outfits")
}

// ── 3. Tags every invented scene has ──
{
  const tags = inventedSceneTags({ select: ["reading", "sitting"], wearing: ["school_uniform", "Sitting"], where: ["beach"] }, ["beach"])
  assert(tags.join() === "reading,sitting,school uniform", "Doing, Wearing and Where, normalized, once, none of Never")
  assert(inventedSceneTags({ select: [], wearing: [], where: [] }).length === 0, "no request, no tag")
}

// ── 4. People with no real post ──
{
  const girl = { girls: 1, boys: 0 }
  assert(JSON.stringify(inventedOnlyPeople({ picked: { girls: 1, boys: 1 }, declared: null, cast: girl })) === '{"girls":1,"boys":1}', "the People pick")
  assert(JSON.stringify(inventedOnlyPeople({ picked: { girls: 0, boys: 1 }, declared: { girls: 2, boys: 0 }, cast: girl })) === '{"girls":2,"boys":0}', "a pick without room for her: the declared count")
  assert(JSON.stringify(inventedOnlyPeople({ picked: null, declared: null, cast: girl })) === '{"girls":1,"boys":0}', "else the characters alone")
  assert(JSON.stringify(inventedOnlyPeople({ picked: { girls: 0, boys: 0 }, declared: null, cast: girl })) === '{"girls":1,"boys":0}', "an empty pick is no pick")
}

// ── 5. With the engine ──
{
  const permanence = createPermanence(PERMANENCE_DATA, OVERRIDES)
  const ctx = { overrides: OVERRIDES, permanence, subject: "girl" as const, people: { girls: 1, boys: 0 } }
  const spec = inventedSceneSpec({ rating: "g", people: { girls: 1, boys: 0 }, identity: [], characters: [], series: [] })
  const required = inventedSceneTags({ select: ["lying"], wearing: [], where: ["beach"] })
  // As useInventedScenes makes them: the model's tags, then the requests (here the model wrote neither).
  const scenes = [
    ["sitting", "smile", "from_side", "outdoors", "dress", "boots", "ocean"],
    ["standing", "blush", "looking_at_viewer", "sunset", "skirt", "shirt", "sand"],
    ["smile", "from_above", "bed", "indoors", "shirt", "skirt", "pillow"],
  ].map((tags) => inventedPost(spec, [...tags, ...required]))
  assert(scenes.every((p) => p.tag_string.includes(" lying") && p.tag_string.includes(" beach")), "the requests go on every invented scene")
  const args: ScenePackArgs = {
    identity: ["1girl", "solo", "long hair"], alwaysAdd: [], subject: "girl", settings: { ...DEFAULT_SCENE_SETTINGS }, count: 5, seed: 1,
    overrides: OVERRIDES, clean: (t) => t.join(", "),
    requests: { select: ["lying"], wearing: [], where: [], also: [], literal: [] },
  }
  const only = buildScenePool(scenes, ctx)
  const list = sceneCandidates(only, args)
  assert(only.stats.posts === 0 && list.length === 3, "a pool of invented scenes alone makes scenes")
  assert(list.every((c) => c.invented && c.hasPose), "each has the requested pose")
  assert(scenesMissing({ count: 5, candidates: list, leftOut: new Set(), poses: true, conditions: [] }) === 5, "and none of them counts as a real one")
  const supply = conditionSupply({ role: "where", tags: ["beach"], scenes: only.scenes, overrides: OVERRIDES, permanence })
  assert(supply.variants >= 2, "their places count as forms of the Where condition")
  const real = makePost(1, "1girl solo standing blush looking_at_viewer park outdoors sunset dress boots")
  const mixed = sceneCandidates(buildScenePool([real, ...scenes], ctx), args)
  assert(mixed.some((c) => c.postId === 1 && !c.hasPose) && mixed.filter((c) => c.hasPose).every((c) => c.invented), "next to a real scene without the pose")
}

done()
