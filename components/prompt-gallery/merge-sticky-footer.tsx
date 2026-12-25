import { useRef, useState, memo, useCallback, useMemo, type ReactNode } from 'react'
import { Button } from "@/components/ui/button"
import { ScrollArea, ScrollBar } from "@/components/ui/scroll-area"
import { X, Copy, Trash2, Check, Shuffle, Type, Dices, Settings2 } from "lucide-react"
import { SelectedPostParts, MergeModeType, RandomSettings, MergedPromptSegment } from '@/hooks/use-merge-mode'
import { TagCategory } from '@/lib/tag-classifier'
import { track } from '@/lib/analytics'
import { motion, AnimatePresence } from 'framer-motion'
import { useLowMotion } from '@/hooks/use-low-motion'
import { useCopyFeedback } from '@/hooks/use-copy-feedback'
import { useComfySend } from '@/hooks/use-comfyui-send'
import { ComfyInlineJob, ComfyInlineJobPresence } from './comfyui-inline-job'
import { SendGlyph } from './comfyui-motion'
import Image from 'next/image'
import { getPostThumbnailUrl } from "@/lib/proxy-url"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Label } from "@/components/ui/label"
import { Slider } from "@/components/ui/slider"
import { RemovableTagChip } from './removable-tag-chip'
import { Stepper } from './count-stepper'
import { CATEGORY_TEXT_CLASS, CATEGORY_BORDER_CLASS, CATEGORY_ACTIVE_CLASS } from './category-chip-styles'
import { PACK_AXES, TAG_CATEGORY_IDS } from '@/lib/tag-taxonomy'
import { useI18n } from '@/lib/i18n/use-i18n'
import type { MessageKey } from '@/lib/i18n'

interface MergeStickyFooterProps {
    isOpen: boolean
    selectedPosts: Map<number, SelectedPostParts>
    mergedPrompt: string
    mergedPromptSegments: MergedPromptSegment[]
    onRemovePost: (id: number) => void
    onClearAll: () => void
    onExit: () => void
    onCopy: (text: string) => void
    onRemoveTag: (tag: string) => void
    globalWeights?: Record<string, number>
    onGlobalWeightChange?: (tag: string, weight: number) => void
    isGlobalWeightsEnabled?: boolean
    mergeModeType: MergeModeType
    onToggleMergeModeType: () => void
    onRandomize?: () => void
    randomSettings: RandomSettings
    setRandomSettings: (settings: RandomSettings | ((prev: RandomSettings) => RandomSettings)) => void
    /** Merge mode: keep only tags found in at least this many selected posts. */
    minSharedPosts: number
    maxSharedPosts: number
    onMinSharedPostsChange: (value: number) => void
    /** Tags left out by minSharedPosts. */
    hiddenTagCount: number
}

const SymbolTag = memo(({
    symbol,
    category,
}: {
    symbol: string
    category: TagCategory
}) => {
    return (
        <motion.div
            layout
            initial={{ opacity: 0, scale: 0.5 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.5, filter: "blur(4px)" }}
            transition={{ type: "spring", stiffness: 500, damping: 30 }}
            className={`flex items-center justify-center px-1.5 py-1.5 sm:py-0.5 rounded border border-dashed ${CATEGORY_BORDER_CLASS[category]} bg-background/30 font-mono text-xs font-medium opacity-80 ${CATEGORY_TEXT_CLASS[category]} select-none`}
        >
            <span className="relative">{symbol}</span>
        </motion.div>
    )
})
SymbolTag.displayName = "SymbolTag"

const PARTICLES_MAP = {
    green: "bg-success",
    red: "bg-destructive"
}
const PARTICLES = Array.from({ length: 12 })

