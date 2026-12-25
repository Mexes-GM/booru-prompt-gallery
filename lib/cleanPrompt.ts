/**
 * Prompt cleaner for booru tags: normalizes them (lowercase, spaces), removes artist, meta and
 * noise tags, and optionally merges adjectives of one noun and drops redundant tags.
 */

import { classifyTags } from "./tag-classifier"
import { TAG_CATEGORY_IDS } from "./tag-taxonomy"
import { booruPersonTag } from "./people-words"
import { processBackgroundTags, BackgroundMode } from "./background-detector"
import { type BackgroundContext, type MatchStrictness } from "./background-context"
import { COSTUME_TAG_RE, swapOutfit } from "./outfit-swap"
import { splitTags, splitCommaSeparatedTags } from "./utils/tag-utils"

// Curated list of common meta/utility tags to remove during cleaning
const FALLBACK_META_TAGS = [
  "signature", "twitter username", "artist name", "watermark", "copyright", 
  "artist", "unknown artist", "official art", "fan art", "commission", 
  "pointless censoring", "web address", "original", "sound effects", 
  "motion lines", "patreon logo", "copyright notice", "commissioner name", 
  "borrowed character", "borrowed character name", "bad id", "bad pixiv id",
  "request", "commentary", "translated", "highres", "absurdres", "translated"
];

export interface WordReplacementRule {
  find: string
  replace: string
}

/** A replacement that was actually applied while cleaning a specific prompt. */
export interface AppliedWordReplacement {
  from: string
  to: string
}

export interface TagAppendRule {
  id: string
  find: string
  append: string[]
}

/** Tags added after an exact source-tag match while cleaning a prompt. */
export interface AppliedTagAppend {
  from: string
  append: string[]
}

export interface CleanPromptOptions {
  includeCharacters?: boolean
  includeCopyrights?: boolean
  optimizeTags?: boolean
  exclude?: string[]
  addedTags?: string[]
  tagOverrides?: Record<string, string>
  escapeOutput?: boolean
  metaTags?: string
  backgroundMode?: BackgroundMode
  simpleBackgroundReplacementTags?: string
  randomBackgroundPatterns?: boolean

  randomBackgroundIncludeGradients?: boolean
  detailedBackgroundsList?: string[][]
  backgroundSeed?: number
  /**
   * Steers the 'detailed_random' background pick. Derive it once per post and pass the same
   * value to every pipeline rendering that post, or they may pick different backgrounds.
   */
  backgroundContext?: BackgroundContext
  backgroundMatchStrictness?: MatchStrictness
  /** Outfit that replaces the post's clothing, picked once per post like backgroundContext. */
  outfitTags?: string[] | null

  /** "Find & Replace" rules, matched exactly (see applyWordReplacements). */
  wordReplacements?: WordReplacementRule[]
  /** Receives every replacement applied in this call. */
  onWordReplacementsApplied?: (applied: AppliedWordReplacement[]) => void

  /** Exact source-tag rules that add tags after the source; they never chain. */
  tagAppendRules?: TagAppendRule[]
  onTagAppendsApplied?: (applied: AppliedTagAppend[]) => void

  /** Prepended verbatim as "@<artist>", for checkpoints with "@artist" syntax (Anima). */
  prependArtistTag?: string

  /**
   * Experimental: drops tags of posts made of several pictures ("comic", "reference sheet"),
   * which make the model draw panels. Added tags are never dropped.
   */
  dropMultiPanelTags?: boolean
}

// LoRA syntax and score/source/rating tags keep their underscores.
export const toSpace = (s: string): string => {
  if (!s || !s.includes("_")) return s
  return s.replace(/(<[^>]+>|\b(?:score|source|rating)_[a-zA-Z0-9_]+)|_/gi, (match, protectedGroup) => protectedGroup || " ")
}
const toUnderscore = (s: string) => s.replace(/\s+/g, "_")

const COMMON_TYPOS: Record<string, string> = {
  "1 girl": "1girl",
  "2 girls": "2girls",
  "3 girls": "3girls",
  "4 girls": "4girls",
  "5 girls": "5girls",
  "6 girls": "6girls",
  "1 boy": "1boy",
  "2 boys": "2boys",
  "3 boys": "3boys",
  "4 boys": "4boys",
  "5 boys": "5boys",
  "6 boys": "6boys",
}

// The same tags come back for every card and option change, so results are kept (up to a limit).
const NORMALIZED_MAX = 20_000
const normalizedTags = new Map<string, string>()

export const normalize = (s: string): string => {
  const known = normalizedTags.get(s)
  if (known !== undefined) return known
  const result = normalizeTag(s)
  if (normalizedTags.size >= NORMALIZED_MAX) normalizedTags.clear()
  normalizedTags.set(s, result)
  return result
}

