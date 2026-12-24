/**
 * The quick controls for a workflow, read from its API graph plus ComfyUI's
 * `/object_info` (ranges, steps and the lists of installed files), and the
 * overrides people set with them. Overrides live apart from the workflow and
 * are applied on a copy at send time, so updating the workflow from ComfyUI
 * never loses them. Pure: no I/O, no React.
 *
 * Controls are found by what an input is, not by node class: a combo named
 * `lora_name` with its strengths, a LoRA list (`{ __value__: [...] }`), a
 * model file on a node that outputs MODEL, the sampler's steps, CFG, sampler
 * and scheduler, and the latent's batch size.
 */
import { lorasOf, loraListOf, type LoraListItem } from "./graph-diff"
import { compareNodeIds, isLink, type ApiNode, type ApiWorkflow, type ObjectInfo } from "./types"
import { tCurrent } from "@/lib/i18n/use-i18n"
import type { MessageKey } from "@/lib/i18n"

export type ControlGroup = "lora" | "model" | "sampler" | "latent"

export interface NumberSpec {
  min: number
  max: number
  step: number
  integer: boolean
}

interface ControlBase {
  /** Stable within one graph: "nodeId/input" or "nodeId/input/file". */
  id: string
  group: ControlGroup
  label: string
  nodeId: string
  nodeTitle: string
}

export interface NumberControl extends ControlBase {
  type: "number"
  input: string
  value: number
  spec: NumberSpec
}

export interface ComboControl extends ControlBase {
  type: "combo"
  input: string
  value: string
  /** Null when ComfyUI's lists are unknown (not connected): the value can't be changed then. */
  options: string[] | null
}

export interface LoraControl extends ControlBase {
  type: "lora"
  source: "loader" | "list"
  /** The value in the graph: a file path for loaders, an entry name for lists. */
  file: string
  strength: number
  clip: number | null
  active: boolean
  spec: NumberSpec
}

export type Control = NumberControl | ComboControl | LoraControl

// --- Overrides ------------------------------------------------------------------

export interface InputOverride {
  kind: "input"
  nodeId: string
  input: string
  value: number | string
  /** The workflow's value when the override was set: a different value now means ComfyUI changed it. */
  base: unknown
}

export interface LoraOverride {
  kind: "lora"
  nodeId: string
  source: "loader" | "list"
  file: string
  strength?: number
  active?: boolean
  base: { strength: number; active: boolean }
}

export type Override = InputOverride | LoraOverride

/** Everything the quick bar changes for one workflow. */
export interface OverrideSet {
  values: Override[]
  /** A fixed seed. Absent: the "New seed each time" option decides. */
  seed?: number
  /** Replaces the workflow's negative prompt (needs a negative role). */
  negative?: string
  /** How many prompts one Send queues, each with its own seed. 1 when absent. */
  variations?: number
}

export const EMPTY_OVERRIDES: OverrideSet = { values: [] }

export const MAX_VARIATIONS = 8

// --- Reading ----------------------------------------------------------------------

type InputSpec = unknown[] | undefined

function specOf(info: ObjectInfo | null, node: ApiNode, input: string): InputSpec {
  const entry = info?.[node.class_type]?.input
  return (entry?.required?.[input] ?? entry?.optional?.[input]) as InputSpec
}

/** The option list of a combo input, in either of ComfyUI's two spellings. */
export function comboOptions(spec: InputSpec): string[] | null {
  if (!Array.isArray(spec)) return null
  if (Array.isArray(spec[0])) return (spec[0] as unknown[]).map(String)
  const opts = spec[1] as { options?: unknown } | undefined
  if (spec[0] === "COMBO" && Array.isArray(opts?.options)) return (opts.options as unknown[]).map(String)
  return null
}

const FALLBACK_SPECS: Record<string, NumberSpec> = {
  steps: { min: 1, max: 150, step: 1, integer: true },
  cfg: { min: 0, max: 30, step: 0.1, integer: false },
  denoise: { min: 0, max: 1, step: 0.01, integer: false },
  batch_size: { min: 1, max: 16, step: 1, integer: true },
  strength: { min: -2, max: 2, step: 0.05, integer: false },
}

