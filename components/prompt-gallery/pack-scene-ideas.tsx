"use client"

/**
 * "Scene ideas" in the classic builder: a searchable list of named scenes, each added one with its
 * own chips. Everything goes by id: several entries can share a title.
 */
import { memo, useEffect, useMemo, useRef, useState } from "react"
import { AlertTriangle, CalendarDays, Check, Lightbulb, Pin, RotateCcw, X } from "lucide-react"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command"
import { useLowMotion } from "@/hooks/use-low-motion"
import { tCurrent, useI18n } from "@/lib/i18n/use-i18n"
import type { PackRatingMode } from "@/hooks/use-pack-seed-search"
import type { SceneIdeaControls } from "@/hooks/use-pack-mode"
import {
  groupSceneIdeas,
  loadSceneIdeas,
  matchedOptionalTags,
  offeredSceneIdeas,
  sceneIdeaChips,
  sceneIdeasForRating,
  searchSceneIdeas,
  type SceneIdea,
  type SceneIdeaChip,
} from "@/lib/pack/scene-ideas"

/** Up to `max` tags joined, with "+N" for the rest. */
export function previewTags(tags: readonly string[], max: number): string {
  const shown = tags.slice(0, max).join(", ")
  return tags.length > max ? `${shown} +${tags.length - max}` : shown
}

/** Room kept under the popover for the builder's fixed Generate bar (mobile). */
const BOTTOM_BAR_ROOM = 96

/** One chip of an added scene: select it to pin it or dash it; the X leaves it out. */
function IdeaChip({ chip, onToggle, onRemove }: { chip: SceneIdeaChip; onToggle: () => void; onRemove: () => void }) {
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
        aria-label={tCurrent("pack.ideas.pinAria", { tag: chip.tag })}
        title={tCurrent(pinned ? "pack.ideas.pinnedTitle" : "pack.ideas.unpinnedTitle")}
        onClick={onToggle}
        className="relative inline-flex items-center gap-1 min-w-0 rounded-l-md pl-1.5 pr-1 py-0.5 hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:after:absolute pointer-coarse:after:-inset-y-2.5 pointer-coarse:after:inset-x-0 pointer-coarse:after:content-['']"
      >
        {pinned && <Pin className="w-3 h-3 flex-shrink-0" aria-hidden />}
        <span className="truncate max-w-[14rem]">{chip.tag}</span>
      </button>
      <button
        type="button"
        onClick={onRemove}
        aria-label={tCurrent("pack.ideas.leaveAria", { tag: chip.tag })}
        className="relative mr-0.5 rounded p-0.5 text-faint-foreground opacity-0 group-hover:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100 pointer-coarse:px-2.5 pointer-coarse:after:absolute pointer-coarse:after:-inset-y-3.5 pointer-coarse:after:left-0 pointer-coarse:after:-right-3 pointer-coarse:after:content-[''] hover:text-destructive-text hover:bg-destructive-soft transition-[color,background-color,opacity]"
      >
        <X className="w-3 h-3" />
      </button>
    </span>
  )
}

interface PackSceneIdeasProps {
  controls: SceneIdeaControls
  /** The pack's content rating: scenes above it aren't offered (nor used, if added before). */
  rating: PackRatingMode | null
}