function normalizeTag(s: string): string {
  const norm = toSpace(s).toLowerCase().trim().replace(/\s{2,}/g, " ")
  
  const match = norm.match(/^([\[\(\{<]*\s*)(.*?)(\s*(?::\s*[\d.]+)?\s*[\]\)\}>]*)$/)
  if (match) {
    const prefix = match[1]
    const coreTag = match[2]
    const suffix = match[3]
    
    if (COMMON_TYPOS[coreTag]) {
      return prefix + COMMON_TYPOS[coreTag] + suffix
    }
  }
  
  return COMMON_TYPOS[norm] || norm
}
const escapeParentheses = (s: string) => s.replace(/\(/g, "\\(").replace(/\)/g, "\\)")

function withNormalizedVariants(list: string[]): Set<string> {
  const set = new Set<string>()
  for (const raw of list) {
    const space = normalize(raw)
    const under = toUnderscore(space)
    set.add(space)
    set.add(under)
  }
  return set
}

// "something (content)": the prefix and the parenthesized content.
const PARENTHESIZED_TAG_RE = /^(.*?)\(([^()]+)\)\s*$/

/** So "league" and "(league)" in the Find/Replace fields mean the same. */
function stripWrappingParens(s: string): string {
  const trimmed = s.trim()
  const match = trimmed.match(/^\(([^()]*)\)$/)
  return match ? match[1].trim() : trimmed
}

/**
 * A Find field wrapped in asterisks ("*girl*") matches that text anywhere inside a tag
 * ("1girl" -> "1woman"); without them the rule matches whole tags only.
 */
export function parseReplaceFind(find: string): { text: string; partial: boolean } {
  const trimmed = find.trim()
  const match = trimmed.match(/^\*+(.*?)\*+$/)
  return match && match[1].trim() ? { text: match[1].trim(), partial: true } : { text: trimmed, partial: false }
}

/** The Find field for `text`, partial (wrapped in asterisks) or exact. */
export function formatReplaceFind(text: string, partial: boolean): string {
  const trimmed = text.trim()
  return partial && trimmed ? `*${trimmed}*` : trimmed
}

/**
 * Applies "Find & Replace" rules to one normalized tag; the first rule that matches wins. An exact
 * rule matches a "character (series)" tag on the parenthesized content ("league" turns
 * "jinx (league)" into "jinx (league of legends)") and any other tag as a whole, so it never
 * corrupts unrelated tags. A partial rule ("*girl*") replaces its text wherever it appears.
 */
function applyWordReplacements(
  tag: string,
  rules: { find: string; replace: string }[],
): { result: string; applied: AppliedWordReplacement | null } {
  if (!rules.length) return { result: tag, applied: null }

  const parenMatch = tag.match(PARENTHESIZED_TAG_RE)
  const whole = normalize(tag)
  const unchanged = { result: tag, applied: null }

  for (const rule of rules) {
    const { text, partial } = parseReplaceFind(rule.find)

    if (partial) {
      const find = normalize(text)
      if (!find || !whole.includes(find)) continue
      const result = normalize(whole.split(find).join(normalize(rule.replace)))
      if (!result || result === whole) return unchanged
      return { result, applied: { from: tag, to: result } }
    }

    if (parenMatch) {
      const find = normalize(stripWrappingParens(text))
      if (!find || normalize(parenMatch[2]) !== find) continue
      const replace = normalize(stripWrappingParens(rule.replace))
      const result = `${parenMatch[1]}(${replace})`.trim()
      if (result === tag) return unchanged
      return { result, applied: { from: tag, to: result } }
    }

    const find = normalize(text)
    if (!find || whole !== find) continue
    const replace = normalize(rule.replace)
    if (replace === whole) return unchanged
    return { result: replace, applied: { from: tag, to: replace } }
  }

  return unchanged
}

/** applyWordReplacements over a list, reporting every replacement made to `onApplied`. */
export function applyWordReplacementsToList(
  tags: string[],
  rules: { find: string; replace: string }[] | undefined,
  onApplied?: (applied: AppliedWordReplacement[]) => void,
): string[] {
  if (!rules || rules.length === 0) return tags

  const validRules = rules.filter((r) => r.find && r.find.trim().length > 0)
  if (validRules.length === 0) return tags

  const appliedList: AppliedWordReplacement[] = []
  const result = tags.map((tag) => {
    const { result: newTag, applied } = applyWordReplacements(tag, validRules)
    if (applied) appliedList.push(applied)
    return newTag
  })

  if (appliedList.length > 0) onApplied?.(appliedList)

  return result
}

/** Tags to append for exact source-tag matches; they are never rule sources, so rules cannot chain. */
function collectTagAppends(
  tags: string[],
  rules: TagAppendRule[] | undefined,
  onApplied?: (applied: AppliedTagAppend[]) => void,
): string[] {
  if (!rules || rules.length === 0) return []

  const validRules = rules.flatMap((rule) => {
    const find = normalize(rule.find)
    const append = rule.append
      .map((tag) => normalize(tag))
      .filter((tag) => tag.length > 0)
    return find && append.length > 0 ? [{ find, append }] : []
  })
  if (validRules.length === 0) return []

  const applied: AppliedTagAppend[] = []
  const appended: string[] = []
  for (const tag of tags) {
    const source = normalize(tag)
    if (!source) continue

    for (const rule of validRules) {
      if (source !== rule.find) continue
      appended.push(...rule.append)
      applied.push({ from: source, append: rule.append })
    }
  }

  if (applied.length > 0) onApplied?.(applied)
  return appended
}

