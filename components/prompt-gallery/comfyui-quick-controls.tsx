"use client"

/**
 * Quick controls for the active ComfyUI workflow, next to the status chip:
 * LoRA strengths and on/off, model, steps, CFG, sampler, scheduler, batch,
 * seed, images per Send and the negative prompt. Values are kept apart from
 * the workflow (overrides) and applied when sending, so an update from
 * ComfyUI never loses them. Also shows whether the workflow is in step with
 * ComfyUI, what this ComfyUI is missing, and the node an error came from.
 */
import { useMemo, useRef, useState, type ReactNode } from "react"
import { AlertTriangle, ExternalLink, Minus, Plus, RefreshCw, RotateCcw, SlidersHorizontal, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Slider } from "@/components/ui/slider"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import { useComfyUISettings } from "@/hooks/use-comfyui-settings"
import { useComfyOverrides } from "@/hooks/use-comfy-overrides"
import { useComfyJobs } from "@/hooks/use-comfyui-job"
import { getLiveSync, useLiveSyncSnapshot } from "@/hooks/use-comfy-live-sync"
import type { MessageKey } from "@/lib/i18n"
import { tCurrent, useI18n } from "@/lib/i18n/use-i18n"
import { openComfyPanel } from "@/lib/comfyui/panel-request"
import { useObjectInfoCached } from "@/lib/comfyui/object-info-cache"
import {
  MAX_VARIATIONS,
  buildControls,
  conflictingOverrides,
  currentValue,
  effectiveControls,
  missingValues,
  overrideFor,
  withOverride,
  withoutOverride,
  type ComboControl,
  type Control,
  type LoraControl,
  type NumberControl,
  type OverrideSet,
} from "@/lib/comfyui/controls"
import type { SyncState } from "@/lib/comfyui/live-sync"
import { negativeRoleOf } from "@/lib/comfyui/roles"
import type { SavedComfyWorkflow } from "@/lib/comfyui/types"
import { cn } from "@/lib/utils"

const SYNC_COPY: Record<SyncState, { text: MessageKey; tone: "ok" | "warn" | "muted" }> = {
  synced: { text: "comfy.quick.sync.synced", tone: "ok" },
  changed: { text: "comfy.quick.sync.changed", tone: "warn" },
  "roles-broken": { text: "comfy.quick.sync.rolesBroken", tone: "warn" },
  offline: { text: "comfy.quick.sync.offline", tone: "muted" },
  local: { text: "comfy.quick.sync.local", tone: "muted" },
}

function round(n: number, step: number): number {
  const digits = Math.max(0, Math.min(4, Math.ceil(-Math.log10(step || 1))))
  return Number(n.toFixed(digits))
}

function fmt(n: number): string {
  return String(Number(n.toFixed(4)))
}

// --- Small parts -----------------------------------------------------------------

function ResetButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className="relative inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-muted-foreground transition-[color,background-color] duration-150 hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring after:absolute after:-inset-2"
    >
      <RotateCcw aria-hidden className="h-3.5 w-3.5" />
    </button>
  )
}

