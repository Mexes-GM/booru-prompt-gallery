import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  addCast, addCharacter, addLook, addNever, addOther, addTag, addTagExactly, setRequestExact, toggleComposition, addOutfitStyle, removeOutfitStyle, setOutfitDetail, setOutfitPicks, setInvented, setSceneBackgrounds, briefFromCard, chooseChanges, leaveOutVariant, restoreVariant, setBaseScene, briefFromPrompt, emptyBrief, leaveOutScene, removeCharacter, removeLook, removeNever,
  removeTag, restoreLook, restoreScene, setCastMode, setCharacterRole, setPeople, settleStart, toSceneRequests,
  type CastMember, type CastMode, type RandomCast, type ChangesAxis, type PackBrief, type RequestRole, type SceneRequests, setPartKept, type PromptPart
} from '@/lib/pack/brief'
import {
  briefFromCharacters, commit, lastChange, seedDefaults, startHistory, undo as undoHistory,
  rowDefaults, withRowDefaults, withoutRowDefault, type DefaultRow,
  type BriefHistory,
} from '@/lib/pack/brief-history'
import { migratePackPreferences, sanitizePackPreferences } from '@/lib/pack/pack-config-migration'
import { normalizeTagForPack } from '@/lib/pack/pack-generator'
import { setRandomCast } from '@/lib/pack/random-cast'
import type { CastRole } from '@/lib/pack/scene/cast'
import type { Permanence } from '@/lib/pack/scene/permanence'
import type { PackPeople } from '@/lib/pack/scene/scene-pool'
import { userPreferences, type PackPreferences } from '@/lib/storage'
import type { PromptFormat } from '@/lib/prompt/prompt-format'
import { tCurrent } from '@/lib/i18n/use-i18n'

/** What the interface shows next to "Undo" for each kind of change. */
export const BRIEF_LABELS = {
  add: (tag: string) => tCurrent("pack.history.add", { tag }),
  remove: (tag: string) => tCurrent("pack.history.remove", { tag }),
  exact: (tag: string) => tCurrent("pack.history.exact", { tag }),
  anyForm: (tag: string) => tCurrent("pack.history.anyForm", { tag }),
  never: (tag: string) => tCurrent("pack.history.never", { tag }),
  unnever: (tag: string) => tCurrent("pack.history.unnever", { tag }),
  removeCharacter: (name: string) => tCurrent("pack.history.removeCharacter", { name }),
  addCharacter: (name: string) => tCurrent("pack.history.addCharacter", { name }),
  addCast: (count: number) => tCurrent(count === 1 ? "pack.history.addCastOne" : "pack.history.addCastMany", { count }),
  get randomCast() { return tCurrent("pack.history.randomCast") },
  get noRandomCast() { return tCurrent("pack.history.noRandomCast") },
  addLook: (tag: string) => tCurrent("pack.history.addLook", { tag }),
  removeLook: (tag: string) => tCurrent("pack.history.removeLook", { tag }),
  restoreLook: (tag: string) => tCurrent("pack.history.restoreLook", { tag }),
  setRole: (name: string) => tCurrent("pack.history.setRole", { name }),
  get setPeople() { return tCurrent("pack.history.setPeople") },
  get setChanges() { return tCurrent("pack.history.setChanges") },
  get setCastMode() { return tCurrent("pack.history.setCastMode") },
  get leaveOutScene() { return tCurrent("pack.history.leaveOutScene") },
  get setBaseScene() { return tCurrent("pack.history.setBaseScene") },
  get restoreScene() { return tCurrent("pack.history.restoreScene") },
  get setOutfitDetail() { return tCurrent("pack.history.setOutfitDetail") },
  get setSceneBackgrounds() { return tCurrent("pack.history.setSceneBackgrounds") },
  setInvented: (on: boolean) => tCurrent(on ? "pack.history.setInventedOn" : "pack.history.setInventedOff"),
  setOutfitPicks: (label: string) => tCurrent("pack.history.setOutfitPicks", { label }),
  setPartKept: (part: string, kept: boolean) => tCurrent(kept ? "pack.history.partKept" : "pack.history.partVaries", { part }),
}

export interface UsePackBriefResult {
  brief: PackBrief
  requests: SceneRequests
  canUndo: boolean
  lastChange: string | null
  /** Returns the undone change's label, or null when there is nothing to undo. */
  undo: () => string | null