export function parseTagList(input: string): string[] {
  if (!input) return []
  const trimmed = input.trim()
  if (!trimmed) return []

  // Commas separate cleaned prompts, so cleanPrompt's output re-parses safely.
  if (trimmed.includes(",")) {
    return splitCommaSeparatedTags(trimmed)
  }

  // A raw booru tag_string: space-separated, multi-word tags with underscores.
  if (trimmed.includes("_")) {
    return splitTags(trimmed)
  }

  // Neither: one cleaned multi-word tag ("long white hair"), kept whole so cleanPrompt is idempotent.
  return [trimmed]
}

const BREAST_SIZES_SET = new Set([
  "flat chest",
  "small breasts",
  "medium breasts",
  "large breasts",
  "huge breasts",
  "gigantic breasts",
].map(normalize))

const HAIR_LENGTHS_SET = new Set([
  "bald",
  "very short hair",
  "short hair",
  "medium hair",
  "long hair",
  "very long hair",
  "absurdly long hair",
].map(normalize))

const EYE_COLORS_SET = new Set([
  "blue eyes",
  "brown eyes",
  "green eyes",
  "red eyes",
  "purple eyes",
  "yellow eyes",
  "pink eyes",
  "orange eyes",
  "black eyes",
  "white eyes",
  "gray eyes",
  "grey eyes",
].map(normalize))

export const QUALITY_TAGS_SET = new Set([
  "masterpiece",
  "best quality",
  "high quality",
  "ultra-detailed",
  "detailed",
  "extremely detailed",
  "highly detailed",
  "amazing quality",
  "newest",
  "beautiful lighting",
  "soft reflections",
  "amazing composition",
  "flat color",
].map(normalize))

const SUBJECT_TAGS_SET = new Set(
  ["1girl", "1boy", "2girls", "2boys", "multiple girls", "multiple boys"].map(normalize),
)