/** A slider and a number box sharing one value; the store is written when a drag ends or the box loses focus. */
function NumberField({
  label,
  value,
  spec,
  onCommit,
  disabled,
}: {
  label: string
  value: number
  spec: { min: number; max: number; step: number; integer: boolean }
  onCommit: (n: number) => void
  disabled?: boolean
}) {
  const [draft, setDraft] = useState<number | null>(null)
  const [text, setText] = useState<string | null>(null)
  const shown = draft ?? value
  // The slider's range is set from the value it opened with, so it doesn't move while dragging.
  // A value set from outside (Reset, a preset, a sync) that falls out of that range moves it.
  const [anchor, setAnchor] = useState(value)
  const rangeOf = (a: number) =>
    spec.integer ? Math.min(spec.max, Math.max(a * 3, 60)) : Math.min(spec.max, a <= 2 ? 2 : Math.max(a * 2, 10))
  const sliderMin = Math.max(spec.min, spec.integer ? 1 : 0)
  if (draft === null && value !== anchor && (value > rangeOf(anchor) || value < sliderMin)) setAnchor(value)
  const sliderMax = rangeOf(anchor)
  const showSlider = sliderMax > sliderMin && (sliderMax - sliderMin) / spec.step <= 2000
  const commit = (n: number) => {
    if (!Number.isFinite(n)) return
    const clamped = Math.min(spec.max, Math.max(spec.min, spec.integer ? Math.round(n) : round(n, spec.step)))
    onCommit(clamped)
  }
  return (
    <div className="flex min-w-0 flex-1 items-center gap-2">
      {showSlider && (
        <Slider
          aria-label={label}
          min={sliderMin}
          max={sliderMax}
          step={spec.step}
          value={[Math.min(sliderMax, Math.max(sliderMin, shown))]}
          onValueChange={([n]) => setDraft(n)}
          onValueCommit={([n]) => {
            setDraft(null)
            commit(n)
          }}
          disabled={disabled}
          className="min-w-0 flex-1"
        />
      )}
      <Input
        aria-label={showSlider ? tCurrent("comfy.quick.exactValue", { label }) : label}
        inputMode="decimal"
        value={text ?? fmt(shown)}
        onChange={(e) => setText(e.target.value)}
        onFocus={(e) => e.currentTarget.select()}
        onBlur={() => {
          if (text !== null) commit(Number(text.replace(",", ".")))
          setText(null)
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur()
          if (e.key === "Escape") {
            setText(null)
            e.currentTarget.blur()
          }
        }}
        disabled={disabled}
        className={cn("h-8 w-16 shrink-0 px-2 text-right text-xs tabular-nums", !showSlider && "ml-auto")}
      />
    </div>
  )
}

function Row({
  label,
  title,
  changed,
  onReset,
  problem,
  children,
}: {
  label: ReactNode
  title?: string
  changed: boolean
  onReset: () => void
  problem?: string | null
  children: ReactNode
}) {
  return (
    <div className={cn("flex flex-col gap-1 rounded-md px-2 py-1.5", problem && "bg-warning-soft ring-1 ring-warning-border")}>
      <div className="flex min-w-0 items-center gap-2">
        <span className={cn("min-w-0 shrink truncate text-xs", changed ? "font-medium text-primary-text" : "text-muted-foreground")} title={title}>
          {label}
        </span>
        {changed && <span className="sr-only">{tCurrent("comfy.quick.changedSr")}</span>}
        <span className="ml-auto flex shrink-0 items-center">{changed && <ResetButton label={tCurrent("comfy.quick.useWorkflowValue")} onClick={onReset} />}</span>
      </div>
      <div className="flex min-w-0 items-center gap-2">{children}</div>
      {problem && <p className="text-pretty text-xs text-foreground">{problem}</p>}
    </div>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-0.5">
      <h3 className="px-2 pb-0.5 text-xs font-semibold text-muted-foreground">{title}</h3>
      {children}
    </section>
  )
}

// --- Controls ---------------------------------------------------------------------

interface ControlProps<C extends Control> {
  control: C
  base: C | undefined
  set: OverrideSet
  workflow: SavedComfyWorkflow
  setCurrent: (s: OverrideSet) => boolean
  problem: string | null
}

/** "ComfyUI now has 0.7" when ComfyUI changed a value the quick bar also sets. */
function conflictNote(workflow: SavedComfyWorkflow, set: OverrideSet, control: Control): string | null {
  const o = overrideFor(set, control)
  if (!o || !conflictingOverrides(workflow.api, { values: [o] }).length) return null
  const now = currentValue(workflow.api, o)
  const shown =
    o.kind === "lora" && now && typeof now === "object"
      ? (now as { active: boolean; strength: number }).active
        ? fmt((now as { strength: number }).strength)
        : tCurrent("comfy.quick.off")
      : String(now)
  return tCurrent("comfy.quick.conflict", { value: shown })
}

