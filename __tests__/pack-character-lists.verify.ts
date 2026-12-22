/**
 * The visitor's own lists of characters (lib/pack/character-lists.ts), a source of random characters:
 *   1. what storage gives back is cleaned, and names are numbered;
 *   2. finding characters by name and pasting several;
 *   3. the draw: only the list's characters, all of them within reach, forms included, never one the index lacks;
 *   4. a pack keeps its list, and follows it while it exists.
 *
 * Run with: npm test -- pack-character-lists
 */
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { briefFromCharacters } from "../lib/pack/brief-history"
import { readCharacterIndex, type StoredCharacterIndex } from "../lib/pack/cast-picker"
import {
  currentSource, findCharacters, listSource, MAX_LIST_CHARACTERS, nextListName, readCharacterLists, resolveCharacters, withCharacters,
  type CharacterList,
} from "../lib/pack/character-lists"
import { castBrief, drawRandomCast, setRandomCast } from "../lib/pack/random-cast"

const SERIES = ["final fantasy vii", "genshin impact", "resident evil", "original"]
const STORED: StoredCharacterIndex = {
  version: 1,
  series: SERIES,
  characters: [
    ["tifa lockhart", 0, 9000, "g"],
    ["tifa lockhart (dress)", 0, 800, "g"],
    ["cloud strife", 0, 8000, "b"],
    ["jean (genshin impact)", 1, 7000, "g", "jean gunnhildr"],
    ["yelan (genshin impact)", 1, 6000, "g"],
    ["ada wong", 2, 5000, "g"],
    ["someone's oc", 3, 20000, "g"],
    ...Array.from({ length: 60 }, (_, i): [string, number, number, string] => [`agent ${i}`, 2, 1000 - i, "g"]),
  ],
}
const INDEX = readCharacterIndex(STORED)!
const listOf = (...tags: string[]): CharacterList => ({ id: "a", name: "Mine", tags })
const names = (cs: ReadonlyArray<{ tag: string }>) => cs.map((c) => c.tag)

let passed = 0
const check = (name: string, fn: () => void) => {
  try {
    fn()
    passed++
  } catch (err) {
    console.error(`FAIL: ${name}`)
    throw err
  }
}

check("stored lists: malformed ones are dropped, repeats and long lists trimmed", () => {
  assert.deepEqual(readCharacterLists(null), [])
  assert.deepEqual(readCharacterLists({ a: 1 }), [])
  const many = Array.from({ length: MAX_LIST_CHARACTERS + 5 }, (_, i) => `c${i}`)
  const read = readCharacterLists([
    listOf("Tifa_Lockhart", "tifa lockhart", 3 as unknown as string, " "),
    { ...listOf("x"), name: "same id" }, { id: "b", name: "no tags" }, null,
    { id: "c", name: "long", tags: many },
  ])
  assert.deepEqual(read[0], listOf("tifa lockhart"))
  assert.deepEqual(read.map((l) => l.id), ["a", "c"])
  assert.equal(read[1].tags.length, MAX_LIST_CHARACTERS)
})

check("a new list takes the first free number", () => {
  assert.equal(nextListName([], "List"), "List 1")
  assert.equal(nextListName([{ name: "list 1" }, { name: "List 3" }], "List"), "List 2")
})

check("finding: by prefix, by any word, by Rule34's name, without those already in", () => {
  assert.deepEqual(names(findCharacters(INDEX, "tifa")), ["tifa lockhart", "tifa lockhart (dress)"])
  assert.deepEqual(names(findCharacters(INDEX, "lockhart tifa")), ["tifa lockhart", "tifa lockhart (dress)"])
  assert.deepEqual(names(findCharacters(INDEX, "genshin")), ["jean (genshin impact)", "yelan (genshin impact)"])
  assert.deepEqual(names(findCharacters(INDEX, "gunnhildr")), ["jean (genshin impact)"])
  assert.deepEqual(names(findCharacters(INDEX, "tifa", ["tifa lockhart"])), ["tifa lockhart (dress)"])
  assert.deepEqual(findCharacters(INDEX, "t"), [])
  assert.deepEqual(findCharacters(INDEX, "someone's oc"), [], "original characters are not in the index")
})