// Representative list; variants (space/underscore) are auto-generated.
const CURATED_META_LIST = withNormalizedVariants([
  // resolution/commentary
  "highres",
  "absurdres",
  "commentary",
  "commentary request",
  "english commentary",
  "chinese commentary",
  "korean commentary",
  "mixed-language commentary",
  "partial commentary",
  "translated",
  "translation request",
  // common meme tag
  "one-hour drawing challenge",
  "one hour drawing challenge",
  // web/url/logo/ids
  "web address",
  "+web address+",
  "patreon logo",
  "copyright notice",
  "official art",
  "commission",
  "bad id",
  "bad pixiv id",
  "bad artstation id",
  "bad facebook id",
  "bad instagram id",
  "bad tiktok id",
  "bad reddit id",
  "bad github id",
  "bad discord id",
  "bad telegram id",
  "bad skype id",
  "bad other id",
  "bad twitter id",
  "photoshop (medium)",
  "symbol-only commentary",
  "artist request",
  "copyright request",
  "non-web source",
  "signature",
  "watermark",
  "artist name",
  "twitter username",
  "request",
  // text/logos/usernames
  "english text",
  "japanese text",
  "chinese text",
  "korean text",
  "text",
  "speech bubble",
  "dialogue",
  "subtitle",
  "caption",
  "logo",
  "brand logo",
  "company logo",
  "game logo",
  "anime logo",
  "manga logo",
  "instagram logo",
  "pixiv logo",
  "twitter logo",
  "ko fi logo",
  "ko-fi logo",
  "character name",
  "series name",
  "franchise name",
  "copyright name",
  "trademark",
  "patreon username",
  "pixiv username",
  "deviantart username",
  "artstation username",
  "instagram username",
  "facebook username",
  "bluesky username",
  "tumblr username",
  "discord username",
  "username",
  "handle",
  "inactive account",
  "deleted account",
  "banned account",
  "virtual youtuber",
  "vtuber",
  "streamer",
  "content creator",
  // social platform watermarks
  "weibo watermark",
  "tiktok watermark",
  "instagram watermark",
  "facebook watermark",
  "social media watermark",
  "website watermark",
  "url",
  "link",
  "qr code",
  "barcode",
  "metadata",
  "file info",
  "image info",
  "photo info",
  "camera info",
  "timestamp",
  "date",
  "time",
  // additional variants
  "artist logo",
 "pixiv request",
  "twitter request",
  "source request",
  "character request",
  "pool request",
  "post request",
  "source edit",
  "artist edit",
  "character edit",
  "copyright edit",
  "banned artist",
  "duplicate",
  "replaced",
  "repost",
  "inaccurate tag",
  "poorly drawn",
  "bad anatomy",
  "bad hands",
  "bad proportions",
  "bad perspective",
  "bad source",
  "missing tag",
  "partially translated",
  "check translation",
  "tagme",
  "tag request",
  "tag update",
  "needs tags",
  "needs source",
  "needs id",
  "needs commentary",
  "needs translation",
  "unneeded tag",
  "wrong tag",
  "deletion request",
  "hard translated",
  "partially hard translated",
  "third-party edit",
  "revision",
  "sample",
  "resized",
  "upscaled",
  "downscaled",
  "lossy-lossless",
  "jpeg artifacts",
  "compression artifacts",
  "alternate source",
  "secondary source",
  "copyright text",
  "watermark text",
  "logo text",
  "brand name",
  "company name",
  "studio name",
  "production name",
  "fanbox username",
  "gumroad username",
  "ko fi username",
  "ko-fi username",
  "subscribestar username",
  "fanbox watermark",
  "gumroad watermark",
  "ko fi watermark",
  "subscribestar watermark",
  "transparent background",
  "white background only",
  "solid color background",
  "single color background",
  "minimalist background",
  "empty space",
  "negative space",
  "simple color background",
  // censorship and variants
  "censored",
  "censorship",
  "bar",
  "mosaic",
  "blur",
  "pixelated",
  "censor",
  "uncensored",
  "decensor",
  "uncensored version",
  "censored version",
  "black bar",
  "white bar",
  "mosaic censorship",
  "pixel censorship",
  "light censorship",
  "heavy censorship",
  "partial censorship",
  "full censorship",
  "genital censor",
  "nipple censor",
  "penis censor",
  "vagina censor",
  "pussy censor",
  "ass censor",
  "butt censor",
  "breast censor",
  "nipple bar",
  "genital bar",
  "penis bar",
  "vagina bar",
  "pussy bar",
  "ass bar",
  "butt bar",
  "breast bar",
  "nipple blur",
  "genital blur",
  "penis blur",
  "vagina blur",
  "pussy blur",
  "ass blur",
  "butt blur",
  "breast blur",
  "nipple mosaic",
  "genital mosaic",
  "penis mosaic",
  "vagina mosaic",
  "pussy mosaic",
  "ass mosaic",
  "butt mosaic",
  "breast mosaic",
  "bar censor",
  "mosaic censor",
  "blur censor",
  "mosaic censoring",
  "censoring",
  "dated",
  "original",
  // Danbooru category-5 tags
  "lowres",
  "variant set",
  "game asset",
  "partial commentary",
  "untranslatable commentary",
  "paid reward available",
  "traditional media",
  "md5 mismatch",
  "skeb commission",
  "large variant set",
  "third-party source",
  "animated", // meta tag for animated GIF/PNG, NOT the general tag
  "incredible absurdres",
  "nominated",
  "unlisted",
  "screencap",
  "video",
  "webm",
  "image",
  "flash",
  "uncompressed file",
  "colorized",
  "pre-rendered 3d",

  // AI provenance, in Danbooru's hyphen spelling (isMetaTag also matches the flattened form).
  "ai-generated",
  "ai-assisted",
  "ai-generated background",
  "stable diffusion",

  // Funding platforms and rewards; the bare platform names only come from other boorus.
  "patreon",
  "fanbox",
  "fantia",
  "skeb",
  "gumroad",
  "subscribestar",
  "paid reward",
  "patreon reward",
  "fanbox reward",
  "fantia reward",
  "pixiv commission",

  // Gelbooru and Rule34 upload metadata the category lookup misses (absent from Danbooru, or
  // spelled with a hyphen there); withHyphenVariants derives the other spellings.
  "self-upload",
  "year request",
  "source request",
  "character request",
  "third-party edit",
  "third-party source",
  "second-party source",
  "pixel-perfect duplicate",
  "md5 mismatch",
  "resolution mismatch",
  // e621 / Rule34 spellings of "highres"/"absurdres".
  "hi res",
  "absurd res",
  "absurd resolution",
  "high resolution",
  "superabsurdres",
  "lowres",
])

/**
 * `normalize` keeps hyphens ("t-shirt"), but meta lookups must not depend on them: Danbooru
 * writes "ai-generated" where other boorus serve "ai_generated". Only for the meta sets.
 */
export const flattenHyphens = (s: string) => s.replace(/-/g, " ").replace(/\s{2,}/g, " ").trim()

function withHyphenVariants(entries: Iterable<string>): Set<string> {
  const set = new Set<string>()
  for (const entry of entries) {
    set.add(entry)
    const flat = flattenHyphens(entry)
    if (flat && flat !== entry) {
      set.add(flat)
      set.add(toUnderscore(flat))
    }
  }
  return set
}

/**
 * Insets (a second picture pasted onto the post) make the model draw a second copy of the
 * character. Kept apart from META_TAGS_SET so a searched-for inset can still be appended.
 */
