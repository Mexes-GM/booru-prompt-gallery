"use client"

/** Multi-line counterpart to SearchWithAutocomplete: a <Textarea> with comma-separated tag suggestions. */
import * as React from "react"
import { useState, useRef, useCallback } from "react"
import { Textarea } from "@/components/ui/textarea"
import { searchTagsOrThrow, TagResult } from "@/lib/supabase/client-queries"
import { cn } from "@/lib/utils"
import { Loader2 } from "lucide-react"

interface TagAutocompleteTextareaProps
  extends Omit<React.ComponentProps<"textarea">, "value" | "onChange"> {
  value: string
  onValueChange: (value: string) => void
}

/** The comma-delimited tag around the cursor. */
function getCurrentTag(text: string, position: number) {
  const lastCommaIndex = text.slice(0, position).lastIndexOf(",")
  const nextCommaIndex = text.slice(position).indexOf(",")
  const start = lastCommaIndex + 1
  const end = nextCommaIndex === -1 ? text.length : position + nextCommaIndex
  return { tag: text.slice(start, end).trim(), start, end }
}

/** Booru tag category id -> [label, text color class]. */
const TAG_CATEGORIES: Record<number, [label: string, colorClass: string]> = {
  0: ["General", "text-tag-general-text"],
  1: ["Artist", "text-tag-artist-text"],
  3: ["Copyright", "text-tag-copyright-text"],
  4: ["Character", "text-tag-character-text"],
  5: ["Meta", "text-tag-meta-text"],
}

export const getCategoryColor = (category: number) => TAG_CATEGORIES[category]?.[1] ?? "text-foreground"
export const getCategoryLabel = (category: number) => TAG_CATEGORIES[category]?.[0] ?? "Other"

/** Debounced tag suggestions for the tag under the cursor, shared with SearchWithAutocomplete. */
export function useTagSuggestions() {
  const [suggestions, setSuggestions] = useState<TagResult[]>([])
  const [isOpen, setIsOpen] = useState(false)
  const [isLoading, setIsLoading] = useState(false)
  // The tag search timed out or failed: say so instead of showing nothing.
  const [searchFailed, setSearchFailed] = useState(false)
  const [activeIndex, setActiveIndex] = useState(-1)
  const cursorPositionRef = useRef(0)
  const debounceTimeout = useRef<ReturnType<typeof setTimeout> | null>(null)
  const requestIdRef = useRef(0)

  const lookup = useCallback((text: string, cursor: number) => {
    cursorPositionRef.current = cursor
    if (debounceTimeout.current) clearTimeout(debounceTimeout.current)
    const requestId = ++requestIdRef.current

    const { tag } = getCurrentTag(text, cursor)

    setSearchFailed(false)
    if (tag.length < 2) {
      setSuggestions([])
      setIsOpen(false)
      setActiveIndex(-1)
      setIsLoading(false)
      return
    }

    setIsLoading(true)
    debounceTimeout.current = setTimeout(async () => {
      try {
        const results = await searchTagsOrThrow(tag)
        if (requestId !== requestIdRef.current) return
        setSuggestions(results)
        setIsOpen(results.length > 0)
        setActiveIndex(-1)
      } catch {
        if (requestId !== requestIdRef.current) return
        setSuggestions([])
        setIsOpen(false)
        setSearchFailed(true)
      } finally {
        if (requestId === requestIdRef.current) setIsLoading(false)
      }
    }, 300)
  }, [])

  // Also cancels any lookup in flight, so a late response can't reopen the list.
  const dismiss = useCallback(() => {
    if (debounceTimeout.current) clearTimeout(debounceTimeout.current)
    requestIdRef.current++
    setIsOpen(false)
    setActiveIndex(-1)
    setIsLoading(false)
  }, [])

  /** Puts the suggestion in place of the tag under the cursor and closes the list. */
  const insert = useCallback((value: string, suggestion: TagResult) => {
    const { start, end } = getCurrentTag(value, cursorPositionRef.current)
    const before = value.slice(0, start)
    const after = value.slice(end)
    setIsOpen(false)
    setSuggestions([])
    return {
      value: before + suggestion.name + (after.startsWith(",") ? "" : ", ") + after.trimStart(),
      cursor: before.length + suggestion.name.length + 2,
    }
  }, [])

  return { suggestions, isOpen, setIsOpen, isLoading, searchFailed, activeIndex, setActiveIndex, lookup, dismiss, insert }
}