function LoraRow({ control, base, set, workflow, setCurrent, problem }: ControlProps<LoraControl>) {
  const o = overrideFor(set, control)
  const baseState = { strength: base?.strength ?? control.strength, active: base?.active ?? control.active }
  const update = (next: { strength?: number; active?: boolean }) => {
    const strength = next.strength ?? (o?.kind === "lora" ? o.strength : undefined)
    const active = next.active ?? (o?.kind === "lora" ? o.active : undefined)
    const same = (strength === undefined || strength === baseState.strength) && (active === undefined || active === baseState.active)
    const target = { kind: "lora" as const, nodeId: control.nodeId, file: control.file }
    setCurrent(
      same
        ? withoutOverride(set, target)
        : withOverride(set, {
            ...target,
            source: control.source,
            ...(strength !== undefined && strength !== baseState.strength ? { strength } : {}),
            ...(active !== undefined && active !== baseState.active ? { active } : {}),
            base: baseState,
          }),
    )
  }
  const note = conflictNote(workflow, set, control)
  return (
    <Row
      label={control.label}
      title={control.file}
      changed={!!o}
      onReset={() => setCurrent(withoutOverride(set, { kind: "lora", nodeId: control.nodeId, file: control.file }))}
      problem={problem ?? note}
    >
      <Switch
        checked={control.active}
        onCheckedChange={(active) => update({ active })}
        aria-label={control.label}
        className="shrink-0"
      />
      <NumberField
        label={tCurrent("comfy.quick.loraStrength", { label: control.label })}
        value={control.strength}
        spec={control.spec}
        disabled={!control.active}
        onCommit={(strength) => update({ strength, ...(strength !== 0 && !control.active ? { active: true } : {}) })}
      />
    </Row>
  )
}

function NumberRow({ control, base, set, workflow, setCurrent, problem }: ControlProps<NumberControl>) {
  const o = overrideFor(set, control)
  const baseValue = base?.value ?? control.value
  return (
    <Row
      label={control.label}
      title={`${control.nodeTitle} · ${control.input}`}
      changed={!!o}
      onReset={() => setCurrent(withoutOverride(set, { kind: "input", nodeId: control.nodeId, input: control.input }))}
      problem={problem ?? conflictNote(workflow, set, control)}
    >
      <NumberField
        label={control.label}
        value={control.value}
        spec={control.spec}
        onCommit={(value) =>
          setCurrent(
            value === baseValue
              ? withoutOverride(set, { kind: "input", nodeId: control.nodeId, input: control.input })
              : withOverride(set, { kind: "input", nodeId: control.nodeId, input: control.input, value, base: baseValue }),
          )
        }
      />
    </Row>
  )
}

