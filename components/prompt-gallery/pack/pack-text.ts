/** The words and small rules the pack's components share, so each component file exports only components. */
import type { ChangesAxis } from "@/lib/pack/brief"
import type { InventedScenesStatus } from "@/hooks/use-invented-scenes"
import type { FitNote } from "@/lib/pack/brief-pack"
import type { PackPeople } from "@/lib/pack/scene/scene-pool"
import type { SendAllState } from "@/lib/pack/pack-comfy-send"
import { companionsLabel } from "./slots"

export const MIN_PROMPTS = 1
export const MAX_PROMPTS = 100

/** "Generate 10 prompts"; while generating, "Generating… 4 of 10" (or "Generating…" before the first one). */
export function generateLabel(count: number, generating: boolean, done?: number) {
  if (generating) return done === undefined ? "Generating…" : `Generating… ${done} of ${count}`
  return `Generate ${count} ${count === 1 ? "prompt" : "prompts"}`
}

/** Why Generate can't run yet. */
export const BLOCKED = {
  noCharacter: "Pick a character first",
  roles: "Choose Girl or Boy for each character",
  waiting: "Waiting for scenes",
  noScenes: "No scenes to make prompts from. Try changing what they're doing.",
  /** Where this site has the scene model, the same with the way out it offers. */
  noScenesInvent: "No scenes to make prompts from. Add invented scenes, or change what they're doing.",
  /** No character named, only a look: invented scenes can make the pack. */
  noCharacterInvent: "Pick a character, or turn on Invented scenes to use your own character",
} as const

export const BUILDER_TEXT = {
  title: "Pack",
  close: "Close pack",
  closeHint: "Close. Your pack stays here until you start a new one.",
  newPack: "New pack",
  newPackHint: "Start another pack from a card, a prompt or a character",
  cardOutfit: "Use this card's outfit",
  cardPose: "Poses like this card",
  ratingMenu: "Content rating",
  /** The site menu, worded as the gallery's own. */
  providerMenu: "Search posts from",
  providerNeedsConsent: "Choose it in the gallery first to confirm adult content",
  providerNoSensitive: "Safe only: no sensitive rating there",
  providerChanged: (site: string) => `Now searching ${site}`,
  /** `lend`: posts of the donor searches; `all` once the site has no more for these searches. */
  loadedFrom: (posts: number, site: string, all: boolean, lend = 0) => {
    const lending = lend > 0 ? `, plus ${lend} that only lend clothes or places` : ""
    return all
      ? `from all ${posts} matching ${posts === 1 ? "post" : "posts"} on ${site}${lending}`
      : `from ${posts} ${posts === 1 ? "post" : "posts"} on ${site}${lending} so far`
  },
  loadFailed: "Couldn't load the scenes. Check your connection and try again.",
  retry: "Try again",
  rerollFailed: "No other scene is left for this prompt.",
  findMore: "Find more scenes",
  /** On the fit line of a pack saved with scenes left out. */
  putBack: (n: number) => `Put back ${n} left-out ${n === 1 ? "scene" : "scenes"}`,
  putBackDone: (n: number) => `Put back ${n} ${n === 1 ? "scene" : "scenes"}`,
  howItSearches: "How it searches",
  generatingSpoken: "Making the prompts",
  busySource: "Generate again first: the pack was made with another site or rating",
  busyReloading: "Wait for the scenes to load",
  busyRunning: "Wait for the prompts to update",
  resultsLabel: "Prompts",
  convertFailed: "Couldn't load the prompt converter, so the prompts were copied as tags. Check your connection and try again.",
  convertFailedSend: "Couldn't load the prompt converter, so the prompts were sent as tags. Check your connection and try again.",
} as const

/** What a correction from the results did, for the notice with Undo. */
export const CORRECTION_TEXT = {
  never: (tag: string, changed: number) =>
    changed === 0 ? `No prompt had ${tag}` : `Removed ${tag} from ${changed} ${changed === 1 ? "prompt" : "prompts"}`,
  always: (tag: string, changed: number) =>
    changed === 0 ? `${tag} was already in every prompt` : `Added ${tag} to ${changed} ${changed === 1 ? "prompt" : "prompts"}`,
  lockedKeep: (n: number) => `${n} locked ${n === 1 ? "prompt still has" : "prompts still have"} it`,
  /** Rows locked when the pack was made and unlocked since: a correction doesn't remake them. */
  olderKeep: (n: number) => `${n} earlier ${n === 1 ? "prompt still has" : "prompts still have"} it. Generate again to update ${n === 1 ? "it" : "them"}`,
  /** A look tag of a pack with several characters whose owner the prompt doesn't say. */
  lookWhose: (tag: string) => `${tag} belongs to one character. Add it under Who, next to that character.`,
  working: "Updating the prompts…",
} as const

