"use client"

/**
 * The visitor's own lists of characters, for random characters: choosing one, and the editor. The editor saves every
 * change as it is made, so closing the popover never loses a list. Characters come from the static index: no request.
 */
import { useEffect, useId, useMemo, useRef, useState, type ClipboardEvent, type KeyboardEvent } from "react"
import { ChevronLeft, Pencil, Plus } from "lucide-react"
import { Button } from "@/components/ui/button"
import type { CharacterIndex } from "@/lib/pack/cast-picker"
import {
  findCharacters, MAX_CHARACTER_LISTS, MAX_LIST_CHARACTERS, MAX_LIST_NAME, resolveCharacters, withCharacters, type CharacterList,
} from "@/lib/pack/character-lists"
import { cn } from "@/lib/utils"
import { CHARACTER_LIST_TEXT as T } from "./pack-text"
import { RequestChip } from "./request-chip"
import { characterName, seriesName } from "./slots"

const FIELD =
  "h-9 w-full rounded-lg bg-muted/55 px-2.5 text-sm text-foreground outline-none pointer-coarse:h-11 " +
  "transition-[background-color,box-shadow] duration-150 ease-out-strong placeholder:text-muted-foreground " +
  "hover:bg-muted focus:bg-background focus:ring-2 focus:ring-ring/60"

/** In the flow of the popover, not over it, so few enough to see without scrolling. */
const MAX_SUGGESTIONS = 6

const QUIET_BUTTON =
  "inline-flex h-8 items-center gap-1.5 rounded-md px-2 text-[13px] font-medium text-muted-foreground pointer-coarse:h-11 " +
  "transition-[color,background-color] duration-150 ease-out-strong hover:bg-muted hover:text-foreground " +
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50"

interface CharacterListChoiceProps {
  lists: readonly CharacterList[]
  value: string | null
  onChange: (id: string) => void
  onEdit: (id: string) => void
  onNew: () => void
}

/** The lists, one to choose, each with its Edit; and New list. */
export function CharacterListChoice({ lists, value, onChange, onEdit, onNew }: CharacterListChoiceProps) {
  const name = useId()
  const full = lists.length >= MAX_CHARACTER_LISTS
  return (
    <div className="space-y-1.5">
      {lists.length === 0 ? (
        <p className="text-[13px] text-muted-foreground text-pretty">{T.empty}</p>
      ) : (
        <div role="radiogroup" aria-label={T.choose} className="-mx-1 max-h-52 space-y-0.5 overflow-y-auto overscroll-contain px-1 py-0.5">
          {lists.map((list) => (
            <div
              key={list.id}
              className={cn(
                "flex items-center rounded-lg transition-[background-color] duration-150 ease-out-strong",
                "has-[input:focus-visible]:ring-2 has-[input:focus-visible]:ring-ring",
                list.id === value ? "bg-mode-pack-soft" : "hover:bg-muted/60",
              )}
            >
              <label className="flex h-9 min-w-0 flex-1 cursor-pointer items-center gap-2.5 pl-2.5 text-sm text-foreground pointer-coarse:h-11">
                <input type="radio" name={name} checked={list.id === value} onChange={() => onChange(list.id)} className="size-3.5 shrink-0 accent-mode-pack-text outline-none" />
                <span className="min-w-0 flex-1 truncate font-medium">{list.name}</span>
                <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{T.count(list.tags.length)}</span>
              </label>
              <button
                type="button"
                onClick={() => onEdit(list.id)}
                aria-label={T.editSpoken(list.name)}
                title={T.edit}
                className="ml-1 grid size-9 shrink-0 place-items-center rounded-lg text-muted-foreground transition-[color] duration-150 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:size-11"
              >
                <Pencil className="size-3.5" aria-hidden />
              </button>
            </div>
          ))}
        </div>
      )}
      <button type="button" onClick={onNew} disabled={full} className={cn(QUIET_BUTTON, lists.length > 0 && "-ml-0.5")}>
        <Plus className="size-3.5" aria-hidden />
        {T.create}
      </button>
      {full && <p className="text-xs text-muted-foreground">{T.tooMany(MAX_CHARACTER_LISTS)}</p>}
    </div>
  )
}

interface CharacterListEditorProps {
  index: CharacterIndex
  /** The list as it opens; a new one has no characters and isn't stored until it gets one. */
  initial: CharacterList
  stored: boolean
  /** False when the browser couldn't store it. */
  onSave: (list: CharacterList) => boolean
  onDelete: (id: string) => void
  onDone: () => void
}

