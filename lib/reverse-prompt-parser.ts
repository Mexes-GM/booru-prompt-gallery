/** Cleans and categorizes raw prompts from external sources. */

import { normalize, QUALITY_TAGS_SET } from "./cleanPrompt"
import { classifyTags, type ClassifiedTags } from "./tag-classifier"
import { emptyClassifiedTags, TAG_CATEGORY_IDS, type TagCategory } from "./tag-taxonomy"

export interface ParsedRawPrompt {
  rawTags: string[]
  cleanedTags: string[]
  classified: ClassifiedTags
  quality: string[]
}

const CLOSING_BRACKET: Record<string, string> = { '(': ')', '[': ']', '{': '}', '<': '>' };

/** Distributes weights and brackets over a block's tags: "(((elf, ears)))" -> ["(((elf)))", "(((ears)))"]. */
function distributeBracketsAndSplit(prompt: string): string[] {
  const result: string[] = [];
  let currentWord = "";
  let inBrackets = 0;
  const bracketStack: string[] = [];

  for (let i = 0; i < prompt.length; i++) {
    const char = prompt[i];

    if (char === '(' || char === '[' || char === '{' || char === '<') {
      inBrackets++;
      bracketStack.push(char);
      currentWord += char;
    } else if (char === ')' || char === ']' || char === '}' || char === '>') {
      inBrackets--;
      bracketStack.pop();
      currentWord += char;
    } else if (char === ',' && inBrackets === 0) {
      if (currentWord.trim()) result.push(currentWord.trim());
      currentWord = "";
    } else if (char === ',' && inBrackets > 0) {
      const closingBrackets = bracketStack.slice().reverse().map(c => CLOSING_BRACKET[c]).join('');

      const parts = currentWord.split(':');
      let weight = '';
      if (parts.length > 1 && /^[\d\.]+$/.test(parts[parts.length - 1].trim())) {
        weight = ':' + parts.pop()!;
        currentWord = parts.join(':');
      }

      currentWord += weight + closingBrackets;
      if (currentWord.trim()) result.push(currentWord.trim());

      currentWord = bracketStack.join('');
    } else {
      currentWord += char;
    }
  }

  if (currentWord.trim()) result.push(currentWord.trim());
  return result;
}

/** Parses a raw prompt (Civitai, PNG metadata...): splits by comma or space and normalizes tags. */
export function parseRawPrompt(
  rawPrompt: string, 
  tagOverrides?: Record<string, string>,
  options?: { removeWeights?: boolean, removeLoras?: boolean }
): ParsedRawPrompt {
  if (!rawPrompt || typeof rawPrompt !== "string") {
    return {
      rawTags: [],
      cleanedTags: [],
      classified: emptyClassifiedTags(),
      quality: [],
    }
  }

  let workingPrompt = rawPrompt;

  // A1111/Forge blocks: drop the negative prompt and the generation settings.
  const negMatch = workingPrompt.match(/negative prompt:/i);
  if (negMatch && negMatch.index !== undefined) {
    workingPrompt = workingPrompt.substring(0, negMatch.index).trim();
  }

  const stepsMatch = workingPrompt.match(/\nsteps:/i);
  if (stepsMatch && stepsMatch.index !== undefined) {
    workingPrompt = workingPrompt.substring(0, stepsMatch.index).trim();
  }

  // EXIF keys left at the start: "ResolutionUnit None\nUserComment ...", "parameters\n...".
  const exifGarbageMatch = workingPrompt.match(/^(?:ResolutionUnit\s+None\s*\n*)?(?:UserComment|parameters)\s*/i);
  if (exifGarbageMatch && exifGarbageMatch.index === 0) {
    workingPrompt = workingPrompt.substring(exifGarbageMatch[0].length).trim();
  }

  workingPrompt = workingPrompt.replace(/\n/g, ", ");

  // Comma-separated when there is a comma, else space-separated.
  const hasComma = workingPrompt.includes(",")
  let intialFilteredTags: string[] = hasComma
    ? distributeBracketsAndSplit(workingPrompt).map((t) => t.trim()).filter(Boolean)
    : workingPrompt.split(/\s+/).filter(Boolean);

  if (options?.removeLoras) {
    intialFilteredTags = intialFilteredTags.filter((tag) => !tag.toLowerCase().startsWith("<lora:"));
  }

    const rawTags: string[] = [...intialFilteredTags];
  if (options?.removeWeights) {
    intialFilteredTags = intialFilteredTags.map((tag) => {
      if (tag.toLowerCase().startsWith("<lora:")) return tag;
      return tag.replace(/[<>[\](){}]/g, "").replace(/:\s*\d+(\.\d+)?\s*$/, "").trim();
    });
  }

  // Drops single characters, URLs and email-like text, and symbol-only noise.
  const cleanedTags = intialFilteredTags
    .map((tag) => normalize(tag))
    .filter((tag) => tag.length > 1 && !tag.includes("http") && !tag.includes("@") && !/^[\W_]+$/.test(tag))

  const qualityTags = cleanedTags.filter((tag) => QUALITY_TAGS_SET.has(tag))
  const contentTags = cleanedTags.filter((tag) => !QUALITY_TAGS_SET.has(tag))
  const classified = classifyTags(contentTags, tagOverrides)

  return {
    rawTags,
    cleanedTags,
    classified,
    quality: qualityTags,
  }
}

/** Rebuilds a prompt from parsed parts; a category set to false in `options` is left out. */
export function reconstructPrompt(
  classified: ClassifiedTags,
  quality: string[],
  options?: Partial<Record<TagCategory | "quality", boolean>> & {
    escapeParentheses?: boolean
  }
): string {
  const { escapeParentheses = false } = options || {}

  const parts: string[] = []

  for (const category of TAG_CATEGORY_IDS) {
    if (options?.[category] !== false) parts.push(...classified[category])
  }
  if (options?.quality !== false) parts.push(...quality)

  const escapeTag = (tag: string) => {
    if (!escapeParentheses) return tag
    return tag.replace(/\(/g, "\\(").replace(/\)/g, "\\)")
  }

  return parts.map(escapeTag).join(", ")
}

export function countClassifiedTags(classified: ClassifiedTags, quality: string[]): number {
  return TAG_CATEGORY_IDS.reduce((sum, category) => sum + classified[category].length, quality.length)
}

interface TagComparison {
  onlyA: string[]
  both: string[]
  onlyB: string[]
}

/**
 * Tags only in A, in both, and only in B, matched after normalize(), each once, in source order
 * ("both" follows A). Feed it parseRawPrompt(...).cleanedTags.
 */
export function compareTagLists(a: string[], b: string[]): TagComparison {
  const unique = (tags: string[]) => {
    const map = new Map<string, string>()
    for (const tag of tags) {
      const key = normalize(tag)
      if (key && !map.has(key)) map.set(key, tag)
    }
    return map
  }
  const mapA = unique(a)
  const mapB = unique(b)

  const onlyA: string[] = []
  const both: string[] = []
  for (const [key, tag] of mapA) (mapB.has(key) ? both : onlyA).push(tag)
  const onlyB = [...mapB].filter(([key]) => !mapA.has(key)).map(([, tag]) => tag)

  return { onlyA, both, onlyB }
}
