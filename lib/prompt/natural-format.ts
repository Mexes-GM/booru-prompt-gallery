/**
 * Turns a card's cleaned tag prompt (after the user's edits) into a natural-language format.
 * Loaded on demand with the phrase dictionary, so nothing here ships with the tag format.
 */
import {
  buildScene,
  normalizeTag,
  peopleCount,
  renderAnima,
  renderFlux2,
  renderMoss,
  resolveNames,
  splitPromptTags,
  type CharacterTraits,
  type NaturalPromptInput,
  type PhraseDictionary,
} from "@/lib/prompt/natural"
import type { NaturalPromptFormat } from "@/lib/prompt/prompt-format"
import { asBooruPeopleWords } from "@/lib/people-words"

export interface NaturalPromptSource {
  /** The card's cleaned prompt: comma-separated tags, weights and escapes allowed. */
  prompt: string
  /** Space-separated booru fields; leave out when the card hides names. */
  characters?: string
  copyrights?: string
  rating?: string
  provider?: string
  /** A prompt someone typed (AI-generated posts): names may lack their series qualifier. */
  handWritten?: boolean
  /** "Random outfit" in sentences: said instead of the outfit sentence built from tags. */
  outfitDescription?: string
}

export interface FormattedPrompt {
  text: string
  words: number
  /** Phrases and sentences left out to stay within the word budget. */
  omitted: number
}

const RATING_WORDS: Record<string, string> = { general: "g", safe: "g", sensitive: "s", questionable: "q", explicit: "e" }

/** Danbooru's rating letter. Gelbooru and Rule34 spell ratings out; on e621 and Floofgens "s" means safe. */
export function ratingLetter(rating?: string, provider?: string): string | undefined {
  const value = rating?.trim().toLowerCase()
  if (!value) return undefined
  if (RATING_WORDS[value]) return RATING_WORDS[value]
  if ((provider === "e621" || provider === "floofgens") && value === "s") return "g"
  return /^[gsqe]$/.test(value) ? value : undefined
}

const fieldTags = (field?: string) => (field ?? "").split(/\s+/).filter(Boolean)

/** Same tag written two ways ("kashima_(kancolle)", "kashima \(kancolle\)") counts once. */
function uniqueTags(tags: string[]): string[] {
  const seen = new Set<string>()
  return tags.filter((tag) => {
    const key = normalizeTag(tag)
    if (!key || seen.has(key)) return false
    seen.add(key)
    return true
  })
}

/**
 * Entries for tags a replace rule renamed ("dragon woman"), taken from the booru's tag ("dragon girl"),
 * which the taxonomy and the dictionary know. `adapt` rewords an entry for the new tag.
 */
function withRenamedPeople<T>(tags: string[], entries: Record<string, T>, adapt: (entry: T) => T = (entry) => entry): Record<string, T> {
  const added: Record<string, T> = {}
  for (const raw of tags) {
    const tag = normalizeTag(raw)
    const booruTag = asBooruPeopleWords(tag)
    const entry = booruTag === tag || entries[tag] ? undefined : entries[booruTag] ?? entries[booruTag.replace(/ /g, "_")]
    if (entry) added[tag] = adapt(entry)
  }
  return Object.keys(added).length ? { ...entries, ...added } : entries
}

const ADULT_WORDS: Record<string, string> = { girl: "woman", girls: "women", boy: "man", boys: "men" }
const withAdultWords = (text: string) => text.replace(/\b(girls?|boys?)\b/g, (word) => ADULT_WORDS[word])

// Boorus whose posts carry their own character and copyright fields.
const TYPED_PROVIDERS = new Set(["danbooru", "aibooru", "e621", "floofgens"])

