/**
 * Single source of truth for the tag taxonomy: adding a category means appending its id and
 * definition here, and TypeScript reports every place that needs a decision. React-free so
 * server actions can import it. The database's CHECK constraints on category columns cannot
 * read this file: widening the taxonomy needs a migration too.
 */

/** Canonical order: the order tags are emitted in a built prompt and Pack Mode lists its axes. */
export const TAG_CATEGORY_IDS = [
  'appearance',
  'clothing',
  'equipment',
  'pose',
  'scenery',
  'creature',
  'other',
] as const

export type TagCategory = (typeof TAG_CATEGORY_IDS)[number]

/** Accent colour family per category, shared by every surface that renders one. */
type TagCategoryAccent = 'blue' | 'green' | 'amber' | 'purple' | 'orange' | 'teal' | 'neutral'

/** Icon identity per category; resolved to a component in components/tag-category-icon.ts. */
export type TagCategoryIconName = 'face' | 'shirt' | 'sword' | 'person' | 'mountain' | 'paw' | 'package'

interface TagCategoryDefinition {
  id: TagCategory
  label: string
  /** Label where the bucket is work to do ("Unclassified" for `other`). */
  alternateLabel?: string
  description: string
  accent: TagCategoryAccent
  iconName: TagCategoryIconName
  /** Not for the `other` catch-all; the richness score is calibrated over these axes. */
  isRichnessAxis: boolean
  /** Varying `other` would sample noise. */
  isPackAxis: boolean
}

export const TAG_CATEGORIES = {
  appearance: {
    id: 'appearance',
    label: 'Appearance',
    description: 'Physical traits like eye color, hair style, skin tone',
    accent: 'blue',
    iconName: 'face',
    isRichnessAxis: true,
    isPackAxis: true,
  },
  clothing: {
    id: 'clothing',
    label: 'Clothing',
    description: 'Attire, accessories, and footwear',
    accent: 'green',
    iconName: 'shirt',
    isRichnessAxis: true,
    isPackAxis: true,
  },
  equipment: {
    id: 'equipment',
    label: 'Equipment',
    description: 'Weapons, handheld props, and character items',
    accent: 'amber',
    iconName: 'sword',
    isRichnessAxis: true,
    isPackAxis: true,
  },
  pose: {
    id: 'pose',
    label: 'Pose',
    description: 'Body position, gestures, actions, and angles',
    accent: 'purple',
    iconName: 'person',
    isRichnessAxis: true,
    isPackAxis: true,
  },
  scenery: {
    id: 'scenery',
    label: 'Scenery',
    description: 'Background, location, and environmental elements',
    accent: 'orange',
    iconName: 'mountain',
    isRichnessAxis: true,
    isPackAxis: true,
  },
  creature: {
    id: 'creature',
    label: 'Creature',
    description: 'Animals, mythical beasts, and pets',
    accent: 'teal',
    iconName: 'paw',
    isRichnessAxis: true,
    isPackAxis: true,
  },
  other: {
    id: 'other',
    label: 'Other',
    alternateLabel: 'Unclassified',
    description: 'Tags that need categorization',
    accent: 'neutral',
    iconName: 'package',
    isRichnessAxis: false,
    isPackAxis: false,
  },
} as const satisfies Record<TagCategory, TagCategoryDefinition>

/** 33 orthogonal slots (subcategories) across the 7 categories. */
export const TAG_SUBCATEGORIES = {
  appearance: ['hair', 'eyes', 'anatomy', 'demographics'],
  clothing: ['outfit', 'top', 'bottom', 'underwear', 'headwear', 'eyewear', 'legwear', 'footwear', 'accents'],
  equipment: ['weapon', 'handheld'],
  pose: ['camera', 'posture', 'gesture', 'expression', 'kinetic', 'combat', 'interaction', 'physiological'],
  scenery: ['setting', 'props', 'atmosphere'],
  creature: ['animal'],
  other: ['character', 'copyright', 'artist', 'style', 'layout', 'meta'],
} as const satisfies Record<TagCategory, readonly string[]>

/** Display labels for slots whose stored name differs from the UI term. */
const TAG_SUBCATEGORY_LABELS: Record<string, string> = {
  demographics: 'subject',
}

export function formatSubcategoryLabel(subcategory?: string | null): string {
  if (!subcategory) return ''
  return TAG_SUBCATEGORY_LABELS[subcategory] ?? subcategory
}

interface SlotConstraint {
  maxCount: number;
  incompatibleWith: string[];
  requiresOneOf?: string[];
}

interface SlotGroupConstraint {
  maxTotal: number;
  slots: string[];
}

