/**
 * Structural diff of two API-format workflows: which nodes match across the
 * two (also when ComfyUI renumbered them), which literal inputs changed, which
 * LoRAs and model changed, plus a short summary for people and the remapping
 * of roles onto the new graph. Pure: no I/O, no React.
 */
import { compareNodeIds, isLink, type ApiNode, type ApiWorkflow, type InputRef, type Roles } from "./types"
import { tCurrent } from "@/lib/i18n/use-i18n"

export interface NodeInfo {
  id: string
  classType: string
  title: string
}

export interface InputChange {
  /** Id in the new graph. */
  nodeId: string
  title: string
  input: string
  from: unknown
  to: unknown
}

export interface LoraInfo {
  /** File name without folders or extension, as people know it. */
  name: string
  /** The value in the graph (a path for loaders, a name for LoRA lists). */
  file: string
  nodeId: string
  strength: number
  clip: number | null
  active: boolean
}

export type LoraChange =
  | { kind: "added" | "removed"; name: string; strength: number }
  | { kind: "strength"; name: string; from: number; to: number }
  | { kind: "toggled"; name: string; active: boolean }

export interface GraphDiff {
  added: NodeInfo[]
  removed: NodeInfo[]
  /** Nodes that kept their meaning under another id. */
  renumbered: { from: string; to: string }[]
  /** Literal inputs whose value changed (LoRA and model changes are also listed in their own fields). */
  changed: InputChange[]
  /** Links that now come from another node. */
  rewired: { nodeId: string; input: string }[]
  loras: LoraChange[]
  model: { from: string; to: string } | null
  /** True when nothing a send depends on changed. */
  identical: boolean
}

function titleOf(node: ApiNode | undefined, id: string): string {
  const title = node?._meta?.title
  return typeof title === "string" && title.trim() ? title.trim() : node?.class_type ?? `Node ${id}`
}

function same(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false
  return JSON.stringify(a) === JSON.stringify(b)
}

function literals(node: ApiNode): [string, unknown][] {
  return Object.entries(node.inputs).filter(([, v]) => !isLink(v))
}

/** Share of literal inputs with the same value, 0..1. */
function similarity(a: ApiNode, b: ApiNode): number {
  const la = literals(a)
  if (la.length === 0) return 0.5
  let equal = 0
  for (const [k, v] of la) if (k in b.inputs && same(v, b.inputs[k])) equal++
  return equal / Math.max(la.length, literals(b).length)
}

const MATCH_THRESHOLD = 1.5

/**
 * Old id -> new id. Only nodes of the same class can match. Score: same title
 * 4, same id 2, plus up to 3 for equal literal inputs. Pairs are taken best
 * score first, so a renumbered node goes to its old title rather than to
 * whatever now has its old id. Twins (same class, title and values) are told
 * apart by a second pass that rewards links agreeing with the first match.
 */
