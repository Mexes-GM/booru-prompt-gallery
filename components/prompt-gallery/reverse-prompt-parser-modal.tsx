"use client"

import { copyText } from "@/lib/clipboard"
import { toastCopyFailed } from "@/lib/copy-toast"
import { useState, useMemo, type ReactNode } from "react"
import { useCopyFeedback } from "@/hooks/use-copy-feedback"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Textarea } from "@/components/ui/textarea"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { ScrollArea } from "@/components/ui/scroll-area"
import {
  parseRawPrompt,
  reconstructPrompt,
  countClassifiedTags,
} from "@/lib/reverse-prompt-parser"
import { useImageExif } from "@/hooks/use-image-exif"
import { PromptImportZone } from "./prompt-import-zone"
import { PromptCompareView } from "./prompt-compare-view"
import { motion, AnimatePresence } from "framer-motion"
import { Copy, Check, Sparkles, Zap } from "lucide-react"
import { cn } from "@/lib/utils"
import { useI18n } from "@/lib/i18n/use-i18n"
import type { MessageKey } from "@/lib/i18n"

interface ReversePromptParserModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  onImport?: (prompt: string) => void
  tagOverrides?: Record<string, string>
}

// Accent classes stay literal so Tailwind keeps them. `quality` is not a TagCategory: it is the
// separate bucket reconstructPrompt emits.
const categoryConfig = {
  appearance: {
    labelKey: "category.appearance" as MessageKey,
    color: "bg-cat-appearance-soft text-cat-appearance-text",
    borderColor: "border-cat-appearance-border",
  },
  clothing: {
    labelKey: "category.clothing" as MessageKey,
    color: "bg-cat-clothing-soft text-cat-clothing-text",
    borderColor: "border-cat-clothing-border",
  },
  equipment: {
    labelKey: "category.equipment" as MessageKey,
    color: "bg-cat-equipment-soft text-cat-equipment-text",
    borderColor: "border-cat-equipment-border",
  },
  pose: {
    labelKey: "category.pose" as MessageKey,
    color: "bg-cat-pose-soft text-cat-pose-text",
    borderColor: "border-cat-pose-border",
  },
  scenery: {
    labelKey: "category.scenery" as MessageKey,
    color: "bg-cat-scenery-soft text-cat-scenery-text",
    borderColor: "border-cat-scenery-border",
  },
  creature: {
    labelKey: "category.creature" as MessageKey,
    color: "bg-cat-creature-soft text-cat-creature-text",
    borderColor: "border-cat-creature-border",
  },
  quality: {
    labelKey: "category.quality" as MessageKey,
    color: "bg-tag-meta-soft text-tag-meta-text",
    borderColor: "border-tag-meta-border",
  },
  other: {
    labelKey: "category.other" as MessageKey,
    color: "bg-muted text-foreground",
    borderColor: "border-border",
  },
}

const containerVariants = {
  hidden: { opacity: 0 },
  visible: {
    opacity: 1,
    transition: {
      staggerChildren: 0.08,
      delayChildren: 0.1,
    },
  },
} as const

const itemVariants = {
  hidden: { opacity: 0, scale: 0.92 },
  visible: {
    opacity: 1,
    scale: 1,
    transition: { type: "spring" as const, stiffness: 350, damping: 25 },
  },
  exit: {
    opacity: 0,
    scale: 0.9,
    transition: { duration: 0.2 },
  },
} as const

type CategoryKey = keyof typeof categoryConfig
const CATEGORY_ENTRIES = Object.entries(categoryConfig) as Array<[CategoryKey, typeof categoryConfig.appearance]>

type ParserOptions = { removeWeights: boolean; removeLoras: boolean }

const CODE_CLASS = "bg-background/50 px-1 py-0.5 rounded leading-none"

/** What the parser strips: weights and brackets, LoRA tags. */
function ParserOptionsPicker({ value, onToggle }: { value: ParserOptions; onToggle: (key: keyof ParserOptions) => void }) {
  const { t } = useI18n()
  const parserOptionDefs: { key: keyof ParserOptions; title: string; description: ReactNode }[] = [
    {
      key: "removeWeights",
      title: t('importModal.optionWeightsTitle'),
      description: (
        <>
          {t('importModal.converts')} <code className={CODE_CLASS}>(elf:1.2)</code> {t('importModal.to')}{" "}
          <code className={CODE_CLASS}>elf</code>
        </>
      ),
    },
    {
      key: "removeLoras",
      title: t('options.removeLora'),
      description: (
        <>
          {t('importModal.removes')} <code className={CODE_CLASS}>&lt;lora:...&gt;</code>
          {t('importModal.completely')}
        </>
      ),
    },
  ]

  return (
    <div className="space-y-2 pb-1 border-b border-border/50">
      <div className="text-sm font-semibold block">
        {t('importModal.parserOptions')}
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mb-4">
        {parserOptionDefs.map(({ key, title, description }) => (
          <button
            key={key}
            type="button"
            onClick={() => onToggle(key)}
            className={cn(
              "px-3 py-2 rounded-lg border-2 text-xs transition-all flex flex-col items-start gap-0.5 text-left",
              value[key]
                ? "bg-mode-reverse-soft text-mode-reverse-text border-mode-reverse-border"
                : "bg-muted text-muted-foreground border-transparent opacity-50"
            )}
          >
            <span className="font-semibold">{title}</span>
            <span className="font-normal opacity-80 text-[10px]">{description}</span>
          </button>
        ))}
      </div>
    </div>
  )
}

