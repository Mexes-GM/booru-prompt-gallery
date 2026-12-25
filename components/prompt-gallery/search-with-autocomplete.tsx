"use client"

import * as React from "react"
import { useEffect, useRef } from "react"
import { PlaceholdersAndVanishInput } from "@/components/ui/placeholders-and-vanish-input"
import { TagResult } from "@/lib/supabase/client-queries"
import { cn } from "@/lib/utils"
import { Loader2 } from "lucide-react"
import { useGalleryPaused } from "@/components/prompt-gallery/gallery-paused"
import { getCategoryColor, getCategoryLabel, useCursorTagSuggestions } from "@/components/prompt-gallery/cursor-tag-suggestions"
import { useI18n } from "@/lib/i18n/use-i18n"

interface SearchWithAutocompleteProps {
  value: string
  setValue: (value: string) => void
  onSearch: () => void
  placeholders: string[]
  disabled?: boolean
  className?: string
  "aria-label"?: string
}

export function SearchWithAutocomplete({
  value,
  setValue,
  onSearch,
  placeholders,
  disabled,
  className,
  "aria-label": ariaLabel
}: SearchWithAutocompleteProps) {
  const { t } = useI18n()
  // Its placeholder stops rotating while a layer over the gallery (the pack builder) has it paused.
  const galleryPaused = useGalleryPaused()
  const { suggestions, isOpen, setIsOpen, isLoading, searchFailed, activeIndex, setActiveIndex, lookup, dismiss, insert } =
    useCursorTagSuggestions()
  const containerRef = useRef<HTMLDivElement>(null)

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setValue(e.target.value)
    lookup(e.target.value, e.target.selectionStart || 0)
  }

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false)
      }
    }
    document.addEventListener("mousedown", handleClickOutside)
    return () => document.removeEventListener("mousedown", handleClickOutside)
  }, [setIsOpen])

  const selectSuggestion = (suggestion: TagResult) => {
    setValue(insert(value, suggestion).value)
  }

  const handleKeyDown = (e: React.KeyboardEvent) => {
    // Dismissing also means Enter searches the text as typed.
    if (e.key === 'Escape' && (isOpen || isLoading)) {
      dismiss()
      return
    }
    if (!isOpen) return

    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setActiveIndex(prev => (prev + 1) % suggestions.length)
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActiveIndex(prev => (prev - 1 + suggestions.length) % suggestions.length)
    } else if (e.key === 'Enter') {
      if (activeIndex >= 0 && activeIndex < suggestions.length) {
        e.preventDefault()
        e.stopPropagation() // Prevent form submit
        selectSuggestion(suggestions[activeIndex])
      } else {
        // Let it bubble to submit the form
        setIsOpen(false)
      }
    }
  }

  return (
    <div ref={containerRef} className="relative w-full" onKeyDown={handleKeyDown}>
      <PlaceholdersAndVanishInput
        placeholders={placeholders}
        paused={galleryPaused}
        value={value}
        setValue={setValue}
        onChange={handleInputChange}
        aria-label={ariaLabel || t('search.defaultAria')}
        onSubmit={(e) => {
            e.preventDefault()
            onSearch()
            setIsOpen(false)
        }}
        className={className}
      />
      
      {searchFailed && (
        <p role="status" className="absolute top-full left-0 right-0 mt-2 z-50 rounded-md border bg-popover px-2 py-1.5 text-xs text-muted-foreground shadow-lg">
          {t('search.tagsSearchFailed')}
        </p>
      )}
      {isOpen && suggestions.length > 0 && (
        <div
          data-state={isOpen ? "open" : "closed"}
          className="absolute top-full left-0 right-0 mt-2 bg-popover border rounded-md shadow-lg z-50 overflow-hidden max-h-[300px] overflow-y-auto animate-in fade-in-0 zoom-in-95 slide-in-from-top-2 duration-150 motion-reduce:animate-in motion-reduce:fade-in-0 motion-reduce:zoom-in-100 motion-reduce:slide-in-from-top-0"
        >
          {isLoading && (
              <div className="p-2 text-center text-xs text-muted-foreground flex items-center justify-center gap-2">
                  <Loader2 className="h-3 w-3 animate-spin"/> {t('common.loading')}
              </div>
          )}
          <ul className="py-1" role="listbox">
            {suggestions.map((suggestion, index) => (
              <li
                key={`${suggestion.name}-${index}`}
                role="option"
                aria-selected={activeIndex === index}
                className={cn(
                  "px-4 py-2 text-sm cursor-pointer flex justify-between items-center hover:bg-accent hover:text-accent-foreground",
                  activeIndex === index && "bg-accent text-accent-foreground"
                )}
                onClick={() => selectSuggestion(suggestion)}
                onMouseEnter={() => setActiveIndex(index)}
              >
                <div className="flex flex-col">
                    <span className={cn("font-medium", getCategoryColor(suggestion.category))}>
                      {suggestion.matchedAlias ? (
                        <>
                          <span className="text-muted-foreground">{suggestion.matchedAlias.replace(/_/g, ' ')}</span>
                          <span className="text-muted-foreground mx-1.5" aria-hidden="true">&rarr;</span>
                          {suggestion.name.replace(/_/g, ' ')}
                        </>
                      ) : (
                        suggestion.name.replace(/_/g, ' ')
                      )}
                    </span>
                    {suggestion.matchedAlias && (
                        <span className="text-xs text-muted-foreground">{t('search.aliasNote')}</span>
                    )}
                </div>
                <div className="flex items-center gap-2 text-xs text-muted-foreground">
                   <span className={cn("px-1.5 py-0.5 rounded-full bg-muted uppercase text-[10px]", getCategoryColor(suggestion.category))}>
                       {getCategoryLabel(suggestion.category)}
                   </span>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}