/** After Copy all, when what was copied isn't the whole, current pack. */
export function copyNoteText({ missing, stale }: { missing: number; stale: boolean }): string | undefined {
  const parts = [
    missing > 0 ? `${missing} ${missing === 1 ? "prompt is" : "prompts are"} missing.` : null,
    stale ? "These were made before your last changes to the pack." : null,
  ].filter(Boolean)
  return parts.length > 0 ? parts.join(" ") : undefined
}

/** The size option of Copy all, worded as the classic builder's. */
export const SIZE_TEXT = {
  option: "Add size as [WIDTHxHEIGHT]",
  optionDetail: "For the extension's Import List. Taken from the post each prompt's scene came from.",
  copyAll: "Copy all with size",
  menu: "Copy options",
  rowLabel: "Suggested size",
  unsized: (n: number) => `${n} ${n === 1 ? "prompt has" : "prompts have"} no size and ${n === 1 ? "was" : "were"} copied without one.`,
} as const

/** Under Wearing: what it does to the character's own clothes. */
export const WEARING_TEXT = {
  anyKind: "Each prompt gets its own kind of it, in place of the usual outfit",
  exact: "Replaces the usual outfit",
  styles: "Each prompt wears a different outfit from the library",
  /** Only "Outfits from the posts" in Wearing. */
  postsStyle: "Each prompt wears a different outfit from the posts",
  picked: "Each prompt wears one of the outfits you picked",
  /** A one-part pack where only the outfit changes. */
  changes: "Each prompt takes its outfit from another scene",
} as const

// The style made of the posts' own outfits (POSTS_OUTFIT_STYLE in lib/pack/brief-pack.ts).
const POSTS_STYLE = "posts"
export const isPostsStyle = (style: string) => style === POSTS_STYLE
const capitalized = (style: string) => style.charAt(0).toUpperCase() + style.slice(1)

/** The outfit library's styles as Wearing offers them, and the posts' outfits as one more: a whole outfit of the style per prompt. */
export const STYLE_TEXT = {
  name: (style: string) => (isPostsStyle(style) ? "From the posts" : capitalized(style)),
  count: (n: number) => `${n} ${n === 1 ? "outfit" : "outfits"}`,
  chip: (style: string) => (isPostsStyle(style) ? "Outfits from the posts" : `${capitalized(style)} outfits`),
  /** The chip with some outfits picked by hand: "3 summer outfits", "3 outfits from the posts". */
  picked: (style: string, n: number) =>
    isPostsStyle(style) ? `${n} ${n === 1 ? "outfit" : "outfits"} from the posts` : `${n} ${style} ${n === 1 ? "outfit" : "outfits"}`,
  notAtRating: "Not used at the Safe rating",
  /** The posts' style while the posts show no outfit to take. */
  noPostsOutfits: "No outfits in the posts yet",
  unused: (styles: readonly string[]) =>
    `${styles.map((s) => `${s.charAt(0).toUpperCase() + s.slice(1)} outfits`).join(" and ")} ${styles.length === 1 ? "isn't" : "aren't"} used at the Safe rating.`,
} as const

/** "4 prompts missing" beside the results, when the pack came out short. */
export const missingText = (missing: number) => `${missing} ${missing === 1 ? "prompt" : "prompts"} missing`

/** The empty brief's examples (BRIEF_EXAMPLES), as the user reads them. */
export const EXAMPLE_TEXT: Readonly<Record<string, { title: string; detail: string }>> = {
  "beach-day": { title: "A day at the beach", detail: "sundress · beach" },
  library: { title: "Sitting in a library", detail: "sitting · library" },
  school: { title: "At school", detail: "school uniform · classroom" },
  outfits: { title: "Same picture, new outfits", detail: "Only the outfit changes" },
}
export const EXAMPLES_HEADING = "Not sure where to start? Try one of these"

