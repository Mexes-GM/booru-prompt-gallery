/** The words and small rules the pack's components share, so each component file exports only components. */
import type { ChangesAxis } from "@/lib/pack/brief"
import type { InventedScenesStatus } from "@/hooks/use-invented-scenes"
import type { FitNote } from "@/lib/pack/brief-pack"
import type { PackPeople } from "@/lib/pack/scene/scene-pool"
import type { SendAllState } from "@/lib/pack/pack-comfy-send"
import type { MessageKey } from "@/lib/i18n"
import { tCurrent } from "@/lib/i18n/use-i18n"
import { companionsLabel } from "./slots"

export const MIN_PROMPTS = 1
export const MAX_PROMPTS = 100

type PackUnit =
  | "prompt"
  | "scene"
  | "post"
  | "outfit"
  | "tag"
  | "replaceRule"
  | "weight"
  | "kind"
  | "pose"
  | "place"
  | "expression"
  | "character"
  | "list"
  | "inventedScene"
  | "girl"
  | "boy"

const UNIT_KEYS: Record<PackUnit, { one: MessageKey; many: MessageKey }> = {
  prompt: { one: "pack.unit.prompt.one", many: "pack.unit.prompt.many" },
  scene: { one: "pack.unit.scene.one", many: "pack.unit.scene.many" },
  post: { one: "pack.unit.post.one", many: "pack.unit.post.many" },
  outfit: { one: "pack.unit.outfit.one", many: "pack.unit.outfit.many" },
  tag: { one: "pack.unit.tag.one", many: "pack.unit.tag.many" },
  replaceRule: { one: "pack.unit.replaceRule.one", many: "pack.unit.replaceRule.many" },
  weight: { one: "pack.unit.weight.one", many: "pack.unit.weight.many" },
  kind: { one: "pack.unit.kind.one", many: "pack.unit.kind.many" },
  pose: { one: "pack.unit.pose.one", many: "pack.unit.pose.many" },
  place: { one: "pack.unit.place.one", many: "pack.unit.place.many" },
  expression: { one: "pack.unit.expression.one", many: "pack.unit.expression.many" },
  character: { one: "pack.unit.character.one", many: "pack.unit.character.many" },
  list: { one: "pack.unit.list.one", many: "pack.unit.list.many" },
  inventedScene: { one: "pack.unit.inventedScene.one", many: "pack.unit.inventedScene.many" },
  girl: { one: "pack.unit.girl.one", many: "pack.unit.girl.many" },
  boy: { one: "pack.unit.boy.one", many: "pack.unit.boy.many" },
}

export function countText(n: number, unit: PackUnit): string {
  const keys = UNIT_KEYS[unit]
  return tCurrent(n === 1 ? keys.one : keys.many, { count: n })
}

function unitWords(n: number, unit: PackUnit): string {
  return countText(n, unit).replace(/^\d+\s*/, "")
}

/** "Generate 10 prompts"; while generating, "Generating… 4 of 10" (or "Generating…" before the first one). */
export function generateLabel(count: number, generating: boolean, done?: number) {
  if (generating) {
    return done === undefined
      ? tCurrent("pack.generate.generating")
      : tCurrent("pack.generate.progress", { done, count })
  }
  return tCurrent(count === 1 ? "pack.generate.one" : "pack.generate.many", { count })
}

/** Why Generate can't run yet. */
export const BLOCKED = {
  get roles() {
    return tCurrent("pack.blocked.roles")
  },
  get waiting() {
    return tCurrent("pack.blocked.waiting")
  },
  get noScenes() {
    return tCurrent("pack.blocked.noScenes")
  },
  /** Where this site has the scene model, the same with the way out it offers. */
  get noScenesInvent() {
    return tCurrent("pack.blocked.noScenesInvent")
  },
} as const

export const BUILDER_TEXT = {
  get title() {
    return tCurrent("pack.builder.title")
  },
  get close() {
    return tCurrent("pack.builder.close")
  },
  get closeHint() {
    return tCurrent("pack.builder.closeHint")
  },
  get newPack() {
    return tCurrent("pack.builder.newPack")
  },
  get newPackHint() {
    return tCurrent("pack.builder.newPackHint")
  },
  get cardOutfit() {
    return tCurrent("pack.builder.cardOutfit")
  },
  get cardPose() {
    return tCurrent("pack.builder.cardPose")
  },
  get ratingMenu() {
    return tCurrent("pack.builder.ratingMenu")
  },
  /** The site menu, worded as the gallery's own. */
  get providerMenu() {
    return tCurrent("pack.builder.providerMenu")
  },
  get providerNeedsConsent() {
    return tCurrent("pack.builder.providerNeedsConsent")
  },
  get providerNoSensitive() {
    return tCurrent("pack.builder.providerNoSensitive")
  },
  providerChanged: (site: string) => tCurrent("pack.builder.providerChanged", { site }),
  /** `lend`: posts of the donor searches; `all` once the site has no more for these searches. */
  loadedFrom: (posts: number, site: string, all: boolean, lend = 0) => {
    const lending = lend > 0 ? tCurrent("pack.builder.lending", { count: lend }) : ""
    const key: MessageKey = all
      ? posts === 1
        ? "pack.builder.loadedAll.one"
        : "pack.builder.loadedAll.many"
      : posts === 1
        ? "pack.builder.loadedSoFar.one"
        : "pack.builder.loadedSoFar.many"
    return tCurrent(key, { posts, site, lending })
  },
  get loadFailed() {
    return tCurrent("pack.builder.loadFailed")
  },
  get retry() {
    return tCurrent("pack.builder.retry")
  },
  get rerollFailed() {
    return tCurrent("pack.builder.rerollFailed")
  },
  get findMore() {
    return tCurrent("pack.builder.findMore")
  },
  /** On the fit line of a pack saved with scenes left out. */
  putBack: (n: number) =>
    tCurrent(n === 1 ? "pack.builder.putBack.one" : "pack.builder.putBack.many", { count: n }),
  putBackDone: (n: number) =>
    tCurrent(n === 1 ? "pack.builder.putBackDone.one" : "pack.builder.putBackDone.many", {
      count: n,
    }),
  get howItSearches() {
    return tCurrent("pack.builder.howItSearches")
  },
  get generatingSpoken() {
    return tCurrent("pack.builder.generatingSpoken")
  },
  get busySource() {
    return tCurrent("pack.builder.busySource")
  },
  get busyReloading() {
    return tCurrent("pack.builder.busyReloading")
  },
  get busyRunning() {
    return tCurrent("pack.builder.busyRunning")
  },
  get resultsLabel() {
    return tCurrent("pack.builder.resultsLabel")
  },
  get convertFailed() {
    return tCurrent("pack.builder.convertFailed")
  },
  get convertFailedSend() {
    return tCurrent("pack.builder.convertFailedSend")
  },
} as const