function ComboRow({ control, base, set, workflow, setCurrent, problem }: ControlProps<ComboControl>) {
  const o = overrideFor(set, control)
  const baseValue = base?.value ?? control.value
  const options = control.options
  const missing = options !== null && !options.includes(control.value)
  return (
    <Row
      label={control.label}
      title={`${control.nodeTitle} · ${control.input}`}
      changed={!!o}
      onReset={() => setCurrent(withoutOverride(set, { kind: "input", nodeId: control.nodeId, input: control.input }))}
      problem={problem ?? (missing ? tCurrent("comfy.quick.missingOption", { value: control.value }) : conflictNote(workflow, set, control))}
    >
      <Select
        value={control.value}
        disabled={!options}
        onValueChange={(value) =>
          setCurrent(
            value === baseValue
              ? withoutOverride(set, { kind: "input", nodeId: control.nodeId, input: control.input })
              : withOverride(set, { kind: "input", nodeId: control.nodeId, input: control.input, value, base: baseValue }),
          )
        }
      >
        <SelectTrigger aria-label={control.label} className="h-8 min-w-0 flex-1 text-xs" title={options ? undefined : tCurrent("comfy.quick.connectToChange")}>
          <SelectValue>{control.value}</SelectValue>
        </SelectTrigger>
        <SelectContent className="max-h-72">
          {(options ?? [control.value]).map((opt) => (
            <SelectItem key={opt} value={opt} className="text-xs">
              {opt}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Row>
  )
}

function ControlView(props: ControlProps<Control>) {
  const { control } = props
  if (control.type === "lora") return <LoraRow {...(props as ControlProps<LoraControl>)} />
  if (control.type === "number") return <NumberRow {...(props as ControlProps<NumberControl>)} />
  return <ComboRow {...(props as ControlProps<ComboControl>)} />
}

// --- Seed, images per Send, negative prompt --------------------------------------

function SeedRow({ set, setCurrent, randomByDefault }: { set: OverrideSet; setCurrent: (s: OverrideSet) => boolean; randomByDefault: boolean }) {
  const fixed = set.seed !== undefined
  const [text, setText] = useState<string | null>(null)
  const setSeed = (seed: number | undefined) => {
    const next = { ...set }
    if (seed === undefined) delete next.seed
    else next.seed = seed
    setCurrent(next)
  }
  return (
    <Row label={tCurrent("comfy.quick.seed")} changed={fixed} onReset={() => setSeed(undefined)}>
      <div role="radiogroup" aria-label={tCurrent("comfy.quick.seed")} className="inline-flex shrink-0 rounded-md bg-muted p-0.5 text-xs">
        {[
          { key: "random", label: randomByDefault ? tCurrent("comfy.quick.newEachTime") : tCurrent("comfy.quick.workflowSeed"), on: !fixed },
          { key: "fixed", label: tCurrent("comfy.quick.fixed"), on: fixed },
        ].map((opt) => (
          <button
            key={opt.key}
            type="button"
            role="radio"
            aria-checked={opt.on}
            onClick={() => setSeed(opt.key === "fixed" ? (set.seed ?? Math.floor(Math.random() * 2 ** 32)) : undefined)}
            className={cn(
              "h-7 rounded px-2.5 transition-[background-color,color] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              opt.on ? "bg-background font-medium text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
            )}
          >
            {opt.label}
          </button>
        ))}
      </div>
      {fixed && (
        <Input
          aria-label={tCurrent("comfy.quick.fixedSeed")}
          inputMode="numeric"
          value={text ?? String(set.seed)}
          onChange={(e) => setText(e.target.value)}
          onBlur={() => {
            const n = Number(text)
            if (text !== null && Number.isSafeInteger(n) && n >= 0) setSeed(n)
            setText(null)
          }}
          onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
          className="h-8 min-w-0 flex-1 px-2 text-right text-xs tabular-nums"
        />
      )}
    </Row>
  )
}

function VariationsRow({ set, setCurrent }: { set: OverrideSet; setCurrent: (s: OverrideSet) => boolean }) {
  const n = set.variations ?? 1
  const change = (next: number) => {
    const s = { ...set }
    if (next <= 1) delete s.variations
    else s.variations = Math.min(MAX_VARIATIONS, next)
    setCurrent(s)
  }
  return (
    <Row label={tCurrent("comfy.quick.imagesPerSend")} changed={n > 1} onReset={() => change(1)}>
      <div className="flex items-center gap-1">
        <Button type="button" variant="outline" size="icon" className="h-8 w-8" aria-label={tCurrent("comfy.quick.oneFewer")} disabled={n <= 1} onClick={() => change(n - 1)}>
          <Minus aria-hidden className="h-3.5 w-3.5" />
        </Button>
        <span aria-live="polite" className="w-6 text-center text-sm tabular-nums">
          {n}
        </span>
        <Button type="button" variant="outline" size="icon" className="h-8 w-8" aria-label={tCurrent("comfy.quick.oneMore")} disabled={n >= MAX_VARIATIONS} onClick={() => change(n + 1)}>
          <Plus aria-hidden className="h-3.5 w-3.5" />
        </Button>
      </div>
      <span className="text-xs text-muted-foreground">{n > 1 ? tCurrent("comfy.quick.ownSeed") : ""}</span>
    </Row>
  )
}

function NegativeRow({ workflow, set, setCurrent }: { workflow: SavedComfyWorkflow; set: OverrideSet; setCurrent: (s: OverrideSet) => boolean }) {
  const ref = useMemo(() => negativeRoleOf(workflow), [workflow])
  const own = ref ? workflow.api[ref.nodeId]?.inputs[ref.input] : undefined
  const ownText = typeof own === "string" ? own : ""
  const [text, setText] = useState<string | null>(null)
  if (!ref) return null
  const commit = (value: string) => {
    const s = { ...set }
    if (value === ownText) delete s.negative
    else s.negative = value
    setCurrent(s)
  }
  return (
    <Row
      label={tCurrent("comfy.quick.negativePrompt")}
      changed={set.negative !== undefined}
      onReset={() => {
        const s = { ...set }
        delete s.negative
        setCurrent(s)
      }}
    >
      <Textarea
        aria-label={tCurrent("comfy.quick.negativePrompt")}
        value={text ?? set.negative ?? ownText}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => {
          if (text !== null) commit(text)
          setText(null)
        }}
        rows={2}
        className="min-h-[3.25rem] resize-y text-xs"
      />
    </Row>
  )
}

// --- Presets ----------------------------------------------------------------------

function Presets({
  presets,
  onApply,
  onSave,
  onDelete,
  canSave,
}: {
  presets: { name: string }[]
  onApply: (name: string) => void
  onSave: (name: string) => boolean
  onDelete: (name: string) => void
  canSave: boolean
}) {
  const [naming, setNaming] = useState(false)
  const [name, setName] = useState("")
  const save = () => {
    if (name.trim() && onSave(name)) {
      setName("")
      setNaming(false)
    }
  }
  return (
    <Section title={tCurrent("comfy.quick.presets")}>
      <div className="flex flex-wrap items-center gap-1.5 px-2">
        {presets.map((p) => (
          <span key={p.name} className="inline-flex h-7 items-center rounded-md border border-border/70 bg-background text-xs">
            <button
              type="button"
              onClick={() => onApply(p.name)}
              className="h-full max-w-[10rem] truncate rounded-l-md px-2 transition-[background-color] duration-150 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              title={tCurrent("comfy.quick.usePreset", { name: p.name })}
            >
              {p.name}
            </button>
            <button
              type="button"
              onClick={() => onDelete(p.name)}
              aria-label={tCurrent("comfy.quick.deletePreset", { name: p.name })}
              className="flex h-full items-center rounded-r-md border-l border-border/70 px-1.5 text-muted-foreground transition-[background-color,color] duration-150 hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <X aria-hidden className="h-3 w-3" />
            </button>
          </span>
        ))}
        {naming ? (
          <form
            className="flex items-center gap-1.5"
            onSubmit={(e) => {
              e.preventDefault()
              save()
            }}
          >
            <Input
              autoFocus
              aria-label={tCurrent("comfy.quick.presetName")}
              placeholder={tCurrent("comfy.quick.presetName")}
              value={name}
              maxLength={40}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => e.key === "Escape" && (e.stopPropagation(), setNaming(false))}
              className="h-7 w-32 px-2 text-xs"
            />
            <Button type="submit" size="sm" className="h-7 px-2 text-xs" disabled={!name.trim()}>
              {tCurrent("comfy.quick.save")}
            </Button>
          </form>
        ) : (
          <Button type="button" variant="ghost" size="sm" className="h-7 px-2 text-xs" disabled={!canSave} onClick={() => setNaming(true)} title={canSave ? undefined : tCurrent("comfy.quick.changeFirst")}>
            {tCurrent("comfy.quick.saveAsPreset")}
          </Button>
        )}
      </div>
    </Section>
  )
}

// --- Panel ------------------------------------------------------------------------

function isEmpty(set: OverrideSet): boolean {
  return set.values.length === 0 && set.seed === undefined && set.negative === undefined && set.variations === undefined
}

function SyncLine({ workflow, state }: { workflow: SavedComfyWorkflow; state: SyncState | null }) {
  const [busy, setBusy] = useState(false)
  if (!state) return null
  const copy = SYNC_COPY[state]
  const text = tCurrent(copy.text)
  return (
    <div className="flex min-h-8 items-center gap-2 px-2 text-xs" role="status" aria-live="polite">
      <span
        aria-hidden
        className={cn("h-2 w-2 shrink-0 rounded-full", copy.tone === "ok" ? "bg-success" : copy.tone === "warn" ? "bg-warning" : "bg-muted-foreground/50")}
      />
      <span className="min-w-0 truncate text-muted-foreground">{text}</span>
      {state === "changed" && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="ml-auto h-7 gap-1.5 px-2 text-xs"
          disabled={busy}
          onClick={async () => {
            setBusy(true)
            try {
              await getLiveSync()?.apply(workflow.id, { force: true })
            } finally {
              setBusy(false)
            }
          }}
        >
          <RefreshCw aria-hidden className={cn("h-3 w-3", busy && "motion-safe:animate-spin")} />
          {tCurrent("comfy.quick.update")}
        </Button>
      )}
      {state === "roles-broken" && (
        <Button type="button" variant="outline" size="sm" className="ml-auto h-7 px-2 text-xs" onClick={() => openComfyPanel("prompt-role")}>
          {tCurrent("comfy.quick.chooseNode")}
        </Button>
      )}
    </div>
  )
}

