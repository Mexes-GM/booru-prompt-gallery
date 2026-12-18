/**
 * Hints the scene model gives while the brief is filled in (hooks/use-scene-model-hints.ts):
 * tags to add per row, scene ideas for an empty brief, and request tags that don't fit the rest.
 * Pure: the model's answers come in, the brief's spelling (spaces) goes out.
 */
import { briefRole, briefTagName, isAmbienceTag, routeTag, type RequestRole } from '../pack/brief'
import type { Permanence } from '../pack/scene/permanence'
import type { ScoredTag } from './sampler'

/** The brief's rows that get suggestions. */
export type HintRow = 'doing' | 'where' | 'also'
export const HINT_ROWS: readonly HintRow[] = ['doing', 'where', 'also']

/** Where the brief puts a tag (null: not a request row: look, people, style…), and whether it is an ambience (time, weather, light). */
export interface HintClass {
  row: RequestRole | null
  ambience?: boolean
  /** A place to set a scene in (the taxonomy's scenery:setting: "beach", "library"), not a prop like "flower". Ideas use only these. */
  place?: boolean
}
export type HintClassifier = (tag: string) => HintClass

/** Suggestions shown under each row. */
export const HINTS_PER_ROW = 5
/** Scene ideas on one page of the ideas card. */
export const IDEAS_PER_PAGE = 4

/**
 * A request tag scoring below this ln P(tag | the rest) is marked as rarely seen with the rest.
 * Measured offline on the real model with 150 real posts: at −9.5 about 3% of a post's own tags
 * would be marked; real clashes scored −9.9 to −13.1 (beach scene + snow −10, classroom + ocean −9.9,
 * kitchen + umbrella −11.3, library sitting + running −13.1, underwater + desk −11.8); fitting tags −4 to −7.
 */
export const UNUSUAL_TAG_LOG_PROB = -9.5

const key = (tag: string) => tag.trim().toLowerCase().replace(/_/g, ' ')

/** The model's suggestions (most likely first) split by the row the brief puts them in, at most `perRow` each, leaving out `skip` (tags already in the brief, Never, Style). */
export function hintsByRow(
  suggested: readonly string[],
  classify: HintClassifier,
  skip: Iterable<string>,
  perRow = HINTS_PER_ROW
): Record<HintRow, string[]> {
  const skipped = new Set(Array.from(skip, key))
  const out: Record<HintRow, string[]> = { doing: [], where: [], also: [] }
  for (const raw of suggested) {
    const tag = key(raw)
    if (!tag || skipped.has(tag)) continue
    const { row } = classify(tag)
    if (row !== 'doing' && row !== 'where' && row !== 'also') continue
    if (out[row].length >= perRow) continue
    out[row].push(tag)
    skipped.add(tag)
  }
  return out
}

/** Activities (Doing) and places (Where, not an ambience) among the suggestions, most likely first. */
/** Not a place to set a scene in: a plain backdrop, or just "inside" / "outside". */
const NOT_A_PLACE = /(^|\s)background$|^(indoors|outdoors|border|letterboxed)$/
/** A body part's position ("clenched hand", "hand on own hip"), a gaze ("looking back") or a grip with nothing in it: not something the character is doing. */
const GESTURE = /(^|\s)(hands?|arms?|fingers?|fists?|legs?|knees?|hips?|feet|foot|thumbs?|elbows?|head|tongue)(\s|$)|^looking\b|^(holding|carrying|wielding|grabbing)$/
/** How the body rests: fine in a prompt, weak as the idea of a scene. */
const POSTURE = /^(standing|sitting|kneeling|lying|squatting|leaning( forward| back)?|on (back|stomach|side)|seiza|contrapposto)$/
/** An activity: a word ending in -ing that isn't a posture ("reading", "cooking", "fighting stance"). */
const isActivity = (tag: string) => !POSTURE.test(tag) && /\w{3,}ing\b/.test(tag)

/**
 * The activities and places worth an idea, in the model's order: activities first ("reading"), then other
 * Doing tags, postures last; gestures of one body part and plain backdrops never.
 */
export function ideaCandidates(suggested: readonly string[], classify: HintClassifier, skip: Iterable<string> = []): { doing: string[]; places: string[] } {
  const skipped = new Set(Array.from(skip, key))
  const doing: string[] = []
  const places: string[] = []
  for (const raw of suggested) {
    const tag = key(raw)
    if (!tag || skipped.has(tag)) continue
    skipped.add(tag)
    const { row, ambience, place } = classify(tag)
    if (row === 'doing' && !GESTURE.test(tag)) doing.push(tag)
    else if (row === 'where' && !ambience && place !== false && !NOT_A_PLACE.test(tag)) places.push(tag)
  }
  const rank = (tag: string) => (isActivity(tag) ? 0 : POSTURE.test(tag) ? 2 : 1)
  return { doing: doing.map((tag, i) => ({ tag, i })).sort((a, b) => rank(a.tag) - rank(b.tag) || a.i - b.i).map((x) => x.tag), places }
}

export interface SceneIdea {
  doing: string
  where: string
}

/**
 * Scene ideas, `perPage` to a page: each activity in order with the first place that suits it
 * (`placesFor`, most likely first, then `fallback`). No tag twice on a page; a place already used on
 * an earlier page waits until the unused ones run out. An activity with no place left is skipped.
 */
export function pairIdeas(
  doing: readonly string[],
  placesFor: (doing: string) => readonly string[],
  fallback: readonly string[],
  perPage = IDEAS_PER_PAGE
): SceneIdea[][] {
  const pages: SceneIdea[][] = []
  const usedPlaces = new Set<string>()
  const usedDoing = new Set<string>()
  let page: SceneIdea[] = []
  let onPage = new Set<string>()
  for (const raw of doing) {
    const act = key(raw)
    if (!act || usedDoing.has(act) || onPage.has(act)) continue
    const options = [...placesFor(act), ...fallback].map(key).filter((p) => p && p !== act && !onPage.has(p))
    const place = options.find((p) => !usedPlaces.has(p)) ?? options[0]
    if (!place) continue
    usedDoing.add(act)
    usedPlaces.add(place)
    page.push({ doing: act, where: place })
    onPage.add(act).add(place)
    if (page.length === perPage) {
      pages.push(page)
      page = []
      onPage = new Set()
    }
  }
  // A short last page only when it is the only one.
  if (page.length > 0 && pages.length === 0) pages.push(page)
  return pages
}

/** The `candidates` (request tags) whose score is below the threshold; unknown and implied tags (null) never are. */
export function unusualTags(scores: readonly ScoredTag[], candidates: Iterable<string>, threshold = UNUSUAL_TAG_LOG_PROB): string[] {
  const wanted = new Set(Array.from(candidates, key))
  const out: string[] = []
  for (const { tag, logProb } of scores) {
    if (logProb === null || logProb >= threshold) continue
    const k = key(tag)
    if (wanted.has(k) && !out.includes(k)) out.push(k)
  }
  return out
}

/** The brief's own classifier (routeTag, as typing a tag does): its request row, and whether a Where tag is an ambience. */
export function briefHintClassifier(overrides: Record<string, string>, permanence?: (tag: string) => Permanence): HintClassifier {
  return (tag) => {
    const route = routeTag(tag, overrides, permanence)
    if (route.kind !== 'request') return { row: null }
    if (route.role !== 'where') return { row: route.role }
    const slot = briefRole(briefTagName(tag), overrides, permanence).slot
    return { row: 'where', ambience: isAmbienceTag(tag, overrides, permanence), place: slot === 'scenery:setting' }
  }
}