export function matchNodes(prev: ApiWorkflow, next: ApiWorkflow): Map<string, string> {
  const byClass = new Map<string, string[]>()
  for (const id of Object.keys(next)) {
    const list = byClass.get(next[id].class_type) ?? []
    list.push(id)
    byClass.set(next[id].class_type, list)
  }
  const base: { from: string; to: string; score: number }[] = []
  for (const from of Object.keys(prev)) {
    const a = prev[from]
    for (const to of byClass.get(a.class_type) ?? []) {
      const b = next[to]
      let score = similarity(a, b) * 3
      if (from === to) score += 2
      if (titleOf(a, from) === titleOf(b, to)) score += 4
      if (score >= MATCH_THRESHOLD) base.push({ from, to, score })
    }
  }
  const assign = (pairs: { from: string; to: string; score: number }[]) => {
    const sorted = [...pairs].sort((x, y) => y.score - x.score || compareNodeIds(x.from, y.from) || compareNodeIds(x.to, y.to))
    const map = new Map<string, string>()
    const taken = new Set<string>()
    for (const p of sorted) {
      if (map.has(p.from) || taken.has(p.to)) continue
      map.set(p.from, p.to)
      taken.add(p.to)
    }
    return map
  }
  let map = assign(base)
  // Links in and out: a pair whose inputs come from matched nodes, and whose node feeds matched nodes, is likelier.
  const consumers = (api: ApiWorkflow) => {
    const out = new Map<string, string[]>()
    for (const [id, node] of Object.entries(api)) {
      for (const [input, v] of Object.entries(node.inputs)) {
        if (isLink(v)) out.set(v[0], [...(out.get(v[0]) ?? []), `${id}:${input}:${v[1]}`])
      }
    }
    return out
  }
  const usedPrev = consumers(prev)
  const usedNext = consumers(next)
  for (let pass = 0; pass < 2; pass++) {
    const current = map
    const refined = base.map((p) => {
      let bonus = 0
      for (const [input, v] of Object.entries(prev[p.from].inputs)) {
        const w = next[p.to].inputs[input]
        if (isLink(v) && isLink(w) && current.get(v[0]) === w[0] && v[1] === w[1]) bonus += 0.25
      }
      const theirs = new Set(usedNext.get(p.to) ?? [])
      for (const use of usedPrev.get(p.from) ?? []) {
        const [id, input, slot] = use.split(":")
        const mapped = current.get(id)
        if (mapped && theirs.has(`${mapped}:${input}:${slot}`)) bonus += 0.25
      }
      return { ...p, score: p.score + bonus }
    })
    map = assign(refined)
  }
  return map
}

// --- LoRAs and model ------------------------------------------------------------

/** "anima/estilos/radblack_v4_e08.safetensors" -> "radblack_v4_e08". */
export function loraDisplayName(file: string): string {
  const leaf = file.split(/[\\/]/).pop() ?? file
  return leaf.replace(/\.(safetensors|ckpt|pt|pth|bin)$/i, "") || leaf
}

export interface LoraListItem {
  name: string
  strength: number
  clipStrength?: number
  active?: boolean
  [key: string]: unknown
}

/** A LoRA list input (LoRA Manager's `loras`): `{ __value__: [{ name, strength, ... }] }`. */
export function loraListOf(value: unknown): LoraListItem[] | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null
  const list = (value as { __value__?: unknown }).__value__
  if (!Array.isArray(list)) return null
  const items = list.filter(
    (v): v is LoraListItem => typeof v === "object" && v !== null && typeof (v as LoraListItem).name === "string" && typeof (v as LoraListItem).strength === "number",
  )
  return items.length === list.length ? items : null
}

const LORA_FILE_INPUT = /^lora(_name)?$/
const MODEL_STRENGTH = /^strength(_model)?$/
const CLIP_STRENGTH = /^strength_clip$/

/** Every LoRA in the workflow: loader nodes and LoRA lists, in node order. */
export function lorasOf(api: ApiWorkflow): LoraInfo[] {
  const out: LoraInfo[] = []
  for (const id of Object.keys(api).sort(compareNodeIds)) {
    const inputs = api[id].inputs
    const fileKey = Object.keys(inputs).find((k) => LORA_FILE_INPUT.test(k) && typeof inputs[k] === "string")
    if (fileKey) {
      const file = inputs[fileKey] as string
      if (file && file !== "None") {
        const sKey = Object.keys(inputs).find((k) => MODEL_STRENGTH.test(k) && typeof inputs[k] === "number")
        const cKey = Object.keys(inputs).find((k) => CLIP_STRENGTH.test(k) && typeof inputs[k] === "number")
        const strength = sKey ? (inputs[sKey] as number) : 1
        const clip = cKey ? (inputs[cKey] as number) : null
        out.push({ name: loraDisplayName(file), file, nodeId: id, strength, clip, active: strength !== 0 || (clip ?? 0) !== 0 })
      }
    }
    for (const value of Object.values(inputs)) {
      const list = loraListOf(value)
      if (!list) continue
      for (const item of list) {
        out.push({
          name: loraDisplayName(item.name),
          file: item.name,
          nodeId: id,
          strength: item.strength,
          clip: typeof item.clipStrength === "number" ? item.clipStrength : null,
          active: item.active !== false,
        })
      }
    }
  }
  return out
}

const MODEL_INPUT = /^(ckpt_name|unet_name)$/

