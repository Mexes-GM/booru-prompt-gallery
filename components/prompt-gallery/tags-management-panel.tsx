"use client"

import { useState } from "react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { DebouncedInput, DebouncedHTMLInput } from "@/components/ui/debounced-input"
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  DialogDescription,
} from "@/components/ui/dialog"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { InfoTooltip } from "@/components/ui/info-tooltip"
import { SmoothFilterSlider } from "@/components/ui/smooth-filter-slider"
import { ScoreTierControl } from "@/components/prompt-gallery/score-tier-control"
import { Check, ChevronDown, ListPlus, Plus, Save, Trash2, X, Replace, RotateCcw } from "lucide-react"
import { ToastAction } from "@/components/ui/toast"
import { toast } from "@/hooks/use-toast"
import { createTagAppendRule, DEFAULT_MINIMUM_TAG_COUNT, type TagPreset } from "@/lib/storage"
import { formatReplaceFind, parseReplaceFind, type TagAppendRule } from "@/lib/cleanPrompt"
import { splitCommaSeparatedTags } from "@/lib/utils/tag-utils"
import type { ScoreTier } from "@/lib/api-client"
import { cn } from "@/lib/utils"
import { useI18n } from "@/lib/i18n/use-i18n"
import type { MessageKey, MessageParams } from "@/lib/i18n"

type Translator = (key: MessageKey, params?: MessageParams) => string

/** What "Reset" returns the tag-count filter to. */
const DEFAULT_TAG_COUNT = Number(DEFAULT_MINIMUM_TAG_COUNT)

interface PanelSectionProps extends React.HTMLAttributes<HTMLElement> {
  title: string
  hint: string
  activeCount: number
  onReset: () => void
  resetLabel: string
  compact: boolean
}

/** One titled group of the panel; Reset only appears when something is set. */
function PanelSection({ title, hint, activeCount, onReset, resetLabel, compact, children, className, ...rest }: PanelSectionProps) {
  const { t } = useI18n()
  return (
    <section className={cn(compact ? "py-3 first:pt-0 last:pb-0" : "py-4 first:pt-0 last:pb-0", className)} {...rest}>
      <div className={cn("flex min-h-6 items-center gap-2", compact ? "mb-2" : "mb-3")}>
        <h3 className={cn("shrink-0 font-semibold uppercase tracking-wider text-foreground/80", compact ? "text-[10px]" : "text-[11px]")}>
          {title}
        </h3>
        <span className={cn("truncate text-faint-foreground", compact ? "text-[10px]" : "text-[11px]")}>{hint}</span>
        {activeCount > 0 && (
          <div className="ml-auto flex shrink-0 items-center gap-1">
            <Badge variant="secondary" className="h-5 px-1.5 text-[10px] font-medium">
              {t(activeCount === 1 ? 'tags.activeOne' : 'tags.activeOther', { count: activeCount })}
            </Badge>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={onReset}
              aria-label={resetLabel}
              className="h-6 px-1.5 text-[11px] text-muted-foreground hover:text-foreground"
            >
              <RotateCcw className="mr-1 h-3 w-3" />
              {t('common.reset')}
            </Button>
          </div>
        )}
      </div>
      <div className={compact ? "flex flex-col gap-3" : "space-y-4"}>{children}</div>
    </section>
  )
}

// InfoTooltip demo visuals (full variant only).
const DEMO_LABEL_CLASS = "text-muted-foreground font-medium min-w-[70px]"
const DEMO_TAG_CLASS = "px-1.5 py-0.5 rounded text-foreground bg-primary/5 font-mono"

function TagDemo({ fields, children }: {
  fields: [label: string, className: string, text: string][]
  children: React.ReactNode
}) {
  return (
    <div className="w-full flex flex-col gap-2 p-1.5 text-[10px]">
      <div className="flex flex-col gap-1.5 bg-muted/40 p-2 rounded-lg border border-border/50">
        {fields.map(([label, className, text]) => (
          <div key={label} className="flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-2">
            <span className={DEMO_LABEL_CLASS}>{label}</span>
            <span className={className}>{text}</span>
          </div>
        ))}
      </div>
      {children}
    </div>
  )
}

function DemoResult({ children }: { children: React.ReactNode }) {
  const { t } = useI18n()
  return (
    <div className="flex items-center gap-2 mt-1 px-1">
      <span className={DEMO_LABEL_CLASS}>{t('tags.demo.result')}</span>
      <div className="flex flex-wrap gap-1">{children}</div>
    </div>
  )
}

const addTagsVisual = (t: Translator) => (
  <TagDemo
    fields={[
      [t('tags.demo.input'), "bg-success-soft text-success-text border border-success-border px-1.5 py-0.5 rounded", "masterpiece, best quality"],
      [t('tags.demo.original'), DEMO_TAG_CLASS, "1girl, solo, looking at viewer"],
    ]}
  >
    <DemoResult>
      <span className="bg-success-soft border border-success-border text-success-text px-1.5 py-0.5 rounded flex items-center gap-0.5"><Check className="w-3 h-3" /> masterpiece, best quality</span>
      <span className={DEMO_TAG_CLASS}>1girl, solo, looking at viewer</span>
    </DemoResult>
  </TagDemo>
)

const excludeTagsVisual = (t: Translator) => (
  <TagDemo
    fields={[
      [t('tags.demo.input'), "bg-destructive-soft text-destructive-text border border-destructive-border px-1.5 py-0.5 rounded", "realistic, 3d"],
      [t('tags.demo.original'), DEMO_TAG_CLASS, "1girl, solo, realistic, 3d, hat"],
    ]}
  >
    <DemoResult>
      <span className={DEMO_TAG_CLASS}>1girl, solo, hat</span>
      <span className="bg-destructive/10 border border-destructive/20 text-destructive-text line-through px-1.5 py-0.5 rounded"><X className="w-2.5 h-2.5 inline mr-0.5" />realistic, 3d</span>
    </DemoResult>
  </TagDemo>
)

