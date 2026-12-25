"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { Check, Crosshair, Loader2, MousePointerClick, Sparkles } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { tCurrent, useI18n } from "@/lib/i18n/use-i18n"
import { cn } from "@/lib/utils"

const TARGET_ORIGIN = "*"

// Dev-only logging; the extension's own dev flag lives in the parent frame and isn't reachable here.
function wlog(...args: unknown[]) {
  if (process.env.NODE_ENV !== "production") console.log("%c[TargetWizard]", "color:#f59e0b;font-weight:bold", ...args)
}

/** targetKind understood by extension/sidepanel/07-targeting.js's startTargeting(targetKind). */
type TargetKind = "prompt" | "generate" | "queue" | "width" | "height"

/** Mirrors the TARGET_STATUS values the sidepanel host emits. */
type StepState = "idle" | "arming" | "waiting" | "selected" | "error"

interface WizardStep {
  /** "resolution" is a placeholder: that step targets its subKinds instead. */
  kind: TargetKind | "resolution"
  title: string
  description: string
  subKinds?: { kind: TargetKind; label: string }[]
}

const STEPS: WizardStep[] = [
  {
    kind: "prompt",
    get title() { return tCurrent("target.step.prompt.title") },
    get description() { return tCurrent("target.step.prompt.desc") },
  },
  {
    kind: "generate",
    get title() { return tCurrent("target.step.generate.title") },
    get description() { return tCurrent("target.step.generate.desc") },
  },
  {
    kind: "queue",
    get title() { return tCurrent("target.step.queue.title") },
    get description() { return tCurrent("target.step.queue.desc") },
  },
  {
    kind: "resolution",
    get title() { return tCurrent("target.step.resolution.title") },
    get description() { return tCurrent("target.step.resolution.desc") },
    subKinds: [
      { kind: "width", get label() { return tCurrent("target.step.width") } },
      { kind: "height", get label() { return tCurrent("target.step.height") } },
    ],
  },
]

interface SiteProfileStatus {
  origin: string | null
  builtin: boolean
  promptConfigured: boolean
  generateConfigured: boolean
  widthConfigured: boolean
  heightConfigured: boolean
  /** The page has a LiteGraph graph (e.g. SeaArt's ComfyUI canvas) whose width/height widgets are
   *  painted on a <canvas>: nothing to Target, the extension sets the widget values directly. */
  liteGraphResolutionAvailable: boolean
  queueLevel: 0 | 1 | 2
  queueMode: "none" | "button" | "container"
  hasBusySignal: boolean
  concurrencyLimit: number
  unlimited: boolean
}

type SelectedInfo = { tag?: string; text?: string; placeholder?: string }

function parseSiteProfileStatus(data: any): SiteProfileStatus {
  return {
    origin: data.origin ?? null,
    builtin: !!data.builtin,
    promptConfigured: !!data.promptConfigured,
    generateConfigured: !!data.generateConfigured,
    widthConfigured: !!data.widthConfigured,
    heightConfigured: !!data.heightConfigured,
    liteGraphResolutionAvailable: !!data.liteGraphResolutionAvailable,
    queueLevel: data.queueLevel ?? 0,
    queueMode: data.queueMode ?? "none",
    hasBusySignal: !!data.hasBusySignal,
    concurrencyLimit: typeof data.concurrencyLimit === "number" ? data.concurrencyLimit : 1,
    unlimited: !!data.unlimited,
  }
}

function requestSiteProfileStatus() {
  window.parent.postMessage({ type: "REQUEST_SITE_PROFILE_STATUS" }, TARGET_ORIGIN)
}

/**
 * True when a message comes from our embedding parent (the sidepanel wrapper). Firefox uses
 * `moz-extension://`, never `chrome-extension://`, so both schemes must be accepted.
 */
