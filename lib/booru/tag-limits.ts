// Pure tag-limit logic for the booru APIs (no React/Next imports, so it unit-tests alone).

export type BooruProvider = 'danbooru' | 'aibooru' | 'rule34' | 'e621' | 'floofgens' | 'gelbooru'

/** Each booru's name as the site itself writes it, for UI text. */
export const PROVIDER_NAMES: Record<BooruProvider, string> = {
  danbooru: 'Danbooru',
  aibooru: 'Aibooru',
  rule34: 'Rule34',
  e621: 'e621',
  floofgens: 'Floofgens',
  gelbooru: 'Gelbooru',
}

// Tags per search, from each API's docs and checked with curl (over the limit => HTTP 422):
// Danbooru allows 2 for anonymous use (2 tags + order:rank already fails); Aibooru, same
// engine, 4; e621 and Floofgens 40. Gelbooru/Rule34 document no limit (60 tested fine).
export const PROVIDER_TAG_LIMITS: Record<BooruProvider, number> = {
  danbooru: 2,
  aibooru: 4,
  e621: 40,
  floofgens: 40,
  gelbooru: Infinity,
  rule34: Infinity,
}

// Metatags that don't count towards the limit (on e621 rating: is free too, despite its docs).
// order:, sort: and random: do count, one slot each, like a normal tag.
const FREE_META_TAG_PATTERNS = [
  /^tagcount:/i,
  /^rating:/i,
  /^limit:/i,
  /^status:/i,
  /^user:/i,
  /^approver:/i,
  /^id:/i,
  /^width:/i,
  /^height:/i,
  /^mpixels:/i,
  /^score:/i,
  /^favcount:/i,
  /^date:/i,
  /^source:/i,
  /^pool:/i,
  /^parent:/i,
  /^md5:/i,
  /^filetype:/i,
]

const isFreeMetaTag = (tag: string) => FREE_META_TAG_PATTERNS.some(pattern => pattern.test(tag))

const partitionTags = (tags: string[]) => ({
  free: tags.filter(isFreeMetaTag),
  counted: tags.filter(tag => !isFreeMetaTag(tag)),
})

// The app's 'rating:general' per provider. e621/Floofgens have no "general" tier and silently
// ignore it (every rating comes back), so they get rating:safe. Gelbooru/Rule34 support the
// full 4-tier vocabulary, where the legacy rating:safe matches almost nothing.
const RATING_GENERAL_OVERRIDE: Partial<Record<BooruProvider, string>> = {
  e621: 'rating:safe',
  floofgens: 'rating:safe',
}

export const mapRatingForProvider = (ratingFilter: string, provider: BooruProvider): string => {
  if (ratingFilter === 'rating:general' && RATING_GENERAL_OVERRIDE[provider]) {
    return RATING_GENERAL_OVERRIDE[provider]!
  }
  return ratingFilter
}

// tagcount:>=N support. Gelbooru/Rule34 have no tag-count metatag (tagcount:>=20 matches
// nothing). Filtering their posts client-side is deliberately not done: it would run after the
// API paginates, so pages would come back visibly short.
const TAGCOUNT_SUPPORTED_PROVIDERS = new Set<BooruProvider>(['danbooru', 'aibooru', 'e621', 'floofgens'])

export const isTagCountSupportedProvider = (provider: BooruProvider): boolean => TAGCOUNT_SUPPORTED_PROVIDERS.has(provider)

/** Random order without tag-limit or pagination trouble: only providers with no tag limit. */
export const isRandomOrderSafeProvider = (provider: BooruProvider): boolean => {
  return PROVIDER_TAG_LIMITS[provider] === Infinity
}

// Quality floor via score:>=N, which filters and is free on every provider. Score scales
// differ wildly between sites, so each tier is a per-provider number (about p50/p75/p90 of a
// random sample).
export type ScoreTier = 'off' | 'good' | 'great' | 'best'

export const SCORE_FLOOR_BY_PROVIDER: Record<BooruProvider, Record<Exclude<ScoreTier, 'off'>, number>> = {
  danbooru: { good: 8, great: 15, best: 25 },
  aibooru: { good: 7, great: 12, best: 20 },
  e621: { good: 50, great: 130, best: 300 },
  // Sampled on e6ai.net, whose posts Floofgens carries over with their ids.
  floofgens: { good: 70, great: 120, best: 175 },
  gelbooru: { good: 5, great: 18, best: 50 },
  rule34: { good: 35, great: 90, best: 180 },
}


export const getScoreFloor = (provider: BooruProvider, tier: ScoreTier): number | null => {
  if (tier === 'off') return null
  return SCORE_FLOOR_BY_PROVIDER[provider]?.[tier] ?? null
}

// A page left nearly empty by the floor (niche tag) is retried one tier lower.
const TIER_RELAX_ORDER: ScoreTier[] = ['best', 'great', 'good', 'off']

export const relaxScoreTier = (tier: ScoreTier): ScoreTier | null => {
  const index = TIER_RELAX_ORDER.indexOf(tier)
  if (index === -1 || index === TIER_RELAX_ORDER.length - 1) return null
  return TIER_RELAX_ORDER[index + 1]
}