const WARNING_TAG_CLASS = "bg-warning-soft text-warning-text border border-warning-border px-1.5 py-0.5 rounded"
const REPLACED_TAG_CLASS = "bg-warning-soft border border-warning-border text-warning-text px-1.5 py-0.5 rounded flex items-center gap-0.5"

const findReplaceVisual = (t: Translator) => (
  <TagDemo
    fields={[
      [t('tags.demo.find'), WARNING_TAG_CLASS, "league, long hair"],
      [t('tags.demo.replace'), WARNING_TAG_CLASS, "league of legends, short hair"],
      [t('tags.demo.original'), DEMO_TAG_CLASS, "jinx (league), long hair"],
    ]}
  >
    <DemoResult>
      <span className={REPLACED_TAG_CLASS}><Replace className="w-3 h-3" /> jinx (league of legends)</span>
      <span className={REPLACED_TAG_CLASS}><Replace className="w-3 h-3" /> short hair</span>
    </DemoResult>
    <div className="flex items-center gap-2 px-1">
      <span className={DEMO_LABEL_CLASS}>{t('tags.demo.untouched')}</span>
      <span className={DEMO_TAG_CLASS}>league of champions, very long hair</span>
    </div>
  </TagDemo>
)

const tagCountVisual = (t: Translator) => (
  <TagDemo fields={[[t('tags.demo.config'), "bg-info-soft text-info-text border border-info-border px-1.5 py-0.5 rounded font-mono", "> 20 Tags"]]}>
    <div className="flex flex-col gap-2 mt-1 px-1">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between p-2 bg-primary/5 rounded border border-border gap-2">
        <span className="text-foreground line-clamp-1 flex-1">1girl, solo, short hair...</span>
        <Badge variant="destructive" className="shrink-0 whitespace-nowrap">{t('tags.demo.hiddenExample')}</Badge>
      </div>
      <div className="flex flex-col sm:flex-row sm:items-center justify-between p-2 bg-primary/10 rounded border border-primary/20 gap-2">
        <span className="text-foreground line-clamp-1 flex-1 font-medium">1girl, solo, detailed face, green eyes...</span>
        <Badge className="bg-info hover:bg-info text-info-foreground shrink-0 whitespace-nowrap">{t('tags.demo.visibleExample')}</Badge>
      </div>
    </div>
  </TagDemo>
)

const APPEND_TAG_CLASS = "bg-primary/10 text-primary-text border border-primary/20 px-1.5 py-0.5 rounded"

const appendVisual = (t: Translator) => (
  <TagDemo
    fields={[
      [t('tags.demo.find'), APPEND_TAG_CLASS, "neko"],
      [t('tags.demo.append'), APPEND_TAG_CLASS, "animal ears, cat ears, cat tail"],
      [t('tags.demo.original'), DEMO_TAG_CLASS, "1girl, solo, neko"],
    ]}
  >
    <DemoResult>
      <span className={DEMO_TAG_CLASS}>1girl, solo, neko</span>
      <span className="bg-primary/10 border border-primary/20 text-primary-text px-1.5 py-0.5 rounded flex items-center gap-0.5"><Plus className="w-3 h-3" /> animal ears, cat ears, cat tail</span>
    </DemoResult>
  </TagDemo>
)

/** Both rule kinds in one tooltip, in the order the pipeline applies them. */
const tagRulesVisual = (t: Translator) => (
  <div className="w-full flex flex-col gap-1">
    <span className="px-1.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">{t('tags.group.replace')}</span>
    {findReplaceVisual(t)}
    <span className="px-1.5 pt-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">{t('tags.group.append')}</span>
    {appendVisual(t)}
  </div>
)

/** Dialog-only row; the persisted format stays the index-paired findInput/replaceInput strings. */
interface ReplaceRow {
  id: string
  /** Without the asterisks a partial rule is stored with. */
  find: string
  replace: string
  /** Match the text anywhere inside a tag, stored as "*find*". */
  partial: boolean
}

let replaceRowSeq = 0
const nextReplaceRowId = () => `replace-${++replaceRowSeq}`

/** Pair list → rows. A length mismatch surfaces as incomplete rows instead of being silently ignored. */
function parseReplaceRows(findInput: string, replaceInput: string): ReplaceRow[] {
  const finds = splitCommaSeparatedTags(findInput)
  const replaces = splitCommaSeparatedTags(replaceInput)
  return Array.from({ length: Math.max(finds.length, replaces.length) }, (_, i) => {
    const { text, partial } = parseReplaceFind(finds[i] ?? "")
    return { id: nextReplaceRowId(), find: text, replace: replaces[i] ?? "", partial }
  })
}

/** Commas are the pair-list separator, so a comma inside one side would shift every later pair. */
const hasComma = (value: string) => value.includes(",")

function getReplaceRowIssue(row: ReplaceRow): MessageKey | null {
  if (hasComma(row.find) || hasComma(row.replace)) return "tags.rules.commaIssue"
  if (!row.find.trim() || !row.replace.trim()) return "tags.rules.incompleteIssue"
  return null
}

const isCompleteAppendRule = (rule: TagAppendRule) => !!rule.find.trim() && rule.append.length > 0

interface TagRulesEditorProps {
  findInput: string
  replaceInput: string
  setFindInput: (value: string) => void
  setReplaceInput: (value: string) => void
  appendRules: TagAppendRule[]
  setAppendRules: (rules: TagAppendRule[]) => void
  compact?: boolean
  /** Main-panel label: plain "Tag rules" text, no ⓘ tooltip. */
  embedded?: boolean
  /** False: only the replace rules (where append rules don't apply). */
  withAppend?: boolean
}

/**
 * Find & Replace and Find & Append rules, edited as rows in one dialog. Replace is listed
 * first because the pipeline applies it first. Edits apply live; incomplete rows drop on close.
 */