export function naturalPromptInput(source: NaturalPromptSource, knownTags: Record<string, string>): NaturalPromptInput {
  const overrides = withRenamedPeople(source.prompt.split(","), knownTags)
  const split = splitPromptTags(source.prompt, overrides, { guessNames: !!source.handWritten })
  // Their fields are complete: a series found in the prompt is a misfiled tag, and no general tag is a name.
  const trusted = TYPED_PROVIDERS.has(source.provider ?? "") && !source.handWritten
  const characters = uniqueTags([...fieldTags(source.characters), ...(split.characters ?? [])])
  const copyrights = uniqueTags([...fieldTags(source.copyrights), ...(trusted ? [] : split.copyrights ?? [])])
  // The card's prompt also lists the names the post fields carry.
  const names = new Set([...characters, ...copyrights].map(normalizeTag))
  const input = resolveNames({
    general: [...split.general, ...(trusted ? split.copyrights ?? [] : [])].filter((tag) => !names.has(normalizeTag(tag))),
    characters,
    copyrights,
    artists: split.artists,
    rating: ratingLetter(source.rating, source.provider),
  }, overrides, { inferNames: !trusted })
  return source.outfitDescription ? { ...input, outfitDescription: source.outfitDescription } : input
}

/**
 * General tags (and inferred names) without an exact taxonomy entry, worth looking up before
 * rendering: a suffix match is only a guess ("youkai watch" is not a watch).
 */
export function unclassifiedTags(input: NaturalPromptInput, overrides: Record<string, string>): string[] {
  const tags = new Set<string>()
  for (const raw of [...input.general, ...(input.inferredNames ?? [])]) {
    const tag = normalizeTag(raw)
    if (tag && !overrides[tag] && !overrides[tag.replace(/ /g, "_")]) tags.add(tag)
  }
  return [...tags]
}

/** Character names whose trait profiles are worth loading: two or more, or one next to someone unnamed. */
export function traitNames(input: NaturalPromptInput): string[] {
  const names = [...new Set((input.characters ?? []).map(normalizeTag))]
  return names.length >= 2 || (names.length === 1 && peopleCount(input.general) >= 2) ? names : []
}

/** Profiles keyed by the card's own tags, looked up under the Danbooru name. */
export function cardTraits(names: string[], aliases: Record<string, string>, profiles: CharacterTraits): CharacterTraits {
  const traits: CharacterTraits = {}
  for (const name of names) {
    const profile = profiles[aliases[name] ?? name]
    if (profile) traits[name] = profile
  }
  return traits
}

const countWords = (text: string) => text.split(/\s+/).filter(Boolean).length

export interface FormatPromptOptions {
  phrases?: PhraseDictionary
  fullDetail?: boolean
  /** Per-character profiles (see cardTraits): hair, eyes and outfit go to whoever owns them. */
  traits?: CharacterTraits
  /** Other boorus' names -> Danbooru name, so one person tagged twice counts once. */
  characterAliases?: Record<string, string>
}

/** `fullDetail` lifts the word budget of the prose formats; Anima has none. */
export function formatPrompt(
  format: NaturalPromptFormat,
  input: NaturalPromptInput,
  knownTags: Record<string, string>,
  options: FormatPromptOptions = {},
): FormattedPrompt {
  const overrides = withRenamedPeople(input.general, knownTags)
  const phrases = options.phrases && withRenamedPeople(input.general, options.phrases, (entry) => ({ ...entry, text: withAdultWords(entry.text) }))
  const scene = buildScene(input, overrides, { traits: options.traits, characterAliases: options.characterAliases, phrases })
  const maxWords = options.fullDetail ? null : undefined
  const outfitDescription = input.outfitDescription
  const result = format === "anima"
    ? renderAnima(scene, { phrases, outfitDescription })
    : format === "flux2"
      ? renderFlux2(scene, { phrases, maxWords, outfitDescription })
      : renderMoss(scene, { phrases, maxWords, outfitDescription })
  return { text: result.text, words: countWords(result.text), omitted: format === "anima" ? 0 : result.omitted }
}
