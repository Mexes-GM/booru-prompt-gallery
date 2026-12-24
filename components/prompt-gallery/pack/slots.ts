/** What each row of the pack's card is. Class strings are written out whole so Tailwind sees them. */
import { Ban, Palette, Plus, UserRound, UsersRound, type LucideIcon } from "lucide-react"
import { TAG_CATEGORY_ICONS } from "@/components/tag-category-icon"
import { tagWeight, type PackBrief, type RequestRole } from "@/lib/pack/brief"
import { writeWeight } from "@/lib/weight-utils"
import type { PackPeople } from "@/lib/pack/scene/scene-pool"
import { tCurrent } from "@/lib/i18n/use-i18n"

export type SlotId = "who" | RequestRole | "style" | "never" | "others"

interface SlotMeta {
  id: SlotId
  label: string
  icon: LucideIcon
  /** Icon colour: the slot's prompt category, or quiet text for slots without one. */
  iconClass: string
  /** Shown in the field while the slot is empty. */
  emptyText: string
  /** Shown in the field once the slot has something. */
  moreText: string
  /** Shown under the row while it is empty, in full (a placeholder would be cut off). */
  help?: string
}

export const SLOTS: Record<SlotId, SlotMeta> = {
  who: {
    id: "who",
    get label() { return tCurrent("pack.slot.who.label") },
    icon: UserRound,
    iconClass: "text-cat-appearance-text",
    get emptyText() { return tCurrent("pack.preview.anything") },
    get moreText() { return tCurrent("pack.slot.who.more") },
  },
  wearing: {
    id: "wearing",
    get label() { return tCurrent("pack.slot.wearing.label") },
    icon: TAG_CATEGORY_ICONS.clothing,
    iconClass: "text-cat-clothing-text",
    get emptyText() { return tCurrent("pack.preview.anything") },
    get moreText() { return tCurrent("pack.slot.wearing.more") },
  },
  doing: {
    id: "doing",
    get label() { return tCurrent("pack.slot.doing.label") },
    icon: TAG_CATEGORY_ICONS.pose,
    iconClass: "text-cat-pose-text",
    get emptyText() { return tCurrent("pack.preview.anything") },
    get moreText() { return tCurrent("pack.slot.doing.more") },
    get help() { return tCurrent("pack.slot.doing.help") },
  },
  where: {
    id: "where",
    get label() { return tCurrent("pack.slot.where.label") },
    icon: TAG_CATEGORY_ICONS.scenery,
    iconClass: "text-cat-scenery-text",
    get emptyText() { return tCurrent("pack.preview.anything") },
    get moreText() { return tCurrent("pack.slot.where.more") },
    get help() { return tCurrent("pack.slot.where.help") },
  },
  also: {
    id: "also",
    get label() { return tCurrent("pack.slot.also.label") },
    icon: Plus,
    iconClass: "text-muted-foreground",
    get emptyText() { return tCurrent("pack.slot.also.empty") },
    get moreText() { return tCurrent("pack.slot.also.more") },
    get help() { return tCurrent("pack.slot.also.help") },
  },
  style: {
    id: "style",
    get label() { return tCurrent("pack.slot.style.label") },
    icon: Palette,
    iconClass: "text-muted-foreground",
    get emptyText() { return tCurrent("pack.slot.style.empty") },
    get moreText() { return tCurrent("pack.slot.style.more") },
    get help() { return tCurrent("pack.slot.style.help") },
  },
  never: {
    id: "never",
    get label() { return tCurrent("pack.slot.never.label") },
    icon: Ban,
    iconClass: "text-destructive-text",
    get emptyText() { return tCurrent("pack.slot.never.empty") },
    get moreText() { return tCurrent("pack.slot.never.more") },
  },
  others: {
    id: "others",
    get label() { return tCurrent("pack.slot.others.label") },
    icon: UsersRound,
    iconClass: "text-cat-appearance-text",
    get emptyText() { return tCurrent("pack.preview.anything") },
    get moreText() { return tCurrent("pack.slot.others.more") },
    get help() { return tCurrent("pack.slot.others.help") },
  },
}

/** A tag the autocomplete offers. */
export interface TagSuggestion {
  name: string
  /** Posts with this tag, when known. */
  count?: number
  /** A short word on what it is ("Character", "Clothing"). */
  kind?: string
}

/** Where tags come from while a field is being typed in. */
export type SuggestionStatus = "idle" | "loading" | "empty" | "error"