/** Heading the prompts' column on a wide window, before the first prompts: what Generate will make. */
export const PREVIEW_TEXT = {
  label: "What this pack makes",
  /** The brief asks for nothing in particular yet (the folded line's word for it). */
  anything: "Anything",
  hint: (count: number) => (count === 1 ? "Your prompt will show up here." : `Your ${count} prompts will show up here.`),
} as const

/** One-time tips, shown the first time each one is useful. */
export const TIP_TEXT = {
  results: "Select a tag in a prompt to put it in every prompt (Always) or keep it out of all of them (Never).",
  dismiss: "Dismiss tip",
} as const

/** Under Others when the make-up has no one besides the characters: the tags stay. */
export const OTHERS_UNUSED = "No one else is in the picture, so these aren't used."

/** What each way into a pack says it brought (shown until the first change). */
export const START_TEXT = {
  cardNamed: "From the card: who's in it.",
  cardUnnamed: "This card has no character tag, so Who has only its look.",
  cardOffers: "Its outfit and pose are offered under Wearing and Doing.",
  prompt: "Your prompt is split across the rows. Tags we don't recognize are under Style.",
  search: "Started from your search.",
  restored: "Your pack is back as you left it.",
  restoredLoading: "Your pack is back as you left it. Re-roll, Always and Never work once its scenes load.",
  restoredDropped: "Your pack is back, but its prompts were too large to save. Press Generate to make them again.",
  searchSkipped: (tags: readonly string[]) => `Search filters left out: ${tags.join(", ")}.`,
} as const

/** The pack's content ratings, as the rating menu names them. */
export const RATING_OPTIONS = [
  { value: "sfw", label: "Safe" },
  { value: "questionable", label: "Questionable" },
  { value: "explicit", label: "Explicit" },
  { value: "both", label: "Questionable and explicit" },
] as const

export const COPY_FAILED = "Couldn't copy. Select the text and copy it yourself."

/** Send to ComfyUI in a pack, shown only while ComfyUI mode is on. */
export const SEND_TEXT = {
  row: (n: number) => `Send prompt ${n} to ComfyUI`,
  rowTitle: "Send to ComfyUI",
  allLabel: "Send all prompts to ComfyUI",
} as const

/**
 * Send all's button: "Send all", "Sending 3 of 10", "Sent 10", "Sent 4 of 10" when it stopped,
 * or "Not sent" when none went (ComfyUI's own message says why).
 */
export function sendAllLabel(state: SendAllState): string {
  switch (state.kind) {
    case "idle":
      return "Send all"
    case "sending":
      return `Sending ${Math.min(state.done + 1, state.total)} of ${state.total}`
    case "ended":
      if (state.sent === state.total) return `Sent ${state.total}`
      return state.sent === 0 ? "Not sent" : `Sent ${state.sent} of ${state.total}`
  }
}

/** Under Send all when it stopped partway (the message that says why is the ComfyUI one). */
export function sendAllNote(state: SendAllState): string | null {
  if (state.kind !== "ended" || state.sent === 0 || state.sent >= state.total) return null
  const left = state.total - state.sent
  return `${left} ${left === 1 ? "prompt wasn't" : "prompts weren't"} sent.`
}

/** What a screen reader hears about Send all. */
export function sendAllAnnouncement(state: SendAllState): string {
  switch (state.kind) {
    case "idle":
      return ""
    case "sending":
      return `Sending ${state.total} ${state.total === 1 ? "prompt" : "prompts"} to ComfyUI`
    case "ended": {
      const note = sendAllNote(state)
      const head = state.sent === state.total
        ? `Sent ${state.total} ${state.total === 1 ? "prompt" : "prompts"} to ComfyUI`
        : state.sent === 0
          ? "No prompts were sent to ComfyUI"
          : `Sent ${state.sent} of ${state.total} prompts to ComfyUI`
      return note ? `${head}. ${note}` : head
    }
  }
}

export const CHANGES_OPTIONS: ReadonlyArray<{ value: ChangesAxis; label: string; explain: string }> = [
  { value: "scene", label: "Whole scene", explain: "Each prompt comes from a different scene." },
  { value: "outfit", label: "Only the outfit", explain: "Same pose and place in every prompt; the outfit changes." },
  { value: "pose", label: "Only the pose", explain: "Same outfit and place in every prompt; the pose changes." },
  { value: "place", label: "Only the place", explain: "Same outfit and pose in every prompt; the place changes." },
  { value: "expression", label: "Only the expression", explain: "Everything stays the same except the expression." },
]

