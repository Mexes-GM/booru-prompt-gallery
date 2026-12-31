/**
 * A pack from a prompt whose character has no name: how the prompt is read (tags, free phrases, sentences), what is kept
 * and what is set aside to vary, the character's gender, and the searches its scenes come from.
 *
 * Run with: npx ts-node --project __tests__/tsconfig.json __tests__/pack-prompt-reader.verify.ts
 */
import fs from "fs"
import path from "path"
import assert from "node:assert/strict"
import { isSentence, promptLookups, readPrompt } from "../lib/pack/prompt-reader"
import { briefFromPastedPrompt, unnamedRole } from "../lib/pack/brief-pack"
import { addTag, emptyBrief, setPartKept, settleStart, toSceneRequests, type PackBrief, type RequestRole } from "../lib/pack/brief"
import { planSources, preferredSearchIds, sceneTrait, type SourcePlanEnv } from "../lib/pack/source-plan"
import { createPermanence, type PermanenceData } from "../lib/pack/scene/permanence"
import { readSavedPack, savedPackToStore } from "../lib/pack/saved-pack"
import { sanitizePackPreferences } from "../lib/pack/pack-config-migration"

const root = path.join(__dirname, "..")
const CORE: Record<string, string> = JSON.parse(fs.readFileSync(path.join(root, "public/tags-core.json"), "utf8"))
const slots: Record<string, string> = {}
for (const [tag, slot] of Object.entries(CORE)) slots[tag.replace(/_/g, " ")] = slot
// Tags of the library beyond the snapshot, as the builder looks them up.
Object.assign(slots, { armor: "clothing:outfit", pauldrons: "clothing:accents", sleeves: "clothing:accents", castle: "scenery:setting", towers: "scenery:setting", sunset: "scenery:atmosphere" })
const permanence = createPermanence(JSON.parse(fs.readFileSync(path.join(root, "public/tag-permanence.json"), "utf8")) as PermanenceData, slots)

let passed = 0
const check = (name: string, fn: () => void) => {
  try { fn(); passed++ } catch (err) { console.error(`FAIL: ${name}`); throw err }
}
const start = (text: string, varies: Parameters<typeof briefFromPastedPrompt>[2] = {}) => briefFromPastedPrompt(text, slots, { permanence, ...varies })
const row = (b: PackBrief, role: RequestRole) => b.requests.filter((r) => r.role === role).map((r) => r.tag)
const env = (over: Partial<SourcePlanEnv> = {}): SourcePlanEnv => ({ provider: "gelbooru", rating: "sfw", includeSensitive: false, subject: "girl", ...over })
const queries = (b: PackBrief, over: Partial<SourcePlanEnv> = {}) => planSources(b, env({ kinTrait: sceneTrait(b, slots), subject: unnamedRole(b) ?? "girl", ...over })).scenes.map((s) => `${s.kind}: ${s.query}`)

const PROMPT = "shyw4n4, 1girl, solo, purple skin, orange hair, long red dragon tail, silver breastplate armor, dark grey pauldron, crimson cloth arm sleeve, standing, looking at viewer, castle ramparts, stone towers"

check("free phrases go to the row of the noun they are about; a trigger stays in Style", () => {
  const b = start(PROMPT)
  assert.deepEqual(row(b, "wearing"), ["silver breastplate armor", "dark grey pauldron", "crimson cloth arm sleeve"])
  assert.deepEqual(row(b, "where"), ["castle ramparts", "stone towers"])
  assert.deepEqual(row(b, "doing"), ["standing"])
  assert.deepEqual(b.who[0], { tag: null, addedLook: ["purple skin", "orange hair", "long red dragon tail"], removedLook: [] })
  assert.deepEqual(b.literal, ["shyw4n4"])
})

check("what no booru has is kept as written, never met in other forms", () => {
  assert.ok(start(PROMPT).requests.filter((r) => r.role === "wearing" || r.role === "where").every((r) => r.exact))
  const one = start("1girl, bikini, beach")
  assert.ok(one.requests.every((r) => !r.exact), "one known garment stays any kind of it")
})

check("sentences are read as tags", () => {
  const b = start("A tall woman with purple skin, messy orange hair and glowing yellow eyes. She is wearing silver armor, standing at sunset with a serious expression.")
  assert.deepEqual(b.people, { girls: 1, boys: 0 })
  for (const trait of ["purple skin", "messy orange hair", "glowing yellow eyes"]) assert.ok(b.who[0].addedLook.includes(trait), trait)
  assert.deepEqual(row(b, "wearing"), ["silver armor"])
  assert.deepEqual(row(b, "doing"), ["standing"])
  assert.deepEqual(row(b, "where"), ["sunset"])
  assert.ok(row(b, "also").includes("serious"))
})

check("a tag is never taken for a sentence, nor broken by its own words", () => {
  for (const tag of ["looking at viewer", "knee armor with gold trim", "curved golden horn spikes on shoulder", "(a girl with a hat:1.2)", "<lora:a b c:1>"]) assert.equal(isSentence(tag), false, tag)
  assert.deepEqual(readPrompt("She is looking at viewer with a black and white dress", slots).pieces, ["looking at viewer", "black and white dress"])
})

