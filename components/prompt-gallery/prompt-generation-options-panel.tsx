"use client"

import { memo } from "react"
import { AnimatePresence, motion, useReducedMotion } from "framer-motion"
import { EASE_OUT_STRONG, SEGMENT_PILL_SPRING } from "@/lib/motion"
import { Button } from "@/components/ui/button"
import { DebouncedInput } from "@/components/ui/debounced-input"
import { InfoTooltip } from "@/components/ui/info-tooltip"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { track } from '@/lib/analytics'
import { Switch } from "@/components/ui/switch"
import { cn } from "@/lib/utils"
import type { BackgroundMode } from "@/lib/background-detector"
import type { MatchStrictness } from "@/lib/background-context"
import { ADULT_OUTFIT_STYLES, OUTFIT_STYLES, type OutfitDetail, type OutfitMode, type OutfitStyle } from "@/lib/outfit-swap"
import { Flame, Flower2, Heart, Leaf, PartyPopper, Snowflake, Sun, TriangleAlert, Waves, type LucideIcon } from "lucide-react"
import { PromptFormatSetting } from "./prompt-format-setting"
import { ComfyUISettingRow } from "./comfyui-setting-row"
import { usesSiteSpelling } from "@/lib/prompt/site-spelling-loader"
import { tCurrent, useI18n } from "@/lib/i18n/use-i18n"
import type { MessageKey } from "@/lib/i18n"

const OUTFIT_MODES: { value: OutfitMode; labelKey: MessageKey }[] = [
  { value: "keep", labelKey: "options.outfit.keep" },
  { value: "random", labelKey: "options.outfit.random" },
]

// Seasons on the first row, occasions on the second (OUTFIT_STYLES order).
const OUTFIT_STYLE_META: Record<OutfitStyle, { labelKey: MessageKey; Icon: LucideIcon }> = {
  spring: { labelKey: "options.outfitStyle.spring", Icon: Flower2 },
  summer: { labelKey: "options.outfitStyle.summer", Icon: Sun },
  autumn: { labelKey: "options.outfitStyle.autumn", Icon: Leaf },
  winter: { labelKey: "options.outfitStyle.winter", Icon: Snowflake },
  party: { labelKey: "options.outfitStyle.party", Icon: PartyPopper },
  swimwear: { labelKey: "options.outfitStyle.swimwear", Icon: Waves },
  lingerie: { labelKey: "options.outfitStyle.lingerie", Icon: Heart },
  sexy: { labelKey: "options.outfitStyle.sexy", Icon: Flame },
}

const OUTFIT_DETAILS: { value: OutfitDetail; labelKey: MessageKey; hintKey: MessageKey }[] = [
  { value: "simple", labelKey: "options.outfitDetail.simple", hintKey: "options.outfitDetail.simpleHint" },
  { value: "full", labelKey: "options.outfitDetail.full", hintKey: "options.outfitDetail.fullHint" },
]

/** Shared look of the style and detail tiles: picked ones lift onto the panel surface. */
const OUTFIT_TILE_CLASS =
  "rounded-md border text-xs transition-[background-color,border-color,color] duration-150 select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring active:scale-[0.97]"
const OUTFIT_TILE_ON = "border-primary/60 bg-background text-foreground shadow-xs"
const OUTFIT_TILE_OFF = "border-border/50 text-muted-foreground hover:border-border hover:bg-background/50 hover:text-foreground"

/** "Detailed Random" scene-matching strictness, shared by both variants. */
export const MATCH_STRICTNESS_OPTIONS: { value: MatchStrictness; labelKey: MessageKey }[] = [
  { value: "free", labelKey: "options.strictness.free" },
  { value: "balanced", labelKey: "options.strictness.balanced" },
  { value: "strict", labelKey: "options.strictness.strict" },
]

export const MATCH_STRICTNESS_DESCRIPTIONS: Record<MatchStrictness, MessageKey> = {
  free: "options.strictness.freeDesc",
  balanced: "options.strictness.balancedDesc",
  strict: "options.strictness.strictDesc",
}

/** Background modes in Customize prompt (the extension keeps its own labels). */
const BACKGROUND_MODES: { value: BackgroundMode; labelKey: MessageKey }[] = [
  { value: "keep", labelKey: "options.background.keep" },
  { value: "remove_all", labelKey: "options.background.removeAll" },
  { value: "force_simple", labelKey: "options.background.replace" },
  { value: "random", labelKey: "options.background.simpleRandom" },
  { value: "detailed_random", labelKey: "options.background.detailedRandom" },
]

interface PromptGenerationOptionsPanelProps {
  /** Unused; kept so existing callers still compile. */
  isPromptOptionsExpanded?: boolean
  setIsPromptOptionsExpanded?: (updater: (prev: boolean) => boolean) => void
  booruProvider: string