export function CharacterListEditor({ index, initial, stored: storedAtFirst, onSave, onDelete, onDone }: CharacterListEditorProps) {
  const [list, setList] = useState(initial)
  const [name, setName] = useState(initial.name)
  const [stored, setStored] = useState(storedAtFirst)
  const [failed, setFailed] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const [confirming, setConfirming] = useState(false)
  const nameId = useId()
  const fieldRef = useRef<HTMLInputElement>(null)
  const byTag = useMemo(() => new Map(index.characters.map((c) => [c.tag, c])), [index])
  const full = list.tags.length >= MAX_LIST_CHARACTERS

  const update = (next: CharacterList) => {
    setList(next)
    // A new list exists once it has a character: opening the editor leaves nothing behind.
    if (!stored && next.tags.length === 0) return
    const saved = onSave(next)
    setFailed(!saved)
    if (saved) setStored(true)
  }
  const rename = (typed: string) => {
    setName(typed)
    update({ ...list, name: typed.trim() || initial.name })
  }
  const add = (tags: readonly string[], unknown: readonly string[] = []) => {
    const next = withCharacters(list, tags)
    const left = new Set([...list.tags, ...tags]).size - next.tags.length
    if (next.tags.length > list.tags.length) update(next)
    setNote([
      unknown.length > 0 ? T.unknown(unknown) : null,
      left > 0 ? T.listFull(MAX_LIST_CHARACTERS) : null,
    ].filter(Boolean).join(" ") || null)
  }
  const removeCharacter = (tag: string) => {
    update({ ...list, tags: list.tags.filter((t) => t !== tag) })
    setNote(null)
    fieldRef.current?.focus()
  }

  return (
    <div className="space-y-3">
      <button type="button" onClick={onDone} className={cn(QUIET_BUTTON, "-ml-2 -mt-1")}>
        <ChevronLeft className="size-3.5" aria-hidden />
        {T.back}
      </button>

      <div className="space-y-1">
        <label htmlFor={nameId} className="text-xs font-medium text-muted-foreground">{T.nameLabel}</label>
        <input
          id={nameId}
          type="text"
          autoComplete="off"
          maxLength={MAX_LIST_NAME}
          value={name}
          onChange={(e) => rename(e.target.value)}
          onBlur={() => setName(list.name)}
          className={FIELD}
        />
      </div>

      <CharacterField index={index} inputRef={fieldRef} exclude={list.tags} disabled={full} onAdd={add} />
      {full && !note && <p className="text-xs text-muted-foreground">{T.listFull(MAX_LIST_CHARACTERS)}</p>}
      <p role="status" className="text-xs text-warning-text text-pretty wrap-break-word empty:hidden">{failed ? T.saveFailed : note}</p>

      {list.tags.length > 0 && (
        <div className="space-y-1.5">
          <p className="text-xs font-medium tabular-nums text-muted-foreground" aria-live="polite">{T.count(list.tags.length)}</p>
          <ul className="-m-1 flex max-h-44 flex-wrap gap-1.5 overflow-x-hidden overflow-y-auto overscroll-contain p-1">
            {list.tags.map((tag) => {
              const series = byTag.get(tag)?.series
              return (
                <li key={tag} className="max-w-full" title={series ? `${tag}, ${series}` : tag}>
                  <RequestChip label={characterName(tag)} onRemove={() => removeCharacter(tag)} />
                </li>
              )
            })}
          </ul>
        </div>
      )}

      {confirming ? (
        <div role="group" aria-label={T.confirm(list.name)} className="space-y-2 rounded-lg bg-muted/45 p-3">
          <p className="text-[13px] text-foreground text-pretty wrap-break-word">{T.confirm(list.name)}</p>
          <div className="flex gap-2">
            <Button type="button" variant="outline" size="sm" autoFocus onClick={() => setConfirming(false)} className="flex-1 pointer-coarse:h-11">{T.keep}</Button>
            <Button type="button" variant="destructive" size="sm" onClick={() => onDelete(list.id)} className="flex-1 pointer-coarse:h-11">{T.remove}</Button>
          </div>
        </div>
      ) : (
        <div className="flex items-center gap-2">
          {stored && <Button type="button" variant="ghost" size="sm" onClick={() => setConfirming(true)} className="text-muted-foreground pointer-coarse:h-11">{T.remove}</Button>}
          <Button type="button" size="sm" onClick={onDone} className="ml-auto min-w-24 pointer-coarse:h-11">{T.done}</Button>
        </div>
      )}
    </div>
  )
}