export const peopleKey = (p: PackPeople) => `${p.girls}g${p.boys}b`

/** Never and Style: the tags every new pack starts with, set from a row on purpose. */
export const DEFAULTS_TEXT = {
  use: "Use in new packs",
  clear: "Start new packs empty",
  useHint: "New packs start with these tags in this row",
  markHint: "In new packs. Select to remove it from new packs",
  removeOne: (tag: string) => `Remove ${tag} from new packs`,
  saved: (row: string) => `New packs start with these in ${row}.`,
  cleared: (row: string) => `New packs start with ${row} empty.`,
  removed: (tag: string) => `${tag} removed from new packs.`,
} as const

/** A pairing or a focus typed in a row ("hetero"): who is in the picture sets it. */
export const COMPOSITION_TEXT = {
  setByPeople: (tag: string) => `${tag} is set by who's in the picture, under People.`,
} as const

/** People with several make-ups marked. */
export const PEOPLE_TEXT = {
  noRoom: "No room for the characters",
  lastOne: "A pack needs at least one",
  axis: "The scene that repeats sets who's in the picture",
} as const

/** The line under People when the requested pose needs company: "This pose needs 2 people". */
export const poseNeedsText = (people: number) => `This pose needs ${people} people`

/** What the pack wears while Wearing has no chips: the outfit menu's choices. */
export type OutfitSource =
  | { kind: "scene" }
  | { kind: "usual" }
  | { kind: "official"; name: string }

export const OUTFIT_KIND_LABEL = {
  scene: "Each scene's outfit",
  usual: "Usual outfit",
} as const

/** What an empty Wearing field reads: "Each scene's outfit", "Usual outfit", or the official outfit's name. */
export function outfitSourceLabel(source: OutfitSource): string {
  return source.kind === "official" ? source.name : OUTFIT_KIND_LABEL[source.kind]
}

export const outfitKey = (s: OutfitSource) => (s.kind === "official" ? `official:${s.name}` : s.kind)

export function outfitFromKey(key: string): OutfitSource {
  if (key.startsWith("official:")) return { kind: "official", name: key.slice("official:".length) }
  return { kind: key === "usual" ? "usual" : "scene" }
}

/** The menu on an empty Wearing field. */
export const OUTFIT_MENU_TEXT = {
  /** The menu button's name for screen readers. */
  button: (current: string) => `Outfit when Wearing is empty: ${current}`,
  heading: "When nothing is written here",
  official: "Official outfits",
} as const

/** How much of each library outfit goes in a prompt, set in Wearing while it has a style chip. */
/** Choosing outfits of a library style by hand, beside Wearing. */
export const OUTFIT_PICK_TEXT = {
  open: "Choose outfits",
  openSpoken: "Choose which library outfits the pack uses",
  hint: "Each prompt wears one of the outfits you pick. With none picked, it can wear any of them.",
  search: "Search by garment",
  searchSpoken: (style: string) => `Search ${style} outfits by garment`,
  all: (n: number) => `Use all ${n}`,
  count: (picked: number, total: number) => (picked === 0 ? `All ${total} outfits` : `${picked} of ${total} picked`),
  none: (query: string) => `No outfits with "${query}".`,
  more: (shown: number, total: number) => `Showing ${shown} of ${total}. Search to find the rest.`,
} as const

export const OUTFIT_DETAIL_TEXT = {
  heading: "From each library outfit",
  button: (current: string) => `Library outfit detail: ${current}`,
  options: [
    { value: "simple", label: "Main pieces", hint: "Top, bottom and shoes" },
    { value: "full", label: "Full outfit", hint: "Plus legwear, bag and jewelry" },
  ],
} as const

export const BACKGROUND_TEXT = {
  heading: "Background",
  button: (current: string) => `Background: ${current}`,
  options: [
    { value: "detailed", label: "Detailed backgrounds", hint: "A place, light and mood that fit each scene" },
    { value: "scene", label: "Original backgrounds", hint: "Each scene's own background, plain ones too" },
  ],
} as const

