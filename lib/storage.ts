import { DEFAULT_BLACKLIST } from '@/lib/constants'
import { generateId } from '@/lib/utils/id-generator'
import { broadcastSettingChange } from '@/lib/settings-bridge'
import type { TagAppendRule } from '@/lib/cleanPrompt'
import type { BooruProvider, BooruPost } from '@/lib/booru/types'
import type { TagCategory } from '@/lib/tag-classifier'
import type { PackLearningModel } from '@/lib/pack/pack-learning'
import type { PromptPart } from '@/lib/pack/brief'
import type { AxisTagMode } from '@/lib/pack/pack-generator'
import type { ScenePackSettings } from '@/lib/pack/scene-pack'
import { isPromptFormat, type PromptFormat } from '@/lib/prompt/prompt-format'
import { canonicalProvider, migrateRetiredArtist } from '@/lib/booru/retired-providers'
import { readSavedPack, savedPackToStore, type SavedPack, type SavedPackInput } from '@/lib/pack/saved-pack'
import { readCharacterLists, type CharacterList } from '@/lib/pack/character-lists'
import { normalizeComfyUrl } from '@/lib/comfyui/url'
import type { ComfyOptions, Roles, SavedComfyWorkflow } from '@/lib/comfyui/types'
import type { Override, OverrideSet } from '@/lib/comfyui/controls'

export const STORAGE_EVENT_NAME = 'booru-storage-update'

// SSR-safe localStorage wrapper that never throws.
export const storage = {
  get: <T>(key: string, defaultValue: T): T => {
    if (typeof window === 'undefined') return defaultValue

    try {
      const item = localStorage.getItem(key)
      return item ? JSON.parse(item) : defaultValue
    } catch (error) {
      console.warn(`Error reading from localStorage key "${key}":`, error)
      return defaultValue
    }
  },

  /** Writes the value; false when it couldn't be written (no storage, or full). */
  set: <T>(key: string, value: T): boolean => {
    if (typeof window === 'undefined') return false

    try {
      localStorage.setItem(key, JSON.stringify(value))
    } catch (error) {
      console.warn(`Error writing to localStorage key "${key}":`, error)
      return false
    }
    try {
      window.dispatchEvent(new CustomEvent(STORAGE_EVENT_NAME, { detail: { key, value } }))
      // Cross-context sync (web app and extension iframe).
      broadcastSettingChange(key, value)
    } catch (error) {
      console.warn(`Error announcing localStorage key "${key}":`, error)
    }
    return true
  },

  remove: (key: string): void => {
    if (typeof window === 'undefined') return

    try {
      localStorage.removeItem(key)
      window.dispatchEvent(new CustomEvent(STORAGE_EVENT_NAME, { detail: { key, value: null } }))
      broadcastSettingChange(key, null)
    } catch (error) {
      console.warn(`Error removing localStorage key "${key}":`, error)
    }
  }
}

// Every value here is also a synced preference key (hooks/use-preferences-sync.ts).
export const STORAGE_KEYS = {
  // Interface language: one of LOCALES in lib/i18n.
  UI_LOCALE: 'ui-locale',
  BOORU_PROVIDER: 'booru-provider',
  REMOVE_LORA_TAGS: 'remove-lora-tags',
  REMOVE_QUALITY_TAGS: 'remove-quality-tags',
  DANBOORU_SPELLING: 'danbooru-spelling',
  RATING_FILTER: 'rating-filter',
  HISTORY: 'prompt-history',
  ADD_TAGS_PRESETS: 'add-tags-presets',
  MINIMUM_TAG_COUNT: 'minimum-tag-count',
  SCORE_TIER: 'scoreTier',
  MINIMUM_CHARACTER_COUNT: 'minimum-character-count',
  BLACKLIST: 'blacklist',
  GLOBAL_WEIGHTS: 'global-weights',
  GLOBAL_WEIGHTS_ENABLED: 'global-weights-enabled',
  ADD_TAGS: 'add-tags-input',
  EXCLUDE_TAGS: 'exclude-tags-input',
  FIND_REPLACE_FIND: 'find-replace-find-input',
  FIND_REPLACE_REPLACE: 'find-replace-replace-input',
  TAG_APPEND_RULES: 'tag-append-rules',
  PROMPT_OPTIONS: 'prompt-options',
  PROMPT_FORMAT: 'prompt-format',
  // Whether the prose formats keep every detail instead of their word budget.
  PROMPT_FULL_DETAIL: 'prompt-full-detail',
  CARD_SCALE: 'card-scale',
  BACKGROUND_MODE: 'background-mode',
  SIMPLE_BACKGROUND_REPLACEMENT_TAGS: 'simple-background-replacement-tags',
  SMART_TAG_EXCLUSION: 'smart-tag-exclusion',
  RANDOM_BACKGROUND_PATTERNS: 'random-background-patterns',
  RANDOM_BACKGROUND_INCLUDE_GRADIENTS: 'random-background-include-gradients',
  BACKGROUND_MATCH_STRICTNESS: 'background-match-strictness',
  OUTFIT_MODE: 'outfit-mode',
  OUTFIT_STYLES: 'outfit-styles',
  OUTFIT_DETAIL: 'outfit-detail',

  SEARCH_TAGS: 'search-tags',
  IS_SHUFFLE: 'is-shuffle',
  HAS_PROMPT_FILTER: 'has-prompt-filter',
  // Local fallback when not signed in.
  SAVED_ARTISTS: 'booru-saved-artists',

  SHOW_CATEGORY_BADGES: 'booru_gallery_show_category_badges',

  // NSFW consent (lib/nsfw-consent.ts): remembered so the warning shows once.
  NSFW_ACKNOWLEDGED: 'nsfw-acknowledged',
  RULE34_ACKNOWLEDGED: 'rule34-acknowledged',

  // Extension "Match image resolution" (lib/extension/generation-resolution.ts).
  MATCH_RESOLUTION_ENABLED: 'extension-match-resolution-enabled',
  MATCH_RESOLUTION_MAX_LONG_SIDE: 'extension-match-resolution-max-long-side',
  // true: the max is a hard per-side cap instead of an equivalent pixel-area budget.
  MATCH_RESOLUTION_STRICT_CAP: 'extension-match-resolution-strict-cap',
  // true: snap to the closest SUPPORTED_BUCKET_RESOLUTIONS aspect ratio.
  MATCH_RESOLUTION_SNAP_TO_BUCKET: 'extension-match-resolution-snap-to-bucket',

  // Extension "Bulk Send": real posts vs. pack variations.
  BULK_SEND_MODE: 'extension-bulk-send-mode',

  // Legacy per-kind builder config and last kind; read-only, for migratePackConfig.
  PACK_MODE_CONFIG: 'pack-mode-config',
  PACK_MODE_LAST_KIND: 'pack-mode-last-kind',
  PACK_MODE_CONFIG_V2: 'pack-mode-config-v2',
  // The few settings remembered between packs; everything else belongs to one pack.
  PACK_PREFERENCES: 'pack-preferences',
  // Last "source of variations" answers: the popover's default, and first-use detection.
  PACK_SOURCE_ANSWERS: 'pack-source-answers',
  // Prefix copied prompts with their suggested [WIDTHxHEIGHT].
  PACK_ADD_RESOLUTION: 'pack-add-resolution',
  PACK_LAST_BASE_PROMPT: 'pack-last-base-prompt',
  // The visitor's own lists of characters, a source of random characters.
  PACK_CHARACTER_LISTS: 'pack-character-lists',

  // Local to this browser, never synced elsewhere; pruned on its own budget (pruneModel).
  PACK_LEARNING_MODEL: 'pack-learning-model',
  // Kept apart from the model so "Reset learning" doesn't reset this slider.
  PACK_LEARNING_TEMPERATURE: 'pack-learning-temperature',

  // One-time donation appeal (lib/support-prompt.ts).
  SUPPORT_COPY_COUNT: 'support-copy-count',
  SUPPORT_ACTIVE_DAYS: 'support-active-days',
  SUPPORT_MODAL_SEEN: 'support-modal-seen',

  PACK_TIPS_SEEN: 'pack-tips-seen',
  // The current pack, so a reload brings it back (lib/pack/saved-pack.ts). Never the posts.
  PACK_SAVED_CURRENT: 'pack-brief-current',

  COMFYUI_ENABLED: 'comfyui-enabled',
  COMFYUI_URL: 'comfyui-url',
  COMFYUI_WORKFLOWS: 'comfyui-workflows',
  COMFYUI_ACTIVE_WORKFLOW: 'comfyui-active-workflow',
  COMFYUI_OPTIONS: 'comfyui-options',
  // Set once a test passes, so changing roles later doesn't send the user back to setup.
  COMFYUI_SETUP_DONE: 'comfyui-setup-done',
  // Earlier copies of each workflow, for undo after an update from ComfyUI. Can be dropped when space runs out.
  COMFYUI_VERSIONS: 'comfyui-workflow-versions',
  // Quick-bar values and presets per workflow, applied at send time on top of the workflow.
  COMFYUI_OVERRIDES: 'comfyui-overrides',
} as const

