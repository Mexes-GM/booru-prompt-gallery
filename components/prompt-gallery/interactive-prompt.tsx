"use client"

import { copyText } from "@/lib/clipboard"
import { toastCopied, toastCopyFailed } from "@/lib/copy-toast"
import React, { useState, useEffect, useCallback, useMemo, useRef, useSyncExternalStore } from "react"
import { createPortal } from "react-dom"
import { motion, AnimatePresence } from "framer-motion"
import { Plus, Minus, RotateCcw, Globe, Search, AlertCircle, Copy, Check, ImagePlus } from "lucide-react"
import { track } from '@/lib/analytics'
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import { parseTagString } from "@/lib/weight-utils"
import { useI18n } from "@/lib/i18n/use-i18n"
import { conflictReasonLabel } from "@/lib/i18n/conflict-labels"

interface TagData {
  id: string
  text: string
  weight: number
}

interface InteractivePromptProps {
  initialPrompt: string
  onUpdate: (newPrompt: string) => void
  isEditable?: boolean
  onWeightChange?: (tag: string, weight: number) => void
  onPromoteToGlobal?: (tag: string, weight: number) => void
  globalWeights?: Record<string, number>
  onSearch?: (tag: string) => void
  conflictingTags?: { tag: string; reason: string }[]
  /** Tags added from the image (the added-tags dataset), normalized; shown as added. */
  imageTags?: readonly string[]
}

const matchKey = (text: string) => text.replace(/\\/g, "").replace(/_/g, " ").toLowerCase().trim()

// Right-click to copy needs a mouse: the hint is offered on fine pointers only.
const FINE_POINTER_QUERY = "(hover: hover) and (pointer: fine)"
const subscribeFinePointer = (onChange: () => void) => {
  const mq = window.matchMedia(FINE_POINTER_QUERY)
  mq.addEventListener("change", onChange)
  return () => mq.removeEventListener("change", onChange)
}
const getFinePointer = () => window.matchMedia(FINE_POINTER_QUERY).matches
const getFinePointerServer = () => false

const buildPrompt = (tags: TagData[]): string =>
  tags.map(tag => (tag.weight === 1.0 ? tag.text : `(${tag.text}:${tag.weight.toFixed(1)})`)).join(", ")