/** One sentence of the fit line; the offer of sensitive pictures carries what accepting it does. */
export type FitState =
  | Exclude<FitNote, { kind: "few-rated" | "paused" }>
  /** Few scenes at the safe content rating; the user can allow the next one. */
  | { kind: "few-rated"; onInclude: () => void }
  /** Fetching stopped at the pace limit; `waiting` while it cools down. */
  | { kind: "paused"; onLoadMore: () => void; waiting: boolean; nothingNew?: boolean }

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
/** An outfit of the styles a fit note names: "summer outfit", "outfit from the posts", "summer outfit or one from the posts". */
const styledOutfit = (what: string, fromPosts?: boolean) =>
  !fromPosts ? `${what} outfit` : what ? `${what} outfit or one from the posts` : "outfit from the posts"
/** `n` of them: "3 summer outfits", "3 outfits from the posts", "3 summer outfits or ones from the posts". */
const styledOutfits = (n: number, what: string, fromPosts?: boolean) =>
  !fromPosts ? plural(n, `${what} outfit`) : what ? `${plural(n, `${what} outfit`)} or ones from the posts` : `${plural(n, "outfit")} from the posts`

function shortText(state: Extract<FitState, { kind: "short" }>): string {
  if (state.scenes === 0) return state.what ? `No scene has ${state.what}` : "No scenes found"
  const lead = `${state.made} of ${state.asked}`
  if (!state.what) return `${lead}: only ${plural(state.scenes, "scene")} found`
  return `${lead}: only ${plural(state.scenes, "scene")} ${state.scenes === 1 ? "has" : "have"} ${state.what}`
}

function fitSentence(state: FitState): string {
  switch (state.kind) {
    case "finding":
      return `Finding scenes… ${state.found} so far`
    case "fit":
      return `${plural(state.scenes, "scene")} ${state.scenes === 1 ? "fits" : "fit"}`
    case "few-rated":
      return "Few general-rated pictures. Include sensitive ones?"
    case "reuse":
      return `Only ${plural(state.scenes, "scene")}: ${plural(state.reused, "prompt")} ${state.done ? "reuse" : "will reuse"} a scene`
    case "similar":
      return `Also using: ${state.tag}`
    case "short":
      return shortText(state)
    case "imposed":
      return state.done
        ? `Added ${state.tag} to ${plural(state.prompts, "scene")} that didn't have it`
        : `${plural(state.prompts, "prompt")} will add ${state.tag} to a scene that doesn't have it`
    case "no-pose-here": {
      const who = companionsLabel(state.people, state.cast)
      const others = state.scenes > 0 ? `. ${plural(state.scenes, "scene")} with other people ${state.scenes === 1 ? "has" : "have"} it` : ""
      return `${who}: no scene has ${state.what}${others}`
    }
    case "needs-company":
      return `${state.tag} needs two people, but ${plural(state.prompts, "prompt")} ${state.prompts === 1 ? "shows" : "show"} one`
    case "dropped":
      return state.reason === "never"
        ? `Left out ${state.tag}: it's also under Never`
        : `Left out ${state.tag}: it doesn't match who's in the picture`
    case "stale":
      return "The pack changed. Generate again to update these prompts."
    case "people-missing": {
      const asked = companionsLabel(state.asked, state.cast)
      const instead = state.using ? ` Using “${companionsLabel(state.using, state.cast)}” instead.` : ""
      return `No scenes for “${asked}”.${instead}`
    }
    case "axis-fit":
      return `${plural(state.variations, state.axis)} ${state.variations === 1 ? "fits" : "fit"} this scene`
    case "finding-variants":
      return `Finding ${state.axis}s that fit this scene…`
    case "people-short-of-cast":
      return "The People option chosen has no room for all your characters. Choose another one."
    case "kept-on-axis": {
      const tags = state.tags.join(", ")
      return `${tags} ${state.tags.length === 1 ? "stays" : "stay"} in every prompt. The rest of the ${state.axis} changes.`
    }
    case "few-variations": {
      const what = state.kept?.length ? `${plural(state.variations, state.axis)} with ${state.kept.join(", ")}` : plural(state.variations, state.axis)
      return `${state.made} of ${state.asked}: only ${what} ${state.variations === 1 ? "fits" : "fit"} this scene`
    }
    case "waiting":
      return "Waiting a few seconds to keep searching"
    case "variety": {
      const kind = state.styles ? styledOutfit(state.what, state.fromPosts) : state.what
      if (state.variants >= state.prompts) {
        return state.role === "where" ? `Each prompt is at a different ${kind}` : `Each prompt wears a different ${kind}`
      }
      return state.styles
        ? `${styledOutfits(state.variants, state.what, state.fromPosts)} across ${plural(state.prompts, "prompt")}`
        : `${plural(state.variants, "kind")} of ${state.what} across ${plural(state.prompts, "prompt")}`
    }
    case "as-written":
      if (state.styles) {
        const source = !state.fromPosts ? "the library has" : state.what ? "there's" : "the posts have"
        return `${plural(state.prompts, "prompt")} ${state.prompts === 1 ? "has" : "have"} no ${styledOutfit(state.what, state.fromPosts)}: ${source} no other one`
      }
      return state.partial
        ? `${plural(state.prompts, "prompt")} ${state.prompts === 1 ? "has" : "have"} only part of ${state.what} from another picture; the rest is as typed`
        : `${plural(state.prompts, "prompt")} ${state.prompts === 1 ? "has" : "have"} ${state.what} as typed: no other kind was found`
    case "condition-supply":
      if (state.styles) {
        if (state.variants > 0) return `Only ${styledOutfits(state.variants, state.what, state.fromPosts)} for ${plural(state.asked, "prompt")}`
        if (!state.fromPosts) return `The library has no ${state.what} outfit for this pack`
        return state.what ? `No ${styledOutfit(state.what, true)} for this pack yet` : "The posts have no outfit for this pack yet"
      }
      return state.variants === 0
        ? `No loaded picture has ${state.what} yet, so it would go as typed`
        : `Only ${plural(state.variants, "kind")} of ${state.what} so far for ${plural(state.asked, "prompt")}`
    case "no-new":
      return state.exhausted ? "No new scenes found. There's nothing more to search." : "No new scenes found on that page."
    case "paused":
      if (state.nothingNew) {
        return state.waiting
          ? "No new scenes on that page. You can search again in a few seconds."
          : "No new scenes on that page. Search again for more."
      }
      return state.waiting
        ? "Paused to avoid too many requests. You can search again in a few seconds."
        : "Paused to avoid too many requests. Search again for more scenes."
  }
}