/** What a correction from the results did, for the notice with Undo. */
export const CORRECTION_TEXT = {
  never: (tag: string, changed: number) =>
    changed === 0
      ? tCurrent("pack.correction.neverNone", { tag })
      : tCurrent(changed === 1 ? "pack.correction.neverOne" : "pack.correction.neverMany", {
          tag,
          count: changed,
        }),
  always: (tag: string, changed: number) =>
    changed === 0
      ? tCurrent("pack.correction.alwaysAlready", { tag })
      : tCurrent(changed === 1 ? "pack.correction.alwaysOne" : "pack.correction.alwaysMany", {
          tag,
          count: changed,
        }),
  lockedKeep: (n: number) =>
    tCurrent(n === 1 ? "pack.correction.lockedKeepOne" : "pack.correction.lockedKeepMany", {
      count: n,
    }),
  /** Rows locked when the pack was made and unlocked since: a correction doesn't remake them. */
  olderKeep: (n: number) =>
    tCurrent(n === 1 ? "pack.correction.olderKeepOne" : "pack.correction.olderKeepMany", {
      count: n,
    }),
  /** A look tag of a pack with several characters whose owner the prompt doesn't say. */
  lookWhose: (tag: string) => tCurrent("pack.correction.lookWhose", { tag }),
  get working() {
    return tCurrent("pack.correction.working")
  },
} as const

/** After Copy all, when what was copied isn't the whole, current pack. */
export function copyNoteText({ missing, stale }: { missing: number; stale: boolean }): string | undefined {
  const parts = [
    missing > 0
      ? tCurrent(missing === 1 ? "pack.copyNote.missingOne" : "pack.copyNote.missingMany", {
          count: missing,
        })
      : null,
    stale ? tCurrent("pack.copyNote.stale") : null,
  ].filter(Boolean)
  return parts.length > 0 ? parts.join(" ") : undefined
}

/** The size option of Copy all, worded as the classic builder's. */
export const SIZE_TEXT = {
  get option() {
    return tCurrent("pack.size.option")
  },
  get optionDetail() {
    return tCurrent("pack.size.optionDetail")
  },
  get copyAll() {
    return tCurrent("pack.size.copyAll")
  },
  get menu() {
    return tCurrent("pack.size.menu")
  },
  get rowLabel() {
    return tCurrent("pack.size.rowLabel")
  },
  unsized: (n: number) =>
    tCurrent(n === 1 ? "pack.size.unsized.one" : "pack.size.unsized.many", { count: n }),
} as const

/** Under Wearing: what it does to the character's own clothes. */
export const WEARING_TEXT = {
  get anyKind() {
    return tCurrent("pack.wearing.anyKind")
  },
  get exact() {
    return tCurrent("pack.wearing.exact")
  },
  get styles() {
    return tCurrent("pack.wearing.styles")
  },
  /** Only "Outfits from the posts" in Wearing. */
  get postsStyle() {
    return tCurrent("pack.wearing.postsStyle")
  },
  get picked() {
    return tCurrent("pack.wearing.picked")
  },
  /** A one-part pack where only the outfit changes. */
  get changes() {
    return tCurrent("pack.wearing.changes")
  },
} as const

// The style made of the posts' own outfits (POSTS_OUTFIT_STYLE in lib/pack/brief-pack.ts).
const POSTS_STYLE = "posts"
export const isPostsStyle = (style: string) => style === POSTS_STYLE
const STYLE_NAME_KEYS: Record<string, MessageKey> = {
  spring: "pack.style.spring",
  summer: "pack.style.summer",
  autumn: "pack.style.autumn",
  winter: "pack.style.winter",
  party: "pack.style.party",
  swimwear: "pack.style.swimwear",
  lingerie: "pack.style.lingerie",
  sexy: "pack.style.sexy",
}
const styleName = (style: string) =>
  isPostsStyle(style)
    ? tCurrent("pack.style.posts")
    : STYLE_NAME_KEYS[style]
      ? tCurrent(STYLE_NAME_KEYS[style])
      : style
/** "a, b and c" in the interface language (Spanish "y" becomes "e" before an i sound: "Asuka e Illya"). */
export function listOf(items: readonly string[]): string {
  if (items.length <= 1) return items.join("")
  const last = items[items.length - 1]
  const and = tCurrent("pack.people.and")
  return `${items.slice(0, -1).join(tCurrent("common.listJoin"))}${and === " y " && /^h?i(?![ae])/i.test(last) ? " e " : and}${last}`
}
/** The tags of a fit note ("beach and night") or its "this pose": the engine writes the joining words in English. */
const tagsWords = (what: string) =>
  what === "this pose" || what === "these poses"
    ? tCurrent(what === "this pose" ? "pack.fit.thisPose" : "pack.fit.thesePoses")
    : listOf(what.split(/, | and /))
/** The styles of a fit note ("summer and winter", the engine's English) as the interface names them. */
const stylesWords = (what: string) =>
  what && listOf(what.split(/, | and /).map((style) => styleName(style).toLowerCase()))

