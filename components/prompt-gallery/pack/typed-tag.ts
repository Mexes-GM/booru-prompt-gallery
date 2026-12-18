/**
 * Where a tag typed or picked in a row of the pack's brief lands, and what the autocomplete said
 * it is. Pure, so the routing can be tested without the builder.
 */
import { briefRole, routeTag, typedRole, type SuggestedKind } from "@/lib/pack/brief"
import { normalizeTagForPack } from "@/lib/pack/pack-generator"
import type { SlotId, TagSuggestion } from "./slots"

/**
 * The slot of the brief a typed tag lands in, by its role (routeTag); null for a people count
 * (it sets People) and "people" for a pairing or focus ("hetero": People sets it, never a tag).
 * A tag about the people who are not the characters (`othersTag`) goes to Others wherever it is
 * typed; typed in Others, a look of anyone and a tag nothing knows stay there.
 */
export function landsIn(
  tag: string,
  typedIn: SlotId,
  overrides: Record<string, string>,
  othersTag: (tag: string) => boolean,
  suggested?: SuggestedKind,
): SlotId | "people" | null {
  const route = routeTag(tag, overrides)
  if (route.kind === "people") return null
  if (route.kind === "composition") return "people"
  if (typedIn === "never") return "never"
  // The booru said it is a character (Who's suggestions): Who, even before the taxonomy knows the name.
  if (route.kind === "character" || suggested === "character") return "who"
  if (othersTag(tag)) return "others"
  if (typedIn === "others" && (route.kind === "look" || briefRole(tag, overrides).kind === "aspect")) return "others"
  if (route.kind === "look") return "who"
  if (route.kind === "request") return route.role
  if (typedIn === "others") return briefRole(tag, overrides).kind === "unknown" ? "others" : "style"
  return typedRole(tag, typedIn, overrides, suggested) ?? "style"
}

/** What an autocomplete suggestion said a tag is (slotSuggestions' kind); none for a typed tag. */
export function suggestedKind(picked?: TagSuggestion): SuggestedKind | undefined {
  if (!picked) return undefined
  if (picked.kind === "Character") return "character"
  if (picked.kind === "Artist") return "artist"
  if (picked.kind === "Series") return "copyright"
  if (picked.kind === "Meta") return "meta"
  return picked.kind ? undefined : "general"
}

/** Two spellings of one tag: case, underscores and spacing aside. */
const sameTagName = (a: string, b: string) => normalizeTagForPack(a) === normalizeTagForPack(b)

/**
 * What the autocomplete said `tag` is, when it said anything: the picked suggestion speaks for its
 * own tag only. A name typed in full in Who without picking it counts as picked when Who offered
 * it (Who offers only characters), so "loona (helluva boss)" + Enter is a character too.
 */
export function suggestedKindFor(
  tag: string,
  typedIn: SlotId,
  picked: TagSuggestion | undefined,
  offered: readonly TagSuggestion[],
): SuggestedKind | undefined {
  const said = picked ?? (typedIn === "who" ? offered.find((s) => sameTagName(s.name, tag)) : undefined)
  return said && sameTagName(said.name, tag) ? suggestedKind(said) : undefined
}
