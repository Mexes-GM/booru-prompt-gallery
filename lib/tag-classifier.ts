import {
  RICHNESS_AXES,
  emptyClassifiedTags,
  isTagCategory,
  resolveOverrideValue,
  type ClassifiedTags,
  type RichnessAxis,
  type TagCategory,
} from './tag-taxonomy'
import { asBooruPeopleWords, booruCountTag } from './people-words'

// Re-exported for existing importers; lib/tag-taxonomy.ts is the source of truth.
export type { TagCategory, ClassifiedTags, RichnessAxis }

const CLOTHING_SUFFIXES = [
  "wear", "uniform", "costume", "dress", "bikini", "swimsuit", "lingerie",
  "underwear", "panties", "bra", "shirt", "pants", "shorts", "skirt",
  "jacket", "coat", "sweater", "hoodie", "vest", "gloves", "mittens",
  "shoes", "boots", "sneakers", "socks", "stockings", "pantyhose",
  "leggings", "hat", "cap", "helmet", "glasses", "eyewear", "mask",
  "necklace", "earrings", "jewelry", "ribbon", "tie", "scarf", "belt",
  "bag", "backpack", "armor", "bodysuit", "leotard", "apron", "kimono", "yukata",
  // So "moon pendant" is jewelry before the scenery check sees "moon".
  "ring", "pendant", "bracelet", "anklet", "brooch", "pin", "clip", "band"
];

const POSE_KEYWORDS = [
  "standing", "sitting", "lying", "kneeling", "squatting", "walking",
  "running", "jumping", "flying", "swimming", "sleeping", "looking",
  "view", "leaning", "reaching", "holding", "carrying", "hugging",
  "kissing", "arms up", "arms behind", "legs crossed", "legs apart",
  "selfie", "peace sign", "stretching", "crying", "laughing", "smiling",
  "blush", "expression", "looking at viewer", "looking back", "from behind",
  "from below", "from above", "side view", "back view"
];

const SCENERY_KEYWORDS = [
  "indoors", "outdoors", "background", "sky", "cloud", "sun", "moon",
  "water", "sea", "ocean", "river", "lake", "pool", "beach",
  "mountain", "forest", "tree", "flower", "grass", "plant", "nature",
  "city", "town", "village", "building", "house", "room", "bed",
  "couch", "chair", "table", "window", "door", "floor", "wall",
  "ceiling", "road", "street", "ruins", "scenery", "landscape",
  "sunset", "sunrise", "rain", "snow"
];

/**
 * "star", "night", "day" are scenery only in these phrases: as bare words they show up in
 * franchise names ("friday night funkin"), accessories and character names.
 */
const AMBIGUOUS_SCENERY_PHRASES = [
  "starry sky", "star field", "shooting star", "star filled sky",
  "night sky", "night time", "at night", "starry night",
  "day time", "daytime", "clear day", "sunny day",
];

const APPEARANCE_KEYWORDS = [
  "1girl", "1boy", "2girls", "2boys", "hair", "eyes", "skin",
  "breasts", "chest", "nipples", "pussy", "penis", "tail", "wings",
  "horns", "ears", "animal", "fur", "scales", "muscle", "fat",
  "pregnant", "tall", "short", "body", "face", "grin", "smile",
  "blonde", "brunette", "redhead", "silver", "grey", "blue", "green", // hair colors usually
  "heterochromia", "ahoge", "twintails", "ponytail", "braid", "buns"
];

const POSE_REGEXES = POSE_KEYWORDS.map(k => new RegExp(`\\b${k}\\b`));
const SCENERY_REGEXES = SCENERY_KEYWORDS.map(k => new RegExp(`\\b${k}\\b`));
const AMBIGUOUS_SCENERY_REGEXES = AMBIGUOUS_SCENERY_PHRASES.map(k => new RegExp(`\\b${k}\\b`));
const APPEARANCE_REGEXES = APPEARANCE_KEYWORDS.map(k => new RegExp(`\\b${k}\\b`));