/** The outfit library's styles as Wearing offers them, and the posts' outfits as one more: a whole outfit of the style per prompt. */
export const STYLE_TEXT = {
  name: styleName,
  count: (n: number) =>
    tCurrent(n === 1 ? "pack.unit.outfit.one" : "pack.unit.outfit.many", { count: n }),
  chip: (style: string) =>
    isPostsStyle(style)
      ? tCurrent("pack.style.postsChip")
      : tCurrent("pack.style.chip", { style: styleName(style) }),
  /** The chip with some outfits picked by hand: "3 summer outfits", "3 outfits from the posts". */
  picked: (style: string, n: number) =>
    isPostsStyle(style)
      ? tCurrent(n === 1 ? "pack.style.pickedPostsOne" : "pack.style.pickedPostsMany", { count: n })
      : tCurrent(n === 1 ? "pack.style.pickedStyleOne" : "pack.style.pickedStyleMany", {
          count: n,
          style: styleName(style),
        }),
  get notAtRating() {
    return tCurrent("pack.style.notAtRating")
  },
  /** The posts' style while the posts show no outfit to take. */
  get noPostsOutfits() {
    return tCurrent("pack.style.noPosts")
  },
  unused: (styles: readonly string[]) =>
    tCurrent(styles.length === 1 ? "pack.style.unusedOne" : "pack.style.unusedMany", {
      styles: listOf(styles.map((s) => tCurrent("pack.style.chip", { style: styleName(s) }))),
    }),
} as const

/** "4 prompts missing" beside the results, when the pack came out short. */
export const missingText = (missing: number) =>
  tCurrent(missing === 1 ? "pack.missing.one" : "pack.missing.many", { count: missing })

/** The empty brief's examples (BRIEF_EXAMPLES), as the user reads them. */
export const EXAMPLE_TEXT: Readonly<Record<string, { title: string; detail: string }>> = {
  "beach-day": {
    get title() {
      return tCurrent("pack.example.beachDay.title")
    },
    get detail() {
      return tCurrent("pack.example.beachDay.detail")
    },
  },
  library: {
    get title() {
      return tCurrent("pack.example.library.title")
    },
    get detail() {
      return tCurrent("pack.example.library.detail")
    },
  },
  school: {
    get title() {
      return tCurrent("pack.example.school.title")
    },
    get detail() {
      return tCurrent("pack.example.school.detail")
    },
  },
  outfits: {
    get title() {
      return tCurrent("pack.example.outfits.title")
    },
    get detail() {
      return tCurrent("pack.example.outfits.detail")
    },
  },
}
export function examplesHeading() {
  return tCurrent("pack.example.heading")
}

/** Heading the prompts' column on a wide window, before the first prompts: what Generate will make. */
export const PREVIEW_TEXT = {
  get label() {
    return tCurrent("pack.preview.label")
  },
  /** The brief asks for nothing in particular yet (the folded line's word for it). */
  get anything() {
    return tCurrent("pack.preview.anything")
  },
  hint: (count: number) =>
    count === 1
      ? tCurrent("pack.preview.hintOne")
      : tCurrent("pack.preview.hintMany", { count }),
} as const

/** One-time tips, shown the first time each one is useful. */
export const TIP_TEXT = {
  get results() {
    return tCurrent("pack.tip.results")
  },
  get dismiss() {
    return tCurrent("pack.tip.dismiss")
  },
} as const

/** Under Others when the make-up has no one besides the characters: the tags stay. */
export function othersUnused() {
  return tCurrent("pack.othersUnused")
}

/** What each way into a pack says it brought (shown until the first change). */
/** The parts of a pack that can stay the same or vary (PromptPart). */
export const PART_TEXT = {
  get outfit() { return tCurrent("pack.part.outfit") },
  get pose() { return tCurrent("pack.part.pose") },
  get place() { return tCurrent("pack.part.place") },
} as const

/** Beside a row whose tags are in every prompt, and the chip that brings set-aside ones back. */
export const VARY_TEXT = {
  get action() { return tCurrent("pack.vary.action") },
  get hint() { return tCurrent("pack.vary.hint") },
  get keep() { return tCurrent("pack.vary.keep") },
} as const

export const START_TEXT = {
  get cardNamed() {
    return tCurrent("pack.start.cardNamed")
  },
  get cardUnnamed() {
    return tCurrent("pack.start.cardUnnamed")
  },
  get cardOffers() {
    return tCurrent("pack.start.cardOffers")
  },
  get prompt() {
    return tCurrent("pack.start.prompt")
  },
  get search() {
    return tCurrent("pack.start.search")
  },
  get restored() {
    return tCurrent("pack.start.restored")
  },
  get restoredLoading() {
    return tCurrent("pack.start.restoredLoading")
  },
  get restoredDropped() {
    return tCurrent("pack.start.restoredDropped")
  },
  searchSkipped: (tags: readonly string[]) =>
    tCurrent("pack.start.searchSkipped", { tags: tags.join(", ") }),
} as const

/** The pack's content ratings, as the rating menu names them. */
export const RATING_OPTIONS = [
  { value: "sfw", get label() { return tCurrent("pack.rating.safe") } },
  { value: "questionable", get label() { return tCurrent("pack.rating.questionable") } },
  { value: "explicit", get label() { return tCurrent("pack.rating.explicit") } },
  { value: "both", get label() { return tCurrent("pack.rating.both") } },
] as const

export function copyFailed() {
  return tCurrent("pack.copy.failed")
}

/** Send to ComfyUI in a pack, shown only while ComfyUI mode is on. */
export const SEND_TEXT = {
  row: (n: number) => tCurrent("pack.send.row", { count: n }),
  get rowTitle() {
    return tCurrent("pack.send.rowTitle")
  },
  get allLabel() {
    return tCurrent("pack.send.allLabel")
  },
} as const

/**
 * Send all's button: "Send all", "Sending 3 of 10", "Sent 10", "Sent 4 of 10" when it stopped,
 * or "Not sent" when none went (ComfyUI's own message says why).
 */
export function sendAllLabel(state: SendAllState): string {
  switch (state.kind) {
    case "idle":
      return tCurrent("pack.send.all")
    case "sending":
      return tCurrent("pack.send.sending", {
        done: Math.min(state.done + 1, state.total),
        total: state.total,
      })
    case "ended":
      if (state.sent === state.total) return tCurrent("pack.send.sent", { total: state.total })
      return state.sent === 0
        ? tCurrent("pack.send.notSent")
        : tCurrent("pack.send.sentPartial", { sent: state.sent, total: state.total })
  }
}

