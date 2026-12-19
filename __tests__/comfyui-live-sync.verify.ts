/**
 * Tests for lib/comfyui/live-sync.ts with a fake bridge, a fake websocket and
 * an in-memory store: an announced change is applied once (also with two tabs
 * open), roles and overrides follow renumbered nodes, undo restores and holds,
 * ComfyUI going away mid-update writes nothing, an add-on without the sync
 * feature only marks changes, and a full storage keeps the current workflow.
 *
 * Run with: npx ts-node --project __tests__/tsconfig.json __tests__/comfyui-live-sync.verify.ts
 */
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { createLiveSync, type LockManagerLike, type SyncEvent, type SyncStore } from "../lib/comfyui/live-sync"
import { detectRoles } from "../lib/comfyui/roles"
import type { ComfyClient } from "../lib/comfyui/client"
import type { WebSocketLike } from "../lib/comfyui/session"
import { isLink, type ApiWorkflow, type BridgeWorkflowRecord, type SavedComfyWorkflow } from "../lib/comfyui/types"
import type { ComfyWorkflowOverrides, ComfyWorkflowVersion } from "../lib/storage"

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
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
async function waitFor(cond: () => boolean, label: string, ms = 1500) {
  const t0 = Date.now()
  while (!cond() && Date.now() - t0 < ms) await sleep(2)
  assert(cond(), label)
}
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v))
const FIXTURES = join(__dirname, "fixtures", "comfyui")
const BASE_API = JSON.parse(readFileSync(join(FIXTURES, "api-sdxl-lora-txt2img.json"), "utf8")) as ApiWorkflow

// ── Fakes ──

class FakeBridge {
  records = new Map<string, BridgeWorkflowRecord & { hash?: string }>()
  down = false
  features: string[] | undefined = ["sync"]
  fetches = 0
  version = 0
  put(id: string, api: ApiWorkflow, name = "Flow", withHash = true) {
    this.version++
    const rec = { id, name, updated: 1000 + this.version, ui: null, api: clone(api), ...(withHash ? { hash: `h${this.version}` } : {}) }
    this.records.set(id, rec)
    return rec
  }
  summary(id: string) {
    const r = this.records.get(id)!
    return { id: r.id, name: r.name, updated: r.updated, ...(r.hash ? { hash: r.hash } : {}) }
  }
  client(): ComfyClient {
    const gate = () => {
      if (this.down) throw new Error("ComfyUI is off")
    }
    return {
      baseUrl: "http://127.0.0.1:8188",
      bridgeInfo: async () => {
        gate()
        return { version: this.features ? "0.2.0" : "0.1.0", origins: [], middleware: "ok", ...(this.features ? { features: this.features } : {}) }
      },
      listBridgeWorkflows: async () => {
        gate()
        return [...this.records.keys()].map((id) => this.summary(id))
      },
      getBridgeWorkflow: async (id: string) => {
        this.fetches++
        await sleep(5)
        gate()
        const r = this.records.get(id)
        if (!r) throw new Error("404")
        return clone(r)
      },
    } as unknown as ComfyClient
  }
}

class FakeWS implements WebSocketLike {
  static all: FakeWS[] = []
  binaryType = "blob"
  onopen: ((e: unknown) => void) | null = null
  onmessage: ((e: { data: unknown }) => void) | null = null
  onclose: ((e: unknown) => void) | null = null
  onerror: ((e: unknown) => void) | null = null
  closed = false
  constructor(public url: string) {
    FakeWS.all.push(this)
    queueMicrotask(() => this.onopen?.({}))
  }
  close() {
    this.closed = true
  }
  send(type: string, data: unknown) {
    this.onmessage?.({ data: JSON.stringify({ type, data }) })
  }
  drop() {
    this.onclose?.({})
  }
}
const broadcast = (type: string, data: unknown) => FakeWS.all.filter((w) => !w.closed && w.onmessage).forEach((w) => w.send(type, data))

