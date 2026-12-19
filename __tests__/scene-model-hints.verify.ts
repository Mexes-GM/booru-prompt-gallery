/**
 * The scene model's hints for the brief (lib/scene-model/hints.ts), without the model:
 *
 *   1. The brief's classifier puts tags where typing them would (Doing, Where, Also; ambience apart).
 *   2. Suggestions split by row: in order, at most N per row, nothing already in the brief or Never,
 *      model spelling turned into the brief's.
 *   3. Idea candidates: activities and places (no ambience), in order.
 *   4. Scene ideas: one activity and one place each, no tag twice on a page, places that suit the
 *      activity first, unused places before reused ones, pages of four.
 *   5. Unusual tags: below the threshold only, only request tags, never a null score.
 *
 * Run with: npx ts-node --project __tests__/tsconfig.json __tests__/scene-model-hints.verify.ts
 */
import {
  UNUSUAL_TAG_LOG_PROB,
  briefHintClassifier,
  hintsByRow,
  ideaCandidates,
  pairIdeas,
  unusualTags,
  type HintClassifier,
} from "../lib/scene-model/hints"
import { makeAssert } from "./fixtures/pack-scene-data"

const { assert, done } = makeAssert()
const eq = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

// The taxonomy slots of the tags used here, as the app's overrides hold them.
const overrides: Record<string, string> = {
  reading: "pose:gesture",
  sitting: "pose:posture",
  running: "pose:action",
  library: "scenery:setting",
  classroom: "scenery:setting",
  beach: "scenery:setting",
  night: "scenery:atmosphere",
  smile: "pose:expression",
  "school uniform": "clothing:outfit",
  "long hair": "appearance:hair",
}
const classify = briefHintClassifier(overrides)

// ── 1. The brief's classifier ──
assert(classify("reading").row === "doing", "reading goes to Doing")
assert(classify("sitting").row === "doing", "sitting goes to Doing")
assert(classify("library").row === "where" && !classify("library").ambience && classify("library").place === true, "library is a place in Where")
assert(classify("night").row === "where" && classify("night").ambience === true, "night is an ambience in Where")
assert(classify("smile").row === "also", "an expression goes to Also")
assert(classify("school uniform").row === "wearing", "a garment goes to Wearing")
assert(classify("long hair").row === null, "a look tag is not a request")
assert(classify("unheard of tag").row === null, "an unknown tag is not a request (it would go to Style)")

// A fixed classifier for the rest.
const ROWS: Record<string, ReturnType<HintClassifier>> = {
  reading: { row: "doing" }, sitting: { row: "doing" }, running: { row: "doing" }, standing: { row: "doing" },
  library: { row: "where" }, classroom: { row: "where" }, beach: { row: "where" }, bedroom: { row: "where" },
  night: { row: "where", ambience: true }, rain: { row: "where", ambience: true },
  smile: { row: "also" }, blush: { row: "also" }, book: { row: "also" },
  "school uniform": { row: "wearing" }, "long hair": { row: null },
}
const fixed: HintClassifier = (tag) => ROWS[tag] ?? { row: null }

// ── 2. Suggestions by row ──
{
  const suggested = ["long_hair", "smile", "sitting", "night", "school_uniform", "reading", "library", "Blush", "standing", "book", "running"]
  const rows = hintsByRow(suggested, fixed, ["Reading", "blush"], 2)
  assert(eq(rows.doing, ["sitting", "standing"]), "Doing: in order, at most 2, the brief's own tag left out")
  assert(eq(rows.where, ["night", "library"]), "Where: ambience and places both, model spelling turned to spaces")
  assert(eq(rows.also, ["smile", "book"]), "Also: Never and present tags left out (case and underscores ignored)")
  assert(!Object.values(rows).flat().includes("school uniform") && !Object.values(rows).flat().includes("long hair"), "Wearing and look tags are not offered")
  const dup = hintsByRow(["smile", "smile", "SMILE"], fixed, [])
  assert(eq(dup.also, ["smile"]), "a tag shows once")
}

