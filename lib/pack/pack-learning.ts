/**
 * Pure local learning core for Pack Mode: no React, DOM or storage access, so it is unit-testable.
 * hooks/use-pack-learning.ts owns persistence. The model stays in one user's browser and is never sent or merged anywhere.
 * Signal: which generated prompt was copied. `picks` counts copies, `shows` counts appearances in a batch; p_hat = picks / shows.
 */
import type { TagCategory } from "../tag-classifier"

/** Decaying pick/show counters for one (context, category, value) triple. */
export interface TagStat {
  picks: number
  shows: number
  /** ms; origin of the decay clock. */
  updatedAt: number
}

export interface PackLearningModel {
  version: 1
  /** contextKey -> "category:value" -> stat. */
  contexts: Record<string, Record<string, TagStat>>
}

export type PackFeedbackKind =
  | "prompts_shown"
  | "prompt_copied"
  | "value_removed"
  | "value_added"

export interface PackFeedbackEvent {
  kind: PackFeedbackKind
  /** Context keys, most specific first. The event is applied to every level so provider/global buckets accumulate data. A single string is accepted too. */
  contextKey: string | string[]
  values: Array<{ category: TagCategory; value: string }>
}

/** Safe fallback for a missing, corrupted or version-mismatched stored model. */
export function createEmptyModel(): PackLearningModel {
  return { version: 1, contexts: {} }
}

/** Composite key for one (category, value) pair within a context bucket. */
function statKey(category: TagCategory, value: string): string {
  return `${category}:${value}`
}

/** Decay half-life (~3 weeks), applied lazily on read. */
export const HALF_LIFE_MS = 21 * 24 * 60 * 60 * 1000

/** Guards against a backwards clock by treating negative elapsed time as 0. */
function decay(raw: number, updatedAt: number, now: number): number {
  const elapsed = Math.max(0, now - updatedAt)
  return raw * Math.pow(0.5, elapsed / HALF_LIFE_MS)
}

function decayedStat(stat: TagStat | undefined, now: number): { picks: number; shows: number } {
  if (!stat) return { picks: 0, shows: 0 }
  return { picks: decay(stat.picks, stat.updatedAt, now), shows: decay(stat.shows, stat.updatedAt, now) }
}

/** Extra weight on picks and shows for a manually added value. */
export const ADD_BONUS = 2
/** Extra `shows` (no picks) on removal: a moderate penalty, since removal can just mean "too many chips". */
export const REMOVE_PENALTY = 5

/** Applies one event to every context bucket in `event.contextKey`, decaying touched stats to `now` first. Returns a new model. */
export function applyFeedback(
  model: PackLearningModel,
  event: PackFeedbackEvent,
  now: number = Date.now()
): PackLearningModel {
  if (event.values.length === 0) return model

  const contextKeys = Array.isArray(event.contextKey) ? event.contextKey : [event.contextKey]
  if (contextKeys.length === 0) return model

  let contexts = model.contexts
  for (const contextKey of contextKeys) {
    const bucket = { ...(contexts[contextKey] ?? {}) }

    for (const { category, value } of event.values) {
      const key = statKey(category, value)
      const current = decayedStat(bucket[key], now)
      let { picks, shows } = current

      switch (event.kind) {
        case "prompts_shown":
          shows += 1
          break
        case "prompt_copied":
          picks += 1
          // prompts_shown already counted the show for this batch.
          break
        case "value_removed":
          shows += REMOVE_PENALTY
          break
        case "value_added":
          picks += ADD_BONUS
          shows += ADD_BONUS
          break
      }

      bucket[key] = { picks, shows, updatedAt: now }
    }

    contexts = { ...contexts, [contextKey]: bucket }
  }

  return { ...model, contexts }
}

/** Most general, always-present context level. */
export const GLOBAL_CONTEXT_KEY = "global"