check("pasting: commas and lines, underscores, escaped parentheses, bare and Rule34 names; the rest is told", () => {
  const { tags, unknown } = resolveCharacters(INDEX, "Tifa_Lockhart, jean \\(genshin impact\\)\nyelan, jean gunnhildr\r\nAda Wong, Nobody Here,")
  assert.deepEqual(tags, ["tifa lockhart", "jean (genshin impact)", "yelan (genshin impact)", "ada wong"])
  assert.deepEqual(unknown, ["Nobody Here"])
  assert.deepEqual(resolveCharacters(INDEX, "tifa, ada, cloud"), { tags: ["tifa lockhart", "ada wong", "cloud strife"], unknown: [] }, "first names")
})

check("adding keeps the order, without repeats or going past the limit", () => {
  assert.deepEqual(withCharacters(listOf("b", "a"), ["a", "c"]).tags, ["b", "a", "c"])
  assert.equal(withCharacters(listOf(), Array.from({ length: 300 }, (_, i) => `c${i}`)).tags.length, MAX_LIST_CHARACTERS)
})

const args = { gender: "any" as const, count: 10, seed: 4, provider: "danbooru" as const }

check("the draw: the list's characters whatever their gender, forms included, none the index lacks", () => {
  const source = listSource(listOf("cloud strife", "tifa lockhart (dress)", "ada wong", "someone's oc", "made up"))
  const drawn = drawRandomCast(INDEX, { ...args, source })
  assert.deepEqual(names(drawn).sort(), ["ada wong", "cloud strife", "tifa lockhart (dress)"])
  assert.equal(drawn.find((c) => c.tag === "cloud strife")!.role, "boy")
  assert.equal(drawRandomCast(INDEX, { ...args, source, count: 2 }).length, 2)
  assert.equal(drawRandomCast(INDEX, { ...args, source: listSource(listOf("jean (genshin impact)")), provider: "rule34" })[0].tag, "jean gunnhildr")
})

check("a small pack reaches the whole of a long list", () => {
  const source = listSource(listOf(...Array.from({ length: 60 }, (_, i) => `agent ${i}`)))
  const seen = new Set<string>()
  for (let seed = 0; seed < 400; seed++) names(drawRandomCast(INDEX, { ...args, source, count: 2, seed })).forEach((t) => seen.add(t))
  assert.equal(seen.size, 60)
})

check("a pack follows its list while it exists, and keeps its copy after", () => {
  const source = listSource(listOf("ada wong"))
  const edited = { ...listOf("ada wong", "cloud strife"), name: "Renamed" }
  assert.deepEqual(currentSource(source, [edited]), listSource(edited))
  assert.equal(currentSource(source, []), source)
  assert.equal(currentSource(source, [listOf()]), source, "an emptied list")
  assert.deepEqual(currentSource({ kind: "popular" }, [edited]), { kind: "popular" })
  const brief = setRandomCast(briefFromCharacters([]), { source, gender: "any", drawn: drawRandomCast(INDEX, { ...args, source }) })
  assert.deepEqual(castBrief(brief).who.map((c) => c.tag), ["ada wong"])
})

check("the shipped index: common names are found", () => {
  const shipped = readCharacterIndex(JSON.parse(readFileSync(join(process.cwd(), "public/character-index.json"), "utf8")))!
  assert.equal(findCharacters(shipped, "tifa")[0].tag, "tifa lockhart")
  assert.deepEqual(resolveCharacters(shipped, "tifa, frieren"), { tags: ["tifa lockhart", "frieren"], unknown: [] })
  assert.equal(findCharacters(shipped, "ada")[0].tag, "ada wong", "a whole first word before a longer one")
  assert.deepEqual(resolveCharacters(shipped, "2B (nier:automata), Tifa Lockhart, makima").tags.slice(-2), ["tifa lockhart", "makima (chainsaw man)"])
})

console.log(`pack-character-lists: ${passed} passed`)