function numberSpec(spec: InputSpec, fallback: NumberSpec): NumberSpec {
  if (!Array.isArray(spec) || (spec[0] !== "INT" && spec[0] !== "FLOAT")) return fallback
  const o = (spec[1] ?? {}) as { min?: number; max?: number; step?: number; round?: number }
  const integer = spec[0] === "INT"
  const step = typeof o.step === "number" && o.step > 0 ? o.step : integer ? 1 : typeof o.round === "number" && o.round > 0 ? o.round : 0.01
  return {
    min: typeof o.min === "number" ? o.min : fallback.min,
    max: typeof o.max === "number" ? o.max : fallback.max,
    step,
    integer,
  }
}

/** LoRA strength sliders: ComfyUI allows ±100, nobody needs more than ±2 here. */
function strengthSpec(spec: InputSpec): NumberSpec {
  const s = numberSpec(spec, FALLBACK_SPECS.strength)
  return { min: Math.max(s.min, -2), max: Math.min(s.max, 2), step: Math.max(s.step, 0.01), integer: false }
}

function titleOf(node: ApiNode, id: string): string {
  const t = node._meta?.title
  return typeof t === "string" && t.trim() ? t.trim() : node.class_type || `Node ${id}`
}

const MODEL_FILE = /^(ckpt_name|unet_name|model_name)$/
const SAMPLER_INPUTS: Record<string, MessageKey> = {
  steps: "comfy.control.steps",
  cfg: "comfy.control.cfg",
  sampler_name: "comfy.control.sampler",
  scheduler: "comfy.control.scheduler",
}
const LORA_STRENGTH = /^strength(_model)?$/

function outputsModel(info: ObjectInfo | null, node: ApiNode, input: string): boolean {
  const outputs = info?.[node.class_type]?.output
  if (Array.isArray(outputs)) return outputs.includes("MODEL")
  return input !== "model_name" // without object_info: ckpt_name / unet_name only
}

/** Every quick control of a workflow, in a stable order (group, then node id). */
export function buildControls(api: ApiWorkflow, info: ObjectInfo | null): Control[] {
  const out: Control[] = []
  const ids = Object.keys(api).sort(compareNodeIds)

  // LoRAs, one per file, in node order.
  for (const l of lorasOf(api)) {
    const node = api[l.nodeId]
    const listInput = Object.keys(node.inputs).find((k) => loraListOf(node.inputs[k]) !== null)
    const source: LoraControl["source"] = listInput && loraListOf(node.inputs[listInput])!.some((i) => i.name === l.file) ? "list" : "loader"
    const strengthKey = Object.keys(node.inputs).find((k) => LORA_STRENGTH.test(k))
    out.push({
      type: "lora",
      id: `${l.nodeId}/${source === "list" ? listInput : "lora"}/${l.file}`,
      group: "lora",
      label: l.name,
      nodeId: l.nodeId,
      nodeTitle: titleOf(node, l.nodeId),
      source,
      file: l.file,
      strength: l.strength,
      clip: l.clip,
      active: l.active,
      spec: source === "loader" && strengthKey ? strengthSpec(specOf(info, node, strengthKey)) : FALLBACK_SPECS.strength,
    })
  }

  // Model files.
  for (const id of ids) {
    const node = api[id]
    for (const [input, value] of Object.entries(node.inputs)) {
      if (!MODEL_FILE.test(input) || typeof value !== "string" || !outputsModel(info, node, input)) continue
      out.push({
        type: "combo",
        id: `${id}/${input}`,
        group: "model",
        label: tCurrent("comfy.control.model"),
        nodeId: id,
        nodeTitle: titleOf(node, id),
        input,
        value,
        options: comboOptions(specOf(info, node, input)),
      })
    }
  }

  // Samplers: the inputs named like KSampler's, on any node that has a latent and a seed or steps.
  const samplers = ids.filter((id) => typeof api[id].inputs.steps === "number" && isLink(api[id].inputs.model))
  for (const id of samplers) {
    const node = api[id]
    const suffix = samplers.length > 1 ? ` · ${titleOf(node, id)}` : ""
    for (const [input, labelKey] of Object.entries(SAMPLER_INPUTS)) {
      const label = tCurrent(labelKey)
      const value = node.inputs[input]
      if (typeof value === "number") {
        out.push({
          type: "number",
          id: `${id}/${input}`,
          group: "sampler",
          label: label + suffix,
          nodeId: id,
          nodeTitle: titleOf(node, id),
          input,
          value,
          spec: numberSpec(specOf(info, node, input), FALLBACK_SPECS[input] ?? FALLBACK_SPECS.cfg),
        })
      } else if (typeof value === "string") {
        out.push({
          type: "combo",
          id: `${id}/${input}`,
          group: "sampler",
          label: label + suffix,
          nodeId: id,
          nodeTitle: titleOf(node, id),
          input,
          value,
          options: comboOptions(specOf(info, node, input)),
        })
      }
    }
  }

  // Batch size.
  for (const id of ids) {
    const node = api[id]
    if (typeof node.inputs.batch_size !== "number") continue
    out.push({
      type: "number",
      id: `${id}/batch_size`,
      group: "latent",
      label: tCurrent("comfy.control.batch"),
      nodeId: id,
      nodeTitle: titleOf(node, id),
      input: "batch_size",
      value: node.inputs.batch_size,
      spec: numberSpec(specOf(info, node, "batch_size"), FALLBACK_SPECS.batch_size),
    })
  }
  return out
}