export const InteractivePrompt = React.memo(function InteractivePrompt({
  initialPrompt,
  onUpdate,
  isEditable = true,
  onWeightChange,
  onPromoteToGlobal,
  globalWeights = {},
  onSearch,
  conflictingTags = [],
  imageTags,
}: InteractivePromptProps) {
  const [tags, setTags] = useState<TagData[]>([])
  const imageTagSet = useMemo(() => new Set((imageTags ?? []).map(matchKey)), [imageTags])
  const { t } = useI18n()

  useEffect(() => {
    if (!initialPrompt) {
      setTags([])
      return
    }
    const parsed = initialPrompt.split(',').filter(t => t.trim()).map((t, i) => {
      const { text, weight } = parseTagString(t)
      return { id: `tag-${i}-${text}`, text, weight }
    })
    setTags(parsed)
  }, [initialPrompt])

  const handleCommit = useCallback((id: string, newWeight: number) => {
    setTags(prevTags => {
      const nextTags = prevTags.map(t => (t.id === id ? { ...t, weight: newWeight } : t))
      onUpdate(buildPrompt(nextTags))
      onWeightChange?.(id.replace(/^tag-\d+-/, ''), newWeight)
      return nextTags
    })
  }, [onUpdate, onWeightChange])

  const handleSearchTag = useCallback((tagText: string) => {
    onSearch?.(tagText)
  }, [onSearch])

  const handlePromoteTag = useCallback((tagText: string, weight: number) => {
    onPromoteToGlobal?.(tagText, weight)
  }, [onPromoteToGlobal])

  // Roving tabindex: the prompt is one Tab stop and the arrow keys move between tags.
  const [activeIndex, setActiveIndex] = useState(0)
  const containerRef = useRef<HTMLDivElement | null>(null)
  const tabStopIndex = activeIndex < tags.length ? activeIndex : 0

  const handleTagFocus = useCallback((index: number) => {
    setActiveIndex(index)
  }, [])

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    // Keys from a tag's (portaled) popover bubble here too; only tags move focus.
    const target = e.target as HTMLElement
    if (!target.hasAttribute("data-prompt-tag")) return
    const items = Array.from(containerRef.current?.querySelectorAll<HTMLElement>("[data-prompt-tag]") ?? [])
    const current = items.indexOf(target)
    let next: number
    switch (e.key) {
      case "ArrowRight": next = Math.min(current + 1, items.length - 1); break
      case "ArrowLeft": next = Math.max(current - 1, 0); break
      case "Home": next = 0; break
      case "End": next = items.length - 1; break
      default: return
    }
    e.preventDefault()
    items[next]?.focus()
  }

  if (!tags.length && !conflictingTags.length) return <p className="text-foreground leading-relaxed italic">{t('promptTag.empty')}</p>

  return (
    <div
      ref={containerRef}
      role={tags.length ? "toolbar" : undefined}
      aria-label={tags.length ? t('promptTag.toolbarAria') : undefined}
      onKeyDown={tags.length ? handleKeyDown : undefined}
      className="text-sm text-foreground leading-relaxed wrap-anywhere text-left"
    >
      <TooltipProvider>
        {tags.map((tag, i) => {
          // A global weight of 1.0 is neutral, not "global".
          const globalVal = globalWeights[tag.text.toLowerCase()]
          const isGlobal = globalVal !== undefined && globalVal !== 1.0

          return (
            <React.Fragment key={tag.id}>
              <PromptTag
                tag={tag}
                index={i}
                isTabStop={i === tabStopIndex}
                onFocusTag={handleTagFocus}
                onCommit={handleCommit}
                isEditable={isEditable}
                isGlobal={isGlobal}
                fromImage={imageTagSet.size > 0 && imageTagSet.has(matchKey(tag.text))}
                onPromoteTag={onPromoteToGlobal ? handlePromoteTag : undefined}
                canPromote={!!onPromoteToGlobal}
                onSearchTag={onSearch ? handleSearchTag : undefined}
              />
              {i < tags.length - 1 && <span>, </span>}
            </React.Fragment>
          )
        })}

        {tags.length > 0 && conflictingTags.length > 0 && <span>, </span>}

        {conflictingTags.map((conflict, i) => (
          <React.Fragment key={`conflict-${i}`}>
            <Tooltip>
              <TooltipTrigger asChild>
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-destructive/10 text-destructive-text line-through decoration-destructive/50 cursor-help border border-destructive/20 transition-colors hover:bg-destructive/20 font-medium">
                  <AlertCircle className="w-3 h-3 flex-shrink-0" />
                  {conflict.tag}
                </span>
              </TooltipTrigger>
              <TooltipContent side="top" className="text-xs font-medium">
                {conflictReasonLabel(conflict.reason)}
              </TooltipContent>
            </Tooltip>
            {i < conflictingTags.length - 1 && <span>, </span>}
          </React.Fragment>
        ))}
      </TooltipProvider>
    </div>
  )
})

interface PromptTagProps {
  tag: TagData
  index: number
  isTabStop: boolean
  onFocusTag: (index: number) => void
  onCommit: (id: string, weight: number) => void
  isEditable: boolean
  isGlobal: boolean
  fromImage?: boolean
  onPromoteTag?: (text: string, weight: number) => void
  canPromote?: boolean
  onSearchTag?: (text: string) => void
}