export interface HistoryItem {
  id: string
  postId: number
  provider: BooruProvider
  timestamp: number
  // Snapshot taken at copy time, so History renders without network (immune to booru
  // failures). Missing on legacy items and on ones trimmed to fit the storage budget:
  // those hydrate from the network.
  post?: BooruPost
  // Read-only fallbacks for items written before `provider` existed.
  content?: string
  thumbnailUrl?: string
}

export interface TagPreset {
  id: string
  name: string
  content: string
  timestamp: number
}

export interface PromptOptions {
  includeCharacters: boolean
  optimizeTags: boolean
  smartTagExclusion: boolean
  /** "@artist," prefix; only the Anima Pencil-XL family understands the "@" syntax. */
  prependAnimaArtist?: boolean
  /** Append search-bar tags missing from the post's own prompt. Defaults to true. */
  autoAppendSearchTags?: boolean
  /**
   * Opt-in rules that guess from indirect signals: drop added leg tags from close
   * shots, drop tags of posts made of several pictures. Off by default.
   */
  experimentalPromptRules?: boolean
  /** Pack Mode: write the general form next to specific clothing and hair tags ("skirt, black skirt"). Off by default. */
  reinforceTags?: boolean
  /**
   * "Fill in missing tags" on Danbooru cards from the added-tags dataset. On by
   * default; off means the dataset is never requested.
   */
  fillMissingTags?: boolean
}

// Keeps history under the localStorage quota: snapshots are kept for the newest items
// first and dropped from older ones, which keep their {postId, provider} pointer.
const HISTORY_SNAPSHOT_BUDGET_BYTES = 1_500_000
function fitHistoryToStorageBudget(items: HistoryItem[]): HistoryItem[] {
  if (JSON.stringify(items).length <= HISTORY_SNAPSHOT_BUDGET_BYTES) return items
  let used = 0
  return items.map(item => {
    if (!item.post) {
      used += JSON.stringify(item).length
      return item
    }
    const fullSize = JSON.stringify(item).length
    if (used + fullSize <= HISTORY_SNAPSHOT_BUDGET_BYTES) {
      used += fullSize
      return item
    }
    const pruned: HistoryItem = { ...item }
    delete pruned.post
    used += JSON.stringify(pruned).length
    return pruned
  })
}

function normalizeTagAppendRules(value: unknown): TagAppendRule[] {
  if (!Array.isArray(value)) return []

  return value.flatMap((rule) => {
    if (!rule || typeof rule !== 'object') return []
    const candidate = rule as Partial<TagAppendRule>
    if (
      typeof candidate.id !== 'string' ||
      typeof candidate.find !== 'string' ||
      !Array.isArray(candidate.append) ||
      !candidate.append.every((tag) => typeof tag === 'string')
    ) {
      return []
    }
    return [{ id: candidate.id, find: candidate.find, append: candidate.append }]
  })
}

export function createTagAppendRule(): TagAppendRule {
  return { id: generateId(), find: '', append: [] }
}

/** Default minimum tags per post ("25+"): filters out sparsely tagged posts that yield thin prompts. */
export const DEFAULT_MINIMUM_TAG_COUNT = '25'

type StoredBooruProvider = 'danbooru' | 'aibooru' | 'rule34' | 'e621' | 'floofgens' | 'gelbooru'