/** The parsed tags, grouped by category. */
function CategoryPreview({ parsed }: { parsed: ReturnType<typeof parseRawPrompt> }) {
  const { t } = useI18n()
  return (
    <div className="space-y-2">
      <div className="text-sm font-semibold block">
        {t('importModal.previewByCategory')}
      </div>
      <ScrollArea className="h-48 border rounded-lg p-3 bg-muted/30">
        <motion.div
          variants={containerVariants}
          initial="hidden"
          animate="visible"
          className="space-y-3"
        >
          {CATEGORY_ENTRIES.map(
            ([key, config]) => {
              const tags = key === "quality" ? parsed.quality : (parsed.classified[key as keyof typeof parsed.classified] as string[])
              if (tags.length === 0) return null

              return (
                <motion.div key={key} variants={itemVariants} className="space-y-2">
                  <div className="text-xs font-semibold text-muted-foreground">
                    {t(config.labelKey)} ({tags.length})
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <AnimatePresence mode="popLayout">
                      {tags.map((tag, idx) => (
                        <motion.div
                          key={`${key}-${idx}`}
                          variants={itemVariants}
                          layout
                        >
                          <Badge className={cn(config.color, "cursor-default")}>
                            {tag}
                          </Badge>
                        </motion.div>
                      ))}
                    </AnimatePresence>
                  </div>
                </motion.div>
              )
            }
          )}
        </motion.div>
      </ScrollArea>
    </div>
  )
}

