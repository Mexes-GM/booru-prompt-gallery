"use client"

/**
 * Pack Mode's entry point: the search's character, a character typed by name, a card or a prompt.
 * Nothing is fetched from here; "From a card" leaves the gallery in "pick a base" mode. Several
 * names make a group: the first is the base, the others join its cast.
 */
import { useCallback, useEffect, useState } from "react"
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { BUILDER_SWITCH_TEXT } from "./pack/builder-switch"
import { ImageIcon, PenLine, ArrowLeft, Plus, Search, UserRound, Users, X } from "lucide-react"
import type { BooruProvider } from "@/lib/booru/types"
import type { CastMember, PromptPart } from "@/lib/pack/brief"
import { migratePackPreferences } from "@/lib/pack/pack-config-migration"
import { userPreferences } from "@/lib/storage"
import { hasVaryingPart, usePromptReading } from "@/hooks/use-prompt-reading"
import { PromptOverview } from "./pack/prompt-overview"
import { CastPickerForm } from "./pack/cast-picker"
import { CAST_PICKER_TEXT } from "./pack/pack-text"
import { MAX_CAST, castFromNames } from "@/lib/pack/scene/cast"
import { tCurrent, useI18n } from "@/lib/i18n/use-i18n"
import { PackCharacterSearch } from "./pack-character-search"
import { TagAutocompleteTextarea } from "./tag-autocomplete-textarea"

export interface PackEntryModalProps {
  isOpen: boolean
  /** Initial value for the "From my prompt" textarea. */
  initialPrompt: string
  /** Opens straight into the prompt view (the builder's "Edit" on a prompt base). */
  startInPromptView?: boolean
  onChooseCard: () => void
  onSubmitPrompt: (text: string, choice?: { varies: PromptPart[]; slots: Record<string, string> }) => void
  /** The app's tag slots, to read the prompt with. */
  tagOverrides: Record<string, string>
  onCancel: () => void
  /** The one character the current search is about, if any. */
  searchCharacter?: string | null
  /** The search's tags a pack can use; the search is offered when there are any, or a character. */
  searchTags?: readonly string[]
  onChooseSearch?: () => void
  /** The typed characters, with spaces ("hatsune miku"); the first is the base. */
  onSubmitCharacters: (characters: string[]) => void
  /** "Open in the classic builder". */
  classic?: boolean
  onClassicChange?: (classic: boolean) => void
  /** "Add several at once", in the new builder only. `provider`: the site, for its names. */
  onSubmitCast?: (members: CastMember[]) => void
  provider?: BooruProvider
}

const packPreferences = () => migratePackPreferences(userPreferences.getPackPreferences(), userPreferences.getPackModeConfigV2())

function storedVaries(): PromptPart[] {
  try {
    return packPreferences().promptVaries ?? []
  } catch {
    return []
  }
}

function storeVaries(varies: PromptPart[]): void {
  try {
    userPreferences.setPackPreferences({ ...packPreferences(), promptVaries: varies })
  } catch {
    // Storage unavailable: the choice lasts this pack.
  }
}

