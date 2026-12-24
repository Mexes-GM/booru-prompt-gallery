"use client"

/** Tag suggestions for the comma-separated tag under the cursor, shared by TagAutocompleteTextarea and SearchWithAutocomplete. */
import { useState, useRef, useCallback } from "react"
import { searchTagsOrThrow, TagResult } from "@/lib/supabase/client-queries"
import { tCurrent } from "@/lib/i18n/use-i18n"

/** The comma-delimited tag around the cursor. */
function getCurrentTag(text: string, position: number) {
  const lastCommaIndex = text.slice(0, position).lastIndexOf(",")
  const nextCommaIndex = text.slice(position).indexOf(",")
  const start = lastCommaIndex + 1
  const end = nextCommaIndex === -1 ? text.length : position + nextCommaIndex
  return { tag: text.slice(start, end).trim(), start, end }
}

/** Booru tag category id -> [label, text color class]. */
const TAG_CATEGORIES: Record<number, [labelKey: Parameters<typeof tCurrent>[0], colorClass: string]> = {
  0: ["tag.category.general", "text-tag-general-text"],
  1: ["tag.category.artist", "text-tag-artist-text"],
  3: ["tag.category.copyright", "text-tag-copyright-text"],
  4: ["tag.category.character", "text-tag-character-text"],
  5: ["tag.category.meta", "text-tag-meta-text"],
}

export const getCategoryColor = (category: number) => TAG_CATEGORIES[category]?.[1] ?? "text-foreground"
export const getCategoryLabel = (category: number) =>
  TAG_CATEGORIES[category] ? tCurrent(TAG_CATEGORIES[category][0]) : tCurrent("tag.category.other")

/** Debounced tag suggestions for the tag under the cursor, shared with SearchWithAutocomplete. */
export function useCursorTagSuggestions() {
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
