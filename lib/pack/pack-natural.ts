/** The NaturalPromptSource for one Pack Mode prompt: a card's source plus the base character's names, the pack's rating and the library outfit's sentences. */
import type { NaturalPromptSource } from "@/lib/prompt/natural-format"
import type { PackRatingMode } from "@/hooks/use-pack-seed-search"
import { packOutfitDescription, type Outfit } from "@/lib/outfit-swap"
import { promptHasExplicitTag } from "./explicit-tags"
import { normalizeTagForPack, type PackPrompt } from "./pack-generator"

export interface PackNaturalContext {
  provider?: string
  character: string | null
  /** Scenes engine: every character the pack names, base first; with two or more the converter tells them apart by name. */
  characters?: readonly string[]
  /** The base card's copyright field (space-separated), when there is a base card. */
  copyrights?: string
  /** The source's content rating; null when it is not known. */
  contentRating: PackRatingMode | null
  baseRating?: string
  /** Library outfits by id, with their descriptions (outfit-descriptions.json). */
  outfits?: ReadonlyMap<number, Outfit>
  descriptions?: readonly string[]
}

const SCENE_RATING_WORDS: Record<string, string> = { g: "general", s: "sensitive", q: "questionable", e: "explicit" }

/**
 * A pack prompt's rating: the rating of the picture it was built on (`sceneRating`, Scenes engine) wins (a general
 * post tagged "hetero" is still general); else explicit if it carries an explicit tag, else the rating its pass was
 * drawn from ("both" packs keep explicit tags out of their questionable half).
 */
export function packPromptRating(prompt: string, contentRating: PackRatingMode | null, baseRating?: string, sceneRating?: string): string | undefined {
  if (sceneRating && SCENE_RATING_WORDS[sceneRating]) return SCENE_RATING_WORDS[sceneRating]
  if (promptHasExplicitTag(prompt)) return "explicit"
  if (contentRating === "explicit") return "explicit"
  if (contentRating === "questionable" || contentRating === "both") return "questionable"
  if (contentRating === "sfw") return "general"
  return baseRating || undefined
}

/** Booru field spelling of a pack-normalized tag: "kashima (kancolle)" -> "kashima_(kancolle)". */
const fieldTag = (tag: string) => tag.trim().replace(/\s+/g, "_")

/** A prompt tag as pack-normalized text, without a weight or escapes: "(kashima \(kancolle\):1.1)" -> "kashima (kancolle)". */
function bareTag(tag: string): string {
  const trimmed = tag.trim()
  const weighted = /^\((.+):\s*-?\d+(?:\.\d+)?\)$/.exec(trimmed)
  return normalizeTagForPack((weighted ? weighted[1] : trimmed).replace(/\\(?=[()])/g, ""))
}

export function packNaturalSource(prompt: PackPrompt, context: PackNaturalContext): NaturalPromptSource {
  const tags = new Set(prompt.prompt.split(",").map(bareTag).filter(Boolean))
  // The name goes in only while the prompt still has it.
  const named = !!context.character && tags.has(bareTag(context.character))
  const cast = (context.characters ?? []).filter((name) => tags.has(bareTag(name)))
  const outfit = prompt.outfitId !== undefined ? context.outfits?.get(prompt.outfitId) : undefined
  const text = prompt.outfitId !== undefined ? context.descriptions?.[prompt.outfitId] : undefined
  const outfitDescription = outfit && text ? packOutfitDescription(outfit, text, prompt.prompt) : undefined
  return {
    prompt: prompt.prompt,
    ...(cast.length >= 2
      ? { characters: cast.map(fieldTag).join(' ') }
      : named ? { characters: fieldTag(context.character!) } : {}),
    ...(named && context.copyrights ? { copyrights: context.copyrights } : {}),
    rating: packPromptRating(prompt.prompt, context.contentRating, context.baseRating, prompt.sceneRating),
    provider: context.provider,
    ...(outfitDescription ? { outfitDescription } : {}),
  }
}