  includeCharacters: boolean
  setIncludeCharacters: (val: boolean) => void
  optimizeTags: boolean
  setOptimizeTags: (val: boolean) => void
  smartTagExclusion: boolean
  setSmartTagExclusion: (val: boolean) => void
  prependAnimaArtist: boolean
  setPrependAnimaArtist: (val: boolean) => void
  /** Opt-in rules that guess from indirect signals (see derivePostPrompt). */
  experimentalPromptRules?: boolean
  setExperimentalPromptRules?: (val: boolean) => void
  /** Append searched tags the post's own prompt lacks. */
  autoAppendSearchTags?: boolean
  setAutoAppendSearchTags?: (val: boolean) => void
  /** "Fill in missing tags" (added-tags dataset, Danbooru only). The switch shows only with its setter. */
  fillMissingTags?: boolean
  setFillMissingTags?: (val: boolean) => void
  /** Rule34 and e621 tags in Danbooru's spelling. The switch shows only with its setter, on those sites. */
  danbooruSpelling?: boolean
  setDanbooruSpelling?: (val: boolean) => void

  removeLoRaTags: boolean
  setRemoveLoRaTags: (val: boolean) => void
  removeQualityTags: boolean
  setRemoveQualityTags: (val: boolean) => void

  /** Compact only: the extension still shows the on/off switch. */
  isGlobalWeightsEnabled?: boolean
  toggleGlobalWeights?: (enabled: boolean) => void
  setIsGlobalWeightsModalOpen: (open: boolean) => void
  /** Embedded: how many tag weights exist, and whether they're paused. */
  globalWeightCount?: number
  isGlobalWeightsPaused?: boolean

  backgroundMode: BackgroundMode
  setBackgroundMode: (mode: BackgroundMode) => void
  simpleBackgroundReplacementTags: string
  setSimpleBackgroundReplacementTags: (value: string) => void
  randomBackgroundPatterns: boolean
  setRandomBackgroundPatterns: (val: boolean) => void
  randomBackgroundIncludeGradients: boolean
  setRandomBackgroundIncludeGradients: (val: boolean) => void
  /** How strictly "Detailed Random" gates its pick against the post's scene. */
  backgroundMatchStrictness: MatchStrictness
  setBackgroundMatchStrictness: (val: MatchStrictness) => void

  /** "Random outfit" (embedded only; the section is hidden without these). */
  outfitMode?: OutfitMode
  setOutfitMode?: (mode: OutfitMode) => void
  outfitStyles?: OutfitStyle[]
  setOutfitStyles?: (styles: OutfitStyle[]) => void
  outfitDetail?: OutfitDetail
  /** Outfits the chosen styles can draw from; null until the library loads. */
  outfitCount?: number | null
  /** Search limited to safe ratings: the adult styles stay visible but switched off. */
  outfitSafeOnly?: boolean
  setOutfitDetail?: (detail: OutfitDetail) => void

  /** "embedded": Customize prompt's Output column; "compact": the extension's settings. */
  variant?: "compact" | "embedded"
}

/** Wording shared with the Pack builder's prompt options. */
export const PROMPT_OPTION_TEXT = {
  includeCharacters: {
    get label() { return tCurrent("options.includeCharacters.label") },
    get hint() { return tCurrent("options.includeCharacters.hint") },
  },
  experimentalRules: {
    get label() { return tCurrent("options.experimentalRules.label") },
    get hint() { return tCurrent("options.experimentalRules.hint") },
  },
  tagWeights: {
    get label() { return tCurrent("options.tagWeights.label") },
    get hint() { return tCurrent("options.tagWeights.hint") },
  },
} as const

/** The tag weights button's text, and its accessible name. */
export function tagWeightsButtonText(count: number, paused: boolean): { text: string; label: string } {
  return count > 0
    ? {
        text: tCurrent(paused ? "options.tagWeights.pausedText" : "options.tagWeights.activeText", { count }),
        label: tCurrent(paused ? "options.tagWeights.pausedAria" : "options.tagWeights.activeAria", { count }),
      }
    : { text: tCurrent("options.tagWeights.addText"), label: tCurrent("options.tagWeights.addAria") }
}