/** The visible sentence and the shorter one a screen reader hears. */
export function fitText(state: FitState): { text: string; spoken: string } {
  const text = fitSentence(state)
  return { text, spoken: state.kind === "finding" ? "Finding scenes" : state.kind === "finding-variants" ? "Finding variants" : text }
}

/** "Customize prompt" in the builder: the gallery's own prompt settings, shown and edited here. */
export const PROMPT_OPTIONS_TEXT = {
  title: "Customize prompt",
  intro: "The gallery's settings, applied to every prompt. Changing one here changes it in the gallery too. For this pack only, use Also and Never.",
  defaults: "Defaults",
  sizeLabel: "Longest side of sizes",
  sizeHint: "Suggested sizes fit within this, from 512 to 1536 px",
  reinforce: {
    label: "Repeat general tags",
    hint: "Packs only. Puts the general tag before specific clothing and hair tags, like skirt, black skirt. Some models, such as Anima, follow denser prompts better",
  },
} as const

/** What differs from the defaults, for the folded line: "+3 tags · 2 weights · no character names". */
export function promptOptionsSummary(s: {
  added: number
  removed: number
  replaced: number
  weights: number
  weightsPaused: boolean
  includeCharacters: boolean
  smartTagExclusion: boolean
  experimentalPromptRules: boolean
  reinforceTags?: boolean
  maxLongSide: number
  defaultMaxLongSide: number
}): string {
  const parts = [
    s.added > 0 ? `+${plural(s.added, "tag")}` : null,
    s.removed > 0 ? `−${plural(s.removed, "tag")}` : null,
    s.replaced > 0 ? plural(s.replaced, "replace rule") : null,
    s.weights > 0 ? `${plural(s.weights, "weight")}${s.weightsPaused ? " paused" : ""}` : null,
    !s.includeCharacters ? "no character names" : null,
    s.added > 0 && !s.smartTagExclusion ? "keeps every added tag" : null,
    s.experimentalPromptRules ? "experimental rules" : null,
    s.reinforceTags ? "general tags repeated" : null,
    s.maxLongSide !== s.defaultMaxLongSide ? `sizes up to ${s.maxLongSide} px` : null,
  ].filter(Boolean)
  return parts.join(" · ") || PROMPT_OPTIONS_TEXT.defaults
}

