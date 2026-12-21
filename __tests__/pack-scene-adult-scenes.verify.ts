/**
 * Tests for questionable and explicit scenes on Danbooru-style sites (Danbooru, Gelbooru, Aibooru).
 *
 * Covers:
 *   I. withImpliedPartner: a post counted as one girl whose tags show a man ("hetero", "penis") has
 *      one more boy; "hetero" next to a lone boy means a girl; a futa, a group act or a partner act
 *      with no gender to tell leaves the people unknown; anything else is unchanged.
 *   P. The scene pool: those posts land in "1 girl and 1 boy", not among the scenes of a girl alone,
 *      while a girl alone with no sign of anyone stays alone. Rule34 keeps its own reading.
 *   E. Exposure with the character's usual outfit: an explicit scene keeps what it shows of the
 *      body (minus what the clothes rule out, "nude"); a general scene still leaves it with its clothes.
 *
 * Run with: npx ts-node --project __tests__/tsconfig.json __tests__/pack-scene-adult-scenes.verify.ts
 */
import fs from "fs"
import path from "path"
import { withImpliedPartner } from "../lib/pack/scene/people"
import { buildScenePool } from "../lib/pack/scene/scene-pool"
import { createPermanence, type PermanenceData } from "../lib/pack/scene/permanence"
import { cleanSyntheticPrompt } from "../lib/pack/bulk-send"
import { parseTagRelations, setTagRelations, type TagRelationsFile } from "../lib/tag-relations"
import { DEFAULT_SCENE_SETTINGS, generateScenePack, tagKindsFromPosts, type ScenePackArgs } from "../lib/pack/scene-pack"
import type { BooruProvider } from "../lib/booru/types"
import { makeAssert, makePost } from "./fixtures/pack-scene-data"

const { assert, done } = makeAssert()
const root = path.join(__dirname, "..")
const CORE: Record<string, string> = JSON.parse(fs.readFileSync(path.join(root, "public/tags-core.json"), "utf8"))
const PERMANENCE: PermanenceData = JSON.parse(fs.readFileSync(path.join(root, "public/tag-permanence.json"), "utf8"))
const overrides: Record<string, string> = {}
for (const [tag, slot] of Object.entries(CORE)) overrides[tag.replace(/_/g, " ")] = slot
const permanence = createPermanence(PERMANENCE, overrides)
setTagRelations(parseTagRelations(JSON.parse(fs.readFileSync(path.join(root, "public/tag-relations.json"), "utf8")) as TagRelationsFile))

const t = (s: string) => s.split(",").map((x) => x.trim())
const key = (p: { girls: number; boys: number } | null) => (p ? `${p.girls}g${p.boys}b` : "unknown")
const tagsOf = (prompt: string) => prompt.split(",").map((x) => x.trim())

// ── I. withImpliedPartner ──
const girl = { girls: 1, boys: 0 }
assert(key(withImpliedPartner(girl, t("1girl, solo, hetero, sex, vaginal"))) === "1g1b", "I1: hetero next to a lone girl is a man the counts left out")
assert(key(withImpliedPartner(girl, t("1girl, penis, testicles, after paizuri"))) === "1g1b", "I1: so are a man's body parts")
assert(key(withImpliedPartner(girl, t("1girl, solo, male hand, groping"))) === "1g1b", "I1: and a man's hand")
assert(key(withImpliedPartner({ girls: 0, boys: 1 }, t("1boy, hetero, pov"))) === "1g1b", "I2: hetero next to a lone boy is a girl")
assert(key(withImpliedPartner(girl, t("1girl, 1futa, penis"))) === "unknown", "I3: a futa leaves the people unknown")
assert(key(withImpliedPartner(girl, t("1girl, futanari, penis"))) === "unknown", "I3: futanari too")
assert(key(withImpliedPartner(girl, t("1girl, solo, solo focus, invisible, group sex, vaginal"))) === "unknown", "I3: a group act: unknown")
assert(key(withImpliedPartner(girl, t("1girl, solo, sex, vaginal"), (tag) => tag === "sex")) === "unknown", "I3: a partner act with no gender to tell: unknown")
assert(key(withImpliedPartner(girl, t("1girl, solo, after sex, cum in pussy, lying"))) === "1g0b", "I4: no sign of anyone: still alone")
assert(key(withImpliedPartner(girl, t("1girl, solo, looking at another, smile"))) === "1g0b", "I4: a tag that needs company but shows no one is the composer's to drop")
assert(key(withImpliedPartner({ girls: 1, boys: 1 }, t("1girl, 1boy, hetero"))) === "1g1b", "I5: two people counted: unchanged")
assert(withImpliedPartner(null, t("hetero, penis")) === null, "I5: unknown stays unknown")