/** Context keys, most specific first, ending in GLOBAL_CONTEXT_KEY. Each character tag gets its own level above the shared provider level. */
export function contextKeysFor(provider: string, characterTags: string[]): string[] {
  const keys: string[] = []
  for (const tag of characterTags) {
    if (tag) keys.push(`${provider}:${tag}`)
  }
  keys.push(provider)
  keys.push(GLOBAL_CONTEXT_KEY)
  return keys
}

/** Pseudo-observation count pulling sparse contexts toward their parent. */
const SHRINKAGE_M = 8
const NEUTRAL_PRIOR = 0.5

/**
 * Empirical-Bayes estimate of p_hat: p_hat(level) = (picks + m * p_hat(parent)) / (shows + m).
 * Also returns the decayed `shows` of the most specific level, which scales how much the learned signal counts.
 */
function shrunkPHat(
  model: PackLearningModel,
  contextKeys: string[],
  category: TagCategory,
  value: string,
  now: number
): { pHat: number; specificShows: number } {
  const key = statKey(category, value)
  // General to specific, so each level shrinks toward its parent.
  let pHat = NEUTRAL_PRIOR
  let specificShows = 0
  for (let i = contextKeys.length - 1; i >= 0; i--) {
    const { picks, shows } = decayedStat(model.contexts[contextKeys[i]]?.[key], now)
    pHat = (picks + SHRINKAGE_M * pHat) / (shows + SHRINKAGE_M)
    if (i === 0) specificShows = shows
  }
  return { pHat, specificShows }
}

/** Floor under the learned term: it can shrink a value's weight, never zero it. */
const DEFAULT_LEARNED_FLOOR = 0.05
const DEFAULT_FREQUENCY_EXPONENT = 1
const DEFAULT_LEARNED_EXPONENT = 1
/** Share of probability mass spread uniformly over the pool; the defense against diversity collapse. Not configurable on purpose. */
const EPSILON = 0.15

interface BuildSamplingWeightsOptions {
  /** w^(1/T) on the combined weight before the EPSILON floor: 1 = as-is, >1 flattens, <1 sharpens. */
  temperature?: number
  learnedFloor?: number
  learnedExponent?: number
  frequencyExponent?: number
}

/**
 * Per-value sampling weight (booru frequency x learned p_hat) for one axis category, aligned with `values`,
 * normalized to sum 1 with the EPSILON floor applied. `contextKeys` is `contextKeysFor(...)`.
 */
export function buildSamplingWeights(
  model: PackLearningModel,
  contextKeys: string[],
  category: TagCategory,
  values: Array<{ value: string; count: number }>,
  opts: BuildSamplingWeightsOptions = {},
  now: number = Date.now()
): number[] {
  if (values.length === 0) return []

  const {
    temperature = 1,
    learnedFloor = DEFAULT_LEARNED_FLOOR,
    learnedExponent = DEFAULT_LEARNED_EXPONENT,
    frequencyExponent = DEFAULT_FREQUENCY_EXPONENT,
  } = opts

  const maxCount = Math.max(1, ...values.map((v) => v.count))

  const raw = values.map(({ value, count }) => {
    // Normalize frequency to (0, 1] so raw counts don't dwarf p_hat.
    const freqNorm = Math.max(count, 1) / maxCount
    const { pHat } = shrunkPHat(model, contextKeys, category, value, now)
    const learnedTerm = Math.max(pHat, learnedFloor)
    return Math.pow(freqNorm, frequencyExponent) * Math.pow(learnedTerm, learnedExponent)
  })

  // w^(1/T), guarding non-finite or non-positive weights like pack-generator's applyTemperature.
  const safeTemperature = Number.isFinite(temperature) && temperature > 0 ? temperature : 1
  const exponent = safeTemperature === 1 ? 1 : 1 / safeTemperature
  const tempered = raw.map((w) => {
    const safe = Number.isFinite(w) && w > 0 ? w : 1e-9
    return exponent === 1 ? safe : Math.pow(safe, exponent)
  })

  const total = tempered.reduce((sum, w) => sum + w, 0)
  const n = values.length
  if (total <= 0) return values.map(() => 1 / n)

  // EPSILON floor: no value can reach probability zero.
  return tempered.map((w) => (1 - EPSILON) * (w / total) + EPSILON * (1 / n))
}

