import type { MessageKey } from "@/lib/i18n"
import { tCurrent } from "@/lib/i18n/use-i18n"
import { formatSubcategoryLabel, type TagCategory } from "@/lib/tag-taxonomy"

const CATEGORY_KEYS: Record<TagCategory, MessageKey> = {
  appearance: "tag.category.appearance",
  clothing: "tag.category.clothing",
  equipment: "tag.category.equipment",
  pose: "tag.category.pose",
  scenery: "tag.category.scenery",
  creature: "tag.category.creature",
  other: "tag.category.other",
}

const SUBCATEGORY_KEYS: Record<string, MessageKey> = {
  hair: "tag.sub.hair",
  eyes: "tag.sub.eyes",
  anatomy: "tag.sub.anatomy",
  demographics: "tag.sub.demographics",
  outfit: "tag.sub.outfit",
  top: "tag.sub.top",
  bottom: "tag.sub.bottom",
  underwear: "tag.sub.underwear",
  headwear: "tag.sub.headwear",
  eyewear: "tag.sub.eyewear",
  legwear: "tag.sub.legwear",
  footwear: "tag.sub.footwear",
  accents: "tag.sub.accents",
  weapon: "tag.sub.weapon",
  handheld: "tag.sub.handheld",
  camera: "tag.sub.camera",
  posture: "tag.sub.posture",
  gesture: "tag.sub.gesture",
  expression: "tag.sub.expression",
  kinetic: "tag.sub.kinetic",
  combat: "tag.sub.combat",
  interaction: "tag.sub.interaction",
  physiological: "tag.sub.physiological",
  setting: "tag.sub.setting",
  props: "tag.sub.props",
  atmosphere: "tag.sub.atmosphere",
  animal: "tag.sub.animal",
  character: "tag.sub.character",
  copyright: "tag.sub.copyright",
  artist: "tag.sub.artist",
  style: "tag.sub.style",
  layout: "tag.sub.layout",
  meta: "tag.sub.meta",
}

export function categoryLabel(category: TagCategory): string {
  return tCurrent(CATEGORY_KEYS[category])
}

export function subcategoryLabel(subcategory?: string | null): string {
  if (!subcategory) return ""
  const key = SUBCATEGORY_KEYS[subcategory]
  return key ? tCurrent(key) : formatSubcategoryLabel(subcategory)
}
