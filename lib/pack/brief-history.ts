/** Undo history for the brief. Pure: every function returns a new history. Each past entry is the brief as it was before a change, with the change's label. */
import { addCharacter, briefTagName, emptyBrief, briefTags, readBriefTag, weightedTag, type PackBrief } from './brief'
import { normalizeTagForPack } from './pack-generator'
import type { PackPreferences } from '../storage'

export interface BriefChange { brief: PackBrief; label: string }
/** `past` is oldest first; each entry is the brief BEFORE a change, and that change's label. */
export interface BriefHistory { present: PackBrief; past: BriefChange[] }

export const HISTORY_LIMIT = 30

export function startHistory(brief: PackBrief): BriefHistory {
  return { present: brief, past: [] }
}

/** Structural equality that ignores key order and treats an undefined property as absent. */
function sameContent(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false
  if (Array.isArray(a) || Array.isArray(b)) {
    return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((item, i) => sameContent(item, b[i]))
  }
  const left = a as Record<string, unknown>
  const right = b as Record<string, unknown>
  const keys = new Set([...Object.keys(left), ...Object.keys(right)])
  for (const key of keys) {
    if (!sameContent(left[key], right[key])) return false
  }
  return true
}

/** Applies a change. When `next` has the same content as the present brief, nothing is recorded. */
export function commit(history: BriefHistory, next: PackBrief, label: string): BriefHistory {
  if (sameContent(history.present, next)) return history
  const past = [...history.past, { brief: history.present, label }]
  return { present: next, past: past.length > HISTORY_LIMIT ? past.slice(past.length - HISTORY_LIMIT) : past }
}

export function undo(history: BriefHistory): { history: BriefHistory; undone: string | null } {
  const last = history.past[history.past.length - 1]
  if (!last) return { history, undone: null }
  return { history: { present: last.brief, past: history.past.slice(0, -1) }, undone: last.label }
}

export function lastChange(history: BriefHistory): string | null {
  return history.past[history.past.length - 1]?.label ?? null
}

/** Starts a new pack's "never" list with the user's defaults, except tags the brief itself asks for (a pasted prompt carrying one wins). */
export function seedNever(brief: PackBrief, defaults: readonly string[]): PackBrief {
  const asked = new Set(briefTags(brief).map(normalizeTagForPack))
  // What the start already keeps out (a search's "-tag") stays, before the defaults.
  const never: string[] = []
  for (const tag of brief.never) {
    const name = briefTagName(tag)
    if (name && !never.includes(name)) never.push(name)
  }
  for (const tag of defaults) {
    const name = briefTagName(tag)
    if (name && !asked.has(name) && !never.includes(name)) never.push(name)
  }
  return { ...brief, never }
}

/** The brief of a pack started from character names, as they are (the taxonomy may not know them yet): normalized, deduped, up to the cast limit. With no usable name, the unnamed character stays. */
export function briefFromCharacters(names: readonly string[]): PackBrief {
  return names.reduce(addCharacter, emptyBrief())
}

/** Brief rows a user can give defaults: what every new pack starts with. Adding a row is declaring it here. */
export const DEFAULT_ROWS = {
  never: { key: 'neverDefaults', tagsOf: (brief: PackBrief) => brief.never },
  // With the weight the brief gives each tag, as it was typed: a new pack starts with it.
  style: { key: 'styleDefaults', tagsOf: (brief: PackBrief) => brief.literal.map((t) => weightedTag(brief, t)) },
} as const satisfies Record<string, { key: keyof PackPreferences; tagsOf: (brief: PackBrief) => readonly string[] }>
export type DefaultRow = keyof typeof DEFAULT_ROWS

export const rowDefaults = (prefs: PackPreferences, row: DefaultRow): string[] => [...(prefs[DEFAULT_ROWS[row].key] ?? [])]

export function withRowDefaults(prefs: PackPreferences, row: DefaultRow, tags: readonly string[]): PackPreferences {
  return { ...prefs, [DEFAULT_ROWS[row].key]: [...tags] }
}

export function withoutRowDefault(prefs: PackPreferences, row: DefaultRow, tag: string): PackPreferences {
  const name = briefTagName(tag)
  return withRowDefaults(prefs, row, rowDefaults(prefs, row).filter((t) => briefTagName(t) !== name))
}

export function rowMatchesDefaults(brief: PackBrief, prefs: PackPreferences, row: DefaultRow): boolean {
  // The tag and its weight: "(masterpiece:1.2)" is not the same default as "masterpiece".
  const one = (tag: string) => {
    const { name, weight } = readBriefTag(tag)
    return weight === undefined || weight === 1 ? name : `${name}:${weight}`
  }
  const key = (tags: readonly string[]) => Array.from(new Set(tags.map(one))).sort().join('|')
  return key(DEFAULT_ROWS[row].tagsOf(brief)) === key(rowDefaults(prefs, row))
}

/** Starts the Style row with the user's defaults, as typed, after what the start brought; defaults the start already has or keeps out (Never) are skipped: the start wins. */
export function seedStyle(brief: PackBrief, defaults: readonly string[]): PackBrief {
  const asked = new Set([...briefTags(brief), ...brief.never].map(normalizeTagForPack))
  const literal = [...brief.literal]
  const weights = { ...(brief.weights ?? {}) }
  for (const tag of defaults) {
    // A default saved with a weight ("(masterpiece:1.2)") starts the pack with that weight.
    const { name, typed, weight } = readBriefTag(tag)
    if (name && !asked.has(name)) {
      literal.push(typed)
      asked.add(name)
      if (weight !== undefined && weight !== 1) weights[name] = weight
    }
  }
  if (literal.length === brief.literal.length) return brief
  return Object.keys(weights).length > 0 ? { ...brief, literal, weights } : { ...brief, literal }
}

export function seedDefaults(brief: PackBrief, prefs: PackPreferences): PackBrief {
  return seedStyle(seedNever(brief, prefs.neverDefaults), prefs.styleDefaults ?? [])
}
