/**
 * Tests for lib/comfyui/controls.ts: the quick controls read from a graph and
 * /object_info, applying overrides (loader LoRAs, LoRA Manager lists, plain
 * inputs), conflicts when ComfyUI changes an overridden value, remapping after
 * renumbering, and the check for files this ComfyUI does not have.
 *
 * Run with: npx ts-node --project __tests__/tsconfig.json __tests__/comfyui-controls.verify.ts
 */
import { readFileSync } from "node:fs"
import { join } from "node:path"
import {
  applyOverrides,
  describeRun,
  buildControls,
  conflictingOverrides,
  effectiveControls,
  missingValues,
  rebaseOverrides,
  remapOverrides,
  staleOverrides,
  withOverride,
  withoutOverride,
  type LoraControl,
  type OverrideSet,
} from "../lib/comfyui/controls"
import { lorasOf, matchNodes } from "../lib/comfyui/graph-diff"
import type { ApiWorkflow, ObjectInfo } from "../lib/comfyui/types"

let passed = 0
let failed = 0
function assert(condition: boolean, label: string) {
  if (condition) passed++
  else {
    failed++
    console.error(`FAIL: ${label}`)
  }
}
function same(actual: unknown, expected: unknown, label: string) {
  assert(JSON.stringify(actual) === JSON.stringify(expected), `${label} (got ${JSON.stringify(actual)})`)
}

const FIXTURES = join(__dirname, "fixtures", "comfyui")
const load = (name: string): ApiWorkflow => {
  const data = JSON.parse(readFileSync(join(FIXTURES, name), "utf8"))
  return data.api ?? data
}
const info = JSON.parse(readFileSync(join(FIXTURES, "object-info-subset.json"), "utf8")) as ObjectInfo
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v))