export function classifyTag(tag: string, overrides?: Record<string, string>): TagCategory {
  const lowerWithSpaces = tag.toLowerCase().replace(/_/g, " ");

  // "1woman" and "dragon woman" (replaced tags) go where "1girl" and "dragon girl" do.
  if (!overrides?.[lowerWithSpaces]) {
    const booruTag = asBooruPeopleWords(lowerWithSpaces);
    if (booruTag !== lowerWithSpaces && (booruCountTag(lowerWithSpaces) === booruTag || overrides?.[booruTag])) return classifyTag(booruTag, overrides);
  }

  if (overrides) {
    const overrideValue = resolveOverrideValue(tag, overrides);

    if (overrideValue) {
      // An unrecognized stored category falls through to the heuristics.
      const colonIdx = overrideValue.indexOf(':');
      const rawCategory = colonIdx === -1 ? overrideValue : overrideValue.slice(0, colonIdx);
      const dbCategory = rawCategory.toLowerCase().trim();
      if (isTagCategory(dbCategory)) {
        return dbCategory;
      }
    }
  }

  const subjectForMatching = lowerWithSpaces.replace(/[<>[\](){}]/g, "").replace(/:\s*\d+(\.\d+)?\s*$/, "").replace(/\s{2,}/g, " ").trim();
  const words = subjectForMatching.split(" ");
  const lastWord = words[words.length - 1];

  if (CLOTHING_SUFFIXES.some(suffix => subjectForMatching.endsWith(suffix) || subjectForMatching.includes(` ${suffix}`))) {
    return 'clothing';
  }

  if (POSE_REGEXES.some(r => r.test(subjectForMatching))) {
    return 'pose';
  }

  if (
    SCENERY_REGEXES.some(r => r.test(subjectForMatching)) ||
    AMBIGUOUS_SCENERY_REGEXES.some(r => r.test(subjectForMatching)) ||
    subjectForMatching.endsWith(" background")
  ) {
    return 'scenery';
  }

  if (APPEARANCE_REGEXES.some(r => r.test(subjectForMatching)) || lastWord === "hair" || lastWord === "eyes") {
    return 'appearance';
  }

  // "character (series)" tags are usually characters or franchise variants.
  if (lowerWithSpaces.includes('(') && lowerWithSpaces.includes(')')) {
    return 'appearance';
  }

  return 'other';
}

export function classifyTags(tags: string[], overrides?: Record<string, string>, knownCharacterTags: string[] = []): ClassifiedTags {
  const result = emptyClassifiedTags();

  const normalizeForMatch = (s: string) => s.toLowerCase().replace(/_/g, " ").replace(/\\(?=[()])/g, "").trim();
  const charTagsSet = new Set(knownCharacterTags.map(normalizeForMatch));

  tags.forEach(tag => {
    if (charTagsSet.has(normalizeForMatch(tag))) {
      result.appearance.push(tag);
      return;
    }
    result[classifyTag(tag, overrides)].push(tag);
  });

  return result;
}

/**
 * Richness score (0-10) of a card's classified tags: each axis scores by depth (1-2 tags = 1pt,
 * 3+ = 2.5pts), so one shallow tag does not count like a detailed category. Computed after
 * cleanPrompt, where meta and name tags are gone; "other" is excluded.
 */
export type RichnessDepth = 'none' | 'shallow' | 'deep';

export interface RichnessScore {
  score: number;
  maxScore: number;
  breakdown: Record<RichnessAxis, RichnessDepth>;
}

const DEPTH_POINTS: Record<RichnessDepth, number> = {
  none: 0,
  shallow: 1,
  deep: 2.5,
};

function depthFor(count: number): RichnessDepth {
  if (count === 0) return 'none';
  if (count <= 2) return 'shallow';
  return 'deep';
}

export function computeRichnessScore(classified: ClassifiedTags): RichnessScore {
  // The scale was calibrated over these axes: adding one means tuning it again.
  const breakdown = Object.fromEntries(
    RICHNESS_AXES.map((axis) => [axis, depthFor(classified[axis].length)])
  ) as Record<RichnessAxis, RichnessDepth>;

  const score = RICHNESS_AXES.reduce(
    (total, axis) => total + DEPTH_POINTS[breakdown[axis]],
    0
  );

  return {
    score,
    maxScore: RICHNESS_AXES.length * DEPTH_POINTS.deep,
    breakdown,
  };
}