class MemoryStore implements SyncStore {
  workflows: SavedComfyWorkflow[] = []
  versions: Record<string, ComfyWorkflowVersion[]> = {}
  overrides: Record<string, ComfyWorkflowOverrides> = {}
  /** Bytes the "browser" allows for workflows + versions. */
  quota = Infinity
  saves = 0
  private size() {
    return JSON.stringify(this.workflows).length + JSON.stringify(this.versions).length
  }
  getWorkflows() {
    return this.workflows
  }
  saveWorkflow(w: SavedComfyWorkflow) {
    const before = this.workflows
    this.workflows = [...this.workflows.filter((x) => x.id !== w.id), clone(w)]
    if (this.size() > this.quota) {
      // The real store drops the history to make room, then tries again.
      this.versions = {}
      if (this.size() > this.quota) {
        this.workflows = before
        return false
      }
    }
    this.saves++
    return true
  }
  pushVersion(id: string, v: ComfyWorkflowVersion) {
    const before = this.versions
    this.versions = { ...this.versions, [id]: [clone(v), ...(this.versions[id] ?? [])].slice(0, 5) }
    if (this.size() > this.quota) {
      this.versions = before
      return false
    }
    return true
  }
  getVersions(id: string) {
    return this.versions[id] ?? []
  }
  dropVersion(id: string, at: number) {
    this.versions = { ...this.versions, [id]: (this.versions[id] ?? []).filter((v) => v.at !== at) }
    return true
  }
  getOverrides(id: string) {
    return this.overrides[id] ?? { current: { values: [] }, presets: [] }
  }
  setOverrides(id: string, e: ComfyWorkflowOverrides) {
    this.overrides[id] = clone(e)
    return true
  }
}

/** One lock shared by "tabs", like navigator.locks across tabs of one origin. */
function sharedLock(): LockManagerLike {
  const chains = new Map<string, Promise<unknown>>()
  return {
    request<T>(name: string, cb: () => Promise<T>): Promise<T> {
      const prev = chains.get(name) ?? Promise.resolve()
      const run = prev.then(cb, cb)
      chains.set(name, run.catch(() => undefined))
      return run
    },
  }
}

function savedFrom(rec: BridgeWorkflowRecord & { hash?: string }, id = "w1"): SavedComfyWorkflow {
  return {
    id,
    name: rec.name,
    source: "bridge",
    bridgeId: rec.id,
    api: clone(rec.api) as ApiWorkflow,
    ui: null,
    roles: detectRoles(rec.api as ApiWorkflow).roles,
    savedAt: 1,
    ...(rec.hash ? { bridgeHash: rec.hash } : {}),
    bridgeUpdated: Number(rec.updated),
  }
}

function renumbered(api: ApiWorkflow, offset: number): ApiWorkflow {
  const ids = new Map(Object.keys(api).map((id) => [id, String(Number(id) + offset)]))
  const out: ApiWorkflow = {}
  for (const [id, node] of Object.entries(api)) {
    const n = clone(node)
    for (const [k, v] of Object.entries(n.inputs)) if (isLink(v)) n.inputs[k] = [ids.get(v[0])!, v[1]]
    out[ids.get(id)!] = n
  }
  return out
}

const timing = { pollLiveMs: 20, pollLegacyMs: 20, hiddenDelayMs: 30, backoffMs: () => 10 }