export function PackEntryModal({ isOpen, initialPrompt, startInPromptView = false, onChooseCard, onSubmitPrompt, tagOverrides, onCancel, searchCharacter, searchTags = [], onChooseSearch, onSubmitCharacters, classic = false, onClassicChange, onSubmitCast, provider = "danbooru" }: PackEntryModalProps) {
  useI18n()
  const [view, setView] = useState<"choose" | "prompt" | "character" | "cast">("choose")
  const castOffered = !!onSubmitCast && !classic
  const [promptText, setPromptText] = useState(initialPrompt)
  // The parts that vary, as chosen last time.
  const [varies, setVaries] = useState<PromptPart[]>(storedVaries)
  const setVarying = useCallback((part: PromptPart, on: boolean) => {
    setVaries((prev) => (on ? [...prev.filter((p) => p !== part), part] : prev.filter((p) => p !== part)))
  }, [])
  const [starting, setStarting] = useState(false)
  const prompt = usePromptReading(isOpen && view === "prompt" && !classic ? promptText : "", tagOverrides)
  const [characters, setCharacters] = useState<string[]>([])
  const [addingCharacter, setAddingCharacter] = useState(true)
  const [suggestionsOpen, setSuggestionsOpen] = useState(false)

  // Reset the screen every time it opens, so a previous "Back" doesn't leak into the next use.

  /* eslint-disable react-hooks/set-state-in-effect -- mirrors external state
     (the modal's open/closed prop and the last-remembered prompt from
     storage) into local UI state on open, not derived from render inputs. */
  useEffect(() => {
    if (isOpen) {
      setView(startInPromptView ? "prompt" : "choose")
      setPromptText(initialPrompt)
      setCharacters([])
      setAddingCharacter(true)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen])
  /* eslint-enable react-hooks/set-state-in-effect */

  // A name already in the list, or one past the limit, isn't added twice ("Add a character" works the same way).
  // Stable: the search re-runs its lookup whenever onPick changes.
  const addCharacter = useCallback((character: string) => {
    setCharacters((prev) => castFromNames([...prev, character]))
    setAddingCharacter(false)
  }, [])
  const removeCharacter = (character: string) => {
    const next = characters.filter((c) => c !== character)
    setCharacters(next)
    if (next.length === 0) setAddingCharacter(true)
  }
  const searching = (addingCharacter || characters.length === 0) && characters.length < MAX_CAST

  const handleContinue = async () => {
    if (!promptText.trim() || starting) return
    if (classic) {
      onSubmitPrompt(promptText)
      return
    }
    if (prompt.overview && hasVaryingPart(prompt.overview)) storeVaries(varies)
    setStarting(true)
    try {
      onSubmitPrompt(promptText, { varies, slots: await prompt.slotsFor(promptText) })
    } finally {
      setStarting(false)
    }
  }

  return (
    <Dialog open={isOpen} onOpenChange={(open) => { if (!open) onCancel() }}>
      <DialogContent
        className="max-h-dvh max-w-md overflow-y-auto overscroll-contain sm:max-h-[calc(100dvh-2rem)]"
        // A click outside must not throw away what was typed: X, Cancel and Escape close it.
        onInteractOutside={(e) => e.preventDefault()}
        onEscapeKeyDown={(e) => {
        // The first Escape closes the character suggestions; the dialog stays.
        if (view === "character" && suggestionsOpen) { e.preventDefault(); return }
        onCancel()
      }}>
        {view === "choose" ? (
          <>
            <DialogHeader>
              <DialogTitle>{tCurrent("pack.entry.title")}</DialogTitle>
              <DialogDescription>
                {tCurrent("pack.entry.description")}
              </DialogDescription>
            </DialogHeader>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 py-2">
              {(searchCharacter || searchTags.length > 0) && onChooseSearch && (
                <button
                  type="button"
                  onClick={onChooseSearch}
                  className="sm:col-span-2 flex items-center gap-3 rounded-lg border border-mode-pack-border bg-mode-pack-soft p-4 text-left transition-colors duration-200 hover:border-mode-pack"
                >
                  <Search className="w-6 h-6 flex-shrink-0 text-mode-pack-text" aria-hidden="true" />
                  <span className="min-w-0">
                    <span className="block text-sm font-medium">
                      {tCurrent("pack.entry.fromSearch", {
                        value: searchCharacter ?? searchTags.slice(0, 3).join(", "),
                      })}
                    </span>
                    <span className="block text-xs text-muted-foreground">
                      {searchCharacter
                        ? tCurrent("pack.entry.fromSearchCharacterHint")
                        : tCurrent("pack.entry.fromSearchTagsHint")}
                    </span>
                  </span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setView("character")}
                className="sm:col-span-2 flex items-center gap-3 rounded-lg border border-border/50 bg-muted/30 p-4 text-left transition-colors duration-200 hover:bg-mode-pack-soft hover:border-mode-pack-border"
              >
                <UserRound className="w-6 h-6 flex-shrink-0 text-mode-pack-text" aria-hidden="true" />
                <span className="min-w-0">
                  <span className="block text-sm font-medium">{tCurrent("pack.entry.fromCharacter")}</span>
                  <span className="block text-xs text-muted-foreground">
                    {tCurrent("pack.entry.fromCharacterHint")}
                  </span>
                </span>
              </button>
              <button
                type="button"
                onClick={onChooseCard}
                className="flex flex-col items-center gap-2 rounded-lg border border-border/50 bg-muted/30 p-5 text-center transition-all duration-200 hover:bg-mode-pack-soft hover:border-mode-pack-border"
              >
                <ImageIcon className="w-6 h-6 text-mode-pack-text" />
                <span className="text-sm font-medium">{tCurrent("pack.entry.fromCard")}</span>
                <span className="text-xs text-muted-foreground">
                  {tCurrent("pack.entry.fromCardHint")}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setView("prompt")}
                className="flex flex-col items-center gap-2 rounded-lg border border-border/50 bg-muted/30 p-5 text-center transition-all duration-200 hover:bg-mode-pack-soft hover:border-mode-pack-border"
              >
                <PenLine className="w-6 h-6 text-mode-pack-text" />
                <span className="text-sm font-medium">{tCurrent("pack.entry.fromPrompt")}</span>
                <span className="text-xs text-muted-foreground">
                  {tCurrent("pack.entry.fromPromptHint")}
                </span>
              </button>
            </div>
            <DialogFooter className="sm:items-center sm:justify-between">
              {onClassicChange && (
                <label className="flex min-h-11 cursor-pointer items-center gap-2 text-xs text-muted-foreground sm:min-h-0">
                  <Checkbox checked={classic} onCheckedChange={(v) => onClassicChange(v === true)} />
                  <span>
                    {BUILDER_SWITCH_TEXT.entryClassic}
                    <span className="sr-only">. </span>
                    <span className="block text-[11px] text-faint-foreground">{BUILDER_SWITCH_TEXT.entryClassicHint}</span>
                  </span>
                </label>
              )}
              <Button type="button" variant="ghost" onClick={onCancel}>{tCurrent("pack.entry.cancel")}</Button>
            </DialogFooter>
          </>
        ) : view === "character" ? (
          <>
            <DialogHeader>
              <DialogTitle>{tCurrent("pack.entry.characterTitle")}</DialogTitle>
              <DialogDescription>
                {tCurrent("pack.entry.characterDescription")}
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-2 py-2">
              {characters.length > 0 && (
                <ul className="space-y-1.5" aria-label={tCurrent("pack.entry.charactersAria")}>
                  {characters.map((character) => (
                    <li key={character} className="flex items-center gap-2 rounded-md border border-border/60 bg-muted/30 py-1 pl-2.5 pr-1">
                      <UserRound className="h-3.5 w-3.5 flex-shrink-0 text-muted-foreground" aria-hidden="true" />
                      <span className="min-w-0 flex-1 truncate font-mono text-xs" title={character}>{character}</span>
                      <button
                        type="button"
                        onClick={() => removeCharacter(character)}
                        aria-label={tCurrent("pack.entry.removeCharacter", { name: character })}
                        className="inline-flex h-7 w-7 pointer-coarse:h-11 pointer-coarse:w-11 flex-shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground focus-ring"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {searching ? (
                <PackCharacterSearch onPick={addCharacter} onSuggestionsOpenChange={setSuggestionsOpen} />
              ) : characters.length < MAX_CAST ? (
                <Button type="button" variant="outline" size="sm" onClick={() => setAddingCharacter(true)} className="pointer-coarse:h-11">
                  <Plus className="w-3.5 h-3.5 mr-1.5" />
                  {tCurrent("pack.entry.addCharacter")}
                </Button>
              ) : null}
              <p className="text-xs text-muted-foreground">{tCurrent("pack.entry.groupLimit", { max: MAX_CAST })}</p>
              {castOffered && characters.length === 0 && (
                <button
                  type="button"
                  onClick={() => setView("cast")}
                  className="flex min-h-9 w-full items-center gap-2 rounded-md px-2 text-left text-xs font-medium text-foreground transition-colors duration-150 hover:bg-mode-pack-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-11"
                >
                  <Users className="size-3.5 shrink-0 text-mode-pack-text" aria-hidden="true" />
                  {CAST_PICKER_TEXT.entryLink}
                </button>
              )}
            </div>
            <DialogFooter className="flex items-center justify-between sm:justify-between">
              <Button type="button" variant="ghost" onClick={() => setView("choose")}>
                <ArrowLeft className="w-3.5 h-3.5 mr-1.5" />
                {tCurrent("pack.entry.back")}
              </Button>
              <Button type="button" onClick={() => onSubmitCharacters(characters)} disabled={characters.length === 0}>
                {tCurrent("pack.entry.continue")}
              </Button>
            </DialogFooter>
          </>
        ) : view === "cast" && castOffered ? (
          <>
            <DialogHeader>
              <DialogTitle>{CAST_PICKER_TEXT.entryTitle}</DialogTitle>
              <DialogDescription>{CAST_PICKER_TEXT.entryDescription}</DialogDescription>
            </DialogHeader>
            <CastPickerForm provider={provider} onAdd={(members) => onSubmitCast?.(members)} submitLabel={CAST_PICKER_TEXT.start} className="py-2" />
            <DialogFooter className="flex items-center justify-between sm:justify-between">
              <Button type="button" variant="ghost" onClick={() => setView("character")}>
                <ArrowLeft className="w-3.5 h-3.5 mr-1.5" />
                {tCurrent("pack.entry.back")}
              </Button>
            </DialogFooter>
          </>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle>{tCurrent("pack.entry.promptTitle")}</DialogTitle>
              <DialogDescription>
                {tCurrent("pack.entry.promptDescription")}
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-3 py-2">
              <TagAutocompleteTextarea
                value={promptText}
                onValueChange={setPromptText}
                placeholder={tCurrent("pack.entry.promptPlaceholder")}
                className="text-xs font-mono min-h-[7rem] max-h-56 resize-y"
                autoFocus
              />
              {prompt.overview && (
                <PromptOverview overview={prompt.overview} varies={varies} onVariesChange={setVarying} busy={prompt.reading} />
              )}
            </div>
            <DialogFooter className="flex items-center justify-between sm:justify-between">
              <Button type="button" variant="ghost" onClick={startInPromptView ? onCancel : () => setView("choose")}>
                <ArrowLeft className="w-3.5 h-3.5 mr-1.5" />
                {startInPromptView ? tCurrent("pack.entry.cancel") : tCurrent("pack.entry.back")}
              </Button>
              <Button type="button" onClick={() => void handleContinue()} disabled={!promptText.trim() || starting}>
                {tCurrent("pack.entry.continue")}
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}
