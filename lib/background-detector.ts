export type BackgroundMode = 'keep' | 'remove_all' | 'force_simple' | 'random' | 'detailed_random';

import { classifyTag } from "./tag-classifier";
import { BACKGROUND_DICTIONARY } from "./background-dictionary";
import { extractColorsFromTags, getDominantColor, getCoherentBackgroundColors, getRandomElement, seededRandom } from "./color-theory";
import { splitCommaSeparatedTags } from "./utils/tag-utils";
import { selectDetailedPreset, type BackgroundContext, type MatchStrictness } from "./background-context";

const SIMPLE_BG_TAGS = new Set([
  // Color backgrounds (all BACKGROUND_COLORS + more)
  "white background", "black background", "grey background", "gray background",
  "blue background", "red background", "green background", "yellow background",
  "pink background", "purple background", "orange background", "brown background",
  "beige background", "cream background", "cyan background", "magenta background",
  "teal background", "indigo background", "violet background", "dark background",
  "light background", "bright background", "pale background", "pastel background",
  "neon background", "muted background", "vibrant background",
  // Background types
  "simple background", "solid background", "gradient background",
  "transparent background", "colored background", "two-tone background",
  "abstract background", "pattern background", "texture background",
  "blurred background", "blurry background", "bokeh",
  "monochrome", "flat color",
  // Special
  "no background", "empty background", "blank background",
]);

const DETAILED_BG_KEYWORDS = [
  // Sky & celestial
  "scenery", "landscape", "sky", "cloud", "clouds", "cloudy sky",
  "blue sky", "starry sky", "night sky", "moon", "full moon", "crescent moon",
  "sun", "sunlight", "sunbeams", "sunset", "sunrise", "dusk", "dawn",
  "twilight", "golden hour", "starry sky", "stars", "constellation",
  "rainbow", "aurora", "northern lights",
  // Weather
  "rain", "heavy rain", "drizzle", "snow", "blizzard", "fog", "mist",
  "storm", "lightning", "thunder", "wind", "windy", "breeze",
  "cloudy", "overcast", "clear sky",
  // Natural outdoor
  "outdoors", "nature", "forest", "tree", "trees", "woods", "jungle",
  "mountain", "mountains", "hill", "hills", "cliff", "cliffs",
  "beach", "ocean", "sea", "river", "lake", "pond", "stream", "waterfall",
  "shore", "coast", "horizon", "island", "field", "meadow", "grass",
  "flower field", "garden", "park", "desert", "cave", "cavern",
  "snowscape", "ice", "glacier", "volcano", "swamp", "marsh",
  // Paths & terrain
  "path", "road", "street", "sidewalk", "highway", "trail", "dirt road",
  "bridge", "fence", "gate", "wall", "brick wall", "stone wall",
  "roof", "rooftop", "balcony", "terrace", "stairs", "staircase",
  // Urban
  "cityscape", "city", "town", "village", "building", "buildings",
  "skyscraper", "skyline", "alley", "alleyway", "market", "plaza",
  "neon lights", "streetlight", "lamppost",
  // Indoor
  "indoors", "room", "bedroom", "living room", "bathroom", "kitchen",
  "classroom", "office", "library", "hallway", "corridor",
  // Furniture & fixtures
  "chair", "table", "desk", "couch", "sofa", "bed", "window", "door",
  "floor", "ceiling", "wall", "carpet", "rug", "curtain", "curtains",
  "bookshelf", "shelf", "cabinet", "mirror", "lamp", "chandelier",
  "painting (object)", "picture frame", "clock", "tv", "television",
  // Structures
  "temple", "shrine", "church", "cathedral", "castle", "fortress",
  "ruins", "tower", "lighthouse", "windmill", "barn", "cabin",
  "house", "mansion", "palace", "school", "hospital",
  // Transport & vehicles
  "car", "vehicle", "train", "bus", "boat", "ship", "airplane",
  "bicycle", "motorcycle",
  // Elements
  "water", "fire", "flame", "flames", "smoke", "steam", "sparks",
  "bubbles", "underwater", "pool", "hot spring", "onsen", "fountain",
  // Seasonal
  "spring", "summer", "autumn", "fall", "winter",
  "cherry blossoms", "sakura", "autumn leaves", "falling leaves",
  "petals", "falling petals", "snowflakes", "falling snow",
  // Academic / work
  "classroom", "blackboard", "chalkboard", "whiteboard",
  "laboratory", "hospital room",
  // Props & scenery elements
  "bench", "statue", "monument", "flag", "banner", "sign", "signboard",
  "vending machine", "poster", "graffiti", "mural",
];

export interface BackgroundAnalysis {
  type: 'simple' | 'detailed' | 'mixed' | 'unknown';
  backgroundTags: string[];
}

const isSimpleBgTag = (lowerTag: string) => SIMPLE_BG_TAGS.has(lowerTag) || lowerTag.endsWith(' background');

export function isBackgroundTag(tag: string): boolean {
  const lowerTag = tag.toLowerCase().trim();
  return isSimpleBgTag(lowerTag) || DETAILED_BG_KEYWORDS.includes(lowerTag);
}

export function analyzeBackground(tags: string[]): BackgroundAnalysis {
  const backgroundTags: string[] = [];
  let hasSimple = false;
  let hasDetailed = false;

  for (const tag of tags) {
    const lowerTag = tag.toLowerCase().trim();
    const isSimple = isSimpleBgTag(lowerTag);
    const isDetailed = DETAILED_BG_KEYWORDS.includes(lowerTag);
    hasSimple ||= isSimple;
    hasDetailed ||= isDetailed;
    if (isSimple || isDetailed) backgroundTags.push(tag);
  }

  let type: BackgroundAnalysis['type'] = 'unknown';
  if (hasSimple && hasDetailed) type = 'mixed';
  else if (hasSimple) type = 'simple';
  else if (hasDetailed) type = 'detailed';

  return { type, backgroundTags };
}