/** The first checkpoint or diffusion model file the workflow loads, or null. */
export function modelOf(api: ApiWorkflow): { nodeId: string; input: string; file: string } | null {
  for (const id of Object.keys(api).sort(compareNodeIds)) {
    for (const [input, value] of Object.entries(api[id].inputs)) {
      if (MODEL_INPUT.test(input) && typeof value === "string") return { nodeId: id, input, file: value }
    }
  }
  return null
}

function loraChanges(prev: ApiWorkflow, next: ApiWorkflow): LoraChange[] {
  const before = new Map(lorasOf(prev).map((l) => [l.file, l]))
  const after = new Map(lorasOf(next).map((l) => [l.file, l]))
  const out: LoraChange[] = []
  for (const [file, b] of before) {
    const a = after.get(file)
    if (!a) out.push({ kind: "removed", name: b.name, strength: b.strength })
    else if (a.active !== b.active) out.push({ kind: "toggled", name: a.name, active: a.active })
    else if (a.strength !== b.strength) out.push({ kind: "strength", name: a.name, from: b.strength, to: a.strength })
  }
  for (const [file, a] of after) if (!before.has(file)) out.push({ kind: "added", name: a.name, strength: a.strength })
  return out
}

// --- Diff -----------------------------------------------------------------------

export function diffGraphs(prev: ApiWorkflow, next: ApiWorkflow): GraphDiff {
  const map = matchNodes(prev, next)
  const matchedNew = new Set(map.values())
  const removed = Object.keys(prev)
    .filter((id) => !map.has(id))
    .sort(compareNodeIds)
    .map((id) => ({ id, classType: prev[id].class_type, title: titleOf(prev[id], id) }))
  const added = Object.keys(next)
    .filter((id) => !matchedNew.has(id))
    .sort(compareNodeIds)
    .map((id) => ({ id, classType: next[id].class_type, title: titleOf(next[id], id) }))
  const renumbered: { from: string; to: string }[] = []
  const changed: InputChange[] = []
  const rewired: { nodeId: string; input: string }[] = []
  for (const [from, to] of [...map.entries()].sort((a, b) => compareNodeIds(a[1], b[1]))) {
    if (from !== to) renumbered.push({ from, to })
    const a = prev[from]
    const b = next[to]
    const keys = new Set([...Object.keys(a.inputs), ...Object.keys(b.inputs)])
    for (const input of keys) {
      const va = a.inputs[input]
      const vb = b.inputs[input]
      if (isLink(va) && isLink(vb)) {
        if (map.get(va[0]) !== vb[0] || va[1] !== vb[1]) rewired.push({ nodeId: to, input })
      } else if (isLink(va) !== isLink(vb)) {
        rewired.push({ nodeId: to, input })
      } else if (!same(va, vb)) {
        changed.push({ nodeId: to, title: titleOf(b, to), input, from: va, to: vb })
      }
    }
  }
  const loras = loraChanges(prev, next)
  const ma = modelOf(prev)
  const mb = modelOf(next)
  const model = ma && mb && ma.file !== mb.file ? { from: ma.file, to: mb.file } : null
  return {
    added,
    removed,
    renumbered,
    changed,
    rewired,
    loras,
    model,
    identical: added.length === 0 && removed.length === 0 && changed.length === 0 && rewired.length === 0,
  }
}

// --- Summary --------------------------------------------------------------------

function fmt(value: unknown): string {
  if (typeof value === "number") return Number.isInteger(value) ? String(value) : String(Math.round(value * 1000) / 1000)
  if (typeof value === "string") {
    const short = loraDisplayName(value)
    return short.length > 32 ? `${short.slice(0, 31)}…` : short
  }
  if (typeof value === "boolean") return value ? tCurrent("comfy.sync.diff.on") : tCurrent("comfy.sync.diff.off")
  return tCurrent("comfy.sync.diff.changed")
}

/** Inputs whose change the LoRA and model lines already tell. */
function toldElsewhere(c: InputChange): boolean {
  return LORA_FILE_INPUT.test(c.input) || MODEL_STRENGTH.test(c.input) || CLIP_STRENGTH.test(c.input) || MODEL_INPUT.test(c.input) || loraListOf(c.to) !== null || /^text$/.test(c.input) && typeof c.to === "string" && /<lora:/.test(c.to)
}