/** Under Send all when it stopped partway (the message that says why is the ComfyUI one). */
export function sendAllNote(state: SendAllState): string | null {
  if (state.kind !== "ended" || state.sent === 0 || state.sent >= state.total) return null
  const left = state.total - state.sent
  return tCurrent(left === 1 ? "pack.send.noteOne" : "pack.send.noteMany", { count: left })
}

/** What a screen reader hears about Send all. */
export function sendAllAnnouncement(state: SendAllState): string {
  switch (state.kind) {
    case "idle":
      return ""
    case "sending":
      return tCurrent(
        state.total === 1 ? "pack.send.announceSendingOne" : "pack.send.announceSendingMany",
        { count: state.total },
      )
    case "ended": {
      const note = sendAllNote(state)
      const head = state.sent === state.total
        ? tCurrent(
            state.total === 1 ? "pack.send.announceSentOne" : "pack.send.announceSentMany",
            { count: state.total },
          )
        : state.sent === 0
          ? tCurrent("pack.send.announceNone")
          : tCurrent("pack.send.announcePartial", { sent: state.sent, total: state.total })
      return note ? `${head}${tCurrent("common.sentenceJoin")}${note}` : head
    }
  }
}

export const CHANGES_OPTIONS: ReadonlyArray<{ value: ChangesAxis; label: string; explain: string }> = [
  { value: "scene", get label() { return tCurrent("pack.changes.scene.label") }, get explain() { return tCurrent("pack.changes.scene.explain") } },
  { value: "outfit", get label() { return tCurrent("pack.changes.outfit.label") }, get explain() { return tCurrent("pack.changes.outfit.explain") } },
  { value: "pose", get label() { return tCurrent("pack.changes.pose.label") }, get explain() { return tCurrent("pack.changes.pose.explain") } },
  { value: "place", get label() { return tCurrent("pack.changes.place.label") }, get explain() { return tCurrent("pack.changes.place.explain") } },
  { value: "expression", get label() { return tCurrent("pack.changes.expression.label") }, get explain() { return tCurrent("pack.changes.expression.explain") } },
]

export const peopleKey = (p: PackPeople) => `${p.girls}g${p.boys}b`

/** Never and Style: the tags every new pack starts with, set from a row on purpose. */
export const DEFAULTS_TEXT = {
  get use() { return tCurrent("pack.defaults.use") },
  get clear() { return tCurrent("pack.defaults.clear") },
  get useHint() { return tCurrent("pack.defaults.useHint") },
  get markHint() { return tCurrent("pack.defaults.markHint") },
  removeOne: (tag: string) => tCurrent("pack.defaults.removeOne", { tag }),
  saved: (row: string) => tCurrent("pack.defaults.saved", { row }),
  cleared: (row: string) => tCurrent("pack.defaults.cleared", { row }),
  removed: (tag: string) => tCurrent("pack.defaults.removed", { tag }),
} as const

/** A pairing or a focus typed in a row ("hetero"): who is in the picture sets it. */
export const COMPOSITION_TEXT = {
  setByPeople: (tag: string) => tCurrent("pack.composition.setByPeople", { tag }),
} as const

/** People with several make-ups marked. */
export const PEOPLE_TEXT = {
  get noRoom() { return tCurrent("pack.people.noRoom") },
  get lastOne() { return tCurrent("pack.people.lastOne") },
  get axis() { return tCurrent("pack.people.axis") },
} as const

/** The line under People when the requested pose needs company: "This pose needs 2 people". */
export const poseNeedsText = (people: number) => tCurrent("pack.people.poseNeeds", { count: people })

/** What the pack wears while Wearing has no chips: the outfit menu's choices. */
export type OutfitSource =
  | { kind: "scene" }
  | { kind: "usual" }
  | { kind: "official"; name: string }

export const OUTFIT_KIND_LABEL = {
  get scene() { return tCurrent("pack.outfit.scene") },
  get usual() { return tCurrent("pack.outfit.usual") },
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
  button: (current: string) => tCurrent("pack.outfit.menuButton", { current }),
  get heading() { return tCurrent("pack.outfit.menuHeading") },
  get official() { return tCurrent("pack.outfit.official") },
} as const

/** How much of each library outfit goes in a prompt, set in Wearing while it has a style chip. */
/** Choosing outfits of a library style by hand, beside Wearing. */
export const OUTFIT_PICK_TEXT = {
  get open() { return tCurrent("pack.outfit.pick.open") },
  get openSpoken() { return tCurrent("pack.outfit.pick.openSpoken") },
  get hint() { return tCurrent("pack.outfit.pick.hint") },
  get search() { return tCurrent("pack.outfit.pick.search") },
  searchSpoken: (style: string) =>
    tCurrent("pack.outfit.pick.searchSpoken", { style: styleName(style) }),
  all: (n: number) => tCurrent("pack.outfit.pick.all", { count: n }),
  count: (picked: number, total: number) =>
    picked === 0
      ? tCurrent("pack.outfit.pick.countAll", { count: total })
      : tCurrent("pack.outfit.pick.countPicked", { picked, total }),
  none: (query: string) => tCurrent("pack.outfit.pick.none", { query }),
  more: (shown: number, total: number) => tCurrent("pack.outfit.pick.more", { shown, total }),
} as const

export const OUTFIT_DETAIL_TEXT = {
  get heading() { return tCurrent("pack.outfit.detail.heading") },
  button: (current: string) => tCurrent("pack.outfit.detail.button", { current }),
  options: [
    { value: "simple", get label() { return tCurrent("pack.outfit.detail.simple") }, get hint() { return tCurrent("pack.outfit.detail.simpleHint") } },
    { value: "full", get label() { return tCurrent("pack.outfit.detail.full") }, get hint() { return tCurrent("pack.outfit.detail.fullHint") } },
  ],
} as const

