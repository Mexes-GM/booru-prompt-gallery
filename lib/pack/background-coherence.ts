/**
 * Plain vs. detailed background coherence: a prompt shouldn't say "white background" and also place the
 * character in a classroom or under fireworks. Complements the slot constraints (one scenery:setting per prompt).
 */
import { getTagSlotFromOverrides } from "../tag-taxonomy"
import { isBackgroundTag } from "../background-detector"

const PLAIN_BACKGROUND_RE =
  /^(simple|plain|white|black|grey|gray|red|blue|green|yellow|purple|pink|orange|brown|aqua|beige|cyan|teal|light blue|dark|multicolored|two-tone|gradient|transparent|solid color|monochrome|halftone|polka dot|striped|checkered|patterned|dotted|heart|star \(symbol\)|sparkle|abstract) background$/

/** Sky and weather: they place the scene outdoors, which a plain backdrop can't be. */
const SKY_RE = /\b(sky|skies|cloud|clouds|cloudy|stars?|starry|moon|sun|sunset|sunrise|fireworks|aurora|rain|snowing|rainbow|horizon)\b/
const SKY_EXACT = new Set([
  "sky", "blue sky", "night sky", "starry sky", "cloudy sky", "cloud", "clouds", "fireworks",
  "moon", "full moon", "crescent moon", "sun", "sunset", "sunrise", "aurora", "rainbow", "horizon", "rain",
])

export function isPlainBackgroundTag(tag: string): boolean {
  const t = tag.toLowerCase().replace(/_/g, " ").trim()
  return t === "monochrome background" || PLAIN_BACKGROUND_RE.test(t)
}

export function isSceneTag(tag: string, tagOverrides?: Record<string, string>): boolean {
  const t = tag.toLowerCase().replace(/_/g, " ").trim()
  if (isPlainBackgroundTag(t)) return false
  const slot = getTagSlotFromOverrides(t, tagOverrides)?.slot
  if (slot === "scenery:setting" || slot === "scenery:props") return true
  if (slot === "scenery:atmosphere") return SKY_RE.test(t)
  // Slot unknown: only exact scene keywords — a word match would catch "star earrings" or "sun hat".
  if (!slot) return (isBackgroundTag(t) && !t.endsWith(" background")) || SKY_EXACT.has(t)
  return false
}

/** A tag about the picture's surroundings, plain or not. A known slot outside scenery counts only when it names a background ("sun hat" never does). */
export function isEnvironmentTag(tag: string, tagOverrides?: Record<string, string>): boolean {
  const t = tag.toLowerCase().replace(/_/g, " ").trim()
  if (t.endsWith(" background") || isPlainBackgroundTag(t)) return true
  const slot = getTagSlotFromOverrides(t, tagOverrides)?.slot
  if (slot) return slot.startsWith("scenery:")
  return isSceneTag(t, tagOverrides) || SKY_RE.test(t)
}

export function conflictsWithBackground(
  candidate: string,
  existingTags: readonly string[],
  tagOverrides?: Record<string, string>
): boolean {
  if (isPlainBackgroundTag(candidate)) return existingTags.some((t) => isSceneTag(t, tagOverrides))
  if (isSceneTag(candidate, tagOverrides)) return existingTags.some((t) => isPlainBackgroundTag(t))
  return false
}