// Union types below are written inline rather than imported, so this module stays a leaf.
export const userPreferences = {
  getPromptOptions: (): PromptOptions =>
    storage.get(STORAGE_KEYS.PROMPT_OPTIONS, { includeCharacters: true, optimizeTags: true, smartTagExclusion: true, prependAnimaArtist: false, autoAppendSearchTags: true }),

  setPromptOptions: (options: PromptOptions) =>
    storage.set(STORAGE_KEYS.PROMPT_OPTIONS, options),

  getPromptFormat: (): PromptFormat => {
    const stored = storage.get<unknown>(STORAGE_KEYS.PROMPT_FORMAT, 'tags')
    return isPromptFormat(stored) ? stored : 'tags'
  },

  setPromptFormat: (format: PromptFormat) =>
    storage.set(STORAGE_KEYS.PROMPT_FORMAT, format),

  getPromptFullDetail: (): boolean =>
    storage.get<unknown>(STORAGE_KEYS.PROMPT_FULL_DETAIL, false) === true,

  setPromptFullDetail: (fullDetail: boolean) =>
    storage.set(STORAGE_KEYS.PROMPT_FULL_DETAIL, fullDetail),

  // A provider saved before it was retired (e6ai) reads as its replacement.
  getBooruProvider: (): StoredBooruProvider =>
    canonicalProvider(storage.get(STORAGE_KEYS.BOORU_PROVIDER, 'gelbooru')) as StoredBooruProvider,

  setBooruProvider: (provider: StoredBooruProvider) =>
    storage.set(STORAGE_KEYS.BOORU_PROVIDER, provider),

  getBlacklist: (): string[] =>
    storage.get(STORAGE_KEYS.BLACKLIST, [...DEFAULT_BLACKLIST]),

  setBlacklist: (tags: string[]) =>
    storage.set(STORAGE_KEYS.BLACKLIST, tags),

  getRemoveLoRaTags: (): boolean =>
    storage.get(STORAGE_KEYS.REMOVE_LORA_TAGS, false),

  setRemoveLoRaTags: (enabled: boolean) =>
    storage.set(STORAGE_KEYS.REMOVE_LORA_TAGS, enabled),

  getRemoveQualityTags: (): boolean =>
    storage.get(STORAGE_KEYS.REMOVE_QUALITY_TAGS, false),

  setRemoveQualityTags: (enabled: boolean) =>
    storage.set(STORAGE_KEYS.REMOVE_QUALITY_TAGS, enabled),

  getDanbooruSpelling: (): boolean =>
    storage.get(STORAGE_KEYS.DANBOORU_SPELLING, true),

  setDanbooruSpelling: (enabled: boolean) =>
    storage.set(STORAGE_KEYS.DANBOORU_SPELLING, enabled),

  getRatingFilter: (): string =>
    storage.get(STORAGE_KEYS.RATING_FILTER, 'rating:general'),

  setRatingFilter: (rating: string) =>
    storage.set(STORAGE_KEYS.RATING_FILTER, rating),

  getMinimumTagCount: (): string =>
    storage.get(STORAGE_KEYS.MINIMUM_TAG_COUNT, DEFAULT_MINIMUM_TAG_COUNT),

  setMinimumTagCount: (count: string) =>
    storage.set(STORAGE_KEYS.MINIMUM_TAG_COUNT, count),

  // score:>=N quality floor, off by default.
  getScoreTier: (): 'off' | 'good' | 'great' | 'best' =>
    storage.get(STORAGE_KEYS.SCORE_TIER, 'off'),

  setScoreTier: (tier: 'off' | 'good' | 'great' | 'best') =>
    storage.set(STORAGE_KEYS.SCORE_TIER, tier),

  getMinimumCharacterCount: (): string =>
    storage.get(STORAGE_KEYS.MINIMUM_CHARACTER_COUNT, "0"),

  setMinimumCharacterCount: (count: string) =>
    storage.set(STORAGE_KEYS.MINIMUM_CHARACTER_COUNT, count),

  // Legacy items without a provider can't be reconstructed: they are dropped (never
  // guessed) and the result written back, so this runs once per user.
  getHistory: (): HistoryItem[] => {
    const raw = storage.get<HistoryItem[]>(STORAGE_KEYS.HISTORY, [])
    const hasLegacyItems = raw.some(item => !item.provider)
    if (!hasLegacyItems) return raw

    const migrated = raw.filter(
      (item): item is HistoryItem => typeof item.provider === 'string' && item.provider.length > 0
    )
    storage.set(STORAGE_KEYS.HISTORY, migrated)
    return migrated
  },

  getAddTagsPresets: (): TagPreset[] =>
    storage.get(STORAGE_KEYS.ADD_TAGS_PRESETS, []),

  addAddTagsPreset: (preset: Omit<TagPreset, 'id' | 'timestamp'>) => {
    const presets = storage.get<TagPreset[]>(STORAGE_KEYS.ADD_TAGS_PRESETS, [])
    const newPreset: TagPreset = {
      ...preset,
      id: generateId(),
      timestamp: Date.now()
    }
    const newPresets = [newPreset, ...presets]
    storage.set(STORAGE_KEYS.ADD_TAGS_PRESETS, newPresets)
    return newPresets
  },

  removeAddTagsPreset: (id: string) => {
    const presets = storage.get<TagPreset[]>(STORAGE_KEYS.ADD_TAGS_PRESETS, [])
    const newPresets = presets.filter(p => p.id !== id)
    storage.set(STORAGE_KEYS.ADD_TAGS_PRESETS, newPresets)
    return newPresets
  },

  addToHistory: (item: Omit<HistoryItem, 'id' | 'timestamp'>) => {
    const history = storage.get<HistoryItem[]>(STORAGE_KEYS.HISTORY, [])
    const newItem: HistoryItem = {
      ...item,
      id: generateId(),
      timestamp: Date.now()
    }
    const newHistory = fitHistoryToStorageBudget([newItem, ...history].slice(0, 500))
    storage.set(STORAGE_KEYS.HISTORY, newHistory)
    return newHistory
  },

  clearHistory: () =>
    storage.remove(STORAGE_KEYS.HISTORY),

  removeFromHistory: (id: string) => {
    const history = storage.get<HistoryItem[]>(STORAGE_KEYS.HISTORY, [])
    const newHistory = history.filter(item => item.id !== id)
    storage.set(STORAGE_KEYS.HISTORY, newHistory)
  },

  getGlobalWeights: (): Record<string, number> =>
    storage.get(STORAGE_KEYS.GLOBAL_WEIGHTS, {}),

  setGlobalWeights: (weights: Record<string, number>) =>
    storage.set(STORAGE_KEYS.GLOBAL_WEIGHTS, weights),

  // "Not paused": weights apply as soon as they exist; an explicit false keeps them paused.
  getGlobalWeightsEnabled: (): boolean =>
    storage.get(STORAGE_KEYS.GLOBAL_WEIGHTS_ENABLED, true),

  setGlobalWeightsEnabled: (enabled: boolean) =>
    storage.set(STORAGE_KEYS.GLOBAL_WEIGHTS_ENABLED, enabled),

  getAddTagsInput: (): string => {
    return storage.get(STORAGE_KEYS.ADD_TAGS, "")
  },

  setAddTagsInput: (value: string) =>
    storage.set(STORAGE_KEYS.ADD_TAGS, value),

  getExcludeTagsInput: (): string =>
    storage.get(STORAGE_KEYS.EXCLUDE_TAGS, ""),

  setExcludeTagsInput: (value: string) =>
    storage.set(STORAGE_KEYS.EXCLUDE_TAGS, value),

  // Find & Replace: two comma-separated lists paired by index (find[i] -> replace[i]).
  getFindReplaceFindInput: (): string =>
    storage.get(STORAGE_KEYS.FIND_REPLACE_FIND, ""),

  setFindReplaceFindInput: (value: string) =>
    storage.set(STORAGE_KEYS.FIND_REPLACE_FIND, value),

  getFindReplaceReplaceInput: (): string =>
    storage.get(STORAGE_KEYS.FIND_REPLACE_REPLACE, ""),

  setFindReplaceReplaceInput: (value: string) =>
    storage.set(STORAGE_KEYS.FIND_REPLACE_REPLACE, value),

  getTagAppendRules: (): TagAppendRule[] =>
    normalizeTagAppendRules(storage.get<unknown>(STORAGE_KEYS.TAG_APPEND_RULES, [])),

  setTagAppendRules: (rules: TagAppendRule[]) =>
    storage.set(STORAGE_KEYS.TAG_APPEND_RULES, rules),

  getCardScale: (): 'small' | 'medium' | 'large' =>
    storage.get(STORAGE_KEYS.CARD_SCALE, 'medium'),

  setCardScale: (scale: 'small' | 'medium' | 'large') =>
    storage.set(STORAGE_KEYS.CARD_SCALE, scale),

  getBackgroundMode: (): 'keep' | 'remove_all' | 'force_simple' | 'random' | 'detailed_random' =>
    storage.get(STORAGE_KEYS.BACKGROUND_MODE, 'keep'),

  setBackgroundMode: (mode: 'keep' | 'remove_all' | 'force_simple' | 'random' | 'detailed_random') =>
    storage.set(STORAGE_KEYS.BACKGROUND_MODE, mode),

  getRandomBackgroundPatterns: (): boolean =>
    storage.get(STORAGE_KEYS.RANDOM_BACKGROUND_PATTERNS, true),

  setRandomBackgroundPatterns: (enabled: boolean) =>
    storage.set(STORAGE_KEYS.RANDOM_BACKGROUND_PATTERNS, enabled),

  getRandomBackgroundIncludeGradients: (): boolean =>
    storage.get(STORAGE_KEYS.RANDOM_BACKGROUND_INCLUDE_GRADIENTS, true),

  setRandomBackgroundIncludeGradients: (enabled: boolean) =>
    storage.set(STORAGE_KEYS.RANDOM_BACKGROUND_INCLUDE_GRADIENTS, enabled),

  /** How strictly "Detailed Random" matches the post (lib/background-context.ts). */
  getBackgroundMatchStrictness: (): 'strict' | 'balanced' | 'free' =>
    storage.get(STORAGE_KEYS.BACKGROUND_MATCH_STRICTNESS, 'balanced'),

  setBackgroundMatchStrictness: (strictness: 'strict' | 'balanced' | 'free') =>
    storage.set(STORAGE_KEYS.BACKGROUND_MATCH_STRICTNESS, strictness),

  getOutfitMode: (): 'keep' | 'random' =>
    storage.get(STORAGE_KEYS.OUTFIT_MODE, 'keep'),

  setOutfitMode: (mode: 'keep' | 'random') =>
    storage.set(STORAGE_KEYS.OUTFIT_MODE, mode),

  /** null = never chosen, so the default styles apply. */
  getOutfitStyles: (): string[] | null =>
    storage.get<string[] | null>(STORAGE_KEYS.OUTFIT_STYLES, null),

  setOutfitStyles: (styles: string[]) =>
    storage.set(STORAGE_KEYS.OUTFIT_STYLES, styles),

  getOutfitDetail: (): 'simple' | 'full' =>
    storage.get(STORAGE_KEYS.OUTFIT_DETAIL, 'simple'),

  setOutfitDetail: (detail: 'simple' | 'full') =>
    storage.set(STORAGE_KEYS.OUTFIT_DETAIL, detail),

  getSimpleBackgroundReplacementTags: (): string =>
    storage.get(STORAGE_KEYS.SIMPLE_BACKGROUND_REPLACEMENT_TAGS, 'simple background, white background'),

  setSimpleBackgroundReplacementTags: (tags: string) =>
    storage.set(STORAGE_KEYS.SIMPLE_BACKGROUND_REPLACEMENT_TAGS, tags),

  // Per tab: sessionStorage, raw string.
  getSearchTags: (): string => {
    if (typeof window !== 'undefined') {
      return sessionStorage.getItem(STORAGE_KEYS.SEARCH_TAGS) || ''
    }
    return ''
  },

  setSearchTags: (tags: string) => {
    if (typeof window !== 'undefined') {
      sessionStorage.setItem(STORAGE_KEYS.SEARCH_TAGS, tags)
    }
  },

  getIsShuffle: (): boolean =>
    storage.get(STORAGE_KEYS.IS_SHUFFLE, false),

  setIsShuffle: (shuffle: boolean) =>
    storage.set(STORAGE_KEYS.IS_SHUFFLE, shuffle),

  getHasPromptFilter: (): boolean =>
    storage.get(STORAGE_KEYS.HAS_PROMPT_FILTER, false),

  setHasPromptFilter: (hasPrompt: boolean) =>
    storage.set(STORAGE_KEYS.HAS_PROMPT_FILTER, hasPrompt),

  getSavedArtists: (): SavedArtist[] =>
    storage.get<SavedArtist[]>(STORAGE_KEYS.SAVED_ARTISTS, []).map(migrateRetiredArtist),

  addSavedArtist: (artist: Omit<SavedArtist, 'timestamp'>): SavedArtist[] => {
    const current = userPreferences.getSavedArtists()
    const exists = current.some(a => a.provider === canonicalProvider(artist.provider) && a.artistTag === artist.artistTag)
    if (exists) return current
    const newArtist: SavedArtist = migrateRetiredArtist({ ...artist, timestamp: Date.now() })
    const updated = [newArtist, ...current]
    storage.set(STORAGE_KEYS.SAVED_ARTISTS, updated)
    return updated
  },

  removeSavedArtist: (provider: string, artistTag: string): SavedArtist[] => {
    const current = userPreferences.getSavedArtists()
    const updated = current.filter(a => !(a.provider === canonicalProvider(provider) && a.artistTag === artistTag))
    storage.set(STORAGE_KEYS.SAVED_ARTISTS, updated)
    return updated
  },

  clearSavedArtists: () =>
    storage.remove(STORAGE_KEYS.SAVED_ARTISTS),

  getNsfwAcknowledged: (): boolean =>
    storage.get(STORAGE_KEYS.NSFW_ACKNOWLEDGED, false),

  setNsfwAcknowledged: (val: boolean) =>
    storage.set(STORAGE_KEYS.NSFW_ACKNOWLEDGED, val),

  getRule34Acknowledged: (): boolean =>
    storage.get(STORAGE_KEYS.RULE34_ACKNOWLEDGED, false),

  setRule34Acknowledged: (val: boolean) =>
    storage.set(STORAGE_KEYS.RULE34_ACKNOWLEDGED, val),

  getMatchResolutionEnabled: (): boolean =>
    storage.get(STORAGE_KEYS.MATCH_RESOLUTION_ENABLED, false),

  setMatchResolutionEnabled: (val: boolean) =>
    storage.set(STORAGE_KEYS.MATCH_RESOLUTION_ENABLED, val),

  getMatchResolutionMaxLongSide: (): number =>
    storage.get(STORAGE_KEYS.MATCH_RESOLUTION_MAX_LONG_SIDE, 1536),

  setMatchResolutionMaxLongSide: (val: number) =>
    storage.set(STORAGE_KEYS.MATCH_RESOLUTION_MAX_LONG_SIDE, val),

  getMatchResolutionStrictCap: (): boolean =>
    storage.get(STORAGE_KEYS.MATCH_RESOLUTION_STRICT_CAP, false),

  setMatchResolutionStrictCap: (val: boolean) =>
    storage.set(STORAGE_KEYS.MATCH_RESOLUTION_STRICT_CAP, val),

  getMatchResolutionSnapToBucket: (): boolean =>
    storage.get(STORAGE_KEYS.MATCH_RESOLUTION_SNAP_TO_BUCKET, false),

  setMatchResolutionSnapToBucket: (val: boolean) =>
    storage.set(STORAGE_KEYS.MATCH_RESOLUTION_SNAP_TO_BUCKET, val),

  getBulkSendMode: (): string =>
    storage.get(STORAGE_KEYS.BULK_SEND_MODE, "real"),

  setBulkSendMode: (val: string) =>
    storage.set(STORAGE_KEYS.BULK_SEND_MODE, val),

  getPackModeConfig: (): PackModeConfigByKind =>
    storage.get(STORAGE_KEYS.PACK_MODE_CONFIG, {}),

  // An unknown value falls back to the default; legacy 'clothing' is now 'wardrobe'.
  getPackModeLastKind: (): PackModeKind => {
    const stored = storage.get<string>(STORAGE_KEYS.PACK_MODE_LAST_KIND, 'character')
    if (stored === 'clothing') return 'wardrobe'
    return (PACK_MODE_KINDS as readonly string[]).includes(stored) ? (stored as PackModeKind) : 'character'
  },

  // The shape is checked here rather than with createEmptyModel, so this module imports
  // nothing from lib/pack at runtime. A corrupt value reads as an empty model.
  getPackLearningModel: (): PackLearningModel => {
    const stored = storage.get<PackLearningModel | null>(STORAGE_KEYS.PACK_LEARNING_MODEL, null)
    if (
      stored &&
      typeof stored === 'object' &&
      stored.version === 1 &&
      stored.contexts &&
      typeof stored.contexts === 'object' &&
      !Array.isArray(stored.contexts)
    ) {
      return stored
    }
    return { version: 1, contexts: {} }
  },

  setPackLearningModel: (model: PackLearningModel) =>
    storage.set(STORAGE_KEYS.PACK_LEARNING_MODEL, model),

  // generatePackPrompts' weightTemperature: 1 = as learned, >1 flattens toward uniform.
  getPackLearningTemperature: (): number => {
    const stored = storage.get<number>(STORAGE_KEYS.PACK_LEARNING_TEMPERATURE, 1)
    return typeof stored === 'number' && Number.isFinite(stored) && stored > 0 ? stored : 1
  },

  setPackLearningTemperature: (temperature: number) =>
    storage.set(STORAGE_KEYS.PACK_LEARNING_TEMPERATURE, temperature),

  // A corrupt or legacy-shaped value reads as null, so migratePackConfig falls back to V1.
  getPackModeConfigV2: (): PackModeConfigV2 | null => {
    const stored = storage.get<unknown>(STORAGE_KEYS.PACK_MODE_CONFIG_V2, null)
    return isPackModeConfigV2(stored) ? stored : null
  },

  setPackModeConfigV2: (config: PackModeConfigV2) =>
    storage.set(STORAGE_KEYS.PACK_MODE_CONFIG_V2, config),

  // Validated on read: a corrupted value reads back as null (see migratePackPreferences).
  getPackPreferences: (): PackPreferences | null => {
    const stored = storage.get<unknown>(STORAGE_KEYS.PACK_PREFERENCES, null)
    return isPackPreferences(stored) ? stored : null
  },

  setPackPreferences: (prefs: PackPreferences) =>
    storage.set(STORAGE_KEYS.PACK_PREFERENCES, prefs),

  getPackTipsSeen: (): string[] => {
    const stored = storage.get<unknown>(STORAGE_KEYS.PACK_TIPS_SEEN, [])
    return Array.isArray(stored) ? stored.filter((id): id is string => typeof id === 'string') : []
  },

  markPackTipSeen: (id: string) => {
    const seen = userPreferences.getPackTipsSeen()
    if (!seen.includes(id)) storage.set(STORAGE_KEYS.PACK_TIPS_SEEN, [...seen, id])
  },

  getCharacterLists: (): CharacterList[] =>
    readCharacterLists(storage.get<unknown>(STORAGE_KEYS.PACK_CHARACTER_LISTS, [])),

  setCharacterLists: (lists: readonly CharacterList[]): boolean =>
    storage.set(STORAGE_KEYS.PACK_CHARACTER_LISTS, lists),

  getPackAddResolution: (): boolean =>
    storage.get(STORAGE_KEYS.PACK_ADD_RESOLUTION, false),

  setPackAddResolution: (val: boolean) =>
    storage.set(STORAGE_KEYS.PACK_ADD_RESOLUTION, val),

  getPackSourceAnswers: (): StoredPackSourceAnswers | null => {
    const stored = storage.get<unknown>(STORAGE_KEYS.PACK_SOURCE_ANSWERS, null)
    // The provider saved before e6ai closed is Floofgens now; requests with "e6ai" are rejected.
    return isStoredPackSourceAnswers(stored)
      ? { ...stored, booruProvider: canonicalProvider(stored.booruProvider) as BooruProvider }
      : null
  },

  setPackSourceAnswers: (answers: StoredPackSourceAnswers) =>
    storage.set(STORAGE_KEYS.PACK_SOURCE_ANSWERS, answers),

  getLastPackBasePrompt: (): string =>
    storage.get(STORAGE_KEYS.PACK_LAST_BASE_PROMPT, ''),

  setLastPackBasePrompt: (prompt: string) =>
    storage.set(STORAGE_KEYS.PACK_LAST_BASE_PROMPT, prompt),

  // Validated on read: another version or a broken value reads back as null.
  getSavedPack: (): SavedPack | null =>
    readSavedPack(storage.get<unknown>(STORAGE_KEYS.PACK_SAVED_CURRENT, null)),

  /**
   * Saves the current pack in place of the one saved before. Without the results when they
   * don't fit (`resultsDropped`, also when the browser's storage is full); when nothing fits, no
   * pack stays saved (an older one would come back in its place). Returns what was saved.
   */
  setSavedPack: (pack: SavedPackInput): SavedPack | null => {
    const value = savedPackToStore(pack, Date.now())
    if (value && storage.set(STORAGE_KEYS.PACK_SAVED_CURRENT, value)) return value
    if (value?.result) {
      const lean: SavedPack = { ...value, result: null, resultsDropped: true }
      if (storage.set(STORAGE_KEYS.PACK_SAVED_CURRENT, lean)) return lean
    }
    storage.remove(STORAGE_KEYS.PACK_SAVED_CURRENT)
    return null
  },
}

