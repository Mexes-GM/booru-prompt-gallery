/**
 * Replace rules that rename people ("*girl*" -> "woman") leave tags no booru has ("1woman",
 * "dragon woman"). Everything that reads who is in the picture must treat them as the originals.
 *
 * Run with: npx ts-node --project __tests__/tsconfig.json __tests__/replaced-people-words.verify.ts
 */
import { cleanPrompt } from "../lib/cleanPrompt"
import { isOutfitEligible } from "../lib/outfit-swap"
import { asBooruPeopleWords, booruCountTag, booruPersonTag } from "../lib/people-words"
import { formatPrompt, naturalPromptInput } from "../lib/prompt/natural-format"
import type { PhraseDictionary } from "../lib/prompt/natural"
import { resolveTagConflicts } from "../lib/tag-conflicts"

let passed = 0
let failed = 0

function equal(actual: unknown, expected: unknown, label: string) {
  if (JSON.stringify(actual) === JSON.stringify(expected)) passed++
  else {
    failed++
    console.error(`FAIL: ${label}\n  expected ${JSON.stringify(expected)}\n  got      ${JSON.stringify(actual)}`)
  }
}

const overrides: Record<string, string> = {
  "1girl": "appearance:demographics",
  "1boy": "appearance:demographics",
  "dragon girl": "appearance:anatomy",
  "blue hair": "appearance:hair",
  hoodie: "clothing:top",
  "black gloves": "clothing:accessories",
  "elbow gloves": "clothing:accessories",
}
const phrases: PhraseDictionary = { "dragon girl": { kind: "is", text: "a dragon girl" } }
const RULES = [{ find: "*girl*", replace: "woman" }, { find: "*boy*", replace: "man" }]

const clean = (tags: string, rules = RULES) => cleanPrompt(tags, "", "", "", { wordReplacements: rules, escapeOutput: false, tagOverrides: overrides })
const prose = (prompt: string, rating = "g", provider = "danbooru") =>
  formatPrompt("flux2", naturalPromptInput({ prompt, rating, provider }, overrides), overrides, { phrases }).text

// ── 1) The words ──
{
  const counts = { "1woman": "1girl", "2women": "2girls", "2womans": "2girls", "1man": "1boy", "2 men": "2boys", "6+womans": "6+girls", "multiple womans": "multiple girls", "1man1woman": "1boy1girl" }
  for (const [tag, booru] of Object.entries(counts)) equal(booruCountTag(tag), booru, `count: ${tag}`)
  for (const tag of ["dragon woman", "old man", "human", "manly", "woman on top", "1girl"]) equal(booruCountTag(tag), tag, `not a renamed count: ${tag}`)
  equal(asBooruPeopleWords("dragon woman"), "dragon girl", "a kind of person")
  equal(asBooruPeopleWords("human"), "human", "'human' is not 'man'")
  equal([booruPersonTag("woman"), booruPersonTag("man")], ["1girl", "1boy"], "a bare word is one person")
}

// ── 2) Natural language: the person is the subject, in the user's word ──
{
  const one = prose(clean("1girl solo blue_hair hoodie"))
  equal(one, "An anime-style illustration of a woman, with blue hair. She wears a hoodie.", "one woman")
  for (const provider of ["danbooru", "gelbooru", "rule34"]) {
    equal(/figure|1woman|Additional/.test(prose(clean("1girl solo blue_hair hoodie"), "g", provider)), false, `no leftover count tag (${provider})`)
  }
  equal(prose(clean("1girl dragon_girl blue_hair")), "An anime-style illustration of a woman, a dragon woman, with blue hair.", "a kind of person keeps its place")
  equal(prose(clean("2girls blue_hair")), "An anime-style illustration of two women, with blue hair.", "'2womans' reads as 'two women'")
  equal(prose(clean("1girl, 1boy")), "An anime-style illustration of a woman and a man.", "a pair")
  equal(prose(clean("1girl, 1boy", [RULES[0]])), "An anime-style illustration of a woman and a boy.", "only the word the rule names changes")
  equal(prose(clean("1girl blue_hair", [{ find: "1girl", replace: "woman" }])), "An anime-style illustration of a woman, with blue hair.", "a bare 'woman'")
  equal(prose("1girl, blue hair"), "An anime-style illustration of a girl, with blue hair.", "without rules nothing changes")
  equal(prose("blue hair"), "An anime-style illustration of a figure with blue hair.", "nobody counted: lowercase inside the sentence")
}

// ── 3) Tags: same order and same merging as the originals ──
{
  const renamed = (tags: string) => tags.replace(/girl/g, "woman").replace(/boy/g, "man")
  for (const tags of ["hoodie blue_hair 1girl", "1girl 1boy black_gloves elbow_gloves", "hoodie dragon_girl 1girl blue_hair"]) {
    equal(clean(tags), renamed(clean(tags, [])), `same prompt but for the words: ${tags}`)
  }
}

// ── 4) Random outfit and Smart Tag Exclusion ──
{
  equal([["1woman", "solo"], ["solo", "woman"], ["1woman", "1man"], ["2womans"]].map(isOutfitEligible), [true, true, false, false], "outfits: one woman only")
  const conflicts = (base: string) => resolveTagConflicts([base], ["2girls", "smile"]).validTags
  equal(conflicts("1woman"), conflicts("1girl"), "conflicts: '1woman' blocks what '1girl' blocks")
}

console.log(`\n${passed} passed, ${failed} failed`)
if (failed > 0) process.exit(1)