const PromptTag = React.memo(function PromptTag({ tag, index, isTabStop, onFocusTag, onCommit, isEditable, isGlobal, fromImage = false, onPromoteTag, canPromote, onSearchTag }: PromptTagProps) {
  const { t } = useI18n()
  const [isOpen, setIsOpen] = useState(false)
  const [draftWeight, setDraftWeight] = useState(tag.weight)
  const [justCopied, setJustCopied] = useState(false)
  const [badgePos, setBadgePos] = useState<{ top: number; left: number } | null>(null)
  const copyTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const triggerRef = useRef<HTMLSpanElement | null>(null)
  const finePointer = useSyncExternalStore(subscribeFinePointer, getFinePointer, getFinePointerServer)

  useEffect(() => {
    return () => {
      if (copyTimeoutRef.current) clearTimeout(copyTimeoutRef.current)
    }
  }, [])

  const copyTag = useCallback(async () => {
    try {
      await copyText(tag.text)
      track('dynamic_tag_copied')

      if (triggerRef.current) {
        const rect = triggerRef.current.getBoundingClientRect()
        setBadgePos({
          top: rect.top,
          left: rect.left + rect.width / 2,
        })
      }
      setJustCopied(true)
      if (copyTimeoutRef.current) clearTimeout(copyTimeoutRef.current)
      copyTimeoutRef.current = setTimeout(() => setJustCopied(false), 1200)
      toastCopied(tag.text)
    } catch {
      toastCopyFailed("copy_tag_to_clipboard", { tag: tag.text })
    }
  }, [tag.text])

  useEffect(() => {
    setDraftWeight(tag.weight)
  }, [tag.weight])

  const handleOpenChange = (open: boolean) => {
    setIsOpen(open)
    if (open) {
      track('dynamic_tag_clicked')
    } else if (draftWeight !== tag.weight) {
      onCommit(tag.id, draftWeight)
    }
  }

  const handleWeightChange = (delta: number) => {
    setDraftWeight(prev => {
      const next = Math.max(0.1, Math.min(3.0, prev + delta))
      return parseFloat(next.toFixed(1))
    })
  }

  // The committed weight, not the draft, so the text doesn't shift while editing.
  const currentWeight = tag.weight
  const isModified = currentWeight !== 1.0
  const isHeavy = currentWeight > 1.0
  const currentText = isModified ? `(${tag.text}:${currentWeight})` : tag.text
  // Display-only unescape of booru parens/brackets; copied values keep the escapes.
  const displayText = currentText.replace(/\\([()[\]])/g, "$1")
  const spokenText = tag.text.replace(/\\([()[\]])/g, "$1")
  const copyHint = finePointer ? t('promptTag.rightClickCopy') : undefined

  let textClass = "text-foreground"
  if (isGlobal) {
    textClass = "text-primary-text font-medium"
  } else if (isModified) {
    textClass = isHeavy
      ? "text-info-text font-medium"
      : "text-destructive-text font-medium"
  }

  let bgClass = "hover:bg-muted"
  if (isOpen) {
    bgClass = "bg-muted shadow-sm ring-1 ring-ring/20 font-semibold"
  } else if (isGlobal) {
    bgClass = "bg-primary/10 border-b border-primary/30"
  } else if (isModified) {
    bgClass = isHeavy ? "bg-info-soft" : "bg-destructive-soft"
  }

  return (
    <Popover open={isOpen} onOpenChange={handleOpenChange}>
      <PopoverTrigger asChild>
        <motion.span
          ref={triggerRef}
          role="button"
          tabIndex={isTabStop ? 0 : -1}
          data-prompt-tag=""
          onFocus={() => onFocusTag(index)}
          className={cn(
            "cursor-pointer px-0.5 -mx-0.5 pointer-coarse:py-1 rounded transition-colors duration-200 decoration-clone select-text outline-none focus-visible:ring-2 focus-visible:ring-ring inline relative border-none bg-transparent font-inherit whitespace-normal text-left break-words",
            textClass,
            // Same family as the other "changed by an option" marks, but quieter: no fill, a dotted underline.
            fromImage && "underline decoration-dotted decoration-info/70 underline-offset-[3px]",
            justCopied ? "!bg-success/25 ring-1 ring-success/50" : bgClass
          )}
          animate={
            justCopied
              ? { scale: [1, 1.12, 1] }
              : { scale: 1 }
          }
          transition={{ duration: 0.45, ease: "easeOut" }}
          onClick={(e) => e.stopPropagation()}
          onContextMenu={(e) => {
            e.preventDefault()
            e.stopPropagation()
            copyTag()
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault()
              handleOpenChange(!isOpen)
            }
          }}
          title={[isGlobal ? t('promptTag.globalApplied') : null, fromImage ? t('promptTag.imageHint') : null, copyHint].filter(Boolean).join(" · ") || undefined}
          aria-label={t(isGlobal ? 'promptTag.editAriaGlobal' : 'promptTag.editAria', { tag: spokenText })}
          aria-description={[fromImage ? t('promptTag.imageHint') : null, copyHint].filter(Boolean).join(t('common.sentenceJoin')) || undefined}
        >
          {displayText}
          {isGlobal && (
            <span className="absolute -top-0.5 -right-0.5 w-1.5 h-1.5 bg-primary rounded-full shadow-sm" />
          )}
        </motion.span>
      </PopoverTrigger>

      {typeof document !== "undefined" &&
        createPortal(
          <AnimatePresence>
            {justCopied && badgePos && (
              <motion.span
                key="copied-badge"
                initial={{ opacity: 0, y: 6, scale: 0.85 }}
                animate={{ opacity: 1, y: -10, scale: 1 }}
                exit={{ opacity: 0, y: -18, scale: 0.9 }}
                transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
                style={{
                  position: "fixed",
                  top: badgePos.top,
                  left: badgePos.left,
                  transform: "translate(-50%, -100%)",
                }}
                className="pointer-events-none z-[100] flex items-center gap-1 rounded-full bg-success px-2 py-0.5 text-[10px] font-semibold text-success-foreground shadow-lg shadow-success/30 whitespace-nowrap"
                aria-hidden="true"
              >
                <Check className="h-2.5 w-2.5" />
                {t('common.copied')}
              </motion.span>
            )}
          </AnimatePresence>,
          document.body
        )}

      {isEditable && (
        <PopoverContent
          className="w-auto p-1 z-50"
          sideOffset={4}
          align="center"
          collisionPadding={8}
          onOpenAutoFocus={(e) => e.preventDefault()}
        >
          <div className="flex flex-col gap-1">
            {isGlobal && (
              <div className="flex items-center gap-1.5 px-2 py-1 text-[10px] text-primary-text bg-primary/10 rounded-sm mb-0.5">
                <Globe className="h-3 w-3" />
                <span className="font-medium">{t('promptTag.globalWeight')}</span>
              </div>
            )}
            {fromImage && (
              <div className="flex items-center gap-1.5 px-2 py-1 text-[10px] text-info-text bg-info-soft rounded-sm mb-0.5">
                <ImagePlus className="h-3 w-3" aria-hidden="true" />
                <span>{t('promptTag.imageHint')}</span>
              </div>
            )}

            <div className="flex items-center gap-0.5">
              <Button
                variant="ghost"
                size="icon"
                className="h-7 w-7 hover:bg-muted"
                onClick={() => handleWeightChange(-0.1)}
                aria-label={t('promptTag.decreaseWeight')}
              >
                <Minus className="h-3.5 w-3.5" />
              </Button>

              <span className="w-8 text-center font-mono text-sm font-medium" aria-hidden="true">
                {draftWeight.toFixed(1)}
              </span>

              <Button
                variant="ghost"
                size="icon"
                className="h-7 w-7 hover:bg-muted"
                onClick={() => handleWeightChange(0.1)}
                aria-label={t('promptTag.increaseWeight')}
              >
                <Plus className="h-3.5 w-3.5" />
              </Button>

              <div className="h-4 w-[1px] bg-border mx-1" />

              <Button
                variant="ghost"
                size="icon"
                className="h-7 w-7 hover:text-info-text hover:bg-info-soft"
                onClick={() => setDraftWeight(1.0)}
                disabled={draftWeight === 1.0}
                aria-label={t('promptTag.resetWeight')}
                title={t('promptTag.resetWeight')}
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </Button>

              {canPromote && (
                <>
                  <div className="h-4 w-[1px] bg-border mx-1" />
                  <Button
                    variant="ghost"
                    size="icon"
                    className={cn(
                      "h-7 w-7 transition-colors",
                      isGlobal
                        ? "text-destructive-text hover:text-destructive-text hover:bg-destructive/10"
                        : "text-primary-text hover:text-primary-text hover:bg-primary/10"
                    )}
                    onClick={() => {
                      // 1.0 removes the global weight; promoting a 1.0 tag sets 1.1 so it shows.
                      const targetWeight = isGlobal ? 1.0 : draftWeight === 1.0 ? 1.1 : draftWeight
                      onPromoteTag?.(tag.text, targetWeight)
                      setIsOpen(false)
                    }}
                    aria-label={isGlobal ? t('promptTag.removeGlobal') : t('promptTag.setGlobal')}
                    title={isGlobal ? t('promptTag.removeGlobal') : t('promptTag.setGlobal')}
                  >
                    <Globe className="h-3.5 w-3.5" />
                  </Button>
                </>
              )}
            </div>

            <div className="flex flex-col gap-1 border-t pt-1 mt-1">
              <Button
                variant="ghost"
                size="sm"
                className="h-7 w-full text-xs font-normal text-muted-foreground hover:text-foreground justify-start"
                onClick={() => {
                  copyTag()
                  setIsOpen(false)
                }}
              >
                <Copy className="h-3 w-3 mr-2" />
                {t('promptTag.copyTag')}
              </Button>

              {onSearchTag && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-7 w-full text-xs font-normal text-muted-foreground hover:text-foreground justify-start"
                  onClick={() => {
                    onSearchTag(tag.text)
                    setIsOpen(false)
                  }}
                >
                  <Search className="h-3 w-3 mr-2" />
                  {t('promptTag.searchTag')}
                </Button>
              )}
            </div>

          </div>
        </PopoverContent>
      )}
    </Popover>
  )
})