/**
 * Legacy builder setup for one pack kind. Never held `baseCard` or the sampled
 * `axisValues`: they come from the session's search results and go stale.
 * `manualAxisValues` were typed by hand, so they were kept.
 */
export interface PackModeConfig {
  lockedCategories: TagCategory[]
  axisMinCounts: Partial<Record<TagCategory, number>>
  promptCount: number
  manualAxisValues: Partial<Record<TagCategory, string[]>>
  axisTagModes?: Partial<Record<TagCategory, AxisTagMode>>
  /** Slots locked inside a partially locked category ("category:subcategory"). */
  lockedSlots?: string[]
  /** Slots switched off in a varying category. */
  mutedSlots?: string[]
}

// Mirrors PackArchetypeId in lib/tag-taxonomy.ts (kept literal so storage stays a leaf module).
export const PACK_MODE_KINDS = ['character', 'wardrobe', 'expressions', 'atmosphere', 'custom'] as const
export type PackModeKind = (typeof PACK_MODE_KINDS)[number]

export type PackModeConfigByKind = Partial<Record<PackModeKind | 'clothing' | string, PackModeConfig>>

/** The single builder config that replaced the per-kind map; same exclusions as PackModeConfig. */
export interface PackModeConfigV2 {
  lockedCategories: TagCategory[]
  lockedSlots: string[]
  mutedSlots: string[]
  varietyLevel: 1 | 2 | 3 | 4 | 5 | 'custom'
  /** Only meaningful when varietyLevel === 'custom'. */
  axisTagModes: Partial<Record<TagCategory, AxisTagMode>>
  /** Only meaningful when varietyLevel === 'custom'. */
  axisMinCounts: Partial<Record<TagCategory, number>>
  promptCount: number
  manualAxisValues: Partial<Record<TagCategory, string[]>>
  /** Minimum tags per generated prompt; 0 or absent = no minimum. */
  minTotalTags?: number
  /** Per-category minimum tags for a sampled "full set" to count (default 3). */
  minSetTags?: Partial<Record<TagCategory, number>>
  /** Clothing pool drawn from the outfit library instead of the collected posts. */
  clothingFromLibrary?: boolean
  /**
   * Whole scenes of real posts, or the classic per-category mixer. Absent in configs
   * saved before the scenes engine: read through `packEngineConfig`.
   */
  engine?: 'scenes' | 'classic'
  /** Options of the scenes engine (mix, clothing, scenery, extras). */
  sceneSettings?: ScenePackSettings
  /** Scenes engine: tags left out of every prompt, as typed ("Never include"). */
  neverIncludeText?: string
}

