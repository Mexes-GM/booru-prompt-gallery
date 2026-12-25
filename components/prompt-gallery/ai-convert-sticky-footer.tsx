import { copyText } from "@/lib/clipboard"
import { toastCopied, toastCopyFailed } from "@/lib/copy-toast"
import { useCallback, useEffect, useState, memo, useRef } from 'react'
import { Button } from "@/components/ui/button"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger, SheetDescription } from "@/components/ui/sheet"
import { ClientFormattedDate } from "@/components/ui/client-formatted-date"
import { Label } from "@/components/ui/label"
import { Input } from "@/components/ui/input"
import { Checkbox } from "@/components/ui/checkbox"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { X, Copy, Check, Sparkles, Settings2, Loader2, RefreshCw, AlertCircle, History, Trash2, Send } from "lucide-react"
import { useLLMSettings, LLMProvider } from '@/hooks/use-llm-settings'
import { apiUrl } from '@/lib/api-client'
import { Turnstile, isTurnstileEnabled } from "@/components/turnstile"
import { toast } from '@/hooks/use-toast'
import { motion, AnimatePresence } from 'framer-motion'
import { useLowMotion } from '@/hooks/use-low-motion'
import { useCopyFeedback } from '@/hooks/use-copy-feedback'
import { useComfySend } from '@/hooks/use-comfyui-send'
import { ComfyInlineJob, ComfyInlineJobPresence } from './comfyui-inline-job'
import { SendGlyph } from './comfyui-motion'
import { cn } from '@/lib/utils'
import { OpenAIIcon, AnthropicIcon, GoogleIcon, DeepSeekIcon, OpenRouterIcon, CloudflareIcon } from "@/components/icons/brand-icons"
import { track } from '@/lib/analytics'
import { useI18n } from "@/lib/i18n/use-i18n"
import type { MessageKey } from "@/lib/i18n"

const PROVIDER_ICONS: Record<string, typeof CloudflareIcon> = {
  cloudflare: CloudflareIcon,
  openai: OpenAIIcon,
  gemini: GoogleIcon,
  claude: AnthropicIcon,
  deepseek: DeepSeekIcon,
  openrouter: OpenRouterIcon,
}

const ProviderIcon = ({ provider }: { provider: string }) => {
  const Icon = PROVIDER_ICONS[provider] ?? CloudflareIcon
  return <Icon size={14} />
}

const PROVIDER_OPTIONS: { value: LLMProvider; label: string }[] = [
  { value: 'cloudflare', label: 'Cloudflare Free' },
  { value: 'openai', label: 'OpenAI' },
  { value: 'gemini', label: 'Google Gemini' },
  { value: 'claude', label: 'Anthropic Claude' },
  { value: 'deepseek', label: 'DeepSeek' },
  { value: 'openrouter', label: 'OpenRouter' },
]

const PROVIDER_DISPLAY_NAMES: Record<string, string> = {
  openai: 'OpenAI',
  gemini: 'Gemini',
  claude: 'Claude',
  deepseek: 'DeepSeek',
  openrouter: 'OpenRouter',
}

type ModelTag = 'recommended' | 'best' | 'fastest' | 'free'

const MODEL_TAG_KEYS: Record<ModelTag, MessageKey> = {
  recommended: 'aiConvert.tag.recommended',
  best: 'aiConvert.tag.best',
  fastest: 'aiConvert.tag.fastest',
  free: 'aiConvert.tag.free',
}