export function TagAutocompleteTextarea({
  value,
  onValueChange,
  className,
  onKeyDown,
  onBlur,
  ...props
}: TagAutocompleteTextareaProps) {
  const { suggestions, isOpen, setIsOpen, isLoading, searchFailed, activeIndex, setActiveIndex, lookup, dismiss, insert } =
    useTagSuggestions()
  const containerRef = useRef<HTMLDivElement>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  const handleChange = useCallback((e: React.ChangeEvent<HTMLTextAreaElement>) => {
    onValueChange(e.target.value)
    lookup(e.target.value, e.target.selectionStart ?? 0)
  }, [onValueChange, lookup])

  const selectSuggestion = useCallback((suggestion: TagResult) => {
    const next = insert(value, suggestion)
    onValueChange(next.value)

    // Refocus with the cursor after the inserted tag, as a native autocomplete would.
    requestAnimationFrame(() => {
      const el = textareaRef.current
      if (!el) return
      el.focus()
      el.setSelectionRange(next.cursor, next.cursor)
    })
  }, [value, onValueChange, insert])

  const handleKeyDown = useCallback((e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Escape" && (isOpen || isLoading)) {
      // Dismissing also means Enter inserts a plain newline.
      dismiss()
    } else if (isOpen) {
      if (e.key === "ArrowDown") {
        e.preventDefault()
        setActiveIndex((prev) => (prev + 1) % suggestions.length)
      } else if (e.key === "ArrowUp") {
        e.preventDefault()
        setActiveIndex((prev) => (prev - 1 + suggestions.length) % suggestions.length)
      } else if (e.key === "Enter" && activeIndex >= 0 && activeIndex < suggestions.length) {
        e.preventDefault()
        selectSuggestion(suggestions[activeIndex])
      }
    }
    onKeyDown?.(e)
  }, [isOpen, isLoading, suggestions, activeIndex, selectSuggestion, onKeyDown, dismiss, setActiveIndex])

  const handleBlur = useCallback((e: React.FocusEvent<HTMLTextAreaElement>) => {
    // Delayed so a click on a suggestion (which blurs first) still registers.
    setTimeout(() => setIsOpen(false), 150)
    onBlur?.(e)
  }, [onBlur, setIsOpen])

  return (
    <div ref={containerRef} className="relative w-full">
      <Textarea
        ref={textareaRef}
        value={value}
        onChange={handleChange}
        onKeyDown={handleKeyDown}
        onBlur={handleBlur}
        className={className}
        {...props}
      />

      {searchFailed && (
        <p role="status" className="absolute top-full left-0 right-0 mt-1 z-50 rounded-md border bg-popover px-2 py-1.5 text-xs text-muted-foreground shadow-lg">
          Couldn&apos;t search tags. Keep typing to try again.
        </p>
      )}
      {isOpen && suggestions.length > 0 && (
        <div
          data-state={isOpen ? "open" : "closed"}
          className="absolute top-full left-0 right-0 mt-1 bg-popover border rounded-md shadow-lg z-50 overflow-hidden max-h-[220px] overflow-y-auto animate-in fade-in-0 zoom-in-95 slide-in-from-top-2 duration-150 motion-reduce:animate-in motion-reduce:fade-in-0 motion-reduce:zoom-in-100 motion-reduce:slide-in-from-top-0"
        >
          {isLoading && (
            <div className="p-2 text-center text-xs text-muted-foreground flex items-center justify-center gap-2">
              <Loader2 className="h-3 w-3 animate-spin" /> Loading...
            </div>
          )}
          <ul className="py-1" role="listbox">
            {suggestions.map((suggestion, index) => (
              <li
                key={`${suggestion.name}-${index}`}
                role="option"
                aria-selected={activeIndex === index}
                className={cn(
                  "px-3 py-1.5 text-xs cursor-pointer flex justify-between items-center hover:bg-accent hover:text-accent-foreground",
                  activeIndex === index && "bg-accent text-accent-foreground"
                )}
                onClick={() => selectSuggestion(suggestion)}
                onMouseEnter={() => setActiveIndex(index)}
              >
                <span className={cn("font-medium", getCategoryColor(suggestion.category))}>
                  {suggestion.matchedAlias ? (
                    <>
                      <span className="text-muted-foreground">{suggestion.matchedAlias.replace(/_/g, " ")}</span>
                      <span className="text-muted-foreground mx-1.5" aria-hidden="true">&rarr;</span>
                      {suggestion.name.replace(/_/g, " ")}
                    </>
                  ) : (
                    suggestion.name.replace(/_/g, " ")
                  )}
                </span>
                <span className={cn("px-1.5 py-0.5 rounded-full bg-muted uppercase text-[10px]", getCategoryColor(suggestion.category))}>
                  {getCategoryLabel(suggestion.category)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}