async function main() {
  // ── 1. A save in ComfyUI is applied without opening anything ──
  {
    FakeWS.all = []
    const bridge = new FakeBridge()
    const first = bridge.put("flow-1", BASE_API)
    const store = new MemoryStore()
    store.workflows = [savedFrom(first)]
    const loraNode = Object.keys(BASE_API).find((id) => BASE_API[id].class_type === "LoraLoader")!
    store.overrides.w1 = { current: { values: [{ kind: "input", nodeId: "3", input: "steps", value: 9, base: BASE_API["3"].inputs.steps }] }, presets: [{ name: "fast", set: { values: [{ kind: "input", nodeId: "3", input: "steps", value: 4, base: 0 }] } }] }
    const events: SyncEvent[] = []
    const sync = createLiveSync({ url: "http://127.0.0.1:8188", client: bridge.client(), WebSocketImpl: FakeWS, store, locks: sharedLock(), isVisible: () => true, timing })
    sync.onEvent((e) => events.push(e))
    await sync.start()
    assert(sync.getSnapshot().live === true, "sync feature detected")
    same(sync.getSnapshot().states.w1, "synced", "starts in step")

    // Edit a LoRA weight and renumber every node (worst case), then announce.
    const edited = renumbered(BASE_API, 100)
    edited[String(Number(loraNode) + 100)].inputs.strength_model = 0.9
    const rec = bridge.put("flow-1", edited)
    broadcast("booru_bridge.workflow_updated", bridge.summary("flow-1"))
    await waitFor(() => events.some((e) => e.type === "applied"), "update applied after the event")
    const w = store.workflows[0]
    same(w.bridgeHash, rec.hash, "hash recorded")
    same(w.api[String(Number(loraNode) + 100)].inputs.strength_model, 0.9, "new weight in the saved copy")
    same(w.roles.prompt, { nodeId: "106", input: "text" }, "prompt role followed its renumbered node")
    same(store.overrides.w1.current.values[0].nodeId, "103", "override followed its node")
    same(store.overrides.w1.presets[0].set.values[0].nodeId, "103", "preset followed its node")
    const applied = events.find((e) => e.type === "applied")!
    if (applied.type === "applied") {
      same(applied.update.broken, [], "no role broke")
      assert(applied.update.summary[0].includes("→ 0.9"), "summary tells the weight change")
      assert(applied.update.versionAt !== null, "a version was kept for undo")
      same(applied.visible, true, "visible tab announces it")
    }
    same(sync.getSnapshot().states.w1, "synced", "in step again")

    // Undo puts the old copy back and holds the update.
    const at = (applied as { update: { versionAt: number } }).update.versionAt
    assert(sync.undo("w1", at), "undo works")
    same(store.workflows[0].api[loraNode].inputs.strength_model, BASE_API[loraNode].inputs.strength_model, "old weight back")
    same(store.workflows[0].heldHash, rec.hash, "update held")
    same(store.overrides.w1.current.values[0].nodeId, "3", "override moved back with undo")
    same(sync.getSnapshot().states.w1, "changed", "shown as changed in ComfyUI")
    // The same hash again (a poll) is not re-applied.
    const fetchesBefore = bridge.fetches
    await sync.refresh()
    await sleep(40)
    same(bridge.fetches, fetchesBefore, "held update not fetched again")
    // A forced apply (the user clicks Update) does.
    await sync.apply("w1", { force: true })
    same(store.workflows[0].bridgeHash, rec.hash, "forced apply takes it")
    assert(store.workflows[0].heldHash === undefined, "hold cleared")
    sync.stop()
  }

  // ── 2. Two tabs: one event, one update ──
  {
    FakeWS.all = []
    const bridge = new FakeBridge()
    const store = new MemoryStore()
    store.workflows = [savedFrom(bridge.put("flow-2", BASE_API))]
    const lock = sharedLock()
    const visible = createLiveSync({ url: "http://127.0.0.1:8188", client: bridge.client(), WebSocketImpl: FakeWS, store, locks: lock, isVisible: () => true, timing })
    const hidden = createLiveSync({ url: "http://127.0.0.1:8188", client: bridge.client(), WebSocketImpl: FakeWS, store, locks: lock, isVisible: () => false, timing })
    const seen: string[] = []
    visible.onEvent((e) => e.type === "applied" && seen.push("visible"))
    hidden.onEvent((e) => e.type === "applied" && seen.push("hidden"))
    await Promise.all([visible.start(), hidden.start()])
    const next = clone(BASE_API)
    next["3"].inputs.steps = 33
    bridge.put("flow-2", next)
    broadcast("booru_bridge.workflow_updated", bridge.summary("flow-2"))
    await sleep(150)
    same(seen, ["visible"], "only the visible tab applies and announces")
    same(store.getVersions("w1").length, 1, "one version, not two")
    same(store.saves, 1, "one write")
    visible.stop()
    hidden.stop()
  }

  // ── 3. ComfyUI goes away mid-update ──
  {
    FakeWS.all = []
    const bridge = new FakeBridge()
    const store = new MemoryStore()
    store.workflows = [savedFrom(bridge.put("flow-3", BASE_API))]
    const events: SyncEvent[] = []
    const sync = createLiveSync({ url: "http://127.0.0.1:8188", client: bridge.client(), WebSocketImpl: FakeWS, store, locks: sharedLock(), isVisible: () => true, timing })
    sync.onEvent((e) => events.push(e))
    await sync.start()
    const next = clone(BASE_API)
    next["3"].inputs.cfg = 3
    bridge.put("flow-3", next)
    broadcast("booru_bridge.workflow_updated", bridge.summary("flow-3"))
    bridge.down = true // the event got through, the record fetch won't
    FakeWS.all.forEach((w) => w.drop())
    await waitFor(() => events.some((e) => e.type === "fetch-failed"), "failure reported")
    same(store.saves, 0, "nothing written")
    same(store.workflows[0].api["3"].inputs.cfg, BASE_API["3"].inputs.cfg, "old copy still there to send")
    await sleep(40)
    same(sync.getSnapshot().states.w1, "offline", "state says offline")
    // ComfyUI is back: the socket reconnects, a poll catches the missed change.
    bridge.down = false
    await waitFor(() => store.workflows[0].api["3"].inputs.cfg === 3, "missed update applied after reconnecting", 2000)
    same(sync.getSnapshot().states.w1, "synced", "in step after reconnect")
    sync.stop()
  }

  // ── 4. Add-on 0.1.0: no events, changes only marked; one-click apply works ──
  {
    FakeWS.all = []
    const bridge = new FakeBridge()
    bridge.features = undefined
    const store = new MemoryStore()
    store.workflows = [savedFrom(bridge.put("flow-4", BASE_API, "Flow", false))]
    const sync = createLiveSync({ url: "http://127.0.0.1:8188", client: bridge.client(), WebSocketImpl: FakeWS, store, locks: sharedLock(), isVisible: () => true, timing })
    await sync.start()
    same(sync.getSnapshot().live, false, "old add-on detected")
    same(FakeWS.all.length, 0, "no socket for an old add-on")
    same(sync.getSnapshot().states.w1, "synced", "in step")
    const next = clone(BASE_API)
    next["3"].inputs.steps = 5
    bridge.put("flow-4", next, "Flow", false)
    await waitFor(() => sync.getSnapshot().states.w1 === "changed", "poll marks the change")
    same(store.saves, 0, "not applied on its own")
    await sync.apply("w1")
    same(store.workflows[0].api["3"].inputs.steps, 5, "one-click update applies it")
    await sleep(40)
    same(sync.getSnapshot().states.w1, "synced", "in step by updated time")
    sync.stop()
  }

  // ── 5. Storage full ──
  {
    FakeWS.all = []
    const bridge = new FakeBridge()
    const store = new MemoryStore()
    store.workflows = [savedFrom(bridge.put("flow-5", BASE_API))]
    // Room for one workflow but not for its history: the update still lands, without undo.
    store.quota = JSON.stringify(store.workflows).length + 200
    const events: SyncEvent[] = []
    const sync = createLiveSync({ url: "http://127.0.0.1:8188", client: bridge.client(), WebSocketImpl: FakeWS, store, locks: sharedLock(), isVisible: () => true, timing })
    sync.onEvent((e) => events.push(e))
    await sync.start()
    const next = clone(BASE_API)
    next["3"].inputs.steps = 7
    bridge.put("flow-5", next)
    broadcast("booru_bridge.workflow_updated", bridge.summary("flow-5"))
    await waitFor(() => events.some((e) => e.type === "applied"), "applied without room for history")
    const ev = events.find((e) => e.type === "applied")
    same(ev?.type === "applied" ? ev.update.versionAt : "x", null, "no undo offered when the history didn't fit")
    same(store.workflows[0].api["3"].inputs.steps, 7, "workflow updated")

    // No room even for the workflow: nothing changes, and it's said.
    store.quota = 10
    const more = clone(next)
    more["3"].inputs.steps = 8
    bridge.put("flow-5", more)
    broadcast("booru_bridge.workflow_updated", bridge.summary("flow-5"))
    await waitFor(() => events.some((e) => e.type === "save-failed"), "save failure reported")
    same(store.workflows[0].api["3"].inputs.steps, 7, "previous copy kept")
    await sleep(30)
    same(sync.getSnapshot().states.w1, "changed", "still marked as changed")
    sync.stop()
  }

  // ── 6. A broken prompt role is reported, not hidden ──
  {
    FakeWS.all = []
    const bridge = new FakeBridge()
    const store = new MemoryStore()
    store.workflows = [savedFrom(bridge.put("flow-6", BASE_API))]
    const events: SyncEvent[] = []
    const sync = createLiveSync({ url: "http://127.0.0.1:8188", client: bridge.client(), WebSocketImpl: FakeWS, store, locks: sharedLock(), isVisible: () => true, timing })
    sync.onEvent((e) => events.push(e))
    await sync.start()
    const next = clone(BASE_API)
    next["6"] = { class_type: "StringConcatenate", inputs: { string_a: "a", string_b: "b" } }
    bridge.put("flow-6", next)
    broadcast("booru_bridge.workflow_updated", bridge.summary("flow-6"))
    await waitFor(() => events.some((e) => e.type === "applied"), "applied")
    const ev = events.find((e) => e.type === "applied")
    assert(ev?.type === "applied" && ev.update.broken.includes("prompt"), "prompt reported broken")
    same(sync.getSnapshot().states.w1, "roles-broken", "state says roles broken")
    sync.stop()
  }

  // ── 7. Queue size from ComfyUI's status message ──
  {
    FakeWS.all = []
    const bridge = new FakeBridge()
    const store = new MemoryStore()
    const sync = createLiveSync({ url: "http://127.0.0.1:8188", client: bridge.client(), WebSocketImpl: FakeWS, store, locks: sharedLock(), isVisible: () => true, timing })
    await sync.start()
    await sleep(5)
    broadcast("status", { status: { exec_info: { queue_remaining: 3 } } })
    same(sync.getSnapshot().queueRemaining, 3, "queue size read")
    sync.stop()
    assert(FakeWS.all.every((w) => w.closed), "stop closes the socket")
  }

  // ── 8. A conflict with the quick settings is told once, not on every later update ──
  {
    FakeWS.all = []
    const bridge = new FakeBridge()
    const store = new MemoryStore()
    store.workflows = [savedFrom(bridge.put("flow-8", BASE_API))]
    store.overrides.w1 = { current: { values: [{ kind: "input", nodeId: "3", input: "steps", value: 9, base: BASE_API["3"].inputs.steps }] }, presets: [] }
    const events: SyncEvent[] = []
    const sync = createLiveSync({ url: "http://127.0.0.1:8188", client: bridge.client(), WebSocketImpl: FakeWS, store, locks: sharedLock(), isVisible: () => true, timing })
    sync.onEvent((e) => events.push(e))
    await sync.start()
    const a = clone(BASE_API)
    a["3"].inputs.steps = 40 // ComfyUI changes what the quick settings set
    bridge.put("flow-8", a)
    broadcast("booru_bridge.workflow_updated", bridge.summary("flow-8"))
    await waitFor(() => events.filter((e) => e.type === "applied").length === 1, "first update applied")
    const b = clone(a)
    b["3"].inputs.cfg = 4 // something else changes later
    bridge.put("flow-8", b)
    broadcast("booru_bridge.workflow_updated", bridge.summary("flow-8"))
    await waitFor(() => events.filter((e) => e.type === "applied").length === 2, "second update applied")
    const counts = events.filter((e) => e.type === "applied").map((e) => (e.type === "applied" ? e.update.conflicts.length : -1))
    same(counts, [1, 0], "conflict told on the update that made it, not again")
    sync.stop()
  }

  console.log(`\ncomfyui-live-sync: ${passed} passed, ${failed} failed`)
  if (failed > 0) process.exit(1)
}

void main()
