/**
 * Tests for detailed settings in Scenes packs (lib/pack/scene/scene-setting.ts, ComposeOptions.scenery 'detailed',
 * brief-pack detailedSettings), on the real "Detailed Random" presets.
 *
 * Covers:
 *   S. settingParts: every preset gives a location; light and mood are short tags, never the presets' objects.
 *   P. sceneSetting: a plain or missing place gets a whole setting; a place of its own keeps it and gets light and
 *      mood of the same location; an act gets a private place, nudity no public one; a scene's time of day wins.
 *   R. Rotation: no preset more than twice and no location more than three times in a pack.
 *   C. composePack: 'detailed' replaces simple background with a setting; the other modes are unchanged.
 *   B. The brief: on by default in whole-scene packs, off when the user keeps the scenes' backgrounds or in a
 *      one-part pack, off until the presets load.
 *
 * Run with: npx ts-node --project __tests__/tsconfig.json __tests__/pack-scene-setting.verify.ts
 */
import fs from "fs"
import path from "path"
import { SettingRotation, sceneSetting, settingParts } from "../lib/pack/scene/scene-setting"
import { exposureOf, locationIdOf } from "../lib/background-locations"
import { buildScenePool } from "../lib/pack/scene/scene-pool"
import { composePack } from "../lib/pack/scene/scene-compose"
import { createPermanence, type PermanenceData } from "../lib/pack/scene/permanence"
import { createSeededRng } from "../lib/pack/pack-generator"
import { tagKindsFromPosts } from "../lib/pack/scene-pack"
import { detailedSettings } from "../lib/pack/brief-pack"
import { makeAssert, makePost } from "./fixtures/pack-scene-data"

const { assert, done } = makeAssert()
const root = path.join(__dirname, "..")
const PRESETS: string[][] = JSON.parse(fs.readFileSync(path.join(root, "public/detailed-backgrounds.json"), "utf8")).map((x: { scenery: string[] }) => x.scenery)
const CORE: Record<string, string> = JSON.parse(fs.readFileSync(path.join(root, "public/tags-core.json"), "utf8"))
const PERMANENCE: PermanenceData = JSON.parse(fs.readFileSync(path.join(root, "public/tag-permanence.json"), "utf8"))
const overrides: Record<string, string> = {}
for (const [tag, slot] of Object.entries(CORE)) overrides[tag.replace(/_/g, " ")] = slot
const permanence = createPermanence(PERMANENCE, overrides)

// ── S. settingParts ──
{
  const parts = PRESETS.map(settingParts)
  assert(parts.every((p) => p.location !== null && p.place.length === 2), "S1: every preset gives indoors/outdoors and a location")
  const extra = parts.flatMap((p) => [...p.light, ...p.mood])
  assert(extra.every((tag) => tag.split(" ").length <= 3), "S2: light and mood are short tags: " + extra.filter((t) => t.split(" ").length > 3).join(", "))
  assert(!extra.some((tag) => /mirror|signs?\b|traffic|laundry|pencil|basket/.test(tag)), "S3: no object of the presets comes along")
  assert(parts.every((p) => p.light.length <= 2 && p.mood.length <= 2), "S4: at most two light and two mood tags")
  assert(!parts.some((p) => p.time === "night" && p.light.some((t) => /\bsun/.test(t))), "S6: no sunlight in a night preset, even where the preset says so")
  assert(parts.filter((p) => p.light.length > 0).length >= PRESETS.length * 0.9, "S5: nearly every preset brings light")
}

const rotation = () => new SettingRotation()