const PROVIDER_MODELS: Record<string, { id: string; label: string; tag?: ModelTag }[]> = {
  openai: [
    { id: 'gpt-5.4-mini',  label: 'GPT-5.4 Mini',  tag: 'recommended' },
    { id: 'gpt-5.4',       label: 'GPT-5.4' },
    { id: 'gpt-5.5',       label: 'GPT-5.5',       tag: 'best' },
    { id: 'gpt-5.4-nano',  label: 'GPT-5.4 Nano',  tag: 'fastest' },
  ],
  gemini: [
    { id: 'gemini-3.5-flash', label: 'Gemini 3.5 Flash', tag: 'recommended' },
    { id: 'gemini-3.1-pro',   label: 'Gemini 3.1 Pro',   tag: 'best' },
    { id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash' },
    { id: 'gemini-2.5-pro',   label: 'Gemini 2.5 Pro' },
  ],
  claude: [
    { id: 'claude-sonnet-4-6', label: 'Claude Sonnet 4.6', tag: 'recommended' },
    { id: 'claude-haiku-4-5',  label: 'Claude Haiku 4.5',  tag: 'fastest' },
    { id: 'claude-opus-4-8',   label: 'Claude Opus 4.8',   tag: 'best' },
  ],
  deepseek: [
    { id: 'deepseek-v4-flash', label: 'DeepSeek V4 Flash', tag: 'recommended' },
    { id: 'deepseek-v4-pro',   label: 'DeepSeek V4 Pro',   tag: 'best' },
  ],
  openrouter: [
    { id: 'google/gemini-3.5-flash',                  label: 'Gemini 3.5 Flash',    tag: 'recommended' },
    { id: 'google/gemma-4-31b-it:free',               label: 'Gemma 4 31B',         tag: 'free' },
    { id: 'meta-llama/llama-3.3-70b-instruct:free',   label: 'Llama 3.3 70B',       tag: 'free' },
    { id: 'openai/gpt-oss-120b:free',                 label: 'GPT OSS 120B',        tag: 'free' },
    { id: 'openai/gpt-oss-20b:free',                  label: 'GPT OSS 20B',         tag: 'free' },
    { id: 'qwen/qwen3-coder:free',                    label: 'Qwen3 Coder 480B',    tag: 'free' },
    { id: 'nvidia/nemotron-3-ultra-550b-a55b:free',   label: 'Nemotron 3 Ultra',    tag: 'free' },
    { id: 'google/gemini-2.5-pro',                    label: 'Gemini 2.5 Pro' },
    { id: 'anthropic/claude-sonnet-4-6',              label: 'Claude Sonnet 4.6' },
    { id: 'openai/gpt-5.4-mini',                      label: 'GPT-5.4 Mini' },
  ],
}

const HEADER_BUTTON_CLASS = "h-8 px-2.5 rounded-lg hover:bg-secondary border-border/60 transition-colors text-xs font-semibold"
const FIELD_LABEL_CLASS = "text-[10px] font-bold text-muted-foreground uppercase tracking-wider"

export interface ConvertMeta {
  characters?: string
  series?: string
  artist?: string
}

interface HistoryItem {
  id: string
  tags: string
  result: string
  timestamp: number
}

interface AiConvertStickyFooterProps {
  isOpen: boolean
  tags: string
  image?: string
  meta?: ConvertMeta
  onExit: () => void
}

const AiConvertStickyFooterComponent = ({
  isOpen,
  tags,
  image,
  meta,
  onExit
}: AiConvertStickyFooterProps) => {
  const { settings, saveSettings, isLoaded } = useLLMSettings()
  const shouldReduceMotion = useLowMotion()
  const { t } = useI18n()

  const [result, setResult] = useState('')
  const [isLoading, setIsLoading] = useState(false)
  const [hasConverted, setHasConverted] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [isCopied, triggerCopyFeedback, resetCopyFeedback] = useCopyFeedback()
  const comfy = useComfySend()
  const sendRef = useRef<HTMLButtonElement>(null)
  const focusSend = useCallback(() => sendRef.current?.focus(), [])
  const [isPulseActive, setIsPulseActive] = useState(false)
  const [dailyRemaining, setDailyRemaining] = useState<number | null>(null)
  // Stays null (the widget renders nothing) until NEXT_PUBLIC_TURNSTILE_SITE_KEY is set.
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null)
  // Controlled so the popover closes on Save.
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [history, setHistory] = useState<HistoryItem[]>([])

  useEffect(() => {
    try {
      const stored = localStorage.getItem('ai-convert-history')
      if (stored) {
        setHistory(JSON.parse(stored))
      }
    } catch {
      // Ignore corrupt local history.
    }
  }, [])

  const addToHistory = (tagsToSave: string, resultToSave: string) => {
    const newItem: HistoryItem = {
      id: crypto.randomUUID(),
      tags: tagsToSave,
      result: resultToSave,
      timestamp: Date.now()
    }
    const newHistory = [newItem, ...history].slice(0, 50)
    setHistory(newHistory)
    localStorage.setItem('ai-convert-history', JSON.stringify(newHistory))
  }

  const clearHistory = () => {
    setHistory([])
    localStorage.removeItem('ai-convert-history')
  }

  const copyWithToast = async (text: string, onCopied?: () => void) => {
    try {
      await copyText(text)
      onCopied?.()
      toastCopied()
    } catch {
      toastCopyFailed('copy_ai_convert')
    }
  }

  // ComfyUI mode: history items send instead of copying; progress shows in the footer.
  const sendHistoryItem = async (text: string) => {
    if (await comfy.send(text, () => copyWithToast(text))) {
      toast({ title: t('aiConvert.sentTitle'), description: t('aiConvert.sentBody') })
    }
  }

  const [tempProvider, setTempProvider] = useState<LLMProvider>('cloudflare')
  const [tempApiKey, setTempApiKey] = useState('')
  const [tempCustomModel, setTempCustomModel] = useState('')
  const [tempRemember, setTempRemember] = useState(false)
  // 'custom' means the user types a free-form model ID.
  const [tempModelSelection, setTempModelSelection] = useState<string>('')

  useEffect(() => {
    if (isLoaded) {
      setTempProvider(settings.provider)
      setTempApiKey(settings.apiKey)
      setTempRemember(settings.remember ?? false)
      const savedModel = settings.customModel || ''
      setTempCustomModel(savedModel)
      const catalog = PROVIDER_MODELS[settings.provider] ?? []
      const inCatalog = catalog.some(m => m.id === savedModel)
      setTempModelSelection(inCatalog ? savedModel : savedModel ? 'custom' : '')
    }
  }, [isOpen, isLoaded, settings])

  const lastConvertedTagsRef = useRef<string>('')

  const handleConvert = async (tagsToConvert: string, prov = settings.provider, key = settings.apiKey, model = settings.customModel) => {
    if (!tagsToConvert) return
    lastConvertedTagsRef.current = tagsToConvert

    setIsLoading(true)
    setHasConverted(true)
    setResult('')
    setError(null)
    resetCopyFeedback()

    const startTime = Date.now()
    track('ai_convert_started', {
      provider: prov,
      model_id: model || 'default'
    })

    let status: number | null = null
    try {
      const res = await fetch(apiUrl('/api/llm/convert'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          tags: tagsToConvert,
          provider: prov,
          apiKey: prov === 'cloudflare' ? undefined : key,
          model: model || undefined,
          image: image || undefined,
          // Exact character/series names from the booru, so the model doesn't guess them from the tags.
          meta: meta && (meta.characters || meta.series || meta.artist) ? meta : undefined,
          // Only the free 'cloudflare' tier is gated server-side.
          turnstile_token: prov === 'cloudflare' ? (turnstileToken || undefined) : undefined,
        }),
      })

      // The daily quota header comes on every response, success or 429.
      status = res.status
      const remaining = res.headers.get('X-RateLimit-Daily-Remaining')
      if (remaining !== null) setDailyRemaining(parseInt(remaining, 10))

      const data = await res.json()

      if (!res.ok) {
        const serverError = typeof data?.error === 'string' ? data.error : ''
        const errorText = (fallback: MessageKey, pattern: RegExp) =>
          pattern.test(serverError) ? t(fallback) : (serverError || t(fallback))
        if (res.status === 429) {
          const limitType = res.headers.get('X-RateLimit-Type')
          if (limitType === 'daily') {
            setDailyRemaining(0)
            throw new Error(errorText('aiConvert.error.dailyLimit', /daily limit/i))
          }
          throw new Error(errorText('aiConvert.error.tooMany', /too many requests|rate limit/i))
        }
        if (res.status === 503) {
          if (/temporarily unavailable/i.test(serverError)) throw new Error(t('aiConvert.error.unavailable'))
          throw new Error(t('aiConvert.error.outOfUses'))
        }
        if (/verification required/i.test(serverError)) throw new Error(t('aiConvert.error.verification'))
        if (/could not analyze the image/i.test(serverError)) throw new Error(t('aiConvert.error.imageFailed'))
        throw new Error(serverError || t('aiConvert.error.convertFailed'))
      }

      setResult(data.result)
      addToHistory(tagsToConvert, data.result)

      track('ai_convert_completed', {
        provider: prov,
        model_id: model || 'default',
        generation_duration_ms: Date.now() - startTime
      })
    } catch (err: any) {
      track('ai_convert_failed', {
        provider: prov,
        model_id: model || 'default',
        status,
        error_message: String(err?.message ?? err).slice(0, 200),
        generation_duration_ms: Date.now() - startTime
      })
      // Inline only, no toast.
      setError(err.message)
    } finally {
      setIsLoading(false)
    }
  }

  useEffect(() => {
    if (tags && isOpen && tags !== lastConvertedTagsRef.current) {
      setIsPulseActive(true)
      const timer = setTimeout(() => setIsPulseActive(false), 600)

      handleConvert(tags)

      return () => clearTimeout(timer)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tags, isOpen])

  const handleSaveSettings = () => {
    saveSettings({ provider: tempProvider, apiKey: tempApiKey, customModel: tempCustomModel, remember: tempRemember })
    toast({
      title: t('aiConvert.settingsSaved'),
      description: tempRemember
        ? t('aiConvert.settingsSavedRemembered')
        : t('aiConvert.settingsSavedSession'),
    })
    setSettingsOpen(false)
  }

  const handleCopy = async () => {
    if (result) await copyWithToast(result, triggerCopyFeedback)
  }

  const hasModelCatalog = (PROVIDER_MODELS[tempProvider]?.length ?? 0) > 0

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          key="ai-convert-footer"
          initial={shouldReduceMotion ? { opacity: 0 } : { y: 200, opacity: 0, scale: 0.95 }}
          // Always settle y and scale: shouldReduceMotion can turn on after the first frame (it reads
          // the viewport in an effect), and an opacity-only target would leave the footer half off-screen.
          animate={{ y: 0, opacity: 1, scale: 1 }}
          exit={shouldReduceMotion ? { opacity: 0 } : { y: 200, opacity: 0, scale: 0.95 }}
          transition={shouldReduceMotion ? { duration: 0.15 } : {
            type: "spring",
            stiffness: 200,
            damping: 25,
            mass: 0.8
          }}
          className={`fixed bottom-6 left-0 right-0 mx-auto z-50 w-[95%] max-w-3xl border shadow-2xl rounded-2xl overflow-hidden ring-1 ring-foreground/5 ${shouldReduceMotion ? "bg-background/95" : "bg-background/85 backdrop-blur-xl"}`}
          style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
        >
          {!shouldReduceMotion && (
            <div className="absolute inset-0 z-[-1] overflow-hidden rounded-2xl pointer-events-none">
              <div
                className="absolute inset-0 opacity-80 bg-[radial-gradient(circle_at_50%_0%,color-mix(in_oklab,var(--primary)_14%,transparent)_0%,transparent_65%)]"
              />
            </div>
          )}

          <div className="p-3 sm:p-4 flex flex-col gap-3">
            {/* Kept in the DOM (sr-only) so a token is produced non-interactively for the free provider. */}
            {isTurnstileEnabled() && settings.provider === 'cloudflare' && (
              <Turnstile onVerify={setTurnstileToken} className="sr-only" />
            )}
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="p-1.5 bg-primary/10 rounded-lg text-primary-text border border-primary/20">
                  <Sparkles className="h-4 w-4" aria-hidden="true" />
                </div>
                <span className="font-bold text-sm sm:text-base">
                  {t('aiConvert.title')}
                </span>

                {settings.provider === 'cloudflare' ? (
                  <span
                    className={cn(
                      'text-[10px] px-2 py-0.5 rounded-full font-semibold tabular-nums transition-colors',
                      dailyRemaining === null
                        ? 'bg-muted/60 text-muted-foreground border border-border/40'
                        : dailyRemaining === 0
                        ? 'bg-destructive/15 text-destructive-text border border-destructive/30'
                        : dailyRemaining <= 3
                        ? 'bg-warning-soft text-warning-text border border-warning-border'
                        : 'bg-success-soft text-success-text border border-success-border'
                    )}
                    title={
                      dailyRemaining !== null
                        ? t('aiConvert.freeRemainingTitle', { count: dailyRemaining })
                        : t('aiConvert.freeTierTitle')
                    }
                  >
                    {dailyRemaining !== null
                      ? t('aiConvert.freeRemaining', { count: dailyRemaining })
                      : t('aiConvert.freePerDay')}
                  </span>
                ) : (
                  <span
                    className="text-[10px] px-2 py-0.5 rounded-full font-semibold bg-primary/10 text-primary-text border border-primary/25 transition-colors"
                    title={t('aiConvert.ownKeyTitle', { provider: settings.provider })}
                  >
                    {t('aiConvert.ownKeyBadge', { provider: PROVIDER_DISPLAY_NAMES[settings.provider] ?? settings.provider })}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2">
                <Sheet>
                  <SheetTrigger asChild>
                    <Button
                      variant="outline"
                      size="sm"
                      className={HEADER_BUTTON_CLASS}
                      aria-label={t('aiConvert.viewHistory')}
                      title={t('aiConvert.viewHistory')}
                    >
                      <History className="w-3.5 h-3.5 mr-1.5" aria-hidden="true" />
                      {t('toolbar.history')}
                    </Button>
                  </SheetTrigger>
                  <SheetContent className="w-full sm:max-w-md flex flex-col h-full border-border/50 shadow-2xl p-0">
                    <SheetHeader className="p-4 sm:p-6 pb-0 border-b border-border/40 bg-gradient-to-r from-primary/5 to-transparent">
                      <div className="flex items-center justify-between">
                        <div>
                          <SheetTitle className="flex items-center gap-2 text-primary-text">
                            <History className="w-5 h-5" />
                            {t('aiConvert.historyTitle')}
                          </SheetTitle>
                          <SheetDescription className="mt-1">
                            {t('aiConvert.historyDesc')}
                          </SheetDescription>
                        </div>
                        {history.length > 0 && (
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={clearHistory}
                            className="text-muted-foreground hover:text-destructive-text hover:bg-destructive/10"
                            title={t('aiConvert.clearHistory')}
                          >
                            <Trash2 className="w-4 h-4" />
                          </Button>
                        )}
                      </div>
                    </SheetHeader>
                    <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4">
                      {history.length === 0 ? (
                        <div className="flex flex-col items-center justify-center h-full text-faint-foreground gap-3">
                          <History className="w-10 h-10 opacity-20" />
                          <p className="text-sm">{t('aiConvert.historyEmpty')}</p>
                        </div>
                      ) : (
                        history.map((item) => (
                          <div key={item.id} className="relative rounded-xl border border-border/60 bg-secondary/15 p-4 flex flex-col gap-3 group transition-colors hover:border-primary/30 hover:bg-secondary/30">
                            <div className="text-[10px] text-muted-foreground uppercase font-bold tracking-wider truncate flex justify-between items-center">
                              <span>{t('aiConvert.originalTags')}</span>
                              <span><ClientFormattedDate timestamp={item.timestamp} /></span>
                            </div>
                            <p className="text-xs text-muted-foreground line-clamp-2" title={item.tags}>
                              {item.tags}
                            </p>
                            <div className="h-px bg-border/40 w-full" />
                            <p className="text-sm text-foreground whitespace-pre-wrap">
                              {item.result}
                            </p>
                            <div className="absolute top-3 right-3 opacity-0 group-hover:opacity-100 transition-opacity">
                              {comfy.enabled ? (
                                <Button
                                  size="sm"
                                  variant="secondary"
                                  className="h-7 px-2 text-xs"
                                  onClick={() => void sendHistoryItem(item.result)}
                                  disabled={comfy.sending}
                                  aria-label={t('aiConvert.sendThisPrompt')}
                                >
                                  <Send className="w-3 h-3 mr-1" aria-hidden="true" />
                                  {t('card.send')}
                                </Button>
                              ) : (
                                <Button
                                  size="sm"
                                  variant="secondary"
                                  className="h-7 px-2 text-xs"
                                  onClick={() => copyWithToast(item.result)}
                                >
                                  <Copy className="w-3 h-3 mr-1" />
                                  {t('common.copy')}
                                </Button>
                              )}
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  </SheetContent>
                </Sheet>

                {/* closeOnScroll off: the footer is fixed, so the trigger never moves with the page. */}
                <Popover open={settingsOpen} onOpenChange={setSettingsOpen} closeOnScroll={false}>
                  <PopoverTrigger asChild>
                    <Button
                      variant="outline"
                      size="sm"
                      className={HEADER_BUTTON_CLASS}
                      aria-label={t('aiConvert.settingsTitle')}
                      title={t('aiConvert.settingsTitle')}
                    >
                      <Settings2 className="w-3.5 h-3.5 mr-1.5" aria-hidden="true" />
                      {t('aiConvert.settings')}
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent className="w-80 p-0 overflow-hidden border-border/50 shadow-2xl" align="end" sideOffset={8}>
                    <div className="bg-gradient-to-r from-primary/10 to-transparent p-3 border-b border-border/40 flex items-center gap-2">
                      <Sparkles className="w-4 h-4 text-primary-text" aria-hidden="true" />
                      <span className="text-sm font-semibold text-primary-text">{t('aiConvert.settingsTitle')}</span>
                    </div>

                    <div className="p-4 space-y-4">
                      <div className="space-y-1.5">
                        <Label className={FIELD_LABEL_CLASS}>{t('aiConvert.provider')}</Label>
                        <Select value={tempProvider} onValueChange={(v) => { setTempProvider(v as LLMProvider); setTempModelSelection(''); setTempCustomModel('') }}>
                          <SelectTrigger className="h-9 rounded-lg bg-background text-xs">
                            <SelectValue placeholder={t('aiConvert.selectProvider')} />
                          </SelectTrigger>
                          <SelectContent>
                            {PROVIDER_OPTIONS.map((p) => (
                              <SelectItem key={p.value} value={p.value}><span className="flex items-center gap-2"><ProviderIcon provider={p.value} /> {p.value === 'cloudflare' ? t('aiConvert.provider.cloudflareFree') : p.label}</span></SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        {tempProvider === 'cloudflare' && (
                          <p className="text-[10px] text-muted-foreground mt-1 bg-secondary/40 p-2 rounded border border-border/30">
                            {t('aiConvert.freeProviderNote')}
                          </p>
                        )}
                      </div>

                      {tempProvider !== 'cloudflare' && (
                        <div className="space-y-4 pt-3 border-t border-border/30">
                          <div className="space-y-1.5">
                            <Label className={FIELD_LABEL_CLASS}>{t('aiConvert.apiKey')}</Label>
                            <Input
                              type="password"
                              name="llm-api-key"
                              autoComplete="off"
                              placeholder={t('aiConvert.apiKeyPlaceholder', { provider: tempProvider })}
                              value={tempApiKey}
                              onChange={(e) => setTempApiKey(e.target.value)}
                              className="h-9 rounded-lg bg-background text-xs"
                            />
                            <p className="text-[10px] text-warning-text/80 flex items-center gap-1 mt-0.5">
                              <AlertCircle className="w-3 h-3 shrink-0" aria-hidden="true" />
                              {tempRemember
                                ? t('aiConvert.keyStored')
                                : t('aiConvert.keySessionOnly')}
                            </p>
                            <label className="flex items-center gap-2 mt-2 cursor-pointer select-none">
                              <Checkbox
                                checked={tempRemember}
                                onCheckedChange={(checked) => setTempRemember(checked === true)}
                                className="h-3.5 w-3.5"
                              />
                              <span className="text-[10px] text-muted-foreground font-medium">
                                {t('aiConvert.rememberKey')}
                              </span>
                            </label>
                          </div>
                          <div className="space-y-1.5">
                            <Label className={FIELD_LABEL_CLASS}>{t('aiConvert.model')}</Label>
                            {hasModelCatalog && (
                              <Select
                                value={tempModelSelection}
                                onValueChange={(v) => {
                                  setTempModelSelection(v)
                                  setTempCustomModel(v === 'custom' ? '' : v)
                                }}
                              >
                                <SelectTrigger className="h-9 rounded-lg bg-background text-xs">
                                  <SelectValue placeholder={t('aiConvert.selectModel')} />
                                </SelectTrigger>
                                <SelectContent>
                                  {PROVIDER_MODELS[tempProvider].map((m) => (
                                    <SelectItem key={m.id} value={m.id} className="text-xs">
                                      <span className="flex items-center gap-1.5">
                                        {m.label}
                                        {m.tag && (
                                          <span className={cn(
                                            'text-[10px] px-1.5 py-0 rounded-full font-bold uppercase tracking-wide',
                                            m.tag === 'recommended' && 'bg-primary/15 text-primary-text',
                                            m.tag === 'best'        && 'bg-mode-convert-soft text-mode-convert-text',
                                            m.tag === 'fastest'     && 'bg-success-soft text-success-text',
                                            m.tag === 'free'        && 'bg-info-soft text-info-text',
                                          )}>
                                            {t(MODEL_TAG_KEYS[m.tag])}
                                          </span>
                                        )}
                                      </span>
                                    </SelectItem>
                                  ))}
                                  <SelectItem value="custom" className="text-xs text-muted-foreground">
                                    {t('aiConvert.customModelOption')}
                                  </SelectItem>
                                </SelectContent>
                              </Select>
                            )}
                            {(!hasModelCatalog || tempModelSelection === 'custom') && (
                              <Input
                                type="text"
                                name="llm-custom-model"
                                autoComplete="off"
                                placeholder={hasModelCatalog
                                  ? t('aiConvert.modelPlaceholder')
                                  : t('aiConvert.customModelPlaceholder')}
                                value={tempCustomModel}
                                onChange={(e) => setTempCustomModel(e.target.value)}
                                className={hasModelCatalog ? "h-9 rounded-lg bg-background text-xs mt-1.5" : "h-9 rounded-lg bg-background text-xs"}
                              />
                            )}
                          </div>
                        </div>
                      )}

                      <Button
                        className="w-full h-9 rounded-lg bg-primary text-xs font-semibold"
                        onClick={handleSaveSettings}
                        disabled={isLoading}
                      >
                        {isLoading ? (
                          <>
                            <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" aria-hidden="true" />
                            {t('aiConvert.saving')}
                          </>
                        ) : t('aiConvert.saveSettings')}
                      </Button>
                    </div>
                  </PopoverContent>
                </Popover>

                <Button
                  variant="ghost"
                  size="icon"
                  onClick={onExit}
                  aria-label={t('aiConvert.closeAria')}
                  className="h-8 w-8 rounded-full hover:bg-muted"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </Button>
              </div>
            </div>

            <motion.div
              animate={isPulseActive && !shouldReduceMotion ? {
                scale: [1, 1.015, 1]
              } : {}}
              transition={{ duration: 0.5 }}
              className={`relative rounded-xl border ${isPulseActive ? "border-primary/60" : "border-border/60"} bg-secondary/15 min-h-[90px] max-h-[160px] flex flex-col overflow-hidden transition-colors duration-300`}
            >
              <div
                className="flex-1 overflow-y-auto p-4 pb-2"
                aria-live="polite"
                aria-atomic="true"
              >
                {isLoading ? (
                  <div className="flex flex-col items-center justify-center gap-2 py-4">
                    <div className="rounded-full bg-primary/10 p-2">
                      <Loader2 className="w-4 h-4 animate-spin text-primary-text" aria-hidden="true" />
                    </div>
                    <span className="text-xs text-muted-foreground animate-pulse font-medium">{t('aiConvert.translating')}</span>
                  </div>
                ) : error ? (
                  <div className="text-destructive-text font-medium p-3 bg-destructive/10 border border-destructive/20 rounded-lg text-xs whitespace-pre-wrap" role="alert">
                    {error}
                  </div>
                ) : hasConverted ? (
                  <p className="whitespace-pre-wrap break-words leading-relaxed text-sm select-text font-sans">
                    {result}
                  </p>
                ) : (
                  <div className="flex flex-col items-center justify-center py-6 text-center text-faint-foreground select-none">
                    <Sparkles
                      className="h-6 w-6 text-primary-text/30 mb-1.5"
                      aria-hidden="true"
                    />
                    <p className="text-xs italic">{t('aiConvert.empty')}</p>
                  </div>
                )}
              </div>

              {/* Pinned under the text so the buttons never overlap it. */}
              {(hasConverted || error) && !isLoading && (
                <div className="flex justify-end gap-2 px-3 pb-3 pt-1 shrink-0">
                  <ComfyInlineJobPresence show={comfy.enabled && (comfy.job !== null || comfy.sending)}>
                    <ComfyInlineJob
                      jobId={comfy.job?.jobId ?? null}
                      api={comfy.job?.api ?? null}
                      launching={comfy.sending}
                      onDismiss={comfy.dismiss}
                      returnFocus={focusSend}
                    />
                  </ComfyInlineJobPresence>
                  <Button
                    variant="outline"
                    size="sm"
                    className={HEADER_BUTTON_CLASS}
                    onClick={() => handleConvert(tags)}
                    aria-label={t('aiConvert.regenerateAria')}
                    title={t('aiConvert.regenerateAria')}
                  >
                    <RefreshCw className="w-3.5 h-3.5 mr-1.5" aria-hidden="true" />
                    {t('aiConvert.regenerate')}
                  </Button>
                  {!error && comfy.enabled && (
                    <Button
                      ref={sendRef}
                      size="sm"
                      onClick={() => void comfy.send(result, handleCopy)}
                      disabled={!result}
                      aria-busy={comfy.sending || undefined}
                      aria-label={t('card.sendToComfy')}
                      className="h-8 px-3 rounded-lg text-xs font-bold transition-colors shadow-sm bg-primary hover:bg-primary/90 text-primary-foreground"
                    >
                      <SendGlyph sending={comfy.sending} className="w-3.5 h-3.5 mr-1 [&_svg]:size-full!" />
                      {t('card.send')}
                    </Button>
                  )}
                  {!error && !comfy.enabled && (
                    <Button
                      size="sm"
                      onClick={handleCopy}
                      disabled={!result}
                      className={cn(
                        "h-8 px-3 rounded-lg text-xs font-bold transition-colors shadow-sm",
                        isCopied
                          ? "bg-success hover:bg-success/90 text-success-foreground"
                          : "bg-primary hover:bg-primary/90 text-primary-foreground"
                      )}
                    >
                      {isCopied ? (
                        <>
                          <Check className="w-3.5 h-3.5 mr-1 stroke-[2.5px]" aria-hidden="true" />
                          {t('aiConvert.copied')}
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5 mr-1" aria-hidden="true" />
                          {t('common.copy')}
                        </>
                      )}
                    </Button>
                  )}
                </div>
              )}
            </motion.div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}

export const AiConvertStickyFooter = memo(AiConvertStickyFooterComponent)
