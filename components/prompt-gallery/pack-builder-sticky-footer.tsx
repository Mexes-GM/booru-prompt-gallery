import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Button } from "@/components/ui/button"
import { Dialog, DialogClose, DialogContent, DialogTitle } from "@/components/ui/dialog"
import { Label } from "@/components/ui/label"
import { Slider } from "@/components/ui/slider"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import {
    DropdownMenu,
    DropdownMenuCheckboxItem,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { BUILDER_SWITCH_TEXT } from "./pack/builder-switch"
import { Check, Package, Shuffle, Copy, CopyCheck, X, Dices, Pencil, Loader2, RefreshCw, AlertTriangle, Database, HelpCircle, ChevronDown, MoreHorizontal, LogOut, Eraser, Brain, Layers, Plus, UserRound, type LucideIcon } from "lucide-react"

import { BooruPost } from '@/lib/booru/types'
import { TagCategory } from '@/lib/tag-classifier'
import { MAX_PACK_PROMPTS, PACK_AXES, type PackPrompt, type AxisTagMode, type SlotGroup } from '@/lib/pack/pack-generator'
import { splitCommaSeparatedTags } from '@/lib/utils/tag-utils'
import { motion, AnimatePresence } from 'framer-motion'
import { useLowMotion } from '@/hooks/use-low-motion'
import { tCurrent, useI18n } from '@/lib/i18n/use-i18n'
import { useCopyFeedback } from '@/hooks/use-copy-feedback'
import { useNaturalPrompt, usePromptFormat } from '@/hooks/use-natural-prompt'
import { preloadNaturalPrompt } from '@/lib/prompt/natural-prompt-loader'
import type { NaturalPromptSource } from '@/lib/prompt/natural-format'
import { PROMPT_FORMATS, PROMPT_FORMAT_KEYS, isPromptFormat, type PromptFormat } from '@/lib/prompt/prompt-format'
import { toast } from '@/hooks/use-toast'
import { ToastAction } from '@/components/ui/toast'
import Image from 'next/image'
import { getPostThumbnailUrl } from "@/lib/proxy-url"
import { withResolutionPrefix } from '@/lib/pack/prompt-resolution'
import { userPreferences } from '@/lib/storage'
import { MAX_MIN_TOTAL_TAGS, type ClassicChipControls, type PackCategoryState, type PackSlotState, type SceneIdeaControls } from '@/hooks/use-pack-mode'
import type { PackRatingMode } from '@/hooks/use-pack-seed-search'
import { summarizePackSourceAnswers, type PackSourceAnswers } from './pack-source-modal'
import { PROVIDER_LABELS } from './provider-select'
import { PackVarietySelect } from './pack-variety-select'
import { PackCategoryList, PackStepper } from './pack-category-list'
import { TagAutocompleteTextarea } from './tag-autocomplete-textarea'
import { PackBuilderTour, findPackTourTargets, PACK_SOURCE_HINT_STORAGE_KEY, PACK_TOUR_OPEN_PARTS_EVENT, PACK_TOUR_STORAGE_KEY } from './pack-builder-tour'
import type { VarietyLevel, VarietySetting } from '@/lib/pack/variety-presets'
import type { CharacterLook } from '@/lib/pack/character-identity'
import type { ScenePackSettings } from '@/lib/pack/scene-pack'
import type { UsePackScenesResult } from '@/hooks/use-pack-scenes'
import { PackScenesPanel } from './pack-scenes-panel'
import { radioGroupKeyDown } from './radio-keys'
import { PackCharacterSearch } from './pack-character-search'
import { MAX_CAST, type CastRole } from '@/lib/pack/scene/cast'
import { usePackComfySend } from '@/hooks/use-pack-comfy-send'
import { once, packSendRow, usePackAddResolution, usePromptBody, warnTagsCopied, warnTagsSent } from './pack/pack-results'
import type { ComfySent } from './comfyui-send'
import { ComfySideJob, ComfySideJobPresence } from './comfyui-side-job'
import { SendGlyph } from './comfyui-motion'
import { ComfyQuickControls } from './comfyui-quick-controls'
import { SEND_TEXT, countText, sendAllAnnouncement, sendAllLabel, sendAllNote } from './pack/pack-text'

export interface PackBuilderStickyFooterProps {
    isOpen: boolean
    baseCard: BooruPost | null
    /** Pasted-prompt base; mutually exclusive with baseCard. */
    basePrompt: string
    /** Reopens the entry modal directly on the prompt-editing view. */
    onEditBasePrompt: () => void
    /** A base exists: the builder opens; until then the hint bar shows. */
    hasSetupAnswers: boolean
    /** Summarized on the header chip, which reopens the source modal. */
    sourceAnswers: PackSourceAnswers
    onOpenSource: () => void
    categoryStates: Record<TagCategory, PackCategoryState>
    onSetCategoryState: (category: TagCategory, state: PackCategoryState) => void
    slotStateOf: (slot: string) => PackSlotState
    onSetSlotState: (slot: string, state: PackSlotState) => void
    excludedBaseTags: Set<string>
    onToggleExcludedBaseTag: (tag: string) => void
    onRestoreExcludedBaseTags: (category?: TagCategory) => void
    axisSlotGroups: Partial<Record<TagCategory, SlotGroup[]>>
    axisSlotCounts: Partial<Record<TagCategory, Record<string, number>>>
    axisMaxPerPrompt: Partial<Record<TagCategory, number>>
    tagOverrides: Record<string, string>
    baseClassified: Record<TagCategory, string[]>
    lockedTags: string[]
    /** The base lists more than one character; the user picks the one to keep. */
    hasMultipleCharacters: boolean
    baseCharacters: string[]
    focusCharacter: string | null
    onSetFocusCharacter: (character: string | null) => void
    /** Multi-character base with no character picked yet: Generate waits for it. */
    needsCharacterChoice: boolean
    axisTagModes?: Partial<Record<TagCategory, AxisTagMode>>
    onSetAxisTagMode?: (category: TagCategory, mode: AxisTagMode) => void
    clothingFromLibrary?: boolean
    onSetClothingFromLibrary?: (on: boolean) => void
    libraryOutfitCount?: number | null
    onSetAllAxisTagModes?: (mode: AxisTagMode) => void
    axisValues: Partial<Record<TagCategory, string[]>>
    onAddAxisValue: (category: TagCategory, value: string) => void
    onRemoveAxisValue: (category: TagCategory, value: string) => void
    onReseedAxis: (category: TagCategory) => void
    axisMinCounts: Partial<Record<TagCategory, number>>
    onSetAxisMinCount: (category: TagCategory, count: number) => void
    customBaseText: string
    onCustomBaseTextChange: (text: string) => void
    varietyLevel: VarietySetting
    onVarietyLevelChange: (level: VarietyLevel) => void
    minTotalTags: number
    onMinTotalTagsChange: (count: number) => void
    minSetTags: Partial<Record<TagCategory, number>>
    onSetMinSetTags: (category: TagCategory, count: number) => void
    hiddenThinSets: Partial<Record<TagCategory, number>>
    estimatedTagsPerPrompt: number
    isSeeding?: boolean
    seedProgress?: { current: number; target: number } | null
    loadedPostCount: number
    /** The booru refused the last request or couldn't be reached. */
    postsFailed?: boolean
    onRetryPosts?: () => void
    /** Posts reused from earlier sessions for this source. */
    savedPostCount?: number
    onClearSavedPosts?: () => void
    canLoadMorePosts: boolean
    onLoadMorePosts: () => void
    promptCount: number
    setPromptCount: (count: number) => void
    onRegenerate: () => void
    /** Returns false if no candidate was found. */
    onRerollPrompt: (index: number) => boolean
    /** Drops the base (closing the builder, when there is no `onHide`). */
    onClearBase: () => void
    /** "Change base": offers another base while the pack stays as it is. Without it, the button drops the base. */
    onChangeBase?: () => void
    /** Puts the pack aside without losing it (closing the builder). Without it, closing drops the base. */
    onHide?: () => void
    /** The base is a character chosen by name, with no card. */
    baseFromCharacter?: boolean
    /** Where a card base's look comes from (Typical or This card), offered when the typical look is known. */
    baseLook?: CharacterLook
    onSetBaseLook?: (look: CharacterLook) => void
    typicalLookAvailable?: boolean
    onExit: () => void
    onOpenNewBuilder?: () => void
    prompts: PackPrompt[]
    naturalSourceOf: (prompt: PackPrompt) => NaturalPromptSource
    /** `text` is what goes on the clipboard, with the size prefix when that's on. Resolves to whether it worked. */
    onCopyPrompt: (prompt: PackPrompt, text: string, format: PromptFormat) => Promise<boolean>
    onCopyAll: (text: string, format: PromptFormat) => Promise<boolean>
    onResetLearning?: () => void
    /** Whole scenes of real posts, or the classic per-category mixer. */
    engine?: 'scenes' | 'classic'
    onSetEngine?: (engine: 'scenes' | 'classic') => void
    /** The scenes engine's prompts arrive through `prompts`. */
    scenes?: UsePackScenesResult
    sceneSettings?: ScenePackSettings
    onSceneSettingsChange?: (settings: ScenePackSettings) => void
    classicChips?: ClassicChipControls
    sceneIdeas?: SceneIdeaControls
    /** Scene ideas above it aren't offered. */
    contentRating?: PackRatingMode | null
    neverIncludeText?: string
    onNeverIncludeTextChange?: (text: string) => void
    /** Scenes engine, character base: the base character first. */
    cast?: readonly { character: string }[]
    onAddCastMember?: (character: string) => 'added' | 'duplicate' | 'full' | 'not-a-character-base'
    onRemoveCastMember?: (character: string) => void
    onSetCastRole?: (character: string, role: CastRole) => void
    /** The search for scenes with the cast's people, when the source doesn't ask for them. */
    compositionSearch?: string | null
    onUseCompositionSearch?: () => void
    /** The search the app set up for the cast's group, when that is the source. */
    castSourceQuery?: string | null
    /** The app switched the source to the cast's group search on its own. */
    castSourceAuto?: boolean
    children?: React.ReactNode
}

const ENGINE_OPTIONS = [
    { value: 'scenes', get label() { return tCurrent('pack.footer.engine.scenes') }, get hint() { return tCurrent('pack.footer.engine.scenesHint') } },
    { value: 'classic', get label() { return tCurrent('pack.footer.engine.classic') }, get hint() { return tCurrent('pack.footer.engine.classicHint') } },
] as const

/** Bare lowercase tag text of one prompt token. */
function bareTag(token: string): string {
    return token
        .trim()
        .replace(/^[([{<]+/, '')
        .replace(/[)\]}>]+$/, '')
        .replace(/:\s*-?\d+(\.\d+)?$/, '')
        .toLowerCase()
        .replace(/_/g, ' ')
        .trim()
}

/** Row actions show on hover/focus with a mouse, always (and at full size) on touch. */
const ROW_ACTION_CLASS = "h-8 w-8 pointer-coarse:h-11 pointer-coarse:w-11 flex-shrink-0 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 pointer-coarse:opacity-100 focus-visible:opacity-100"

/** In a natural-language format the row shows the prompt converted, tags until it's ready. */
const PromptRow = memo(({
    prompt,
    index,
    onCopy,
    onReroll,
    lockedSet,
    variedSet,
    showResolution,
    naturalSourceOf,
    format,
    fullDetail,
    tagOverrides,
    sceneMode = false,
    onSend,
    sendJob = null,
    sending = false,
    onDismissSend,
}: {
    prompt: PackPrompt
    index: number
    onSend?: (index: number) => void
    sendJob?: ComfySent | null
    sending?: boolean
    onDismissSend?: (index: number) => void
    /** `shown`: the converted text on screen, so the copy matches it. */
    onCopy: (prompt: PackPrompt, shown?: string) => Promise<boolean>
    onReroll: (index: number) => void
    lockedSet: ReadonlySet<string>
    variedSet: ReadonlySet<string>
    showResolution: boolean
    naturalSourceOf: (prompt: PackPrompt) => NaturalPromptSource
    format: PromptFormat
    fullDetail: boolean
    tagOverrides: Record<string, string>
    /** Scenes engine: everything but the identity is the scene, shown at normal weight. */
    sceneMode?: boolean
}) => {
    useI18n()
    const tokens = useMemo(() => prompt.prompt.split(',').map((t) => t.trim()).filter(Boolean), [prompt.prompt])
    const [isCopied, triggerCopyFeedback] = useCopyFeedback()
    const lowMotion = useLowMotion()
    const source = useMemo(() => naturalSourceOf(prompt), [naturalSourceOf, prompt])
    const natural = useNaturalPrompt({ enabled: true, format, fullDetail, source, overrides: tagOverrides })
    const naturalText = natural.prompt?.text

    const handleCopy = async () => {
        if (await onCopy(prompt, naturalText)) triggerCopyFeedback()
    }
    const sendRef = useRef<HTMLButtonElement>(null)
    const focusSend = useCallback(() => sendRef.current?.focus(), [])
    const dismissSend = useCallback(() => onDismissSend?.(index), [onDismissSend, index])

    return (
        <motion.div
            layout={!lowMotion}
            initial={lowMotion ? { opacity: 0 } : { opacity: 0, y: 8 }}
            animate={lowMotion ? { opacity: 1 } : { opacity: 1, y: 0 }}
            transition={lowMotion ? { duration: 0.15 } : { type: "spring", stiffness: 400, damping: 30 }}
            className="group flex items-start gap-2.5 rounded-lg border border-border/50 bg-background hover:border-border transition-colors p-2.5"
        >
            <div className="flex flex-col items-center gap-1 mt-0.5 min-w-[1.75rem]">
                <span className="text-xs font-mono font-bold text-muted-foreground bg-muted px-1.5 py-0.5 rounded w-full text-center">
                    {String(index + 1).padStart(2, '0')}
                </span>
                {natural.prompt ? (
                    <span className="text-xs text-faint-foreground tabular-nums" title={tCurrent("pack.footer.wordsTitle")}>{natural.prompt.words}</span>
                ) : (
                    <span className="text-xs text-faint-foreground tabular-nums" title={tCurrent("pack.footer.tagsTitle")}>{tokens.length}</span>
                )}
                {showResolution && prompt.width && prompt.height && (
                    <span
                        className="text-xs text-mode-pack-text tabular-nums whitespace-nowrap"
                        title={tCurrent(prompt.scene ? "pack.footer.sizeTitleScene" : "pack.footer.sizeTitlePose")}
                    >
                        {prompt.width}×{prompt.height}
                    </span>
                )}
            </div>
            {prompt.scene?.preview && (
                <div className="relative w-10 h-14 flex-shrink-0 rounded-md overflow-hidden bg-muted border" title={tCurrent("pack.footer.scenePostTitle", { id: prompt.scene.postId })}>
                    <Image
                        src={getPostThumbnailUrl(prompt.scene.preview)}
                        alt={tCurrent("pack.footer.scenePostAlt", { id: prompt.scene.postId })}
                        fill
                        sizes="40px"
                        className="object-cover"
                        unoptimized
                    />
                </div>
            )}
            <div className="flex-1 min-w-0">
            {naturalText ? (
                <p className="text-xs lg:text-[13px] leading-relaxed text-foreground break-words select-all">
                    {naturalText}
                </p>
            ) : (
            <p className={`text-xs lg:text-[13px] leading-relaxed font-mono break-words select-all ${natural.status === 'loading' ? 'opacity-60' : ''}`}>
                {tokens.map((token, i) => {
                    const bare = bareTag(token)
                    const tone = lockedSet.has(bare)
                        ? 'text-muted-foreground'
                        : variedSet.has(bare)
                            ? 'text-foreground font-semibold'
                            : sceneMode
                                ? 'text-foreground'
                                : 'text-faint-foreground'
                    return (
                        <span key={`${i}-${token}`}>
                            <span className={tone}>{token}</span>
                            {i < tokens.length - 1 && <span className="text-faint-foreground">, </span>}
                        </span>
                    )
                })}
            </p>
            )}
            </div>
            {onSend && (
                <ComfySideJobPresence show={sendJob !== null || sending} className="shrink-0">
                    <ComfySideJob
                        jobId={sendJob?.jobId ?? null}
                        api={sendJob?.api ?? null}
                        launching={sending}
                        onDismiss={dismissSend}
                        returnFocus={focusSend}
                        width={prompt.width}
                        height={prompt.height}
                        className="w-[4.5rem] sm:w-24"
                    />
                </ComfySideJobPresence>
            )}
            <div className="flex flex-col sm:flex-row pointer-coarse:flex-col gap-0.5">
                {onSend && (
                    <Button
                        ref={sendRef}
                        type="button"
                        variant="ghost"
                        size="icon"
                        onClick={() => onSend(index)}
                        className={`${ROW_ACTION_CLASS} text-muted-foreground hover:text-foreground hover:bg-muted ${sending || sendJob ? 'opacity-100' : ''}`}
                        aria-label={SEND_TEXT.row(index + 1)}
                        aria-busy={sending || undefined}
                        title={SEND_TEXT.rowTitle}
                    >
                        <SendGlyph sending={sending} className="w-3.5 h-3.5 [&_svg]:size-full!" />
                    </Button>
                )}
                <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    onClick={() => onReroll(index)}
                    className={`${ROW_ACTION_CLASS} text-muted-foreground hover:text-foreground hover:bg-muted`}
                    aria-label={tCurrent("pack.footer.rerollAria", { count: index + 1 })}
                    title={tCurrent("pack.footer.rerollTitle")}
                >
                    <Dices className="w-3.5 h-3.5" />
                </Button>
                <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    onClick={handleCopy}
                    className={`${ROW_ACTION_CLASS} transition-[color,background-color,opacity] ${isCopied ? 'opacity-100 text-success-text bg-success-soft' : 'text-muted-foreground hover:text-foreground hover:bg-muted'}`}
                    aria-label={tCurrent(
                        isCopied ? "pack.footer.copiedAria" : "pack.footer.copyAria",
                        { count: index + 1 },
                    )}
                >
                    {isCopied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                </Button>
            </div>
        </motion.div>
    )
})
PromptRow.displayName = "PromptRow"

const PackResultsList = memo(({
    prompts,
    naturalSourceOf,
    tagOverrides,
    onCopyPrompt,
    onCopyAll,
    onReroll,
    lockedSet,
    variedSet,
    isCollecting,
    minTotalTags,
    sceneMode = false,
    castSize = 1,
}: {
    prompts: PackPrompt[]
    naturalSourceOf: (prompt: PackPrompt) => NaturalPromptSource
    tagOverrides: Record<string, string>
    onCopyPrompt: (prompt: PackPrompt, text: string, format: PromptFormat) => Promise<boolean>
    onCopyAll: (text: string, format: PromptFormat) => Promise<boolean>
    onReroll: (index: number) => void
    lockedSet: ReadonlySet<string>
    variedSet: ReadonlySet<string>
    isCollecting: boolean
    minTotalTags: number
    sceneMode?: boolean
    /** With two or more characters, the tags format gets a note. */
    castSize?: number
}) => {
    useI18n()
    const { format, fullDetail, setFormat } = usePromptFormat()
    const shortCount = minTotalTags > 0
        ? prompts.filter((p) => p.prompt.split(',').filter((t) => t.trim()).length < minTotalTags).length
        : 0
    const [isAllCopied, triggerCopyAllFeedback] = useCopyFeedback()
    const [addResolution, changeAddResolution] = usePackAddResolution()
    const bodyOf = usePromptBody(format, fullDetail, naturalSourceOf, tagOverrides)
    const textOf = useCallback(
        (p: PackPrompt, body: string) => (addResolution ? withResolutionPrefix(body, p) : body),
        [addResolution]
    )
    const handleCopyPrompt = useCallback(async (p: PackPrompt, shown?: string) => {
        const body = await bodyOf(p, shown)
        if (body.failed) warnTagsCopied()
        return onCopyPrompt(p, textOf(p, body.text), body.failed ? 'tags' : format)
    }, [bodyOf, onCopyPrompt, textOf, format])

    const handleCopyAll = async () => {
        if (prompts.length === 0) return
        const bodies = await Promise.all(prompts.map((p) => bodyOf(p)))
        const failed = bodies.some((b) => b.failed)
        if (failed) warnTagsCopied()
        const text = prompts.map((p, i) => textOf(p, bodies[i].text)).join('\n')
        if (await onCopyAll(text, failed ? 'tags' : format)) triggerCopyAllFeedback()
    }

    const comfy = usePackComfySend()
    const { sendOne, sendAll: sendRows, dismiss: dismissSend } = comfy
    const handleSend = (index: number) => {
        const p = prompts[index]
        if (p) sendOne(packSendRow(index, p, () => bodyOf(p), warnTagsSent, () => void handleCopyPrompt(p)))
    }
    const handleSendAll = () => {
        const warn = once(warnTagsSent)
        const copyInstead = () => void handleCopyAll()
        void sendRows(prompts.map((p, i) => packSendRow(i, p, () => bodyOf(p), warn, copyInstead)))
    }
    const sendBusy = comfy.all.kind === 'sending'
    const allSent = comfy.all.kind === 'ended' && comfy.all.sent === comfy.all.total
    const sendStopped = comfy.all.kind === 'ended' && comfy.all.sent < comfy.all.total
    const sendNote = sendAllNote(comfy.all)

    return (
        <div id="pack-results-section" className="flex flex-col gap-3 lg:min-h-0 lg:flex-1">
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-border/40 flex-shrink-0 max-lg:sticky max-lg:top-0 max-lg:z-10 max-lg:bg-background max-lg:pt-1">
                <div className="flex items-center gap-x-2 gap-y-1 flex-wrap min-w-0">
                    <h3 className="text-sm font-semibold text-foreground">{tCurrent("pack.footer.promptsLabel")}</h3>
                    {/* The app-wide prompt format. */}
                    <Select
                        value={format}
                        onValueChange={(value) => { if (isPromptFormat(value)) setFormat(value) }}
                        onOpenChange={(open) => { if (open) preloadNaturalPrompt() }}
                    >
                        <SelectTrigger aria-label={tCurrent("promptFormat.title")} className="h-8 pointer-coarse:h-11 w-auto min-w-[6.5rem] gap-1.5 bg-background px-2.5 text-xs">
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            {PROMPT_FORMATS.map((option) => (
                                <SelectItem key={option} value={option} className="text-xs">{tCurrent(PROMPT_FORMAT_KEYS[option].label)}</SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                    {prompts.length > 0 && (
                        <>
                            <span className="text-xs font-semibold bg-muted text-foreground px-2 py-0.5 rounded-full tabular-nums">
                                {prompts.length}
                            </span>
                            {format === 'tags' && !sceneMode && (
                                <span className="text-xs text-muted-foreground">
                                    <span className="font-semibold text-foreground">{tCurrent("pack.footer.boldLegend")}</span>{" "}
                                    {tCurrent("pack.footer.variedLegend")}
                                </span>
                            )}
                        </>
                    )}
                </div>
                {prompts.length > 0 && (
                    <div className="flex flex-shrink-0 items-center gap-1.5">
                    {comfy.enabled && (
                        <>
                            <ComfyQuickControls className="h-9 pointer-coarse:h-11" />
                            <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                onClick={sendBusy ? undefined : handleSendAll}
                                aria-disabled={sendBusy || undefined}
                                aria-busy={sendBusy || undefined}
                                aria-label={comfy.all.kind === 'idle' ? SEND_TEXT.allLabel : undefined}
                                className={`h-9 pointer-coarse:h-11 text-xs tabular-nums ${sendBusy ? 'cursor-progress' : ''} ${allSent ? 'text-success-text' : ''} ${sendStopped ? 'text-warning-text' : ''}`}
                            >
                                {allSent ? <Check className="w-3.5 h-3.5 mr-1.5" /> : sendStopped ? <AlertTriangle className="w-3.5 h-3.5 mr-1.5" /> : <SendGlyph sending={sendBusy} className="w-3.5 h-3.5 mr-1.5 [&_svg]:size-full!" />}
                                {sendAllLabel(comfy.all)}
                            </Button>
                            <span className="sr-only" role="status" aria-live="polite">{sendAllAnnouncement(comfy.all)}</span>
                        </>
                    )}
                    <div className="inline-flex flex-shrink-0 rounded-md shadow-xs" data-pack-tour="copy-all">
                        <Button
                            type="button"
                            size="sm"
                            onClick={handleCopyAll}
                            className={`h-9 pointer-coarse:h-11 rounded-r-none text-xs transition-colors ${isAllCopied ? 'bg-success hover:bg-success/90 text-success-foreground' : 'bg-mode-pack hover:bg-mode-pack/90 text-mode-pack-foreground'}`}
                        >
                            {isAllCopied ? <CopyCheck className="w-3.5 h-3.5 mr-1.5" /> : <Copy className="w-3.5 h-3.5 mr-1.5" />}
                            {isAllCopied
                                ? tCurrent("pack.footer.copiedAll")
                                : addResolution
                                    ? tCurrent("pack.footer.copyAllWithSize")
                                    : tCurrent("pack.footer.copyAll")}
                        </Button>
                        <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                                <Button
                                    type="button"
                                    size="sm"
                                    aria-label={tCurrent("pack.footer.copyOptions")}
                                    className="h-9 w-8 pointer-coarse:h-11 pointer-coarse:w-11 px-0 rounded-l-none border-l border-mode-pack-foreground/25 bg-mode-pack hover:bg-mode-pack/90 text-mode-pack-foreground"
                                >
                                    <ChevronDown className="w-3.5 h-3.5" />
                                </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end" className="w-72">
                                <DropdownMenuCheckboxItem
                                    checked={addResolution}
                                    onCheckedChange={(v) => changeAddResolution(v === true)}
                                    onSelect={(e) => e.preventDefault()}
                                    className="items-start"
                                >
                                    <span className="flex flex-col gap-0.5">
                                        <span>{tCurrent("pack.footer.addSize")}</span>
                                        <span className="text-xs text-muted-foreground">
                                            {sceneMode
                                                ? tCurrent("pack.footer.addSizeScene")
                                                : tCurrent("pack.footer.addSizePose")}
                                        </span>
                                    </span>
                                </DropdownMenuCheckboxItem>
                            </DropdownMenuContent>
                        </DropdownMenu>
                    </div>
                    </div>
                )}
            </div>

            {sendNote && (
                <p className="flex items-start gap-1.5 text-xs text-warning-text flex-shrink-0">
                    <AlertTriangle className="w-3.5 h-3.5 flex-shrink-0 mt-px" />
                    {sendNote}
                </p>
            )}

            {castSize >= 2 && format === 'tags' && prompts.length > 0 && (
                <p className="text-xs text-muted-foreground flex-shrink-0">
                    {tCurrent("pack.footer.castWarning")}
                </p>
            )}

            {shortCount > 0 && (
                <p className="flex items-start gap-1.5 text-xs text-warning-text flex-shrink-0">
                    <AlertTriangle className="w-3.5 h-3.5 flex-shrink-0 mt-px" />
                    {tCurrent("pack.footer.shortSummary", {
                        short: shortCount,
                        total: prompts.length,
                        minimum: minTotalTags,
                    })}{" "}
                    {tCurrent("pack.footer.shortAdvice")}
                </p>
            )}

            {prompts.length === 0 ? (
                <div className="flex flex-col items-center justify-center gap-2 py-10 lg:flex-1 text-center rounded-lg border border-dashed border-border/60">
                    {isCollecting ? (
                        <>
                            <Loader2 className="w-6 h-6 text-faint-foreground animate-spin" />
                            <p className="text-xs text-muted-foreground max-w-xs">
                                {sceneMode
                                    ? tCurrent("pack.footer.collectingScene")
                                    : tCurrent("pack.footer.collectingClassic")}
                            </p>
                        </>
                    ) : (
                        <>
                            <Shuffle className="w-6 h-6 text-muted-foreground/40" />
                            <p className="text-xs text-muted-foreground max-w-xs">
                                {sceneMode
                                    ? tCurrent("pack.footer.emptyScene")
                                    : tCurrent("pack.footer.emptyClassic")}
                                {tCurrent("pack.footer.emptyThen")}
                                <span className="font-semibold text-foreground">{tCurrent("pack.footer.generate")}</span>
                                {tCurrent("pack.footer.emptyAfter")}
                            </p>
                        </>
                    )}
                </div>
            ) : (
                // One scroll area per screen: the column on lg+, the whole Prompts tab below.
                <div className="flex flex-col gap-2 lg:flex-1 lg:min-h-0 lg:overflow-y-auto lg:pr-1">
                    {/* No exit animation: a replaced row goes at once. An exit waits for frames, and
                        in a tab that isn't painted the old row stayed next to its replacement. */}
                    {prompts.map((p, i) => (
                        <PromptRow
                            key={`${i}-${p.prompt}`}
                            prompt={p}
                            index={i}
                            onCopy={handleCopyPrompt}
                            onReroll={onReroll}
                            lockedSet={lockedSet}
                            variedSet={variedSet}
                            showResolution={addResolution}
                            naturalSourceOf={naturalSourceOf}
                            format={format}
                            fullDetail={fullDetail}
                            tagOverrides={tagOverrides}
                            sceneMode={sceneMode}
                            onSend={comfy.enabled ? handleSend : undefined}
                            sendJob={comfy.enabled ? comfy.jobOf(i, p.prompt) : null}
                            sending={comfy.enabled && comfy.sending.has(i)}
                            onDismissSend={dismissSend}
                        />
                    ))}
                </div>
            )}
        </div>
    )
})
PackResultsList.displayName = "PackResultsList"

const TAGS_FIELD_CLASS = "text-xs font-mono min-h-[2.25rem] h-9 max-h-24 resize-y py-2"

function AddLink({ start = false, onClick, children }: { start?: boolean; onClick: () => void; children: React.ReactNode }) {
    return (
        <button
            type="button"
            onClick={onClick}
            className={`${start ? 'self-start ' : ''}inline-flex items-center gap-1 min-h-7 pointer-coarse:min-h-11 text-xs text-muted-foreground hover:text-foreground`}
        >
            <Plus className="w-3.5 h-3.5" />
            {children}
        </button>
    )
}

/** A menu item with a second line under its label. */
function HintItem({ icon: Icon, hint, onSelect, disabled, children }: { icon: LucideIcon; hint: string; onSelect: () => void; disabled?: boolean; children: React.ReactNode }) {
    return (
        <DropdownMenuItem onSelect={onSelect} disabled={disabled} className="gap-2">
            <Icon className="w-4 h-4 text-muted-foreground" />
            <span className="flex flex-col">
                {children}
                <span className="text-xs text-muted-foreground">{hint}</span>
            </span>
        </DropdownMenuItem>
    )
}

/** Where variations come from (opens the source modal) and how many posts are in. */
function CollectionStatus({
    sourceAnswers,
    onOpenSource,
    isCollecting,
    seedProgress,
    loadedPostCount,
    postsFailed = false,
    onRetryPosts,
    savedPostCount,
    poolSize,
    poolUnit = 'tags',
    showSourceHint,
    onDismissSourceHint,
}: {
    sourceAnswers: PackSourceAnswers
    onOpenSource: () => void
    /** One-time callout under the chip. */
    showSourceHint: boolean
    onDismissSourceHint: () => void
    isCollecting: boolean
    seedProgress: { current: number; target: number } | null
    loadedPostCount: number
    postsFailed?: boolean
    onRetryPosts?: () => void
    savedPostCount: number
    poolSize: number
    /** What poolSize counts: varied tags (classic) or usable scenes. */
    poolUnit?: 'tags' | 'scenes'
}) {
    useI18n()
    const noPosts = !isCollecting && loadedPostCount === 0
    return (
        <div className="flex items-center gap-2 min-w-0">
            <div className="relative min-w-0 flex">
                <Tooltip>
                    <TooltipTrigger asChild>
                        <button
                            type="button"
                            onClick={onOpenSource}
                            data-pack-tour="source"
                            className="h-8 pointer-coarse:h-11 min-w-0 px-2.5 rounded-lg border border-border/60 bg-muted/40 hover:bg-muted text-xs font-medium text-foreground/90 transition-colors inline-flex items-center gap-1.5 max-w-[18rem]"
                        >
                            <Database className="w-3.5 h-3.5 text-muted-foreground flex-shrink-0" />
                            <span className="truncate">{summarizePackSourceAnswers(sourceAnswers)}</span>
                            {sourceAnswers.searchTags.trim() && (
                                <span className="hidden sm:inline truncate text-muted-foreground font-mono">· {sourceAnswers.searchTags}</span>
                            )}
                            <ChevronDown className="w-3 h-3 text-muted-foreground flex-shrink-0" />
                        </button>
                    </TooltipTrigger>
                    <TooltipContent>{tCurrent(poolUnit === 'scenes' ? 'pack.footer.sourceHintScene' : 'pack.footer.sourceHintTags')}</TooltipContent>
                </Tooltip>
                {showSourceHint && (
                    <div
                        role="note"
                        aria-labelledby="pack-source-hint-title"
                        className="absolute left-0 top-full mt-2 z-30 w-72 max-w-[calc(100vw-1.5rem)] rounded-xl border border-mode-pack-border bg-popover text-popover-foreground shadow-lg p-3"
                    >
                        <span aria-hidden className="absolute -top-1.5 left-5 h-3 w-3 rotate-45 border-l border-t border-mode-pack-border bg-popover" />
                        <p id="pack-source-hint-title" className="text-sm font-semibold">{tCurrent("pack.footer.sourceCalloutTitle")}</p>
                        <p className="mt-1 text-xs text-muted-foreground">
                            {tCurrent("pack.footer.sourceCalloutBody")}
                        </p>
                        <div className="mt-2.5 flex justify-end">
                            <Button type="button" size="sm" variant="outline" onClick={onDismissSourceHint} className="h-8 pointer-coarse:h-11 px-3 text-xs">
                                {tCurrent("pack.footer.gotIt")}
                            </Button>
                        </div>
                    </div>
                )}
            </div>

            <div className="inline-flex items-center gap-1.5 min-w-0 text-xs tabular-nums whitespace-nowrap" aria-live="polite">
                {postsFailed && !isCollecting ? (
                    <>
                        <AlertTriangle className="w-3.5 h-3.5 text-warning-text flex-shrink-0" />
                        <span className="text-warning-text truncate">
                            {tCurrent("pack.footer.postsLoadFailed", {
                                provider: PROVIDER_LABELS[sourceAnswers.booruProvider],
                            })}
                        </span>
                        {onRetryPosts && (
                            <button
                                type="button"
                                onClick={onRetryPosts}
                                className="inline-flex items-center gap-1 min-h-7 pointer-coarse:min-h-11 px-1.5 rounded-md font-medium text-foreground hover:bg-muted"
                            >
                                <RefreshCw className="w-3 h-3" aria-hidden />
                                {tCurrent("pack.footer.tryAgain")}
                            </button>
                        )}
                    </>
                ) : isCollecting ? (
                    <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-mode-pack-text flex-shrink-0" />
                        <span className="font-medium text-foreground truncate">
                            {tCurrent(savedPostCount > 0 ? "pack.footer.addingPosts" : "pack.footer.collecting")}
                            {seedProgress ? ` ${seedProgress.current}/${seedProgress.target}` : '…'}
                        </span>
                    </>
                ) : noPosts ? (
                    <>
                        <AlertTriangle className="w-3.5 h-3.5 text-warning-text flex-shrink-0" />
                        <span className="text-warning-text truncate">{tCurrent("pack.footer.noPosts")}</span>
                    </>
                ) : (
                    <>
                        <span className="w-2 h-2 rounded-full bg-success flex-shrink-0" aria-hidden />
                        <span className="font-medium text-foreground">{tCurrent("pack.footer.postsCount", { posts: loadedPostCount })}</span>
                        <span className="hidden sm:inline text-muted-foreground">· {tCurrent("pack.footer.poolCount", {
                            count: poolSize,
                            unit: countText(poolSize, poolUnit === 'scenes' ? 'scene' : 'tag'),
                        })}</span>
                    </>
                )}
            </div>
        </div>
    )
}

const PackBuilderStickyFooterComponent = (props: PackBuilderStickyFooterProps) => {
    const {
        isOpen,
        baseCard,
        basePrompt,
        onEditBasePrompt,
        hasSetupAnswers,
        sourceAnswers,
        onOpenSource,
        categoryStates,
        excludedBaseTags,
        onToggleExcludedBaseTag,
        tagOverrides,
        baseClassified,
        lockedTags,
        hasMultipleCharacters,
        baseCharacters,
        focusCharacter,
        onSetFocusCharacter,
        needsCharacterChoice,
        onSetAllAxisTagModes,
        axisValues,
        customBaseText,
        onCustomBaseTextChange,
        varietyLevel,
        onVarietyLevelChange,
        minTotalTags,
        onMinTotalTagsChange,
        estimatedTagsPerPrompt,
        isSeeding = false,
        seedProgress = null,
        loadedPostCount,
        postsFailed = false,
        onRetryPosts,
        savedPostCount = 0,
        onClearSavedPosts,
        canLoadMorePosts,
        onLoadMorePosts,
        promptCount,
        setPromptCount,
        onRegenerate,
        onRerollPrompt,
        onClearBase,
        onChangeBase,
        onHide,
        baseFromCharacter = false,
        baseLook = 'typical',
        onSetBaseLook,
        typicalLookAvailable = false,
        onExit,
        onOpenNewBuilder,
        prompts,
        naturalSourceOf,
        onCopyPrompt,
        onCopyAll,
        onResetLearning,
        engine = 'classic',
        onSetEngine,
        scenes,
        sceneSettings,
        onSceneSettingsChange,
        neverIncludeText = '',
        classicChips,
        sceneIdeas,
        contentRating = null,
        onNeverIncludeTextChange,
        cast,
        onAddCastMember,
        onRemoveCastMember,
        onSetCastRole,
        compositionSearch = null,
        onUseCompositionSearch,
        castSourceQuery = null,
        castSourceAuto = false,
        children,
    } = props
    useI18n()
    const sceneMode = engine === 'scenes' && !!scenes && !!sceneSettings && !!onSceneSettingsChange

    const lowMotion = useLowMotion()

    // Below lg the builder is two tabs (setup / prompts) sharing one scroll area.
    const [mobileTab, setMobileTab] = useState<'setup' | 'prompts'>('setup')
    const scrollRef = useRef<HTMLDivElement>(null)
    const showTab = useCallback((tab: 'setup' | 'prompts') => {
        setMobileTab(tab)
        scrollRef.current?.scrollTo({ top: 0 })
    }, [])
    // A new base starts over on Setup.
    const baseKey = baseCard ? `card:${baseCard.id}` : `prompt:${basePrompt}`
    const [prevBaseKey, setPrevBaseKey] = useState(baseKey)
    if (baseKey !== prevBaseKey) {
        setPrevBaseKey(baseKey)
        setMobileTab('setup')
    }

    // Generate gives no visible feedback on its own: confirm on the button and bring the results into view.
    const [justGenerated, setJustGenerated] = useState(false)
    const handleGenerateClick = useCallback(() => {
        onRegenerate()
        // Scenes generate in the background and show their own busy state instead.
        if (!sceneMode) {
            setJustGenerated(true)
            setTimeout(() => setJustGenerated(false), 1200)
        }
        showTab('prompts')
        document.getElementById('pack-results-section')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
    }, [onRegenerate, showTab, sceneMode])
    const isGenerating = sceneMode && !!scenes?.isGenerating

    const castSize = sceneMode ? scenes?.castSize ?? 1 : 1
    const showCast = sceneMode && baseFromCharacter && !!cast && !!onAddCastMember
    const [addingCharacter, setAddingCharacter] = useState(false)
    const [castMessage, setCastMessage] = useState<string | null>(null)
    const [castSearchOpen, setCastSearchOpen] = useState(false)
    const handlePickCastMember = useCallback((character: string) => {
        if (!onAddCastMember) return
        const result = onAddCastMember(character)
        if (result === 'added') {
            setAddingCharacter(false)
            setCastMessage(null)
        } else if (result === 'duplicate') {
            setCastMessage(tCurrent("pack.footer.duplicateCharacter", { name: character }))
        } else if (result === 'full') {
            setCastMessage(tCurrent("pack.brief.maxChars", { max: MAX_CAST }))
        }
    }, [onAddCastMember])
    const handleSetCastRole = useCallback((character: string, role: CastRole) => onSetCastRole?.(character, role), [onSetCastRole])

    const handleReroll = useCallback((index: number) => {
        const ok = onRerollPrompt(index)
        if (!ok) {
            toast({
                title: tCurrent(sceneMode ? "pack.footer.toastNoScenesTitle" : "pack.footer.toastNoVariationsTitle"),
                description: sceneMode
                    ? tCurrent("pack.footer.toastNoScenesBody")
                    : tCurrent("pack.footer.toastNoVariationsBody"),
                action: (
                    <ToastAction altText={tCurrent("pack.footer.collectMore")} onClick={onLoadMorePosts}>
                        {tCurrent("pack.footer.collectMoreAction")}
                    </ToastAction>
                ),
            })
        }
    }, [onRerollPrompt, onLoadMorePosts, sceneMode])

    // The slider's value while dragging: onValueChange fires every frame and setPromptCount would
    // recompute the pack each time, so it commits only on release.
    const [livePromptCount, setLivePromptCount] = useState(promptCount)
    const [prevPromptCount, setPrevPromptCount] = useState(promptCount)
    if (promptCount !== prevPromptCount) {
        setPrevPromptCount(promptCount)
        setLivePromptCount(promptCount)
    }

    // "Always add" and "Never include" stay tucked behind a link until they're used.
    const [alwaysAddOpen, setAlwaysAddOpen] = useState(false)
    const showAlwaysAdd = alwaysAddOpen || customBaseText.trim() !== ''
    const [neverOpen, setNeverOpen] = useState(false)
    const showNever = neverOpen || neverIncludeText.trim() !== ''

    const baseThumb = baseCard ? getPostThumbnailUrl(baseCard.preview_file_url || baseCard.file_url) : null

    const lockedSet = useMemo(() => new Set(lockedTags.map(bareTag)), [lockedTags])
    const variedSet = useMemo(() => {
        const set = new Set<string>()
        PACK_AXES.forEach((cat) => {
            axisValues[cat]?.forEach((value) => {
                const parts = value.includes(',') ? splitCommaSeparatedTags(value) : [value]
                parts.forEach((tag) => set.add(bareTag(tag)))
            })
        })
        return set
    }, [axisValues])

    const poolSize = useMemo(
        () => PACK_AXES.reduce((sum, cat) => sum + (categoryStates[cat] === 'vary' ? axisValues[cat]?.length ?? 0 : 0), 0),
        [axisValues, categoryStates]
    )

    // Still connecting counts as collecting; a failed request doesn't (the header offers a retry).
    const isCollecting = !postsFailed && (isSeeding || (loadedPostCount === 0 && canLoadMorePosts))
    const progress = seedProgress ? Math.min(1, seedProgress.current / Math.max(1, seedProgress.target)) : null
    const nothingVaries = PACK_AXES.every((cat) => categoryStates[cat] !== 'vary')
    const noScenes = sceneMode && !!scenes?.pool && scenes.pool.scenes.length === 0
    const allSituationsOff = sceneMode && !!scenes?.pool && scenes.pool.scenes.length > 0 && scenes.enabledScenes === 0
    const missingRole = sceneMode ? scenes?.missingRoles[0] ?? null : null
    const generateBlocked = sceneMode
        ? needsCharacterChoice || !!missingRole || !scenes?.pool || noScenes || allSituationsOff
        : nothingVaries || needsCharacterChoice
    const poolsTooSmall = minTotalTags > 0 && estimatedTagsPerPrompt < minTotalTags

    // The tour starts the first time the builder opens; null = not running. Classic's anchor row
    // opens first so the steps about its parts and pool have something to point at.
    const contentRef = useRef<HTMLDivElement>(null)
    const [tourTargets, setTourTargets] = useState<string[] | null>(null)
    const tourMethod = sceneMode ? 'scenes' : 'classic'
    const startTour = useCallback(() => {
        if (tourMethod === 'classic') window.dispatchEvent(new Event(PACK_TOUR_OPEN_PARTS_EVENT))
        requestAnimationFrame(() => setTourTargets(findPackTourTargets(contentRef.current, tourMethod)))
    }, [tourMethod])
    const builderOpen = isOpen && hasSetupAnswers

    // One-time hint on the source chip for people who finished the tour before it covered it.
    const [showSourceHint, setShowSourceHint] = useState(false)
    if (!builderOpen && showSourceHint) setShowSourceHint(false)

    useEffect(() => {
        if (!builderOpen) return
        let tourDone: boolean
        let hintSeen: boolean
        try {
            tourDone = localStorage.getItem(PACK_TOUR_STORAGE_KEY) === '1'
            hintSeen = localStorage.getItem(PACK_SOURCE_HINT_STORAGE_KEY) === '1'
        } catch {
            // Storage blocked: neither could be remembered, so show neither.
            return
        }
        if (!tourDone) {
            // The tour covers the source chip. Wait for the first pools so every target exists.
            const timer = setTimeout(() => {
                try {
                    localStorage.setItem(PACK_TOUR_STORAGE_KEY, '1')
                    localStorage.setItem(PACK_SOURCE_HINT_STORAGE_KEY, '1')
                } catch {}
                startTour()
            }, 900)
            return () => clearTimeout(timer)
        }
        if (hintSeen) return
        // Marked as seen the moment it shows, like the release dialog.
        const timer = setTimeout(() => {
            try {
                localStorage.setItem(PACK_SOURCE_HINT_STORAGE_KEY, '1')
            } catch {}
            setShowSourceHint(true)
        }, 600)
        return () => clearTimeout(timer)
    }, [builderOpen, startTour])

    const dismissSourceHint = useCallback(() => setShowSourceHint(false), [])
    const handleOpenSource = useCallback(() => {
        setShowSourceHint(false)
        onOpenSource()
    }, [onOpenSource])

    // Closing puts the pack aside, whole; without `onHide` it drops the base.
    const handleDialogOpenChange = useCallback((open: boolean) => {
        if (open) return
        if (onHide) onHide()
        else onClearBase()
    }, [onHide, onClearBase])

    const headerButtonClass = "h-9 w-9 pointer-coarse:h-11 pointer-coarse:w-11 flex-shrink-0 text-muted-foreground hover:text-foreground"

    return (
        <>
            <AnimatePresence>
                {isOpen && !hasSetupAnswers && (
                    <motion.div
                        key="pack-hint"
                        initial={lowMotion ? { opacity: 0 } : { y: 80, opacity: 0 }}
                        animate={lowMotion ? { opacity: 1 } : { y: 0, opacity: 1 }}
                        exit={lowMotion ? { opacity: 0 } : { y: 80, opacity: 0 }}
                        transition={lowMotion ? { duration: 0.15 } : { type: "spring", stiffness: 220, damping: 26 }}
                        className="fixed bottom-6 left-0 right-0 mx-auto z-50 w-[95%] max-w-lg rounded-2xl border shadow-2xl bg-background/95 backdrop-blur-xl p-4 flex items-center gap-3"
                    >
                        <div className="flex items-center gap-2.5 min-w-0 flex-1">
                            <Package className="w-5 h-5 text-mode-pack-text flex-shrink-0" />
                            <p className="text-sm text-muted-foreground min-w-0">
                                {tCurrent("pack.footer.pickCard")}
                                <span className="font-medium text-foreground">{tCurrent("pack.footer.useAsBase")}</span>
                                {tCurrent("pack.footer.pickCardAfter")}
                            </p>
                        </div>
                        {onOpenNewBuilder && (
                            <Button variant="ghost" size="sm" onClick={onOpenNewBuilder} className="h-9 pointer-coarse:h-11 flex-shrink-0 text-xs text-muted-foreground hover:text-foreground">
                                {BUILDER_SWITCH_TEXT.toNewLabel}
                            </Button>
                        )}
                        <Button variant="ghost" size="icon" onClick={onExit} className="h-9 w-9 pointer-coarse:h-11 pointer-coarse:w-11 rounded-full hover:bg-muted flex-shrink-0" aria-label={tCurrent("pack.footer.exit")}>
                            <X className="w-4 h-4" />
                        </Button>
                    </motion.div>
                )}
            </AnimatePresence>

            <Dialog open={isOpen && hasSetupAnswers} onOpenChange={handleDialogOpenChange}>
                <DialogContent
                    ref={contentRef}
                    showCloseButton={false}
                    // Escape inside an open list or menu closes only that.
                    onEscapeKeyDown={(e) => {
                        const target = e.target instanceof Element ? e.target : null
                        if (castSearchOpen || target?.closest('[role="listbox"], [role="menu"], [data-radix-popper-content-wrapper]')) e.preventDefault()
                    }}
                    // Focus the builder itself: the source chip's tooltip would pop open on every visit.
                    onOpenAutoFocus={(e) => {
                        e.preventDefault()
                        contentRef.current?.focus()
                    }}
                    className="w-screen h-dvh max-w-none sm:w-[calc(100vw-2rem)] sm:h-[calc(100dvh-2rem)] sm:max-w-[1680px] sm:rounded-2xl p-0 gap-0 flex flex-col overflow-hidden"
                >
                    <DialogTitle className="sr-only">{tCurrent("pack.footer.builder")}</DialogTitle>

                    <div className="relative flex items-center gap-2 sm:gap-3 px-3 py-2 sm:px-5 border-b border-border/60 flex-shrink-0 bg-background">
                        <div className="flex items-center gap-2 flex-shrink-0">
                            <Package className="w-5 h-5 text-mode-pack-text" aria-hidden />
                            <span className="hidden sm:inline font-semibold text-base leading-tight text-foreground">{tCurrent("pack.footer.builder")}</span>
                        </div>
                        <span className="hidden sm:block h-5 w-px bg-border flex-shrink-0" aria-hidden />
                        <div className="flex-1 min-w-0">
                            <CollectionStatus
                                sourceAnswers={sourceAnswers}
                                onOpenSource={handleOpenSource}
                                showSourceHint={showSourceHint && !tourTargets}
                                onDismissSourceHint={dismissSourceHint}
                                isCollecting={isCollecting}
                                seedProgress={seedProgress}
                                loadedPostCount={loadedPostCount}
                                postsFailed={postsFailed}
                                onRetryPosts={onRetryPosts}
                                savedPostCount={savedPostCount}
                                poolSize={sceneMode ? scenes?.pool?.scenes.length ?? 0 : poolSize}
                                poolUnit={sceneMode ? 'scenes' : 'tags'}
                            />
                        </div>

                        <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                                <Button variant="ghost" size="icon" className={headerButtonClass} aria-label={tCurrent("pack.footer.options")}>
                                    <MoreHorizontal className="w-4 h-4" />
                                </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end" className="w-60">
                                <DropdownMenuItem onSelect={onLoadMorePosts} disabled={isCollecting || !canLoadMorePosts} className="gap-2">
                                    <RefreshCw className="w-4 h-4 text-muted-foreground" />
                                    {tCurrent("pack.footer.collectMore")}
                                </DropdownMenuItem>
                                {onSetAllAxisTagModes && !sceneMode && (
                                    <>
                                        <DropdownMenuSeparator />
                                        <DropdownMenuLabel className="text-xs font-medium text-muted-foreground">{tCurrent("pack.footer.allPools")}</DropdownMenuLabel>
                                        <DropdownMenuItem onSelect={() => onSetAllAxisTagModes('individual')} className="gap-2">
                                            <Shuffle className="w-4 h-4 text-muted-foreground" />
                                            {tCurrent("pack.footer.looseTags")}
                                        </DropdownMenuItem>
                                        <DropdownMenuItem onSelect={() => onSetAllAxisTagModes('bundle')} className="gap-2">
                                            <Layers className="w-4 h-4 text-muted-foreground" />
                                            {tCurrent("pack.footer.fullSets")}
                                        </DropdownMenuItem>
                                    </>
                                )}
                                <DropdownMenuSeparator />
                                <DropdownMenuItem onSelect={startTour} className="gap-2">
                                    <HelpCircle className="w-4 h-4 text-muted-foreground" />
                                    {tCurrent("pack.footer.howItWorks")}
                                </DropdownMenuItem>
                                {(onResetLearning || (savedPostCount > 0 && onClearSavedPosts)) && <DropdownMenuSeparator />}
                                {savedPostCount > 0 && onClearSavedPosts && (
                                    <HintItem icon={Eraser} hint={tCurrent("pack.footer.savedHint")} onSelect={onClearSavedPosts} disabled={isCollecting}>
                                        {tCurrent("pack.footer.forgetSaved", { count: savedPostCount })}
                                    </HintItem>
                                )}
                                {onResetLearning && (
                                    <HintItem icon={Brain} hint={tCurrent("pack.footer.learningHint")} onSelect={onResetLearning}>
                                        {tCurrent("pack.footer.resetLearning")}
                                    </HintItem>
                                )}
                                {onOpenNewBuilder && (
                                    <HintItem icon={Package} hint={BUILDER_SWITCH_TEXT.toNewHint} onSelect={onOpenNewBuilder}>
                                        {BUILDER_SWITCH_TEXT.toNewLabel}
                                    </HintItem>
                                )}
                                <DropdownMenuSeparator />
                                <DropdownMenuItem onSelect={onExit} className="gap-2">
                                    <LogOut className="w-4 h-4 text-muted-foreground" />
                                    {tCurrent("pack.footer.exit")}
                                </DropdownMenuItem>
                            </DropdownMenuContent>
                        </DropdownMenu>
                        <Tooltip>
                            <TooltipTrigger asChild>
                                <DialogClose asChild>
                                    <Button variant="ghost" size="icon" className={headerButtonClass} aria-label={tCurrent(onHide ? "pack.footer.closeKeepAria" : "pack.footer.closePickAria")}>
                                        <X className="w-4 h-4" />
                                    </Button>
                                </DialogClose>
                            </TooltipTrigger>
                            <TooltipContent>{tCurrent(onHide ? "pack.footer.closeKeepHint" : "pack.footer.closePickHint")}</TooltipContent>
                        </Tooltip>

                        {/* Determinate while chasing a target, sweeping while connecting. */}
                        <div className="absolute inset-x-0 bottom-0 h-0.5 overflow-hidden" aria-hidden>
                            <AnimatePresence>
                                {isCollecting && (
                                    <motion.div
                                        key="bar"
                                        initial={{ opacity: 0 }}
                                        animate={{ opacity: 1 }}
                                        exit={{ opacity: 0, transition: { duration: 0.6 } }}
                                        className="absolute inset-0 bg-mode-pack/15"
                                    >
                                        {progress !== null ? (
                                            <motion.div
                                                className="h-full w-full origin-left bg-mode-pack"
                                                initial={false}
                                                animate={{ scaleX: Math.max(0.04, progress) }}
                                                transition={{ type: 'tween', duration: 0.3 }}
                                            />
                                        ) : (
                                            <motion.div
                                                className="h-full w-1/3 bg-mode-pack"
                                                animate={lowMotion ? { opacity: [0.4, 1, 0.4] } : { x: ['-100%', '300%'] }}
                                                transition={{ duration: 1.2, repeat: Infinity, ease: 'easeInOut' }}
                                            />
                                        )}
                                    </motion.div>
                                )}
                            </AnimatePresence>
                        </div>
                    </div>

                    {hasSetupAnswers && (
                        <div className="lg:hidden flex-shrink-0 px-3 py-2 border-b border-border/60 bg-background">
                            <div className="grid grid-cols-2 rounded-lg bg-muted/60 p-0.5" role="tablist" aria-label={tCurrent("pack.footer.sectionsAria")}>
                                {(['setup', 'prompts'] as const).map((tab) => {
                                    const active = mobileTab === tab
                                    return (
                                        <button
                                            key={tab}
                                            type="button"
                                            role="tab"
                                            id={`pack-tab-${tab}`}
                                            aria-selected={active}
                                            aria-controls={`pack-panel-${tab}`}
                                            onClick={() => showTab(tab)}
                                            className={`h-11 rounded-md text-sm font-medium transition-colors ${active ? 'bg-background text-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground'}`}
                                        >
                                            {tab === 'setup'
                                                ? tCurrent("pack.footer.setupTab")
                                                : `${tCurrent("pack.footer.promptsTab")}${prompts.length > 0 ? ` (${prompts.length})` : ''}`}
                                        </button>
                                    )
                                })}
                            </div>
                        </div>
                    )}

                    {/* lg+: the scroll wrapper becomes `display: contents` so setup and results sit side by side. */}
                    {hasSetupAnswers && (
                        <div className="flex-1 min-h-0 grid grid-rows-[minmax(0,1fr)_auto] lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] bg-muted/20">
                            <div ref={scrollRef} className="min-h-0 overflow-y-auto lg:contents">
                                <div
                                    id="pack-panel-setup"
                                    role="tabpanel"
                                    aria-labelledby="pack-tab-setup"
                                    className={`flex flex-col gap-3 p-3 sm:p-5 lg:row-span-2 lg:min-h-0 lg:overflow-y-auto ${mobileTab === 'setup' ? '' : 'max-lg:hidden'}`}
                                >
                                    <section className="rounded-xl border border-border/70 bg-card/70 p-3 flex gap-3" aria-label={tCurrent("pack.footer.baseAria")} data-pack-tour="base">
                                        {baseCard && (
                                            <div className="relative w-14 h-20 flex-shrink-0 rounded-lg overflow-hidden bg-muted border">
                                                {baseThumb && (
                                                    <Image
                                                        src={baseThumb}
                                                        alt={tCurrent("pack.footer.postAlt", { id: baseCard.id })}
                                                        fill
                                                        sizes="56px"
                                                        className="object-cover"
                                                        unoptimized
                                                    />
                                                )}
                                            </div>
                                        )}
                                        <div className="flex-1 min-w-0 flex flex-col gap-2">
                                            <div className="flex items-center justify-between gap-2">
                                                <h3 className="text-sm font-semibold truncate min-w-0">
                                                    {baseCard
                                                        ? tCurrent("pack.footer.baseCard", { id: baseCard.id })
                                                        : baseFromCharacter
                                                            ? tCurrent(sceneMode ? "pack.footer.baseChar" : "pack.footer.character")
                                                            : tCurrent("pack.footer.yourPrompt")}
                                                </h3>
                                                <div className="flex flex-wrap items-center justify-end gap-1.5 min-w-0">
                                                    {baseCard && typicalLookAvailable && onSetBaseLook && (
                                                        <Select value={baseLook} onValueChange={(v) => onSetBaseLook(v as CharacterLook)}>
                                                            <SelectTrigger aria-label={tCurrent("pack.footer.lookAria")} className="h-8 pointer-coarse:h-11 w-auto gap-1.5 bg-background px-2.5 text-xs">
                                                                <span className="text-muted-foreground">{tCurrent("pack.footer.look")}</span>
                                                                <SelectValue />
                                                            </SelectTrigger>
                                                            <SelectContent>
                                                                <SelectItem value="typical" className="text-xs">{tCurrent("pack.footer.typical")}</SelectItem>
                                                                <SelectItem value="card" className="text-xs">{tCurrent("pack.footer.thisCard")}</SelectItem>
                                                            </SelectContent>
                                                        </Select>
                                                    )}
                                                    <Button type="button" variant="outline" size="sm" onClick={baseCard || baseFromCharacter ? onChangeBase ?? onClearBase : onEditBasePrompt} className="h-8 pointer-coarse:h-11 px-2.5 text-xs flex-shrink-0">
                                                        <Pencil className="w-3 h-3 mr-1.5" />
                                                        {baseCard || baseFromCharacter
                                                            ? tCurrent("pack.footer.changeBase")
                                                            : tCurrent("pack.footer.editPrompt")}
                                                    </Button>
                                                </div>
                                            </div>
                                            {!baseCard && !showCast && (
                                                <p className="text-xs font-mono text-foreground/80 line-clamp-2 break-words" title={basePrompt}>
                                                    {baseFromCharacter ? basePrompt.replace(/_/g, ' ') : basePrompt}
                                                </p>
                                            )}
                                            {showCast && cast && (
                                                <div className="space-y-1.5">
                                                    <ul className="flex flex-wrap gap-1.5" aria-label={tCurrent("pack.footer.charactersAria")}>
                                                        {cast.map(({ character }) => (
                                                            <li key={character} className="inline-flex items-center gap-1 rounded-md border border-border bg-foreground/[0.07] pl-2 pr-0.5 font-mono text-xs text-foreground">
                                                                {character}
                                                                {cast.length > 1 && onRemoveCastMember && (
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => onRemoveCastMember(character)}
                                                                        aria-label={tCurrent("pack.footer.removeCharacter", { name: character })}
                                                                        className="relative rounded p-1 text-faint-foreground hover:text-destructive-text hover:bg-destructive-soft pointer-coarse:after:absolute pointer-coarse:after:-inset-3 pointer-coarse:after:content-['']"
                                                                    >
                                                                        <X className="w-3 h-3" />
                                                                    </button>
                                                                )}
                                                            </li>
                                                        ))}
                                                    </ul>
                                                    {addingCharacter ? (
                                                        <div className="space-y-1">
                                                            <PackCharacterSearch onPick={handlePickCastMember} onSuggestionsOpenChange={setCastSearchOpen} />
                                                            <div className="flex items-center justify-between gap-2">
                                                                {castMessage ? <p className="text-xs text-warning-text" role="status">{castMessage}</p> : <span />}
                                                                <Button type="button" variant="ghost" size="sm" onClick={() => { setAddingCharacter(false); setCastMessage(null) }} className="h-8 pointer-coarse:h-11 text-xs">
                                                                    {tCurrent("pack.entry.cancel")}
                                                                </Button>
                                                            </div>
                                                        </div>
                                                    ) : cast.length < MAX_CAST ? (
                                                        <AddLink onClick={() => setAddingCharacter(true)}>{tCurrent("pack.footer.addCharacter")}</AddLink>
                                                    ) : null}
                                                </div>
                                            )}
                                            {!baseCard && (baseClassified.other?.length ?? 0) > 0 && (
                                                <div className="flex items-start gap-2 flex-wrap">
                                                    <span className="text-xs text-muted-foreground pt-0.5">{tCurrent("pack.footer.alwaysKept")}</span>
                                                    {baseClassified.other.map((tag) => {
                                                        const removed = excludedBaseTags.has(tag)
                                                        return (
                                                            <button
                                                                key={tag}
                                                                type="button"
                                                                onClick={() => onToggleExcludedBaseTag(tag)}
                                                                title={tCurrent(removed ? "pack.footer.putBack" : "pack.footer.removeFromBase", { tag })}
                                                                className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 font-mono text-xs ${removed ? 'border-dashed border-border/60 text-muted-foreground line-through' : 'bg-foreground/[0.07] border-border text-foreground'}`}
                                                            >
                                                                {tag}
                                                                {!removed && <X className="w-3 h-3 text-faint-foreground" />}
                                                            </button>
                                                        )
                                                    })}
                                                </div>
                                            )}

                                            {hasMultipleCharacters && (
                                                <div className={`rounded-lg border p-2.5 space-y-2 ${needsCharacterChoice ? 'border-warning-border bg-warning-soft' : 'border-border/60 bg-muted/30'}`}>
                                                    <p id="pack-character-choice" className={`flex items-center gap-1.5 text-xs ${needsCharacterChoice ? 'text-warning-text font-medium' : 'text-muted-foreground'}`}>
                                                        {needsCharacterChoice ? <AlertTriangle className="w-3.5 h-3.5 flex-shrink-0" /> : <UserRound className="w-3.5 h-3.5 flex-shrink-0" />}
                                                        {needsCharacterChoice
                                                            ? tCurrent("pack.footer.pickFocusWarn", { count: baseCharacters.length })
                                                            : tCurrent("pack.footer.keepingFocus", { count: baseCharacters.length })}
                                                    </p>
                                                    <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-labelledby="pack-character-choice">
                                                        {baseCharacters.map((character) => {
                                                            const active = focusCharacter === character
                                                            return (
                                                                <button
                                                                    key={character}
                                                                    type="button"
                                                                    role="radio"
                                                                    aria-checked={active}
                                                                    onClick={() => onSetFocusCharacter(character)}
                                                                    className={`inline-flex items-center gap-1 min-h-8 pointer-coarse:min-h-11 rounded-md border px-2 font-mono text-xs transition-colors ${active ? 'bg-mode-pack text-mode-pack-foreground border-transparent' : 'bg-background border-border/70 text-foreground hover:bg-muted'}`}
                                                                >
                                                                    {active && <Check className="w-3 h-3" />}
                                                                    {character}
                                                                </button>
                                                            )
                                                        })}
                                                    </div>
                                                </div>
                                            )}

                                            {showAlwaysAdd ? (
                                                <div className="space-y-1">
                                                    <Label htmlFor="pack-always-add" className="text-xs font-medium text-muted-foreground">
                                                        {tCurrent("pack.footer.alwaysAdd")}{" "}
                                                        <span className="font-normal">{tCurrent("pack.footer.alwaysAddNote")}</span>
                                                    </Label>
                                                    <TagAutocompleteTextarea
                                                        id="pack-always-add"
                                                        value={customBaseText}
                                                        onValueChange={onCustomBaseTextChange}
                                                        placeholder={tCurrent("pack.footer.alwaysPlaceholder")}
                                                        className={TAGS_FIELD_CLASS}
                                                    />
                                                    {sceneMode && (
                                                        <p className="text-xs text-muted-foreground">
                                                            {tCurrent("pack.footer.alwaysSceneHint")}
                                                        </p>
                                                    )}
                                                    {!sceneMode && classicChips && classicChips.keptByAlwaysAdd.length > 0 && (
                                                        <p className="text-xs text-muted-foreground" role="status">
                                                            {tCurrent(
                                                                classicChips.keptByAlwaysAdd.length === 1
                                                                    ? "pack.footer.keptByAlwaysOne"
                                                                    : "pack.footer.keptByAlwaysMany",
                                                                { tags: classicChips.keptByAlwaysAdd.join(", ") },
                                                            )}
                                                        </p>
                                                    )}
                                                    {sceneMode && scenes && scenes.alwaysAddOmitted.length > 0 && (
                                                        <p className="text-xs text-muted-foreground" role="status">
                                                            <span>
                                                                {tCurrent("pack.footer.notAdded", {
                                                                    tags: scenes.alwaysAddOmitted.join(", "),
                                                                })}{" "}
                                                                {tCurrent(
                                                                    scenes.alwaysAddOmitted.length === 1
                                                                        ? "pack.footer.notAddedOne"
                                                                        : "pack.footer.notAddedMany",
                                                                )}
                                                            </span>
                                                        </p>
                                                    )}
                                                </div>
                                            ) : (
                                                <AddLink start onClick={() => setAlwaysAddOpen(true)}>{tCurrent("pack.footer.alwaysLink")}</AddLink>
                                            )}
                                            {onNeverIncludeTextChange && (showNever ? (
                                                <div className="space-y-1">
                                                    <Label htmlFor="pack-never-include" className="text-xs font-medium text-muted-foreground">
                                                        {tCurrent("pack.footer.neverInclude")}
                                                    </Label>
                                                    <TagAutocompleteTextarea
                                                        id="pack-never-include"
                                                        value={neverIncludeText}
                                                        onValueChange={onNeverIncludeTextChange}
                                                        placeholder={tCurrent("pack.footer.neverPlaceholder")}
                                                        className={TAGS_FIELD_CLASS}
                                                    />
                                                    <p className="text-xs text-muted-foreground">
                                                        {tCurrent(
                                                            sceneMode
                                                                ? "pack.footer.neverSceneHint"
                                                                : "pack.footer.neverClassicHint",
                                                        )}
                                                    </p>
                                                </div>
                                            ) : (
                                                <AddLink start onClick={() => setNeverOpen(true)}>{tCurrent("pack.footer.neverLink")}</AddLink>
                                            ))}
                                        </div>
                                    </section>

                                    {onSetEngine && (
                                        <section className="rounded-xl border border-border/70 bg-card/70 px-3 py-2.5 sm:px-4 space-y-1" aria-label={tCurrent("pack.footer.methodAria")}>
                                            <div className="flex items-center justify-between gap-3 flex-wrap">
                                                <span id="pack-engine-label" className="text-sm font-semibold">{tCurrent("pack.footer.method")}</span>
                                                <div
                                                    className="inline-flex rounded-lg border border-border/60 bg-muted/40 p-0.5"
                                                    role="radiogroup"
                                                    aria-labelledby="pack-engine-label"
                                                    onKeyDown={(e) => radioGroupKeyDown(e, ENGINE_OPTIONS.filter((opt) => opt.value !== 'classic' || castSize < 2).map((opt) => opt.value), engine, onSetEngine)}
                                                >
                                                    {ENGINE_OPTIONS.map((opt) => {
                                                        const active = engine === opt.value
                                                        const disabled = opt.value === 'classic' && castSize >= 2
                                                        return (
                                                            <button
                                                                key={opt.value}
                                                                type="button"
                                                                role="radio"
                                                                aria-checked={active}
                                                                aria-disabled={disabled || undefined}
                                                                disabled={disabled}
                                                                tabIndex={active ? 0 : -1}
                                                                onClick={() => onSetEngine(opt.value)}
                                                                className={`h-8 pointer-coarse:h-11 px-3 text-xs font-medium rounded-md transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${active ? 'bg-mode-pack text-mode-pack-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground'}`}
                                                            >
                                                                {opt.label}
                                                            </button>
                                                        )
                                                    })}
                                                </div>
                                            </div>
                                            <p className="text-xs text-muted-foreground">
                                                {ENGINE_OPTIONS.find((opt) => opt.value === engine)?.hint}
                                            </p>
                                            {castSize >= 2 && (
                                                <p className="text-xs text-muted-foreground">{tCurrent("pack.footer.classicNeedsOne")}</p>
                                            )}
                                        </section>
                                    )}

                                    {sceneMode && scenes && sceneSettings && onSceneSettingsChange ? (
                                        <PackScenesPanel
                                            scenes={scenes}
                                            settings={sceneSettings}
                                            onSettingsChange={onSceneSettingsChange}
                                            onToggleRemovedTag={onToggleExcludedBaseTag}
                                            onSetRole={handleSetCastRole}
                                            compositionSearch={compositionSearch}
                                            onUseCompositionSearch={onUseCompositionSearch}
                                            castSourceQuery={castSourceQuery}
                                            castSourceAuto={castSourceAuto}
                                            baseIsCard={!!baseCard}
                                            hasMultipleCharacters={hasMultipleCharacters}
                                            isCollecting={isCollecting}
                                            loadedPostCount={loadedPostCount}
                                            promptCount={promptCount}
                                            canLoadMorePosts={canLoadMorePosts && !isCollecting}
                                            onLoadMorePosts={onLoadMorePosts}
                                            onOpenSource={handleOpenSource}
                                            sceneIdeas={sceneIdeas}
                                            contentRating={contentRating}
                                        />
                                    ) : (
                                    <PackCategoryList {...props} categories={PACK_AXES} isCollecting={isCollecting} />
                                    )}

                                    {children}
                                </div>

                                <div
                                    id="pack-panel-prompts"
                                    role="tabpanel"
                                    aria-labelledby="pack-tab-prompts"
                                    className={`flex flex-col p-3 sm:p-5 lg:col-start-2 lg:row-start-1 lg:min-h-0 lg:border-l border-border/60 bg-background ${mobileTab === 'prompts' ? 'max-lg:min-h-full' : 'max-lg:hidden'}`}
                                    data-pack-tour="results"
                                >
                                    <PackResultsList
                                        prompts={prompts}
                                        naturalSourceOf={naturalSourceOf}
                                        tagOverrides={tagOverrides}
                                        onCopyPrompt={onCopyPrompt}
                                        onCopyAll={onCopyAll}
                                        onReroll={handleReroll}
                                        lockedSet={lockedSet}
                                        variedSet={variedSet}
                                        isCollecting={isCollecting}
                                        minTotalTags={sceneMode ? 0 : minTotalTags}
                                        sceneMode={sceneMode}
                                        castSize={sceneMode ? scenes?.castSize ?? 1 : 1}
                                    />
                                </div>
                            </div>

                            <div className="flex flex-col gap-2.5 p-3 sm:px-5 pb-[max(0.75rem,env(safe-area-inset-bottom))] lg:col-start-2 lg:row-start-2 border-t lg:border-l border-border/60 bg-background" data-pack-tour="batch">
                                <div className="flex items-center gap-3 w-full">
                                    <Label htmlFor="pack-prompt-count" className="text-xs font-medium text-muted-foreground whitespace-nowrap">
                                        {tCurrent("pack.footer.promptsLabel")}
                                    </Label>
                                    <Slider
                                        id="pack-prompt-count"
                                        min={1}
                                        max={MAX_PACK_PROMPTS}
                                        step={1}
                                        value={[livePromptCount]}
                                        onValueChange={([val]) => setLivePromptCount(val)}
                                        onValueCommit={([val]) => setPromptCount(val)}
                                        className="[&_[role=slider]]:border-mode-pack [&_[role=slider]]:focus-visible:ring-mode-pack/50 [&_.relative>.absolute]:bg-mode-pack pointer-coarse:[&_[role=slider]]:size-7 cursor-grab active:cursor-grabbing flex-1"
                                    />
                                    <span className="text-xs font-semibold text-foreground tabular-nums w-7 text-right">
                                        {livePromptCount}
                                    </span>
                                </div>

                                <div className="flex items-center gap-2 flex-wrap">
                                    {!sceneMode && (<>
                                    <PackVarietySelect value={varietyLevel} onChange={onVarietyLevelChange} />
                                    <Popover>
                                        <PopoverTrigger asChild>
                                            <Button type="button" variant="outline" size="sm" className="h-9 pointer-coarse:h-11 px-2.5 text-xs gap-1.5">
                                                {tCurrent("pack.footer.more")}
                                                {minTotalTags > 0 && (
                                                    <span className={`tabular-nums ${poolsTooSmall ? 'text-warning-text' : 'text-mode-pack-text'}`}>{tCurrent("pack.footer.min")} {minTotalTags}</span>
                                                )}
                                                <ChevronDown className="w-3.5 h-3.5 text-muted-foreground" />
                                            </Button>
                                        </PopoverTrigger>
                                        <PopoverContent align="start" className="w-72 space-y-2">
                                            <div className="flex items-center justify-between gap-3">
                                                <Label className="text-sm font-medium">{tCurrent("pack.footer.minTags")}</Label>
                                                <PackStepper
                                                    value={minTotalTags}
                                                    min={0}
                                                    max={MAX_MIN_TOTAL_TAGS}
                                                    onChange={onMinTotalTagsChange}
                                                    zeroLabel={tCurrent("pack.footer.any")}
                                                    ariaLabel={tCurrent("pack.footer.minTagsAria")}
                                                />
                                            </div>
                                            <p className="text-xs text-muted-foreground">
                                                {tCurrent("pack.footer.minTagsHint", { count: estimatedTagsPerPrompt })}
                                                {poolsTooSmall && (
                                                    <span className="block mt-1 text-warning-text">{tCurrent("pack.footer.poolsSmall", { minimum: minTotalTags })}</span>
                                                )}
                                            </p>
                                        </PopoverContent>
                                    </Popover>
                                    <span className="hidden lg:inline ml-auto text-xs text-muted-foreground tabular-nums">
                                        {tCurrent("pack.footer.approxTags", { count: estimatedTagsPerPrompt })}
                                    </span>
                                    </>)}
                                    <Button
                                        type="button"
                                        size="lg"
                                        onClick={handleGenerateClick}
                                        disabled={generateBlocked}
                                        aria-busy={isGenerating}
                                        className={`max-lg:flex-1 lg:w-full h-11 font-semibold shadow-sm transition-all duration-200 ${justGenerated ? 'bg-success hover:bg-success/90 text-success-foreground' : 'bg-mode-pack hover:bg-mode-pack/90 text-mode-pack-foreground'}`}
                                    >
                                        {isGenerating ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : justGenerated ? <Check className="w-4 h-4 mr-2" /> : <Shuffle className="w-4 h-4 mr-2" />}
                                        {isGenerating
                                            ? tCurrent("pack.footer.generating")
                                            : justGenerated
                                            ? tCurrent("pack.footer.generated")
                                            : needsCharacterChoice
                                                ? tCurrent("pack.footer.generateBlockedCharacter")
                                                : sceneMode
                                                    ? missingRole
                                                        ? tCurrent("pack.footer.generateBlockedRole", { name: missingRole })
                                                        : !scenes?.pool
                                                        ? tCurrent("pack.footer.generateFinding")
                                                        : noScenes
                                                            ? tCurrent("pack.footer.generateNoScenes")
                                                            : allSituationsOff
                                                                ? tCurrent("pack.footer.generateTurnOn")
                                                                : tCurrent("pack.footer.generateCount", { count: livePromptCount })
                                                    : nothingVaries
                                                        ? tCurrent("pack.footer.generateSetVary")
                                                        : tCurrent("pack.footer.generateCount", { count: livePromptCount })}
                                    </Button>
                                </div>
                            </div>
                        </div>
                    )}

                    {tourTargets && (
                        <PackBuilderTour containerRef={contentRef} availableTargets={tourTargets} method={tourMethod} castSize={scenes?.castSize ?? 1} onClose={() => setTourTargets(null)} />
                    )}
                </DialogContent>
            </Dialog>
        </>
    )
}

export const PackBuilderStickyFooter = memo(PackBuilderStickyFooterComponent)