const GROUPS: { key: Control["group"]; title: MessageKey }[] = [
  { key: "lora", title: "comfy.quick.groups.loras" },
  { key: "model", title: "comfy.quick.groups.model" },
  { key: "sampler", title: "comfy.quick.groups.sampler" },
  { key: "latent", title: "comfy.quick.groups.image" },
]

function QuickPanel({ workflow, url, randomByDefault, open }: { workflow: SavedComfyWorkflow; url: string; randomByDefault: boolean; open: boolean }) {
  const { locale } = useI18n()
  const { entry, setCurrent, savePreset, applyPreset, deletePreset } = useComfyOverrides(workflow.id)
  const set = entry.current
  const { info, refresh } = useObjectInfoCached(url, open)
  const snap = useLiveSyncSnapshot()
  const jobs = useComfyJobs()

  const base = useMemo(() => new Map(buildControls(workflow.api, info).map((c) => [c.id, c])), [workflow.api, info, locale])
  const controls = useMemo(() => effectiveControls(workflow.api, info, set), [workflow.api, info, set, locale])
  const missing = useMemo(() => (info ? missingValues(workflow.api, info) : []), [workflow.api, info])
  const missingNodes = useMemo(
    () => (info ? [...new Set(Object.values(workflow.api).map((n) => n.class_type).filter((c) => !(c in info)))] : []),
    [workflow.api, info],
  )
  // The node of the newest failed job, when it is in this workflow.
  const failed = [...jobs].reverse().find((j) => j.status === "error")
  const errorNode = failed?.error?.node && workflow.api[failed.error.node] ? failed.error.node : undefined
  const problemFor = (c: Control): string | null => {
    if (errorNode && c.nodeId === errorNode) {
      return tCurrent("comfy.quick.stoppedHere", { message: failed?.error?.message ?? "" })
    }
    const m = missing.find((x) => x.nodeId === c.nodeId && (c.type === "lora" ? x.value === c.file : x.input === c.input))
    return m && c.type === "lora" ? tCurrent("comfy.quick.loraMissing") : null
  }
  const hasSeed = !!workflow.roles.seed

  const shownMissing = missing.filter((m) => !controls.some((c) => c.nodeId === m.nodeId && (c.type === "lora" ? c.file === m.value : c.input === m.input)))

  return (
    <div className="flex max-h-[min(36rem,var(--radix-popover-content-available-height,36rem))] flex-col">
      <div className="flex flex-col gap-1 border-b border-border/60 px-2 pb-2 pt-3">
        <div className="flex min-w-0 items-baseline gap-2 px-2">
          <p className="min-w-0 truncate text-sm font-semibold text-foreground" title={workflow.name}>
            {workflow.name}
          </p>
        </div>
        <SyncLine workflow={workflow} state={snap?.states[workflow.id] ?? null} />
      </div>

      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto overscroll-contain px-2 py-2">
        {(missingNodes.length > 0 || shownMissing.length > 0) && (
          <div role="alert" className="flex gap-2 rounded-md bg-warning-soft px-3 py-2 text-xs text-foreground ring-1 ring-warning-border">
            <AlertTriangle aria-hidden className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <div className="flex min-w-0 flex-col gap-1">
          <p className="font-medium">{tCurrent("comfy.quick.missingTitle")}</p>
              <ul className="flex flex-col gap-0.5 text-muted-foreground">
                {missingNodes.slice(0, 4).map((n) => (
                  <li key={n} className="truncate">{tCurrent("comfy.quick.node", { node: n })}</li>
                ))}
                {shownMissing.slice(0, 4).map((m) => (
                  <li key={`${m.nodeId}/${m.input}/${m.value}`} className="truncate" title={m.value}>
                    {m.nodeTitle}: {m.value}
                  </li>
                ))}
              </ul>
              <button type="button" onClick={refresh} className="self-start text-xs font-medium underline underline-offset-2">
                {tCurrent("comfy.quick.checkAgain")}
              </button>
            </div>
          </div>
        )}

        {GROUPS.map(({ key, title }) => {
          const list = controls.filter((c) => c.group === key)
          if (!list.length) return null
          return (
            <Section key={key} title={tCurrent(title)}>
              {list.map((c) => (
                <ControlView key={c.id} control={c} base={base.get(c.id)} set={set} workflow={workflow} setCurrent={setCurrent} problem={problemFor(c)} />
              ))}
            </Section>
          )
        })}

        <Section title={tCurrent("comfy.quick.eachSend")}>
          {hasSeed && <SeedRow set={set} setCurrent={setCurrent} randomByDefault={randomByDefault} />}
          {hasSeed && <VariationsRow set={set} setCurrent={setCurrent} />}
          <NegativeRow workflow={workflow} set={set} setCurrent={setCurrent} />
          {!hasSeed && !negativeRoleOf(workflow) && <p className="px-2 text-xs text-muted-foreground">{tCurrent("comfy.quick.noPerSend")}</p>}
        </Section>

        <Presets
          presets={entry.presets}
          onApply={applyPreset}
          onSave={savePreset}
          onDelete={deletePreset}
          canSave={!isEmpty(set)}
        />
      </div>

      <div className="flex items-center gap-2 border-t border-border/60 px-3 py-2">
        <Button type="button" variant="ghost" size="sm" className="h-8 px-2 text-xs" disabled={isEmpty(set)} onClick={() => setCurrent({ values: [] })}>
          {tCurrent("comfy.quick.resetAll")}
        </Button>
        <a
          href={url}
          target="comfyui"
          rel="noopener"
          className="ml-auto inline-flex h-8 items-center gap-1.5 rounded-md px-2 text-xs font-medium text-muted-foreground transition-[background-color,color] duration-150 hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {tCurrent("comfy.quick.openComfy")}
          <ExternalLink aria-hidden className="h-3 w-3" />
        </a>
      </div>
    </div>
  )
}