  add: (tag: string, into?: RequestRole) => void
  /** Adds a tag to how the people who are not the characters look. */
  addOther: (tag: string) => void
  /** A garment or place it adds is exact (the same tag in every prompt). */
  addExactly: (tag: string, into?: RequestRole) => void
  /** Wearing and Where: this exact tag in every prompt, or any form of it (the default). */
  setExact: (tag: string, exact: boolean) => void
  /** People: marks or unmarks a make-up to mix (`current`: the one the pack uses while none is set). */
  toggleComposition: (option: PackPeople, current: PackPeople | null) => void
  /** Wearing: a style of the outfit library (every prompt wears a whole outfit of one). */
  addStyle: (style: string, label: string) => void
  removeStyle: (style: string, label: string) => void
  setOutfitDetail: (detail: 'simple' | 'full') => void
  /** Where: keep each scene's own background, or give every prompt a detailed setting. */
  setSceneBackgrounds: (keep: boolean) => void
  setInvented: (on: boolean) => void
  /** Keeps a part of the pack in every prompt, or sets its tags aside so each prompt brings its own (`label`: the part's name). */
  setPartKept: (part: PromptPart, kept: boolean, label: string) => void
  /** Wearing: the outfits of a library style picked by hand; none, every outfit of the style. */
  setOutfitPicks: (style: string, ids: readonly number[], label: string) => void
  /** Replaces the brief with one made from it (an example picked), as one change. */
  changeTo: (next: PackBrief, label: string) => void
  /** Adds several tags as one change (one Undo). */
  addTags: (tags: readonly string[], into?: RequestRole) => void
  remove: (tag: string) => void
  never: (tag: string) => void
  unnever: (tag: string) => void
  removeCharacter: (tag: string) => void
  /** The name needn't be in the overrides yet. */
  addCharacter: (name: string) => void
  /** Adds several characters as one change (one Undo); with two or more, one per prompt (addCast). */
  addCast: (members: readonly CastMember[]) => void
  /** Random known characters, one per prompt (lib/pack/random-cast.ts), or none with null. */
  setRandomCast: (randomCast: RandomCast | null) => void
  /** A new draw of the random characters (Generate again): no Undo entry, and the briefs Undo goes back to get the same draw. `source` is where it came from, when a list changed since. */
  redrawCast: (drawn: readonly CastMember[], source: RandomCast['source']) => void
  /** `character` null picks the unnamed character. */
  addLook: (character: string | null, tag: string) => void
  removeLook: (character: string | null, tag: string) => void
  restoreLook: (character: string | null, tag: string) => void
  /** `tag` null picks the unnamed character; `role` undefined clears the role. */
  setRole: (tag: string | null, role: CastRole | undefined) => void
  setPeople: (people: PackPeople | null) => void
  setChanges: (axis: ChangesAxis) => void
  /** With two or more characters: all of them in every prompt, or one per prompt in turn. */
  setCastMode: (mode: CastMode) => void
  leaveOutScene: (id: string) => void
  restoreScene: (id: string) => void
  /** One-part packs: the scene that repeats, and the variants left out. */
  setBaseScene: (postId: number | undefined) => void
  leaveOutVariant: (id: string) => void
  restoreVariant: (id: string) => void

  /** Starts of a pack: they replace the whole brief, clear the history and seed "never" with the defaults. */
  startEmpty: () => void
  startFromCharacters: (names: string[]) => void
  /** A pack of several characters picked at once, one per prompt (addCast). */
  startFromCast: (members: readonly CastMember[]) => void
  startFromPrompt: (text: string) => { peopleTags: string[] }
  startWith: (brief: PackBrief) => void
  startFromCard: (tags: readonly string[]) => {
    offered: { outfit: string[]; pose: string[] }
    peopleTags: string[]
  }
  /**
   * The permanence data, once loaded. A start made before it arrived is placed again with it, once:
   * the tags the user hasn't moved go where the data says (settleStart), with no Undo entry.
   */
  placeWith: (permanence: (tag: string) => Permanence) => void