// --- Applying -------------------------------------------------------------------

function round(value: number): number {
  return Math.round(value * 1000) / 1000
}

function formatStrength(value: number): string {
  return value.toFixed(2)
}

/** LoRA Manager keeps a `<lora:name:strength>` text in step with its list; only the list runs. */
function loraText(list: LoraListItem[]): string {
  return list
    .filter((i) => i.active !== false)
    .map((i) => {
      const clip = typeof i.clipStrength === "number" && i.clipStrength !== i.strength ? `:${formatStrength(i.clipStrength)}` : ""
      return `<lora:${i.name}:${formatStrength(i.strength)}${clip}>`
    })
    .join(" ")
}

function applyLora(api: ApiWorkflow, o: LoraOverride): boolean {
  const node = api[o.nodeId]
  if (!node) return false
  if (o.source === "loader") {
    const fileKey = Object.keys(node.inputs).find((k) => /^lora(_name)?$/.test(k))
    if (!fileKey || node.inputs[fileKey] !== o.file) return false
    const sKey = Object.keys(node.inputs).find((k) => LORA_STRENGTH.test(k) && typeof node.inputs[k] === "number")
    const cKey = typeof node.inputs.strength_clip === "number" ? "strength_clip" : null
    if (!sKey) return false
    const model = node.inputs[sKey] as number
    const clip = cKey ? (node.inputs[cKey] as number) : null
    const tied = clip === null || clip === model
    let nextModel = o.strength ?? model
    if (o.active === true && o.strength === undefined && model === 0) nextModel = o.base.strength || 1
    if (o.active === false) {
      node.inputs[sKey] = 0
      if (cKey) node.inputs[cKey] = 0
      return true
    }
    node.inputs[sKey] = round(nextModel)
    if (cKey && (tied || o.strength !== undefined)) node.inputs[cKey] = tied ? round(nextModel) : clip!
    return true
  }
  for (const [input, value] of Object.entries(node.inputs)) {
    const list = loraListOf(value)
    if (!list) continue
    const item = list.find((i) => i.name === o.file)
    if (!item) continue
    const tied = typeof item.clipStrength !== "number" || item.clipStrength === item.strength
    if (o.strength !== undefined) {
      item.strength = round(o.strength)
      if (tied && typeof item.clipStrength === "number") item.clipStrength = item.strength
    }
    if (o.active !== undefined) item.active = o.active
    node.inputs[input] = { ...(value as object), __value__: list }
    if (typeof node.inputs.text === "string") node.inputs.text = loraText(list)
    return true
  }
  return false
}

