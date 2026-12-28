/**
 * Tests for the scenes that fit worked out in slices (sceneCandidatesAsync), and for what makes
 * their list cheap: the setting presets read once (scene-setting.ts) and the scene selection that
 * keeps each scene's distance to those chosen (scene-select.ts).
 *
 * Covers:
 *   A. In slices, the list is the one sceneCandidates gives, for plain, detailed, requested, mixed
 *      and one-part packs, also with another run going on between its slices.
 *   B. It pauses at least once per scene, stops at the first pause after it is cancelled, and gives null.
 *   C. Tag relations that load halfway: the list is the one made with them, not half of each.
 *   D. selectScenes picks what it picked when it compared every scene again at every pick (a copy of the old body).
 *   E. A preset list is read once, however many prompts use it.
 *
 * Run with: npx ts-node --project __tests__/tsconfig.json __tests__/pack-scene-candidates-async.verify.ts
 */
import fs from "fs"
import path from "path"
import { createSeededRng } from "../lib/pack/pack-generator"
import { createPermanence, type PermanenceData } from "../lib/pack/scene/permanence"
import { jaccard, type Scene } from "../lib/pack/scene/scene"
import { buildScenePool, type ScenePool } from "../lib/pack/scene/scene-pool"
import { selectScenes } from "../lib/pack/scene/scene-select"
import { sceneSetting, SettingRotation } from "../lib/pack/scene/scene-setting"
import { DEFAULT_SCENE_SETTINGS, generateScenePackAsync, sceneCandidates, sceneCandidatesAsync, tagKindsFromPosts, type ScenePackArgs } from "../lib/pack/scene-pack"
import { loadedTagRelations, parseTagRelations, setTagRelations, type TagRelationsFile } from "../lib/tag-relations"
import { makeAssert, makePost } from "./fixtures/pack-scene-data"

const { assert, done } = makeAssert()
const root = path.join(__dirname, "..")
const read = (file: string) => JSON.parse(fs.readFileSync(path.join(root, "public", file), "utf8"))
const overrides: Record<string, string> = {}
for (const [tag, slot] of Object.entries(read("tags-core.json") as Record<string, string>)) overrides[tag.replace(/_/g, " ")] = slot
const permanence = createPermanence(read("tag-permanence.json") as PermanenceData, overrides)
const RELATIONS = parseTagRelations(read("tag-relations.json") as TagRelationsFile)
const PRESETS = (read("detailed-backgrounds.json") as Array<{ scenery: string[] }>).map((p) => p.scenery)

const rand = createSeededRng(11)
const pick = <T>(list: readonly T[]) => list[Math.floor(rand() * list.length)]
const POSES = ["standing", "sitting", "lying", "kneeling", "squatting", "leaning forward", "arms up", "waving", "running", "walking"]
const FACES = ["smile", "blush", "open mouth", "closed eyes", "looking at viewer", "one eye closed", "from above", "from side", "cowboy shot", "upper body"]
const CLOTHES = ["skirt", "white shirt", "blue dress", "school uniform", "thighhighs", "jacket", "black skirt", "apron", "boots", "kimono", "scarf"]
const PLACES = ["bedroom", "beach", "classroom", "simple background", "white background", "outdoors", "night", "kitchen", "park", "library"]
const POSTS = Array.from({ length: 70 }, (_, i) => {
  const people = i % 4 === 0 ? ["1girl", "1boy", "hug"] : ["1girl", "solo"]
  const tags = [...people, pick(POSES), pick(POSES), pick(FACES), pick(FACES), pick(CLOTHES), pick(CLOTHES), pick(PLACES), pick(PLACES)]
  return makePost(500 + i, tags.map((t) => t.replace(/ /g, "_")).join(" "), { rating: "general" })
})
const kinds = tagKindsFromPosts(POSTS)
const people = { girls: 1, boys: 0 }
const pool = buildScenePool(POSTS, { overrides, permanence, subject: "girl", tagKind: (tag) => kinds.get(tag), people })
const none = { select: [], wearing: [], where: [], also: [], literal: [] }
const detailed = { settings: { ...DEFAULT_SCENE_SETTINGS, scenery: "detailed" as const }, settingPresets: PRESETS }
const args = (over: Partial<ScenePackArgs> = {}): ScenePackArgs => ({
  identity: ["test heroine", "long hair", "red eyes"], alwaysAdd: [], people, subject: "girl", settings: DEFAULT_SCENE_SETTINGS,
  count: 1, seed: 1, overrides, permanence, clean: (tags: string[]) => tags.join(", "), ...over,
})
const CASES: Record<string, Partial<ScenePackArgs>> = {
  plain: {},
  detailed,
  also: { ...detailed, requests: { ...none, also: ["smile"] } },
  pose: { ...detailed, requests: { ...none, select: ["sitting"] } },
  wearing: { ...detailed, requests: { ...none, wearing: ["skirt"], conditions: ["skirt"] } },
  "preferred and removed": { ...detailed, preferredPosts: [510, 511, 513], removedScenes: [501, 502] },
  "two make-ups": { ...detailed, compositions: [people, { girls: 1, boys: 1 }] },
  "outfit only": { ...detailed, changes: "outfit" },
  "place only": { ...detailed, changes: "place" },
  "pose only": { ...detailed, changes: "pose" },
}
const tick = () => new Promise<void>((resolve) => setImmediate(resolve))