export interface CharacterInfo {
  /** Display name; defaults to the tag, title-cased, without its series in brackets. */
  name?: string
  /** The character's usual look (hair, eyes, body), as tags. */
  usualLook: readonly string[]
  /** Tags of the usual look the garments in Wearing replace: kept on the card, not in the prompts. */
  replacedLook?: readonly string[]
}

/** The one name a character shows everywhere: "makima (chainsaw man)" -> "Makima". */
export function characterName(tag: string, info?: Pick<CharacterInfo, "name">): string {
  if (info?.name) return info.name
  const bare = tag.replace(/_/g, " ").replace(/\s*\([^)]*\)\s*$/, "").trim() || tag
  return bare.replace(/(^|[\s-])([a-z])/g, (_m, before: string, letter: string) => before + letter.toUpperCase())
}

/** "genshin impact" -> "Genshin Impact"; a qualifier stays as written: "Fate (series)". */
export function seriesName(name: string): string {
  return name.replace(/(^|[\s:/-])([a-z])/g, (_m, before: string, letter: string) => before + letter.toUpperCase())
    .replace(/\(([^)]*)\)/g, (_m, inner: string) => `(${inner.toLowerCase()})`)
}

/** A tag as the card shows it: spaces, not underscores. */
export const showTag = (tag: string) => tag.replace(/_/g, " ")

/** A chip's text with the weight the pack gives it, written as the gallery does: "(excessive cum:2)". */
export const weightedLabel = (brief: Pick<PackBrief, "weights">, tag: string, text: string = showTag(tag)) =>
  writeWeight(text, tagWeight(brief, tag))

/** Splits typed or pasted text into tags. */
export function splitTyped(text: string): string[] {
  return text
    .split(",")
    .map((t) => t.trim())
    .filter(Boolean)
}

const UNIT: Record<string, string> = {
  prompt: "prompt",
  scene: "scene",
  post: "post",
  outfit: "outfit",
  girl: "girl",
  boy: "boy",
  character: "character",
}

export const plural = (n: number, one: string, many: string) => {
  const unit = UNIT[one]
  if (unit) {
    return tCurrent(`pack.unit.${unit}.${n === 1 ? "one" : "many"}` as "pack.unit.prompt.one", {
      count: n,
    })
  }
  return `${n} ${n === 1 ? one : many}`
}

/** "2 girls and 1 boy". */
export function peopleWords(people: PackPeople): string {
  const parts = [
    people.girls > 0 ? plural(people.girls, "girl", "girls") : null,
    people.boys > 0 ? plural(people.boys, "boy", "boys") : null,
  ].filter(Boolean)
  return parts.join(tCurrent("pack.people.and"))
}

/** "With 1 girl and 1 boy", or "Alone": who else is in the picture besides the characters. */
export function companionsLabel(people: PackPeople, cast: PackPeople): string {
  const others = peopleWords({ girls: Math.max(0, people.girls - cast.girls), boys: Math.max(0, people.boys - cast.boys) })
  return others ? tCurrent("pack.people.with", { people: others }) : tCurrent("pack.people.alone")
}

/** The tags the card asks for in one slot, in the order they were added. Style is `literal`. */
export function slotTags(brief: PackBrief, slot: RequestRole | "style" | "others"): string[] {
  if (slot === "style") return [...brief.literal]
  if (slot === "others") return [...brief.others]
  return brief.requests.filter((r) => r.role === slot).map((r) => r.tag)
}

/** The card in one line: "Tifa Lockhart · bikini · princess carry · with 1 boy". */

export function briefSummaryParts(
  brief: PackBrief,
  peopleLabel?: string | null,
  characterInfo?: Readonly<Record<string, Pick<CharacterInfo, "name">>>,
): string[] {
  const names = brief.who.flatMap((c) => (c.tag ? [characterName(c.tag, characterInfo?.[c.tag])] : []))
  const parts = [
    ...names,
    ...slotTags(brief, "wearing"),
    ...slotTags(brief, "doing"),
    ...slotTags(brief, "where"),
    ...slotTags(brief, "also"),
    ...slotTags(brief, "style"),
  ].map(showTag)
  if (peopleLabel) parts.push(peopleLabel.charAt(0).toLowerCase() + peopleLabel.slice(1))
  parts.push(...brief.others.map(showTag))
  return parts
}