export const BACKGROUND_TEXT = {
  get heading() { return tCurrent("pack.background.heading") },
  button: (current: string) => tCurrent("pack.background.button", { current }),
  options: [
    { value: "detailed", get label() { return tCurrent("pack.background.detailed") }, get hint() { return tCurrent("pack.background.detailedHint") } },
    { value: "scene", get label() { return tCurrent("pack.background.scene") }, get hint() { return tCurrent("pack.background.sceneHint") } },
  ],
} as const

/** One sentence of the fit line; the offer of sensitive pictures carries what accepting it does. */
export type FitState =
  | Exclude<FitNote, { kind: "few-rated" | "paused" }>
  /** Few scenes at the safe content rating; the user can allow the next one. */
  | { kind: "few-rated"; onInclude: () => void }
  /** Fetching stopped at the pace limit; `waiting` while it cools down. */
  | { kind: "paused"; onLoadMore: () => void; waiting: boolean; nothingNew?: boolean }

/** An outfit of the styles a fit note names: "summer outfit", "outfit from the posts", "summer outfit or one from the posts". */
const styledOutfit = (what: string, fromPosts?: boolean) =>
  !fromPosts
    ? tCurrent("pack.style.outfit", { style: what })
    : what
      ? tCurrent("pack.style.outfitOrPosts", { style: what })
      : tCurrent("pack.style.postsOutfit")
/** `n` of them: "3 summer outfits", "3 outfits from the posts", "3 summer outfits or ones from the posts". */
const styledOutfits = (n: number, what: string, fromPosts?: boolean) =>
{
  if (!what && fromPosts) {
    return tCurrent(n === 1 ? "pack.style.pickedPostsOne" : "pack.style.pickedPostsMany", { count: n })
  }
  const outfits = tCurrent(n === 1 ? "pack.style.pickedStyleOne" : "pack.style.pickedStyleMany", { count: n, style: what })
  return fromPosts ? tCurrent("pack.style.outfitsOrPosts", { outfits }) : outfits
}

const AXIS_UNIT: Record<string, PackUnit> = {
  scene: "scene",
  outfit: "outfit",
  pose: "pose",
  place: "place",
  expression: "expression",
}
const axisWords = (axis: string, n = 2) => unitWords(n, AXIS_UNIT[axis] ?? "kind")

function shortText(state: Extract<FitState, { kind: "short" }>): string {
  if (state.scenes === 0) {
    return state.what
      ? tCurrent("pack.fit.shortNoWhat", { what: tagsWords(state.what) })
      : tCurrent("pack.fit.shortNone")
  }
  if (!state.what) {
    return tCurrent("pack.fit.shortFoundNoWhat", {
      made: state.made,
      asked: state.asked,
      scenes: countText(state.scenes, "scene"),
    })
  }
  return tCurrent("pack.fit.shortFoundWhat", {
    made: state.made,
    asked: state.asked,
    scenes: countText(state.scenes, "scene"),
    verb: tCurrent(state.scenes === 1 ? "pack.fit.hasVerbOne" : "pack.fit.hasVerbMany"),
    what: tagsWords(state.what),
  })
}

