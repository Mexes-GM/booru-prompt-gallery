/**
 * Prompt-aware selection for the "Detailed Random" background mode: the post's own
 * tags narrow the presets, so an explicit scene doesn't land in a flower field and a
 * post set in a classroom keeps a classroom.
 *
 *   1. Location hints win (`balanced`, `strict`): real scenery tags are ground truth,
 *      so a post tagged `beach` gets a beach preset even when explicit.
 *   2. Without a usable hint, the exposure gate keeps the scene out of exposed places.
 *
 * `free` skips both and picks uniformly. Selection is deterministic and never ends
 * with an empty pool.
 */
import { exposureOf, locationHintsFrom, locationIdOf, type Exposure, type LocationId } from "./background-locations"

/**
 * What the scene implies about the setting. `nudity` alone gates nothing at
 * `balanced` (beaches, onsen and open nature are plausible); `act` does.
 */
export type Explicitness = "none" | "nudity" | "act"

/**
 * Tags that imply a depicted sexual act. Precision over recall: a false positive
 * drags an innocent post into indoor-only backgrounds, so generic words (`licking`,
 * `riding`, `grinding`, `straddling`) are intentionally absent.
 */
export const SEXUAL_ACT_TAGS: ReadonlySet<string> = new Set([
  // Intercourse and positions
  "sex", "sexual intercourse", "vaginal", "anal", "hetero",
  "sex from behind", "standing sex", "suspended congress", "doggystyle",
  "missionary", "cowgirl position", "reverse cowgirl position", "girl on top",
  "mating press", "prone bone", "spitroast", "double penetration",
  "penetration", "imminent penetration", "insertion",
  // Oral and manual
  "oral", "fellatio", "cunnilingus", "irrumatio", "deepthroat",
  "handjob", "footjob", "thighjob", "paizuri",
  "masturbation", "fingering", "nipple sucking", "breast sucking",
  "tribadism", "scissoring",
  // Aftermath
  "cum", "cum inside", "cum in pussy", "cum in mouth", "cum on body",
  "cum on breasts", "cum on face", "creampie", "ejaculation", "facial",
  "after sex", "afterglow",
  // Group
  "threesome", "group sex", "gangbang", "orgy",
])

/** Nudity or exposure without a depicted act. */
export const NUDITY_TAGS: ReadonlySet<string> = new Set([
  "nude", "naked", "completely nude", "nude female", "nude male",
  "topless", "bottomless", "bare breasts", "nipples", "areolae",
  "pussy", "penis", "uncensored", "no panties", "convenient censoring",
])

/**
 * - `free`: ignore the post entirely, hints included (maximum variety).
 * - `balanced` (default): gate only a depicted act, and only out of `public` places;
 *   `semi` ones (an empty classroom, a back alley) stay eligible.
 * - `strict`: gate nudity too, and only `private` places count as secluded.
 */
export type MatchStrictness = "strict" | "balanced" | "free"

/** What a post's own tags and rating say about the scene. */
export interface BackgroundContext {
  explicitness: Explicitness
  /** Locations the post's scenery points at, tied at the best support; empty when none. */
  locationHints: LocationId[]
}

export type NormalizedRating = "general" | "sensitive" | "questionable" | "explicit" | "unknown"

/**
 * Providers disagree on rating vocabulary (`g|s|q|e`, e621's `s|q|e`, Gelbooru's long
 * forms and `safe`), but the first letter is unambiguous across all of them.
 */
export function normalizeRating(rating: string | undefined): NormalizedRating {
  switch (rating?.trim().toLowerCase().charAt(0)) {
    case "g": return "general"
    case "s": return "sensitive"
    case "q": return "questionable"
    case "e": return "explicit"
    default: return "unknown"
  }
}

function normalizeTagLocal(tag: string): string {
  return tag.replace(/_/g, " ").toLowerCase().trim().replace(/\s{2,}/g, " ")
}

/**
 * `tags` must be the post's OWN tags, not the user's added ones, so every pipeline
 * rendering the same card (copy prompt, copy categories) picks the same background.
 *
 * `rating` can only raise explicitness to `nudity`, never lower it: provider ratings
 * are too inconsistent to veto a tag-based signal.
 */
export function deriveBackgroundContext(options: {
  tags: readonly string[]
  rating?: string
}): BackgroundContext {
  const { tags, rating } = options
  const normalized = tags.map(normalizeTagLocal)

  let explicitness: Explicitness = "none"
  if (normalized.some((t) => SEXUAL_ACT_TAGS.has(t))) {
    explicitness = "act"
  } else if (normalized.some((t) => NUDITY_TAGS.has(t))) {
    explicitness = "nudity"
  } else {
    const normalizedRating = normalizeRating(rating)
    if (normalizedRating === "explicit" || normalizedRating === "questionable") {
      explicitness = "nudity"
    }
  }

  return { explicitness, locationHints: locationHintsFrom(normalized) }
}

/**
 * Never null for a non-empty dataset: each narrowing falls back to the wider pool
 * (an empty pool would silently inject no background). Deterministic for the same
 * inputs and rng, and consumes `rng` exactly once on every path.
 */
export function selectDetailedPreset(
  presets: readonly string[][],
  context: BackgroundContext | undefined,
  rng: () => number,
  strictness: MatchStrictness = "balanced",
): string[] | null {
  if (presets.length === 0) return null

  const pick = (pool: readonly string[][]) => pool[Math.floor(rng() * pool.length)]

  if (!context || strictness === "free") return pick(presets)

  if (context.locationHints.length > 0) {
    const hinted = new Set(context.locationHints)
    const matching = presets.filter((preset) => {
      const id = locationIdOf(preset)
      return id !== null && hinted.has(id)
    })
    if (matching.length > 0) return pick(matching)
  }

  const gates = context.explicitness === "act" || (strictness === "strict" && context.explicitness === "nudity")
  if (gates) {
    const requiredMaxExposure: Exposure = strictness === "strict" ? "private" : "semi"
    const rank: Record<Exposure, number> = { private: 0, semi: 1, public: 2 }
    const secluded = presets.filter(
      (preset) => rank[exposureOf(locationIdOf(preset))] <= rank[requiredMaxExposure],
    )
    if (secluded.length > 0) return pick(secluded)
  }

  return pick(presets)
}