const isInsetTag = (normalized: string) => /(^| )inset( border)?$/.test(flattenHyphens(normalized))

/** Posts made of several pictures. Dropped only by the experimental rules. */
const MULTI_PANEL_TAGS = withHyphenVariants([
  "comic", "4koma", "multiple 4koma", "2koma", "3koma", "multiple views", "reference sheet",
  "character sheet", "multiple expressions", "clothes variants", "variations", "comparison",
  "before and after", "split screen", "split crop", "column lineup", "collage", "sequential",
  "progress", "artist progress", "character profile", "color guide", "zoom layer",
])

function isMultiPanelTag(tag: string): boolean {
  const normalized = normalize(tag)
  return MULTI_PANEL_TAGS.has(normalized) || MULTI_PANEL_TAGS.has(flattenHyphens(normalized))
}

export const META_TAGS_SET = withHyphenVariants([
  ...FALLBACK_META_TAGS.map(normalize),
  ...CURATED_META_LIST,
])

const EMPTY_META_TAG_SET: ReadonlySet<string> = new Set<string>()

/**
 * `tag_string_meta` is always space-separated wire format, so not `parseTagList`, which reads a
 * string without commas or underscores ("animated highres video") as one tag. Commas are tolerated.
 */
const splitTagStringMeta = (tagStringMeta: string): string[] =>
  tagStringMeta.split(/[,\s]+/).filter(Boolean)

/** Normalized lookup of a post's own `tag_string_meta` (every provider fills it). */
export function buildPostMetaTagSet(tagStringMeta?: string): ReadonlySet<string> {
  if (!tagStringMeta) return EMPTY_META_TAG_SET
  const set = new Set<string>()
  for (const tag of splitTagStringMeta(tagStringMeta)) {
    const normalized = normalize(tag)
    if (!normalized) continue
    set.add(normalized)
    // Same hyphen tolerance as META_TAGS_SET.
    const flat = flattenHyphens(normalized)
    if (flat && flat !== normalized) set.add(flat)
  }
  return set
}

/**
 * True when `tag` is metadata to strip. The curated META_TAGS_SET holds mostly tags Danbooru files
 * as general (`watermark`, `speech bubble`); `postMetaTags` (buildPostMetaTagSet) holds the post's
 * real meta tags. Pass it whenever a post is in scope.
 */
export function isMetaTag(tag: string, postMetaTags?: ReadonlySet<string>): boolean {
  const normalized = normalize(tag)
  if (META_TAGS_SET.has(normalized)) return true
  if (postMetaTags?.has(normalized)) return true
  if (isInsetTag(normalized)) return true

  const flat = flattenHyphens(normalized)
  if (flat === normalized) return false
  return META_TAGS_SET.has(flat) || (postMetaTags?.has(flat) ?? false)
}

/** Keeps only the first tag of `hierarchy` the list has, when it has several of `family`. */
function keepMostSpecific(tags: string[], hierarchy: string[], family: Set<string>): string[] {
  const present = new Set(tags)
  const found = hierarchy.filter((t) => present.has(t))
  return found.length > 1 ? tags.filter((t) => !family.has(t) || t === found[0]) : tags
}

/** Drops repeats of the tags in `family`, keeping the first. */
function dedupeFamily(tags: string[], family: Set<string>): string[] {
  const seen = new Set<string>()
  return tags.filter((t) => {
    if (!family.has(t)) return true
    if (seen.has(t)) return false
    seen.add(t)
    return true
  })
}

function optimizeTags(tags: string[]): string[] {
  let working = [...tags]

  // With several people, garments of one noun may be different people's: no merging.
  const subjectTagsInPrompt = working.map(booruPersonTag).filter((t) => SUBJECT_TAGS_SET.has(t))
  const subjectSet = new Set(subjectTagsInPrompt)
  const hasPluralSubject =
    subjectSet.has("2girls") ||
    subjectSet.has("2boys") ||
    subjectSet.has("multiple girls") ||
    subjectSet.has("multiple boys")
  const multipleDistinctSubjects = subjectSet.size > 1
  const disableCombination = hasPluralSubject || multipleDistinctSubjects

  const breastHierarchy = [
    "gigantic breasts",
    "huge breasts",
    "large breasts",
    "medium breasts",
    "small breasts",
    "flat chest",
  ].map(normalize)
  working = keepMostSpecific(working, breastHierarchy, BREAST_SIZES_SET)

  // Also keeps "short hair" + "long hair" from merging into "short long hair".
  const hairHierarchy = [
    "absurdly long hair",
    "very long hair",
    "long hair",
    "medium hair",
    "short hair",
    "very short hair",
    "bald",
  ].map(normalize)
  working = keepMostSpecific(working, hairHierarchy, HAIR_LENGTHS_SET)
  working = dedupeFamily(working, HAIR_LENGTHS_SET)
  working = dedupeFamily(working, EYE_COLORS_SET)

  if (!disableCombination) {
    working = combineSharedNounTags(working)
  }

  return removeRedundantByInclusion(working)
}