// ── Controls from a loader workflow (SDXL fixture) ──
{
  const api = load("api-sdxl-lora-txt2img.json")
  const controls = buildControls(api, info)
  const kinds = controls.map((c) => `${c.group}:${c.label}`)
  same(kinds.filter((k) => k.startsWith("sampler")), ["sampler:Steps", "sampler:CFG", "sampler:Sampler", "sampler:Scheduler"], "sampler controls")
  assert(kinds.includes("model:Model"), "checkpoint control")
  assert(kinds.includes("latent:Batch"), "batch control")
  same(controls.filter((c) => c.group === "lora").length, 2, "one control per LoRA")
  const steps = controls.find((c) => c.label === "Steps")!
  assert(steps.type === "number" && steps.spec.min === 1 && steps.spec.max === 10000 && steps.spec.integer, "steps range from object_info")
  const cfg = controls.find((c) => c.label === "CFG")!
  assert(cfg.type === "number" && cfg.spec.step === 0.1 && !cfg.spec.integer, "cfg step from object_info")
  const sampler = controls.find((c) => c.label === "Sampler")!
  assert(sampler.type === "combo" && !!sampler.options && sampler.options.includes("euler"), "sampler list from object_info")
  const lora = controls.find((c) => c.group === "lora") as LoraControl
  assert(lora.spec.min === -2 && lora.spec.max === 2, "LoRA strength range capped to ±2")

  // Without object_info: fallbacks, combos can't change.
  const offline = buildControls(api, null)
  const offSampler = offline.find((c) => c.label === "Sampler")!
  assert(offSampler.type === "combo" && offSampler.options === null, "no lists without object_info")
  assert(offline.some((c) => c.label === "Model"), "model control without object_info")

  // Overrides: strength (model and clip move together when tied), steps, sampler.
  let set: OverrideSet = { values: [] }
  set = withOverride(set, { kind: "lora", nodeId: lora.nodeId, source: "loader", file: lora.file, strength: 0.9, base: { strength: lora.strength, active: lora.active } })
  set = withOverride(set, { kind: "input", nodeId: steps.nodeId, input: "steps", value: 12, base: steps.type === "number" ? steps.value : null })
  const out = applyOverrides(api, set)
  same([out[lora.nodeId].inputs.strength_model, out[lora.nodeId].inputs.strength_clip], [0.9, 0.9], "LoRA strength override, clip follows")
  same(out[steps.nodeId].inputs.steps, 12, "steps override")
  same(api[steps.nodeId].inputs.steps, (steps as { value: number }).value, "original graph untouched")
  const shown = effectiveControls(api, info, set)
  same((shown.find((c) => c.id === lora.id) as LoraControl).strength, 0.9, "effective control shows the override")

  // Turning a LoRA off and on.
  const off = withOverride(set, { kind: "lora", nodeId: lora.nodeId, source: "loader", file: lora.file, active: false, base: { strength: lora.strength, active: true } })
  same(applyOverrides(api, off)[lora.nodeId].inputs.strength_model, 0, "off sets strength 0")
  const zero = clone(api)
  zero[lora.nodeId].inputs.strength_model = 0
  zero[lora.nodeId].inputs.strength_clip = 0
  const on = applyOverrides(zero, { values: [{ kind: "lora", nodeId: lora.nodeId, source: "loader", file: lora.file, active: true, base: { strength: 0.7, active: false } }] })
  same(on[lora.nodeId].inputs.strength_model, 0.7, "turning on a LoRA that ComfyUI has at 0 uses the remembered strength")

  // ComfyUI changes an overridden value: the override wins, and it's reported.
  const changed = clone(api)
  changed[steps.nodeId].inputs.steps = 40
  same(applyOverrides(changed, set)[steps.nodeId].inputs.steps, 12, "override wins over ComfyUI's new value")
  same(conflictingOverrides(changed, set).map((o) => o.kind), ["input"], "conflict reported")
  same(conflictingOverrides(changed, rebaseOverrides(changed, set)), [], "keeping mine clears the conflict")
  same(conflictingOverrides(api, set), [], "no conflict while ComfyUI's value is the base")

  // Removing.
  same(withoutOverride(set, { kind: "input", nodeId: steps.nodeId, input: "steps" }).values.length, 1, "withoutOverride removes one")

  // A target that disappears is stale and skipped.
  const gone = clone(api)
  delete gone[lora.nodeId]
  same(staleOverrides(gone, set).map((o) => o.kind), ["lora"], "override on a deleted node is stale")
  same(Object.keys(applyOverrides(gone, set)).length, Object.keys(gone).length, "stale overrides don't add nodes")
  // A different LoRA file in the same node: the override no longer applies.
  const swapped = clone(api)
  swapped[lora.nodeId].inputs.lora_name = "other.safetensors"
  same(applyOverrides(swapped, set)[lora.nodeId].inputs.strength_model, swapped[lora.nodeId].inputs.strength_model, "override for another file is not applied")

  // Wrong type is refused (a number override on a string input).
  same(applyOverrides(api, { values: [{ kind: "input", nodeId: steps.nodeId, input: "sampler_name", value: 3, base: null }] })[steps.nodeId].inputs.sampler_name, api[steps.nodeId].inputs.sampler_name, "type mismatch is ignored")
}

// ── LoRA Manager list ──
{
  const api = load("api-lora-manager-list.json")
  const controls = buildControls(api, info)
  const loras = controls.filter((c): c is LoraControl => c.type === "lora")
  same(loras.map((l) => [l.label, l.source, l.strength]), [["style_a", "list", 0.5], ["style_b", "list", 0.8], ["style_c", "list", 0.6]], "list LoRAs as controls")
  const model = controls.find((c) => c.group === "model")
  assert(model?.type === "combo" && model.value === "model-v1.safetensors", "LoRA Manager UNet loader is the model control")
  same(controls.filter((c) => c.group === "latent").map((c) => c.label), ["Batch"], "batch on the SD3 latent")

  const set: OverrideSet = {
    values: [
      { kind: "lora", nodeId: "36", source: "list", file: "styles/style_b", strength: 0.95, base: { strength: 0.8, active: true } },
      { kind: "lora", nodeId: "36", source: "list", file: "styles/style_c", active: false, base: { strength: 0.6, active: true } },
    ],
  }
  const out = applyOverrides(api, set)
  const list = (out["36"].inputs.loras as { __value__: { name: string; strength: number; clipStrength: number; active: boolean }[] }).__value__
  same(list.map((i) => [i.strength, i.clipStrength, i.active]), [[0.5, 0.5, true], [0.95, 0.95, true], [0.6, 0.6, false]], "list strength and state")
  same(out["36"].inputs.text, "<lora:styles/style_a:0.50> <lora:styles/style_b:0.95>", "text mirror follows the list (active only)")
  same(lorasOf(out).map((l) => [l.name, l.strength, l.active]), [["style_a", 0.5, true], ["style_b", 0.95, true], ["style_c", 0.6, false]], "read back as the node will run it")
  // Unknown entries are not invented.
  same(JSON.stringify(applyOverrides(api, { values: [{ kind: "lora", nodeId: "36", source: "list", file: "nope", strength: 1, base: { strength: 1, active: true } }] })), JSON.stringify(api), "missing list entry leaves the graph alone")
}