function isTrustedSidepanelMessage(event: MessageEvent): boolean {
  if (event.source !== window.parent) return false
  if (typeof event.origin !== "string") return false
  return (
    event.origin.startsWith("chrome-extension://") ||
    event.origin.startsWith("moz-extension://") ||
    event.origin === window.location.origin
  )
}

/** What was actually picked, so a checkmark is never the only sign the right element was chosen. */
function SelectedEvidence({ info, className }: { info: SelectedInfo; className: string }) {
  return (
    <div className={className}>
      {tCurrent("target.selected")} <code className="font-mono">{`<${(info.tag || "element").toLowerCase()}>`}</code>
      {info.text && <> &ldquo;{info.text}&rdquo;</>}
      {!info.text && info.placeholder && <> {tCurrent("target.placeholder")} &ldquo;{info.placeholder}&rdquo;</>}
    </div>
  )
}

/** Status pill for the active tab's SiteProfile; opens the setup wizard on click. */
export function SiteTargetStatusBadge({ onOpenWizard }: { onOpenWizard: () => void }) {
  const { locale } = useI18n()
  const [status, setStatus] = useState<SiteProfileStatus | null>(null)

  useEffect(() => {
    function handleMessage(event: MessageEvent) {
      if (!isTrustedSidepanelMessage(event)) return
      if (!event.data || event.data.type !== "SITE_PROFILE_STATUS") return
      wlog("[Badge] received SITE_PROFILE_STATUS", event.data)
      setStatus(parseSiteProfileStatus(event.data))
    }
    window.addEventListener("message", handleMessage)
    wlog("[Badge] mounted — requesting initial SITE_PROFILE_STATUS")
    requestSiteProfileStatus()
    return () => window.removeEventListener("message", handleMessage)
  }, [])

  const { label, tone } = useMemo(() => {
    if (!status || !status.origin) return { label: tCurrent("target.status.noPage"), tone: "muted" as const }
    if (status.builtin) return { label: tCurrent("target.status.defaults"), tone: "info" as const }
    if (status.promptConfigured && status.generateConfigured) {
      return { label: tCurrent(status.queueLevel === 2 ? "target.status.fully" : "target.status.configured"), tone: "success" as const }
    }
    if (status.promptConfigured) return { label: tCurrent("target.status.promptOnly"), tone: "warning" as const }
    return { label: tCurrent("target.status.notConfigured"), tone: "muted" as const }
  }, [status, locale])

  return (
    <Button
      type="button"
      variant="outline"
      onClick={onOpenWizard}
      title={tCurrent("target.badgeTitle")}
      className={cn(
        "h-6 px-2.5 rounded-full text-[11px] gap-1.5 shadow-sm border-dashed",
        tone === "success" && "border-success-border text-success-text",
        tone === "warning" && "border-warning-border text-warning-text",
        tone === "info" && "border-info-border text-info-text",
        tone === "muted" && "text-muted-foreground"
      )}
    >
      <Sparkles className="w-3 h-3" />
      {label}
    </Button>
  )
}

/**
 * Step-by-step setup: each step drives the sidepanel host's Target flow with one targetKind and
 * shows live TARGET_STATUS feedback. The choices persist in the site's SiteProfile.
 */