/** Who: how two or more characters share the pack. */
export const CAST_MODE_TEXT = {
  label: "How the characters appear",
  together: "Together",
  turns: "One per prompt",
  /** Under Who while each prompt has one of them. */
  turnsNote: "Each prompt shows one of them, taking turns.",
  /** Before a result row's character, for screen readers. */
  rowLabel: "Character",
} as const

/** Who: several characters picked at once, the most posted overall or the ones of a series. */
export const CAST_PICKER_TEXT = {
  /** The button in Who that opens the picker. */
  open: "Add several",
  openSpoken: "Add several characters at once",
  title: "Add several characters",
  sourceLabel: "Where they come from",
  popular: "Popular",
  series: "From a series",
  seriesLabel: "Series",
  seriesPlaceholder: "Type a series, like Genshin Impact",
  seriesCount: (n: number) => (n === 1 ? "1 character" : `${n} characters`),
  seriesNone: "No series by that name.",
  genderLabel: "Gender",
  girls: "Girls",
  boys: "Boys",
  any: "Any",
  countLabel: "How many",
  fewer: "One fewer character",
  more: "One more character",
  orderLabel: "Order",
  random: "Random",
  mostPopular: "Most popular",
  randomHint: "Picked from the most popular, different each time.",
  popularHint: "The most posted ones, in order.",
  /** The names that will be added. */
  previewLabel: "Will add",
  shuffle: "Shuffle",
  shuffleSpoken: "Pick other characters",
  add: (n: number) => (n === 1 ? "Add 1 character" : `Add ${n} characters`),
  /** Under the button: what adding does to the pack. */
  addsTurns: "Each prompt shows one of them.",
  room: (n: number) => (n === 1 ? "Who has room for 1 more." : `Who has room for ${n} more.`),
  full: (max: number) => `Who is full. One per prompt takes up to ${max} characters.`,
  pickSeries: "Type a series to see its characters.",
  none: (gender: "girls" | "boys" | "any", series: string | null) =>
    `No ${gender === "any" ? "characters" : gender} found${series ? ` in ${series}` : ""}. Try another gender.`,
  loading: "Loading characters…",
  failed: "Couldn't load the character list.",
  retry: "Try again",
  /** The entry dialog's way into the picker, and its view. */
  entryLink: "Add several at once: popular ones or from a series",
  entryTitle: "Several characters",
  entryDescription: "Pick them by popularity or by series.",
  start: (n: number) => (n === 1 ? "Start with 1 character" : `Start with ${n} characters`),
} as const

/** Who: a different known character in each prompt, drawn from the popular ones or a series. */
export const RANDOM_CAST_TEXT = {
  /** The button in an empty Who. */
  open: "Random characters",
  openSpoken: "Use a different random character in each prompt",
  title: "Random characters",
  intro: "Each prompt gets a different known character. Generate again draws new ones.",
  auto: "Auto",
  /** What Auto picks, from People. */
  autoHint: (gender: "girls" | "boys" | "any") =>
    gender === "any" ? "Auto: any gender, to fit People." : `Auto: ${gender}, to fit People.`,
  use: "Use random characters",
  update: "Update",
  /** The chip in Who, and where they come from after it. */
  chip: "Random characters",
  detail: (source: string, gender: string) => `${source}, ${gender}`,
  popular: "Popular",
  change: "Change",
  note: "Each prompt gets a different known character. Generate again draws new ones.",
  few: (n: number) => `Only ${n} ${n === 1 ? "character fits" : "characters fit"} these choices, so some prompts repeat them.`,
  /** The source: the visitor's own lists. */
  lists: "My lists",
  listIntro: "Each prompt gets a random character from your list.",
  listDetail: (name: string, count: number) => `${name}, ${CHARACTER_LIST_TEXT.count(count)}`,
  listFew: (n: number) => (n === 1 ? "This list has 1 character, so every prompt uses it." : `This list has ${n} characters, so some prompts repeat them.`),
  listEmpty: "This list is empty. Edit it to add characters.",
} as const