function fitSentence(state: FitState): string {
  switch (state.kind) {
    case "finding":
      return tCurrent("pack.fit.finding", { found: state.found })
    case "fit":
      return tCurrent("pack.fit.fit", {
        scenes: countText(state.scenes, "scene"),
        verb: tCurrent(state.scenes === 1 ? "pack.fit.fitVerbOne" : "pack.fit.fitVerbMany"),
      })
    case "few-rated":
      return tCurrent("pack.fit.fewRated")
    case "reuse":
      return tCurrent("pack.fit.reuse", {
        scenes: countText(state.scenes, "scene"),
        prompts: countText(state.reused, "prompt"),
        verb: tCurrent(state.done ? "pack.fit.reuseVerb" : "pack.fit.willReuseVerb"),
      })
    case "similar":
      return tCurrent("pack.fit.similar", { tag: state.tag })
    case "short":
      return shortText(state)
    case "imposed":
      return state.done
        ? tCurrent("pack.fit.imposedDone", {
            tag: state.tag,
            scenes: countText(state.prompts, "scene"),
          })
        : tCurrent("pack.fit.imposedPending", {
            prompts: countText(state.prompts, "prompt"),
            tag: state.tag,
          })
    case "no-pose-here": {
      const who = companionsLabel(state.people, state.cast)
      const others =
        state.scenes > 0
          ? tCurrent(state.scenes === 1 ? "pack.fit.othersOne" : "pack.fit.othersMany", {
              count: state.scenes,
            })
          : ""
      return tCurrent("pack.fit.noPose", { who, what: tagsWords(state.what), others })
    }
    case "needs-company":
      return tCurrent("pack.fit.needsCompany", {
        tag: state.tag,
        prompts: countText(state.prompts, "prompt"),
        verb: tCurrent(state.prompts === 1 ? "pack.fit.showsVerbOne" : "pack.fit.showsVerbMany"),
      })
    case "dropped":
      return state.reason === "never"
        ? tCurrent("pack.fit.droppedNever", { tag: state.tag })
        : tCurrent("pack.fit.droppedMismatch", { tag: state.tag })
    case "stale":
      return tCurrent("pack.fit.stale")
    case "people-missing": {
      const asked = companionsLabel(state.asked, state.cast)
      const instead = state.using
        ? tCurrent("pack.fit.peopleInstead", { using: companionsLabel(state.using, state.cast) })
        : ""
      return tCurrent("pack.fit.peopleMissing", { asked, instead })
    }
    case "axis-fit":
      return tCurrent("pack.fit.axisFit", {
        variations: countText(state.variations, AXIS_UNIT[state.axis] ?? "kind"),
        verb: tCurrent(state.variations === 1 ? "pack.fit.fitVerbOne" : "pack.fit.fitVerbMany"),
      })
    case "finding-variants":
      return tCurrent("pack.fit.findingVariants", { axis: axisWords(state.axis) })
    case "people-short-of-cast":
      return tCurrent("pack.fit.peopleShort")
    case "kept-on-axis": {
      const tags = state.tags.join(", ")
      return tCurrent("pack.fit.keptOnAxis", {
        tags,
        verb: tCurrent(state.tags.length === 1 ? "pack.fit.stayVerbOne" : "pack.fit.stayVerbMany"),
        axis: axisWords(state.axis, 1),
      })
    }
    case "few-variations": {
      const variations = countText(state.variations, AXIS_UNIT[state.axis] ?? "kind")
      const what = state.kept?.length ? tCurrent("pack.fit.withKept", { variations, tags: state.kept.join(", ") }) : variations
      return tCurrent("pack.fit.fewVariations", {
        made: state.made,
        asked: state.asked,
        what,
        verb: tCurrent(state.variations === 1 ? "pack.fit.fitVerbOne" : "pack.fit.fitVerbMany"),
      })
    }
    case "waiting":
      return tCurrent("pack.fit.waiting")
    case "variety": {
      const kind = state.styles ? styledOutfit(stylesWords(state.what), state.fromPosts) : tagsWords(state.what)
      if (state.variants >= state.prompts) {
        return tCurrent(state.role === "where" ? "pack.fit.varietyWhere" : "pack.fit.varietyWears", {
          kind,
        })
      }
      return state.styles
        ? tCurrent("pack.fit.varietyStyles", {
            outfits: styledOutfits(state.variants, stylesWords(state.what), state.fromPosts),
            prompts: countText(state.prompts, "prompt"),
          })
        : tCurrent("pack.fit.varietyKinds", {
            kinds: countText(state.variants, "kind"),
            what: tagsWords(state.what),
            prompts: countText(state.prompts, "prompt"),
          })
    }
    case "as-written":
      if (state.styles) {
        const source = !state.fromPosts
          ? tCurrent("pack.fit.sourceLibrary")
          : state.what
            ? tCurrent("pack.fit.sourceThereIs")
            : tCurrent("pack.fit.sourcePosts")
        return tCurrent("pack.fit.asWrittenNoStyles", {
          prompts: countText(state.prompts, "prompt"),
          verb: tCurrent(state.prompts === 1 ? "pack.fit.hasVerbOneLower" : "pack.fit.hasVerbManyLower"),
          outfit: styledOutfit(stylesWords(state.what), state.fromPosts),
          source,
        })
      }
      return state.partial
        ? tCurrent("pack.fit.asWrittenPartial", {
            prompts: countText(state.prompts, "prompt"),
            verb: tCurrent(state.prompts === 1 ? "pack.fit.hasVerbOneLower" : "pack.fit.hasVerbManyLower"),
            what: tagsWords(state.what),
          })
        : tCurrent("pack.fit.asWrittenTyped", {
            prompts: countText(state.prompts, "prompt"),
            verb: tCurrent(state.prompts === 1 ? "pack.fit.hasVerbOneLower" : "pack.fit.hasVerbManyLower"),
            what: tagsWords(state.what),
          })
    case "condition-supply":
      if (state.styles) {
        if (state.variants > 0) {
          return tCurrent("pack.fit.conditionOnly", {
            outfits: styledOutfits(state.variants, stylesWords(state.what), state.fromPosts),
            prompts: countText(state.asked, "prompt"),
          })
        }
        if (!state.fromPosts) {
          return tCurrent("pack.fit.conditionLibraryNone", { what: stylesWords(state.what) })
        }
        return state.what
          ? tCurrent("pack.fit.conditionPostsNone", {
              outfit: styledOutfit(stylesWords(state.what), true),
            })
          : tCurrent("pack.fit.conditionPostsNone", {
              outfit: tCurrent("pack.style.postsOutfit"),
            })
      }
      return state.variants === 0
        ? tCurrent("pack.fit.conditionNoLoaded", { what: tagsWords(state.what) })
        : tCurrent("pack.fit.conditionKinds", {
            kinds: countText(state.variants, "kind"),
            what: tagsWords(state.what),
            prompts: countText(state.asked, "prompt"),
          })
    case "no-new":
      return tCurrent(state.exhausted ? "pack.fit.noNewExhausted" : "pack.fit.noNewPage")
    case "paused":
      if (state.nothingNew) {
        return state.waiting
          ? tCurrent("pack.fit.pausedNothingWaiting")
          : tCurrent("pack.fit.pausedNothing")
      }
      return state.waiting
        ? tCurrent("pack.fit.pausedWaiting")
        : tCurrent("pack.fit.paused")
  }
}

/** The visible sentence and the shorter one a screen reader hears. */
export function fitText(state: FitState): { text: string; spoken: string } {
  const text = fitSentence(state)
  return {
    text,
    spoken:
      state.kind === "finding"
        ? tCurrent("pack.fit.findingSpoken")
        : state.kind === "finding-variants"
          ? tCurrent("pack.fit.findingVariantsSpoken")
          : text,
  }
}

/** "Customize prompt" in the builder: the gallery's own prompt settings, shown and edited here. */
export const PROMPT_OPTIONS_TEXT = {
  get title() { return tCurrent("pack.options.title") },
  get intro() { return tCurrent("pack.options.intro") },
  get defaults() { return tCurrent("pack.options.defaults") },
  get sizeLabel() { return tCurrent("pack.options.sizeLabel") },
  get sizeHint() { return tCurrent("pack.options.sizeHint") },
  reinforce: {
    get label() { return tCurrent("pack.options.reinforce") },
    get hint() { return tCurrent("pack.options.reinforceHint") },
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
    s.added > 0 ? tCurrent("pack.options.summaryTagAdd", { tags: countText(s.added, "tag") }) : null,
    s.removed > 0 ? tCurrent("pack.options.summaryTagRemove", { tags: countText(s.removed, "tag") }) : null,
    s.replaced > 0 ? countText(s.replaced, "replaceRule") : null,
    s.weights > 0
      ? tCurrent("pack.options.summaryWeights", {
          weights: countText(s.weights, "weight"),
          paused: s.weightsPaused ? tCurrent("pack.options.weightsPaused") : "",
        })
      : null,
    !s.includeCharacters ? tCurrent("pack.options.noCharacters") : null,
    s.added > 0 && !s.smartTagExclusion ? tCurrent("pack.options.keepAdded") : null,
    s.experimentalPromptRules ? tCurrent("pack.options.experimental") : null,
    s.reinforceTags ? tCurrent("pack.options.repeated") : null,
    s.maxLongSide !== s.defaultMaxLongSide
      ? tCurrent("pack.options.sizesUpTo", { size: s.maxLongSide })
      : null,
  ].filter(Boolean)
  return parts.join(" · ") || PROMPT_OPTIONS_TEXT.defaults
}