  preferences: PackPreferences
  setPromptCount: (count: number) => void
  setIncludeSensitive: (value: boolean) => void
  /** The builder's own prompt format (never the gallery's), kept for the next packs. */
  setPromptFormat: (format: PromptFormat) => void
  addNeverDefault: (tag: string) => void
  removeNeverDefault: (tag: string) => void
  /** A row's defaults (Never, Style) every new pack starts with; never in the brief's history. Setters return the defaults they replaced. */
  rowDefaults: (row: DefaultRow) => string[]
  setRowDefaults: (row: DefaultRow, tags: readonly string[]) => string[]
  removeRowDefault: (row: DefaultRow, tag: string) => string[]
}

/** A start made before the permanence data loaded: the brief it made, and how the same start makes it with the data. */
type Unsettled = { brief: PackBrief; remake: (permanence: (tag: string) => Permanence) => PackBrief }

function readPreferences(): PackPreferences {
  if (typeof window === 'undefined') return migratePackPreferences(null, null)
  try {
    return migratePackPreferences(userPreferences.getPackPreferences(), userPreferences.getPackModeConfigV2())
  } catch {
    return migratePackPreferences(null, null)
  }
}

/**
 * A pack's brief with an undo history, and the few preferences that outlive a pack (React and
 * storage glue over lib/pack/brief.ts and brief-history.ts). `overrides` is read at the moment of
 * each action, so its growth doesn't change the actions' identity. `options.remake` makes `initial`
 * again with the permanence data, for placeWith.
 */
