/**
 * Wearing's "Outfits from the posts" (POSTS_OUTFIT_STYLE, lib/pack/brief-pack.ts): the outfits the
 * pack's own posts wear, offered as one more outfit style. Real taxonomy snapshot, permanence data
 * and measured relations.
 *
 * Covers:
 *   O. postsOutfits: one outfit per set of garments (most worn first), only clothing tags, only a
 *      whole outfit worn by the one person of a real post; ids above every library id, the same on every visit.
 *   T. The fit line names them: "outfit from the posts", never "posts outfit".
 *   E. The engine: with the style, every prompt wears one of the posts' outfits whole, a different
 *      one per prompt while there are; picked by hand, only those.
 *
 * Run with: npx ts-node --project __tests__/tsconfig.json __tests__/pack-posts-outfits.verify.ts
 */
import fs from "fs"
import path from "path"
import { buildScenePool } from "../lib/pack/scene/scene-pool"
import { createPermanence, type PermanenceData } from "../lib/pack/scene/permanence"
import { cleanSyntheticPrompt } from "../lib/pack/bulk-send"
import { parseTagRelations, setTagRelations, type TagRelationsFile } from "../lib/tag-relations"
import type { SceneRequests } from "../lib/pack/brief"
import { pickedLibrary, POSTS_OUTFIT_ID_BASE, POSTS_OUTFIT_STYLE, postsOutfits } from "../lib/pack/brief-pack"
import { DEFAULT_SCENE_SETTINGS, generateScenePack, tagKindsFromPosts, type ScenePackArgs } from "../lib/pack/scene-pack"
import type { Scene } from "../lib/pack/scene/scene"
import { makeAssert, makePost } from "./fixtures/pack-scene-data"
import { fitText, isPostsStyle, RANDOM_CAST_TEXT, STYLE_TEXT } from "../components/prompt-gallery/pack/pack-text"

const { assert, done } = makeAssert()
const root = path.join(__dirname, "..")
const CORE: Record<string, string> = JSON.parse(fs.readFileSync(path.join(root, "public/tags-core.json"), "utf8"))
const PERMANENCE: PermanenceData = JSON.parse(fs.readFileSync(path.join(root, "public/tag-permanence.json"), "utf8"))
const overrides: Record<string, string> = {}
for (const [tag, slot] of Object.entries(CORE)) overrides[tag.replace(/_/g, " ")] = slot
const permanence = createPermanence(PERMANENCE, overrides)
setTagRelations(parseTagRelations(JSON.parse(fs.readFileSync(path.join(root, "public/tag-relations.json"), "utf8")) as TagRelationsFile))

const tagsOf = (prompt: string) => prompt.split(",").map((t) => t.trim())
const requests = (over: Partial<SceneRequests>): SceneRequests => ({ select: [], wearing: [], where: [], also: [], literal: [], ...over })
const clean = (tags: string[], locked: string[]) =>
  cleanSyntheticPrompt(tags, ["test heroine"], {
    excludeInput: "", addInput: "", includeCharacters: true, optimizeTags: false, smartTagExclusion: true, tagOverrides: overrides, lockedTags: locked,
  }, locked)

const POSTS = [
  makePost(901, "1girl solo standing smile crop_top black_skirt street outdoors looking_at_viewer day"),
  makePost(902, "1girl solo sitting blush white_shirt pleated_skirt bedroom indoors bed looking_at_viewer"),
  makePost(903, "1girl solo standing open_mouth tank_top denim_shorts sneakers city outdoors day"),
  // The same clothes as 901: one outfit, worn twice.
  makePost(904, "1girl solo sitting open_mouth crop_top black_skirt park outdoors tree"),
  // 901's clothes again, also tagged with the bare "skirt": the same outfit.
  makePost(906, "1girl solo standing smile crop_top skirt black_skirt classroom indoors"),
  // Accessories alone dress no one: not an outfit.
  makePost(905, "1girl solo standing smile scarf city outdoors night"),
  makePost(907, "1girl solo sitting smile animal_collar neck_bell bedroom indoors"),
  // Shorts alone, or a jacket alone, are half an outfit.
  makePost(909, "1girl solo standing smile black_shorts beach outdoors day"),
  makePost(910, "1girl solo standing smile jacket street outdoors night"),
  // A group's tags mix everyone's clothes.
  makePost(911, "2girls multiple_girls standing smile witch_hat black_dress maid street outdoors"),
  // One garment on the body is an outfit.
  makePost(908, "1girl solo sitting smile blue_dress park outdoors tree day"),
]
const kinds = tagKindsFromPosts(POSTS)
const pool = buildScenePool(POSTS, { overrides, permanence, subject: "girl", tagKind: (tag: string) => kinds.get(tag) })
const scenes: Scene[] = pool.allScenes ?? pool.scenes
const outfits = postsOutfits(scenes, overrides)
const key = (tags: readonly string[]) => [...tags].sort().join("|")