check("lookups cover the endings of a phrase in both numbers", () => {
  const names = promptLookups("dark grey spiky pauldron")
  assert.ok(names.includes("pauldron") && names.includes("pauldrons") && names.includes("spiky pauldron"))
})

check("weights survive the reading", () => {
  assert.equal(start("1girl, (silver breastplate armor:1.3)").weights?.["silver breastplate armor"], 1.3)
})

check("a part that varies leaves the prompts and can come back", () => {
  const b = start(PROMPT, { varies: ["outfit", "pose", "place"] })
  assert.deepEqual(toSceneRequests(b), { select: [], wearing: [], where: [], also: [], literal: ["shyw4n4"] })
  assert.equal(b.aside?.length, 7)
  const back = setPartKept(b, "outfit", true, slots)
  assert.deepEqual(row(back, "wearing"), row(start(PROMPT), "wearing"))
  assert.equal(back.aside?.length, 4)
  const all = setPartKept(setPartKept(back, "pose", true, slots), "place", true, slots)
  assert.equal(all.aside, undefined)
  assert.equal(setPartKept(all, "outfit", true, slots), all, "nothing set aside: the same brief")
})

check("typing a set-aside tag takes it out of there", () => {
  const b = addTag(start(PROMPT, { varies: ["pose"] }), "standing", slots)
  assert.deepEqual(row(b, "doing"), ["standing"])
  assert.ok(!b.aside?.some((r) => r.tag === "standing"))
})

check("the permanence data arriving later moves a tag without losing what varies", () => {
  const text = "1girl, navel, silver armor, beach"
  const early = briefFromPastedPrompt(text, slots, { varies: ["outfit"] })
  const settled = settleStart(early, start(text, { varies: ["outfit"] }), early)
  assert.deepEqual(row(settled, "also"), ["navel"])
  assert.deepEqual(settled.aside?.map((r) => r.tag), ["silver armor"])
})

check("the gender comes from the counts, else from the look", () => {
  assert.equal(unnamedRole(start("1boy, solo, beard")), "boy")
  assert.equal(unnamedRole(start("1girl, solo")), "girl")
  assert.equal(unnamedRole(start("mature male, beard")), "boy")
  assert.equal(unnamedRole(start("1girl, 1boy")), null)
  assert.equal(unnamedRole(emptyBrief()), null)
})

check("a pack with nobody named always has a search", () => {
  assert.deepEqual(queries(start("1girl, solo, orange hair")), ["theme: 1girl, solo"])
  assert.deepEqual(queries(start("1boy, solo, beard")), ["theme: 1boy, solo"])
  assert.deepEqual(queries(start("1girl, orange hair, long red dragon tail")), ["kin: dragon_tail, solo", "theme: 1girl, solo"])
  assert.deepEqual(queries(start("1girl, long red dragon tail, standing")), ["kin: dragon_tail, standing", "theme: standing"])
  assert.deepEqual(queries(start("2girls, long hair")), ["group: 2girls, -1boy, -2boys"])
  for (const provider of ["danbooru", "aibooru", "rule34", "e621", "floofgens", "gelbooru"] as const) {
    for (const text of ["1girl", "1boy, beard", "1girl, dragon tail", "1girl, bikini", "1girl, 1boy, sitting"]) {
      const b = start(text)
      const plan = planSources(b, env({ provider, kinTrait: sceneTrait(b, slots), subject: unnamedRole(b), conditions: row(b, "wearing") }))
      assert.ok(plan.scenes.length > 0 && plan.scenes.every((s) => s.tags.length > 0), `${provider}: ${text}`)
    }
  }
})

check("people built like the character go first; a phrase with no posts is never searched", () => {
  const b = start("1girl, half-dragon girl, long red dragon tail")
  assert.equal(sceneTrait(b, { ...b.phraseSlots, ...slots }), "dragon tail")
  const plan = planSources(b, env({ kinTrait: "dragon tail" }))
  assert.deepEqual(preferredSearchIds(plan), [plan.scenes[0].id])
  assert.equal(sceneTrait(start("1girl, orange hair, yellow eyes"), slots), null)
})

check("the gallery's own search still leads a pack started from it", () => {
  assert.deepEqual(queries(emptyBrief(), { gallerySearch: "beach" }), ["gallery: beach"])
})

check("a saved pack and the preferences keep the choice", () => {
  const brief = start(PROMPT, { varies: ["outfit"] })
  const stored = savedPackToStore({ brief, outfit: { kind: "usual" }, provider: "gelbooru", gallerySearch: "", result: null }, 1)
  assert.deepEqual(readSavedPack(JSON.parse(JSON.stringify(stored)))?.brief, JSON.parse(JSON.stringify(brief)))
  const prefs = { promptCount: 10, neverDefaults: [], includeSensitive: false }
  assert.deepEqual(sanitizePackPreferences({ ...prefs, promptVaries: ["place", "outfit", "x" as "pose"] }).promptVaries, ["outfit", "place"])
  assert.equal(sanitizePackPreferences(prefs).promptVaries, undefined)
})

console.log(`pack-prompt-reader: ${passed} checks passed`)