/** Who: how two or more characters share the pack. */
export const CAST_MODE_TEXT = {
  get label() { return tCurrent("pack.cast.modeLabel") },
  get together() { return tCurrent("pack.cast.together") },
  get turns() { return tCurrent("pack.cast.turns") },
  /** Under Who while each prompt has one of them. */
  get turnsNote() { return tCurrent("pack.cast.turnsNote") },
  /** Before a result row's character, for screen readers. */
  get rowLabel() { return tCurrent("pack.cast.rowLabel") },
} as const

/** Who: several characters picked at once, the most posted overall or the ones of a series. */
export const CAST_PICKER_TEXT = {
  /** The button in Who that opens the picker. */
  get open() { return tCurrent("pack.castPicker.open") },
  get openSpoken() { return tCurrent("pack.castPicker.openSpoken") },
  get title() { return tCurrent("pack.castPicker.title") },
  get sourceLabel() { return tCurrent("pack.castPicker.sourceLabel") },
  get popular() { return tCurrent("pack.castPicker.popular") },
  get series() { return tCurrent("pack.castPicker.series") },
  get seriesLabel() { return tCurrent("pack.castPicker.seriesLabel") },
  get seriesPlaceholder() { return tCurrent("pack.castPicker.seriesPlaceholder") },
  seriesCount: (n: number) =>
    tCurrent(n === 1 ? "pack.castPicker.seriesCount.one" : "pack.castPicker.seriesCount.many", {
      count: n,
    }),
  get seriesNone() { return tCurrent("pack.castPicker.seriesNone") },
  get genderLabel() { return tCurrent("pack.castPicker.genderLabel") },
  get girls() { return tCurrent("pack.castPicker.girls") },
  get boys() { return tCurrent("pack.castPicker.boys") },
  get any() { return tCurrent("pack.castPicker.any") },
  get countLabel() { return tCurrent("pack.castPicker.countLabel") },
  get fewer() { return tCurrent("pack.castPicker.fewer") },
  get more() { return tCurrent("pack.castPicker.more") },
  get orderLabel() { return tCurrent("pack.castPicker.orderLabel") },
  get random() { return tCurrent("pack.castPicker.random") },
  get mostPopular() { return tCurrent("pack.castPicker.mostPopular") },
  get randomHint() { return tCurrent("pack.castPicker.randomHint") },
  get popularHint() { return tCurrent("pack.castPicker.popularHint") },
  /** The names that will be added. */
  get previewLabel() { return tCurrent("pack.castPicker.previewLabel") },
  get shuffle() { return tCurrent("pack.castPicker.shuffle") },
  get shuffleSpoken() { return tCurrent("pack.castPicker.shuffleSpoken") },
  add: (n: number) =>
    tCurrent(n === 1 ? "pack.castPicker.addOne" : "pack.castPicker.addMany", { count: n }),
  /** Under the button: what adding does to the pack. */
  get addsTurns() { return tCurrent("pack.castPicker.addsTurns") },
  room: (n: number) => tCurrent(n === 1 ? "pack.castPicker.roomOne" : "pack.castPicker.roomMany", { count: n }),
  full: (max: number) => tCurrent("pack.castPicker.full", { max }),
  get pickSeries() { return tCurrent("pack.castPicker.pickSeries") },
  none: (_gender: "girls" | "boys" | "any", series: string | null) =>
    series
      ? tCurrent("pack.castPicker.noneSeries", { series })
      : tCurrent("pack.castPicker.none"),
  get loading() { return tCurrent("pack.castPicker.loading") },
  get failed() { return tCurrent("pack.castPicker.failed") },
  get retry() { return tCurrent("pack.castPicker.retry") },
  /** The entry dialog's way into the picker, and its view. */
  get entryLink() { return tCurrent("pack.castPicker.entryLink") },
  get entryTitle() { return tCurrent("pack.castPicker.entryTitle") },
  get entryDescription() { return tCurrent("pack.castPicker.entryDescription") },
  start: (n: number) =>
    tCurrent(n === 1 ? "pack.castPicker.startOne" : "pack.castPicker.startMany", { count: n }),
} as const

/** Who: a different known character in each prompt, drawn from the popular ones or a series. */
export const RANDOM_CAST_TEXT = {
  /** The button in an empty Who. */
  get open() { return tCurrent("pack.randomCast.open") },
  get openSpoken() { return tCurrent("pack.randomCast.openSpoken") },
  get title() { return tCurrent("pack.randomCast.title") },
  get intro() { return tCurrent("pack.randomCast.intro") },
  get auto() { return tCurrent("pack.randomCast.auto") },
  /** What Auto picks, from People. */
  autoHint: (gender: "girls" | "boys" | "any") =>
    gender === "any"
      ? tCurrent("pack.randomCast.autoAny")
      : tCurrent("pack.randomCast.autoGender", {
          gender: tCurrent(gender === "girls" ? "pack.gender.girls" : "pack.gender.boys"),
        }),
  get use() { return tCurrent("pack.randomCast.use") },
  get update() { return tCurrent("pack.randomCast.update") },
  /** The chip in Who, and where they come from after it. */
  get chip() { return tCurrent("pack.randomCast.chip") },
  detail: (source: string, gender: string) => tCurrent("pack.randomCast.detail", { source, gender }),
  get popular() { return tCurrent("pack.randomCast.popular") },
  get change() { return tCurrent("pack.randomCast.change") },
  get note() { return tCurrent("pack.randomCast.note") },
  few: (n: number) =>
    tCurrent(n === 1 ? "pack.randomCast.fewOne" : "pack.randomCast.fewMany", { count: n }),
  /** The source: the visitor's own lists. */
  get lists() { return tCurrent("pack.randomCast.lists") },
  get listIntro() { return tCurrent("pack.randomCast.listIntro") },
  listDetail: (name: string, count: number) =>
    tCurrent("pack.randomCast.listDetail", { name, count: countText(count, "character") }),
  listFew: (n: number) =>
    tCurrent(n === 1 ? "pack.randomCast.listOne" : "pack.randomCast.listMany", { count: n }),
  get listEmpty() { return tCurrent("pack.randomCast.listEmpty") },
} as const