// "grabbing shirt" is an action, not a kind of shirt: never merged.
const ACTION_VERB_ADJECTIVES = new Set(
  [
    "grabbing", "holding", "pulling", "lifting", "adjusting", "removing",
    "gripping", "clutching", "tugging", "untying", "unbuttoning", "unzipping",
    "unfastening", "hiking", "raising", "fixing", "touching", "hugging",
    "wearing", "showing", "covering", "opening", "closing", "wringing",
  ].map(normalize),
)

// Two adjectives of one family ("long short skirt") block the merge.
const EXCLUSIVE_ADJ_FAMILIES: string[][] = [
  ["long", "short", "medium", "micro", "mini", "maxi"],
  ["torn", "intact"],
  ["open", "closed", "unbuttoned", "buttoned"],
  ["wet", "dry"],
  ["sleeveless", "long-sleeved", "short-sleeved"],
]
const ADJ_FAMILY_MAP: Record<string, number> = Object.fromEntries(
  EXCLUSIVE_ADJ_FAMILIES.flatMap((family, familyId) => family.map((adj) => [normalize(adj), familyId] as const)),
)

const MERGE_NOUNS = new Set(
  [
    "skirt",
    "dress",
    "shirt",
    "jacket",
    "coat",
    "cape",
    "hat",
    "hood",
    "boots",
    "socks",
    "stockings",
    "gloves",
    "pants",
    "shorts",
    "leggings",
    "tights",
    "apron",
    "kimono",
    "yukata",
    "armor",
    "bikini",
    "swimsuit",
    "underwear",
    "panties",
    "bra",
    "hair", // long hair + white hair -> long white hair
  ].map(normalize),
)

function combineSharedNounTags(original: string[]): string[] {
  interface GroupInfo {
    indices: number[]
    adjectives: string[]
  }

  const groups: Record<string, GroupInfo> = {}

  original.forEach((tag, idx) => {
    const parts = tag.split(" ")
    if (parts.length !== 2) return
    const [adj, noun] = parts
    if (!MERGE_NOUNS.has(normalize(noun))) return
    if (ACTION_VERB_ADJECTIVES.has(normalize(adj))) return

    if (!groups[noun]) groups[noun] = { indices: [], adjectives: [] }
    groups[noun].indices.push(idx)
    if (!groups[noun].adjectives.includes(adj)) groups[noun].adjectives.push(adj)
  })

  const toSkip = new Set<number>()
  const insertionMap = new Map<number, string>()

  Object.entries(groups).forEach(([noun, info]) => {
    if (info.indices.length <= 1) return

    const seenFamilies = new Set<number>()
    const hasConflict = info.adjectives.some((adj) => {
      const familyId = ADJ_FAMILY_MAP[normalize(adj)]
      if (familyId === undefined) return false
      if (seenFamilies.has(familyId)) return true
      seenFamilies.add(familyId)
      return false
    })
    if (hasConflict) return

    const combined = `${info.adjectives.join(" ")} ${noun}`.trim()
    const combinedIndex = original.indexOf(combined)
    if (combinedIndex >= 0) {
      info.indices.forEach((i) => toSkip.add(i))
      toSkip.delete(combinedIndex)
    } else {
      insertionMap.set(info.indices[0], combined)
      info.indices.forEach((i) => toSkip.add(i))
    }
  })

  if (insertionMap.size === 0) return original

  const result: string[] = []
  original.forEach((tag, idx) => {
    if (insertionMap.has(idx)) result.push(insertionMap.get(idx)!)
    else if (!toSkip.has(idx)) result.push(tag)
  })
  return result
}

/** Drops a tag another kept tag contains, as a substring and word for word ("hat" next to "blue hat"). */
function removeRedundantByInclusion(tagList: string[]): string[] {
  // Longest first, so parents are kept before their children.
  const items = tagList.map((t) => {
    const words = t.split(" ").map((w) => w.trim()).filter(Boolean);
    return { tag: t, words, wordsSet: new Set(words) };
  });
  items.sort((a, b) => b.tag.length - a.tag.length);

  const keptSet = new Set<string>();
  const keptList: typeof items = [];

  for (const item of items) {
    if (keptSet.has(item.tag)) continue;

    const isCovered = keptList.some(parent => parent.tag.includes(item.tag) && item.words.every(w => parent.wordsSet.has(w)));

    if (!isCovered) {
      keptSet.add(item.tag);
      keptList.push(item);
    }
  }

  return tagList.filter(t => keptSet.has(t));
}