function PackSceneIdeasComponent({ controls, rating }: PackSceneIdeasProps) {
  useI18n()
  const lowMotion = useLowMotion()
  const inputRef = useRef<HTMLInputElement>(null)
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState("")
  const [ideas, setIdeas] = useState<SceneIdea[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [status, setStatus] = useState("")

  // The list loads the first time the picker opens (and again after a failed load).
  useEffect(() => {
    if (!open || ideas) return
    let active = true
    void loadSceneIdeas().then((list) => {
      if (!active) return
      if (list.length === 0) setFailed(true)
      else {
        setFailed(false)
        setIdeas(list)
      }
    })
    return () => {
      active = false
    }
  }, [open, ideas])

  const month = new Date().getMonth() + 1
  const offered = useMemo(() => (ideas ? offeredSceneIdeas(ideas, rating) : []), [ideas, rating])
  const groups = useMemo(() => groupSceneIdeas(searchSceneIdeas(offered, query), month), [offered, query, month])
  const appliedIds = useMemo(() => new Set(controls.applied.map((idea) => idea.id)), [controls.applied])
  const usable = useMemo(() => new Set(sceneIdeasForRating(controls.applied, rating).map((idea) => idea.id)), [controls.applied, rating])

  const toggle = (idea: SceneIdea) => {
    if (appliedIds.has(idea.id)) {
      controls.remove(idea.id)
      setStatus(tCurrent("pack.ideas.removedStatus", { title: idea.title }))
    } else {
      controls.add(idea)
      setStatus(tCurrent("pack.ideas.addedStatus", { title: idea.title }))
    }
    inputRef.current?.focus()
  }
  const removeIdea = (idea: SceneIdea) => {
    controls.remove(idea.id)
    setStatus(tCurrent("pack.ideas.removedStatus", { title: idea.title }))
  }

  return (
    <div className="space-y-2">
      <Popover open={open} onOpenChange={setOpen} closeOnScroll={false}>
        <PopoverTrigger asChild>
          <button
            type="button"
            aria-haspopup="dialog"
            className="self-start inline-flex items-center gap-1 min-h-7 pointer-coarse:min-h-11 text-xs text-muted-foreground hover:text-foreground"
          >
            <Lightbulb className="w-3.5 h-3.5" aria-hidden />
            {tCurrent("pack.ideas.browse")}
          </button>
        </PopoverTrigger>
        <PopoverContent
          align="start"
          sideOffset={6}
          collisionPadding={{ top: 8, left: 8, right: 8, bottom: BOTTOM_BAR_ROOM }}
          hideWhenDetached
          className={`w-[min(22rem,calc(100vw-2rem))] p-0 rounded-xl overflow-hidden ${lowMotion ? "data-[state=open]:animate-none data-[state=closed]:animate-none" : ""}`}
        >
          <Command shouldFilter={false} label={tCurrent("pack.ideas.label")}>
            <CommandInput ref={inputRef} value={query} onValueChange={setQuery} placeholder={tCurrent("pack.ideas.searchPlaceholder")} aria-label={tCurrent("pack.ideas.searchAria")} />
            <CommandList className="max-h-[min(20rem,calc(var(--radix-popover-content-available-height,60vh)-7rem))]">
              {!ideas ? (
                <p className="px-3 py-6 text-center text-xs text-muted-foreground" role="status">
                  {failed ? tCurrent("pack.ideas.loadFailed") : tCurrent("pack.ideas.loading")}
                </p>
              ) : (
                <>
                  <CommandEmpty className="px-3 py-6 text-center text-xs text-muted-foreground">{tCurrent("pack.ideas.noMatch")}</CommandEmpty>
                  {groups.map((group) => (
                    <CommandGroup
                      key={group.key}
                      heading={
                        group.key === "season"
                          ? tCurrent("pack.ideas.thisMonth")
                          : tCurrent(`pack.ideas.category.${group.key}` as "pack.ideas.category.place")
                      }
                    >
                      {group.ideas.map((idea) => {
                        const isAdded = appliedIds.has(idea.id)
                        const via = matchedOptionalTags(idea, query)
                        return (
                          <CommandItem key={idea.id} value={idea.id} onSelect={() => toggle(idea)} className="items-start gap-2 py-2 pointer-coarse:py-3">
                            <span className="mt-0.5 w-4 flex-shrink-0" aria-hidden>
                              {isAdded ? <Check className="w-4 h-4 text-mode-pack-text" /> : null}
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="flex items-center gap-1.5 text-sm font-medium">
                                <span className="truncate">{idea.title}</span>
                                {group.key === "season" && <CalendarDays className="w-3.5 h-3.5 flex-shrink-0 text-mode-pack-text" aria-label={tCurrent("pack.ideas.inSeason")} />}
                                {isAdded && <span className="sr-only">{tCurrent("pack.ideas.added")}</span>}
                              </span>
                              <span className="block truncate font-mono text-xs text-muted-foreground">{previewTags(idea.tags, 4)}</span>
                              {via.length > 0 && (
                                <span className="block truncate text-xs text-muted-foreground">
                                  {tCurrent("pack.ideas.oftenWith", {
                                    tags: via.join(", "),
                                  })}
                                </span>
                              )}
                            </span>
                          </CommandItem>
                        )
                      })}
                    </CommandGroup>
                  ))}
                </>
              )}
            </CommandList>
            <p className="border-t border-border/60 px-3 py-2 text-xs text-muted-foreground">
              {tCurrent("pack.ideas.selectHint")}
            </p>
          </Command>
        </PopoverContent>
      </Popover>

      {controls.applied.map((idea) => {
        const chips = sceneIdeaChips(idea, (tag) => controls.states.get(tag))
        const shown = chips.filter((chip) => chip.state !== "removed")
        const removed = chips.filter((chip) => chip.state === "removed")
        return (
          <div key={idea.id} className="space-y-1.5 rounded-lg border border-border/50 bg-background/40 p-2.5">
            <div className="flex items-center justify-between gap-2">
              <h4 className="min-w-0 truncate text-xs font-semibold">{idea.title}</h4>
              <button
                type="button"
                onClick={() => removeIdea(idea)}
                aria-label={tCurrent("pack.ideas.removeAria", { title: idea.title })}
                className="relative rounded p-0.5 text-faint-foreground hover:text-destructive-text hover:bg-destructive-soft transition-colors pointer-coarse:p-2.5"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            {!usable.has(idea.id) && (
              <p className="flex items-start gap-1.5 text-xs text-warning-text">
                <AlertTriangle className="w-3 h-3 flex-shrink-0 mt-0.5" aria-hidden />
                {tCurrent("pack.ideas.notUsed")}
              </p>
            )}
            <div className="flex flex-wrap items-center gap-1.5 pointer-coarse:gap-x-3.5 pointer-coarse:gap-y-5">
              {shown.map((chip) => (
                <IdeaChip
                  key={chip.tag}
                  chip={chip}
                  onToggle={() => controls.setState(chip.tag, chip.state === "pinned" ? "scene" : "pinned")}
                  onRemove={() => controls.setState(chip.tag, "removed")}
                />
              ))}
              {removed.length > 0 && (
                <button
                  type="button"
                  onClick={() => removed.forEach((chip) => controls.setState(chip.tag, null))}
                  className="inline-flex items-center gap-1 min-h-7 pointer-coarse:min-h-11 px-1.5 text-xs text-muted-foreground hover:text-foreground"
                >
                  <RotateCcw className="w-3 h-3" />
                  {tCurrent("pack.ideas.removedRestore", { count: removed.length })}
                </button>
              )}
            </div>
          </div>
        )
      })}
      {controls.applied.length > 0 && (
        <p className="flex items-start gap-1 text-xs text-muted-foreground">
          <Pin className="w-3 h-3 flex-shrink-0 mt-0.5" aria-hidden />
          <span>{tCurrent("pack.ideas.pinnedHint")}</span>
        </p>
      )}
      <p className="text-xs text-muted-foreground empty:hidden" role="status" aria-live="polite">{status}</p>
    </div>
  )
}

export const PackSceneIdeas = memo(PackSceneIdeasComponent)
