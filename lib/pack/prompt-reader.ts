/**
 * Reads a pasted prompt the way a person would: tags, free phrases ("crimson cloth arm sleeve") and plain sentences.
 * A phrase no booru has takes the slot of the noun it is about, looked up in the whole tag library; one with no known
 * noun takes the slot of the phrases around it when they agree. What still means nothing stays as typed (Style). Pure.
 */
import { getTagSlotFromOverrides, isTagCategory, type TagCategory } from '../tag-taxonomy'
import { splitCommaSeparatedTags } from '../utils/tag-utils'
import { readWeightedTag } from '../weight-utils'
import { normalizeTagForPack } from './pack-generator'
import { COUNT_TAG_RE, type Permanence } from './scene/permanence'

type Slots = Readonly<Record<string, string>>

export interface PromptReading {
  /** The prompt's pieces in order, weights kept as typed. */
  pieces: string[]
  /** Slots read for pieces the library doesn't have, by normalized piece ("silver breastplate armor" -> "clothing:outfit"). */
  slots: Record<string, string>
  /** The known tag each of those was read from ("bare midriff" -> "midriff"); missing for one read from its neighbours. */
  heads: Record<string, string>
}

const words = (text: string): string[] => text.split(' ').filter(Boolean)
const has = (slots: Slots, name: string): boolean => !!(slots[name] ?? slots[name.replace(/ /g, '_')])

/** The word itself, then its other number ("sleeve" / "sleeves"): boorus file most garments under one of the two. */
function numbers(phrase: string): string[] {
  if (phrase.endsWith('ies')) return [phrase, `${phrase.slice(0, -3)}y`]
  if (phrase.endsWith('s')) return phrase.endsWith('ss') ? [phrase, `${phrase}es`] : [phrase, phrase.slice(0, -1)]
  return [phrase, `${phrase}s`]
}

// ── Sentences ─────────────────────────────────────────────────────────────────

/** Words that end one thing and start another inside a sentence. */
const BREAKS = new Set([
  'with', 'while', 'who', 'which', 'that', 'wearing', 'wears', 'wear', 'dressed', 'has', 'have', 'having', 'is', 'are', 'was', 'plus', 'featuring',
  'in', 'on', 'at', 'near', 'under', 'behind', 'against', 'inside', 'outside', 'during', 'by', 'beside', 'over', 'around', 'against', 'from', 'as', 'but', 'of',
])
/** Words that say nothing at the start of a piece. */
const FILLER = new Set([
  'a', 'an', 'the', 'her', 'his', 'their', 'its', 'she', 'he', 'they', 'it', 'and', 'or', 'some', 'very', 'also', 'both', 'this', 'there', 'being', 'to', 'image', 'picture',
])
/** Words that only name the kind of thing before them ("serious expression"). */
const KIND_WORDS = new Set(['expression', 'look', 'pose', 'background', 'position'])
/** A person with nothing said about them: who is in the picture, not a tag. */
const PERSON: Readonly<Record<string, string>> = { woman: '1girl', girl: '1girl', lady: '1girl', female: '1girl', man: '1boy', boy: '1boy', guy: '1boy', male: '1boy' }

/** The longest run of words looked up as one tag inside a sentence. */
const MAX_TAG_WORDS = 4
/** Tags are short: from this many words on, a piece is a sentence even with no other sign of it. */
const LONG_PIECE = 9