/**
 * Short lines for a toast, most telling first: LoRAs, model, other values,
 * then added and removed nodes. At most `max` lines; the last one counts the rest.
 */
export function summarizeDiff(diff: GraphDiff, max = 4): string[] {
  const lines: string[] = []
  for (const l of diff.loras) {
    if (l.kind === "strength") lines.push(`${l.name} ${fmt(l.from)} → ${fmt(l.to)}`)
    else if (l.kind === "toggled") lines.push(tCurrent("comfy.sync.diff.loraToggled", {
      name: l.name,
      state: l.active ? tCurrent("comfy.sync.diff.on") : tCurrent("comfy.sync.diff.off"),
    }))
    else if (l.kind === "added") lines.push(tCurrent("comfy.sync.diff.loraAdded", { name: l.name, strength: fmt(l.strength) }))
    else lines.push(tCurrent("comfy.sync.diff.loraRemoved", { name: l.name }))
  }
  if (diff.model) lines.push(tCurrent("comfy.sync.diff.model", { value: fmt(diff.model.to) }))
  const others = diff.changed.filter((c) => !toldElsewhere(c))
  const names = new Map<string, number>()
  for (const c of others) names.set(c.input, (names.get(c.input) ?? 0) + 1)
  for (const c of others) {
    const label = names.get(c.input)! > 1 ? `${c.title} ${c.input}` : c.input
    lines.push(typeof c.to === "string" && c.to.length > 40
      ? tCurrent("comfy.sync.diff.edited", { label })
      : `${label} ${fmt(c.from)} → ${fmt(c.to)}`)
  }
  for (const n of diff.added) lines.push(tCurrent("comfy.sync.diff.addedNode", { title: n.title }))
  for (const n of diff.removed) lines.push(tCurrent("comfy.sync.diff.removedNode", { title: n.title }))
  if (lines.length === 0 && diff.rewired.length > 0) lines.push(tCurrent("comfy.sync.diff.linksChanged"))
  if (lines.length <= max) return lines
  return [...lines.slice(0, max - 1), tCurrent("comfy.sync.diff.moreChanges", { count: lines.length - (max - 1) })]
}

// --- Roles ----------------------------------------------------------------------

export type RoleName = "prompt" | "negative" | "seed" | "width" | "height" | "output"

/** Roles that no longer point at anything, and why sending would fail or change. */
export interface RemappedRoles {
  roles: Roles
  /** Roles that pointed somewhere before and now point nowhere. */
  broken: RoleName[]
}

function mapRef(ref: InputRef | null | undefined, map: Map<string, string>, next: ApiWorkflow): InputRef | null {
  if (!ref) return null
  const nodeId = map.get(ref.nodeId)
  if (!nodeId) return null
  const node = next[nodeId]
  if (!node || !(ref.input in node.inputs) || isLink(node.inputs[ref.input])) return null
  return { nodeId, input: ref.input }
}

/** Moves each role to the node it matched in the new graph. */
export function remapRoles(prev: ApiWorkflow, next: ApiWorkflow, roles: Roles, map = matchNodes(prev, next)): RemappedRoles {
  const broken: RoleName[] = []
  const pick = (name: Exclude<RoleName, "output">): InputRef | null => {
    const before = roles[name] ?? null
    const after = mapRef(before, map, next)
    if (before && !after) broken.push(name)
    return after
  }
  const out: Roles = {
    prompt: pick("prompt"),
    seed: pick("seed"),
    width: pick("width"),
    height: pick("height"),
    output: null,
  }
  if (roles.negative !== undefined) out.negative = pick("negative")
  if (roles.output) {
    const id = map.get(roles.output)
    out.output = id && next[id] ? id : null
    if (!out.output) broken.push("output")
  }
  // Width and height only work as a pair.
  if (!out.width || !out.height) {
    if (out.width && !broken.includes("height")) broken.push("height")
    if (out.height && !broken.includes("width")) broken.push("width")
    out.width = null
    out.height = null
  }
  return { roles: out, broken }
}