/** The visitor's own lists of characters: choosing one, and the editor. */
export const CHARACTER_LIST_TEXT = {
  choose: "List to use",
  empty: "Make a list of characters, and each prompt gets one of them at random.",
  create: "New list",
  tooMany: (max: number) => `You can keep up to ${max} lists. Delete one to make another.`,
  edit: "Edit list",
  editSpoken: (name: string) => `Edit ${name}`,
  count: (n: number) => (n === 1 ? "1 character" : `${n} characters`),
  /** What a new list is called, with a number after it. */
  defaultName: "List",
  back: "All lists",
  nameLabel: "List name",
  addLabel: "Add characters",
  addPlaceholder: "Type a name, like Tifa",
  addHint: "Or paste several names separated by commas.",
  severalHint: "Press Enter to add them all.",
  noMatch: "No character by that name here. Lists use the same characters as Popular and From a series, so a few are missing.",
  /** Pasted names that match no character. */
  unknown: (names: readonly string[]) =>
    `Couldn't find ${names.slice(0, 5).join(", ")}${names.length > 5 ? ` and ${names.length - 5} more` : ""}.`,
  listFull: (max: number) => `A list holds up to ${max} characters.`,
  saveFailed: "Couldn't save the list. Your browser's storage may be full or blocked.",
  done: "Done",
  remove: "Delete list",
  confirm: (name: string) => `Delete "${name}"? This can't be undone.`,
  keep: "Keep list",
} as const

/** Who with more characters than fit on a line each. */
export const WHO_MANY_TEXT = {
  showLooks: "Show their looks",
  hideLooks: "Hide their looks",
  /** Together isn't offered with more than it holds. */
  togetherLimit: (max: number) => `Together takes up to ${max} characters.`,
  /** Together and full. */
  togetherFull: (max: number) => `Together takes up to ${max} characters. For more, choose One per prompt.`,
  turnsFull: (max: number) => `One per prompt takes up to ${max} characters.`,
  /** More characters than prompts. */
  fewPrompts: (prompts: number, left: number) =>
    `With ${prompts} ${prompts === 1 ? "prompt" : "prompts"}, ${left} of the characters won't appear. Raise the number of prompts to include everyone.`,
} as const

/** "Invented scenes": scenes the scene model writes, in both builders. */
export const INVENTED_TEXT = {
  title: "Invented scenes",
  /** On the fit line of a pack short of scenes: turns the option on. */
  add: "Add invented scenes",
  hint: "Adds scenes written by a small AI model to the pool, for more variety. They aren't real posts, so some may not make sense.",
}

/** Where the invented scenes are; `inPool` counts them after the pool's own filters. */
export function inventedScenesLine(status: InventedScenesStatus, inPool: number): string | null {
  switch (status.phase) {
    case "loading":
      return status.progress === null
        ? "Downloading the model (about 9 MB, only the first time)…"
        : `Downloading the model (about 9 MB, only the first time)… ${Math.round(status.progress * 100)}%`
    case "generating":
      return status.count > 0 ? `${plural(inPool, "invented scene")} in the pool. Writing new ones…` : "Writing scenes…"
    case "ready":
      return `${plural(inPool, "invented scene")} in the pool.`
    case "unavailable":
      return "Invented scenes aren't available on this site."
    case "failed":
      return "Couldn't load the model. Turn this off and on again to retry."
    default:
      return null
  }
}

/** The scene model's hints in the brief (use-scene-model-hints): suggestions under a row, scene ideas, a tag that doesn't fit. */
export const HINT_TEXT = {
  /** Screen readers: the line of suggestions under a row. */
  suggestions: (row: string) => `Suggested tags for ${row}`,
  add: (tag: string, row: string) => `Add ${tag} to ${row}`,
  /** Tooltip of a suggestion. */
  suggestionHint: "Often appears with the rest of this pack",
  /** On a request chip whose tag rarely goes with the others. */
  unusual: "Rarely appears with the rest of this pack",
  /** `name` null: an original character, known by its look. */
  ideasHeading: (name: string | null) => `Scene ideas for ${name ?? "your character"}`,
  moreIdeas: "More ideas",
  getIdeas: (name: string | null) => `Get scene ideas for ${name ?? "your character"}`,
  getIdeasNote: "Downloads a small AI model once (about 9 MB)",
  loading: "Loading the model…",
  failed: "Couldn't load the model. Try again.",
} as const