// ── O. The posts' outfits ────────────────────────────────────────────────────────
{
  const keys = outfits.map((o) => key(o.tags))
  assert(outfits.length === 4, `O1: four outfits from eleven posts (${keys.join(" / ")})`)
  assert(keys[0] === key(["crop top", "black skirt"]), `O1: the outfit three posts wear comes first, without the bare "skirt" (${keys[0]})`)
  assert(keys.includes(key(["white shirt", "pleated skirt"])) && keys.includes(key(["tank top", "denim shorts", "sneakers"])), "O1: each post's garments, whole")
  assert(keys.includes("blue dress"), "O1: one garment on the body is an outfit")
  assert(!keys.some((k) => k.includes("scarf") || k.includes("collar")), "O1: accessories alone are not")
  assert(!keys.some((k) => k === "black shorts" || k === "jacket"), "O1: nor half an outfit")
  assert(!keys.some((k) => k.includes("black dress")), "O1: nor a group's clothes")
  assert([905, 907, 909, 910, 911].every((id) => scenes.some((sc) => sc.postId === id)), `O1: the posts left out are in the pool (${scenes.map((sc) => sc.postId).join(",")})`)
  assert(outfits.every((o) => o.style === POSTS_OUTFIT_STYLE), "O2: every outfit has the posts' style")
  assert(isPostsStyle(POSTS_OUTFIT_STYLE) && STYLE_TEXT.chip(POSTS_OUTFIT_STYLE) === "Outfits from the posts", "O2: the UI names the same style")
  assert(outfits.every((o) => o.tags.every((t) => overrides[t]?.startsWith("clothing:"))), "O2: only clothing tags")
  assert(outfits[0].outfitId === POSTS_OUTFIT_ID_BASE + 901, `O3: the id is above every library id and follows the post (${outfits[0].outfitId})`)
  assert(postsOutfits(scenes, overrides).map((o) => o.outfitId).join() === outfits.map((o) => o.outfitId).join(), "O3: the same ids each time")
  const invented: Scene[] = scenes.map((s) => ({ ...s, invented: true as const }))
  assert(postsOutfits(invented, overrides).length === 0, "O4: invented scenes lend no outfit")
}

// ── T. The fit line ──────────────────────────────────────────────────────────────
{
  const line = (over: Record<string, unknown>) => fitText({ kind: "variety", role: "wearing", what: "", styles: true, variants: 10, prompts: 10, fromPosts: true, ...over } as Parameters<typeof fitText>[0]).text
  assert(line({}) === "Each prompt wears a different outfit from the posts", `T1: ${line({})}`)
  assert(line({ variants: 3 }) === "3 outfits from the posts across 10 prompts", `T1: ${line({ variants: 3 })}`)
  assert(line({ what: "summer" }) === "Each prompt wears a different summer outfit or one from the posts", `T2: ${line({ what: "summer" })}`)
  assert(line({ what: "summer", fromPosts: undefined }) === "Each prompt wears a different summer outfit", "T2: the library alone reads as before")
  const short = fitText({ kind: "condition-supply", role: "wearing", what: "", styles: true, variants: 2, asked: 10, fromPosts: true }).text
  assert(short === "Only 2 outfits from the posts for 10 prompts", `T3: ${short}`)
  const kept = fitText({ kind: "as-written", role: "wearing", what: "", styles: true, prompts: 2, partial: false, fromPosts: true }).text
  assert(kept === "2 prompts have no outfit from the posts: the posts have no other one", `T3: ${kept}`)
}

// ── E. The engine ────────────────────────────────────────────────────────────────
function args(over: Partial<ScenePackArgs>): ScenePackArgs {
  return {
    identity: ["test heroine", "long hair", "black hair", "red eyes"],
    alwaysAdd: [],
    subject: "girl",
    settings: DEFAULT_SCENE_SETTINGS,
    count: 3,
    seed: 3,
    overrides,
    clean,
    permanence,
    people: { girls: 1, boys: 0 },
    ...over,
  }
}
const byId = new Map(outfits.map((o) => [o.outfitId, o]))
{
  const result = generateScenePack(pool, args({ outfitLibrary: outfits, requests: requests({ outfitStyles: [POSTS_OUTFIT_STYLE] }) }))
  const ids = result.prompts.map((p) => p.outfitId)
  assert(result.prompts.length === 3, "E1: three prompts")
  assert(ids.every((id) => id !== undefined && byId.has(id)), `E1: every prompt wears one of the posts' outfits (${ids.join(",")})`)
  assert(new Set(ids).size === 3, `E1: a different one per prompt (${ids.join(",")})`)
  result.prompts.forEach((p, i) => {
    const tags = tagsOf(p.prompt)
    const worn = byId.get(p.outfitId!)!
    assert(worn.tags.every((t) => tags.includes(t)), `E2: prompt ${i + 1} wears the whole outfit (${worn.tags.join(", ")})`)
    const others = outfits.filter((o) => o !== worn).flatMap((o) => o.tags).filter((t) => !worn.tags.includes(t))
    assert(others.every((t) => !tags.includes(t)), `E2: prompt ${i + 1} keeps nothing of its scene's own clothes (${p.prompt})`)
  })
}
{
  const picked = pickedLibrary(outfits, { [POSTS_OUTFIT_STYLE]: [POSTS_OUTFIT_ID_BASE + 902] })
  assert(picked.length === 1 && picked[0].outfitId === POSTS_OUTFIT_ID_BASE + 902, "E3: picking by hand narrows the posts' outfits")
  const result = generateScenePack(pool, args({ outfitLibrary: [...picked], requests: requests({ outfitStyles: [POSTS_OUTFIT_STYLE] }) }))
  assert(result.prompts.length > 0 && result.prompts.every((p) => p.outfitId === POSTS_OUTFIT_ID_BASE + 902), `E3: every prompt wears the one picked (${result.prompts.map((p) => p.outfitId).join(",")})`)
}

{
  const mixed = fitText({ kind: "variety", role: "wearing", what: "summer", styles: true, fromPosts: true, variants: 3, prompts: 10 }).text
  assert(mixed === "3 summer outfits or ones from the posts across 10 prompts", `T: mixed with a library style, the line names the style (${mixed})`)
  const list = RANDOM_CAST_TEXT.listDetail("Favs", 3)
  assert(list === "Favs, 3 characters", `T: a character list shows its size (${list})`)
}

done()