/** What Pack Mode remembers between sessions. Everything else belongs to one pack. */
export interface PackPreferences {
  /** 1 to 100, default 10. */
  promptCount: number
  /** Tags every new pack starts with in "Never" (the classic builder's "Never include" too). */
  neverDefaults: string[]
  /** Tags every new pack starts with in "Style", as typed (LoRA triggers, artists). Missing in older values. */
  styleDefaults?: string[]
  /** SFW packs also draw from sensitive-rated posts; default false. */
  includeSensitive: boolean
  /**
   * The format the pack builder shows and copies its prompts in, chosen there. Absent until the
   * user picks one: packs then start in the gallery's format. Never changes the gallery's.
   */
  promptFormat?: PromptFormat
  /** The parts of a pasted prompt that vary, as last chosen when starting a pack from one. */
  promptVaries?: PromptPart[]
}

function isPackPreferences(value: unknown): value is PackPreferences {
  if (!value || typeof value !== 'object') return false
  const v = value as Partial<PackPreferences>
  return (
    typeof v.promptCount === 'number' && Number.isFinite(v.promptCount) &&
    Array.isArray(v.neverDefaults) && v.neverDefaults.every((t) => typeof t === 'string') &&
    typeof v.includeSensitive === 'boolean'
  )
}

function isPackModeConfigV2(value: unknown): value is PackModeConfigV2 {
  if (!value || typeof value !== 'object') return false
  const v = value as Partial<PackModeConfigV2>
  return (
    Array.isArray(v.lockedCategories) &&
    Array.isArray(v.lockedSlots) &&
    Array.isArray(v.mutedSlots) &&
    (v.varietyLevel === 'custom' || (typeof v.varietyLevel === 'number' && v.varietyLevel >= 1 && v.varietyLevel <= 5)) &&
    typeof v.axisTagModes === 'object' && v.axisTagModes !== null &&
    typeof v.axisMinCounts === 'object' && v.axisMinCounts !== null &&
    typeof v.promptCount === 'number' &&
    typeof v.manualAxisValues === 'object' && v.manualAxisValues !== null
  )
}