// ── P. sceneSetting ──
{
  const plain = sceneSetting(PRESETS, { tags: ["1girl", "solo", "kimono", "sitting", "smile"], place: ["simple background"], rating: "g", placeImposed: false }, createSeededRng(1), rotation())
  assert(plain.replacePlace && (plain.tags[0] === "indoors" || plain.tags[0] === "outdoors"), "P1: a plain background gets a whole setting, indoors/outdoors first: " + plain.tags.join(", "))
  assert(plain.tags.length >= 4 && plain.tags.length <= 9, "P1: a setting of a handful of tags: " + plain.tags.length)

  const bedroom = sceneSetting(PRESETS, { tags: ["1girl", "lying", "on bed"], place: ["indoors", "bedroom", "bed", "pillow"], rating: "q", placeImposed: false }, createSeededRng(2), rotation())
  assert(!bedroom.replacePlace, "P2: a place of its own stays")
  assert(bedroom.preset !== null && locationIdOf(PRESETS[bedroom.preset]) === "indoors/bedroom", "P2: light and mood come from a bedroom preset")
  assert(!bedroom.tags.includes("bedroom") && !bedroom.tags.includes("indoors"), "P2: the place is not repeated: " + bedroom.tags.join(", "))

  let privateOnly = 0
  let noPublic = 0
  for (let seed = 1; seed <= 40; seed++) {
    const act = sceneSetting(PRESETS, { tags: ["1girl", "1boy", "hetero", "sex", "vaginal"], place: [], rating: "e", placeImposed: false }, createSeededRng(seed), rotation())
    if (act.preset !== null && exposureOf(locationIdOf(PRESETS[act.preset])) === "private") privateOnly++
    const nude = sceneSetting(PRESETS, { tags: ["1girl", "solo", "nude", "pussy", "spread legs"], place: [], rating: "e", placeImposed: false }, createSeededRng(seed), rotation())
    if (nude.preset !== null && exposureOf(locationIdOf(PRESETS[nude.preset])) !== "public") noPublic++
  }
  assert(privateOnly === 40, `P3: a scene with an act gets only private places (${privateOnly}/40)`)
  assert(noPublic === 40, `P3: a scene with nudity never gets a public place (${noPublic}/40)`)
  let beach = 0
  for (let seed = 1; seed <= 60; seed++) {
    const swim = sceneSetting(PRESETS, { tags: ["1girl", "solo", "bikini", "cleavage", "standing"], place: [], rating: "q", placeImposed: false }, createSeededRng(seed), rotation())
    if (swim.preset !== null && exposureOf(locationIdOf(PRESETS[swim.preset])) === "public") beach++
  }
  assert(beach > 0, `P3: a questionable scene without nudity may still get a public place (${beach}/60)`)

  let kept = 0
  for (let seed = 1; seed <= 30; seed++) {
    const night = sceneSetting(PRESETS, { tags: ["1girl", "standing", "night"], place: ["outdoors"], rating: "g", placeImposed: false }, createSeededRng(seed), rotation())
    if (!night.tags.some((tag) => /\b(sunlight|daylight|day|sunrise)\b/.test(tag))) kept++
  }
  assert(kept === 30, `P4: a scene at night never gets daylight (${kept}/30)`)

  const sideOnly = sceneSetting(PRESETS, { tags: ["1girl", "indoors", "standing"], place: ["indoors", "simple background"], rating: "g", placeImposed: false }, createSeededRng(4), rotation())
  assert(sideOnly.replacePlace && sideOnly.preset !== null && locationIdOf(PRESETS[sideOnly.preset])!.startsWith("indoors/"), "P7: indoors alone is not a place: a whole indoor setting")
  let hotel = 0
  for (let seed = 1; seed <= 80; seed++) {
    const sfw = sceneSetting(PRESETS, { tags: ["1girl", "kimono", "sitting", "smile"], place: [], rating: "g", placeImposed: false }, createSeededRng(seed), rotation())
    if (sfw.preset !== null && locationIdOf(PRESETS[sfw.preset]) === "indoors/love hotel room") hotel++
  }
  assert(hotel === 0, `P8: a general scene never goes to a love hotel (${hotel}/80)`)

  const bar = sceneSetting(PRESETS, { tags: ["1girl", "sitting", "bar (place)", "bar stool", "indoors"], place: ["bar (place)", "bar stool", "indoors"], rating: "e", placeImposed: false, overrides }, createSeededRng(5), rotation())
  assert(!bar.replacePlace && !bar.tags.some((t) => t === "bedroom" || t === "love hotel room" || t === "indoors"), "P9: a scene in a bar gets no second place: " + bar.tags.join(", "))
  const blossoms = sceneSetting(PRESETS, { tags: ["1girl", "smile", "petals", "cherry blossoms"], place: ["petals", "cherry blossoms"], rating: "g", placeImposed: false, overrides }, createSeededRng(6), rotation())
  assert(blossoms.tags.every((t) => t === "depth of field" || /palette|colors/.test(t)), "P10: a place no preset knows gets only depth of field and a palette: " + blossoms.tags.join(", "))

  const imposed = sceneSetting(PRESETS, { tags: ["1girl", "beach"], place: [], rating: "g", placeImposed: true }, createSeededRng(3), rotation())
  assert(!imposed.replacePlace && !imposed.tags.some((tag) => tag === "indoors" || tag === "outdoors"), "P5: an imposed place gets only light and mood: " + imposed.tags.join(", "))
  assert(sceneSetting([], { tags: ["1girl"], place: [], rating: "g", placeImposed: false }, createSeededRng(1), rotation()).tags.length === 0, "P6: no presets, nothing added")
}