/** Random outfit's style and detail tiles. `safeOnly` keeps the adult styles chosen but unused. */
function OutfitStylePicker({
  idPrefix,
  styles,
  onToggleStyle,
  detail,
  onDetailChange,
  count = null,
  safeOnly = false,
}: {
  idPrefix: string
  styles: readonly OutfitStyle[]
  onToggleStyle: (style: OutfitStyle) => void
  detail: OutfitDetail
  onDetailChange: (detail: OutfitDetail) => void
  count?: number | null
  safeOnly?: boolean
}) {
  const { t } = useI18n()
  return (
    <>
      <div className="flex flex-col gap-2">
        <div className="flex items-baseline justify-between gap-2">
          <span id={`${idPrefix}-outfit-styles-label`} className="text-xs font-medium text-muted-foreground">{t('options.outfit.styles')}</span>
          {count !== null && count > 0 && (
            <span className="text-[11px] tabular-nums text-muted-foreground">{t('options.outfit.count', { count: count.toLocaleString("en") })}</span>
          )}
        </div>
        <div role="group" aria-labelledby={`${idPrefix}-outfit-styles-label`} className="grid grid-cols-4 gap-1">
          {OUTFIT_STYLES.map((style) => {
            // Kept as chosen, just not used, so turning NSFW on brings them back.
            const blocked = safeOnly && ADULT_OUTFIT_STYLES.includes(style)
            const isOn = styles.includes(style) && !blocked
            const { labelKey, Icon } = OUTFIT_STYLE_META[style]
            return (
              <button
                key={style}
                type="button"
                onClick={() => onToggleStyle(style)}
                disabled={blocked}
                aria-pressed={isOn}
                aria-describedby={blocked ? `${idPrefix}-outfit-nsfw-note` : undefined}
                className={cn(OUTFIT_TILE_CLASS, "flex min-w-0 flex-col items-center gap-1.5 px-1 py-2 disabled:cursor-not-allowed disabled:opacity-40", isOn ? OUTFIT_TILE_ON : OUTFIT_TILE_OFF)}
              >
                <Icon className={cn("h-4 w-4 transition-colors", isOn ? "text-primary-text" : "opacity-70")} aria-hidden="true" />
                <span className="max-w-full truncate text-[11px] leading-none">{t(labelKey)}</span>
              </button>
            )
          })}
        </div>
        {safeOnly && (
          <p id={`${idPrefix}-outfit-nsfw-note`} className="flex items-start gap-1.5 text-[11px] leading-snug text-muted-foreground">
            <TriangleAlert className="mt-px h-3 w-3 shrink-0" aria-hidden="true" />
            {t('options.outfit.nsfwNote')}
          </p>
        )}
      </div>
      <div className="flex flex-col gap-2">
        <span id={`${idPrefix}-outfit-detail-label`} className="text-xs font-medium text-muted-foreground">{t('options.outfit.detail')}</span>
        <div role="radiogroup" aria-labelledby={`${idPrefix}-outfit-detail-label`} className="grid grid-cols-2 gap-1">
          {OUTFIT_DETAILS.map(({ value, labelKey, hintKey }) => {
            const isSelected = detail === value
            return (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={isSelected}
                onClick={() => onDetailChange(value)}
                className={cn(OUTFIT_TILE_CLASS, "flex min-w-0 flex-col items-start gap-0.5 px-2.5 py-2 text-left", isSelected ? OUTFIT_TILE_ON : OUTFIT_TILE_OFF)}
              >
                <span className="font-medium">{t(labelKey)}</span>
                <span className="text-[11px] leading-snug text-muted-foreground">{t(hintKey)}</span>
              </button>
            )
          })}
        </div>
      </div>
    </>
  )
}

/** A plain switch row: label and one-line hint on the left, switch on the right. */
export function SwitchRow({ id, label, hint, checked, onChange }: {
  id: string
  label: string
  hint: string
  checked: boolean
  onChange: (value: boolean) => void
}) {
  return (
    <div className="flex min-h-[52px] items-center justify-between gap-3 py-2">
      <label htmlFor={id} className="flex min-w-0 cursor-pointer flex-col gap-0.5">
        <span className="text-sm text-foreground">{label}</span>
        <span className="text-xs text-muted-foreground">{hint}</span>
      </label>
      <Switch id={id} checked={checked} onCheckedChange={onChange} className="shrink-0" />
    </div>
  )
}

const COMPACT_ROW_CLASS = "flex items-center justify-between gap-3 rounded-lg transition-colors border border-transparent p-1 hover:bg-muted/30"
const COMPACT_LABEL_CLASS = "text-xs select-none cursor-pointer flex-1"

/** A compact (extension) switch row; `tooltip` wraps the label in an ⓘ tooltip titled with it. */
function CompactSwitchRow({ id, label, tooltip, wrapTooltip = false, checked, onChange, ariaLabel, switchClass }: {
  id: string
  label: string
  tooltip?: string
  /** Puts the tooltip in its own flex wrapper, as some rows had. */
  wrapTooltip?: boolean
  checked: boolean
  onChange: (value: boolean) => void
  ariaLabel: string
  switchClass: string
}) {
  const labelEl = <Label htmlFor={id} className={COMPACT_LABEL_CLASS}>{label}</Label>
  const withTooltip = tooltip ? <InfoTooltip title={label} description={tooltip}>{labelEl}</InfoTooltip> : labelEl
  return (
    <div className={COMPACT_ROW_CLASS}>
      {wrapTooltip ? <div className="flex items-center gap-2">{withTooltip}</div> : withTooltip}
      <Switch id={id} checked={checked} onCheckedChange={onChange} className={switchClass} aria-label={ariaLabel} />
    </div>
  )
}

/**
 * Prompt output options for Customize prompt ("embedded") or the extension's settings ("compact"):
 * prompt switches, tag weights, background mode and Random outfit.
 */
