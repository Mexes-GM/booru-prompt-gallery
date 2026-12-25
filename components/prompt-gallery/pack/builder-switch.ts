/**
 * The two pack builders: the new one (opens by default) and the classic one, kept for whoever
 * finds it useful. Each keeps its own pack; switching starts the other from the same card,
 * prompt or characters, never with the rest of the pack. Pure: texts and one comparison.
 */
import type { PackBriefStart } from "./pack-brief-builder"
import { tCurrent } from "@/lib/i18n/use-i18n"

export const BUILDER_SWITCH_TEXT = {
  /** The new builder's header. */
  get classic() { return tCurrent("pack.switch.classic") },
  get classicShort() { return tCurrent("pack.switch.classicShort") },
  get classicHint() { return tCurrent("pack.switch.classicHint") },
  /** The entry dialog. */
  get entryClassic() { return tCurrent("pack.switch.entryClassic") },
  get entryClassicHint() { return tCurrent("pack.switch.entryClassicHint") },
  /** The classic builder's menu. */
  get toNewLabel() { return tCurrent("pack.switch.toNewLabel") },
  get toNewHint() { return tCurrent("pack.switch.toNewHint") },
  get toClassic() { return tCurrent("pack.switch.toClassic") },
  get toNew() { return tCurrent("pack.switch.toNew") },
  /** While a card is picked for the new builder. */
  get pickCard() { return tCurrent("pack.switch.pickCard") },
  get backToPack() { return tCurrent("pack.switch.backToPack") },
  /** A card's "Make a pack" while the pack in the builder has prompts. */
  get replaceTitle() { return tCurrent("pack.switch.replaceTitle") },
  replaceBody: (prompts: number) =>
    tCurrent(prompts === 1 ? "pack.switch.replaceBodyOne" : "pack.switch.replaceBodyMany", {
      count: prompts,
    }),
  get replaceKeep() { return tCurrent("pack.switch.replaceKeep") },
  get replaceStart() { return tCurrent("pack.switch.replaceStart") },
} as const

const norm = (s: string) => s.toLowerCase().replace(/_/g, " ").trim()

/** A start as a base the other builder knows: a pack kept across a reload is its characters. */
export function baseOfStart(start: PackBriefStart): PackBriefStart {
  if (start.kind !== "restored") return start
  return { kind: "characters", names: start.saved.brief.who.flatMap((c) => (c.tag ? [c.tag] : [])) }
}

/** True when two starts are the same base: the same card, prompt or characters. */
export function sameBriefStart(first: PackBriefStart, second: PackBriefStart): boolean {
  const a = baseOfStart(first)
  const b = baseOfStart(second)
  if (a.kind === "card" || b.kind === "card") return a.kind === "card" && b.kind === "card" && a.post.id === b.post.id
  if (a.kind === "prompt" || b.kind === "prompt") return a.kind === "prompt" && b.kind === "prompt" && a.text.trim() === b.text.trim()
  const names = (s: PackBriefStart) =>
    (s.kind === "characters" ? [...s.names] : s.kind === "search" && s.character ? [s.character] : []).map(norm).sort().join("|")
  return names(a) !== "" && names(a) === names(b)
}
