/** Classifies a pasted prompt into Pack Mode's tag-category buckets, in the same shape `classifyPostForPack` gives a base card. */
import type { TagCategory } from '../tag-classifier'
import { classifyTags } from '../tag-classifier'
import { splitCommaSeparatedTags } from '../utils/tag-utils'
import { normalizeTagForPack } from './pack-generator'

interface ClassifiedBasePrompt {
  classified: Record<TagCategory, string[]>
  /** knownCharacterTags found in the prompt text, in order of appearance. */
  characterTags: string[]
}

export function classifyBasePrompt(
  text: string,
  tagOverrides: Record<string, string>,
  knownCharacterTags: string[]
): ClassifiedBasePrompt {
  const seen = new Set<string>()
  const tags: string[] = []
  for (const raw of splitCommaSeparatedTags(text)) {
    const norm = normalizeTagForPack(raw)
    if (!norm || seen.has(norm)) continue
    seen.add(norm)
    tags.push(norm)
  }

  const classified = classifyTags(tags, tagOverrides, knownCharacterTags)

  const knownSet = new Set(knownCharacterTags.map(normalizeTagForPack))
  const characterTags = tags.filter((t) => knownSet.has(t))

  return { classified, characterTags }
}
