// Splits a pasted block into prompts for the extension's "Import Prompt List". One prompt
// per line; a line still ending with a comma continues on the next one. A leading
// `[WIDTHxHEIGHT]` ("[1024x1536] 1girl, ...") is stripped and returned as width/height;
// without it the generator's resolution is left as it is.

import { computeGenerationResolution } from "./generation-resolution"

/** Per-side ceiling for an inline resolution: the Illustrious/Anima working ceiling. */
const MAX_INLINE_RESOLUTION_SIDE = 1536

export interface ParsedPromptListItem {
  /** Prompt text with the `[WIDTHxHEIGHT]` token (if any) removed. */
  prompt: string
  /** Present only when the prompt declared a valid inline resolution. */
  width?: number
  height?: number
}

export interface ParsePromptListOptions {
  /** Per-side cap applied to inline resolutions. Default MAX_INLINE_RESOLUTION_SIDE. */
  maxSide?: number
}

/** Tolerant spacing, an x / X / × separator, and an optional comma after the bracket. */
const RESOLUTION_PREFIX_RE = /^\[\s*(\d{1,5})\s*[x×]\s*(\d{1,5})\s*\]\s*,?\s*/i

/**
 * Values within the cap are kept verbatim (not snapped to 64); larger ones are scaled
 * down to the cap keeping the ratio ([3072x1536] -> 1536x768). A token with a zero side
 * stays in the prompt text, so the malformed input remains visible.
 */
function extractInlineResolution(prompt: string, maxSide: number): ParsedPromptListItem {
  const match = prompt.match(RESOLUTION_PREFIX_RE)
  if (!match) return { prompt }

  const requestedWidth = Number(match[1])
  const requestedHeight = Number(match[2])
  if (!requestedWidth || !requestedHeight) return { prompt }

  const rest = prompt.slice(match[0].length).trim()
  const fitsCap = requestedWidth <= maxSide && requestedHeight <= maxSide
  const resolution = fitsCap
    ? { width: requestedWidth, height: requestedHeight }
    : computeGenerationResolution(requestedWidth, requestedHeight, {
        maxLongSide: maxSide,
        strictCap: true,
      })

  return resolution ? { prompt: rest, ...resolution } : { prompt: rest }
}

/** Blank lines also end a prompt; a line with only a resolution token yields none. */
export function parsePromptList(
  text: string,
  options?: ParsePromptListOptions
): ParsedPromptListItem[] {
  const maxSide =
    options?.maxSide && options.maxSide > 0 ? options.maxSide : MAX_INLINE_RESOLUTION_SIDE
  const lines = (text || "").split(/\r\n|\r|\n/)
  const prompts: ParsedPromptListItem[] = []
  let current = ""

  const pushCurrent = () => {
    const trimmed = current.trim()
    current = ""
    if (!trimmed) return
    const item = extractInlineResolution(trimmed, maxSide)
    if (item.prompt) prompts.push(item)
  }

  for (const raw of lines) {
    const line = raw.trim()
    if (!line) {
      pushCurrent()
      continue
    }
    const continues = /,\s*$/.test(line)
    current = current ? `${current} ${line}` : line
    if (!continues) pushCurrent()
  }
  pushCurrent()

  return prompts
}