/** Characters typed with suggestions, one after another, or several names pasted at once. */
function CharacterField({ index, inputRef, exclude, disabled, onAdd }: {
  index: CharacterIndex
  inputRef: React.RefObject<HTMLInputElement | null>
  exclude: readonly string[]
  disabled: boolean
  onAdd: (tags: readonly string[], unknown?: readonly string[]) => void
}) {
  const id = useId()
  const listId = `${id}-list`
  const [draft, setDraft] = useState("")
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const matches = useMemo(() => findCharacters(index, draft, exclude, MAX_SUGGESTIONS), [index, draft, exclude])
  const several = draft.includes(",")
  const showList = open && !several && draft.trim().length >= 2
  useEffect(() => { inputRef.current?.focus() }, [inputRef])

  const clear = () => {
    setDraft("")
    setActive(-1)
  }
  const pick = (tag: string) => {
    onAdd([tag])
    clear()
  }
  const addAll = (text: string) => {
    const { tags, unknown } = resolveCharacters(index, text)
    onAdd(tags, unknown)
    clear()
  }

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      if (matches.length === 0 || several) return
      e.preventDefault()
      setOpen(true)
      const n = matches.length
      setActive((i) => (e.key === "ArrowDown" ? (i + 1) % n : (i <= 0 ? n : i) - 1))
    } else if (e.key === "Enter") {
      e.preventDefault()
      if (several) addAll(draft)
      else {
        const match = matches[active] ?? matches[0]
        if (match) pick(match.tag)
      }
    } else if (e.key === "Escape" && showList) {
      e.preventDefault()
      e.stopPropagation()
      setOpen(false)
    }
  }
  const onPaste = (e: ClipboardEvent<HTMLInputElement>) => {
    const text = e.clipboardData.getData("text")
    // One name goes in the field as usual, to choose it from the suggestions.
    if (draft || !/[,\n]/.test(text.trim())) return
    e.preventDefault()
    addAll(text)
  }

  return (
    <div className="space-y-1">
      <label htmlFor={id} className="text-xs font-medium text-muted-foreground">{T.addLabel}</label>
      <input
        ref={inputRef}
        id={id}
        type="text"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={showList}
        aria-controls={listId}
        aria-activedescendant={showList && active >= 0 ? `${listId}-${active}` : undefined}
        aria-describedby={`${id}-hint`}
        autoComplete="off"
        autoCapitalize="off"
        spellCheck={false}
        enterKeyHint="done"
        // Read-only rather than disabled, so a full list keeps the focus.
        readOnly={disabled}
        value={draft}
        placeholder={T.addPlaceholder}
        onChange={(e) => {
          setDraft(e.target.value)
          setOpen(true)
          setActive(-1)
        }}
        // Leaving the field doesn't close the suggestions: they are in the flow, and Done would move from under the click.
        onFocus={() => setOpen(true)}
        onKeyDown={onKeyDown}
        onPaste={disabled ? undefined : onPaste}
        className={FIELD}
      />
      <ul
        id={listId}
        role="listbox"
        aria-label={T.addLabel}
        hidden={!showList}
        className="rounded-lg border border-border p-1"
      >
        {matches.map((c, i) => (
          <li
            key={c.tag}
            id={`${listId}-${i}`}
            role="option"
            aria-selected={i === active}
            title={c.tag}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => pick(c.tag)}
            onMouseMove={() => i !== active && setActive(i)}
            className={cn(
              "flex cursor-pointer items-baseline gap-2 rounded-md px-2 py-1.5 text-[13px] pointer-coarse:py-3",
              i === active ? "bg-accent text-accent-foreground" : "text-foreground",
            )}
          >
            <span className="min-w-0 flex-1 truncate">{suggestionName(c.tag, c.series)}</span>
            {c.series && <span className="max-w-[45%] shrink-0 truncate text-xs text-muted-foreground">{seriesName(c.series)}</span>}
          </li>
        ))}
        {matches.length === 0 && (
          <li role="presentation" className="px-2 py-1.5 text-xs text-muted-foreground text-pretty">{T.noMatch}</li>
        )}
      </ul>
      <p id={`${id}-hint`} hidden={showList} className="text-xs text-muted-foreground text-pretty">{several ? T.severalHint : T.addHint}</p>
    </div>
  )
}

/** The name, with its qualifier when that isn't just the series shown beside it: "Jeanne D'arc Alter (swimsuit berserker) (fate)". */
function suggestionName(tag: string, series: string | null): string {
  const qualifiers = [...tag.matchAll(/\(([^()]*)\)/g)].map((m) => m[1]).filter((q) => q !== series)
  const bare = tag.replace(/\s*\([^()]*\)/g, "")
  return [characterName(bare), ...qualifiers.map((q) => `(${q})`)].join(" ")
}