// ── Remap after renumbering ──
{
  const api = load("api-sdxl-lora-txt2img.json")
  const next: ApiWorkflow = {}
  const ids = new Map(Object.keys(api).map((id, i) => [id, String(50 + i)]))
  for (const [id, node] of Object.entries(api)) {
    const n = clone(node)
    for (const [k, v] of Object.entries(n.inputs)) if (Array.isArray(v) && typeof v[0] === "string") n.inputs[k] = [ids.get(v[0])!, v[1]]
    next[ids.get(id)!] = n
  }
  const steps = buildControls(api, info).find((c) => c.label === "Steps")!
  const set: OverrideSet = { values: [{ kind: "input", nodeId: steps.nodeId, input: "steps", value: 9, base: 20 }], seed: 5 }
  const moved = remapOverrides(set, matchNodes(api, next))
  same(moved.values.map((o) => o.nodeId), [ids.get(steps.nodeId)], "override follows its node")
  same(moved.seed, 5, "fixed seed kept")
  same(applyOverrides(next, moved)[ids.get(steps.nodeId)!].inputs.steps, 9, "and still applies")
}

// ── Files this ComfyUI does not have ──
{
  const api = load("api-sdxl-lora-txt2img.json")
  const missing = missingValues(api, info)
  // The fixture names real-world files; object-info-subset lists only files/model_N.
  assert(missing.some((m) => m.input === "ckpt_name") && missing.some((m) => m.input === "lora_name"), "missing checkpoint and LoRA files found")
  assert(!missing.some((m) => m.input === "sampler_name"), "known sampler not reported")
  const ok = clone(api)
  for (const node of Object.values(ok)) {
    if (typeof node.inputs.ckpt_name === "string") node.inputs.ckpt_name = "files/model_0.safetensors"
    if (typeof node.inputs.lora_name === "string") node.inputs.lora_name = "files/model_1.safetensors"
  }
  same(missingValues(ok, info), [], "nothing missing once the files exist")
  const lm = load("api-lora-manager-list.json")
  const missingLm = missingValues(lm, info)
  same(missingLm.filter((m) => m.input === "loras").map((m) => m.value), ["styles/style_a", "styles/style_b", "styles/style_c"], "LoRA list entries checked against installed LoRAs")
}

// ── What ran: the account of a graph read back from /history ──
{
  const ran = applyOverrides(load("api-sdxl-lora-txt2img.json"), { values: [{ kind: "lora", nodeId: "11", source: "loader", file: "style_b.safetensors", active: false, base: { strength: 0.8, active: true } }] })
  const lines = describeRun(ran)
  const get = (label: string) => lines.filter((l) => l.label === label).map((l) => l.value)
  same(get("style_a"), ["0.8"], "describeRun: LoRA strength")
  same(get("style_b"), ["off"], "describeRun: LoRA turned off")
  same(get("Seed"), ["123456789"], "describeRun: seed")
  assert(lines.some((l) => l.value === "sdxl_base.safetensors"), "describeRun: model")
  assert(lines.some((l) => l.value === "28") && lines.some((l) => l.value === "euler_ancestral"), "describeRun: steps and sampler")
}

console.log(`\ncomfyui-controls: ${passed} passed, ${failed} failed`)
if (failed > 0) process.exit(1)
