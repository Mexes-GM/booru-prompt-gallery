import type { TagCategory } from "@/lib/tag-classifier"

/**
 * Shared per-category color classes for the sticky-footer chrome (Merge,
 * Variations, Pack Builder).
 */

/** Removable tag chip (bg + text + border), the most commonly reused style. */
export const CATEGORY_CHIP_CLASS: Record<TagCategory, string> = {
  appearance: 'text-cat-appearance-text bg-cat-appearance-soft border-cat-appearance-border',
  clothing: 'text-cat-clothing-text bg-cat-clothing-soft border-cat-clothing-border',
  equipment: 'text-cat-equipment-text bg-cat-equipment-soft border-cat-equipment-border',
  pose: 'text-cat-pose-text bg-cat-pose-soft border-cat-pose-border',
  scenery: 'text-cat-scenery-text bg-cat-scenery-soft border-cat-scenery-border',
  creature: 'text-cat-creature-text bg-cat-creature-soft border-cat-creature-border',
  other: 'text-muted-foreground bg-muted border-transparent',
}

/** Selected/active toggle state (category filter buttons, "roll" selectors). */
export const CATEGORY_ACTIVE_CLASS: Record<TagCategory, string> = {
  appearance: 'bg-cat-appearance-soft border-cat-appearance-border text-cat-appearance-text shadow-sm',
  clothing: 'bg-cat-clothing-soft border-cat-clothing-border text-cat-clothing-text shadow-sm',
  equipment: 'bg-cat-equipment-soft border-cat-equipment-border text-cat-equipment-text shadow-sm',
  pose: 'bg-cat-pose-soft border-cat-pose-border text-cat-pose-text shadow-sm',
  scenery: 'bg-cat-scenery-soft border-cat-scenery-border text-cat-scenery-text shadow-sm',
  creature: 'bg-cat-creature-soft border-cat-creature-border text-cat-creature-text shadow-sm',
  other: 'bg-muted border-muted-foreground/30 text-foreground shadow-sm',
}

/** Text-only accent, no background/border (Merge's SymbolTag label). */
export const CATEGORY_TEXT_CLASS: Record<TagCategory, string> = {
  appearance: 'text-cat-appearance-text',
  clothing: 'text-cat-clothing-text',
  equipment: 'text-cat-equipment-text',
  pose: 'text-cat-pose-text',
  scenery: 'text-cat-scenery-text',
  creature: 'text-cat-creature-text',
  other: 'text-muted-foreground',
}

/** Dashed-border outline accent (Merge's SymbolTag border/background). */
export const CATEGORY_BORDER_CLASS: Record<TagCategory, string> = {
  appearance: 'border-cat-appearance-border bg-cat-appearance/5',
  clothing: 'border-cat-clothing-border bg-cat-clothing/5',
  equipment: 'border-cat-equipment-border bg-cat-equipment/5',
  pose: 'border-cat-pose-border bg-cat-pose/5',
  scenery: 'border-cat-scenery-border bg-cat-scenery/5',
  creature: 'border-cat-creature-border bg-cat-creature/5',
  other: 'border-border/50 bg-muted/30',
}