export function cleanPrompt(
  tagString: string,
  artistTags: string,
  characterTags: string,
  copyrightTags: string,
  options?: CleanPromptOptions,
): string {
  const includeCharacters = options?.includeCharacters !== false
  const includeCopyrights = options?.includeCopyrights !== false
  const optimizeAll = options?.optimizeTags !== false

  const userExcludeSet = new Set(
    (options?.exclude || [])
      .map((t) => normalize(t))
      .filter((t) => t.length > 0),
  )

  let allTags = parseTagList(tagString)
  // The artist field is the booru's own space-separated list: "oniiyanna oniyanna" is two artists.
  const artistTagsSet = new Set(
    (artistTags?.includes(",") ? parseTagList(artistTags) : splitTags(artistTags ?? "")).map((t) => normalize(t)),
  )

  const wordReplacementsApplied: AppliedWordReplacement[] = []
  const collectReplacements = (applied: AppliedWordReplacement[]) => {
    wordReplacementsApplied.push(...applied)
  }
  const tagAppendsApplied: AppliedTagAppend[] = []
  const collectAppends = (applied: AppliedTagAppend[]) => {
    tagAppendsApplied.push(...applied)
  }

  // Find & Replace runs before classification and exclusion.
  const characterTagsArray = applyWordReplacementsToList(
    parseTagList(characterTags).map((t) => normalize(t)),
    options?.wordReplacements,
    collectReplacements,
  )
  const copyrightTagsArray = applyWordReplacementsToList(
    parseTagList(copyrightTags).map((t) => normalize(t)),
    options?.wordReplacements,
    collectReplacements,
  )
  
  const apiMetaTagsSet = buildPostMetaTagSet(options?.metaTags)

  // Sliding-window early removal for multi-word meta sequences when input is space-separated
  try {
    const multiWordRemovalBase = new Set<string>([
      ...Array.from(META_TAGS_SET).filter((t) => t.includes(" ")),
    ])
      // explicitly ensure both variants present
      ;["web address", "web_address"].forEach((v) => multiWordRemovalBase.add(normalize(v)))

    if (multiWordRemovalBase.size > 0 && allTags.length > 1) {
      const lowered = allTags.map((t) => normalize(t))
      const newTokens: string[] = []
      let i = 0
      while (i < lowered.length) {
        let matched = false
        for (let span = 4; span >= 2; span--) {
          if (i + span > lowered.length) continue
          const slice = lowered.slice(i, i + span)
          const candidateSpace = slice.join(" ")
          const candidateUnderscore = toUnderscore(candidateSpace)
          if (multiWordRemovalBase.has(candidateSpace) || multiWordRemovalBase.has(candidateUnderscore)) {
            i += span
            matched = true
            break
          }
        }
        if (!matched) {
          newTokens.push(allTags[i])
          i++
        }
      }
      if (newTokens.length !== allTags.length) allTags = newTokens
    }
  } catch {
    // ignore
  }

  const normalizedCharacterSet = new Set(characterTagsArray.map((t) => normalize(t)).filter((n) => n.length > 0))
  const normalizedCopyrightSet = new Set(copyrightTagsArray.map((t) => normalize(t)).filter((n) => n.length > 0))

  const numberRegex = /^\d+$/
  const hasUrlLike = /:/ // simple heuristic for schemes
  // Square/curly brackets are leftover wildcard or weight syntax. Parentheses only when they
  // wrap the whole tag: real tags carry "(qualifier)" suffixes ("horn (anatomy)").
  const invalidBracketOnly = /[\[\]{}]/
  const wholeTagWrappedInParens = /^\(.*\)$/

  const filteredTags = allTags.filter((raw) => {
    if (raw.length <= 1) return false
    const lower = raw.toLowerCase()

    if (artistTagsSet.has(lower)) return false
    if (artistTagsSet.has(normalize(lower))) return false
    if (isMetaTag(lower, apiMetaTagsSet)) return false
    if (options?.dropMultiPanelTags && isMultiPanelTag(lower)) return false
    if (numberRegex.test(raw)) return false
    if (raw.includes("@") || raw.includes("#") || hasUrlLike.test(raw)) return false
    if (invalidBracketOnly.test(raw)) return false
    if (wholeTagWrappedInParens.test(raw.trim())) return false

    return true
  })

  // Append sources are taken before user exclusions, so appended tags go through the same exclusions.
  const normalizedContentTags = applyWordReplacementsToList(
    filteredTags.map((t) => normalize(t)),
    options?.wordReplacements,
    collectReplacements,
  )
  const formatted = normalizedContentTags.filter((tag) => !userExcludeSet.has(tag))

  const appendSourceTags = [
    ...normalizedContentTags,
    ...characterTagsArray,
    ...copyrightTagsArray,
  ]
  const appendedTags = collectTagAppends(
    Array.from(new Set(appendSourceTags)),
    options?.tagAppendRules,
    collectAppends,
  ).filter((tag) => !userExcludeSet.has(tag))

  const processedInput = [...formatted, ...appendedTags]
  const processed = optimizeAll ? optimizeTags(processedInput) : processedInput

  const qualityTags: string[] = []
  const contentTags: string[] = []
  for (const t of processed) {
    if (QUALITY_TAGS_SET.has(t)) qualityTags.push(t)
    else contentTags.push(t)
  }

  // Emitted in the taxonomy's canonical category order.
  const classified = classifyTags(contentTags, options?.tagOverrides)
  let sortedContentTags = TAG_CATEGORY_IDS.flatMap((category) => classified[category])

  if (options?.outfitTags) {
    sortedContentTags = swapOutfit(sortedContentTags, options.outfitTags, options.tagOverrides)
  }

  if (options?.backgroundMode && Array.isArray(sortedContentTags)) {
    sortedContentTags = processBackgroundTags(
      sortedContentTags,
      options.backgroundMode,
      options.simpleBackgroundReplacementTags,
      options.tagOverrides,
      {
        patternsEnabled: options.randomBackgroundPatterns,
        includeGradients: options.randomBackgroundIncludeGradients,
      },
      options.detailedBackgroundsList,
      options.backgroundSeed,
      options.backgroundContext,
      options.backgroundMatchStrictness,
    )
  }

  const characterAndFranchiseTags = [
    ...(includeCharacters ? characterTagsArray : []),
    ...(includeCopyrights ? copyrightTagsArray : []),
  ]
    .map((t) => normalize(t))
    .filter(Boolean)
    // A named costume ("uruha (6th costume)") would fight the new outfit.
    .filter((t) => !options?.outfitTags || !COSTUME_TAG_RE.test(t))

  const allFinal = new Set<string>()

  // Added tags first (never split on spaces: "red eyes" is one tag), then names, then content and quality.
  const addedTagsProcessed = applyWordReplacementsToList(
    (options?.addedTags || [])
      .map((t) => normalize(t))
      .filter((t) => !userExcludeSet.has(t)),
    options?.wordReplacements,
    collectReplacements,
  )

  for (const t of addedTagsProcessed) allFinal.add(t)

  for (const t of characterAndFranchiseTags) {
    if (!userExcludeSet.has(t)) allFinal.add(t)
  }

  const combinedPre = [...sortedContentTags, ...qualityTags]

  for (const t of combinedPre) {
    if (!includeCharacters && normalizedCharacterSet.has(t)) continue
    if (!includeCopyrights && normalizedCopyrightSet.has(t)) continue
    if (!includeCharacters && (t.startsWith("official ") || t.startsWith("alternate "))) continue
    if (userExcludeSet.has(t)) continue
    allFinal.add(t)
  }

  const shouldEscape = options?.escapeOutput !== false
  const addedTagsSet = new Set(addedTagsProcessed)

  if (wordReplacementsApplied.length > 0) {
    // One tag can be replaced twice (post tag and added search tag): report it once.
    const seen = new Set<string>()
    options?.onWordReplacementsApplied?.(wordReplacementsApplied.filter(({ from, to }) => {
      const key = `${normalize(from)}\u0000${to}`
      if (seen.has(key)) return false
      seen.add(key)
      return true
    }))
  }
  if (tagAppendsApplied.length > 0) {
    options?.onTagAppendsApplied?.(tagAppendsApplied)
  }

  // Append targets follow right after their source tag, overriding the canonical order.
  const orderedTags = (() => {
    const baseTags = Array.from(allFinal)
    if (tagAppendsApplied.length === 0) return baseTags

    const finalTagSet = new Set(baseTags)
    const appendBySource = new Map<string, string[]>()
    const appendTargets = new Set<string>()

    for (const { from, append } of tagAppendsApplied) {
      if (!finalTagSet.has(from)) continue

      const targets = appendBySource.get(from) || []
      for (const tag of append) {
        if (!finalTagSet.has(tag) || targets.includes(tag)) continue
        targets.push(tag)
        appendTargets.add(tag)
      }
      if (targets.length > 0) appendBySource.set(from, targets)
    }

    if (appendBySource.size === 0) return baseTags

    const ordered: string[] = []
    const emitted = new Set<string>()
    const emitWithAppends = (tag: string) => {
      if (emitted.has(tag) || !finalTagSet.has(tag)) return

      emitted.add(tag)
      ordered.push(tag)
      for (const appendedTag of appendBySource.get(tag) || []) {
        emitWithAppends(appendedTag)
      }
    }

    // Do not emit an append target in its canonical position before the source.
    for (const tag of baseTags) {
      if (!appendTargets.has(tag)) emitWithAppends(tag)
    }
    // Preserves targets whose source was filtered from the final prompt.
    for (const tag of baseTags) emitWithAppends(tag)

    return ordered
  })()

  const finalTags = orderedTags
    .map((t) => (shouldEscape && !addedTagsSet.has(t) ? escapeParentheses(t) : t))

  // Prepended raw, never escaped or normalized.
  const artistTag = options?.prependArtistTag?.trim()
  if (artistTag) {
    return [`@${artistTag}`, ...finalTags].join(", ")
  }

  return finalTags.join(", ")
}
