/**
 * Tests for Rule34 and e621 tags in Danbooru's spelling on card prompts
 * (lib/prompt/tag-spelling.ts respellTagString; derivePostPrompt's siteSpelling; site-spelling-loader).
 *
 * Covers:
 *   R. respellTagString: aliases ("blushing" -> "blush", e621 "butt" -> "ass"), a word's alias when it
 *      names a known tag ("butt focus" -> "ass focus"), "horn" read as "horns", duplicates once,
 *      tags the taxonomy knows and the post's names left alone.
 *   P. derivePostPrompt: with siteSpelling the prompt has Danbooru's tags; without it, the site's.
 *      Searched tags are compared in the same spelling, so they are not appended twice.
 *   L. Which sites are respelled (the loader's import runs in the bundler, not here).
 *
 * Run with: npx ts-node --project __tests__/tsconfig.json __tests__/booru-spelling.verify.ts
 */
import fs from "fs"
import path from "path"
import { respellTagString } from "../lib/prompt/tag-spelling"
import { canonicalTag } from "../lib/prompt/natural/relations"
import { derivePostPrompt, type DerivePostPromptOptions } from "../lib/prompt/derive-post-prompt"
import { usesSiteSpelling } from "../lib/prompt/site-spelling-loader"
import type { BooruPost } from "../lib/booru/types"
import { makeAssert } from "./fixtures/pack-scene-data"

const { assert, done } = makeAssert()
const root = path.join(__dirname, "..")
const CORE: Record<string, string> = JSON.parse(fs.readFileSync(path.join(root, "public/tags-core.json"), "utf8"))
const overrides: Record<string, string> = {}
for (const [tag, slot] of Object.entries(CORE)) overrides[tag.replace(/_/g, " ")] = slot

// R. respellTagString
const tags = (s: string) => s.split(" ")
const r = respellTagString("blushing butt butt_focus horn solo blush long_hair", overrides)
assert(tags(r).includes("blush") && !tags(r).includes("blushing"), "R1 blushing -> blush")
assert(tags(r).includes("ass") && !tags(r).includes("butt"), "R2 e621 butt -> ass")
assert(tags(r).includes("ass_focus"), "R3 butt focus -> ass focus")
assert(tags(r).includes("horns") && !tags(r).includes("horn"), "R4 horn -> horns")
assert(tags(r).filter((t) => t === "blush").length === 1, "R5 blush once although the post has both spellings")
assert(tags(r).includes("long_hair") && tags(r).includes("solo"), "R6 Danbooru tags stay")
assert(respellTagString("blushing", { blushing: "expression" }) === "blushing", "R7 a tag the taxonomy files keeps its name")
assert(respellTagString("butt", overrides, new Set(["butt"])) === "butt", "R8 the post's own names are never respelled")
assert(canonicalTag("butt") === "ass", "R9 relations.ts still exposes canonicalTag")

// P. derivePostPrompt
const post: BooruPost = {
  id: 1, file_url: "", large_file_url: "", preview_file_url: "",
  tag_string: "1girl solo blushing big_breasts butt_focus looking_at_viewer",
  tag_string_artist: "", tag_string_character: "", tag_string_copyright: "", rating: "q", score: 0,
}
const base: DerivePostPromptOptions = {
  excludeInput: "", addInput: "", includeCharacters: true, optimizeTags: false, smartTagExclusion: false,
  tagOverrides: overrides, searchTags: "big_breasts",
}
const promptTags = (o: Partial<DerivePostPromptOptions>) => derivePostPrompt(post, { ...base, ...o }).displayContent.split(",").map((t) => t.trim())
const respelled = promptTags({ siteSpelling: respellTagString })
assert(respelled.includes("blush") && respelled.includes("large breasts") && respelled.includes("ass focus"), `P1 Danbooru spelling: ${respelled.join(", ")}`)
assert(!respelled.includes("big breasts"), "P2 the searched big_breasts is not appended next to large breasts")
const asIs = promptTags({})
assert(asIs.includes("blushing") && asIs.includes("big breasts"), `P3 without siteSpelling the site's tags stay: ${asIs.join(", ")}`)

// L. loader
assert(usesSiteSpelling("rule34") && usesSiteSpelling("e621") && usesSiteSpelling("floofgens"), "L1 Rule34 and e621-engine sites")
assert(!usesSiteSpelling("danbooru") && !usesSiteSpelling("gelbooru") && !usesSiteSpelling(undefined), "L2 not Danbooru or Gelbooru")
done()
