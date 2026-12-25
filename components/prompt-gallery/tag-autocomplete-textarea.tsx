"use client"
/** Multi-line counterpart to SearchWithAutocomplete: a <Textarea> with comma-separated tag suggestions. */
import * as React from "react"
import { useRef, useCallback } from "react"
import { Textarea } from "@/components/ui/textarea"
import type { TagResult } from "@/lib/supabase/client-queries"
import { getCategoryColor, getCategoryLabel, useCursorTagSuggestions } from "@/components/prompt-gallery/cursor-tag-suggestions"
import { cn } from "@/lib/utils"
import { Loader2 } from "lucide-react"
import { tCurrent, useI18n } from "@/lib/i18n/use-i18n"
interface TagAutocompleteTextareaProps
  extends Omit<React.ComponentProps<"textarea">, "value" | "onChange"> {
  value: string
  onValueChange: (value: string) => void
}
export function TagAutocompleteTextarea({
  value,
  onValueChange,
  className,
  onKeyDown,
  onBlur,
  ...props
}: TagAutocompleteTextareaProps) {
  useI18n()
  const { suggestions, isOpen, setIsOpen, isLoading, searchFailed, activeIndex, setActiveIndex, lookup, dismiss, insert } =
    useCursorTagSuggestions()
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
          {tCurrent("tags.searchFailed")}
        </p>
      )}
      {isOpen && suggestions.length > 0 && (
        <div
          data-state={isOpen ? "open" : "closed"}
          className="absolute top-full left-0 right-0 mt-1 bg-popover border rounded-md shadow-lg z-50 overflow-hidden max-h-[220px] overflow-y-auto animate-in fade-in-0 zoom-in-95 slide-in-from-top-2 duration-150 motion-reduce:animate-in motion-reduce:fade-in-0 motion-reduce:zoom-in-100 motion-reduce:slide-in-from-top-0"
        >
          {isLoading && (
            <div className="p-2 text-center text-xs text-muted-foreground flex items-center justify-center gap-2">
              <Loader2 className="h-3 w-3 animate-spin" /> {tCurrent("tags.loading")}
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