// ── P. The scene pool ──
{
  const POSTS = [
    makePost(301, "1girl solo hetero sex vaginal spread_legs nipples bed indoors", { rating: "explicit" }),
    makePost(302, "1girl penis testicles paizuri nipples simple_background", { rating: "explicit" }),
    makePost(303, "1girl solo nipples nude lying bed indoors", { rating: "explicit" }),
    makePost(304, "1girl solo sitting smile nipples bedroom indoors", { rating: "explicit" }),
    makePost(305, "1girl solo solo_focus invisible sex group_sex vaginal spread_legs skirt_lift", { rating: "explicit" }),
  ]
  const poolFor = (provider: BooruProvider, people?: { girls: number; boys: number }) =>
    buildScenePool(POSTS, { overrides, permanence, subject: "girl", provider, minStateTags: 1, tagKind: (tag) => tagKindsFromPosts(POSTS).get(tag), ...(people ? { people } : {}) })
  const alone = poolFor("gelbooru", { girls: 1, boys: 0 })
  const ids = alone.scenes.map((s) => s.postId).sort()
  assert(ids.join() === "303,304", "P1: the scenes of a girl alone are the ones with no one else (not a group act with an invisible partner): " + ids.join())
  const pair = poolFor("gelbooru", { girls: 1, boys: 1 })
  const pairIds = pair.scenes.map((s) => s.postId).sort()
  assert(pairIds.join() === "301,302", "P2: the scenes with a man the counts left out are scenes of two: " + pairIds.join())
  const compositions = alone.stats.compositions.map((c) => `${key(c.people)}:${c.scenes}`).sort().join(" ")
  assert(compositions === "1g0b:2 1g1b:2", "P3: the pool counts them where they belong: " + compositions)
}

// ── E. Exposure with the character's usual outfit ──
{
  const USUAL = ["crop top", "black skirt", "suspenders", "fingerless gloves"]
  const IDENTITY = ["test heroine", "long hair", "black hair", "red eyes", ...USUAL]
  const clean = (tags: string[], locked: string[]) =>
    cleanSyntheticPrompt(tags, ["test heroine"], {
      excludeInput: "", addInput: "", includeCharacters: true, optimizeTags: false, smartTagExclusion: true, tagOverrides: overrides, lockedTags: locked,
    }, locked)
  const POSTS = [
    makePost(401, "1girl solo nipples pussy nude spread_legs lying bed indoors", { rating: "explicit" }),
    makePost(402, "1girl solo cleavage midriff standing smile park outdoors white_dress", { rating: "general" }),
  ]
  const pool = buildScenePool(POSTS, { overrides, permanence, subject: "girl", tagKind: (tag) => tagKindsFromPosts(POSTS).get(tag) })
  const args: ScenePackArgs = {
    identity: IDENTITY,
    alwaysAdd: [],
    people: { girls: 1, boys: 0 },
    subject: "girl",
    settings: { ...DEFAULT_SCENE_SETTINGS, clothing: "character" },
    characterOutfit: USUAL,
    count: 2,
    seed: 1,
    overrides,
    clean,
    permanence,
  }
  const { prompts } = generateScenePack(pool, args)
  const explicit = prompts.find((p) => p.scene?.postId === 401)
  const general = prompts.find((p) => p.scene?.postId === 402)
  const e = explicit ? tagsOf(explicit.prompt) : []
  assert(!!explicit && e.includes("nipples") && e.includes("pussy"), "E1: an explicit scene keeps what it shows of the body with the usual outfit: " + explicit?.prompt)
  assert(!!explicit && !e.includes("nude") && e.includes("crop top"), "E2: but not what the outfit rules out (nude): " + explicit?.prompt)
  const g = general ? tagsOf(general.prompt) : []
  assert(!!general && !g.includes("cleavage") && !g.includes("midriff"), "E3: a general scene's exposure still goes with its clothes: " + general?.prompt)
}

done()