// Swaps fromTier's score:>=N (raw or URL-encoded) for the next tier's; removes it at 'off'.
export const relaxScoreFloorInUrl = (url: string, provider: BooruProvider, fromTier: ScoreTier): string | null => {
  const fromFloor = getScoreFloor(provider, fromTier)
  if (fromFloor == null) return null

  const toTier = relaxScoreTier(fromTier)
  if (toTier == null) return null

  const toFloor = getScoreFloor(provider, toTier)
  const rawPattern = new RegExp(`score:>=${fromFloor}(?=[\\s+&]|%20|$)`, 'i')
  const encodedPattern = new RegExp(`score(?:%3A|:)(?:%3E%3D|>=|%3E=|>%3D)${fromFloor}(?=[\\s+&]|%20|$)`, 'i')

  const replacement = toFloor != null ? `score:>=${toFloor}` : ''
  const encodedReplacement = toFloor != null ? `score%3A%3E%3D${toFloor}` : ''

  if (rawPattern.test(url)) {
    return url.replace(rawPattern, replacement).replace(/\+{2,}|\s{2,}/g, ' ').trim()
  }
  if (encodedPattern.test(url)) {
    return url.replace(encodedPattern, encodedReplacement).replace(/(%20|\+){2,}/g, '%20')
  }
  return null
}

const splitRawTags = (tags: string): string[] =>
  tags
    .split(',')
    .map(tag => tag.trim())
    .filter(tag => tag.length > 0)
    .map(tag => tag.replace(/\s+/g, '_'))

// Trims the user's tags to the provider's limit. Free metatags are never trimmed; exclusions
// (-tag) count like normal tags.
export const processTagsForAPI = (tags: string, provider: BooruProvider = 'danbooru', extraTagsCount: number = 0): string => {
  if (!tags.trim()) return ''

  const { free: freeTags, counted: countedTags } = partitionTags(splitRawTags(tags))
  const limit = PROVIDER_TAG_LIMITS[provider] ?? PROVIDER_TAG_LIMITS.danbooru
  const maxCountedTags = limit === Infinity ? Infinity : Math.max(0, limit - extraTagsCount)

  const allowedCountedTags = maxCountedTags === Infinity ? countedTags : countedTags.slice(0, maxCountedTags)

  return [...allowedCountedTags, ...freeTags].join(' ')
}

// Whether the user typed more tags than the provider's limit allows.
export const hasMultipleTags = (tags: string, provider: BooruProvider = 'danbooru', extraTagsCount: number = 0): boolean => {
  if (!tags.trim()) return false

  const limit = PROVIDER_TAG_LIMITS[provider] ?? PROVIDER_TAG_LIMITS.danbooru
  if (limit === Infinity) return false

  const countedCount = partitionTags(splitRawTags(tags)).counted.length
  const maxCountedTags = Math.max(0, limit - extraTagsCount)

  return countedCount > maxCountedTags
}

// Infinity = no limit.
export const getProviderTagLimit = (provider: BooruProvider): number => PROVIDER_TAG_LIMITS[provider] ?? PROVIDER_TAG_LIMITS.danbooru

// The query tags sent to the booru: rating, tag count, score floor, order, then the user's
// tags trimmed to the limit (the order metatag takes one slot).
export const getFinalQueryTags = (userTags: string, ratingFilter: string, order: string, tagCountFilter?: string, provider: BooruProvider = 'danbooru', scoreTier: ScoreTier = 'off'): string[] =>
  getFinalQueryTagsWithMeta(userTags, ratingFilter, order, tagCountFilter, provider, scoreTier).tags
    .filter(t => !t.dropped)
    .map(t => t.value)

export interface QueryTagMeta {
  value: string
  /** true if this tag consumes one of the provider's limited tag slots */
  countsTowardsLimit: boolean
  /** true if this tag was dropped from the query because the limit was already reached */
  dropped: boolean
}

export interface FinalQueryTagsResult {
  tags: QueryTagMeta[]
  /** How many of the provider's limited slots are currently used (kept tags only) */
  slotsUsed: number
  /** The provider's fixed tag limit (Infinity = no limit) */
  slotLimit: number
  /** User-entered tags that got dropped because the limit was exceeded */
  droppedUserTags: string[]
}