const Particles = memo(({ color = "green" }: { color?: "green" | "red" }) => {
    const colorClass = PARTICLES_MAP[color]

    return (
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none z-50">
            {PARTICLES.map((_, i) => (
                <motion.div
                    key={i}
                    initial={{ x: 0, y: 0, scale: 0, opacity: 1 }}
                    animate={{
                        x: Math.cos(i * (360 / PARTICLES.length) * (Math.PI / 180)) * 40,
                        y: Math.sin(i * (360 / PARTICLES.length) * (Math.PI / 180)) * 40,
                        scale: [0, 1, 0],
                        opacity: [1, 0]
                    }}
                    transition={{ duration: 0.6, ease: "easeOut" }}
                    className={`absolute w-1 h-1 rounded-full ${colorClass}`}
                />
            ))}
        </div>
    )
})
Particles.displayName = "Particles"

const SWAP_SPRING = { type: "spring", stiffness: 400, damping: 25 } as const

/** Cross-fades between the idle label and the confirmation label in the same grid cell. */
const SwapLabel = ({ active, done, idle }: { active: boolean; done: ReactNode; idle: ReactNode }) => (
    <div className="grid place-items-center">
        <motion.div
            className="flex items-center font-bold col-start-1 row-start-1"
            initial={{ opacity: 0, scale: 0.5 }}
            animate={{
                opacity: active ? 1 : 0,
                scale: active ? 1 : 0.5,
                pointerEvents: active ? "auto" : "none"
            }}
            transition={SWAP_SPRING}
        >
            {done}
        </motion.div>
        <motion.div
            className="flex items-center col-start-1 row-start-1"
            initial={{ opacity: 1, scale: 1 }}
            animate={{
                opacity: active ? 0 : 1,
                scale: active ? 0.5 : 1,
                pointerEvents: active ? "none" : "auto"
            }}
            transition={SWAP_SPRING}
        >
            {idle}
        </motion.div>
    </div>
)

const PART_DOTS = [
    { part: 'appearance', key: 'app', className: 'w-1.5 h-1.5 rounded-full bg-cat-appearance', titleKey: 'category.appearance' },
    { part: 'clothing', key: 'clo', className: 'w-1.5 h-1.5 rounded-full bg-cat-clothing', titleKey: 'category.clothing' },
    { part: 'equipment', key: 'eqp', className: 'w-1.5 h-1.5 rounded-full bg-cat-equipment', titleKey: 'category.equipment' },
    { part: 'pose', key: 'pos', className: 'w-1.5 h-1.5 rounded-full bg-cat-pose', titleKey: 'category.pose' },
    { part: 'scenery', key: 'sce', className: 'w-1.5 h-1.5 rounded-full bg-cat-scenery', titleKey: 'category.scenery' },
    { part: 'creature', key: 'cre', className: 'w-1.5 h-1.5 rounded-full bg-cat-creature', titleKey: 'category.creature' },
] as const

const CATEGORY_LABEL_KEYS: Record<TagCategory, MessageKey> = {
    appearance: 'category.appearance',
    clothing: 'category.clothing',
    equipment: 'category.equipment',
    pose: 'category.pose',
    scenery: 'category.scenery',
    creature: 'category.creature',
    other: 'category.other',
}