/**
 * Mirrors `PackSourceAnswers` (pack-source-modal.tsx) with local literal types, so this
 * module imports nothing from components/. A stored value means the user answered once.
 */
export interface StoredPackSourceAnswers {
  ratingMode: 'sfw' | 'questionable' | 'explicit' | 'both'
  tagsSource: 'current' | 'custom' | 'empty'
  searchTags: string
  booruProvider: BooruProvider
}

function isStoredPackSourceAnswers(value: unknown): value is StoredPackSourceAnswers {
  if (!value || typeof value !== 'object') return false
  const v = value as Partial<StoredPackSourceAnswers>
  return (
    (['sfw', 'questionable', 'explicit', 'both'] as const).includes(v.ratingMode as 'sfw') &&
    (['current', 'custom', 'empty'] as const).includes(v.tagsSource as 'current') &&
    typeof v.searchTags === 'string' &&
    typeof v.booruProvider === 'string'
  )
}

export interface SavedArtist {
  provider: string
  artistTag: string
  thumbnailUrl: string | null
  thumbnailPostId: number | null
  timestamp: number
}

// Send to ComfyUI settings. Writes go through storage.set, which reports a refused
// write (workflows can be hundreds of KB) instead of throwing.

export const DEFAULT_COMFYUI_URL = 'http://127.0.0.1:8188'
const MAX_COMFYUI_WORKFLOWS = 20
export const DEFAULT_COMFYUI_OPTIONS: ComfyOptions = { randomSeed: true, matchPostResolution: true, livePreview: true }

