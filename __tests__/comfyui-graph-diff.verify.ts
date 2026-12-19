/**
 * Tests for lib/comfyui/graph-diff.ts: node matching under renumbering, the
 * diff of real-shaped workflows (loader LoRAs and LoRA Manager lists), the
 * toast summary, and moving roles onto a changed graph. The mutations are the
 * ones ComfyUI produces: renumbered nodes, a deleted LoRA, a renamed node, a
 * changed strength.
 *
 * Run with: npx ts-node --project __tests__/tsconfig.json __tests__/comfyui-graph-diff.verify.ts
 */
import { readFileSync, readdirSync } from "node:fs"
import { join } from "node:path"
import { diffGraphs, lorasOf, matchNodes, modelOf, remapRoles, summarizeDiff } from "../lib/comfyui/graph-diff"
import { detectRoles } from "../lib/comfyui/roles"
import { isLink, type ApiWorkflow, type Roles } from "../lib/comfyui/types"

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
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v))

/** Deterministic PRNG so failures repeat. */
function rng(seed: number) {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 2 ** 32
  }
}

/** Gives every node a new id (shuffled), rewriting links: what a copy-paste or re-export does. */
function renumber(api: ApiWorkflow, rand: () => number): { api: ApiWorkflow; ids: Map<string, string> } {
  const old = Object.keys(api)
  const fresh = old.map((_, i) => String(100 + i))
  for (let i = fresh.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1))
    ;[fresh[i], fresh[j]] = [fresh[j], fresh[i]]
  }
  const ids = new Map(old.map((id, i) => [id, fresh[i]]))
  const out: ApiWorkflow = {}
  for (const id of old) {
    const node = clone(api[id])
    for (const [k, v] of Object.entries(node.inputs)) if (isLink(v)) node.inputs[k] = [ids.get(v[0])!, v[1]]
    out[ids.get(id)!] = node
  }
  return { api: out, ids }
}

const ALL = readdirSync(FIXTURES).filter((f) => f.endsWith(".json") && !f.startsWith("object-info")).map((f) => [f, load(f)] as const)

// ── Identity: a graph against itself, and against a renumbered copy ──
for (const [name, api] of ALL) {
  const self = diffGraphs(api, clone(api))
  assert(self.identical && self.renumbered.length === 0, `${name}: identical to itself`)
  same(summarizeDiff(self), [], `${name}: nothing to say`)

  for (let round = 0; round < 5; round++) {
    const { api: moved, ids } = renumber(api, rng(round * 97 + name.length))
    const d = diffGraphs(api, moved)
    assert(d.added.length === 0 && d.removed.length === 0, `${name}#${round}: renumbering adds or removes nothing`)
    assert(d.changed.length === 0 && d.rewired.length === 0, `${name}#${round}: renumbering changes no value or link`)
    // Every node goes to an equivalent node: same class and same literal inputs.
    const map = matchNodes(api, moved)
    let equivalent = true
    for (const [from, to] of map) {
      if (JSON.stringify({ ...api[from], inputs: undefined }) !== JSON.stringify({ ...moved[to], inputs: undefined })) equivalent = false
      const lit = (n: ApiWorkflow[string]) => JSON.stringify(Object.entries(n.inputs).filter(([, v]) => !isLink(v)))
      if (lit(api[from]) !== lit(moved[to])) equivalent = false
    }
    assert(equivalent && map.size === Object.keys(api).length, `${name}#${round}: every node matched to an equivalent one`)

    // Roles follow their nodes.
    const roles = detectRoles(api).roles
    const r = remapRoles(api, moved, roles)
    same(r.broken, [], `${name}#${round}: no role breaks`)
    const expected = detectRoles(moved).roles
    // Where several nodes are equivalent the detector and the matcher may pick different twins:
    // compare by meaning (class, title and input), not by id.
    const meaning = (rs: Roles, g: ApiWorkflow) =>
      JSON.stringify(
        (["prompt", "negative", "seed", "width", "height"] as const).map((k) => {
          const ref = rs[k]
          return ref ? [g[ref.nodeId].class_type, g[ref.nodeId]._meta?.title ?? null, ref.input, g[ref.nodeId].inputs[ref.input]] : null
        }),
      )
    assert(meaning(r.roles, moved) === meaning(expected, moved), `${name}#${round}: remapped roles mean the same`)
    assert(r.roles.prompt === null || r.roles.prompt.nodeId === ids.get(roles.prompt!.nodeId) || moved[r.roles.prompt.nodeId].inputs[r.roles.prompt.input] === api[roles.prompt!.nodeId].inputs[roles.prompt!.input], `${name}#${round}: prompt keeps its text`)
  }
}

