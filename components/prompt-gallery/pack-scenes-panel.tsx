"use client"

/** The classic builder's setup for the scenes engine, in place of the per-category list. */
import { memo, useId, useState } from "react"
import Image from "next/image"
import { AlertTriangle, ChevronDown, Database, Loader2, Pin, Plus, RefreshCw, RotateCcw, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Switch } from "@/components/ui/switch"
import { getLocaleSnapshot, tCurrent, useI18n } from "@/lib/i18n/use-i18n"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { getPostThumbnailUrl } from "@/lib/proxy-url"
import type { MessageKey } from "@/lib/i18n"
import { OTHER_SITUATION, type PackPeople, type Situation } from "@/lib/pack/scene/scene-pool"
import type { SceneChip, ScenePackSettings } from "@/lib/pack/scene-pack"
import type { SceneCharacterBlock, SceneCharacterOutfit, UsePackScenesResult } from "@/hooks/use-pack-scenes"
import type { CastRole } from "@/lib/pack/scene/cast"
import { outfitTags } from "@/lib/pack/character-outfits"
import type { SceneIdeaControls } from "@/hooks/use-pack-mode"
import type { PackRatingMode } from "@/hooks/use-pack-seed-search"
import { INVENTED_TEXT, countText, inventedScenesLine } from "./pack/pack-text"
import { PackSceneIdeas, previewTags } from "./pack-scene-ideas"
import { AddTagsField } from "./add-tags-field"
import { PinnedConflicts, pinnedConflictLines } from "./pack-category-list"
import { radioGroupKeyDown } from "./radio-keys"
import { conflictReasonLabel } from "@/lib/i18n/conflict-labels"

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

/** "1 girl", "2 girls", "1 girl, 1 boy". */
function compositionLabel(people: PackPeople): string {
  const parts: string[] = []
  if (people.girls > 0) parts.push(countText(people.girls, "girl"))
  if (people.boys > 0) parts.push(countText(people.boys, "boy"))
  return parts.join(", ")
}

/** A situation's name from its tags: "Lying · on back"; the catch-all reads "Everything else". */
function situationLabel(situation: Situation): string {
  return situation.id === OTHER_SITUATION
    ? tCurrent("pack.scenes.everythingElse")
    : capitalize(situation.label.join(" · "))
}

interface Option<T extends string> {
  value: T
  label: string
  hint: string
}