/** Appends the tags not already present (case-insensitive), in order. */
function appendMissing(target: string[], additions: readonly string[]) {
  additions.forEach(rt => {
    if (!target.some(t => t.toLowerCase() === rt.toLowerCase())) {
      target.push(rt);
    }
  });
}

export interface RandomBackgroundOptions {
  patternsEnabled?: boolean;
  includeGradients?: boolean;
}

const COOL_GRADIENT_COMBOS: [string, string][] = [
  ["blue", "purple"], ["blue", "cyan"], ["blue", "pink"],
  ["purple", "pink"], ["purple", "orange"], ["pink", "orange"],
  ["pink", "yellow"], ["red", "orange"], ["red", "purple"],
  ["green", "blue"], ["green", "cyan"], ["green", "teal"],
  ["teal", "blue"], ["teal", "purple"], ["orange", "yellow"],
  ["yellow", "green"], ["cyan", "indigo"], ["violet", "indigo"],
  ["white", "blue"], ["white", "pink"], ["black", "purple"],
  ["cream", "beige"], ["cream", "brown"], ["grey", "blue"],
];

function generateGradientBackground(
  dominantColor: string | null,
  rng: () => number = Math.random,
): string[] | null {
  if (rng() > 0.25) return null;

  let combo: [string, string];

  if (dominantColor && dominantColor !== "white" && dominantColor !== "black" && dominantColor !== "grey") {
    const matching = COOL_GRADIENT_COMBOS.filter(
      ([a, b]) => a === dominantColor || b === dominantColor
    );
    if (matching.length > 0) {
      combo = matching[Math.floor(rng() * matching.length)];
    } else {
      combo = COOL_GRADIENT_COMBOS[Math.floor(rng() * COOL_GRADIENT_COMBOS.length)];
    }
  } else {
    combo = COOL_GRADIENT_COMBOS[Math.floor(rng() * COOL_GRADIENT_COMBOS.length)];
  }

  const style = rng() > 0.5 ? "gradient background" : "two-tone background";
  return [`${combo[0]} background`, `${combo[1]} background`, style];
}

export function processBackgroundTags(
  tags: string[],
  mode: BackgroundMode,
  replacementTags: string = "simple background, white background",
  tagOverrides?: Record<string, string>,
  randomOptions?: RandomBackgroundOptions,
  detailedBackgroundsList?: string[][],
  seed?: number,
  /**
   * Scene context for 'detailed_random': derive it once per post and pass the same value
   * to every pipeline rendering that post, or they can pick different backgrounds.
   * Omitted = uniform random.
   */
  context?: BackgroundContext,
  /** How strictly the context above gates the pick. Defaults to 'balanced'. */
  matchStrictness?: MatchStrictness,
): string[] {
  if (mode === 'keep') return tags;

  // Seeded (post id) so a card always gets the same background in every pipeline.
  const rng: () => number = seed !== undefined ? seededRandom(seed) : Math.random;

  const analysis = analyzeBackground(tags);

  if (analysis.backgroundTags.length === 0 && !['force_simple', 'remove_all', 'random', 'detailed_random'].includes(mode)) return tags;

  let newTags: string[];
  if (mode === 'remove_all' || mode === 'force_simple' || mode === 'random' || mode === 'detailed_random') {
    const backgroundTagSet = new Set(analysis.backgroundTags);
    newTags = tags.filter(tag => !backgroundTagSet.has(tag));
    newTags = newTags.filter(tag => classifyTag(tag, tagOverrides) !== 'scenery');
  } else {
    newTags = [...tags];
  }

  if (mode === 'force_simple') {
    appendMissing(newTags, splitCommaSeparatedTags(replacementTags));
  }

  if (mode === 'detailed_random' && detailedBackgroundsList && detailedBackgroundsList.length > 0) {
    const pickedTags = selectDetailedPreset(detailedBackgroundsList, context, rng, matchStrictness);
    if (pickedTags) appendMissing(newTags, pickedTags);
  }

  if (mode === 'random') {
    const generatedTags: string[] = [];

    // A color coherent with the post's own, then maybe a gradient, then a pattern or medium.
    const colors = extractColorsFromTags(newTags);
    const dominantColor = getDominantColor(colors);
    const coherentColors = getCoherentBackgroundColors(dominantColor);
    const pickedColor = getRandomElement(coherentColors, rng);
    if (pickedColor) {
      generatedTags.push(`${pickedColor} background`);
    } else {
      generatedTags.push("simple background");
    }

    if (randomOptions?.includeGradients !== false) {
      const gradient = generateGradientBackground(dominantColor, rng);
      if (gradient) {
        generatedTags.push(...gradient);
      }
    }

    if (randomOptions?.patternsEnabled && rng() > 0.5) {
      const pattern = getRandomElement(BACKGROUND_DICTIONARY.patterns, rng);
      if (pattern) generatedTags.push(pattern);
    } else if (rng() > 0.3) {
      const medium = getRandomElement(BACKGROUND_DICTIONARY.mediums, rng);
      if (medium) generatedTags.push(medium);
    }

    appendMissing(newTags, generatedTags.slice(0, 3));
  }

  return newTags;
}