export const SLOT_CONSTRAINTS: Record<string, SlotConstraint> = {
  // === CLOTHING ===
  "clothing:outfit":   { maxCount: 1, incompatibleWith: ["clothing:top", "clothing:bottom"] },
  "clothing:top":      { maxCount: 1, incompatibleWith: ["clothing:outfit"] },
  "clothing:bottom":   { maxCount: 1, incompatibleWith: ["clothing:outfit"] },
  "clothing:underwear":{ maxCount: 1, incompatibleWith: [] },
  "clothing:headwear": { maxCount: 1, incompatibleWith: [] },
  "clothing:eyewear":  { maxCount: 1, incompatibleWith: [] },
  "clothing:legwear":  { maxCount: 1, incompatibleWith: [] },
  "clothing:footwear": { maxCount: 1, incompatibleWith: [] },
  "clothing:accents":  { maxCount: 3, incompatibleWith: [] },

  // === EQUIPMENT ===
  "equipment:weapon":  { maxCount: 2, incompatibleWith: [] },
  "equipment:handheld":{ maxCount: 2, incompatibleWith: [] },

  // === POSE ===
  "pose:camera":        { maxCount: 1, incompatibleWith: [] },
  "pose:posture":       { maxCount: 1, incompatibleWith: [] },
  "pose:gesture":       { maxCount: 1, incompatibleWith: [] },
  "pose:expression":    { maxCount: 1, incompatibleWith: [] },
  "pose:kinetic":       { maxCount: 1, incompatibleWith: ["pose:physiological"] },
  "pose:combat":        { maxCount: 1, incompatibleWith: ["pose:physiological"] },
  "pose:interaction":   { maxCount: 1, incompatibleWith: ["pose:physiological"] },
  "pose:physiological": { maxCount: 1, incompatibleWith: ["pose:kinetic", "pose:combat", "pose:interaction"] },

  // === SCENERY ===
  "scenery:setting":   { maxCount: 1, incompatibleWith: [] },
  "scenery:props":     { maxCount: 3, incompatibleWith: [] },
  "scenery:atmosphere":{ maxCount: 2, incompatibleWith: [] },

  // === CREATURE ===
  "creature:animal":   { maxCount: 2, incompatibleWith: [] },

  // === APPEARANCE ===
  "appearance:hair":        { maxCount: 3, incompatibleWith: [] },
  "appearance:eyes":        { maxCount: 2, incompatibleWith: [] },
  "appearance:anatomy":     { maxCount: 4, incompatibleWith: [] },
  "appearance:demographics":{ maxCount: 2, incompatibleWith: [] },

  // === OTHER ===
  "other:character": { maxCount: 3, incompatibleWith: [] },
  "other:copyright": { maxCount: 2, incompatibleWith: [] },
  "other:artist":    { maxCount: 2, incompatibleWith: [] },
  "other:style":     { maxCount: 2, incompatibleWith: [] },
  "other:layout":    { maxCount: 2, incompatibleWith: [] },
  "other:meta":      { maxCount: 5, incompatibleWith: [] }
}

export const SLOT_GROUP_CONSTRAINTS: Record<string, SlotGroupConstraint> = {
  "pose:active_actions": {
    maxTotal: 2,
    slots: ["pose:kinetic", "pose:combat", "pose:interaction"]
  }
}

/** Categories that earn richness points, as a literal union derived from the flags. */
export type RichnessAxis = {
  [K in TagCategory]: (typeof TAG_CATEGORIES)[K]['isRichnessAxis'] extends true ? K : never
}[TagCategory]

/** Categories Pack Mode can vary, as a literal union derived from the flags. */
export type PackAxis = {
  [K in TagCategory]: (typeof TAG_CATEGORIES)[K]['isPackAxis'] extends true ? K : never
}[TagCategory]

/** Axes that earn richness points, in canonical order. */
export const RICHNESS_AXES = TAG_CATEGORY_IDS.filter(
  (id): id is RichnessAxis => TAG_CATEGORIES[id].isRichnessAxis
)

/** Axes Pack Mode can vary, in canonical order. */
export const PACK_AXES = TAG_CATEGORY_IDS.filter(
  (id): id is PackAxis => TAG_CATEGORIES[id].isPackAxis
)

const TAG_CATEGORY_SET: ReadonlySet<string> = new Set(TAG_CATEGORY_IDS)

/** Gate for database values: `tags.category` is a plain varchar, so an unknown value must fall back to heuristics. */
export function isTagCategory(value: unknown): value is TagCategory {
  return typeof value === 'string' && TAG_CATEGORY_SET.has(value)
}