/** Count of values the quick bar changes, for the trigger. */
function changedCount(set: OverrideSet): number {
  return set.values.length + (set.seed !== undefined ? 1 : 0) + (set.negative !== undefined ? 1 : 0) + (set.variations !== undefined ? 1 : 0)
}

export function ComfyQuickControls({ className }: { className?: string }) {
  const { t } = useI18n()
  const { activeWorkflow, url, options } = useComfyUISettings()
  const { entry } = useComfyOverrides(activeWorkflow?.id)
  const snap = useLiveSyncSnapshot()
  const [open, setOpen] = useState(false)
  const triggerRef = useRef<HTMLButtonElement>(null)

  // Prefetch the node list on hover/focus, so the panel opens with its lists.
  const [warm, setWarm] = useState(false)
  useObjectInfoCached(url, warm && !open)

  if (!activeWorkflow) return null
  const count = changedCount(entry.current)
  const state = snap?.states[activeWorkflow.id]
  const attention = state === "changed" || state === "roles-broken"
  const label = [
    t("comfy.quick.settingsAria"),
    count ? t("comfy.quick.changedHere", { count }) : null,
    state ? t(SYNC_COPY[state].text) : null,
  ]
    .filter(Boolean)
    .join(tCurrent("common.sentenceJoin"))

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          ref={triggerRef}
          type="button"
          aria-label={label}
          title={t("comfy.quick.settings")}
          onPointerEnter={() => setWarm(true)}
          onFocus={() => setWarm(true)}
          className={cn(
            "relative inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md border px-2 text-xs font-medium transition-[background-color,border-color,color,transform] duration-150 ease-out active:scale-[0.96] motion-reduce:active:scale-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:after:absolute pointer-coarse:after:inset-x-0 pointer-coarse:after:-inset-y-1.5",
            count
              ? "border-primary/25 bg-primary/10 text-primary-text hover:bg-primary/15 data-[state=open]:bg-primary/15"
              : "border-border bg-background text-muted-foreground hover:bg-muted hover:text-foreground data-[state=open]:bg-muted",
            className,
          )}
        >
          <span className="relative flex">
            <SlidersHorizontal aria-hidden className="h-3.5 w-3.5" />
            {attention && <span aria-hidden className="absolute -right-1 -top-1 h-2 w-2 rounded-full bg-warning ring-2 ring-background" />}
          </span>
          {count > 0 && <span className="tabular-nums">{count}</span>}
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" collisionPadding={12} className="w-[min(22rem,calc(100vw-1.5rem))] p-0">
        <QuickPanel workflow={activeWorkflow} url={url} randomByDefault={options.randomSeed} open={open} />
      </PopoverContent>
    </Popover>
  )
}
