/** Pure preset table for Pack Mode's "Variety" slider: each level maps to axis parameters the engine understands (`axisTagModes`, `axisMinCounts`, exploration temperature). */
import type { TagCategory } from '../tag-classifier'
import type { AxisTagMode } from './pack-generator'

export type VarietyLevel = 1 | 2 | 3 | 4 | 5
export type VarietySetting = VarietyLevel | 'custom'

export const DEFAULT_VARIETY_LEVEL: VarietyLevel = 3

export const VARIETY_LABELS: Record<VarietyLevel, string> = {
  1: 'Faithful',
  2: 'Coherent',
  3: 'Balanced',
  4: 'Varied',
  5: 'Chaotic',
}

interface VarietyPresetResult {
  axisTagModes: Partial<Record<TagCategory, AxisTagMode>>
  axisMinCounts: Partial<Record<TagCategory, number>>
  temperature: number
}

/** Categories bundled at the "Balanced" level; every other active axis goes individual. */
const BALANCED_BUNDLE_CATEGORIES: ReadonlySet<TagCategory> = new Set(['clothing', 'equipment'])

/** Axis modes/min-counts/temperature for a Variety level over the active (unlocked) axes; `axisMaxPerPrompt` is the ceiling `regenerate` clamps against. */
export function varietyPreset(
  level: VarietyLevel,
  activeAxes: readonly TagCategory[],
  axisMaxPerPrompt: Partial<Record<TagCategory, number>>
): VarietyPresetResult {
  const axisTagModes: Partial<Record<TagCategory, AxisTagMode>> = {}
  const axisMinCounts: Partial<Record<TagCategory, number>> = {}

  const clampIndividual = (cat: TagCategory, desired: number): number => {
    const max = axisMaxPerPrompt[cat]
    const clamped = max != null ? Math.min(desired, max) : desired
    return Math.max(1, clamped)
  }

  for (const cat of activeAxes) {
    switch (level) {
      case 1:
        axisTagModes[cat] = 'bundle'
        axisMinCounts[cat] = 1
        break
      case 2:
        axisTagModes[cat] = 'bundle'
        axisMinCounts[cat] = 1
        break
      case 3: {
        const bundle = BALANCED_BUNDLE_CATEGORIES.has(cat)
        axisTagModes[cat] = bundle ? 'bundle' : 'individual'
        axisMinCounts[cat] = bundle ? 1 : clampIndividual(cat, 2)
        break
      }
      case 4:
        axisTagModes[cat] = 'individual'
        axisMinCounts[cat] = clampIndividual(cat, 3)
        break
      case 5:
        axisTagModes[cat] = 'individual'
        axisMinCounts[cat] = axisMaxPerPrompt[cat] ?? 1
        break
    }
  }

  const temperature = { 1: 0.7, 2: 1.0, 3: 1.0, 4: 1.3, 5: 2.0 }[level]

  return { axisTagModes, axisMinCounts, temperature }
}

function sameCategoryRecord<T>(a: Partial<Record<TagCategory, T>>, b: Partial<Record<TagCategory, T>>): boolean {
  const keys = Object.keys(a) as TagCategory[]
  return keys.length === Object.keys(b).length && keys.every((key) => a[key] === b[key])
}

/**
 * A preset's per-category counts, except categories switched Off (0) stay Off. Returns `current` itself when nothing changes:
 * the preset is re-applied from an effect that depends on these counts, so a new object every time would never settle.
 */
export function presetCounts(
  current: Partial<Record<TagCategory, number>>,
  preset: Partial<Record<TagCategory, number>>
): Partial<Record<TagCategory, number>> {
  const next = { ...preset }
  ;(Object.keys(current) as TagCategory[]).forEach((cat) => {
    if (current[cat] === 0) next[cat] = 0
  })
  return sameCategoryRecord(current, next) ? current : next
}

export function presetModes(
  current: Partial<Record<TagCategory, AxisTagMode>>,
  preset: Partial<Record<TagCategory, AxisTagMode>>
): Partial<Record<TagCategory, AxisTagMode>> {
  return sameCategoryRecord(current, preset) ? current : preset
}