// ── 3. Idea candidates ──
{
  const { doing, places } = ideaCandidates(["night", "sitting", "beach", "smile", "reading", "library", "rain", "sitting"], fixed)
  assert(eq(doing, ["reading", "sitting"]), "activities before postures, once each")
  assert(eq(places, ["beach", "library"]), "places in order, ambience left out")
  assert(eq(ideaCandidates(["sitting", "beach"], fixed, ["beach"]).places, []), "skipped tags stay out")
  const byRow: HintClassifier = (tag) =>
    /background|doors|beach|kitchen/.test(tag) ? { row: "where" } : tag === "flower" ? { row: "where", place: false } : { row: "doing" }
  const picked = ideaCandidates(
    ["clenched hand", "looking back", "holding", "white background", "hand on own hip", "standing", "fighting stance", "outdoors", "kitchen", "cooking", "v", "simple background", "flower", "beach"],
    byRow
  )
  assert(eq(picked.doing, ["fighting stance", "cooking", "v", "standing"]), "gestures of a hand or hip never; -ing activities first, postures last")
  assert(eq(picked.places, ["kitchen", "beach"]), "plain backgrounds, indoors/outdoors and props are not places")
}

// ── 4. Scene ideas ──
{
  const placesFor: Record<string, string[]> = {
    reading: ["library", "classroom"],
    sitting: ["library", "bedroom"],
    running: ["beach"],
    standing: ["classroom", "beach"],
    eating: [],
  }
  const pages = pairIdeas(["reading", "sitting", "running", "standing", "eating"], (d) => placesFor[d] ?? [], ["bedroom", "classroom"], 2)
  assert(pages.length === 2, "two full pages of two; the leftover activity waits")
  assert(eq(pages[0], [{ doing: "reading", where: "library" }, { doing: "sitting", where: "bedroom" }]), "each activity takes its most likely place not on the page yet")
  assert(eq(pages[1], [{ doing: "running", where: "beach" }, { doing: "standing", where: "classroom" }]), "next page: unused places first")
  const all = pages.flatMap((p) => p.flatMap((i) => [i.doing, i.where]))
  for (const page of pages) {
    const tags = page.flatMap((i) => [i.doing, i.where])
    assert(new Set(tags).size === tags.length, "no tag twice on a page")
  }
  assert(all.filter((t) => t === "reading").length === 1, "an activity is used once")
  const reuse = pairIdeas(["reading", "sitting", "running"], () => ["library"], [], 1)
  assert(eq(reuse.map((p) => p[0].where), ["library", "library", "library"]), "with only one place, other pages reuse it")
  const short = pairIdeas(["reading"], () => ["library"], [], 4)
  assert(short.length === 1 && short[0].length === 1, "a single short page is still offered")
  assert(pairIdeas(["reading"], () => [], [], 4).length === 0, "no place, no idea")
  assert(eq(pairIdeas(["Reading"], () => ["Library_Room"], [])[0][0], { doing: "reading", where: "library room" }), "brief spelling")
}

// ── 5. Unusual tags ──
{
  assert(UNUSUAL_TAG_LOG_PROB === -9.5, "the measured threshold")
  const scores = [
    { tag: "long hair", logProb: -12 },
    { tag: "library", logProb: -5.1 },
    { tag: "running", logProb: -13.1 },
    { tag: "snow", logProb: null },
    { tag: "umbrella", logProb: -9.5 },
    { tag: "ocean", logProb: -9.9 },
  ]
  const flagged = unusualTags(scores, ["library", "running", "snow", "umbrella", "Ocean"])
  assert(eq(flagged, ["running", "ocean"]), "below −9.5 only; look tags not flagged; null never")
  assert(eq(unusualTags(scores, []), []), "nothing to flag without request tags")
}

done()