/** Tags grouped by category, every key always present. */
export type ClassifiedTags = Record<TagCategory, string[]>

export function emptyClassifiedTags(): ClassifiedTags {
  return Object.fromEntries(TAG_CATEGORY_IDS.map((id) => [id, [] as string[]])) as ClassifiedTags
}

/** Parses "category" or "category:subcategory". */
function parseTagSlot(overrideValue?: string | null): { category: TagCategory; subcategory?: string; slot?: string } | null {
  if (!overrideValue || typeof overrideValue !== 'string') return null
  const trimmed = overrideValue.toLowerCase().trim()
  const colonIdx = trimmed.indexOf(':')
  const cat = colonIdx === -1 ? trimmed : trimmed.slice(0, colonIdx)
  if (!isTagCategory(cat)) return null
  const subcat = colonIdx === -1 ? undefined : trimmed.slice(colonIdx + 1)
  const slot = subcat ? `${cat}:${subcat}` : undefined
  return { category: cat, subcategory: subcat, slot }
}

/**
 * Raw override value ("category" or "category:subcategory") for a tag: exact
 * match first, then the longest known suffix ("blue skirt" -> "skirt"), so
 * colour/material variants inherit their base tag's slot.
 */
export function resolveOverrideValue(tag: string, overrides?: Record<string, string>): string | undefined {
  if (!overrides) return undefined
  const lowerWithSpaces = tag.toLowerCase().replace(/_/g, ' ')
  const exact = overrides[lowerWithSpaces] || overrides[tag.toLowerCase()]
  if (exact || !lowerWithSpaces.includes(' ')) return exact || undefined

  const cleaned = lowerWithSpaces
    .replace(/[<>[\](){}]/g, '')
    .replace(/:\s*\d+(\.\d+)?\s*$/, '')
    .replace(/\s{2,}/g, ' ')
    .trim()
  const parts = cleaned.split(' ')
  let suffix = ''
  for (let i = parts.length - 1; i >= 0; i--) {
    suffix = suffix === '' ? parts[i] : `${parts[i]} ${suffix}`
    if (suffix === cleaned) continue
    if (overrides[suffix]) return overrides[suffix]
  }
  return undefined
}

export function getTagSlotFromOverrides(
  tag: string,
  overrides?: Record<string, string>
): { category: TagCategory; subcategory?: string; slot?: string } | null {
  return parseTagSlot(resolveOverrideValue(tag, overrides))
}

export type PackArchetypeId = 'character' | 'wardrobe' | 'expressions' | 'atmosphere' | 'custom'

interface PackArchetype {
  id: PackArchetypeId
  label: string
  description: string
  /** Categories locked whole: every base-card tag in them is constant. */
  lockedCategories: TagCategory[]
  /** Slots locked inside an otherwise varying category ("partial" lock). */
  lockedSlots?: string[]
}

/** Every slot of a category, as "category:subcategory". */
export function slotsOf(category: TagCategory): string[] {
  return TAG_SUBCATEGORIES[category].map((sub) => `${category}:${sub}`)
}

/** Category part of a "category:subcategory" slot, if it names a known category. */
export function categoryOfSlot(slot: string): TagCategory | null {
  const cat = slot.split(':')[0]
  return isTagCategory(cat) ? cat : null
}

// Only read by pack-config-migration.ts, for configs saved with the retired archetype selector.
export const PACK_ARCHETYPES: Record<PackArchetypeId, PackArchetype> = {
  character: {
    id: 'character',
    label: 'Character',
    description: 'Keep character appearance constant, vary wardrobe, poses & scene',
    lockedCategories: ['appearance'],
  },
  wardrobe: {
    id: 'wardrobe',
    label: 'Wardrobe',
    description: 'Keep outfit constant, vary subject, poses & scene',
    lockedCategories: ['clothing'],
  },
  expressions: {
    id: 'expressions',
    label: 'Expressions',
    description: 'Keep everything from the base, vary only facial expressions & gestures',
    lockedCategories: ['appearance', 'clothing', 'equipment', 'scenery', 'creature'],
    lockedSlots: ['pose:camera', 'pose:posture', 'pose:kinetic', 'pose:combat', 'pose:interaction', 'pose:physiological'],
  },
  atmosphere: {
    id: 'atmosphere',
    label: 'Atmosphere',
    description: 'Keep character, outfit, items and pose, vary setting & atmosphere',
    lockedCategories: ['appearance', 'clothing', 'equipment', 'pose', 'creature'],
  },
  custom: {
    id: 'custom',
    label: 'Custom',
    description: 'Full manual control over what stays constant and what varies',
    lockedCategories: [],
  },
}