function applyInput(api: ApiWorkflow, o: InputOverride): boolean {
  const node = api[o.nodeId]
  if (!node || !(o.input in node.inputs) || isLink(node.inputs[o.input])) return false
  if (typeof node.inputs[o.input] !== typeof o.value) return false
  node.inputs[o.input] = o.value
  return true
}

/** A copy of the workflow with every override that still has a target applied. */
export function applyOverrides(api: ApiWorkflow, set: OverrideSet | null | undefined): ApiWorkflow {
  const copy = structuredClone(api)
  for (const o of set?.values ?? []) {
    if (o.kind === "lora") applyLora(copy, o)
    else applyInput(copy, o)
  }
  return copy
}

/** Overrides whose node, input or LoRA is gone from the workflow. */
export function staleOverrides(api: ApiWorkflow, set: OverrideSet | null | undefined): Override[] {
  return (set?.values ?? []).filter((o) => {
    const probe = structuredClone({ [o.nodeId]: api[o.nodeId] }) as ApiWorkflow
    if (!probe[o.nodeId]) return true
    return o.kind === "lora" ? !applyLora(probe, o) : !applyInput(probe, o)
  })
}

/** The workflow's own value for an override's target, as the control shows it. */
export function currentValue(api: ApiWorkflow, o: Override): unknown {
  const node = api[o.nodeId]
  if (!node) return undefined
  if (o.kind === "input") return node.inputs[o.input]
  const l = lorasOf({ [o.nodeId]: node }).find((x) => x.file === o.file)
  return l ? { strength: l.strength, active: l.active } : undefined
}

/** Overrides whose workflow value changed since they were set (ComfyUI changed it; the override still wins). */
export function conflictingOverrides(api: ApiWorkflow, set: OverrideSet | null | undefined): Override[] {
  return (set?.values ?? []).filter((o) => {
    const now = currentValue(api, o)
    return now !== undefined && JSON.stringify(now) !== JSON.stringify(o.base)
  })
}

/** Sets the base of every override to the workflow's current value (the user kept theirs). */
export function rebaseOverrides(api: ApiWorkflow, set: OverrideSet): OverrideSet {
  return {
    ...set,
    values: set.values.map((o) => {
      const now = currentValue(api, o)
      if (now === undefined) return o
      return o.kind === "lora" ? { ...o, base: now as LoraOverride["base"] } : { ...o, base: now }
    }),
  }
}

function sameTarget(a: Override, b: Override): boolean {
  if (a.kind !== b.kind || a.nodeId !== b.nodeId) return false
  return a.kind === "input" ? a.input === (b as InputOverride).input : a.file === (b as LoraOverride).file
}

/** Adds or replaces the override for the same target. */
export function withOverride(set: OverrideSet, o: Override): OverrideSet {
  return { ...set, values: [...set.values.filter((x) => !sameTarget(x, o)), o] }
}

export function withoutOverride(set: OverrideSet, o: Pick<Override, "kind" | "nodeId"> & ({ input: string } | { file: string })): OverrideSet {
  return { ...set, values: set.values.filter((x) => !sameTarget(x, o as Override)) }
}

/** The override for a control, if any. */
export function overrideFor(set: OverrideSet | null | undefined, c: Control): Override | undefined {
  return set?.values.find((o) =>
    c.type === "lora" ? o.kind === "lora" && o.nodeId === c.nodeId && o.file === c.file : o.kind === "input" && o.nodeId === c.nodeId && o.input === c.input,
  )
}