/** selectScenes as it was: every waiting scene measured against every chosen one at each pick. */
function oldSelectScenes(from: ScenePool, count: number, rng: () => number): Scene[] {
  const print = (scene: Scene) => [...scene.units.skeleton, ...scene.units.camera]
  const typical = (scene: Scene) => scene.typicality ?? 1
  const byId = new Map(from.scenes.map((scene) => [scene.postId, scene]))
  const queues = from.situations.map((situation) => {
    const scenes = situation.sceneIds.flatMap((id) => (byId.has(id) ? [byId.get(id)!] : []))
    const values = scenes.map(typical).sort((a, b) => a - b)
    const middle = Math.floor(values.length / 2)
    const median = values.length % 2 === 1 ? values[middle] : (values[middle - 1] + values[middle]) / 2
    return [scenes.filter((s) => typical(s) >= median), scenes.filter((s) => typical(s) < median)]
  }).filter(([a, b]) => a.length + b.length > 0)
  const chosen: Scene[] = []
  const farthest = (list: Scene[]): number => {
    if (chosen.length === 0) return Math.floor(rng() * list.length)
    let bestDistance = -1
    let best: number[] = []
    list.forEach((scene, i) => {
      let nearest = 1
      for (const other of chosen) nearest = Math.min(nearest, 1 - jaccard(print(scene), print(other)))
      if (nearest > bestDistance + 1e-9) {
        bestDistance = nearest
        best = [i]
      } else if (Math.abs(nearest - bestDistance) <= 1e-9) best.push(i)
    })
    return best[Math.floor(rng() * best.length)]
  }
  while (chosen.length < count && queues.some(([a, b]) => a.length + b.length > 0)) {
    for (const [a, b] of queues) {
      if (chosen.length >= count) break
      const source = a.length > 0 ? a : b
      if (source.length > 0) chosen.push(source.splice(farthest(source), 1)[0])
    }
  }
  return chosen
}

void (async () => {
  setTagRelations(RELATIONS)

  // ── A. The same list ──
  for (const [name, over] of Object.entries(CASES)) {
    const a = args(over)
    const whole = sceneCandidates(pool, a)
    const control = { slice: 0, pause: tick, cancelled: () => false }
    const [sliced] = await Promise.all([sceneCandidatesAsync(pool, a, control), generateScenePackAsync(pool, args({ ...over, seed: 9, count: 8 }), control)])
    assert(whole.length > 1 && JSON.stringify(sliced) === JSON.stringify(whole), `A ${name}: in slices, the same ${whole.length} scenes in the same order`)
  }

  // ── B. Pauses and cancelling ──
  {
    let pauses = 0
    const list = await sceneCandidatesAsync(pool, args(detailed), { slice: 0, pause: async () => { pauses++ }, cancelled: () => false })
    assert(!!list && pauses >= list.length, `B1: a pause per scene (${pauses} for ${list?.length})`)
    let before = 0
    const stopped = await sceneCandidatesAsync(pool, args(detailed), { slice: 0, pause: async () => { before++ }, cancelled: () => before === 5 })
    assert(stopped === null && before === 5, `B2: cancelled at the fifth pause, no list and no more work (${before})`)
  }

  // ── C. Relations that load halfway ──
  {
    const a = () => args({ ...detailed, requests: { ...none, also: ["from behind", "smile"] } })
    setTagRelations(null)
    let pauses = 0
    const list = await sceneCandidatesAsync(pool, a(), { slice: 0, pause: async () => { if (++pauses === 20) setTagRelations(RELATIONS) }, cancelled: () => false })
    assert(loadedTagRelations() === RELATIONS && pauses > 20, "C: the relations loaded during the run")
    assert(JSON.stringify(list) === JSON.stringify(sceneCandidates(pool, a())), "C: the list is the one made with them")
  }

  // ── D. Selection ──
  {
    let same = 0
    let tried = 0
    for (const seed of [1, 2, 3, 42]) {
      for (const count of [1, 7, 40, 500]) {
        const ids = (scenes: Scene[]) => scenes.map((s) => s.postId).join()
        const rngs = [createSeededRng(seed), createSeededRng(seed)]
        tried++
        if (ids(selectScenes(pool, count, { rng: rngs[0] })) === ids(oldSelectScenes(pool, count, rngs[1])) && rngs[0]() === rngs[1]()) same++
      }
    }
    assert(same === tried, `D: ${same} of ${tried} selections identical, with the same random draws`)
  }

  // ── E. Presets read once ──
  {
    let reads = 0
    const counted = PRESETS.slice(0, 40).map((preset) => new Proxy(preset, { get: (target, key, self) => { if (key === Symbol.iterator || key === "map") reads++; return Reflect.get(target, key, self) } }))
    const input = { tags: ["1girl", "smile"], place: ["simple background"], rating: "g", placeImposed: false }
    const first = sceneSetting(counted, input, createSeededRng(3), new SettingRotation())
    const once = reads
    const second = sceneSetting(counted, input, createSeededRng(3), new SettingRotation())
    assert(once > 0 && JSON.stringify(first) === JSON.stringify(second), "E: the same setting the second time")
    assert(reads - once < 40, `E: the presets are not all read again (${once}, then ${reads - once})`)
  }
  done()
})()