// getFinalQueryTags with per-tag metadata and slot usage, for the "Active Query" panel.
export const getFinalQueryTagsWithMeta = (userTags: string, ratingFilter: string, order: string, tagCountFilter?: string, provider: BooruProvider = 'danbooru', scoreTier: ScoreTier = 'off'): FinalQueryTagsResult => {
  const tags: QueryTagMeta[] = []
  const limit = PROVIDER_TAG_LIMITS[provider] ?? PROVIDER_TAG_LIMITS.danbooru

  // Mapped here so the panel shows what is actually sent (rating:safe on e621).
  if (ratingFilter && ratingFilter !== 'all') {
    tags.push({ value: mapRatingForProvider(ratingFilter, provider), countsTowardsLimit: false, dropped: false })
  }


  if (tagCountFilter && isTagCountSupportedProvider(provider)) {
    tags.push({ value: `tagcount:>=${tagCountFilter.replace(/\D/g, '')}`, countsTowardsLimit: false, dropped: false })
  }


  const scoreFloor = getScoreFloor(provider, scoreTier)
  if (scoreFloor != null) {
    tags.push({ value: `score:>=${scoreFloor}`, countsTowardsLimit: false, dropped: false })
  }

  // Danbooru/Aibooru: order:rank / random:N. e621/Floofgens: order:rank / order:random.
  // Gelbooru/Rule34 don't recognize order:* (matches nothing): sort:score / sort:random.
  let systemOrderTagCount = 0
  const usesSortSyntax = provider === 'gelbooru' || provider === 'rule34'
  const randomTag = usesSortSyntax ? 'sort:random' : provider === 'e621' || provider === 'floofgens' ? 'order:random' : 'random:60'
  if (order === 'popular') {
    tags.push({ value: usesSortSyntax ? 'sort:score' : 'order:rank', countsTowardsLimit: true, dropped: false })
    systemOrderTagCount = 1
  } else if (order === 'random') {
    tags.push({ value: randomTag, countsTowardsLimit: true, dropped: false })
    systemOrderTagCount = 1
  }

  const { free: userFreeTags, counted: userCountedTags } = partitionTags(splitRawTags(userTags))

  const maxCountedTags = limit === Infinity ? Infinity : Math.max(0, limit - systemOrderTagCount)
  const keptCountedTags = maxCountedTags === Infinity ? userCountedTags : userCountedTags.slice(0, maxCountedTags)
  const droppedUserTags = maxCountedTags === Infinity ? [] : userCountedTags.slice(maxCountedTags)

  keptCountedTags.forEach(value => tags.push({ value, countsTowardsLimit: true, dropped: false }))
  userFreeTags.forEach(value => tags.push({ value, countsTowardsLimit: false, dropped: false }))
  droppedUserTags.forEach(value => tags.push({ value, countsTowardsLimit: true, dropped: true }))

  const slotsUsed = systemOrderTagCount + keptCountedTags.length

  return { tags, slotsUsed, slotLimit: limit, droppedUserTags }
}

export interface MisusedMetatagWarning {
  /** The exact tag the user typed, e.g. "order:score" */
  tag: string
  /** Short human-readable explanation of the problem */
  message: string
  /** Suggested fix, if any (a corrected tag string, or a UI control to use instead) */
  suggestion?: string
}

// Metatags typed by hand in the search box that are invalid, ignored or misleading on this
// provider. Only the raw user text is checked, never what the app's own controls add.
export const detectMisusedMetatags = (userTags: string, provider: BooruProvider): MisusedMetatagWarning[] => {
  if (!userTags.trim()) return []

  const warnings: MisusedMetatagWarning[] = []
  const rawTags = splitRawTags(userTags)
  const usesSortSyntax = provider === 'gelbooru' || provider === 'rule34'
  const providerLabel = PROVIDER_NAMES[provider] ?? provider

  rawTags.forEach(tag => {
    const lower = tag.toLowerCase()

    if (usesSortSyntax && /^order:/i.test(lower)) {
      const value = lower.replace(/^order:/i, '')
      warnings.push({
        tag,
        message: `${providerLabel} doesn't recognize order: — this tag will match nothing.`,
        suggestion: `sort:${value}`,
      })
    } else if (usesSortSyntax && /^random:\d+$/i.test(lower)) {
      warnings.push({
        tag,
        message: `${providerLabel} doesn't recognize random: — this tag will match nothing.`,
        suggestion: 'sort:random',
      })
    }
    else if (!usesSortSyntax && /^sort:/i.test(lower)) {
      const value = lower.replace(/^sort:/i, '')
      const suggestion = value === 'random' ? 'random:N' : `order:${value}`
      warnings.push({
        tag,
        message: `${providerLabel} doesn't recognize sort: — this tag will match nothing.`,
        suggestion,
      })
    }

    if (/^tagcount:/i.test(lower) && !isTagCountSupportedProvider(provider)) {
      warnings.push({
        tag,
        message: `${providerLabel} has no tagcount: metatag — this tag will match nothing.`,
      })
    }

    if (/^rating:general$/i.test(lower) && (provider === 'e621' || provider === 'floofgens')) {
      warnings.push({
        tag,
        message: `${providerLabel} has no "general" rating — this tag is silently ignored (matches every rating).`,
        suggestion: 'rating:safe',
      })
    }

    // Since the 4-tier ratings, rating:safe on Danbooru means "sensitive", not "general".
    if (/^rating:safe$/i.test(lower) && (provider === 'danbooru' || provider === 'aibooru')) {
      warnings.push({
        tag,
        message: `On ${providerLabel}, rating:safe means "sensitive" (mildly NSFW), not "general" (fully SFW).`,
        suggestion: 'rating:general',
      })
    }
  })

  return warnings
}
