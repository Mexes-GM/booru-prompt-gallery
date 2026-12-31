import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { usePermanence } from '@/hooks/use-pack-scenes'
import { useDebounce } from '@/hooks/use-debounce'
import { useTagSlotEnrichment } from '@/hooks/use-tag-slot-enrichment'
import { PROMPT_PARTS, partOf, type PackBrief, type PromptPart } from '@/lib/pack/brief'
import { briefFromPastedPrompt } from '@/lib/pack/brief-pack'
import { promptLookups } from '@/lib/pack/prompt-reader'

/** What a pasted prompt says, by the parts a pack can keep or vary. */
export interface PromptOverview {
  /** The character: a name, if there is one, and their look. */
  character: string[]
  parts: Record<PromptPart, string[]>
  /** Style, triggers and whatever wasn't understood: in every prompt, as typed. */
  rest: string[]
}

export function promptOverview(brief: PackBrief, overrides: Record<string, string>): PromptOverview {
  const parts: Record<PromptPart, string[]> = { outfit: [], pose: [], place: [] }
  const rest = [...brief.literal]
  for (const request of brief.requests) {
    const part = partOf(request, overrides)
    if (part) parts[part].push(request.tag)
    else rest.push(request.tag)
  }
  return { character: brief.who.flatMap((c) => [...(c.tag ? [c.tag] : []), ...c.addedLook]), parts, rest }
}

export const hasVaryingPart = (overview: PromptOverview): boolean => PROMPT_PARTS.some((part) => overview.parts[part].length > 0)

const READ_DELAY_MS = 350
/** Continue waits this long at most for the library; what it hasn't said by then is read without it. */
const LOOKUP_WAIT_MS = 2500

/** Reads a prompt as it is typed, looking its words up in the tag library. `text` empty: nothing is loaded. */
export function usePromptReading(text: string, tagOverrides: Record<string, string>): {
  overview: PromptOverview | null
  /** The library hasn't answered for the current text yet. */
  reading: boolean
  /** The slots found for `text`, once its lookups are done. */
  slotsFor: (text: string) => Promise<Record<string, string>>
} {
  const { overrides, current, enrich } = useTagSlotEnrichment(tagOverrides)
  const settled = useDebounce(text, READ_DELAY_MS).trim()
  const { permanence } = usePermanence(settled !== '', overrides)
  const [looked, setLooked] = useState('')
  useEffect(() => {
    if (!settled) return
    let active = true
    void enrich(promptLookups(settled)).catch(() => false).then(() => { if (active) setLooked(settled) })
    return () => { active = false }
  }, [settled, enrich])
  const overview = useMemo(
    () => (settled ? promptOverview(briefFromPastedPrompt(settled, overrides, { permanence: permanence ?? undefined }), overrides) : null),
    [settled, overrides, permanence]
  )
  const tagOverridesRef = useRef(tagOverrides)
  useEffect(() => { tagOverridesRef.current = tagOverrides }, [tagOverrides])
  const slotsFor = useCallback(async (full: string) => {
    const names = promptLookups(full)
    let timer: ReturnType<typeof setTimeout> | undefined
    await Promise.race([
      enrich(names).catch(() => false),
      new Promise((resolve) => { timer = setTimeout(resolve, LOOKUP_WAIT_MS) }),
    ])
    clearTimeout(timer)
    const all = current()
    const known = tagOverridesRef.current
    const out: Record<string, string> = {}
    for (const name of names) if (!known[name] && all[name]) out[name] = all[name]
    return out
  }, [enrich, current])
  return { overview, reading: settled !== '' && looked !== settled, slotsFor }
}