export const PromptGenerationOptionsPanel = memo(function PromptGenerationOptionsPanel({
  booruProvider,
  includeCharacters,
  setIncludeCharacters: _setIncludeCharacters,
  optimizeTags,
  setOptimizeTags: _setOptimizeTags,
  smartTagExclusion,
  setSmartTagExclusion: _setSmartTagExclusion,
  prependAnimaArtist,
  setPrependAnimaArtist: _setPrependAnimaArtist,
  experimentalPromptRules = false,
  setExperimentalPromptRules: _setExperimentalPromptRules,
  autoAppendSearchTags = true,
  setAutoAppendSearchTags: _setAutoAppendSearchTags,
  fillMissingTags = true,
  setFillMissingTags: _setFillMissingTags,
  danbooruSpelling = true,
  setDanbooruSpelling: _setDanbooruSpelling,
  removeLoRaTags,
  setRemoveLoRaTags: _setRemoveLoRaTags,
  removeQualityTags,
  setRemoveQualityTags: _setRemoveQualityTags,
  isGlobalWeightsEnabled = false,
  toggleGlobalWeights: _toggleGlobalWeights,
  setIsGlobalWeightsModalOpen,
  globalWeightCount = 0,
  isGlobalWeightsPaused = false,
  backgroundMode,
  setBackgroundMode: _setBackgroundMode,
  simpleBackgroundReplacementTags,
  setSimpleBackgroundReplacementTags: _setSimpleBackgroundReplacementTags,
  randomBackgroundPatterns,
  setRandomBackgroundPatterns: _setRandomBackgroundPatterns,
  randomBackgroundIncludeGradients,
  setRandomBackgroundIncludeGradients: _setRandomBackgroundIncludeGradients,
  backgroundMatchStrictness,
  setBackgroundMatchStrictness: _setBackgroundMatchStrictness,
  outfitMode = "keep",
  setOutfitMode: _setOutfitMode,
  outfitStyles = [],
  setOutfitStyles: _setOutfitStyles,
  outfitDetail = "simple",
  outfitCount = null,
  outfitSafeOnly = false,
  setOutfitDetail: _setOutfitDetail,
  variant = "embedded",
}: PromptGenerationOptionsPanelProps) {
  const { t } = useI18n()
  const shouldReduceMotion = useReducedMotion();

  const trackSetting = (settingName: string, value: string | boolean) => {
    track('generation_settings_changed', {
      setting_changed: settingName,
      new_value: value,
    });
  };

  const trackBackground = (settingName: string, value: string | boolean) => {
    track('background_option_changed', {
      setting_changed: settingName,
      new_value: value,
    });
  };

  const setIncludeCharacters = (val: boolean) => { trackSetting('includeCharacters', val); _setIncludeCharacters(val); };
  const setOptimizeTags = (val: boolean) => { trackSetting('optimizeTags', val); _setOptimizeTags(val); };
  const setSmartTagExclusion = (val: boolean) => { trackSetting('smartTagExclusion', val); _setSmartTagExclusion(val); };
  const setPrependAnimaArtist = (val: boolean) => { trackSetting('prependAnimaArtist', val); _setPrependAnimaArtist(val); };
  const setExperimentalPromptRules = (val: boolean) => { trackSetting('experimentalPromptRules', val); _setExperimentalPromptRules?.(val); };
  const setAutoAppendSearchTags = (val: boolean) => { trackSetting('autoAppendSearchTags', val); _setAutoAppendSearchTags?.(val); };
  const setFillMissingTags = (val: boolean) => { trackSetting('fillMissingTags', val); _setFillMissingTags?.(val); };
  const setDanbooruSpelling = (val: boolean) => { trackSetting('danbooruSpelling', val); _setDanbooruSpelling?.(val); };
  const setRemoveLoRaTags = (val: boolean) => { trackSetting('removeLoRaTags', val); _setRemoveLoRaTags(val); };
  const setRemoveQualityTags = (val: boolean) => { trackSetting('removeQualityTags', val); _setRemoveQualityTags(val); };
  const toggleGlobalWeights = (enabled: boolean) => { trackSetting('globalWeights', enabled); _toggleGlobalWeights?.(enabled); };

  const setBackgroundMode = (val: BackgroundMode) => { trackBackground('backgroundMode', val); _setBackgroundMode(val); };
  const setSimpleBackgroundReplacementTags = (val: string) => { trackBackground('simpleBackgroundReplacementTags', val); _setSimpleBackgroundReplacementTags(val); };
  const setRandomBackgroundPatterns = (val: boolean) => { trackBackground('randomBackgroundPatterns', val); _setRandomBackgroundPatterns(val); };
  const setRandomBackgroundIncludeGradients = (val: boolean) => { trackBackground('randomBackgroundIncludeGradients', val); _setRandomBackgroundIncludeGradients(val); };
  const setBackgroundMatchStrictness = (val: MatchStrictness) => { trackBackground('backgroundMatchStrictness', val); _setBackgroundMatchStrictness(val); };
  const setOutfitMode = (val: OutfitMode) => { trackSetting('outfitMode', val); _setOutfitMode?.(val); };
  const setOutfitDetail = (val: OutfitDetail) => { trackSetting('outfitDetail', val); _setOutfitDetail?.(val); };
  const toggleOutfitStyle = (style: OutfitStyle) => {
    const next = outfitStyles.includes(style) ? outfitStyles.filter((s) => s !== style) : [...outfitStyles, style]
    trackSetting('outfitStyles', next.join(','))
    _setOutfitStyles?.(OUTFIT_STYLES.filter((s) => next.includes(s)))
  };

  const isCompact = variant === "compact"
  const isAibooru = booruProvider === 'aibooru'
  const showDanbooruSpelling = !!_setDanbooruSpelling && usesSiteSpelling(booruProvider)

  // Real compact sizes: a CSS scale transform would blur the switch.
  const switchClass = isCompact
    ? "h-5 w-9 shrink-0 [&>span]:h-4 [&>span]:w-4 data-[state=checked]:[&>span]:translate-x-4"
    : "shrink-0"

  const collapseMotion = {
    initial: shouldReduceMotion ? false : { height: 0, opacity: 0 },
    animate: { height: "auto", opacity: 1 },
    exit: shouldReduceMotion ? undefined : { height: 0, opacity: 0 },
    transition: { duration: 0.2, ease: EASE_OUT_STRONG },
    className: "overflow-hidden",
  } as const

  const renderBackgroundSubOptions = (idPrefix: string) => (
    <AnimatePresence initial={false}>
      {backgroundMode === 'force_simple' && (
        <motion.div key="force_simple" {...collapseMotion}>
          <div className={cn("flex items-center gap-2", isCompact ? "pt-1.5" : "pb-2")}>
            <DebouncedInput
              value={simpleBackgroundReplacementTags}
              onChange={setSimpleBackgroundReplacementTags}
              debounceTime={400}
              placeholder={isCompact ? t('options.background.simplePlaceholderCompact') : t('options.background.simplePlaceholder')}
              className={cn("bg-background min-w-0 flex-1", isCompact ? "h-7 text-xs" : "h-9 text-sm")}
              aria-label={t('options.background.replaceAria')}
            />
          </div>
        </motion.div>
      )}

      {backgroundMode === 'random' && (
        <motion.div key="random" {...collapseMotion}>
          {isCompact ? (
            <div className="flex flex-col gap-2 pt-2">
              {[
                { label: t('options.background.includePatternsCompact'), hint: t('options.background.includePatternsHintCompact'), checked: randomBackgroundPatterns, onChange: setRandomBackgroundPatterns, ariaLabel: t('options.background.includePatternsAria') },
                { label: t('options.background.includeGradientsCompact'), hint: t('options.background.includeGradientsHintCompact'), checked: randomBackgroundIncludeGradients, onChange: setRandomBackgroundIncludeGradients, ariaLabel: t('options.background.includeGradientsAria') },
              ].map((row) => (
                <div key={row.label} className="flex items-center justify-between p-1.5 rounded-lg hover:bg-muted/30 transition-colors">
                  <div className="flex flex-col gap-0.5">
                    <span className="text-[11px] font-medium">{row.label}</span>
                    <span className="text-[10px] text-muted-foreground leading-tight">{row.hint}</span>
                  </div>
                  <Switch
                    checked={row.checked}
                    onCheckedChange={row.onChange}
                    className={switchClass}
                    aria-label={row.ariaLabel}
                  />
                </div>
              ))}
            </div>
          ) : (
            <div className="flex flex-col border-l border-border/60 pl-3">
              <SwitchRow id={`${idPrefix}-bg-patterns`} label={t('options.background.includePatterns')} hint={t('options.background.includePatternsHint')} checked={randomBackgroundPatterns} onChange={setRandomBackgroundPatterns} />
              <SwitchRow id={`${idPrefix}-bg-gradients`} label={t('options.background.includeGradients')} hint={t('options.background.includeGradientsHint')} checked={randomBackgroundIncludeGradients} onChange={setRandomBackgroundIncludeGradients} />
            </div>
          )}
        </motion.div>
      )}

      {backgroundMode === 'detailed_random' && (
        <motion.div key="detailed_random" {...collapseMotion}>
          <div className={cn("flex flex-col gap-2", isCompact ? "pt-2" : "pb-2")}>
            <span id={`${idPrefix}-strictness-label`} className={isCompact ? "text-[11px] font-medium" : "text-sm text-foreground"}>{t(isCompact ? 'options.background.sceneMatchingCompact' : 'options.background.sceneMatching')}</span>
            <div
              role="group"
              aria-labelledby={`${idPrefix}-strictness-label`}
              className={cn(
                "p-1 rounded-lg bg-muted/60 border border-border/50 grid grid-cols-3 gap-1 relative",
                isCompact ? "h-7" : "h-9"
              )}
            >
              {MATCH_STRICTNESS_OPTIONS.map(({ value, labelKey }) => {
                const isSelected = backgroundMatchStrictness === value;
                return (
                  <button
                    key={value}
                    type="button"
                    onClick={() => setBackgroundMatchStrictness(value)}
                    className={cn(
                      "relative z-10 flex items-center justify-center rounded-md font-medium transition-colors select-none focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring active:scale-[0.98]",
                      isCompact ? "text-[10px]" : "text-xs",
                      isSelected ? "text-primary-foreground font-semibold" : "text-muted-foreground hover:text-foreground"
                    )}
                    aria-pressed={isSelected}
                  >
                    {isSelected && (
                      <motion.div
                        layoutId={`${idPrefix}-strictness-active-pill`}
                        className="absolute inset-0 bg-primary rounded-md shadow-xs"
                        transition={shouldReduceMotion ? { duration: 0 } : SEGMENT_PILL_SPRING}
                      />
                    )}
                    <span className="relative z-20">{t(labelKey)}</span>
                  </button>
                );
              })}
            </div>
            <span className={isCompact ? "text-[10px] text-muted-foreground leading-tight" : "text-xs text-muted-foreground"}>
              {t(MATCH_STRICTNESS_DESCRIPTIONS[backgroundMatchStrictness])}
            </span>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  )

  const renderOutfitTray = (idPrefix: string) => (
    <AnimatePresence initial={false}>
      {outfitMode === "random" && (
        <motion.div
          key={`${idPrefix}-outfit-random`}
          // Fades and settles in place: no height animation, so nothing below re-lays out every frame.
          initial={shouldReduceMotion ? false : { opacity: 0, y: -4 }}
          animate={{ opacity: 1, y: 0 }}
          exit={shouldReduceMotion ? undefined : { opacity: 0 }}
          transition={{ duration: 0.18, ease: EASE_OUT_STRONG }}
        >
          <div className="mb-1 flex flex-col gap-3 rounded-lg bg-muted/40 p-3">
            <OutfitStylePicker
              idPrefix={idPrefix}
              styles={outfitStyles}
              onToggleStyle={toggleOutfitStyle}
              detail={outfitDetail}
              onDetailChange={setOutfitDetail}
              count={outfitCount}
              safeOnly={outfitSafeOnly}
            />
            <p className="border-t border-border/40 pt-2.5 text-[11px] leading-snug text-muted-foreground">
              {outfitCount === 0 || outfitStyles.length === 0
                ? t('options.outfit.pickStyle')
                : t('options.outfit.onlySingle')}
            </p>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  )

  if (isCompact) {
    return (
      <>
        <div className="flex flex-col gap-1 border-t pt-2">
          <PromptFormatSetting variant="compact" onSettingChange={trackSetting} />
        </div>
        <div className="flex flex-col gap-1 border-t pt-2">
          {!isAibooru ? (
            <>
              <CompactSwitchRow id="include-characters" label={t('options.characterTags')} checked={includeCharacters} onChange={setIncludeCharacters} ariaLabel={t('options.characterTagsAria')} switchClass={switchClass} />
              <CompactSwitchRow id="smart-tag" label={t('options.tagCombination')} checked={optimizeTags} onChange={setOptimizeTags} ariaLabel={t('options.tagCombinationAria')} switchClass={switchClass} />
              <CompactSwitchRow
                id="smart-exclusion"
                label={t('options.tagExclusion')}
                tooltip={t('options.tagExclusionDesc')}
                checked={smartTagExclusion}
                onChange={setSmartTagExclusion}
                ariaLabel={t('options.tagExclusionAria')}
                switchClass={switchClass}
              />
              <CompactSwitchRow
                id="prepend-anima-artist"
                label={t('options.prependArtist')}
                tooltip={t('options.prependArtistDesc')}
                wrapTooltip
                checked={prependAnimaArtist}
                onChange={setPrependAnimaArtist}
                ariaLabel={t('options.prependArtistAria')}
                switchClass={switchClass}
              />
              {showDanbooruSpelling && (
                <CompactSwitchRow id="danbooru-spelling" label={t('options.danbooruSpelling')} tooltip={t('options.danbooruSpellingDesc')} checked={danbooruSpelling} onChange={setDanbooruSpelling} ariaLabel={t('options.danbooruSpellingAria')} switchClass={switchClass} />
              )}
              {_setFillMissingTags && (
                <CompactSwitchRow id="fill-missing-tags" label={t('options.fillMissingTags')} tooltip={t('options.fillMissingTagsDesc')} checked={fillMissingTags} onChange={setFillMissingTags} ariaLabel={t('options.fillMissingTagsAria')} switchClass={switchClass} />
              )}
              {_setExperimentalPromptRules && (
                <CompactSwitchRow
                  id="experimental-prompt-rules"
                  label={t('options.experimentalRules.label')}
                  tooltip={t('options.experimentalRulesDesc')}
                  wrapTooltip
                  checked={experimentalPromptRules}
                  onChange={setExperimentalPromptRules}
                  ariaLabel={t('options.experimentalRulesAria')}
                  switchClass={switchClass}
                />
              )}
            </>
          ) : (
            <>
              <CompactSwitchRow id="remove-lora" label={t('options.removeLora')} checked={removeLoRaTags} onChange={setRemoveLoRaTags} ariaLabel={t('options.removeLoraAria')} switchClass={switchClass} />
              <CompactSwitchRow id="remove-quality" label={t('options.removeQuality')} checked={removeQualityTags} onChange={setRemoveQualityTags} ariaLabel={t('options.removeQualityAria')} switchClass={switchClass} />
            </>
          )}

          <CompactSwitchRow id="auto-append-search-tags" label={t('options.appendSearchTags')} checked={autoAppendSearchTags} onChange={setAutoAppendSearchTags} ariaLabel={t('options.appendSearchTagsAria')} switchClass={switchClass} />

          <div className={cn(COMPACT_ROW_CLASS, "relative")}>
            <div className="flex items-center gap-1.5 min-w-0">
              <InfoTooltip
                title={t('options.globalWeights')}
                description={t('options.globalWeightsDesc')}
              >
                <Label htmlFor="global-weights-toggle" className={COMPACT_LABEL_CLASS}>{t('options.globalWeights')}</Label>
              </InfoTooltip>
            </div>
            <div className="flex items-center shrink-0 relative">
              <Switch id="global-weights-toggle" checked={isGlobalWeightsEnabled} onCheckedChange={toggleGlobalWeights} className={switchClass} aria-label={t('options.toggleGlobalWeightsAria')} />
              <AnimatePresence initial={false}>
                {isGlobalWeightsEnabled && (
                  <motion.div
                    key="manage-banderilla-attached"
                    initial={shouldReduceMotion ? false : { opacity: 0, x: -8, scale: 0.9 }}
                    animate={{ opacity: 1, x: 0, scale: 1 }}
                    exit={shouldReduceMotion ? undefined : { opacity: 0, x: -8, scale: 0.9 }}
                    transition={{ type: "spring", stiffness: 450, damping: 25, mass: 0.7 }}
                    className="z-30 flex items-center relative ml-1"
                  >
                    <button
                      type="button"
                      onClick={() => setIsGlobalWeightsModalOpen(true)}
                      className="group relative flex items-center gap-1.5 font-semibold select-none border border-primary/45 bg-card/95 backdrop-blur-md text-primary-text hover:bg-primary hover:text-primary-foreground hover:border-primary transition-all duration-200 shadow-md active:scale-[0.96] cursor-pointer h-5 pl-1.5 pr-2 text-[10px] rounded-r-md rounded-l-xs"
                      title={t('options.manageWeightsTitle')}
                      aria-label={t('options.manageWeightsAria')}
                    >
                      <span className="w-1.5 h-1.5 rounded-full bg-primary group-hover:bg-primary-foreground transition-colors shrink-0" />
                      <span className="leading-none tracking-tight">{t('options.manage')}</span>
                    </button>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>
        </div>
        <div className="sm:col-span-2 flex flex-col gap-2.5 pt-2 border-t border-border/40">
          <div className="flex items-center justify-between gap-2">
            <div className="flex flex-col gap-0.5">
              <div className="flex items-center gap-1">
                <Label htmlFor="background-handling-select-compact" className="text-xs font-semibold cursor-pointer">{t('options.background.title')}</Label>
              </div>
              <span id="background-options-desc-compact" className="text-[10px] text-muted-foreground leading-tight">{t('options.background.hint')}</span>
            </div>
            <div>
              <Select value={backgroundMode} onValueChange={setBackgroundMode}>
                <SelectTrigger id="background-handling-select-compact" aria-describedby="background-options-desc-compact" className="h-7 text-[11px] bg-background w-[110px]">
                  <SelectValue placeholder={t('options.background.keep')} />
                </SelectTrigger>
                <SelectContent className="text-xs">
                  {BACKGROUND_MODES.map((mode) => (
                    <SelectItem key={mode.value} value={mode.value}>{t(mode.labelKey)}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          {renderBackgroundSubOptions("compact")}
        </div>
        {_setOutfitMode && (
          <div className="sm:col-span-2 flex flex-col gap-2.5 pt-2 border-t border-border/40">
            <div className="flex items-center justify-between gap-2">
              <div className="flex flex-col gap-0.5">
                <Label htmlFor="outfit-mode-select-compact" className="text-xs font-semibold cursor-pointer">{t('options.outfit.title')}</Label>
                <span id="outfit-mode-desc-compact" className="text-[10px] text-muted-foreground leading-tight">{t('options.outfit.hint')}</span>
              </div>
              <Select value={outfitMode} onValueChange={(value) => setOutfitMode(value as OutfitMode)}>
                <SelectTrigger id="outfit-mode-select-compact" aria-describedby="outfit-mode-desc-compact" className="h-7 text-[11px] bg-background w-[124px]">
                  <SelectValue>{t(OUTFIT_MODES.find((mode) => mode.value === outfitMode)?.labelKey ?? 'options.outfit.keep')}</SelectValue>
                </SelectTrigger>
                <SelectContent className="text-xs">
                  {OUTFIT_MODES.map((mode) => (
                    <SelectItem key={mode.value} value={mode.value}>{t(mode.labelKey)}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {renderOutfitTray("compact")}
          </div>
        )}
      </>
    )
  }

  // Embedded: one-line hints instead of ⓘ tooltips. Tag Exclusion lives in the Tags column,
  // the only list it affects.
  const options: { id: string; label: string; hint: string; checked: boolean; onChange: (v: boolean) => void }[] =
    !isAibooru
      ? [
          { id: "include-characters", label: t('options.includeCharacters.label'), hint: t('options.includeCharacters.hint'), checked: includeCharacters, onChange: setIncludeCharacters },
          { id: "smart-tag", label: t('options.mergeRedundant.label'), hint: t('options.mergeRedundant.hint'), checked: optimizeTags, onChange: setOptimizeTags },
        ]
      : [
          { id: "remove-lora", label: t('options.removeLora'), hint: t('options.removeLoraDesc'), checked: removeLoRaTags, onChange: setRemoveLoRaTags },
          { id: "remove-quality", label: t('options.removeQuality'), hint: t('options.removeQualityDesc'), checked: removeQualityTags, onChange: setRemoveQualityTags },
        ]
  options.push(
    { id: "auto-append-search-tags", label: t('options.addSearchTags'), hint: t('options.addSearchTagsHint'), checked: autoAppendSearchTags, onChange: setAutoAppendSearchTags },
  )
  if (!isAibooru) {
    options.push({ id: "prepend-anima-artist", label: t('options.startArtist'), hint: t('options.startArtistHint'), checked: prependAnimaArtist, onChange: setPrependAnimaArtist })
    if (showDanbooruSpelling) {
      options.push({ id: "danbooru-spelling", label: t('options.danbooruSpelling'), hint: t('options.danbooruSpellingDesc'), checked: danbooruSpelling, onChange: setDanbooruSpelling })
    }
    if (_setFillMissingTags) {
      options.push({ id: "fill-missing-tags", label: t('options.fillMissingTags'), hint: t('options.fillMissingTagsDesc'), checked: fillMissingTags, onChange: setFillMissingTags })
    }
    if (_setExperimentalPromptRules) {
      options.push({ id: "experimental-prompt-rules", label: t('options.experimentalRules.label'), hint: t('options.experimentalRules.hint'), checked: experimentalPromptRules, onChange: setExperimentalPromptRules })
    }
  }

  const backgroundLabel = t(BACKGROUND_MODES.find((mode) => mode.value === backgroundMode)?.labelKey ?? 'options.background.keep')
  const weightsButton = globalWeightCount > 0
    ? isGlobalWeightsPaused
      ? { text: t('options.tagWeights.pausedText', { count: globalWeightCount }), label: t('options.tagWeights.pausedAria', { count: globalWeightCount }) }
      : { text: t('options.tagWeights.activeText', { count: globalWeightCount }), label: t('options.tagWeights.activeAria', { count: globalWeightCount }) }
    : { text: t('options.tagWeights.addText'), label: t('options.tagWeights.addAria') }

  return (
    <div className="flex flex-col gap-4" data-tour="generation-options">
      <div className="flex flex-col">
        <PromptFormatSetting onSettingChange={trackSetting} />
        {options.map((o) => (
          <div key={o.id} className="flex min-h-[56px] items-center justify-between gap-3 border-b border-border/50 py-2">
            <label htmlFor={`${o.id}-embedded`} className="flex min-w-0 cursor-pointer flex-col gap-0.5">
              <span className="text-sm text-foreground">{o.label}</span>
              <span className="text-xs text-muted-foreground">{o.hint}</span>
            </label>
            <Switch id={`${o.id}-embedded`} checked={o.checked} onCheckedChange={o.onChange} className="shrink-0" />
          </div>
        ))}
        {/* Tag weights apply whenever one exists: no switch, just their state on the button. */}
        <div className="flex min-h-[56px] items-center justify-between gap-3 py-2">
          <div className="flex min-w-0 flex-col gap-0.5">
            <span className="text-sm text-foreground">{t('options.tagWeights.label')}</span>
            <span className="text-xs text-muted-foreground">{t('options.tagWeights.hint')}</span>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setIsGlobalWeightsModalOpen(true)}
            className="relative h-8 shrink-0 px-2.5 text-xs pointer-coarse:after:absolute pointer-coarse:after:inset-x-0 pointer-coarse:after:-inset-y-1.5"
            aria-label={weightsButton.label}
          >
            {weightsButton.text}
          </Button>
        </div>
        <ComfyUISettingRow />
      </div>

      <div className="flex flex-col gap-2.5 border-t border-border/50 pt-3">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div className="flex min-w-0 flex-col gap-0.5">
            <label htmlFor="background-handling-select-embedded" className="cursor-pointer text-sm font-medium text-foreground">{t('options.background.titleEmbedded')}</label>
            <span id="background-options-desc-embedded" className="text-xs text-muted-foreground">{t('options.background.hintEmbedded')}</span>
          </div>
          <div className="w-full sm:w-auto sm:min-w-[160px]">
            <Select value={backgroundMode} onValueChange={(value) => setBackgroundMode(value as BackgroundMode)}>
              <SelectTrigger
                id="background-handling-select-embedded"
                aria-describedby="background-options-desc-embedded"
                className="h-8 bg-background text-xs"
              >
                <SelectValue>{backgroundLabel}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                {BACKGROUND_MODES.map((mode) => (
                  <SelectItem key={mode.value} value={mode.value}>{t(mode.labelKey)}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
        {renderBackgroundSubOptions("embedded")}
      </div>

      {_setOutfitMode && (
        <div className="flex flex-col gap-2.5 border-t border-border/50 pt-3">
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div className="flex min-w-0 flex-col gap-0.5">
              <label htmlFor="outfit-mode-select-embedded" className="cursor-pointer text-sm font-medium text-foreground">{t('options.outfit.title')}</label>
              <span id="outfit-mode-desc-embedded" className="text-xs text-muted-foreground">{t('options.outfit.hint')}</span>
            </div>
            <div className="w-full sm:w-auto sm:min-w-[160px]">
              <Select value={outfitMode} onValueChange={(value) => setOutfitMode(value as OutfitMode)}>
                <SelectTrigger
                  id="outfit-mode-select-embedded"
                  aria-describedby="outfit-mode-desc-embedded"
                  className="h-8 bg-background text-xs"
                >
                  <SelectValue>{t(OUTFIT_MODES.find((mode) => mode.value === outfitMode)?.labelKey ?? 'options.outfit.keep')}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {OUTFIT_MODES.map((mode) => (
                    <SelectItem key={mode.value} value={mode.value}>{t(mode.labelKey)}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          {renderOutfitTray("embedded")}
        </div>
      )}
    </div>
  )
})