/** Single-choice row of buttons, with the chosen option's hint under it. */
function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
  extra,
}: {
  label: string
  value: T
  options: readonly Option<T>[]
  onChange: (value: T) => void
  extra?: React.ReactNode
}) {
  const id = useId()
  const current = options.find((o) => o.value === value) ?? options[0]
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <span id={id} className="text-sm font-semibold">{label}</span>
        <div
          className="inline-flex rounded-lg border border-border/60 bg-muted/40 p-0.5"
          role="radiogroup"
          aria-labelledby={id}
          onKeyDown={(e) => radioGroupKeyDown(e, options.map((o) => o.value), current.value, onChange)}
        >
          {options.map((opt) => {
            const active = opt.value === current.value
            return (
              <button
                key={opt.value}
                type="button"
                role="radio"
                aria-checked={active}
                tabIndex={active ? 0 : -1}
                onClick={() => onChange(opt.value)}
                className={`h-8 pointer-coarse:h-11 px-2.5 text-xs font-medium rounded-md transition-colors ${
                  active ? "bg-mode-pack text-mode-pack-foreground shadow-xs" : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {opt.label}
              </button>
            )
          })}
        </div>
      </div>
      <p className="text-xs text-muted-foreground">{current.hint}</p>
      {extra}
    </div>
  )
}

const MIX_OPTIONS: readonly Option<ScenePackSettings["mix"]>[] = [
  { value: "faithful", get label() { return tCurrent("pack.scenes.mix.faithful") }, get hint() { return tCurrent("pack.scenes.mix.faithfulHint") } },
  { value: "remix", get label() { return tCurrent("pack.scenes.mix.remix") }, get hint() { return tCurrent("pack.scenes.mix.remixHint") } },
]
const CLOTHING_FROM_SCENE: Option<ScenePackSettings["clothing"]> = { value: "scene", get label() { return tCurrent("pack.scenes.clothing.scene") }, get hint() { return tCurrent("pack.scenes.clothing.sceneHint") } }
const CLOTHING_FROM_BASE: Option<ScenePackSettings["clothing"]> = { value: "base", get label() { return tCurrent("pack.scenes.clothing.base") }, get hint() { return tCurrent("pack.scenes.clothing.baseHint") } }
const CLOTHING_OWN: Option<ScenePackSettings["clothing"]> = { value: "own", get label() { return tCurrent("pack.scenes.clothing.own") }, get hint() { return tCurrent("pack.scenes.clothing.ownHint") } }
const CLOTHING_FROM_LIBRARY: Option<ScenePackSettings["clothing"]> = { value: "library", get label() { return tCurrent("pack.scenes.clothing.library") }, get hint() { return tCurrent("pack.scenes.clothing.libraryHint") } }
const CLOTHING_CHARACTER: Option<ScenePackSettings["clothing"]> = { value: "character", get label() { return tCurrent("pack.scenes.clothing.character") }, get hint() { return tCurrent("pack.scenes.clothing.characterHint") } }
const CLOTHING_CAST_OUTFITS: Option<ScenePackSettings["clothing"]> = { value: "character", get label() { return tCurrent("pack.scenes.clothing.castOutfits") }, get hint() { return tCurrent("pack.scenes.clothing.castOutfitsHint") } }
/** Select value of the usual outfit (an empty value isn't allowed). */
const USUAL_OUTFIT = "__usual"

/** Which outfit each character wears, with the outfit's tags under it. */
function CharacterOutfitPicker({ entries, showName, onChange }: { entries: readonly SceneCharacterOutfit[]; showName: boolean; onChange: (character: string, name: string) => void }) {
  return (
    <div className="space-y-2">
      {entries.map((entry) => {
        const tags = outfitTags(entry.outfits, entry.chosen)
        const label = showName
          ? tCurrent("pack.scenes.outfitFor", { name: entry.character })
          : tCurrent("pack.scenes.outfit")
        const official = entry.outfits.official
        return (
          <div key={entry.character} className="space-y-1">
            {official.length > 0 ? (
              <Select value={entry.chosen || USUAL_OUTFIT} onValueChange={(v) => onChange(entry.character, v === USUAL_OUTFIT ? "" : v)}>
                <SelectTrigger aria-label={label} className="h-8 pointer-coarse:h-11 w-auto max-w-full gap-1.5 bg-background px-2.5 text-xs">
                  <span className="text-muted-foreground truncate">{showName ? tCurrent("pack.scenes.characterColon", { name: entry.character }) : tCurrent("pack.scenes.outfitColon")}</span>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {entry.outfits.usual && <SelectItem value={USUAL_OUTFIT} className="text-xs">{tCurrent("pack.scenes.usualOutfit")}</SelectItem>}
                  {official.map((o) => (
                    <SelectItem key={o.name} value={o.name} className="text-xs">{o.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : (
              showName && <p className="text-xs font-mono">{entry.character}</p>
            )}
            <p className="text-xs font-mono text-muted-foreground break-words">{previewTags(tags, 6)}</p>
          </div>
        )
      })}
    </div>
  )
}

const SCENERY_OPTIONS: readonly Option<ScenePackSettings["scenery"]>[] = [
  { value: "scene", get label() { return tCurrent("pack.scenes.scenery.scene") }, get hint() { return tCurrent("pack.scenes.scenery.sceneHint") } },
  { value: "vary", get label() { return tCurrent("pack.scenes.scenery.vary") }, get hint() { return tCurrent("pack.scenes.scenery.varyHint") } },
  { value: "plain", get label() { return tCurrent("pack.scenes.scenery.plain") }, get hint() { return tCurrent("pack.scenes.scenery.plainHint") } },
  { value: "picked", get label() { return tCurrent("pack.scenes.scenery.picked") }, get hint() { return tCurrent("pack.scenes.scenery.pickedHint") } },
]

const sectionClass = "rounded-xl border border-border/70 bg-card/70 p-3 sm:p-4 space-y-3"

function WarningTitle({ children }: { children: React.ReactNode }) {
  return (
    <p className="flex items-center gap-1.5 text-sm font-semibold text-warning-text">
      <AlertTriangle className="w-4 h-4 flex-shrink-0" />
      {children}
    </p>
  )
}

function ActionButton({ onClick, icon: Icon, children }: { onClick: () => void; icon?: typeof RefreshCw; children: React.ReactNode }) {
  return (
    <Button type="button" size="sm" variant="outline" onClick={onClick} className="h-8 pointer-coarse:h-11 text-xs gap-1.5">
      {Icon && <Icon className="w-3.5 h-3.5" />}
      {children}
    </Button>
  )
}

/** The switch is 24px tall; its wrapper gives it a 44px target on touch. */
function SwitchRow({ id, title, hint, checked, onChange }: { id: string; title: string; hint: string; checked: boolean; onChange: (on: boolean) => void }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <label htmlFor={id} className="min-w-0 cursor-pointer">
        <span className="block text-sm font-semibold">{title}</span>
        <span className="block text-xs text-muted-foreground">{hint}</span>
      </label>
      <span className="flex items-center justify-center flex-shrink-0 pointer-coarse:min-h-11 pointer-coarse:min-w-11">
        <Switch id={id} checked={checked} onCheckedChange={onChange} className="data-[state=checked]:bg-mode-pack" />
      </span>
    </div>
  )
}

/** Select it to pin it or leave it to the scene; the X removes it. */
function TraitChip({ chip, onToggle, onRemove, clashesWith }: { chip: SceneChip; onToggle: (tag: string) => void; onRemove: (tag: string) => void; clashesWith?: string }) {
  const pinned = chip.state === "pinned"
  return (
    <span
      className={`group inline-flex items-center max-w-full rounded-md border font-mono text-xs leading-5 ${
        pinned ? "bg-foreground/[0.07] border-border text-foreground" : "border-dashed border-border/70 text-muted-foreground"
      }`}
    >
      <button
        type="button"
        aria-pressed={pinned}
        aria-label={tCurrent("pack.scenes.traitPinAria", { tag: chip.tag })}
        title={tCurrent(pinned ? "pack.scenes.traitPinnedTitle" : "pack.scenes.traitUnpinnedTitle")}
        onClick={() => onToggle(chip.tag)}
        className="relative inline-flex items-center gap-1 min-w-0 rounded-l-md pl-1.5 pr-1 py-0.5 hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:after:absolute pointer-coarse:after:-inset-y-2.5 pointer-coarse:after:inset-x-0 pointer-coarse:after:content-['']"
      >
        {pinned && <Pin className="w-3 h-3 flex-shrink-0" aria-hidden />}
        <span className="truncate max-w-[14rem]">{chip.tag}</span>
        {clashesWith && (
          <span title={tCurrent("pack.scenes.traitConflict", { tag: clashesWith })} role="img" aria-label={tCurrent("pack.scenes.traitConflict", { tag: clashesWith })} className="inline-flex">
            <AlertTriangle className="w-3 h-3 flex-shrink-0 text-warning-text" aria-hidden />
          </span>
        )}
      </button>
      <button
        type="button"
        onClick={() => onRemove(chip.tag)}
        aria-label={tCurrent("pack.scenes.removeTraitAria", { tag: chip.tag })}
        className="relative mr-0.5 rounded p-0.5 text-faint-foreground opacity-0 group-hover:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100 pointer-coarse:px-2.5 pointer-coarse:after:absolute pointer-coarse:after:-inset-y-3.5 pointer-coarse:after:left-0 pointer-coarse:after:-right-3 pointer-coarse:after:content-[''] hover:text-destructive-text hover:bg-destructive-soft transition-[color,background-color,opacity]"
      >
        <X className="w-3 h-3" />
      </button>
    </span>
  )
}

const ROLE_OPTIONS: readonly { value: CastRole; label: string }[] = [
  { value: "girl", get label() { return tCurrent("pack.role.girl") } },
  { value: "boy", get label() { return tCurrent("pack.role.boy") } },
]

/** One character's chips, and a role picker when nothing says their role. */
function CharacterBlock({
  block,
  isBase,
  showName,
  foldLabel,
  isCollecting,
  scenes,
  onToggleRemovedTag,
  onSetRole,
}: {
  block: SceneCharacterBlock
  /** The first character: their removals are the base's. */
  isBase: boolean
  showName: boolean
  /** Names the fold of the base's other tags. */
  foldLabel: string | null
  isCollecting: boolean
  scenes: UsePackScenesResult
  onToggleRemovedTag: (tag: string) => void
  onSetRole: (character: string, role: CastRole) => void
}) {
  const addId = useId()
  const roleId = useId()
  const [showMore, setShowMore] = useState(false)
  const [adding, setAdding] = useState(false)
  const conflictLines = pinnedConflictLines(block.conflicts, block.chips.filter((chip) => chip.state === "pinned").map((chip) => chip.tag))
  const name = block.character
  // The base's other tags stay folded unless pinned: they'd crowd the character.
  const mainChips = block.chips.filter((chip) => chip.origin !== "base" || chip.state === "pinned")
  const foldedChips = block.chips.filter((chip) => chip.origin === "base" && chip.state !== "pinned")
  const toggle = (tag: string) => scenes.toggleChip(name, tag)
  const remove = (tag: string) => {
    // A trait typed in by hand just goes; "removed" is for what came with the character or base.
    if (block.chips.find((chip) => chip.tag === tag)?.origin === "added") {
      scenes.removeTrait(name, tag)
      return
    }
    toggleRemoved(tag)
  }
  // The first character's removals are the base's; each other character keeps their own.
  const toggleRemoved = (tag: string) => {
    scenes.resetChip(name, tag)
    if (isBase) onToggleRemovedTag(tag)
    else scenes.toggleRemovedChip(name, tag)
  }
  const restore = () => block.removed.forEach(toggleRemoved)

  return (
    <div className={showName ? "space-y-2 rounded-lg border border-border/50 bg-background/40 p-2.5" : "space-y-2"}>
      {showName && (
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <h4 className="text-xs font-semibold font-mono truncate">{name}</h4>
          {!block.role && (
            <div className="flex items-center gap-1.5">
              <span id={roleId} className="text-xs text-warning-text">{tCurrent("pack.scenes.roleLabel")}</span>
              <div
                className="inline-flex rounded-md border border-border/60 bg-muted/40 p-0.5"
                role="radiogroup"
                aria-labelledby={roleId}
                onKeyDown={(e) => radioGroupKeyDown(e, ROLE_OPTIONS.map((o) => o.value), ROLE_OPTIONS[0].value, (role) => onSetRole(name, role))}
              >
                {ROLE_OPTIONS.map((opt, i) => (
                  <button
                    key={opt.value}
                    type="button"
                    role="radio"
                    aria-checked={false}
                    tabIndex={i === 0 ? 0 : -1}
                    onClick={() => onSetRole(name, opt.value)}
                    className="h-7 pointer-coarse:h-11 px-2 text-xs font-medium rounded text-muted-foreground hover:text-foreground"
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
      {showName && !block.role && (
        <p className="text-xs text-muted-foreground">{tCurrent("pack.scenes.rolePrompt", { name })}</p>
      )}
      {showName && block.lookSource === "loading" && (
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground" role="status">
          <Loader2 className="w-3 h-3 animate-spin flex-shrink-0" aria-hidden />
          {tCurrent("pack.scenes.findingLook", { name })}
        </p>
      )}
      {showName && block.lookSource === "profile" && (
        <p className="text-xs text-muted-foreground">{tCurrent("pack.scenes.profileLook", { name })}</p>
      )}
      <div className="flex flex-wrap items-center gap-1.5 pointer-coarse:gap-x-3.5 pointer-coarse:gap-y-5">
        {mainChips.map((chip) => (
          <TraitChip
            key={chip.tag}
            chip={chip}
            onToggle={toggle}
            onRemove={remove}
            clashesWith={block.conflicts[chip.tag] ? conflictReasonLabel(block.conflicts[chip.tag]) : undefined}
          />
        ))}
        {mainChips.length === 0 && (
          <span className="text-xs text-muted-foreground italic py-0.5">
            {isCollecting ? tCurrent("pack.scenes.findingLookEmpty") : tCurrent("pack.scenes.nothingPinned")}
          </span>
        )}
        {!adding && (
          <button
            type="button"
            onClick={() => setAdding(true)}
            aria-label={showName ? tCurrent("pack.scenes.addTo", { name }) : undefined}
            className="inline-flex items-center gap-1 min-h-7 pointer-coarse:min-h-11 px-1.5 text-xs text-muted-foreground hover:text-foreground"
          >
            <Plus className="w-3.5 h-3.5" />
            {tCurrent("pack.scenes.add")}
          </button>
        )}
        {block.removed.length > 0 && (
          <button
            type="button"
            onClick={restore}
            className="inline-flex items-center gap-1 min-h-7 pointer-coarse:min-h-11 px-1.5 text-xs text-muted-foreground hover:text-foreground"
          >
            <RotateCcw className="w-3 h-3" />
            {tCurrent("pack.scenes.removedRestore", { count: block.removed.length })}
          </button>
        )}
      </div>
      <PinnedConflicts lines={conflictLines} />
      {adding && (
        <AddTagsField
          label={showName ? tCurrent("pack.scenes.addTo", { name }) : tCurrent("pack.scenes.addToCharacter")}
          onAdd={(text) => scenes.addTraits(name, text).length > 0}
          onDone={() => setAdding(false)}
          refusedMessage={tCurrent("pack.scenes.refusedPeople")}
        />
      )}
      {foldLabel && foldedChips.length > 0 && (
        <div>
          <button
            type="button"
            onClick={() => setShowMore((v) => !v)}
            aria-expanded={showMore}
            className="inline-flex items-center gap-1 min-h-7 pointer-coarse:min-h-11 text-xs text-muted-foreground hover:text-foreground"
          >
            {foldLabel} ({foldedChips.length})
            <ChevronDown className={`w-3.5 h-3.5 transition-transform ${showMore ? "rotate-180" : ""}`} />
          </button>
          {showMore && (
            <div className="mt-1.5 flex flex-wrap gap-1.5 pointer-coarse:mt-4 pointer-coarse:gap-x-3.5 pointer-coarse:gap-y-5">
              {foldedChips.map((chip) => (
                <TraitChip key={chip.tag} chip={chip} onToggle={toggle} onRemove={remove} />
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

interface PackScenesPanelProps {
  scenes: UsePackScenesResult
  settings: ScenePackSettings
  onSettingsChange: (settings: ScenePackSettings) => void
  /** Removed base tags never appear. */
  onToggleRemovedTag: (tag: string) => void
  onSetRole: (character: string, role: CastRole) => void
  /** The search for scenes with the cast's people, when the source doesn't ask for them ("hetero, beach"). */
  compositionSearch?: string | null
  onUseCompositionSearch?: () => void
  /** The source is the search for the cast's group (the query it runs). */
  castSourceQuery?: string | null
  /** The app switched the source to `castSourceQuery` on its own. */
  castSourceAuto?: boolean
  /** Else a pasted prompt or a character; names the fold of the base's other tags. */
  baseIsCard: boolean
  hasMultipleCharacters: boolean
  isCollecting: boolean
  loadedPostCount: number
  promptCount: number
  canLoadMorePosts: boolean
  onLoadMorePosts: () => void
  onOpenSource: () => void
  /** Offered under Scenery › Pick a scene. */
  sceneIdeas?: SceneIdeaControls
  /** Scene ideas above it aren't offered. */
  contentRating?: PackRatingMode | null
}

/** Why posts were left out, with the verb agreeing with the count. */
function reasonsOf(scenes: UsePackScenesResult): string[] {
  const stats = scenes.pool?.stats
  if (!stats) return []
  const line = (n: number, one: MessageKey, many: MessageKey) =>
    n > 0 ? [tCurrent(n === 1 ? one : many, { count: n })] : []
  return [
    ...line(scenes.otherRatingPosts, "pack.scenes.reason.otherRatingOne", "pack.scenes.reason.otherRatingMany"),
    ...line(stats.blocked, "pack.scenes.reason.blockedOne", "pack.scenes.reason.blockedMany"),
    ...line(stats.notIllustration, "pack.scenes.reason.photoOne", "pack.scenes.reason.photoMany"),
    ...line(stats.nearDuplicates, "pack.scenes.reason.duplicateOne", "pack.scenes.reason.duplicateMany"),
    ...line(stats.unextractable, "pack.scenes.reason.noCharacterOne", "pack.scenes.reason.noCharacterMany"),
    ...line(stats.belowQuality, "pack.scenes.reason.lowQualityOne", "pack.scenes.reason.lowQualityMany"),
    ...line(
      stats.incompatible,
      scenes.compositions.length > 1
        ? "pack.scenes.reason.groupPickOne"
        : "pack.scenes.reason.groupOne",
      scenes.compositions.length > 1
        ? "pack.scenes.reason.groupPickMany"
        : "pack.scenes.reason.groupMany"
    ),
  ]
}

function PackScenesPanelComponent({
  scenes,
  settings,
  onSettingsChange,
  onToggleRemovedTag,
  onSetRole,
  compositionSearch = null,
  onUseCompositionSearch,
  castSourceQuery = null,
  castSourceAuto = false,
  baseIsCard,
  hasMultipleCharacters,
  isCollecting,
  loadedPostCount,
  promptCount,
  canLoadMorePosts,
  onLoadMorePosts,
  onOpenSource,
  sceneIdeas,
  contentRating = null,
}: PackScenesPanelProps) {
  useI18n()
  const peopleId = useId()
  const situationsId = useId()
  const { pool, compositions, people, disabledSituations, enabledScenes } = scenes
  const isCast = scenes.castSize >= 2
  const off = new Set(disabledSituations)
  const set = <K extends keyof ScenePackSettings>(key: K, value: ScenePackSettings[K]) => onSettingsChange({ ...settings, [key]: value })

  // With two or more characters, a single outfit (the base's, a library one) has no clear owner.
  const hasOutfits = scenes.characterOutfits.length > 0
  const clothingOptions = isCast
    ? [CLOTHING_FROM_SCENE, CLOTHING_OWN, ...(hasOutfits ? [CLOTHING_CAST_OUTFITS] : [])]
    : [CLOTHING_FROM_SCENE, ...(scenes.hasBaseClothing ? [CLOTHING_FROM_BASE] : []), CLOTHING_FROM_LIBRARY, ...(hasOutfits ? [CLOTHING_CHARACTER] : [])]
  const clothing = clothingOptions.some((o) => o.value === settings.clothing) ? settings.clothing : "scene"

  const noScenes = !!pool && pool.scenes.length === 0
  const finding = !scenes.loadFailed && (!pool || (noScenes && isCollecting))
  const allOff = !!pool && pool.scenes.length > 0 && enabledScenes === 0
  const fewScenes = enabledScenes > 0 && enabledScenes < promptCount
  const reasons = reasonsOf(scenes)
  const peopleValues = compositions.map((c) => c.people)
  const currentPeople = peopleValues.find((p) => !!people && p.girls === people.girls && p.boys === people.boys) ?? peopleValues[0]
  const inventedLine = settings.inventedScenes ? inventedScenesLine(scenes.inventedScenes, pool?.stats.invented ?? 0) : null


  return (
    <div className="@container space-y-2">
      <section className={sectionClass} aria-label={tCurrent(isCast ? "pack.scenes.characters" : "pack.scenes.character")} data-pack-tour="scene-characters">
        <div>
          <h3 className="text-sm font-semibold">{tCurrent(isCast ? "pack.scenes.characters" : "pack.scenes.character")}</h3>
          <p className="text-xs text-muted-foreground">
            {tCurrent(isCast ? "pack.scenes.charactersHint" : "pack.scenes.characterHint")} {tCurrent("pack.scenes.unchangedScenes")}
          </p>
        </div>
        {hasMultipleCharacters && (
          <p className="text-xs text-muted-foreground">{tCurrent("pack.scenes.manyTraits")}</p>
        )}
        {scenes.blocks.map((block, index) => (
          <CharacterBlock
            key={block.character || index}
            block={block}
            isBase={index === 0}
            showName={isCast}
            foldLabel={
              index === 0
                ? tCurrent(baseIsCard ? "pack.scenes.moreCard" : "pack.scenes.morePrompt")
                : null
            }
            isCollecting={isCollecting}
            scenes={scenes}
            onToggleRemovedTag={onToggleRemovedTag}
            onSetRole={onSetRole}
          />
        ))}
        <p className="flex items-start gap-1 text-xs text-muted-foreground">
          <Pin className="w-3 h-3 flex-shrink-0 mt-0.5" aria-hidden />
          <span>{tCurrent("pack.scenes.pinnedHint")}</span>
        </p>
      </section>

      {scenes.loadFailed && (
        <section className={`${sectionClass} border-warning-border bg-warning-soft`} role="alert">
          <WarningTitle>{tCurrent("pack.scenes.loadFailedTitle")}</WarningTitle>
          <p className="text-xs text-foreground/85">{tCurrent("pack.scenes.loadFailedBody")}</p>
          <ActionButton onClick={scenes.retryLoad} icon={RefreshCw}>{tCurrent("pack.scenes.tryAgain")}</ActionButton>
        </section>
      )}
      {finding && (
        <section className={`${sectionClass} flex items-center gap-2`} aria-live="polite">
          <Loader2 className="w-4 h-4 animate-spin text-mode-pack-text flex-shrink-0" />
          <p className="text-xs text-muted-foreground">{tCurrent("pack.scenes.finding")}</p>
        </section>
      )}
      {isCast && castSourceQuery && castSourceAuto && !scenes.castHasNoScenes && (
        <section className={`${sectionClass} flex flex-wrap items-center justify-between gap-2`} aria-live="polite">
          <p className="text-xs text-muted-foreground min-w-0">
            {tCurrent("pack.scenes.castSource", { query: castSourceQuery })}
          </p>
          <Button type="button" size="sm" variant="outline" onClick={onOpenSource} className="h-8 pointer-coarse:h-11 text-xs">
            {tCurrent("pack.scenes.addTheme")}
          </Button>
        </section>
      )}
      {scenes.castHasNoScenes && !isCollecting && (
        <section className={`${sectionClass} border-warning-border bg-warning-soft`} aria-live="polite">
          <WarningTitle>
            {scenes.castSize === 2
              ? tCurrent("pack.scenes.noRoomBoth")
              : tCurrent("pack.scenes.noRoomAll", { count: scenes.castSize })}
          </WarningTitle>
          {castSourceQuery ? (
            <p className="text-xs text-foreground/85">
              {tCurrent("pack.scenes.noRoomSource", {
                next: tCurrent(
                  canLoadMorePosts
                    ? "pack.scenes.collectOrChange"
                    : "pack.scenes.removeOrChange",
                ),
              })}
            </p>
          ) : (
            <p className="text-xs text-foreground/85">
              {tCurrent("pack.scenes.noRoomOther")}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            {!castSourceQuery && compositionSearch && onUseCompositionSearch && (
              <ActionButton onClick={onUseCompositionSearch} icon={Database}>{tCurrent("pack.scenes.searchFor", { query: compositionSearch })}</ActionButton>
            )}
            {castSourceQuery && canLoadMorePosts && <ActionButton onClick={onLoadMorePosts} icon={RefreshCw}>{tCurrent("pack.scenes.collectMore")}</ActionButton>}
            <ActionButton onClick={onOpenSource}>{tCurrent("pack.scenes.changeSource")}</ActionButton>
          </div>
        </section>
      )}
      {noScenes && !isCollecting && !scenes.castHasNoScenes && (
        <section className={`${sectionClass} border-warning-border bg-warning-soft`} aria-live="polite">
          <WarningTitle>{tCurrent("pack.scenes.noUsable")}</WarningTitle>
          {reasons.length > 0 ? (
            <div className="text-xs text-foreground/85">
              <p>{tCurrent("pack.scenes.outOf", { posts: countText(loadedPostCount, "post") })}</p>
              <ul className="mt-1 list-disc pl-5 space-y-0.5">
                {reasons.map((text) => (
                  <li key={text}>{text}</li>
                ))}
              </ul>
            </div>
          ) : (
            <p className="text-xs text-foreground/85">{tCurrent("pack.scenes.noPosts")}</p>
          )}
          <div className="flex flex-wrap gap-2">
            {canLoadMorePosts && <ActionButton onClick={onLoadMorePosts} icon={RefreshCw}>{tCurrent("pack.scenes.collectMore")}</ActionButton>}
            <ActionButton onClick={onOpenSource} icon={Database}>{tCurrent("pack.scenes.changeSource")}</ActionButton>
          </div>
        </section>
      )}

      {compositions.length > 0 && currentPeople && (
        <section className={sectionClass} aria-labelledby={peopleId} data-pack-tour="scene-people">
          <h3 id={peopleId} className="text-sm font-semibold">{tCurrent("pack.scenes.who")}</h3>
          <div
            className="flex flex-wrap gap-1.5"
            role="radiogroup"
            aria-labelledby={peopleId}
            onKeyDown={(e) => radioGroupKeyDown(e, peopleValues, currentPeople, scenes.setPeople)}
          >
            {compositions.map((c) => {
              const active = c.people === currentPeople
              const label = compositionLabel(c.people)
              return (
                <button
                  key={`${c.people.girls}/${c.people.boys}`}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  tabIndex={active ? 0 : -1}
                  aria-label={`${label}, ${countText(c.scenes, "scene")}`}
                  onClick={() => scenes.setPeople(c.people)}
                  className={`inline-flex items-center gap-1.5 min-h-8 pointer-coarse:min-h-11 rounded-md border px-2.5 text-xs transition-colors ${
                    active ? "bg-mode-pack text-mode-pack-foreground border-transparent" : "bg-background border-border/70 text-foreground hover:bg-muted"
                  }`}
                >
                  <span className="font-medium">{label}</span>
                  <span className={`tabular-nums ${active ? "text-mode-pack-foreground/80" : "text-muted-foreground"}`}>{c.scenes}</span>
                </button>
              )
            })}
          </div>
        </section>
      )}

      {pool && pool.situations.length > 0 && (
        <section className={sectionClass} aria-labelledby={situationsId} data-pack-tour="scene-situations">
          <div className="flex items-baseline justify-between gap-2 flex-wrap">
            <h3 id={situationsId} className="text-sm font-semibold">{tCurrent("pack.scenes.situations")}</h3>
            <span className="text-xs text-muted-foreground tabular-nums">
              {tCurrent("pack.scenes.onCount", {
                enabled: enabledScenes,
                total: countText(pool.scenes.length, "scene"),
              })}
            </span>
          </div>
          <p className="text-xs text-muted-foreground">{tCurrent("pack.scenes.situationsHint")}</p>
          <ul className="grid grid-cols-1 @xl:grid-cols-2 gap-1.5">
            {pool.situations.map((situation) => {
              const on = !off.has(situation.id)
              const label = situationLabel(situation)
              const switchId = `pack-situation-${situation.id.replace(/[^a-z0-9]+/gi, "-")}`
              return (
                <li
                  key={situation.id}
                  className={`flex items-center gap-2.5 rounded-lg border px-2.5 py-2 ${on ? "border-border/60 bg-background/60" : "border-dashed border-border/60"}`}
                >
                  <div className={`flex -space-x-2 flex-shrink-0 ${on ? "" : "opacity-40"}`} aria-hidden>
                    {situation.previews.map((src) => (
                      <div key={src} className="relative w-8 h-11 rounded-md overflow-hidden bg-muted border border-background">
                        <Image src={getPostThumbnailUrl(src)} alt="" fill sizes="32px" className="object-cover" unoptimized />
                      </div>
                    ))}
                  </div>
                  <label htmlFor={switchId} className="min-w-0 flex-1 cursor-pointer">
                    <span className={`block text-xs font-medium truncate ${on ? "text-foreground" : "text-muted-foreground"}`} title={label}>
                      {label}
                    </span>
                    <span className="block text-xs text-muted-foreground tabular-nums">{countText(situation.sceneIds.length, "scene")}</span>
                  </label>
                  {/* The switch is 24px tall; the wrapper gives it a 44px target on touch. */}
                  <span className="flex items-center justify-center pointer-coarse:min-h-11 pointer-coarse:min-w-11">
                    <Switch
                      id={switchId}
                      checked={on}
                      onCheckedChange={() => scenes.toggleSituation(situation.id)}
                      className="data-[state=checked]:bg-mode-pack"
                    />
                  </span>
                </li>
              )
            })}
          </ul>
          {allOff && (
            <p className="flex flex-wrap items-center gap-2 text-xs text-warning-text">
              <AlertTriangle className="w-3.5 h-3.5 flex-shrink-0" />
              {tCurrent("pack.scenes.turnOnOne")}
              <Button type="button" size="sm" variant="outline" onClick={scenes.enableAllSituations} className="h-7 pointer-coarse:h-11 text-xs">
                {tCurrent("pack.scenes.turnAllOn")}
              </Button>
            </p>
          )}
          {fewScenes && isCast && compositionSearch && onUseCompositionSearch && (
            <p className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              {tCurrent("pack.scenes.fewGroup")}
              <Button type="button" size="sm" variant="outline" onClick={onUseCompositionSearch} className="h-7 pointer-coarse:h-11 text-xs">
                {tCurrent("pack.scenes.searchFor", { query: compositionSearch })}
              </Button>
            </p>
          )}
          {fewScenes && (
            <p className="flex items-start gap-1.5 text-xs text-warning-text">
              <AlertTriangle className="w-3.5 h-3.5 flex-shrink-0 mt-px" />
              {settings.mix === "faithful"
                ? tCurrent(
                    enabledScenes === 1
                      ? "pack.scenes.fewFaithfulOne"
                      : "pack.scenes.fewFaithfulMany",
                    {
                      scenes: enabledScenes,
                      prompts: countText(enabledScenes, "prompt"),
                    },
                  )
                : tCurrent(
                    enabledScenes === 1
                      ? "pack.scenes.fewRemixOne"
                      : "pack.scenes.fewRemixMany",
                    { scenes: enabledScenes },
                  )}
            </p>
          )}
        </section>
      )}

      <section className={sectionClass} aria-label={tCurrent("pack.scenes.optionsAria")} data-pack-tour="scene-options">
        <Segmented label={tCurrent("pack.scenes.mix")} value={settings.mix} options={MIX_OPTIONS} onChange={(v) => set("mix", v)} />
        <div className="h-px bg-border/50" />
        <Segmented
          label={tCurrent("pack.scenes.clothing")}
          value={clothing}
          options={clothingOptions}
          onChange={(v) => set("clothing", v)}
          extra={clothing === "library" ? (
            <p className="text-xs text-muted-foreground">
              {scenes.libraryOutfitCount === null
                ? tCurrent("pack.scenes.libraryLoading")
                : scenes.libraryOutfitCount === 0
                  ? tCurrent("pack.scenes.libraryEmpty")
                  : tCurrent("pack.scenes.libraryCount", {
                      outfits: countText(scenes.libraryOutfitCount, "outfit"),
                    })}
            </p>
          ) : clothing === "character" ? (
            <CharacterOutfitPicker
              entries={scenes.characterOutfits}
              showName={isCast}
              onChange={(character, name) => set("characterOutfits", { ...settings.characterOutfits, [character]: name })}
            />
          ) : null}
        />
        <div className="h-px bg-border/50" />
        <Segmented
          label={tCurrent("pack.scenes.scenery")}
          value={settings.scenery}
          options={sceneIdeas ? SCENERY_OPTIONS : SCENERY_OPTIONS.filter((o) => o.value !== "picked")}
          onChange={(v) => set("scenery", v)}
          extra={settings.scenery === "picked" && sceneIdeas ? (
            <div className="space-y-1.5">
              {sceneIdeas.applied.length === 0 && (
                <p className="text-xs text-muted-foreground">{tCurrent("pack.scenes.noSceneChosen")}</p>
              )}
              <PackSceneIdeas controls={sceneIdeas} rating={contentRating} />
            </div>
          ) : null}
        />
        <div className="h-px bg-border/50" />
        <SwitchRow
          id="pack-scene-extras"
          title={tCurrent("pack.scenes.equipment")}
          hint={tCurrent("pack.scenes.equipmentHint")}
          checked={settings.extras}
          onChange={(v) => set("extras", v)}
        />
        {/* Only where this deployment has a scene model (NEXT_PUBLIC_SCENE_MODEL_URL). */}
        {scenes.inventedScenesAvailable && (
          <>
            <div className="h-px bg-border/50" />
            <div className="space-y-1">
              <SwitchRow
                id="pack-scene-invented"
                title={INVENTED_TEXT.title}
                hint={INVENTED_TEXT.hint}
                checked={settings.inventedScenes === true}
                onChange={(v) => set("inventedScenes", v)}
              />
              {inventedLine && (
                <p
                  className={`flex items-center gap-1.5 text-xs ${scenes.inventedScenes.phase === "failed" || scenes.inventedScenes.phase === "unavailable" ? "text-warning-text" : "text-muted-foreground"}`}
                  role="status"
                >
                  {(scenes.inventedScenes.phase === "loading" || scenes.inventedScenes.phase === "generating") && (
                    <Loader2 className="w-3 h-3 animate-spin flex-shrink-0" aria-hidden />
                  )}
                  {inventedLine}
                </p>
              )}
            </div>
          </>
        )}
      </section>
    </div>
  )
}

export const PackScenesPanel = memo(PackScenesPanelComponent)