/** The value a control shows: the override's when there is one, else the workflow's. */
export function effectiveControls(api: ApiWorkflow, info: ObjectInfo | null, set: OverrideSet | null | undefined): Control[] {
  return buildControls(applyOverrides(api, set), info)
}

/** Moves overrides onto a changed graph with the node map from graph-diff; drops those whose node is gone. */
export function remapOverrides(set: OverrideSet, map: Map<string, string>): OverrideSet {
  const values: Override[] = []
  for (const o of set.values) {
    const nodeId = map.get(o.nodeId)
    if (nodeId) values.push({ ...o, nodeId })
  }
  return { ...set, values }
}

// --- Checks before sending --------------------------------------------------------

export interface MissingValue {
  nodeId: string
  nodeTitle: string
  input: string
  value: string
}

/**
 * Literal combo values this ComfyUI does not list (nearly always a model or
 * LoRA file that isn't installed). LoRA lists are checked by name against the
 * installed LoRA files when a loader in the same ComfyUI lists them.
 */
export function missingValues(api: ApiWorkflow, info: ObjectInfo): MissingValue[] {
  const out: MissingValue[] = []
  let loraFiles: Set<string> | null = null
  for (const entry of Object.values(info)) {
    const opts = comboOptions((entry.input?.required?.lora_name ?? entry.input?.optional?.lora_name) as InputSpec)
    if (opts) {
      loraFiles = new Set(opts.map((f) => f.replace(/\.(safetensors|ckpt|pt|bin)$/i, "")))
      break
    }
  }
  for (const id of Object.keys(api).sort(compareNodeIds)) {
    const node = api[id]
    if (!(node.class_type in info)) continue
    for (const [input, value] of Object.entries(node.inputs)) {
      if (typeof value === "string") {
        const opts = comboOptions(specOf(info, node, input))
        if (opts && opts.length > 0 && !opts.includes(value)) out.push({ nodeId: id, nodeTitle: titleOf(node, id), input, value })
        continue
      }
      const list = loraListOf(value)
      if (list && loraFiles) {
        for (const item of list) {
          if (item.active !== false && !loraFiles.has(item.name.replace(/\.(safetensors|ckpt|pt|bin)$/i, ""))) {
            out.push({ nodeId: id, nodeTitle: titleOf(node, id), input, value: item.name })
          }
        }
      }
    }
  }
  return out
}

/** The controls on a node ComfyUI reported an error for. */
export function controlsForNode(controls: Control[], nodeId: string | undefined): Control[] {
  return nodeId ? controls.filter((c) => c.nodeId === nodeId) : []
}

// --- What ran ---------------------------------------------------------------------

export interface RunLine {
  /** Stable per line: the control id, or "nodeId/input" for a seed. */
  key: string
  label: string
  value: string
}

const SEED_INPUTS = ["seed", "noise_seed"]

/**
 * A short account of a graph ComfyUI ran (from `/history/<id>`): every LoRA
 * with its strength (or "off"), the model, steps, CFG, sampler, scheduler,
 * batch and seed. Lists only what the graph has as literal values.
 */
export function describeRun(api: ApiWorkflow): RunLine[] {
  const out: RunLine[] = []
  const controls = buildControls(api, null)
  for (const c of controls) {
    if (c.type === "lora") {
      out.push({
        key: c.id,
        label: c.label,
        value: c.active ? fmtNumber(c.strength) : tCurrent("comfy.quick.off"),
      })
    }
  }
  for (const c of controls) {
    if (c.type === "lora") continue
    out.push({ key: c.id, label: c.label, value: c.type === "number" ? fmtNumber(c.value) : c.value })
  }
  for (const id of Object.keys(api).sort(compareNodeIds)) {
    for (const input of SEED_INPUTS) {
      const v = api[id].inputs[input]
      if (typeof v === "number") {
        out.push({ key: `${id}/${input}`, label: tCurrent("comfy.quick.seed"), value: String(v) })
      }
    }
  }
  return out
}

function fmtNumber(n: number): string {
  return String(Number(n.toFixed(4)))
}