function TagRulesEditor({
  findInput,
  replaceInput,
  setFindInput,
  setReplaceInput,
  appendRules = [],
  setAppendRules,
  compact = false,
  embedded = false,
  withAppend = true,
}: TagRulesEditorProps) {
  const { t } = useI18n()
  const [open, setOpen] = useState(false)
  const [replaceRows, setReplaceRows] = useState<ReplaceRow[]>([])
  const safeAppendRules = appendRules || []

  // Closed-state summary reads straight from the persisted values.
  const replaceCount = Math.min(splitCommaSeparatedTags(findInput).length, splitCommaSeparatedTags(replaceInput).length)
  const appendCount = withAppend ? safeAppendRules.filter(isCompleteAppendRule).length : 0

  const commitReplaceRows = (rows: ReplaceRow[]) => {
    setReplaceRows(rows)
    const valid = rows.filter((row) => !getReplaceRowIssue(row))
    setFindInput(valid.map((row) => formatReplaceFind(row.find, row.partial)).join(", "))
    setReplaceInput(valid.map((row) => row.replace.trim()).join(", "))
  }

  const updateReplaceRow = (id: string, update: Partial<ReplaceRow>) =>
    commitReplaceRows(replaceRows.map((row) => row.id === id ? { ...row, ...update } : row))
  const addReplaceRow = () => setReplaceRows([...replaceRows, { id: nextReplaceRowId(), find: "", replace: "", partial: false }])
  const removeReplaceRow = (id: string) => commitReplaceRows(replaceRows.filter((row) => row.id !== id))

  const updateAppendRule = (id: string, update: Partial<TagAppendRule>) =>
    setAppendRules(safeAppendRules.map((rule) => rule.id === id ? { ...rule, ...update } : rule))
  const addAppendRule = () => setAppendRules([...safeAppendRules, createTagAppendRule()])
  const removeAppendRule = (id: string) => setAppendRules(safeAppendRules.filter((rule) => rule.id !== id))

  const handleOpenChange = (next: boolean) => {
    if (next) {
      setReplaceRows(parseReplaceRows(findInput, replaceInput))
    } else {
      // Re-serializing also normalizes a legacy mismatched pair list to the pairs that applied.
      commitReplaceRows(replaceRows.filter((row) => !getReplaceRowIssue(row)))
      const complete = safeAppendRules.filter(isCompleteAppendRule)
      if (withAppend && complete.length !== safeAppendRules.length) setAppendRules(complete)
    }
    setOpen(next)
  }

  const summary = [
    replaceCount > 0 && t('tags.rules.summaryReplace', { count: replaceCount }),
    appendCount > 0 && t('tags.rules.summaryAppend', { count: appendCount }),
  ].filter(Boolean).join(" · ")

  return (
    <div className={compact ? "flex flex-col gap-1" : "space-y-2"}>
      {compact ? (
        <Label className="text-xs font-semibold">{t('tags.rules.title')}</Label>
      ) : embedded ? (
        <span className="text-sm font-medium text-foreground">{t('tags.rules.title')}</span>
      ) : (
        <span className="text-xs font-medium text-muted-foreground flex items-center gap-2">
          <InfoTooltip
            title={t('tags.rules.title')}
            description={t('tags.rules.description')}
            visual={tagRulesVisual(t)}
          >
            {t('tags.rules.title')}
          </InfoTooltip>
          <span className="text-[10px] font-normal text-faint-foreground">{t('tags.rules.shortHint')}</span>
        </span>
      )}

      <Dialog open={open} onOpenChange={handleOpenChange}>
        <DialogTrigger asChild>
          <Button
            type="button"
            variant="outline"
            aria-label={summary ? t('tags.rules.manageAriaWithSummary', { summary }) : t('tags.rules.manageAria')}
            className={compact ? "h-8 w-full justify-between px-2.5 text-xs bg-background/50" : "h-9 w-full justify-between px-3 text-sm bg-background/50"}
          >
            <span className="flex items-center gap-1.5 text-muted-foreground">
              <ListPlus className={compact ? "h-3.5 w-3.5" : "h-4 w-4"} />
              {t('tags.rules.manage')}
            </span>
            {summary && (
              <span className={cn("text-muted-foreground", compact ? "text-[10px]" : "text-xs")}>{summary}</span>
            )}
          </Button>
        </DialogTrigger>
        <DialogContent className="sm:max-w-[540px] p-0 gap-0 overflow-hidden">
          <DialogHeader className="p-5 pb-3">
            <DialogTitle className="text-base font-semibold">{t('tags.rules.title')}</DialogTitle>
            <DialogDescription className="text-xs">
              {withAppend
                ? t('tags.rules.dialogDescWithAppend')
                : t('tags.rules.dialogDescReplaceOnly')}
            </DialogDescription>
          </DialogHeader>

          <div className="max-h-[min(400px,60dvh)] overflow-y-auto overscroll-contain border-t border-border/50">
            <div className="px-5 py-4 flex flex-col gap-5">
              <TagRulesGroup
                icon={<Replace className="h-3.5 w-3.5" />}
                title={t('tags.group.replace')}
                description={t('tags.group.replaceDesc')}
                addLabel={t('tags.rules.addReplace')}
                onAdd={addReplaceRow}
                emptyText={t('tags.rules.emptyReplace')}
              >
                {replaceRows.map((row, index) => {
                  const issue = getReplaceRowIssue(row)
                  return (
                    <TagRuleRow
                      key={row.id}
                      onRemove={() => removeReplaceRow(row.id)}
                      removeLabel={t('tags.rules.deleteReplace', { index: index + 1 })}
                      issue={issue ? t(issue) : null}
                    >
                      <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-end gap-2">
                        <RuleField
                          id={`replace-find-${row.id}`}
                          label={t('tags.rules.findTag')}
                          value={row.find}
                          onChange={(find) => updateReplaceRow(row.id, { find })}
                          placeholder="league"
                          ariaLabel={t('tags.rules.findReplaceAria', { index: index + 1 })}
                        />
                        <span className="pb-2.5 text-muted-foreground" aria-hidden>→</span>
                        <RuleField
                          id={`replace-with-${row.id}`}
                          label={t('tags.rules.replaceWith')}
                          value={row.replace}
                          onChange={(replace) => updateReplaceRow(row.id, { replace })}
                          placeholder="league of legends"
                          ariaLabel={t('tags.rules.replaceAria', { index: index + 1 })}
                        />
                      </div>
                      <div className="mt-2 flex items-center gap-2">
                        <Switch
                          id={`replace-partial-${row.id}`}
                          checked={row.partial}
                          onCheckedChange={(partial) => updateReplaceRow(row.id, { partial })}
                          aria-describedby={`replace-partial-hint-${row.id}`}
                          className="scale-75 origin-left"
                        />
                        <Label htmlFor={`replace-partial-${row.id}`} className="-ml-2 cursor-pointer text-[11px] font-medium">
                          {t('tags.rules.matchPart')}
                        </Label>
                        <span id={`replace-partial-hint-${row.id}`} className="min-w-0 truncate text-[10px] text-muted-foreground">
                          {row.partial
                            ? t('tags.rules.partialOn', { text: row.find.trim() || t('tags.rules.partialDefaultText') })
                            : t('tags.rules.partialOff')}
                        </span>
                      </div>
                    </TagRuleRow>
                  )
                })}
              </TagRulesGroup>

              {withAppend && <TagRulesGroup
                icon={<Plus className="h-3.5 w-3.5" />}
                title={t('tags.group.append')}
                description={t('tags.group.appendDesc')}
                addLabel={t('tags.rules.addAppend')}
                onAdd={addAppendRule}
                emptyText={t('tags.rules.emptyAppend')}
              >
                {safeAppendRules.map((rule, index) => (
                  <TagRuleRow
                    key={rule.id}
                    onRemove={() => removeAppendRule(rule.id)}
                    removeLabel={t('tags.rules.deleteAppend', { index: index + 1 })}
                    issue={isCompleteAppendRule(rule) ? null : t('tags.rules.incompleteIssue')}
                  >
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,0.85fr)_minmax(0,1.5fr)]">
                      <RuleField
                        id={`append-find-${rule.id}`}
                        label={t('tags.rules.findTag')}
                        value={rule.find}
                        onChange={(find) => updateAppendRule(rule.id, { find })}
                        placeholder="neko"
                        ariaLabel={t('tags.rules.appendSourceAria', { index: index + 1 })}
                      />
                      <RuleField
                        id={`append-tags-${rule.id}`}
                        label={t('tags.rules.tagsToAppend')}
                        value={rule.append.join(", ")}
                        onChange={(value) => updateAppendRule(rule.id, { append: splitCommaSeparatedTags(value) })}
                        placeholder="animal ears, cat ears, cat tail"
                        ariaLabel={t('tags.rules.appendTagsAria', { index: index + 1 })}
                      />
                    </div>
                  </TagRuleRow>
                ))}
              </TagRulesGroup>}
            </div>
          </div>

          <DialogFooter className="p-4 bg-secondary/20 border-t border-border/50 flex-row justify-end">
            <Button size="sm" onClick={() => handleOpenChange(false)} className="px-6">
              {t('common.done')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

function RuleField({ id, label, value, onChange, placeholder, ariaLabel }: {
  id: string
  label: string
  value: string
  onChange: (value: string) => void
  placeholder: string
  ariaLabel: string
}) {
  return (
    <div className="space-y-1">
      <Label htmlFor={id} className="text-[10px] font-medium text-muted-foreground">{label}</Label>
      <DebouncedInput
        id={id}
        value={value}
        onChange={onChange}
        debounceTime={400}
        placeholder={placeholder}
        className="h-9 text-sm bg-background/50"
        aria-label={ariaLabel}
      />
    </div>
  )
}

function TagRulesGroup({ icon, title, description, addLabel, onAdd, emptyText, children }: {
  icon: React.ReactNode
  title: string
  description: string
  addLabel: string
  onAdd: () => void
  emptyText: string
  children: React.ReactNode[]
}) {
  return (
    <section className="flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <span className="text-muted-foreground">{icon}</span>
        <h4 className="text-xs font-semibold">{title}</h4>
        <span className="hidden truncate text-[11px] text-muted-foreground sm:inline">{description}</span>
        <Button type="button" variant="ghost" size="sm" onClick={onAdd} className="ml-auto h-7 shrink-0 px-2 text-xs">
          <Plus className="mr-1 h-3.5 w-3.5" />
          {addLabel}
        </Button>
      </div>
      {children.length === 0 ? (
        <div className="rounded-md border border-dashed border-border bg-muted/20 px-3 py-4 text-center text-xs text-muted-foreground">
          {emptyText}
        </div>
      ) : (
        children
      )}
    </section>
  )
}

function TagRuleRow({ onRemove, removeLabel, issue, children }: {
  onRemove: () => void
  removeLabel: string
  issue: string | null
  children: React.ReactNode
}) {
  return (
    <div className="rounded-lg border border-border/70 bg-background/40 p-2.5 shadow-sm">
      <div className="flex items-end gap-2">
        <div className="min-w-0 flex-1">{children}</div>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={onRemove}
          className="h-9 w-9 shrink-0 text-muted-foreground hover:bg-destructive/10 hover:text-destructive-text"
          aria-label={removeLabel}
        >
          <Trash2 className="h-3.5 w-3.5" />
        </Button>
      </div>
      {issue && (
        <p className="mt-2 text-[10px] text-warning-text">{issue}</p>
      )}
    </div>
  )
}

interface TagsManagementPanelProps {
  addInput: string
  setAddInput: (value: string) => void
  isPresetDialogOpen: boolean
  setIsPresetDialogOpen: (open: boolean) => void
  presetName: string
  setPresetName: (value: string) => void
  savePreset: () => void
  presets: TagPreset[]
  loadPreset: (preset: TagPreset) => void
  deletePreset: (id: string, e: React.MouseEvent) => void

  excludeInput: string
  setExcludeInput: (value: string) => void

  /** Find & Replace as two comma-separated lists, paired by index. */
  findInput: string
  setFindInput: (value: string) => void
  replaceInput: string
  setReplaceInput: (value: string) => void
  tagAppendRules: TagAppendRule[]
  setTagAppendRules: (rules: TagAppendRule[]) => void

  tagCountFilter: string
  setTagCountFilter: (value: string) => void
  setAppliedTagCountFilter: (value: string) => void
  isTagCountSupported: boolean
  isTagCountValid: boolean

  /** Quality floor: score:>=N tier. */
  scoreTier: ScoreTier
  setScoreTier: (value: ScoreTier) => void
  setAppliedScoreTier: (value: ScoreTier) => void

  characterCountFilter: string
  setCharacterCountFilter: (value: string) => void
  setAppliedCharacterCountFilter: (value: string) => void
  includeCharacters: boolean

  /** "compact": tighter markup with no InfoTooltip visuals, for a narrow sidebar. */
  variant?: "full" | "compact"

  /**
   * Full variant only: bare controls (no card or section header) for a main-panel
   * section, with plain labels and hints instead of tooltips and preset-only numeric filters.
   */
  embedded?: boolean
  section?: "all" | "filters" | "edits"
  /** Embedded "filters": the blacklist editor trigger, shown as a row. */
  blacklistSlot?: React.ReactNode
  blacklistCount?: number
  /** Embedded "edits": shown under Tags to Add, the only list it affects. */
  smartTagExclusion?: boolean
  setSmartTagExclusion?: (value: boolean) => void
  /** False where append rules don't apply (pack builder): not shown, counted or cleared. */
  appendRules?: boolean
  /** Prefix for the ids of the edit fields, where another copy of the panel may be in the page. */
  idPrefix?: string
}

/** Quick picks for the embedded tag-count filter (25 = the default floor). */
const TAG_COUNT_PRESETS = [
  { label: "5+", value: 5 },
  { label: "15+", value: 15 },
  { label: "25+", value: 25 },
  { label: "40+", value: 40 },
  { label: "60+", value: 60 },
]

/** "Search filters" (change what's fetched) and "Prompt edits" (only reshape the final prompt). */
export function TagsManagementPanel({
  addInput,
  setAddInput,
  isPresetDialogOpen,
  setIsPresetDialogOpen,
  presetName,
  setPresetName,
  savePreset,
  presets,
  loadPreset,
  deletePreset,
  excludeInput,
  setExcludeInput,
  findInput,
  setFindInput,
  replaceInput,
  setReplaceInput,
  tagAppendRules = [],
  setTagAppendRules,
  tagCountFilter,
  setTagCountFilter,
  setAppliedTagCountFilter,
  isTagCountSupported,
  isTagCountValid,
  scoreTier,
  setScoreTier,
  setAppliedScoreTier,
  characterCountFilter,
  setCharacterCountFilter,
  setAppliedCharacterCountFilter,
  includeCharacters,
  variant = "full",
  embedded = false,
  section = "all",
  blacklistSlot,
  blacklistCount = 0,
  smartTagExclusion,
  setSmartTagExclusion,
  appendRules = true,
  idPrefix = "",
}: TagsManagementPanelProps) {
  const { t } = useI18n()
  const isCompact = variant === "compact"
  const isEmbedded = embedded && !isCompact

  // Controls that deviate from their defaults; disabled ones don't count.
  const activeFilterCount =
    (isTagCountSupported && (parseInt(tagCountFilter) || DEFAULT_TAG_COUNT) !== DEFAULT_TAG_COUNT ? 1 : 0) +
    (scoreTier !== "off" ? 1 : 0) +
    (includeCharacters && (parseInt(characterCountFilter) || 0) > 0 ? 1 : 0)

  const hasTagRules =
    (splitCommaSeparatedTags(findInput).length > 0 && splitCommaSeparatedTags(replaceInput).length > 0) ||
    (appendRules && (tagAppendRules || []).some(isCompleteAppendRule))
  const activeEditCount =
    (addInput.trim() ? 1 : 0) +
    (excludeInput.trim() ? 1 : 0) +
    (hasTagRules ? 1 : 0)

  const resetFilters = () => {
    setTagCountFilter(String(DEFAULT_TAG_COUNT))
    setAppliedTagCountFilter(String(DEFAULT_TAG_COUNT))
    setScoreTier("off")
    setAppliedScoreTier("off")
    setCharacterCountFilter("0")
    setAppliedCharacterCountFilter("0")
  }

  // Prompt edits can hold long hand-typed tag lists, so clearing them is
  // undoable from the toast instead of being a one-click data loss.
  const resetEdits = () => {
    const snapshot = { addInput, excludeInput, findInput, replaceInput, tagAppendRules: tagAppendRules || [] }
    setAddInput("")
    setExcludeInput("")
    setFindInput("")
    setReplaceInput("")
    if (appendRules) setTagAppendRules([])
    toast({
      title: t('tags.toast.cleared'),
      action: (
        <ToastAction
          altText={t('tags.toast.undoAria')}
          onClick={() => {
            setAddInput(snapshot.addInput)
            setExcludeInput(snapshot.excludeInput)
            setFindInput(snapshot.findInput)
            setReplaceInput(snapshot.replaceInput)
            if (appendRules) setTagAppendRules(snapshot.tagAppendRules)
          }}
        >
          {t('common.undo')}
        </ToastAction>
      ),
    })
  }

  // Character post counts are heavy-tailed, so quick picks beat a linear 0–10k slider.
  const characterCountPresets = [
    { label: t('scoreTier.off'), value: 0 },
    { label: "100", value: 100 },
    { label: "500", value: 500 },
    { label: "1k", value: 1000 },
    { label: "5k", value: 5000 },
  ]

  const filtersBody = (
      <>
        <SmoothFilterSlider
          variant={isCompact ? "compact" : undefined}
          min={5}
          max={100}
          step={1}
          presets={isEmbedded ? TAG_COUNT_PRESETS : undefined}
          hideInput={isEmbedded}
          hint={isEmbedded ? t('tags.filter.tagCountHint') : undefined}
          value={tagCountFilter}
          onChange={setTagCountFilter}
          onCommit={setAppliedTagCountFilter}
          disabled={!isTagCountSupported}
          labelPrefix={isEmbedded ? t('tags.filter.minTagsPerPost') : isCompact ? t('tags.filter.minTags') : t('tags.filter.minTagCount')}
          tooltipTitle={t('tags.filter.minTagCount')}
          tooltipDescription={isCompact
            ? t('tags.filter.minTagsDescCompact')
            : t('tags.filter.minTagsDesc')}
          tooltipVisual={isCompact ? undefined : tagCountVisual(t)}
          inputId="tag-count"
          isInputValid={isTagCountValid}
          maxInput={1000}
          ariaLabel={isCompact ? t('tags.filter.minTagsAria') : t('tags.filter.minTagCountAria')}
          disabledReason={t('tags.filter.minTagsDisabled')}
        />
        <ScoreTierControl
          variant={isCompact ? "compact" : undefined}
          label={isEmbedded ? t('tags.filter.postQuality') : undefined}
          hint={isEmbedded ? t('tags.filter.postQualityHint') : undefined}
          value={scoreTier}
          onChange={setScoreTier}
          onCommit={setAppliedScoreTier}
        />
        <SmoothFilterSlider
          variant={isCompact ? "compact" : undefined}
          min={0}
          max={10000}
          step={100}
          presets={characterCountPresets}
          hideInput={isEmbedded}
          hint={isEmbedded ? t('tags.filter.charCountHint') : undefined}
          value={characterCountFilter}
          onChange={setCharacterCountFilter}
          onCommit={setAppliedCharacterCountFilter}
          disabled={!includeCharacters}
          labelPrefix={isEmbedded ? t('tags.filter.onlyKnown') : isCompact ? t('tags.filter.charMinPostsCompact') : t('tags.filter.charMinPosts')}
          tooltipTitle={isCompact ? t('tags.filter.charMinPostsCompact') : t('tags.filter.charMinPosts')}
          tooltipDescription={isCompact
            ? t('tags.filter.charDescCompact')
            : t('tags.filter.charDesc')}
          inputId="character-count"
          isInputValid={!!characterCountFilter && /^\d+$/.test(characterCountFilter)}
          maxInput={1000000}
          ariaLabel={isCompact ? t('tags.filter.charAriaCompact') : t('tags.filter.charAria')}
          disabledReason={isEmbedded ? t('tags.filter.charDisabledEmbedded') : t('tags.filter.charDisabled')}
        />
      </>
  )

  const presetControls = (
    <>
      <Dialog open={isPresetDialogOpen} onOpenChange={setIsPresetDialogOpen}>
        <DialogTrigger asChild>
          <Button
            variant="ghost"
            size="icon"
            className={isCompact
              ? "h-6 w-6 text-muted-foreground hover:text-foreground"
              : "relative h-7 w-7 pointer-coarse:w-10 pointer-coarse:after:absolute pointer-coarse:after:-inset-y-2 pointer-coarse:after:-left-1 pointer-coarse:after:right-0 text-muted-foreground hover:text-foreground rounded-r-none"}
            title={isCompact ? t('tags.preset.saveTitleCompact') : t('tags.preset.save')}
            aria-label={isCompact ? undefined : t('tags.preset.saveAria')}
          >
            <Save className={isCompact ? "h-3 w-3" : "h-3.5 w-3.5"} />
          </Button>
        </DialogTrigger>
        <DialogContent className={isCompact ? "sm:max-w-[350px]" : undefined}>
          <DialogHeader>
            <DialogTitle className={isCompact ? "text-sm font-bold" : undefined}>
              {isCompact ? t('tags.preset.saveDialogCompact') : t('tags.preset.saveDialog')}
            </DialogTitle>
            <DialogDescription className={isCompact ? "text-xs" : undefined}>
              {isCompact
                ? t('tags.preset.saveDescCompact')
                : t('tags.preset.saveDesc')}
            </DialogDescription>
          </DialogHeader>
          <div className={isCompact ? "space-y-3 py-2 text-xs" : "space-y-4 py-4"}>
            <div className={isCompact ? "space-y-1" : "space-y-2"}>
              <Label className={isCompact ? "text-xs font-medium" : undefined}>{isCompact ? t('tags.preset.nameCompact') : t('tags.preset.name')}</Label>
              <DebouncedInput
                value={presetName}
                onChange={setPresetName}
                debounceTime={300}
                placeholder={isCompact ? t('tags.preset.placeholderCompact') : t('tags.preset.placeholder')}
                className={isCompact ? "h-8 text-xs" : undefined}
              />
            </div>
            <div className={isCompact ? "space-y-1" : "space-y-2"}>
              <Label className={isCompact ? "text-xs font-medium" : undefined}>{t('gallery.prompt.tagsSection')}</Label>
              <div className={isCompact
                ? "p-2 bg-muted rounded text-[10px] font-mono wrap-anywhere max-h-20 overflow-y-auto"
                : "p-2 bg-muted rounded-md text-sm font-mono wrap-anywhere max-h-32 overflow-y-auto"}
              >
                {addInput || <span className="text-muted-foreground italic">{t('tags.preset.noTags')}</span>}
              </div>
            </div>
          </div>
          <DialogFooter className={isCompact ? "flex-row gap-1 justify-end" : undefined}>
            <Button variant="outline" size={isCompact ? "sm" : undefined} className={isCompact ? "h-8 text-xs" : undefined} onClick={() => setIsPresetDialogOpen(false)}>{t('common.cancel')}</Button>
            <Button size={isCompact ? "sm" : undefined} className={isCompact ? "h-8 text-xs" : undefined} onClick={savePreset} disabled={!presetName.trim() || !addInput.trim()}>{t('common.save')}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="icon"
            className={isCompact
              ? "h-6 w-6 text-muted-foreground hover:text-foreground"
              : "relative h-7 w-6 min-w-[1.5rem] pointer-coarse:w-10 pointer-coarse:after:absolute pointer-coarse:after:-inset-y-2 pointer-coarse:after:left-0 pointer-coarse:after:-right-1 text-muted-foreground hover:text-foreground rounded-l-none"}
            title={isCompact ? t('tags.preset.loadTitleCompact') : t('tags.preset.load')}
            aria-label={isCompact ? undefined : t('tags.preset.loadAria')}
          >
            <ChevronDown className={isCompact ? "h-3 w-3" : "h-3.5 w-3.5"} />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className={isCompact ? "w-[180px] text-xs" : "w-[240px]"}>
          <DropdownMenuLabel className={isCompact ? "text-[10px]" : undefined}>
            {isCompact ? t('tags.preset.savedCompact') : t('tags.preset.saved')}
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          {presets.length === 0 ? (
            <div className={isCompact ? "p-2 text-center text-muted-foreground text-[10px]" : "p-2 text-sm text-center text-muted-foreground"}>
              {t('tags.preset.empty')}
            </div>
          ) : (
            presets.map(preset => (
              <DropdownMenuItem
                key={preset.id}
                className={isCompact ? "justify-between group cursor-pointer text-xs" : "justify-between group cursor-pointer"}
                onClick={() => loadPreset(preset)}
              >
                <span className={isCompact ? "truncate mr-1" : "truncate mr-2"}>{preset.name}</span>
                <Button
                  variant="ghost"
                  size="icon"
                  className={isCompact
                    ? "h-5 w-5 text-destructive-text hover:text-destructive-text hover:bg-destructive/10 shrink-0"
                    : "h-8 w-8 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity text-destructive-text hover:text-destructive-text hover:bg-destructive/10"}
                  onClick={(e) => deletePreset(preset.id, e)}
                  aria-label={isCompact ? undefined : t('tags.preset.deleteAria', { name: preset.name })}
                >
                  <Trash2 className={isCompact ? "h-3 w-3" : "h-4 w-4"} />
                </Button>
              </DropdownMenuItem>
            ))
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  )

  const editsBody = (
      <>
        <div className={isCompact ? "flex flex-col gap-1" : "space-y-2"}>
          {isCompact ? (
            <div className="flex items-center justify-between">
              <Label htmlFor="add-tags-input" className="text-xs font-semibold">{t('tags.edits.add')}</Label>
            </div>
          ) : isEmbedded ? (
            <label htmlFor={`${idPrefix}add-tags`} className="text-sm font-medium text-foreground">{t('tags.edits.addEmbedded')}</label>
          ) : (
            <label htmlFor={`${idPrefix}add-tags`} className="text-xs font-medium text-muted-foreground flex items-center gap-2">
              <InfoTooltip
                title={t('tags.edits.add')}
                description={t('tags.edits.addDesc')}
                visual={addTagsVisual(t)}
              >
                {t('tags.edits.add')}
              </InfoTooltip>
            </label>
          )}
          <div className={isCompact
            ? "flex h-8 w-full items-center rounded-md border border-input bg-background/50 pl-2 pr-1 text-xs shadow-sm focus-within:ring-1 focus-within:ring-ring"
            : "flex h-9 w-full items-center rounded-md border border-input bg-background/50 pl-3 pr-1 text-sm shadow-sm transition-colors focus-within:outline-none focus-within:ring-1 focus-within:ring-ring"}
          >
            <DebouncedHTMLInput
              id={isCompact ? "add-tags-input" : `${idPrefix}add-tags`}
              value={addInput}
              onChange={setAddInput}
              debounceTime={400}
              placeholder="masterpiece, best quality..."
              aria-label={isEmbedded ? t('tags.edits.addEmbedded') : t('tags.edits.addAria')}
              className="flex-1 bg-transparent border-none p-0 placeholder:text-muted-foreground focus:outline-none h-full min-w-0"
            />
            <div className={isCompact ? "flex items-center gap-0.5 shrink-0 ml-1" : "flex items-center gap-0.5 ml-1.5 shrink-0"}>
              {addInput && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={() => setAddInput("")}
                  className={cn("text-muted-foreground hover:text-foreground rounded-full", isCompact ? "h-5 w-5" : "h-6 w-6")}
                  aria-label={t('tags.edits.clearAddAria')}
                >
                  <X className={isCompact ? "h-2.5 w-2.5" : "h-3 w-3"} />
                </Button>
              )}

              <div className={isCompact ? "h-3.5 w-px bg-border mx-0.5" : "h-4 w-px bg-border mx-1"} />

              {isCompact ? presetControls : <div className="flex items-center">{presetControls}</div>}
            </div>
          </div>
        </div>

        {isEmbedded && setSmartTagExclusion && (
          <div className="-mt-1 flex items-center justify-between gap-3">
            <label htmlFor={`${idPrefix}smart-exclusion-embedded`} className="flex cursor-pointer flex-col gap-0.5">
              <span className="text-sm text-foreground">{t('tags.edits.smartExclusion')}</span>
              <span className="text-xs text-muted-foreground">{t('tags.edits.smartExclusionHint')}</span>
            </label>
            <Switch
              id={`${idPrefix}smart-exclusion-embedded`}
              checked={!!smartTagExclusion}
              onCheckedChange={setSmartTagExclusion}
              className="shrink-0"
            />
          </div>
        )}

        <div className={isCompact ? "flex flex-col gap-1" : "space-y-2"}>
          {isCompact ? (
            <div className="flex items-center justify-between">
              <Label htmlFor="exclude-tags-input" className="text-xs font-semibold">{t('tags.edits.exclude')}</Label>
            </div>
          ) : isEmbedded ? (
            <label htmlFor={`${idPrefix}exclude-tags`} className="text-sm font-medium text-foreground">{t('tags.edits.excludeEmbedded')}</label>
          ) : (
            <label htmlFor={`${idPrefix}exclude-tags`} className="text-xs font-medium text-muted-foreground flex items-center gap-2">
              <InfoTooltip
                title={t('tags.edits.exclude')}
                description={t('tags.edits.excludeDesc')}
                visual={excludeTagsVisual(t)}
              >
                {t('tags.edits.exclude')}
              </InfoTooltip>
            </label>
          )}
          <div className="relative">
            <DebouncedInput
              id={isCompact ? "exclude-tags-input" : `${idPrefix}exclude-tags`}
              value={excludeInput}
              onChange={setExcludeInput}
              debounceTime={400}
              placeholder={isCompact ? "bad quality, watermark, signature..." : "bad quality, watermark..."}
              className={isCompact ? "h-8 text-xs bg-background/50 pr-7" : "h-9 text-sm bg-background/50"}
              aria-label={isEmbedded ? t('tags.edits.excludeEmbedded') : t('tags.edits.excludeAria')}
            />
            {excludeInput && (
              <button
                type="button"
                onClick={() => setExcludeInput("")}
                aria-label={t('tags.edits.clearExcludeAria')}
                className={cn(
                  "absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground flex items-center justify-center rounded-full hover:bg-muted",
                  isCompact ? "h-5 w-5" : "h-6 w-6"
                )}
              >
                <X className={isCompact ? "h-2.5 w-2.5" : "h-3 w-3"} />
              </button>
            )}
          </div>
        </div>

        <TagRulesEditor
          findInput={findInput}
          replaceInput={replaceInput}
          setFindInput={setFindInput}
          setReplaceInput={setReplaceInput}
          appendRules={tagAppendRules}
          setAppendRules={setTagAppendRules}
          compact={isCompact}
          embedded={isEmbedded}
          withAppend={appendRules}
        />
      </>
  )

  if (isEmbedded) {
    const resetLink = (label: string, onClick: () => void) => (
      <div className="flex justify-end">
        <Button type="button" variant="ghost" size="sm" onClick={onClick} className="h-8 text-xs text-muted-foreground hover:text-foreground">
          <RotateCcw className="mr-1.5 h-3 w-3" />
          {label}
        </Button>
      </div>
    )
    const blacklistHint = `${t('tags.blacklist.hint')}${blacklistCount > 0 ? ` · ${t(blacklistCount === 1 ? 'tags.blacklist.countOne' : 'tags.blacklist.countOther', { count: blacklistCount })}` : ""}`
    return (
      <div className="flex flex-col gap-5">
        {section !== "edits" && (
          <>
            {filtersBody}
            {blacklistSlot ? (
              // Reset sits beside the blacklist card, not on its own row, so toggling
              // a filter never changes the panel's height.
              <div className="flex items-stretch">
                <div className="flex min-w-0 flex-1 items-center justify-between gap-3 rounded-lg border border-border/60 bg-background/40 px-3 py-2.5">
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <span className="text-sm font-medium text-foreground">{t('tags.blacklist.title')}</span>
                    <span className="truncate text-xs text-muted-foreground" title={blacklistHint}>
                      {blacklistHint}
                    </span>
                  </div>
                  {blacklistSlot}
                </div>
                <div
                  aria-hidden={activeFilterCount === 0}
                  className={cn(
                    "flex shrink-0 overflow-hidden transition-[max-width,opacity] duration-300 ease-out motion-reduce:transition-none",
                    activeFilterCount > 0 ? "max-w-40 opacity-100" : "max-w-0 opacity-0"
                  )}
                >
                  <button
                    type="button"
                    onClick={resetFilters}
                    tabIndex={activeFilterCount > 0 ? 0 : -1}
                    className="ml-2 flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-border/60 bg-background/40 px-3 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                  >
                    <RotateCcw className="h-3 w-3" />
                    {t('tags.resetFilters')}
                  </button>
                </div>
              </div>
            ) : (
              activeFilterCount > 0 && resetLink(t('tags.resetFilters'), resetFilters)
            )}
          </>
        )}
        {section !== "filters" && (
          <>
            {editsBody}
            {activeEditCount > 0 && resetLink(t('tags.resetEdits'), resetEdits)}
          </>
        )}
      </div>
    )
  }

  return (
    <div className={cn("flex flex-col divide-y divide-border/60", !isCompact && "bg-muted/30 border rounded-xl p-4")}>
      <PanelSection
        title={t('gallery.filters.title')}
        hint={t('tags.section.filtersHint')}
        activeCount={activeFilterCount}
        onReset={resetFilters}
        resetLabel={t('tags.section.filtersResetAria')}
        compact={isCompact}
      >
        {filtersBody}
      </PanelSection>

      <PanelSection
        title={t('tags.section.editsTitle')}
        hint={t('tags.section.editsHint')}
        activeCount={activeEditCount}
        onReset={resetEdits}
        resetLabel={t('tags.section.editsResetAria')}
        compact={isCompact}
        data-tour={isCompact ? undefined : "tags-to-add"}
      >
        {editsBody}
      </PanelSection>
    </div>
  )
}
