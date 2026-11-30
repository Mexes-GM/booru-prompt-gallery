/** Final touch for Pack Mode prompts: "Always add" tags go first, as typed (the generator's normalization would turn "score_7" into "score 7"). */
import { splitCommaSeparatedTags } from "../utils/tag-utils"

/** Pony/Illustrious-style quality tags whose underscores are part of the tag. */
const UNDERSCORE_TAG_RE = /^(score [0-9]+( up)?|source (anime|furry|pony|cartoon|real|manga)|rating (safe|questionable|explicit|sfw|nsfw|general|sensitive))$/

export function restoreUnderscoreTag(tag: string): string {
  const t = tag.trim()
  const spaced = t.toLowerCase().replace(/_/g, " ")
  return UNDERSCORE_TAG_RE.test(spaced) ? spaced.replace(/ /g, "_") : t
}

export function parseAlwaysAddTags(text: string): string[] {
  return Array.from(new Set(splitCommaSeparatedTags(text).map((t) => t.trim()).filter(Boolean)))
}

const matchKey = (tag: string) => tag.trim().toLowerCase().replace(/_/g, " ")

/** Puts `alwaysAdd` first as typed, drops the generator's normalized copies, restores underscores on quality tags. */
export function finalizePackPrompt(prompt: string, alwaysAdd: readonly string[]): string {
  const front = new Set(alwaysAdd.map(matchKey))
  const rest = prompt
    .split(",")
    .map((t) => t.trim())
    .filter((t) => t && !front.has(matchKey(t)))
    .map(restoreUnderscoreTag)
  return [...alwaysAdd, ...rest].join(", ")
}
