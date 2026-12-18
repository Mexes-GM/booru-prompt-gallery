/**
 * Tags that place a prompt in the "explicit" rating rather than "questionable", on the line lib/background-context.ts
 * draws: a depicted act (SEXUAL_ACT_TAGS) is explicit, exposure alone (NUDITY_TAGS) is not. The word list also catches
 * variants ("rough sex") by whole word, because the vocabulary's substring flag is too loose ("butterfly").
 */
import { SEXUAL_ACT_TAGS } from "../background-context"
import type { PackRatingMode } from "@/hooks/use-pack-seed-search"

const EXPLICIT_WORDS = new Set([
  "sex", "sexual", "hetero", "rape", "raped", "gangbang", "orgy", "threesome", "mating",
  "oral", "vaginal", "anal", "penetration", "insertion", "erection",
  "cum", "cumdrip", "precum", "semen", "ejaculation", "creampie", "bukkake", "lactation",
  "orgasm", "ahegao", "fellatio", "irrumatio", "deepthroat", "cunnilingus", "anilingus",
  "paizuri", "handjob", "footjob", "thighjob", "masturbation", "fingering", "groping",
  "tribadism", "doggystyle", "missionary", "spitroast",
  "dildo", "vibrator", "condom", "lube",
])

/** Explicit as a whole tag, though their words alone aren't ("rub", "crotch"). */
const EXPLICIT_TAGS = new Set(["crotch rub"])

function cleanTag(tag: string): string {
  return tag
    .toLowerCase()
    .replace(/:\s*\d+(\.\d+)?\s*\)*\s*$/, "")
    .replace(/\\?[()[\]{}]/g, " ")
    .replace(/_/g, " ")
    .replace(/\s+/g, " ")
    .trim()
}

export function isExplicitTag(tag: string): boolean {
  const clean = cleanTag(tag)
  if (SEXUAL_ACT_TAGS.has(clean) || EXPLICIT_TAGS.has(clean)) return true
  return clean.split(" ").some((w) => EXPLICIT_WORDS.has(w))
}

export function promptHasExplicitTag(prompt: string): boolean {
  return prompt.split(",").some((tag) => isExplicitTag(tag))
}

/** "require": every prompt carries an explicit tag; "forbid": none is sampled; null: no rule. */
export type RatingRule = "require" | "forbid" | null

export interface RatingPass {
  rule: RatingRule
  count: number
}

/** Passes for `count` prompts: one for a single rating, two for "both" (explicit half first, rounding up). */
export function ratingPasses(rating: PackRatingMode | null, count: number): RatingPass[] {
  if (rating === "explicit") return [{ rule: "require", count }]
  if (rating === "questionable" || rating === "sfw") return [{ rule: "forbid", count }]
  if (rating === "both") {
    const half = Math.ceil(count / 2)
    return [{ rule: "require", count: half }, { rule: "forbid", count: count - half }]
  }
  return [{ rule: null, count }]
}

export function ratingRuleArgs(rule: RatingRule): {
  requiredTag?: (tag: string) => boolean
  forbiddenTag?: (tag: string) => boolean
} {
  if (rule === "require") return { requiredTag: isExplicitTag }
  if (rule === "forbid") return { forbiddenTag: isExplicitTag }
  return {}
}

/** Round-robin merge, so a "both" pack alternates instead of stacking one half on top. */
export function interleave<T>(lists: T[][]): T[] {
  const out: T[] = []
  const longest = Math.max(0, ...lists.map((l) => l.length))
  for (let i = 0; i < longest; i++) {
    for (const list of lists) if (i < list.length) out.push(list[i])
  }
  return out
}