// ── R. Rotation ──
{
  const r = rotation()
  const presets = new Map<number, number>()
  const locations = new Map<string, number>()
  for (let i = 0; i < 30; i++) {
    const s = sceneSetting(PRESETS, { tags: ["1girl", "smile"], place: [], rating: "g", placeImposed: false }, createSeededRng(100 + i), r)
    if (s.preset === null) continue
    presets.set(s.preset, (presets.get(s.preset) ?? 0) + 1)
    const loc = locationIdOf(PRESETS[s.preset])!
    locations.set(loc, (locations.get(loc) ?? 0) + 1)
  }
  assert(Math.max(...presets.values()) <= 2, "R1: no preset more than twice in a pack")
  assert(Math.max(...locations.values()) <= 3, "R2: no location more than three times in a pack")
}

// ── C. composePack ──
{
  const POSTS = [
    makePost(501, "1girl solo standing smile simple_background white_background white_shirt pleated_skirt looking_at_viewer"),
    makePost(502, "1girl solo sitting smile simple_background kimono obi looking_at_viewer blush"),
    makePost(503, "1girl solo lying on_bed bedroom indoors pillow pajamas smile from_above"),
  ]
  const pool = buildScenePool(POSTS, { overrides, permanence, subject: "girl", minStateTags: 1, tagKind: (tag) => tagKindsFromPosts(POSTS).get(tag) })
  const base = { identity: ["1girl", "test heroine"], subject: "girl" as const, mix: "faithful" as const, clothing: "scene" as const, extras: false, count: 3, seed: 7, overrides }
  const plain = composePack(pool, { ...base, scenery: "scene" })
  const plainAgain = composePack(pool, { ...base, scenery: "scene", settingPresets: PRESETS })
  assert(JSON.stringify(plain) === JSON.stringify(plainAgain), "C1: the scene's own place mode ignores the presets")
  const detailed = composePack(pool, { ...base, scenery: "detailed", settingPresets: PRESETS })
  assert(detailed.prompts.length === plain.prompts.length, "C2: as many prompts")
  for (const p of detailed.prompts) {
    assert(!p.tags.some((tag) => /^(simple|white) background$/.test(tag)), "C3: no plain background left: " + p.tags.join(", "))
    assert(p.tags.includes("depth of field"), "C4: every prompt gets depth of field from its setting: " + p.tags.join(", "))
  }
  const bed = detailed.prompts.find((p) => p.tags.includes("on bed"))
  assert(!!bed && bed.tags.includes("bedroom") && bed.tags.filter((t) => t === "indoors" || t === "outdoors").length === 1, "C5: a scene with its own place keeps it, no second place: " + bed?.tags.join(", "))
  const same = composePack(pool, { ...base, scenery: "detailed", settingPresets: PRESETS })
  assert(JSON.stringify(same) === JSON.stringify(detailed), "C6: the same seed gives the same settings")
}

// ── B. The brief ──
{
  const presets = { settingPresets: PRESETS }
  assert(detailedSettings({ changes: "scene" }, presets), "B1: on by default in a whole-scene pack")
  assert(!detailedSettings({ changes: "scene", sceneBackgrounds: true }, presets), "B2: off when the scenes keep their backgrounds")
  assert(!detailedSettings({ changes: "pose" }, presets), "B3: off in a one-part pack")
  assert(!detailedSettings({ changes: "scene" }, { settingPresets: [] }), "B4: off until the presets load")
}

done()