/** True for a comma-separated piece written as a sentence rather than as a tag or a phrase. */
export function isSentence(piece: string): boolean {
  if (/^[<(\[]/.test(piece.trim())) return false
  const list = words(piece.toLowerCase())
  if (list.length < 3) return false
  return list.length >= LONG_PIECE
    || /[.;!?](\s|$)/.test(piece)
    || /^(a|an|the|she|he|they|her|his|their|with|and|wearing|while)$/.test(list[0])
    || list.some((w) => w === 'is' || w === 'are' || w === 'has' || w === 'wearing' || w === 'wears')
}

/** The tag-like pieces of a sentence, in order. */
function sentencePieces(text: string, slots: Slots): string[] {
  const out: string[] = []
  for (const clause of text.toLowerCase().split(/[.;!?:\n]+/)) {
    const list = words(clause.replace(/["“”]/g, ' ').replace(/\s+/g, ' ').trim())
    let piece: string[] = []
    const push = () => {
      while (piece.length > 0 && FILLER.has(piece[0])) piece.shift()
      while (piece.length > 1 && KIND_WORDS.has(piece[piece.length - 1])) piece.pop()
      if (piece.length > 0) out.push(piece.join(' '))
      piece = []
    }
    for (let i = 0; i < list.length;) {
      // A tag of several words goes whole, whatever it has inside ("looking at viewer").
      let taken = 0
      for (let n = Math.min(MAX_TAG_WORDS, list.length - i); n >= 2; n--) {
        const run = list.slice(i, i + n)
        if (!run.some((w) => BREAKS.has(w) || w === 'and') || !has(slots, run.join(' '))) continue
        push()
        out.push(run.join(' '))
        taken = n
        break
      }
      if (taken > 0) { i += taken; continue }
      const word = list[i++]
      // "black and white dress": one lone word before "and" describes what comes after it.
      if (word === 'and') {
        const own = piece.filter((w) => !FILLER.has(w))
        if (own.length === 1 && !has(slots, own[0])) piece.push(word)
        else push()
      } else if (BREAKS.has(word)) push()
      else piece.push(word)
    }
    push()
  }
  return out
}

// ── The noun a phrase is about ────────────────────────────────────────────────

const PLACED = new Set(['on', 'near', 'with', 'of', 'around', 'over', 'at', 'in', 'for', 'from', 'to', 'under', 'behind', 'between', 'against', 'across'])

/** "curved golden horn spikes on shoulder" is about the spikes: what comes before the preposition. */
function headPhrase(phrase: string): string {
  const list = words(phrase)
  const cut = list.findIndex((w, i) => i > 0 && PLACED.has(w))
  return cut > 0 ? list.slice(0, cut).join(' ') : phrase
}

/** Endings of a phrase, longest first, each in both numbers. */
function endings(phrase: string): string[] {
  const list = words(phrase)
  return list.flatMap((_, i) => (list.length - i <= MAX_TAG_WORDS ? numbers(list.slice(i).join(' ')) : []))
}

/** Names (a character, an artist, a work) and leftovers are no reading of a phrase. */
function usable(value: string | undefined): string | null {
  const category = value?.split(':')[0]
  return value && isTagCategory(category) && category !== 'other' ? value : null
}

/** Verbs that open a phrase about what someone does, whatever noun it ends in ("holding a burning sword"). */
const DOING = new Set([
  'holding', 'carrying', 'wielding', 'riding', 'grabbing', 'touching', 'leaning', 'sitting', 'standing', 'lying', 'kneeling', 'squatting', 'crouching', 'walking', 'running',
  'jumping', 'pointing', 'reaching', 'looking', 'pulling', 'lifting', 'adjusting', 'covering', 'resting', 'raising', 'hugging', 'biting', 'licking', 'eating', 'drinking',
  'reading', 'playing', 'dancing', 'fighting', 'casting', 'drawing', 'stretching', 'crossing', 'spreading', 'dressing', 'removing',
])
/** Slots of loose things: "plates" are dishes until an armor is said ("hip armor plates"). */
const isThing = (value: string) => value.startsWith('equipment:') || value === 'scenery:props'

const slotOf = (name: string, slots: Slots): string | null => usable(slots[name] ?? slots[name.replace(/ /g, '_')])

function slotOfHead(phrase: string, slots: Slots): { value: string; head: string } | null {
  const about = headPhrase(phrase)
  if (DOING.has(words(phrase)[0])) return { value: 'pose:gesture', head: words(phrase)[0] }
  const garment = words(about).slice(0, -1).reverse().flatMap(numbers).find((name) => slotOf(name, slots)?.startsWith('clothing:'))
  for (const ending of endings(about)) {
    const value = slotOf(ending, slots)
    if (value) return garment && isThing(value) ? { value: slotOf(garment, slots)!, head: garment } : { value, head: ending }
  }
  // An unknown noun qualified by a garment or a place is part of it: "collar trim", "castle ramparts".
  for (const word of words(about).slice(0, -1).reverse()) {
    for (const name of numbers(word)) {
      const value = slotOf(name, slots)
      if (value && /^(clothing:|scenery:setting)/.test(value)) return { value, head: name }
    }
  }
  return null
}

/** What a phrase between two others of the same kind is read as. */
const SLOT_AMONG: Partial<Record<TagCategory, string>> = { appearance: 'appearance:anatomy', clothing: 'clothing:accents', scenery: 'scenery:setting' }
/** How far a phrase looks for a neighbour it can be read from. */
const NEIGHBOUR_REACH = 3

/** A phrase of plain words; "shyw4n4", "score_9" and "@name" are triggers, never read by what is around them. */
const isPlainPhrase = (name: string): boolean => name.includes(' ') && /^[a-z' -]+$/.test(name)

// ── Reading ───────────────────────────────────────────────────────────────────

const bare = (piece: string): string => normalizeTagForPack(readWeightedTag(piece).tag)

/** The names to look up in the library so `readPrompt` can read `text`: its pieces, the runs of words of its sentences and the endings of its phrases. */
export function promptLookups(text: string): string[] {
  const out = new Set<string>()
  const add = (name: string) => { if (name.length > 1 && /[a-z]/.test(name)) out.add(name) }
  for (const typed of splitCommaSeparatedTags(text)) {
    const name = bare(typed)
    if (!name) continue
    if (!isSentence(typed)) {
      add(name)
      if (name.includes(' ')) {
        endings(headPhrase(name)).forEach(add)
        words(headPhrase(name)).forEach((word) => numbers(word).forEach(add))
      }
      continue
    }
    for (const clause of name.split(/[.;!?:\n]+/)) {
      const list = words(clause)
      for (let i = 0; i < list.length; i++) {
        for (let n = 1; n <= MAX_TAG_WORDS && i + n <= list.length; n++) {
          const run = list.slice(i, i + n)
          if (n === 1 && (FILLER.has(run[0]) || BREAKS.has(run[0]))) continue
          numbers(run.join(' ')).forEach(add)
        }
      }
    }
  }
  return [...out]
}

export function readPrompt(text: string, slots: Slots): PromptReading {
  const pieces: string[] = []
  const seen = new Set<string>()
  let people: string | null = null
  let counted = false
  const push = (piece: string) => {
    const name = bare(piece)
    if (!name || seen.has(name)) return
    seen.add(name)
    if (COUNT_TAG_RE.test(name)) counted = true
    pieces.push(piece)
  }
  for (const typed of splitCommaSeparatedTags(text.replace(/\n+/g, ', '))) {
    if (has(slots, bare(typed)) || !isSentence(typed)) {
      push(typed)
      continue
    }
    for (const piece of sentencePieces(typed, slots)) {
      const list = words(piece)
      const person = PERSON[list[list.length - 1]]
      if (person) people ??= person
      if (person && list.length === 1) continue
      push(piece)
    }
  }
  // "A woman with…" says how many people there are as "1girl" does.
  if (people && !counted) pieces.unshift(people)

  const read: Record<string, string> = {}
  const heads: Record<string, string> = {}
  const categories = pieces.map((piece): TagCategory | null => {
    const name = bare(piece)
    if (has(slots, name)) return getTagSlotFromOverrides(name, slots as Record<string, string>)?.category ?? null
    if (!name.includes(' ')) return null
    const found = slotOfHead(name, slots)
    if (!found) return null
    const { value, head } = found
    read[name] = value
    heads[name] = head
    return value.split(':')[0] as TagCategory
  })
  pieces.forEach((piece, i) => {
    const name = bare(piece)
    // A loose thing between two garments is one more piece of the outfit ("chest plate").
    const loose = !!read[name] && isThing(read[name]) && categories[i - 1] === categories[i + 1]
    if ((categories[i] && !loose) || !isPlainPhrase(name)) return
    const near = (step: 1 | -1) => {
      for (let d = 1; d <= NEIGHBOUR_REACH; d++) if (categories[i + d * step]) return categories[i + d * step]
      return null
    }
    const before = near(-1)
    const after = near(1)
    // The last piece of a long outfit has garments only before it.
    const endsOutfit = after !== null && after !== 'scenery' && [1, 2, 3].every((d) => categories[i - d] === 'clothing')
    const slot = before && (before === after || endsOutfit) ? SLOT_AMONG[before] : undefined
    if (!slot) return
    read[name] = slot
    delete heads[name]
  })
  return { pieces, slots: read, heads }
}

/** Whether a phrase lasts, from the tag it was read from: "bare midriff" is of the moment as "midriff" is, "pointed ears" stay. */
export function phrasePermanence(reading: Pick<PromptReading, 'slots' | 'heads'>, permanence: (tag: string) => Permanence): (tag: string) => Permanence {
  return (tag) => {
    const name = normalizeTagForPack(tag)
    const slot = reading.slots[name]
    if (!slot) return permanence(tag)
    if (PERSON[name.slice(name.lastIndexOf(' ') + 1)]) return 'identity'
    const head = reading.heads[name]
    return head ? permanence(head) : slot.startsWith('appearance:') ? 'identity' : 'state'
  }
}