interface PruneModelOptions {
  maxEntriesPerContext?: number
  maxContexts?: number
  /** Serialized-size ceiling in bytes. Count caps alone can reach several MB and exceed the shared localStorage quota; entries are then dropped globally, lowest decayed shows first. */
  maxBytes?: number
}

/** Default byte budget for the persisted model, leaving headroom in the shared localStorage quota. */
const MAX_MODEL_BYTES = 500_000

/** Trims to budget: lowest decayed `shows` dropped first (ties: oldest), smallest contexts first. GLOBAL_CONTEXT_KEY is never dropped since other contexts shrink toward it. */
export function pruneModel(
  model: PackLearningModel,
  opts: PruneModelOptions = {},
  now: number = Date.now()
): PackLearningModel {
  const { maxEntriesPerContext = 2000, maxContexts = 50, maxBytes = MAX_MODEL_BYTES } = opts

  let contextKeys = Object.keys(model.contexts)
  if (contextKeys.length > maxContexts) {
    const totalShows = (key: string) =>
      Object.values(model.contexts[key]).reduce((sum, stat) => sum + decay(stat.shows, stat.updatedAt, now), 0)
    const sorted = contextKeys
      .filter((k) => k !== GLOBAL_CONTEXT_KEY)
      .sort((a, b) => totalShows(b) - totalShows(a))
    const kept = new Set([GLOBAL_CONTEXT_KEY, ...sorted.slice(0, Math.max(0, maxContexts - 1))])
    contextKeys = contextKeys.filter((k) => kept.has(k))
  }

  const contexts: Record<string, Record<string, TagStat>> = {}
  for (const key of contextKeys) {
    const bucket = model.contexts[key]
    const entries = Object.entries(bucket)
    if (entries.length <= maxEntriesPerContext) {
      contexts[key] = bucket
      continue
    }
    const ranked = entries
      .map(([statKey, stat]) => ({ statKey, stat, decayedShows: decay(stat.shows, stat.updatedAt, now) }))
      .sort((a, b) => {
        const diff = b.decayedShows - a.decayedShows
        if (diff !== 0) return diff
        return b.stat.updatedAt - a.stat.updatedAt
      })
      .slice(0, maxEntriesPerContext)
    contexts[key] = Object.fromEntries(ranked.map((r) => [r.statKey, r.stat]))
  }

  let result: PackLearningModel = { ...model, contexts }

  // Byte-budget pass. Only the global bucket itself is protected, not its entries.
  if (JSON.stringify(result).length > maxBytes) {
    const allEntries: Array<{ contextKey: string; statKey: string; stat: TagStat; decayedShows: number }> = []
    for (const [contextKey, bucket] of Object.entries(result.contexts)) {
      for (const [statKey, stat] of Object.entries(bucket)) {
        allEntries.push({ contextKey, statKey, stat, decayedShows: decay(stat.shows, stat.updatedAt, now) })
      }
    }
    allEntries.sort((a, b) => {
      const diff = a.decayedShows - b.decayedShows
      if (diff !== 0) return diff
      return a.stat.updatedAt - b.stat.updatedAt
    })

    const trimmedContexts: Record<string, Record<string, TagStat>> = {}
    for (const contextKey of Object.keys(result.contexts)) trimmedContexts[contextKey] = {}
    for (const entry of allEntries) {
      trimmedContexts[entry.contextKey][entry.statKey] = entry.stat
    }

    // allEntries is sorted ascending, so index 0 is the next to drop.
    let dropIndex = 0
    let candidate: PackLearningModel = { ...result, contexts: trimmedContexts }
    while (JSON.stringify(candidate).length > maxBytes && dropIndex < allEntries.length) {
      const { contextKey, statKey } = allEntries[dropIndex]
      delete candidate.contexts[contextKey][statKey]
      dropIndex++
      candidate = { ...candidate, contexts: { ...candidate.contexts } }
    }
    result = candidate
  }

  return result
}