export function TargetSetupWizard({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  useI18n()
  const [activeStep, setActiveStep] = useState(0)
  const [stepStates, setStepStates] = useState<Record<TargetKind, StepState>>({
    prompt: "idle",
    generate: "idle",
    queue: "idle",
    width: "idle",
    height: "idle",
  })
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [status, setStatus] = useState<SiteProfileStatus | null>(null)
  const [selectedInfo, setSelectedInfo] = useState<Record<TargetKind, SelectedInfo | null>>({
    prompt: null,
    generate: null,
    queue: null,
    width: null,
    height: null,
  })
  const [captureStage, setCaptureStage] = useState<"idle" | "awaiting_idle" | "awaiting_busy" | "done">("idle")
  const [captureMessage, setCaptureMessage] = useState<string | null>(null)
  // Simultaneous generations before the queue counts as busy (queue.concurrencyLimit). Parallel
  // queues (TensorArt) need more than 1; strict single-slot ones (SeaArt) keep 1. Sent on blur/Enter.
  const [concurrencyInput, setConcurrencyInput] = useState("1")
  const concurrencyHydratedRef = useRef(false)
  // "No wait": skips all queue waiting for this site; turning it off restores the numeric limit.
  const [unlimitedInput, setUnlimitedInput] = useState(false)

  const refreshStatus = useCallback(() => {
    wlog("[Wizard] refreshStatus() → requesting SITE_PROFILE_STATUS")
    requestSiteProfileStatus()
  }, [])

  useEffect(() => {
    if (!open) return
    wlog("[Wizard] opened — refreshing status")
    refreshStatus()
    concurrencyHydratedRef.current = false
  }, [open, refreshStatus])

  // Hydrate once per open, so later status refreshes (after every selection) don't overwrite edits.
  useEffect(() => {
    if (!open || !status || concurrencyHydratedRef.current) return
    setConcurrencyInput(String(status.concurrencyLimit))
    setUnlimitedInput(status.unlimited)
    concurrencyHydratedRef.current = true
  }, [open, status])

  useEffect(() => {
    function handleMessage(event: MessageEvent) {
      if (!isTrustedSidepanelMessage(event)) return
      if (!event.data) return

      if (event.data.type === "SITE_PROFILE_STATUS") {
        wlog("[Wizard] received SITE_PROFILE_STATUS", event.data)
        setStatus(parseSiteProfileStatus(event.data))
        return
      }

      if (event.data.type !== "TARGET_STATUS") return
      const { state, detail } = event.data
      // The resolution step always sends an explicit width/height targetKind; "prompt" is only a fallback.
      const stepKind = STEPS[activeStep].kind
      const kind: TargetKind = detail?.targetKind ?? (stepKind === "resolution" ? "prompt" : stepKind)
      wlog(`[Wizard] received TARGET_STATUS state="${state}" kind="${kind}"`, detail)

      switch (state) {
        case "arming":
          setStepStates((prev) => ({ ...prev, [kind]: "arming" }))
          setSelectedInfo((prev) => ({ ...prev, [kind]: null }))
          setErrorMessage(null)
          break
        case "waiting":
          setStepStates((prev) => ({ ...prev, [kind]: "waiting" }))
          break
        case "selected":
          setStepStates((prev) => ({ ...prev, [kind]: "selected" }))
          setSelectedInfo((prev) => ({
            ...prev,
            [kind]: {
              tag: detail?.tag,
              text: detail?.locator?.meta?.text || undefined,
              placeholder: detail?.placeholder || undefined,
            },
          }))
          setErrorMessage(null)
          wlog(`[Wizard]   selected for kind="${kind}": tag="${detail?.tag}" placeholder="${detail?.placeholder}"`)
          refreshStatus()
          break
        case "none":
        case "error":
          setStepStates((prev) => ({ ...prev, [kind]: "error" }))
          setErrorMessage(detail?.message || tCurrent("target.err.select"))
          wlog(`[Wizard]   ⚠ error/none for kind="${kind}": reason="${detail?.reason}" message="${detail?.message}"`)
          break
        case "cancelled":
          setStepStates((prev) => ({ ...prev, [kind]: "idle" }))
          break
        case "busy_signal_idle_captured":
          setCaptureStage("awaiting_busy")
          setCaptureMessage(tCurrent("target.capture.idleSaved"))
          wlog(`[Wizard]   busy signal idle snapshot captured, classCount=${detail?.classCount}`)
          break
        case "busy_signal_learned":
          setCaptureStage("done")
          setCaptureMessage(tCurrent("target.capture.learned"))
          wlog(`[Wizard]   busy signal learned: selector="${detail?.selector}" candidateCount=${detail?.candidateCount}`)
          refreshStatus()
          break
        default:
          break
      }
    }
    window.addEventListener("message", handleMessage)
    return () => window.removeEventListener("message", handleMessage)
  }, [activeStep, refreshStatus])

  const startStep = useCallback((kind: TargetKind) => {
    wlog(`[Wizard] startStep("${kind}") — posting QUEUE_ACTION target`)
    setErrorMessage(null)
    setStepStates((prev) => ({ ...prev, [kind]: "arming" }))
    window.parent.postMessage({ type: "QUEUE_ACTION", action: "target", targetKind: kind }, TARGET_ORIGIN)
  }, [])

  const captureBusySignal = useCallback((step: "idle" | "busy") => {
    wlog(`[Wizard] captureBusySignal("${step}") — posting QUEUE_ACTION capture_busy_signal`)
    setCaptureMessage(null)
    if (step === "idle") setCaptureStage("awaiting_idle")
    window.parent.postMessage({ type: "QUEUE_ACTION", action: "capture_busy_signal", step }, TARGET_ORIGIN)
  }, [])

  const commitConcurrencyLimit = useCallback((overrideUnlimited?: boolean) => {
    const parsed = Number.parseInt(concurrencyInput, 10)
    const value = Number.isFinite(parsed) && parsed > 0 ? parsed : 1
    const unlimited = overrideUnlimited ?? unlimitedInput
    setConcurrencyInput(String(value))
    wlog(`[Wizard] commitConcurrencyLimit(value=${value}, unlimited=${unlimited}) — posting QUEUE_ACTION set_concurrency_limit`)
    window.parent.postMessage({ type: "QUEUE_ACTION", action: "set_concurrency_limit", value, unlimited }, TARGET_ORIGIN)
  }, [concurrencyInput, unlimitedInput])

  // A switch has no "still typing" state, so it commits right away.
  const toggleUnlimited = useCallback((checked: boolean) => {
    setUnlimitedInput(checked)
    commitConcurrencyLimit(checked)
  }, [commitConcurrencyLimit])

  const current = STEPS[activeStep]
  const currentKind = current.kind as TargetKind
  const isResolutionStep = current.kind === "resolution"
  const currentState = isResolutionStep ? stepStates.width : stepStates[currentKind]
  const currentInfo = selectedInfo[currentKind]
  const isLastStep = activeStep === STEPS.length - 1
  const resolutionDone = (stepStates.width === "selected" && stepStates.height === "selected")
    || (!!status?.widthConfigured && !!status?.heightConfigured)
    || !!status?.liteGraphResolutionAvailable
  const canAdvance = current.kind === "queue" || isResolutionStep || currentState === "selected" || !!status?.builtin

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[420px]">
        <DialogHeader>
          <div className="flex items-center gap-2">
            <DialogTitle className="text-base font-bold">{tCurrent("target.title")}</DialogTitle>
            {status?.builtin && (
              <Badge variant="outline" className="text-[10px] px-1.5 py-0 h-5">
                {tCurrent("target.builtin")}
              </Badge>
            )}
          </div>
          <DialogDescription className="text-xs">
            {status?.origin
              ? tCurrent("target.configuring", { origin: status.origin })
              : tCurrent("target.openPage")}
          </DialogDescription>
        </DialogHeader>

        <div className="flex items-center gap-1.5" aria-label={tCurrent("target.stepOf", { step: activeStep + 1, total: STEPS.length })}>
          {STEPS.map((step, i) => {
            const done = step.kind === "resolution"
              ? resolutionDone
              : stepStates[step.kind] === "selected" || (step.kind === "queue" && (status?.queueLevel ?? 0) >= 2)
            return (
              <button
                key={step.kind}
                type="button"
                onClick={() => setActiveStep(i)}
                className={cn(
                  "flex-1 h-1.5 rounded-full transition-colors",
                  i === activeStep ? "bg-primary" : done ? "bg-success/70" : "bg-muted"
                )}
                aria-label={tCurrent("target.goStep", { step: i + 1, title: step.title })}
                aria-current={i === activeStep}
              />
            )
          })}
        </div>

        <div className="flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold">
              {tCurrent("target.stepOf", { step: activeStep + 1, total: STEPS.length })}: {current.title}
            </h3>
            {(isResolutionStep ? resolutionDone : currentState === "selected") && (
              <Badge className="text-[10px] px-1.5 py-0 h-5 gap-1 bg-success-soft text-success-text border-success-border">
                <Check className="w-2.5 h-2.5" /> {tCurrent("target.set")}
              </Badge>
            )}
          </div>
          <p className="text-xs text-muted-foreground leading-relaxed">{current.description}</p>

          {/* Built-in sites work without this step; say so instead of leaving a bare Start button. */}
          {status?.builtin && currentState === "idle" && current.kind !== "queue" && current.kind !== "resolution" && (
            <Alert className="py-2 border-info-border bg-info/5">
              <AlertDescription className="text-xs text-info-text">
                {tCurrent("target.builtinAlert")}
              </AlertDescription>
            </Alert>
          )}

          {errorMessage && (
            <Alert variant="destructive" className="py-2">
              <AlertDescription className="text-xs">{errorMessage}</AlertDescription>
            </Alert>
          )}

          <Button
            type="button"
            onClick={() => startStep(currentKind)}
            disabled={isResolutionStep || currentState === "arming" || currentState === "waiting"}
            variant={currentState === "selected" ? "outline" : "default"}
            className={cn("h-9 text-xs font-semibold gap-1.5", isResolutionStep && "hidden")}
          >
            {currentState === "arming" ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" /> {tCurrent("target.preparing")}
              </>
            ) : currentState === "waiting" ? (
              <>
                <MousePointerClick className="w-3.5 h-3.5 animate-nudge" /> {tCurrent("target.clickElement")}
              </>
            ) : currentState === "selected" ? (
              <>
                <Crosshair className="w-3.5 h-3.5" /> {tCurrent("target.reselect")}
              </>
            ) : (
              <>
                <Crosshair className="w-3.5 h-3.5" /> {tCurrent("target.start")}
              </>
            )}
          </Button>

          {isResolutionStep && status?.liteGraphResolutionAvailable && (
            <Alert className="py-2 border-info-border bg-info/5">
              <AlertDescription className="text-xs text-info-text">
                {tCurrent("target.liteGraph")}
              </AlertDescription>
            </Alert>
          )}

          {isResolutionStep && current.subKinds && !status?.liteGraphResolutionAvailable && (
            <div className="flex flex-col gap-2">
              {current.subKinds.map(({ kind: subKind, label }) => {
                const subState = stepStates[subKind]
                const subInfo = selectedInfo[subKind]
                return (
                  <div key={subKind} className="flex flex-col gap-1.5">
                    <Button
                      type="button"
                      onClick={() => startStep(subKind)}
                      disabled={subState === "arming" || subState === "waiting"}
                      variant={subState === "selected" ? "outline" : "default"}
                      className="h-9 text-xs font-semibold gap-1.5"
                    >
                      {subState === "arming" ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" /> {tCurrent("target.preparing")}
                        </>
                      ) : subState === "waiting" ? (
                        <>
                          <MousePointerClick className="w-3.5 h-3.5 animate-nudge" /> {tCurrent("target.clickField", { kind: label })}
                        </>
                      ) : subState === "selected" ? (
                        <>
                          <Check className="w-3.5 h-3.5" /> {label} — {tCurrent("target.reselect")}
                        </>
                      ) : (
                        <>
                          <Crosshair className="w-3.5 h-3.5" /> {label}
                        </>
                      )}
                    </Button>
                    {subState === "selected" && subInfo && (
                      <SelectedEvidence
                        info={subInfo}
                        className="rounded-md border border-success-border bg-success/5 px-2.5 py-1.5 text-[11px] text-success-text"
                      />
                    )}
                  </div>
                )
              })}
            </div>
          )}

          {!isResolutionStep && currentState === "selected" && currentInfo && (
            <SelectedEvidence
              info={currentInfo}
              className="rounded-md border border-success-border bg-success/5 px-2.5 py-2 text-[11px] text-success-text"
            />
          )}

          {/* Shown even without a queue container: Level 0/1 sites that run generations in parallel
              (e.g. TensorArt) would otherwise wait for no reason at the single-slot default. */}
          {current.kind === "queue" && (
            <div className="flex flex-col gap-3 rounded-lg border border-border/60 bg-muted/30 p-3">
              <div className="flex items-center justify-between gap-3">
                <div className="flex flex-col gap-0.5">
                  <Label htmlFor="wizard-unlimited-queue" className="text-xs font-medium">
                    {tCurrent("target.unlimitedTitle")}
                  </Label>
                  <p className="text-[11px] text-muted-foreground leading-relaxed">
                    {tCurrent("target.unlimitedHint")}
                  </p>
                </div>
                <Switch
                  id="wizard-unlimited-queue"
                  checked={unlimitedInput}
                  onCheckedChange={toggleUnlimited}
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="wizard-concurrency-limit" className="text-xs font-medium">
                  {tCurrent("target.concurrentTitle")}
                </Label>
                <p className="text-[11px] text-muted-foreground leading-relaxed">
                  {tCurrent("target.concurrentHint")}
                </p>
                <Input
                  id="wizard-concurrency-limit"
                  type="number"
                  min={1}
                  step={1}
                  inputMode="numeric"
                  value={concurrencyInput}
                  onChange={(e) => setConcurrencyInput(e.target.value)}
                  onBlur={() => commitConcurrencyLimit()}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault()
                      commitConcurrencyLimit()
                    }
                  }}
                  disabled={unlimitedInput}
                  className="h-8 w-24 text-xs"
                />
              </div>
            </div>
          )}

          {current.kind === "queue" && currentState === "selected" && (
            <div className="flex flex-col gap-2 rounded-lg border border-border/60 bg-muted/30 p-3">
              <p className="text-xs font-medium">{tCurrent("target.teachTitle")}</p>
              <p className="text-[11px] text-muted-foreground leading-relaxed">
                {tCurrent("target.teachHint")}
              </p>
              <div className="flex gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => captureBusySignal("idle")}
                  disabled={captureStage === "awaiting_idle"}
                  className="h-7 text-[11px] flex-1"
                >
                  {tCurrent("target.captureIdle")}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => captureBusySignal("busy")}
                  disabled={captureStage !== "awaiting_busy"}
                  className="h-7 text-[11px] flex-1"
                >
                  {tCurrent("target.captureBusy")}
                </Button>
              </div>
              {captureMessage && (
                <p className={cn(
                  "text-[11px] leading-relaxed",
                  captureStage === "done" ? "text-success-text" : "text-muted-foreground"
                )}>
                  {captureMessage}
                </p>
              )}
              {status?.hasBusySignal && captureStage === "idle" && (
                <p className="text-[11px] text-success-text">
                  {tCurrent("target.alreadySaved")}
                </p>
              )}
            </div>
          )}
        </div>

        <DialogFooter className="flex-row items-center justify-between sm:justify-between gap-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="text-xs"
            disabled={activeStep === 0}
            onClick={() => setActiveStep((s) => Math.max(0, s - 1))}
          >
            {tCurrent("target.back")}
          </Button>
          {isLastStep ? (
            <Button type="button" size="sm" className="text-xs" onClick={() => onOpenChange(false)}>
              {tCurrent("target.done")}
            </Button>
          ) : (
            <Button
              type="button"
              size="sm"
              className="text-xs"
              disabled={!canAdvance}
              onClick={() => setActiveStep((s) => Math.min(STEPS.length - 1, s + 1))}
            >
              {tCurrent("target.next")}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