const MergeStickyFooterComponent = ({
    isOpen,
    selectedPosts,
    mergedPrompt,
    mergedPromptSegments,
    onRemovePost,
    onClearAll,
    onExit,
    onCopy,
    onRemoveTag,
    mergeModeType,
    onToggleMergeModeType,
    onRandomize,
    randomSettings,
    setRandomSettings,
    minSharedPosts,
    maxSharedPosts,
    onMinSharedPostsChange,
    hiddenTagCount
}: MergeStickyFooterProps) => {

    const lowMotion = useLowMotion()
    const { t } = useI18n()
    const [isCopied, triggerCopyFeedback] = useCopyFeedback()
    const [isCleared, setIsCleared] = useState(false)
    const comfy = useComfySend()
    const sendRef = useRef<HTMLButtonElement>(null)
    const focusSend = useCallback(() => sendRef.current?.focus(), [])

    const trackUse = () => {
        track(mergeModeType === 'variations' ? 'variant_mode_used' : 'merge_mode_used', {
            merged_posts_count: selectedPosts.size
        })
    }

    const handleCopy = (text: string) => {
        onCopy(text)
        triggerCopyFeedback()
        trackUse()
    }

    // ComfyUI mode: the same text goes to ComfyUI instead of the clipboard.
    const handleSend = async (text: string) => {
        if (await comfy.send(text, () => handleCopy(text))) trackUse()
    }

    const handleClear = () => {
        if (selectedPosts.size === 0) return
        setIsCleared(true)
        onClearAll()
        setTimeout(() => setIsCleared(false), 2000)
    }

    // Variations: common tags, then per category one group of tags per post.
    const variationsOutput = useMemo(() => {
        if (mergeModeType !== 'variations') return null;

        const commonTags = mergedPromptSegments.filter(s => !s.postId);
        const dynamicBlocks: { category: TagCategory, variations: { postId: number, tags: typeof mergedPromptSegments }[] }[] = [];

        TAG_CATEGORY_IDS.forEach(cat => {
            const catSegments = mergedPromptSegments.filter(s => s.postId && s.category === cat);
            if (catSegments.length === 0) return;

            const postGroups = new Map<number, typeof mergedPromptSegments>();
            catSegments.forEach(s => {
                if (!postGroups.has(s.postId!)) postGroups.set(s.postId!, []);
                postGroups.get(s.postId!)!.push(s);
            });

            const variations = Array.from(postGroups.entries()).map(([postId, tags]) => ({ postId, tags }));
            dynamicBlocks.push({ category: cat, variations });
        });

        return { commonTags, dynamicBlocks };
    }, [mergedPromptSegments, mergeModeType]);

    return (
        <AnimatePresence>
            {isOpen && (
                <motion.div
                    key="merge-footer"
                    initial={lowMotion ? { opacity: 0 } : { y: 200, opacity: 0, scale: 0.95 }}
                    // Always settle y and scale: lowMotion can turn on after the first frame (it reads the
                    // viewport in an effect), and an opacity-only target would leave the footer half off-screen.
                    animate={{ y: 0, opacity: 1, scale: 1 }}
                    exit={lowMotion ? { opacity: 0 } : { y: 200, opacity: 0, scale: 0.95 }}
                    transition={lowMotion ? { duration: 0.15 } : {
                        type: "spring",
                        stiffness: 200,
                        damping: 25,
                        mass: 0.8
                    }}
                    className={`fixed bottom-6 left-0 right-0 mx-auto z-50 w-[95%] max-w-3xl border shadow-2xl rounded-2xl overflow-hidden ring-1 ring-foreground/5 sm:max-h-[400px] ${comfy.enabled ? "max-h-[360px]" : "max-h-[320px]"} ${lowMotion ? "bg-background/95" : "bg-background/85 backdrop-blur-xl supports-[backdrop-filter]:bg-background/85"}`}
                    style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
                >
                    <div className="absolute inset-0 z-[-1] overflow-hidden rounded-2xl pointer-events-none">
                        <div className="absolute top-0 left-1/2 -translate-x-1/2 w-3/4 h-[1px] bg-gradient-to-r from-transparent via-foreground/20 to-transparent opacity-50" />
                        {!lowMotion && (
                            <div
                                className="absolute inset-0 opacity-80 bg-[radial-gradient(circle_at_50%_0%,color-mix(in_oklab,var(--primary)_14%,transparent)_0%,transparent_65%)]"
                            />
                        )}
                    </div>
                    {/* ComfyUI mode adds a row under the tags; capping this column at the footer's height
                        (less its border) lets the tag box shrink and scroll so the row is never cut off. */}
                    <div className={`p-3 sm:p-4 flex flex-col gap-3 sm:gap-4 ${comfy.enabled ? 'max-h-[calc(358px-env(safe-area-inset-bottom,0px))] sm:max-h-[calc(398px-env(safe-area-inset-bottom,0px))]' : ''}`}>

                        <div className="flex items-center justify-between gap-2 flex-wrap">
                            <div className="flex items-center gap-2">
                                <span className="font-bold text-sm sm:text-base">
                                    {mergeModeType === 'merge' ? t('toolbar.modes.merge') : t('merge.variations')}
                                </span>
                                <span className="text-xs text-muted-foreground bg-muted px-2 py-0.5 rounded-full">
                                    {t('merge.postsCount', { count: selectedPosts.size })}
                                </span>
                                <Tooltip>
                                    <TooltipTrigger asChild>
                                        <Button
                                            variant="outline"
                                            size="sm"
                                            onClick={onToggleMergeModeType}
                                            className="ml-2 h-7 px-2 text-xs font-medium"
                                        >
                                            {mergeModeType === 'merge' ? (
                                                <><Shuffle className="w-3 h-3 mr-1" /> {t('merge.toVariations')}</>
                                            ) : (
                                                <><Type className="w-3 h-3 mr-1" /> {t('merge.toMerge')}</>
                                            )}
                                        </Button>
                                    </TooltipTrigger>
                                    <TooltipContent>
                                        {mergeModeType === 'merge'
                                            ? t('merge.switchToVariations')
                                            : t('merge.switchToMerge')}
                                    </TooltipContent>
                                </Tooltip>
                            </div>
                            <div className="flex items-center gap-2">
                                <div className="flex items-center">
                                    <Button
                                        variant="outline"
                                        size="sm"
                                        onClick={onRandomize}
                                        className="relative overflow-visible h-8 text-xs font-medium bg-primary/10 text-primary-text hover:bg-primary/20 border-primary/20 rounded-r-none border-r-0"
                                        title={t('merge.randomizeTitle')}
                                    >
                                        <Dices className="w-3.5 h-3.5 mr-1.5" />
                                        {t('merge.random')}
                                    </Button>
                                    {/* closeOnScroll off: the footer is fixed, so the trigger never moves with the page. */}
                                    <Popover closeOnScroll={false}>
                                        <PopoverTrigger asChild>
                                            <Button
                                                variant="outline"
                                                size="sm"
                                                className="h-8 px-2 rounded-l-none bg-primary/5 hover:bg-primary/10 border-primary/20 text-primary-text"
                                                aria-label={t('merge.randomizerSettings')}
                                            >
                                                <Settings2 className="w-3.5 h-3.5" />
                                            </Button>
                                        </PopoverTrigger>
                                        <PopoverContent className="w-72 p-0 overflow-hidden border-primary/20 shadow-2xl" align="end" sideOffset={8}>
                                            <div className="bg-gradient-to-r from-primary/10 to-transparent p-3 border-b border-primary/10 flex items-center gap-2">
                                                <Dices className="w-4 h-4 text-primary-text" />
                                                <span className="text-sm font-semibold text-primary-text">{t('merge.randomizerSettings')}</span>
                                            </div>

                                            <div className="p-4 space-y-6">
                                                <div className="space-y-4">
                                                    <div className="flex items-center justify-between">
                                                        <Label className="text-xs font-medium text-muted-foreground uppercase tracking-wider">{t('merge.postsToCombine')}</Label>
                                                        <motion.span
                                                            key={randomSettings.postCount}
                                                            initial={{ scale: 0.8, opacity: 0 }}
                                                            animate={{ scale: 1, opacity: 1 }}
                                                            className="text-xs font-bold text-primary-text bg-primary/10 px-2 py-0.5 rounded-full"
                                                        >
                                                            {randomSettings.postCount}
                                                        </motion.span>
                                                    </div>
                                                    <div className="px-1 relative">
                                                        <Slider
                                                            min={1}
                                                            max={10}
                                                            step={1}
                                                            value={[randomSettings.postCount]}
                                                            onValueChange={([val]) => setRandomSettings(prev => ({ ...prev, postCount: val }))}
                                                            className="[&_[role=slider]]:border-primary [&_[role=slider]]:focus-visible:ring-primary/50 [&_.relative>.absolute]:bg-primary cursor-grab active:cursor-grabbing"
                                                        />
                                                    </div>
                                                    <div className="flex justify-between text-[10px] text-muted-foreground font-mono px-1">
                                                        <span>1</span>
                                                        <span>10</span>
                                                    </div>
                                                </div>

                                                <div className="space-y-3">
                                                    <Label className="text-xs font-medium text-muted-foreground uppercase tracking-wider">{t('merge.categoriesToRoll')}</Label>
                                                    <div className="grid grid-cols-2 gap-2">
                                                        {PACK_AXES.map(cat => {
                                                            const isSelected = randomSettings.allowedCategories.includes(cat);

                                                            return (
                                                                <button
                                                                    type="button"
                                                                    key={cat}
                                                                    onClick={() => {
                                                                        setRandomSettings(prev => ({
                                                                            ...prev,
                                                                            allowedCategories: isSelected
                                                                                ? prev.allowedCategories.filter(c => c !== cat)
                                                                                : [...prev.allowedCategories, cat]
                                                                        }))
                                                                    }}
                                                                    className={`relative overflow-hidden flex items-center justify-center py-2.5 text-xs font-medium rounded-md border transition-all duration-200 ${
                                                                        isSelected
                                                                            ? CATEGORY_ACTIVE_CLASS[cat]
                                                                            : 'bg-muted/30 border-transparent text-muted-foreground hover:bg-muted/60 hover:text-foreground'
                                                                    }`}
                                                                >
                                                                    <span className="capitalize z-10 flex items-center gap-1.5">
                                                                        {isSelected && <Check className="w-3 h-3" />}
                                                                        {t(CATEGORY_LABEL_KEYS[cat])}
                                                                    </span>
                                                                </button>
                                                            );
                                                        })}
                                                    </div>
                                                </div>
                                            </div>
                                        </PopoverContent>
                                    </Popover>
                                </div>
                                <Button
                                    variant="ghost"
                                    size="sm"
                                    onClick={handleClear}
                                    disabled={selectedPosts.size === 0 || isCleared}
                                    className={`relative overflow-visible transition-all duration-300 ${isCleared ? 'bg-destructive text-destructive-foreground ring-2 ring-destructive/50' : 'bg-destructive-soft hover:bg-destructive/20 text-destructive-text'}`}
                                >
                                    <AnimatePresence>
                                        {isCleared && <Particles color="red" />}
                                    </AnimatePresence>
                                    <SwapLabel
                                        active={isCleared}
                                        done={<><Check className="w-4 h-4 mr-2 stroke-[3px]" />{t('merge.cleared')}</>}
                                        idle={<><Trash2 className="w-4 h-4 mr-2" /><span className="hidden sm:inline">{t('merge.clear')}</span></>}
                                    />
                                </Button>
                                <Button variant="ghost" size="icon" onClick={onExit} className="h-8 w-8 rounded-full hover:bg-muted" aria-label={t('merge.exit')}>
                                    <X className="w-4 h-4" />
                                </Button>
                            </div>
                        </div>

                        {selectedPosts.size > 0 && (
                            <ScrollArea className="w-full shrink-0 whitespace-nowrap pb-2">
                                <div className="flex gap-2 p-1">
                                    <AnimatePresence mode='popLayout'>
                                        {Array.from(selectedPosts.values()).map(({ post, parts }) => (
                                            <motion.div
                                                layout
                                                key={post.id}
                                                initial={{ scale: 0.8, opacity: 0 }}
                                                animate={{ scale: 1, opacity: 1 }}
                                                exit={{ scale: 0.5, opacity: 0 }}
                                                transition={SWAP_SPRING}
                                                className="relative group w-16 h-24 flex-shrink-0 rounded-md overflow-hidden bg-muted border ring-offset-background transition-all hover:ring-2 hover:ring-primary/50"
                                            >
                                                <Image
                                                    src={getPostThumbnailUrl(post.preview_file_url || post.file_url)}
                                                    alt={t('merge.selectedPostAlt', { id: post.id })}
                                                    fill
                                                    className="object-cover opacity-90 group-hover:opacity-100 transition-opacity duration-300"
                                                    unoptimized
                                                />
                                                <motion.button
                                                    whileHover={lowMotion ? undefined : { scale: 1.1 }}
                                                    whileTap={{ scale: 0.9 }}
                                                    onClick={() => onRemovePost(post.id)}
                                                    className="absolute top-1 right-1 bg-overlay/60 hover:bg-destructive text-overlay-foreground hover:text-destructive-foreground rounded-full p-1 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity z-10 backdrop-blur-sm"
                                                >
                                                    <X className="w-3 h-3" />
                                                </motion.button>
                                                <div className="absolute bottom-0 left-0 right-0 flex gap-0.5 dark justify-center p-1 bg-gradient-to-t from-overlay/80 to-transparent">
                                                    {PART_DOTS.map((dot) => parts.has(dot.part) && (
                                                        <motion.span key={dot.key} layoutId={`dot-${dot.key}-${post.id}`} className={dot.className} title={t(dot.titleKey)} />
                                                    ))}
                                                </div>
                                            </motion.div>
                                        ))}
                                    </AnimatePresence>
                                </div>
                                <ScrollBar orientation="horizontal" />
                            </ScrollArea>
                        )}

                        {/* Shared-tags filter: only useful with more than one post. */}
                        {mergeModeType === 'merge' && selectedPosts.size > 1 && (
                            <div className="flex items-center gap-2 text-xs text-muted-foreground -mt-1 sm:-mt-2">
                                <span>{t('merge.tagsInAtLeast')}</span>
                                <Stepper
                                    value={minSharedPosts}
                                    min={1}
                                    max={maxSharedPosts}
                                    onChange={onMinSharedPostsChange}
                                    ariaLabel={t('merge.minPostsAria')}
                                />
                                <span>{t('merge.ofPosts', { count: selectedPosts.size })}</span>
                                <span className="sr-only" aria-live="polite">
                                    {hiddenTagCount > 0 ? t(hiddenTagCount === 1 ? 'merge.hiddenAriaOne' : 'merge.hiddenAriaOther', { count: hiddenTagCount }) : ''}
                                </span>
                            </div>
                        )}

                        <div className={comfy.enabled ? "relative flex min-h-0 flex-col" : "relative"}>
                            <div className="min-h-[60px] max-h-[120px] sm:max-h-[200px] w-full rounded-md border border-input bg-muted/50 px-3 py-3 text-sm shadow-sm overflow-y-auto overflow-x-hidden flex flex-col gap-2">
                                {mergeModeType === 'variations' && variationsOutput ? (
                                    <div className="flex flex-wrap gap-1.5 min-h-[2rem] content-start items-center">
                                        <AnimatePresence mode="popLayout">
                                            {variationsOutput.commonTags.map((segment, index) => (
                                                <RemovableTagChip
                                                    key={`common-${segment.text}-${index}`}
                                                    text={segment.display}
                                                    category={segment.category}
                                                    onRemove={() => onRemoveTag(segment.text)}
                                                />
                                            ))}

                                            {/* A category with several posts renders as { a | b | c }. */}
                                            {variationsOutput.dynamicBlocks.flatMap((block, blockIndex) => {
                                                const isVariation = block.variations.length > 1;
                                                const elements: ReactNode[] = [];

                                                if (isVariation) {
                                                    elements.push(
                                                        <SymbolTag key={`start-${block.category}-${blockIndex}`} symbol="{" category={block.category} />
                                                    );
                                                }

                                                block.variations.forEach((variation, varIndex) => {
                                                    if (isVariation && varIndex > 0) {
                                                        elements.push(
                                                            <SymbolTag key={`pipe-${block.category}-${blockIndex}-${varIndex}`} symbol="|" category={block.category} />
                                                        );
                                                    }

                                                    variation.tags.forEach((segment, tagIndex) => {
                                                        elements.push(
                                                            <RemovableTagChip
                                                                key={`var-${variation.postId}-${segment.text}-${tagIndex}`}
                                                                text={segment.display}
                                                                category={segment.category}
                                                                onRemove={() => onRemoveTag(segment.text)}
                                                            />
                                                        );
                                                    });
                                                });

                                                if (isVariation) {
                                                    elements.push(
                                                        <SymbolTag key={`end-${block.category}-${blockIndex}`} symbol="}" category={block.category} />
                                                    );
                                                }

                                                return elements;
                                            })}
                                        </AnimatePresence>

                                        {mergedPromptSegments.length === 0 && (
                                            <motion.span
                                                initial={{ opacity: 0 }}
                                                animate={{ opacity: 1 }}
                                                exit={{ opacity: 0 }}
                                                className="text-muted-foreground italic block mt-1"
                                            >
                                                {t('merge.selectForVariations')}
                                            </motion.span>
                                        )}
                                    </div>
                                ) : (
                                    mergedPromptSegments.length > 0 ? (
                                        <div className="flex flex-wrap gap-1.5 min-h-[2rem] content-start">
                                            <AnimatePresence mode="popLayout">
                                                {mergedPromptSegments.map((segment, index) => (
                                                    <RemovableTagChip
                                                        key={`${segment.text}-${index}`}
                                                        text={segment.display}
                                                        category={segment.category}
                                                        count={selectedPosts.size > 1 ? segment.count : undefined}
                                                        onRemove={() => onRemoveTag(segment.text)}
                                                    />
                                                ))}
                                            </AnimatePresence>
                                            {hiddenTagCount > 0 && (
                                                <span
                                                    className="inline-flex items-center px-1.5 py-1.5 sm:py-0.5 rounded border border-dashed border-border text-xs text-muted-foreground tabular-nums select-none"
                                                    title={t('merge.hiddenTitle')}
                                                    aria-hidden="true"
                                                >
                                                    {t('merge.hiddenBadge', { count: hiddenTagCount })}
                                                </span>
                                            )}
                                        </div>
                                    ) : (
                                        <motion.span
                                            initial={{ opacity: 0 }}
                                            animate={{ opacity: 1 }}
                                            exit={{ opacity: 0 }}
                                            className="text-muted-foreground italic block mt-1"
                                        >
                                            {hiddenTagCount > 0
                                                ? t('merge.noneAtMinimum')
                                                : t('merge.selectForMerge')}
                                        </motion.span>
                                    )
                                )}
                            </div>

                            {/* ComfyUI mode: the job's status and Send sit in a row under the tags, so neither covers them. */}
                            <div className={comfy.enabled ? "mt-2 flex min-h-8 items-center justify-end gap-2" : "absolute bottom-2 right-2 flex gap-2 z-10"}>
                                <ComfyInlineJobPresence show={comfy.enabled && (comfy.job !== null || comfy.sending)}>
                                    <ComfyInlineJob
                                        jobId={comfy.job?.jobId ?? null}
                                        api={comfy.job?.api ?? null}
                                        launching={comfy.sending}
                                        onDismiss={comfy.dismiss}
                                        returnFocus={focusSend}
                                    />
                                </ComfyInlineJobPresence>
                                {comfy.enabled ? (
                                    <Button
                                        ref={sendRef}
                                        size="sm"
                                        onClick={() => void handleSend(mergedPrompt)}
                                        disabled={!mergedPrompt}
                                        aria-busy={comfy.sending || undefined}
                                        aria-label={t('card.sendToComfy')}
                                        className="shrink-0 shadow-sm"
                                    >
                                        <SendGlyph sending={comfy.sending} className="w-4 h-4 mr-2 [&_svg]:size-full!" />
                                        {t('card.send')}
                                    </Button>
                                ) : (
                                    <Button
                                        size="sm"
                                        onClick={() => handleCopy(mergedPrompt)}
                                        disabled={!mergedPrompt}
                                        className={`relative overflow-visible shadow-sm transition-all duration-300 ${isCopied ? 'bg-success hover:bg-success/90 text-success-foreground ring-2 ring-success/50' : 'opacity-90 hover:opacity-100'}`}
                                    >
                                        <SwapLabel
                                            active={isCopied}
                                            done={<><Check className="w-4 h-4 mr-2 stroke-[3px]" />{t('merge.copied')}</>}
                                            idle={<><Copy className="w-4 h-4 mr-2" />{t('common.copy')}</>}
                                        />
                                        <AnimatePresence>
                                            {isCopied && <Particles color="green" />}
                                        </AnimatePresence>
                                    </Button>
                                )}
                            </div>
                        </div>

                    </div>
                </motion.div>
            )}
        </AnimatePresence>
    )
}

export const MergeStickyFooter = memo(MergeStickyFooterComponent)