/** The visitor's own lists of characters: choosing one, and the editor. */
export const CHARACTER_LIST_TEXT = {
  get choose() { return tCurrent("pack.characterList.choose") },
  get empty() { return tCurrent("pack.characterList.empty") },
  get create() { return tCurrent("pack.characterList.create") },
  tooMany: (max: number) => tCurrent("pack.characterList.tooMany", { max }),
  get edit() { return tCurrent("pack.characterList.edit") },
  editSpoken: (name: string) => tCurrent("pack.characterList.editSpoken", { name }),
  count: (n: number) => countText(n, "character"),
  /** What a new list is called, with a number after it. */
  get defaultName() { return tCurrent("pack.characterList.defaultName") },
  get back() { return tCurrent("pack.characterList.back") },
  get nameLabel() { return tCurrent("pack.characterList.nameLabel") },
  get addLabel() { return tCurrent("pack.characterList.addLabel") },
  get addPlaceholder() { return tCurrent("pack.characterList.addPlaceholder") },
  get addHint() { return tCurrent("pack.characterList.addHint") },
  get severalHint() { return tCurrent("pack.characterList.severalHint") },
  get noMatch() { return tCurrent("pack.characterList.noMatch") },
  /** Pasted names that match no character. */
  unknown: (names: readonly string[]) =>
    `${tCurrent("pack.characterList.unknownPrefix", { names: names.slice(0, 5).join(tCurrent("common.listJoin")) })}${
      names.length > 5
        ? tCurrent("pack.characterList.unknownMore", { count: names.length - 5 })
        : ""
    }${tCurrent("common.sentenceEnd")}`,
  listFull: (max: number) => tCurrent("pack.characterList.full", { max }),
  get saveFailed() { return tCurrent("pack.characterList.saveFailed") },
  get done() { return tCurrent("pack.characterList.done") },
  get remove() { return tCurrent("pack.characterList.remove") },
  confirm: (name: string) => tCurrent("pack.characterList.confirm", { name }),
  get keep() { return tCurrent("pack.characterList.keep") },
} as const

/** Who with more characters than fit on a line each. */
export const WHO_MANY_TEXT = {
  get showLooks() { return tCurrent("pack.who.showLooks") },
  get hideLooks() { return tCurrent("pack.who.hideLooks") },
  /** Together isn't offered with more than it holds. */
  togetherLimit: (max: number) => tCurrent("pack.who.togetherLimit", { max }),
  /** Together and full. */
  togetherFull: (max: number) => tCurrent("pack.who.togetherFull", { max }),
  turnsFull: (max: number) => tCurrent("pack.who.turnsFull", { max }),
  /** More characters than prompts. */
  fewPrompts: (prompts: number, left: number) =>
    tCurrent(prompts === 1 ? "pack.who.fewPromptsOne" : "pack.who.fewPromptsMany", {
      prompts,
      left,
    }),
} as const

/** "Invented scenes": scenes the scene model writes, in both builders. */
export const INVENTED_TEXT = {
  get title() { return tCurrent("pack.invented.title") },
  /** On the fit line of a pack short of scenes: turns the option on. */
  get add() { return tCurrent("pack.invented.add") },
  get hint() { return tCurrent("pack.invented.hint") },
}

/** Where the invented scenes are; `inPool` counts them after the pool's own filters. */
export function inventedScenesLine(status: InventedScenesStatus, inPool: number): string | null {
  switch (status.phase) {
    case "loading":
      return status.progress === null
        ? tCurrent("pack.invented.download")
        : tCurrent("pack.invented.downloadProgress", {
            percent: Math.round(status.progress * 100),
          })
    case "generating":
      return status.count > 0
        ? tCurrent("pack.invented.poolWriting", { scenes: countText(inPool, "inventedScene") })
        : tCurrent("pack.invented.writing")
    case "ready":
      return tCurrent("pack.invented.pool", { scenes: countText(inPool, "inventedScene") })
    case "unavailable":
      return tCurrent("pack.invented.unavailable")
    case "failed":
      return tCurrent("pack.invented.failed")
    default:
      return null
  }
}

/** The scene model's hints in the brief (use-scene-model-hints): suggestions under a row, scene ideas, a tag that doesn't fit. */
export const HINT_TEXT = {
  /** Screen readers: the line of suggestions under a row. */
  suggestions: (row: string) => tCurrent("pack.hint.suggestions", { row }),
  add: (tag: string, row: string) => tCurrent("pack.hint.add", { tag, row }),
  /** Tooltip of a suggestion. */
  get suggestionHint() { return tCurrent("pack.hint.suggestion") },
  /** On a request chip whose tag rarely goes with the others. */
  get unusual() { return tCurrent("pack.hint.unusual") },
  /** `name` null: an original character, known by its look. */
  ideasHeading: (name: string | null) =>
    name
      ? tCurrent("pack.hint.ideasHeading", { name })
      : tCurrent("pack.hint.ideasYourCharacter"),
  get moreIdeas() { return tCurrent("pack.hint.moreIdeas") },
  getIdeas: (name: string | null) =>
    name
      ? tCurrent("pack.hint.getIdeas", { name })
      : tCurrent("pack.hint.getIdeasYourCharacter"),
  get getIdeasNote() { return tCurrent("pack.hint.getIdeasNote") },
  get loading() { return tCurrent("pack.hint.loading") },
  get failed() { return tCurrent("pack.hint.failed") },
} as const
