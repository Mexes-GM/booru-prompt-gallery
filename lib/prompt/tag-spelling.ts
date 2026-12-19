/**
 * Danbooru's spelling of other boorus' tags ("boobs" -> "breasts", "butt focus" -> "ass focus"),
 * from Danbooru's alias table. Light on purpose: card prompts load it on its own
 * (site-spelling-loader.ts), without the implication graph relations.ts reads.
 */
import { TAG_ALIASES } from "./natural/tag-aliases"

// One-word aliases ("butt" -> "ass", "cock" -> "penis") also spell the longer tags they appear in.
const WORD_ALIASES = new Map(Object.entries(TAG_ALIASES).filter(([from, to]) => !from.includes(" ") && !to.includes(" ")))

/** "cock" -> "penis": the Danbooru word for a word another booru uses, for comparing tags. */
export function canonicalWord(word: string): string {
  return WORD_ALIASES.get(word) ?? word
}

/** Danbooru's spelling of a tag: its alias, else its words' aliases when that names a known tag ("butt focus" -> "ass focus"). */
export function canonicalTag(tag: string, isKnown: (tag: string) => boolean = () => false): string {
  const alias = TAG_ALIASES[tag]
  if (alias) return alias
  if (!tag.includes(" ")) return tag
  const words = tag.split(" ")
  const respelled = words.map(canonicalWord).join(" ")
  return respelled !== tag && isKnown(respelled) ? TAG_ALIASES[respelled] ?? respelled : tag
}

const spaced = (tag: string) => tag.toLowerCase().replace(/_/g, " ").trim()

/**
 * A post's space-separated tag string with each tag in Danbooru's spelling, once each, in order.
 * Tags the taxonomy (`overrides`) files under their own name stay as they are, and so do the
 * post's character, series and artist names (`names`, spaced).
 */
export function respellTagString(tagString: string, overrides: Record<string, string>, names: ReadonlySet<string> = new Set()): string {
  const known = (tag: string) => !!(overrides[tag] ?? overrides[tag.replace(/ /g, "_")])
  const out: string[] = []
  const seen = new Set<string>()
  for (const raw of tagString.split(/\s+/)) {
    if (!raw) continue
    const tag = spaced(raw)
    const to = names.has(tag) || known(tag) ? tag : canonicalTag(tag, known)
    const written = to === tag ? raw : to.replace(/ /g, "_")
    const key = spaced(written)
    if (seen.has(key)) continue
    seen.add(key)
    out.push(written)
  }
  return out.join(" ")
}