// ── LoRA loaders (SDXL fixture: LoraLoader 10 and 11) ──
{
  const api = load("api-sdxl-lora-txt2img.json")
  const loras = lorasOf(api)
  assert(loras.length === 2, "two loader LoRAs found")
  const first = loras[0]
  const next = clone(api)
  next[first.nodeId].inputs.strength_model = 0.9
  next[first.nodeId].inputs.strength_clip = 0.9
  const d = diffGraphs(api, next)
  same(d.loras, [{ kind: "strength", name: first.name, from: first.strength, to: 0.9 }], "strength change reported once per LoRA")
  same(summarizeDiff(d), [`${first.name} ${first.strength} → 0.9`], "summary names the LoRA and both values")

  // Turned off with strength 0.
  const off = clone(api)
  off[first.nodeId].inputs.strength_model = 0
  off[first.nodeId].inputs.strength_clip = 0
  same(diffGraphs(api, off).loras, [{ kind: "toggled", name: first.name, active: false }], "strength 0 reads as turned off")

  // A deleted LoRA node, re-linked around: removed, links changed, roles intact.
  const gone = clone(api)
  const victim = first.nodeId
  const modelIn = gone[victim].inputs.model
  const clipIn = gone[victim].inputs.clip
  delete gone[victim]
  for (const node of Object.values(gone)) {
    for (const [k, v] of Object.entries(node.inputs)) {
      if (isLink(v) && v[0] === victim) node.inputs[k] = v[1] === 0 ? modelIn : clipIn
    }
  }
  const dg = diffGraphs(api, gone)
  same(dg.removed.map((n) => n.id), [victim], "deleted LoRA node is removed")
  same(dg.loras, [{ kind: "removed", name: first.name, strength: first.strength }], "deleted LoRA listed")
  assert(dg.rewired.length > 0, "links around it changed")
  const roles = detectRoles(api).roles
  same(remapRoles(api, gone, roles).broken, [], "deleting a LoRA breaks no role")
  assert(summarizeDiff(dg).includes(`Removed LoRA ${first.name}`), "summary mentions the removed LoRA")
}

// ── LoRA Manager list (sanitized real workflow) ──
{
  const api = load("api-lora-manager-list.json")
  const loras = lorasOf(api)
  same(loras.map((l) => [l.name, l.strength, l.active]), [["style_a", 0.5, true], ["style_b", 0.8, true], ["style_c", 0.6, true]], "list LoRAs read with strength and state")
  same(modelOf(api)?.file, "model-v1.safetensors", "model read from the UNet loader")
  const roles = detectRoles(api).roles
  same(roles.prompt, { nodeId: "40", input: "text" }, "prompt found through the LoRA Manager prompt node")
  same(roles.negative, { nodeId: "41", input: "text" }, "negative found on the other conditioning")

  const next = clone(api)
  const list = (next["36"].inputs.loras as { __value__: { strength: number; active: boolean }[] }).__value__
  list[1].strength = 0.9
  list[2].active = false
  const d = diffGraphs(api, next)
  same(d.loras, [{ kind: "strength", name: "style_b", from: 0.8, to: 0.9 }, { kind: "toggled", name: "style_c", active: false }], "list changes per LoRA")
  same(summarizeDiff(d), ["style_b 0.8 → 0.9", "style_c turned off"], "list summary skips the raw input change")

  // Renaming a node's title and changing its values: still the same node by id and class.
  const renamed = clone(api)
  renamed["9"]._meta = { title: "Main sampler" }
  renamed["9"].inputs.steps = 12
  const dr = diffGraphs(api, renamed)
  same(dr.added.length + dr.removed.length, 0, "a renamed node is not added or removed")
  same(summarizeDiff(dr), ["steps 8 → 12"], "renamed node's change is summarized")

  // Model swap.
  const swapped = clone(api)
  swapped["39"].inputs.unet_name = "model-v2.safetensors"
  same(summarizeDiff(diffGraphs(api, swapped)), ["Model: model-v2"], "model change is one line")

  // Many changes collapse.
  const many = clone(api)
  many["9"].inputs.steps = 20
  many["9"].inputs.cfg = 4
  many["9"].inputs.sampler_name = "euler"
  many["9"].inputs.scheduler = "normal"
  many["9"].inputs.denoise = 0.9
  const lines = summarizeDiff(diffGraphs(api, many), 4)
  same(lines.length, 4, "summary capped at 4 lines")
  same(lines[3], "and 2 more changes", "last line counts the rest")
}

// ── Roles that break ──
{
  const api = load("api-sdxl-lora-txt2img.json")
  const roles = detectRoles(api).roles
  // The prompt node is replaced by one of another class: prompt role breaks.
  const next = clone(api)
  const promptNode = roles.prompt!.nodeId
  next[promptNode] = { class_type: "StringConcatenate", inputs: { string_a: "x", string_b: "y" } }
  const r = remapRoles(api, next, roles)
  assert(r.broken.includes("prompt") && r.roles.prompt === null, "prompt role breaks when its node changes class")
  // The prompt input becomes a link: also broken (it can no longer be set).
  const linked = clone(api)
  linked[promptNode].inputs.text = ["4", 0]
  assert(remapRoles(api, linked, roles).broken.includes("prompt"), "prompt role breaks when its input becomes a link")
  // Size roles break as a pair.
  const noLatent = clone(api)
  const latentId = roles.width!.nodeId
  delete noLatent[latentId].inputs.width
  const rs = remapRoles(api, noLatent, roles)
  assert(rs.roles.width === null && rs.roles.height === null && rs.broken.includes("width"), "width and height break together")
  // A saved workflow without the negative role keeps it absent.
  const old: Roles = { prompt: roles.prompt, seed: roles.seed, width: roles.width, height: roles.height, output: roles.output }
  assert(!("negative" in remapRoles(api, clone(api), old).roles), "an old workflow gets no negative role from a remap")
}

console.log(`\ncomfyui-graph-diff: ${passed} passed, ${failed} failed`)
if (failed > 0) process.exit(1)