export function ReversePromptParserModal({
  open,
  onOpenChange,
  onImport,
  tagOverrides
}: ReversePromptParserModalProps) {
  const { t } = useI18n()
  const [mode, setMode] = useState<"clean" | "compare">("clean")
  const [rawInput, setRawInput] = useState("")
  const [copied, triggerCopyFeedback] = useCopyFeedback()
  const [selectedCategories, setSelectedCategories] = useState<Record<CategoryKey, boolean>>(
    () => Object.fromEntries(Object.keys(categoryConfig).map((key) => [key, true])) as Record<CategoryKey, boolean>
  )
  const [parserOptions, setParserOptions] = useState<ParserOptions>({
    removeWeights: true,
    removeLoras: true,
  })

  const {
    isLoading,
    isDragActive,
    error: exifError,
    handleDragEnter,
    handleDragLeave,
    handleDragOver,
    handleDrop: handleExifDrop,
    handleFileInputChange,
    clearError: clearExifError,
  } = useImageExif({
    onSuccess: (result) => {
      if (result.prompt) {
        setRawInput(result.prompt)
      }
    },
  })

  const handleDrop = (e: React.DragEvent<HTMLElement>) => {
    void handleExifDrop(e as unknown as React.DragEvent<HTMLDivElement>)
  }

  const parsed = useMemo(() => parseRawPrompt(rawInput, tagOverrides, parserOptions), [rawInput, tagOverrides, parserOptions])

  const totalTags = countClassifiedTags(parsed.classified, parsed.quality)

  const outputPrompt = useMemo(
    () => reconstructPrompt(parsed.classified, parsed.quality, selectedCategories),
    [parsed.classified, parsed.quality, selectedCategories]
  )

  const handleCopy = async () => {
    if (!outputPrompt) return
    try {
      await copyText(outputPrompt)
      triggerCopyFeedback()
    } catch {
      toastCopyFailed("copy_text")
    }
  }

  const handleImport = () => {
    if (!outputPrompt) return
    onImport?.(outputPrompt)
    onOpenChange(false)
    setRawInput("")
  }

  const toggleCategory = (category: CategoryKey) => {
    setSelectedCategories((prev) => ({
      ...prev,
      [category]: !prev[category],
    }))
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-4xl p-0 gap-0 overflow-hidden border-0 shadow-2xl bg-background">
        <div className="absolute top-0 left-0 right-0 h-40 bg-gradient-to-b from-mode-reverse/10 via-mode-reverse/5 to-transparent pointer-events-none z-0" />

        <div className="relative p-5 pb-3 overflow-hidden z-10 border-b border-border">
          <DialogHeader className="relative z-10">
            <div className="flex items-center gap-3 mb-1">
              <div className="p-2 bg-background/80 backdrop-blur-sm shadow-sm rounded-lg border border-mode-reverse-border text-mode-reverse-text">
                <Zap className="h-5 w-5" />
              </div>
              <DialogTitle className="text-xl font-bold tracking-tight">
                {t('importModal.title')}
              </DialogTitle>
            </div>
            <DialogDescription className="text-xs text-muted-foreground">
              {mode === "clean"
                ? t('importModal.descClean')
                : t('importModal.descCompare')}
            </DialogDescription>
          </DialogHeader>
          <div role="group" aria-label={t('toolbar.modeLabel')} className="relative z-10 mt-3 inline-flex rounded-lg border border-border bg-muted/40 p-0.5">
            {[
              { value: "clean" as const, label: t('importModal.modeClean') },
              { value: "compare" as const, label: t('importModal.modeCompare') },
            ].map(({ value, label }) => (
              <button
                key={value}
                type="button"
                aria-pressed={mode === value}
                onClick={() => setMode(value)}
                className={cn(
                  "rounded-md px-3 py-1 pointer-coarse:py-2 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  mode === value
                    ? "bg-background text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* Both bodies stay mounted so switching modes keeps what was pasted. */}
        <div className={cn("relative z-10 p-5 max-h-[calc(100vh-180px)] overflow-y-auto", mode !== "compare" && "hidden")}>
          <PromptCompareView tagOverrides={tagOverrides} />
        </div>

        <div className={cn("relative z-10 p-5 space-y-4 max-h-[calc(100vh-140px)] overflow-y-auto", mode !== "clean" && "hidden")}>
          <PromptImportZone
            isDragActive={isDragActive}
            isLoading={isLoading}
            error={exifError}
            onDragEnter={handleDragEnter as (e: React.DragEvent<HTMLElement>) => void}
            onDragLeave={handleDragLeave as (e: React.DragEvent<HTMLElement>) => void}
            onDragOver={handleDragOver as (e: React.DragEvent<HTMLElement>) => void}
            onDrop={handleDrop}
            onFileInputChange={handleFileInputChange}
            onErrorDismiss={clearExifError}
            value={rawInput}
            onChange={setRawInput}
          />

          <div className="h-px bg-border" />

          {rawInput.trim().length > 0 && (
            <ParserOptionsPicker
              value={parserOptions}
              onToggle={(key) => setParserOptions((p) => ({ ...p, [key]: !p[key] }))}
            />
          )}

          {totalTags > 0 && (
            <div className="space-y-2">
              <div className="text-sm font-semibold block">
                {t('importModal.includeCategories')}
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {CATEGORY_ENTRIES.map(
                  ([key, config]) => (
                    <button
                      type="button"
                      key={key}
                      onClick={() => toggleCategory(key)}
                      className={cn(
                        "px-3 py-2 rounded-lg border-2 font-medium text-xs transition-all",
                        selectedCategories[key]
                          ? `${config.color} ${config.borderColor} border-2`
                          : "bg-muted text-muted-foreground border-transparent opacity-50"
                      )}
                    >
                      {t(config.labelKey)}
                    </button>
                  )
                )}
              </div>
            </div>
          )}

          {totalTags > 0 && <CategoryPreview parsed={parsed} />}

          {outputPrompt && (
            <div className="space-y-2">
              <label htmlFor="output-prompt" className="text-sm font-semibold">
                {t('importModal.finalPrompt')}
              </label>
              <div className="relative group">
                <Textarea
                  id="output-prompt"
                  readOnly
                  value={outputPrompt}
                  className="font-mono text-sm pr-14 py-4 min-h-[5rem] resize-none bg-muted/50 border-2"
                />
                <button
                  type="button"
                  onClick={handleCopy}
                  className={cn(
                    "absolute right-2 top-1/2 -translate-y-1/2 px-3 py-2 rounded-md font-medium text-xs transition-all",
                    copied
                      ? "bg-success-soft text-success-text"
                      : "bg-primary text-primary-foreground hover:bg-primary/90"
                  )}
                  title={copied ? t('merge.copied') : t('importModal.copyToClipboard')}
                >
                  {copied ? (
                    <>
                      <Check className="h-3.5 w-3.5 inline mr-1" />
                      {t('common.copied')}
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5 inline mr-1" />
                      {t('common.copy')}
                    </>
                  )}
                </button>
              </div>
            </div>
          )}

          {!rawInput && (
            <div className="py-6 text-center">
              <Sparkles className="h-8 w-8 text-muted-foreground/30 mx-auto mb-2" />
              <p className="text-xs text-muted-foreground">
                {t('importModal.empty')}
              </p>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