export function usePackBrief(
  overrides: Record<string, string>,
  initial?: PackBrief,
  options?: { seeded?: boolean; remake?: (permanence: (tag: string) => Permanence) => PackBrief }
): UsePackBriefResult {
  const [preferences, setPreferencesState] = useState<PackPreferences>(readPreferences)
  // A pack kept across a reload comes back as it was: its defaults were seeded when it started.
  const [history, setHistory] = useState<BriefHistory>(() => startHistory(
    options?.seeded && initial ? initial : seedDefaults(initial ?? emptyBrief(), preferences)
  ))

  // Latest values for actions that must stay stable and still read the current state.
  const overridesRef = useRef(overrides)
  const historyRef = useRef(history)
  const preferencesRef = useRef(preferences)
  useEffect(() => { overridesRef.current = overrides }, [overrides])
  const permanenceRef = useRef<((tag: string) => Permanence) | null>(null)
  const unsettledRef = useRef<Unsettled | null>(
    initial && options?.remake && !options.seeded ? { brief: initial, remake: options.remake } : null
  )

  const setHistoryNow = useCallback((next: BriefHistory) => {
    historyRef.current = next
    setHistory(next)
  }, [])

  const placeWith = useCallback((permanence: (tag: string) => Permanence) => {
    permanenceRef.current = permanence
    const unsettled = unsettledRef.current
    if (!unsettled) return
    unsettledRef.current = null
    const settled = unsettled.remake(permanence)
    const current = historyRef.current
    // The briefs Undo goes back to too, so it never brings the old placing back.
    const place = (brief: PackBrief) => settleStart(unsettled.brief, settled, brief)
    const present = place(current.present)
    const past = current.past.map((c) => {
      const brief = place(c.brief)
      return brief === c.brief ? c : { ...c, brief }
    })
    if (present !== current.present || past.some((c, i) => c !== current.past[i])) setHistoryNow({ present, past })
  }, [setHistoryNow])

  const change = useCallback((label: string, edit: (brief: PackBrief) => PackBrief) => {
    setHistoryNow(commit(historyRef.current, edit(historyRef.current.present), label))
  }, [setHistoryNow])

  /** `remake`: how the start makes `brief` with the permanence data, for a start made before it loaded. */
  const start = useCallback((brief: PackBrief, remake?: Unsettled['remake']) => {
    unsettledRef.current = remake && !permanenceRef.current ? { brief, remake } : null
    // The defaults as saved now: the classic builder may have changed Never since.
    const fresh = readPreferences()
    preferencesRef.current = fresh
    setPreferencesState(fresh)
    setHistoryNow(startHistory(seedDefaults(brief, fresh)))
  }, [setHistoryNow])

  const undo = useCallback((): string | null => {
    const result = undoHistory(historyRef.current)
    if (result.undone !== null) setHistoryNow(result.history)
    return result.undone
  }, [setHistoryNow])

  const updatePreferences = useCallback((next: PackPreferences) => {
    const clean = sanitizePackPreferences(next)
    preferencesRef.current = clean
    setPreferencesState(clean)
    try { userPreferences.setPackPreferences(clean) } catch { /* storage unavailable: the choice lasts this session */ }
  }, [])

  // Every action reads the latest state through refs, so the set is made once and its functions stay stable.
  const actions = useMemo(() => ({
    add: (tag: string, into?: RequestRole) => change(BRIEF_LABELS.add(tag.trim()), (b) => addTag(b, tag, overridesRef.current, into)),
    addExactly: (tag: string, into?: RequestRole) => change(BRIEF_LABELS.add(tag.trim()), (b) => addTagExactly(b, tag, overridesRef.current, into)),
    setExact: (tag: string, exact: boolean) => change(exact ? BRIEF_LABELS.exact(tag) : BRIEF_LABELS.anyForm(tag), (b) => setRequestExact(b, tag, exact)),
    toggleComposition: (option: PackPeople, current: PackPeople | null) => change(BRIEF_LABELS.setPeople, (b) => toggleComposition(b, option, current)),
    addStyle: (style: string, label: string) => change(BRIEF_LABELS.add(label), (b) => addOutfitStyle(b, style)),
    removeStyle: (style: string, label: string) => change(BRIEF_LABELS.remove(label), (b) => removeOutfitStyle(b, style)),
    setOutfitDetail: (detail: 'simple' | 'full') => change(BRIEF_LABELS.setOutfitDetail, (b) => setOutfitDetail(b, detail)),
    setSceneBackgrounds: (keep: boolean) => change(BRIEF_LABELS.setSceneBackgrounds, (b) => setSceneBackgrounds(b, keep)),
    setPartKept: (part: PromptPart, kept: boolean, label: string) =>
      change(BRIEF_LABELS.setPartKept(label, kept), (b) => setPartKept(b, part, kept, overridesRef.current)),
    setInvented: (on: boolean) => change(BRIEF_LABELS.setInvented(on), (b) => setInvented(b, on)),
    setOutfitPicks: (style: string, ids: readonly number[], label: string) => change(BRIEF_LABELS.setOutfitPicks(label), (b) => setOutfitPicks(b, style, ids)),
    addOther: (tag: string) => change(BRIEF_LABELS.add(tag.trim()), (b) => addOther(b, tag)),
    addTags: (tags: readonly string[], into?: RequestRole) => {
      const names = tags.map((t) => t.trim()).filter(Boolean)
      if (names.length === 0) return
      change(BRIEF_LABELS.add(names.join(', ')), (b) => names.reduce((next, tag) => addTag(next, tag, overridesRef.current, into), b))
    },
    changeTo: (next: PackBrief, label: string) => change(label, () => next),
    remove: (tag: string) => change(BRIEF_LABELS.remove(tag), (b) => removeTag(b, tag)),
    never: (tag: string) => change(BRIEF_LABELS.never(tag), (b) => addNever(b, tag)),
    unnever: (tag: string) => change(BRIEF_LABELS.unnever(tag), (b) => removeNever(b, tag)),
    removeCharacter: (tag: string) => change(BRIEF_LABELS.removeCharacter(tag), (b) => removeCharacter(b, tag)),
    addCharacter: (name: string) => change(BRIEF_LABELS.addCharacter(name.trim()), (b) => addCharacter(b, name)),
    addCast: (members: readonly CastMember[]) => {
      const before = historyRef.current.present
      const next = addCast(before, members)
      const added = next.who.filter((c) => c.tag !== null).length - before.who.filter((c) => c.tag !== null).length
      if (added <= 0) return
      change(BRIEF_LABELS.addCast(added), () => next)
    },
    setRandomCast: (randomCast: RandomCast | null) =>
      change(randomCast ? BRIEF_LABELS.randomCast : BRIEF_LABELS.noRandomCast, (b) => setRandomCast(b, randomCast)),
    redrawCast: (drawn: readonly CastMember[], source: RandomCast['source']) => {
      const current = historyRef.current
      const redraw = (brief: PackBrief) => {
        if (!brief.randomCast) return brief
        const from = brief.randomCast.source
        const sameList = from.kind === 'list' && source.kind === 'list' && from.id === source.id
        return setRandomCast(brief, { ...brief.randomCast, source: sameList ? source : from, drawn: [...drawn] })
      }
      setHistoryNow({ ...current, present: redraw(current.present), past: current.past.map((c) => ({ ...c, brief: redraw(c.brief) })) })
    },
    addLook: (character: string | null, tag: string) => change(BRIEF_LABELS.addLook(tag.trim()), (b) => addLook(b, character, tag)),
    removeLook: (character: string | null, tag: string) => change(BRIEF_LABELS.removeLook(tag), (b) => removeLook(b, character, tag)),
    restoreLook: (character: string | null, tag: string) => change(BRIEF_LABELS.restoreLook(tag), (b) => restoreLook(b, character, tag)),
    setRole: (tag: string | null, role: CastRole | undefined) =>
      change(BRIEF_LABELS.setRole(tag ?? tCurrent("pack.history.theCharacter")), (b) => setCharacterRole(b, tag, role)),
    setPeople: (people: PackPeople | null) => change(BRIEF_LABELS.setPeople, (b) => setPeople(b, people)),
    setChanges: (axis: ChangesAxis) => change(BRIEF_LABELS.setChanges, (b) => chooseChanges(b, axis)),
    setCastMode: (mode: CastMode) => change(BRIEF_LABELS.setCastMode, (b) => setCastMode(b, mode)),
    leaveOutScene: (id: string) => change(BRIEF_LABELS.leaveOutScene, (b) => leaveOutScene(b, id)),
    restoreScene: (id: string) => change(BRIEF_LABELS.restoreScene, (b) => restoreScene(b, id)),
    setBaseScene: (postId: number | undefined) => change(BRIEF_LABELS.setBaseScene, (b) => setBaseScene(b, postId)),
    leaveOutVariant: (id: string) => change(BRIEF_LABELS.leaveOutScene, (b) => leaveOutVariant(b, id)),
    restoreVariant: (id: string) => change(BRIEF_LABELS.restoreScene, (b) => restoreVariant(b, id)),

    startEmpty: () => start(emptyBrief()),
    startWith: (brief: PackBrief) => start(brief),
    startFromCharacters: (names: string[]) => start(briefFromCharacters(names)),
    startFromCast: (members: readonly CastMember[]) => start(addCast(emptyBrief(), members)),
    startFromPrompt: (text: string) => {
      const overrides = overridesRef.current
      const { brief, peopleTags } = briefFromPrompt(text, overrides, permanenceRef.current ?? undefined)
      start(brief, (permanence) => briefFromPrompt(text, overrides, permanence).brief)
      return { peopleTags }
    },
    startFromCard: (tags: readonly string[]) => {
      const overrides = overridesRef.current
      const { brief, offered, peopleTags } = briefFromCard(tags, overrides, permanenceRef.current ?? undefined)
      start(brief, (permanence) => briefFromCard(tags, overrides, permanence).brief)
      return { offered, peopleTags }
    },

    setPromptCount: (count: number) => updatePreferences({ ...preferencesRef.current, promptCount: count }),
    setIncludeSensitive: (value: boolean) => updatePreferences({ ...preferencesRef.current, includeSensitive: value }),
    setPromptFormat: (format: PromptFormat) => updatePreferences({ ...preferencesRef.current, promptFormat: format }),
    addNeverDefault: (tag: string) => updatePreferences({
      ...preferencesRef.current,
      neverDefaults: [...preferencesRef.current.neverDefaults, tag],
    }),
    removeNeverDefault: (tag: string) => {
      const name = normalizeTagForPack(tag)
      updatePreferences({
        ...preferencesRef.current,
        neverDefaults: preferencesRef.current.neverDefaults.filter((t) => normalizeTagForPack(t) !== name),
      })
    },
    rowDefaults: (row: DefaultRow) => rowDefaults(preferencesRef.current, row),
    setRowDefaults: (row: DefaultRow, tags: readonly string[]) => {
      const before = rowDefaults(preferencesRef.current, row)
      updatePreferences(withRowDefaults(preferencesRef.current, row, tags))
      return before
    },
    removeRowDefault: (row: DefaultRow, tag: string) => {
      const before = rowDefaults(preferencesRef.current, row)
      updatePreferences(withoutRowDefault(preferencesRef.current, row, tag))
      return before
    },
  }), [change, setHistoryNow, start, updatePreferences])

  const brief = history.present
  const requests = useMemo(() => toSceneRequests(brief), [brief])

  return {
    brief, requests, canUndo: history.past.length > 0, lastChange: lastChange(history), undo, placeWith, preferences,
    ...actions,
  }
}