function readRaw(key: string): string | null {
  if (typeof window === 'undefined') return null
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

/** Parses once per distinct raw string: useSyncExternalStore needs a stable snapshot. */
function cachedRead<T>(key: string, parse: (raw: string | null) => T): () => T {
  let lastRaw: string | null | undefined
  let lastValue: T
  return () => {
    const raw = readRaw(key)
    if (raw !== lastRaw) {
      lastRaw = raw
      lastValue = parse(raw)
    }
    return lastValue
  }
}

function parseJson(raw: string | null): unknown {
  if (raw === null) return undefined
  try {
    return JSON.parse(raw)
  } catch {
    return undefined
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isInputRefOrNull(value: unknown): boolean {
  return value === null || (isRecord(value) && typeof value.nodeId === 'string' && typeof value.input === 'string')
}

function isRoles(value: unknown): value is Roles {
  return (
    isRecord(value) &&
    isInputRefOrNull(value.prompt) &&
    (value.negative === undefined || isInputRefOrNull(value.negative)) &&
    isInputRefOrNull(value.seed) &&
    isInputRefOrNull(value.width) &&
    isInputRefOrNull(value.height) &&
    (value.output === null || typeof value.output === 'string')
  )
}

function isApiWorkflow(value: unknown): boolean {
  return (
    isRecord(value) &&
    Object.values(value).every((node) => isRecord(node) && typeof node.class_type === 'string' && isRecord(node.inputs))
  )
}

function isSavedComfyWorkflow(value: unknown): value is SavedComfyWorkflow {
  if (!isRecord(value)) return false
  return (
    typeof value.id === 'string' &&
    value.id !== '' &&
    typeof value.name === 'string' &&
    (value.source === 'png' || value.source === 'api-json' || value.source === 'bridge') &&
    (value.bridgeId === undefined || typeof value.bridgeId === 'string') &&
    (value.bridgeHash === undefined || typeof value.bridgeHash === 'string') &&
    (value.heldHash === undefined || typeof value.heldHash === 'string') &&
    (value.bridgeUpdated === undefined || (typeof value.bridgeUpdated === 'number' && Number.isFinite(value.bridgeUpdated))) &&
    isApiWorkflow(value.api) &&
    (value.ui === null || isRecord(value.ui)) &&
    isRoles(value.roles) &&
    typeof value.savedAt === 'number' &&
    Number.isFinite(value.savedAt) &&
    (value.testedAt === undefined || (typeof value.testedAt === 'number' && Number.isFinite(value.testedAt)))
  )
}

const NO_WORKFLOWS: SavedComfyWorkflow[] = []

const readComfyEnabled = cachedRead(STORAGE_KEYS.COMFYUI_ENABLED, (raw) => parseJson(raw) === true)

const readComfyUrl = cachedRead(STORAGE_KEYS.COMFYUI_URL, (raw) => {
  const stored = parseJson(raw)
  return (typeof stored === 'string' && normalizeComfyUrl(stored)) || DEFAULT_COMFYUI_URL
})

/** Invalid entries (corrupt or from an older shape) are dropped silently. */
const readComfyWorkflows = cachedRead(STORAGE_KEYS.COMFYUI_WORKFLOWS, (raw): SavedComfyWorkflow[] => {
  const stored = parseJson(raw)
  if (!Array.isArray(stored)) return NO_WORKFLOWS
  return stored.filter(isSavedComfyWorkflow).slice(-MAX_COMFYUI_WORKFLOWS)
})

const readComfyActiveId = cachedRead(STORAGE_KEYS.COMFYUI_ACTIVE_WORKFLOW, (raw) => {
  const stored = parseJson(raw)
  return typeof stored === 'string' ? stored : null
})

const readComfyOptions = cachedRead(STORAGE_KEYS.COMFYUI_OPTIONS, (raw): ComfyOptions => {
  const stored = parseJson(raw)
  const options = { ...DEFAULT_COMFYUI_OPTIONS }
  if (isRecord(stored)) {
    for (const key of Object.keys(options) as (keyof ComfyOptions)[]) {
      if (typeof stored[key] === 'boolean') options[key] = stored[key]
    }
  }
  return options
})

export const getComfyEnabled = (): boolean => readComfyEnabled()

export const setComfyEnabled = (enabled: boolean): boolean => storage.set(STORAGE_KEYS.COMFYUI_ENABLED, enabled)

const readComfySetupDone = cachedRead(STORAGE_KEYS.COMFYUI_SETUP_DONE, (raw) => parseJson(raw) === true)

/** Whether a test has ever passed in this browser (setup finished once). */
export const getComfySetupDone = (): boolean => readComfySetupDone()

export const setComfySetupDone = (done: boolean): boolean => storage.set(STORAGE_KEYS.COMFYUI_SETUP_DONE, done)

/** The normalized server address, or the default when nothing valid is stored. */
export const getComfyUrl = (): string => readComfyUrl()

/** Stores the normalized address. Returns false (storing nothing) when it is not a local ComfyUI address. */
export function setComfyUrl(url: string): boolean {
  const normalized = normalizeComfyUrl(url)
  if (!normalized) return false
  return storage.set(STORAGE_KEYS.COMFYUI_URL, normalized)
}

export const getComfyWorkflows = (): SavedComfyWorkflow[] => readComfyWorkflows()

/** The active workflow id, or null when none is set or it no longer exists. */
export function getComfyActiveWorkflowId(): string | null {
  const id = readComfyActiveId()
  return id !== null && readComfyWorkflows().some((w) => w.id === id) ? id : null
}

export const getComfyOptions = (): ComfyOptions => readComfyOptions()

export const setComfyOptions = (options: Partial<ComfyOptions>): boolean =>
  storage.set(STORAGE_KEYS.COMFYUI_OPTIONS, { ...readComfyOptions(), ...options })

/** Returns false when the id is not a saved workflow (null clears the choice). */
export function setComfyActiveWorkflow(id: string | null): boolean {
  if (id !== null && !readComfyWorkflows().some((w) => w.id === id)) return false
  return storage.set(STORAGE_KEYS.COMFYUI_ACTIVE_WORKFLOW, id)
}

/**
 * Saves a workflow, newest last. An entry with the same id, or the same
 * `bridgeId`, is replaced (and stays the active one if it was). Beyond
 * MAX_COMFYUI_WORKFLOWS the oldest entries are dropped. Returns false when the
 * browser refuses the write (quota); the saved list is then left untouched.
 */
export function saveComfyWorkflow(workflow: SavedComfyWorkflow): boolean {
  const current = readComfyWorkflows()
  const replaced = current.filter(
    (w) => w.id === workflow.id || (workflow.bridgeId !== undefined && w.bridgeId === workflow.bridgeId),
  )
  const next = [...current.filter((w) => !replaced.includes(w)), workflow].slice(-MAX_COMFYUI_WORKFLOWS)
  if (!storage.set(STORAGE_KEYS.COMFYUI_WORKFLOWS, next)) return false
  const activeId = readComfyActiveId()
  if (activeId !== null && activeId !== workflow.id && replaced.some((w) => w.id === activeId)) {
    storage.set(STORAGE_KEYS.COMFYUI_ACTIVE_WORKFLOW, workflow.id)
  }
  return true
}

export function removeComfyWorkflow(id: string): boolean {
  const wasActive = readComfyActiveId() === id
  const ok = storage.set(STORAGE_KEYS.COMFYUI_WORKFLOWS, readComfyWorkflows().filter((w) => w.id !== id))
  if (ok && wasActive) storage.set(STORAGE_KEYS.COMFYUI_ACTIVE_WORKFLOW, null)
  return ok
}

/**
 * Returns false when the workflow does not exist or the write fails. New roles
 * clear the workflow's passed test; the same roles keep it.
 */
export function updateComfyWorkflowRoles(id: string, roles: Roles): boolean {
  const current = readComfyWorkflows()
  const target = current.find((w) => w.id === id)
  if (!target) return false
  if (JSON.stringify(target.roles) === JSON.stringify(roles)) return true
  return storage.set(
    STORAGE_KEYS.COMFYUI_WORKFLOWS,
    current.map((w) => {
      if (w.id !== id) return w
      const { testedAt: _cleared, ...rest } = w
      return { ...rest, roles }
    }),
  )
}

/** Records that a test with this workflow, as saved now, finished. Returns false when it does not exist or the write fails. */
export function markComfyWorkflowTested(id: string, at: number = Date.now()): boolean {
  const current = readComfyWorkflows()
  if (!current.some((w) => w.id === id)) return false
  return storage.set(
    STORAGE_KEYS.COMFYUI_WORKFLOWS,
    current.map((w) => (w.id === id ? { ...w, testedAt: at } : w)),
  )
}

// --- Workflow versions and quick-bar overrides ---------------------------------

/** An earlier copy of a workflow, kept so an update from ComfyUI can be undone. */
export interface ComfyWorkflowVersion {
  api: SavedComfyWorkflow['api']
  ui: SavedComfyWorkflow['ui']
  roles: Roles
  bridgeHash?: string
  bridgeUpdated?: number
  /** When this copy stopped being the current one. */
  at: number
  /** What the update that replaced it changed, for the list. */
  summary: string[]
}

export const MAX_COMFYUI_VERSIONS = 5

const readComfyVersions = cachedRead(STORAGE_KEYS.COMFYUI_VERSIONS, (raw): Record<string, ComfyWorkflowVersion[]> => {
  const stored = parseJson(raw)
  if (!isRecord(stored)) return {}
  const out: Record<string, ComfyWorkflowVersion[]> = {}
  for (const [id, list] of Object.entries(stored)) {
    if (!Array.isArray(list)) continue
    const valid = list.filter(
      (v): v is ComfyWorkflowVersion =>
        isRecord(v) && isApiWorkflow(v.api) && isRoles(v.roles) && typeof v.at === 'number' && Array.isArray(v.summary),
    )
    if (valid.length) out[id] = valid.slice(0, MAX_COMFYUI_VERSIONS)
  }
  return out
})

/** Newest first. */
export const getComfyVersions = (workflowId: string): ComfyWorkflowVersion[] => readComfyVersions()[workflowId] ?? []

/**
 * Adds a version in front. The history is expendable: when the browser refuses
 * the write, older versions (of every workflow) are dropped until it fits, and
 * false comes back only when not even this one fits.
 */
export function pushComfyVersion(workflowId: string, version: ComfyWorkflowVersion): boolean {
  const all = { ...readComfyVersions() }
  all[workflowId] = [version, ...(all[workflowId] ?? [])].slice(0, MAX_COMFYUI_VERSIONS)
  for (let keep = MAX_COMFYUI_VERSIONS; keep >= 1; keep--) {
    const trimmed: Record<string, ComfyWorkflowVersion[]> = {}
    for (const [id, list] of Object.entries(all)) {
      const n = id === workflowId ? keep : Math.min(keep - 1, list.length)
      if (n > 0) trimmed[id] = list.slice(0, n)
    }
    if (storage.set(STORAGE_KEYS.COMFYUI_VERSIONS, trimmed)) return true
  }
  return false
}

/** Takes out the newest version (after restoring it). */
export function dropComfyVersion(workflowId: string, at: number): boolean {
  const all = { ...readComfyVersions() }
  const list = (all[workflowId] ?? []).filter((v) => v.at !== at)
  if (list.length) all[workflowId] = list
  else delete all[workflowId]
  return storage.set(STORAGE_KEYS.COMFYUI_VERSIONS, all)
}

/** Frees the version history, the first thing to go when a workflow update doesn't fit. */
export function clearComfyVersions(): void {
  storage.remove(STORAGE_KEYS.COMFYUI_VERSIONS)
}

/**
 * Saves a workflow that replaces an existing one. When the browser refuses
 * the write, the version history is dropped and the write tried again, since
 * the current workflow matters more than its history.
 */
export function saveComfyWorkflowMakingRoom(workflow: SavedComfyWorkflow): boolean {
  if (saveComfyWorkflow(workflow)) return true
  clearComfyVersions()
  return saveComfyWorkflow(workflow)
}

export interface ComfyOverridePreset {
  name: string
  set: OverrideSet
}

export interface ComfyWorkflowOverrides {
  current: OverrideSet
  presets: ComfyOverridePreset[]
}

export const MAX_COMFYUI_PRESETS = 12

function isOverride(value: unknown): value is Override {
  if (!isRecord(value) || typeof value.nodeId !== 'string') return false
  if (value.kind === 'input') {
    return typeof value.input === 'string' && (typeof value.value === 'number' || typeof value.value === 'string')
  }
  if (value.kind === 'lora') {
    return (
      (value.source === 'loader' || value.source === 'list') &&
      typeof value.file === 'string' &&
      (value.strength === undefined || typeof value.strength === 'number') &&
      (value.active === undefined || typeof value.active === 'boolean') &&
      isRecord(value.base)
    )
  }
  return false
}

function readOverrideSet(value: unknown): OverrideSet {
  if (!isRecord(value)) return { values: [] }
  const set: OverrideSet = { values: Array.isArray(value.values) ? value.values.filter(isOverride) : [] }
  if (typeof value.seed === 'number' && Number.isFinite(value.seed)) set.seed = value.seed
  if (typeof value.negative === 'string') set.negative = value.negative
  if (typeof value.variations === 'number' && Number.isInteger(value.variations) && value.variations > 1) set.variations = value.variations
  return set
}

const readComfyOverrides = cachedRead(STORAGE_KEYS.COMFYUI_OVERRIDES, (raw): Record<string, ComfyWorkflowOverrides> => {
  const stored = parseJson(raw)
  if (!isRecord(stored)) return {}
  const out: Record<string, ComfyWorkflowOverrides> = {}
  for (const [id, entry] of Object.entries(stored)) {
    if (!isRecord(entry)) continue
    const presets = Array.isArray(entry.presets)
      ? entry.presets
          .filter((p): p is Record<string, unknown> => isRecord(p) && typeof p.name === 'string' && p.name.trim() !== '')
          .map((p) => ({ name: String(p.name), set: readOverrideSet(p.set) }))
          .slice(0, MAX_COMFYUI_PRESETS)
      : []
    out[id] = { current: readOverrideSet(entry.current), presets }
  }
  return out
})

const NO_OVERRIDES: ComfyWorkflowOverrides = { current: { values: [] }, presets: [] }

export const getAllComfyOverrides = (): Record<string, ComfyWorkflowOverrides> => readComfyOverrides()

export const getComfyOverrides = (workflowId: string): ComfyWorkflowOverrides => readComfyOverrides()[workflowId] ?? NO_OVERRIDES

/** Replaces one workflow's overrides and presets. An empty entry is removed. */
export function setComfyOverrides(workflowId: string, entry: ComfyWorkflowOverrides): boolean {
  const all = { ...readComfyOverrides() }
  const empty =
    entry.current.values.length === 0 &&
    entry.current.seed === undefined &&
    entry.current.negative === undefined &&
    entry.current.variations === undefined &&
    entry.presets.length === 0
  if (empty) delete all[workflowId]
  else all[workflowId] = { current: entry.current, presets: entry.presets.slice(0, MAX_COMFYUI_PRESETS) }
  return storage.set(STORAGE_KEYS.COMFYUI_OVERRIDES, all)
}
