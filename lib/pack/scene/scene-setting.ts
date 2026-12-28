/**
 * Detailed settings for Scenes prompts: a place, a time of day, light and mood from the "Detailed Random" presets
 * (public/detailed-backgrounds.json), matched to each scene. A scene with a plain background or none gets a whole
 * setting; a scene with a place of its own keeps it and gets the light and mood of a setting of the same kind.
 * The presets' objects ("laundry basket", "pencil case on desk") never come along: too small for the picture.
 */
import { deriveBackgroundContext, selectDetailedPreset, type BackgroundContext } from '../../background-context'
import { exposureOf, locationHintsFrom, locationIdOf, normalizeTagLocal, type Exposure, type LocationId } from '../../background-locations'
import { isPlainBackgroundTag, isSceneTag } from '../background-coherence'

/** A preset split by role. `place` is the indoors/outdoors tag and the location ("indoors, bedroom"). */
export interface SettingParts {
  location: LocationId | null
  place: string[]
  time: string | null
  light: string[]
  mood: string[]
}

const TIMES = new Set(['day', 'night', 'dusk', 'dawn', 'sunset', 'sunrise', 'twilight', 'evening', 'morning', 'midnight', 'noon', 'afternoon'])
const LIGHT_RE = /\b(light|lights|lighting|lit|glow|glowing|illumination|sunlight|moonlight|backlighting|shadows?|sunrise|sunset|twilight|torchlight|candlelight|neon)\b/
const MOOD_RE = /\b(palette|colors|atmosphere|ambience|mist|misty|fog|foggy|haze|hazy|rain|raining|snow|snowing|clouds|cloudy|sky|breeze|particles|depth of field|bokeh|steam)\b/
/** Light that names a time of day: wrong next to a scene that says another. */
const DAYLIGHT_RE = /\b(sun|sunlight|sunrise|sunset|daylight|dawn|dusk|twilight|moon|moonlight|night)\b/
/** Objects that carry a light or a mood word ("makeup mirror with lights", "neon shop signs", "snow-covered rooftops"). */
const OBJECT_RE = /\b(mirror|vanity|signs?|traffic|control|puddles?|rooftops?|ground|peaks|counter|markings|strips?|fixtures?|mural|water|palette open)\b/
/** Light and mood are short tags; a longer phrase is one of the preset's described objects. */
const MAX_WORDS = 3
const isObject = (tag: string) => tag.split(' ').length > MAX_WORDS || OBJECT_RE.test(tag)
const NIGHT_TIMES = new Set(['night', 'midnight'])
const DAY_TIMES = new Set(['day', 'noon', 'afternoon', 'morning'])
const SUN_RE = /\b(sun|sunlight|sunrise|sunset|daylight|golden hour)\b/
const MOON_RE = /\b(moon|moonlight|night)\b/
/** Mood that fits any place: depth of field and a colour palette (no sky, no weather). */
const isNeutralMood = (tag: string) => tag === 'depth of field' || /palette|colors/.test(tag)
const MAX_LIGHT = 2
const MAX_MOOD = 2

export function settingParts(preset: readonly string[]): SettingParts {
  const tags = preset.map(normalizeTagLocal)
  const location = locationIdOf(tags)
  const place = location ? tags.slice(0, 2) : []
  let time: string | null = null
  const light: string[] = []
  const mood: string[] = []
  for (const tag of tags.slice(place.length)) {
    if (!time && TIMES.has(tag)) time = tag
    else if (isObject(tag)) continue
    else if (LIGHT_RE.test(tag)) light.push(tag)
    else if (MOOD_RE.test(tag)) mood.push(tag)
    // Anything else is one of the preset's objects: left out.
  }
  // Depth of field and a palette say most; weather after them.
  const moodOrder = (tag: string) => (tag === 'depth of field' ? 0 : /palette|colors/.test(tag) ? 1 : 2)
  // Some presets contradict themselves ("night" with "dappled sunlight"): light against the preset's own time goes.
  const against = time && NIGHT_TIMES.has(time) ? SUN_RE : time && DAY_TIMES.has(time) ? MOON_RE : null
  const fitting = against ? light.filter((tag) => !against.test(tag)) : light
  return {
    location,
    place,
    time,
    light: fitting.slice(0, MAX_LIGHT),
    mood: [...mood].sort((a, b) => moodOrder(a) - moodOrder(b)).slice(0, MAX_MOOD),
  }
}

const partsMemo = new WeakMap<readonly (readonly string[])[], readonly SettingParts[]>()

/** settingParts of every preset, read once per list: the same one serves every prompt. */
function partsOf(presets: readonly (readonly string[])[]): readonly SettingParts[] {
  let parts = partsMemo.get(presets)
  if (!parts) partsMemo.set(presets, (parts = presets.map(settingParts)))
  return parts
}

/** How a pack spreads its settings: no preset more than twice, no location more than three times. */
export class SettingRotation {
  private presets = new Map<number, number>()
  private locations = new Map<string, number>()
  static readonly MAX_PER_PRESET = 2
  static readonly MAX_PER_LOCATION = 3

  allows(index: number, location: LocationId | null): boolean {
    if ((this.presets.get(index) ?? 0) >= SettingRotation.MAX_PER_PRESET) return false
    return !location || (this.locations.get(location) ?? 0) < SettingRotation.MAX_PER_LOCATION
  }

  use(index: number, location: LocationId | null): void {
    this.presets.set(index, (this.presets.get(index) ?? 0) + 1)
    if (location) this.locations.set(location, (this.locations.get(location) ?? 0) + 1)
  }
}

export interface SceneSettingInput {
  /** The prompt's tags so far (identity and scene), pack-normalized. */
  tags: readonly string[]
  /** The place unit of the scene as composed. */
  place: readonly string[]
  /** The scene's rating ('g' | 's' | 'q' | 'e'). */
  rating: string
  /** The place was asked for (Where, a picked scene): keep it, add only light and mood. */
  placeImposed: boolean
  /** tag -> "category:subcategory": recognises the scene's own place ("bar (place)"). */
  overrides?: Record<string, string>
}

const TRIES = 8
const ADULT_LOCATIONS = new Set(['indoors/love hotel room'])
const EXPOSURE_RANK: Record<Exposure, number> = { private: 0, semi: 1, public: 2 }
/** The most exposed place a scene may get: an act only a private one, nudity a secluded one (no park, no street). */
const MAX_EXPOSURE: Record<BackgroundContext['explicitness'], number> = { act: 0, nudity: 1, none: 2 }

/**
 * The tags a scene's prompt gets: a whole setting when its place is plain or missing, else light and mood for its
 * own place. `replacePlace` says the scene's place goes. Empty when no preset fits. Consumes `rng` a bounded number
 * of times and never touches a caller's other random draws.
 */
export function sceneSetting(
  presets: readonly (readonly string[])[],
  input: SceneSettingInput,
  rng: () => number,
  rotation: SettingRotation,
): { tags: string[]; replacePlace: boolean; preset: number | null } {
  const none = { tags: [], replacePlace: false, preset: null }
  if (presets.length === 0) return none
  const parts = partsOf(presets)
  const ownPlace = input.place.filter((tag) => !isPlainBackgroundTag(tag))
  // "indoors" or "outdoors" alone is not a place: such a scene gets a whole setting on its side.
  const hasPlace = input.placeImposed || ownPlace.some((tag) => tag !== 'indoors' && tag !== 'outdoors' && isSceneTag(tag, input.overrides))
  const tags = input.tags.map(normalizeTagLocal)
  const sceneTime = tags.find((tag) => TIMES.has(tag)) ?? null

  // What the scene shows decides; of the rating only explicit counts (a questionable swimsuit scene can be at a beach).
  const context: BackgroundContext = deriveBackgroundContext({ tags: [...tags, ...input.place], rating: input.rating === 'e' ? 'explicit' : undefined })
  // With a place of its own, the setting comes from presets of that place (or of the same indoors / outdoors).
  // Places only an adult scene goes to.
  let neutralOnly = false
  let pool = presets.map((_, i) => i).filter((i) => context.explicitness !== 'none' || !ADULT_LOCATIONS.has(parts[i].location ?? ''))
  if (hasPlace) {
    const hints = new Set(locationHintsFrom([...tags, ...input.place]))
    const side = tags.includes('outdoors') ? 'outdoors' : tags.includes('indoors') ? 'indoors' : null
    const same = pool.filter((i) => parts[i].location && hints.has(parts[i].location!))
    const sameSide = side ? pool.filter((i) => parts[i].location?.startsWith(`${side}/`)) : []
    // A place no preset knows, on no known side: only what fits anywhere (depth of field, a palette), no light.
    if (same.length === 0 && sameSide.length === 0) neutralOnly = true
    pool = same.length > 0 ? same : sameSide.length > 0 ? sameSide : pool
  } else {
    const side = tags.includes('outdoors') ? 'outdoors' : tags.includes('indoors') ? 'indoors' : null
    const sameSide = side ? pool.filter((i) => parts[i].location?.startsWith(`${side}/`)) : []
    if (sameSide.length > 0) pool = sameSide
  }
  // A new place fits what the scene shows: nothing public for nudity, nothing but private rooms for an act.
  if (!hasPlace) {
    const fits = pool.filter((i) => EXPOSURE_RANK[exposureOf(parts[i].location)] <= MAX_EXPOSURE[context.explicitness])
    if (fits.length > 0) pool = fits
  }
  // A scene that names its time of day keeps it: presets of that time first.
  if (sceneTime) {
    const timed = pool.filter((i) => parts[i].time === sceneTime)
    if (timed.length > 0) pool = timed
  }

  let chosen: number | null = null
  for (let attempt = 0; attempt < TRIES && chosen === null; attempt++) {
    const candidates = pool.filter((i) => rotation.allows(i, parts[i].location))
    const from = candidates.length > 0 ? candidates : pool
    const picked = selectDetailedPreset(from.map((i) => presets[i] as string[]), { explicitness: 'none', locationHints: context.locationHints }, rng)
    if (!picked) break
    chosen = from[from.findIndex((i) => presets[i] === picked)] ?? null
  }
  if (chosen === null) return none
  rotation.use(chosen, parts[chosen].location)

  const p = parts[chosen]
  const timeClash = !!sceneTime && p.time !== null && p.time !== sceneTime
  const light = timeClash ? p.light.filter((tag) => !DAYLIGHT_RE.test(tag)) : p.light
  const time = sceneTime ? [] : p.time ? [p.time] : []
  const added = hasPlace ? [...(neutralOnly ? [] : light), ...(neutralOnly ? p.mood.filter(isNeutralMood) : p.mood)] : [...p.place, ...time, ...light, ...p.mood]
  const present = new Set([...tags, ...input.place.map(normalizeTagLocal)])
  return { tags: added.filter((tag) => !present.has(tag)), replacePlace: !hasPlace, preset: chosen }
}
