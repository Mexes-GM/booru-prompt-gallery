/**
 * Keeps workflows imported from the bridge in step with ComfyUI while Send to
 * ComfyUI is on. With an add-on that announces changes ("sync" feature, 0.2.0+)
 * it listens on its own light websocket and applies an update on its own,
 * remapping roles and quick-bar overrides onto the new graph and keeping the
 * old copy for undo. When the socket is down it polls the bridge's list. With
 * an older add-on it only polls, and marks a workflow as changed so it can be
 * updated with one click, as before but without opening the panel.
 *
 * Every dependency (client, websocket, storage, locks, clock) can be swapped,
 * so tests can run two "tabs" against one store.
 */
import { createComfyClient, type ComfyClient } from "./client"
import { diffGraphs, matchNodes, remapRoles, summarizeDiff, type RoleName } from "./graph-diff"
import { importBridgeRecord } from "./import"
import { remapOverrides, conflictingOverrides, type Override, type OverrideSet } from "./controls"
import { detectRoles } from "./roles"
import { rolesFit } from "./role-choices"
import type { BridgeWorkflowSummary, SavedComfyWorkflow } from "./types"
import type { WebSocketCtor, WebSocketLike } from "./session"
import type { ComfyWorkflowOverrides, ComfyWorkflowVersion } from "@/lib/storage"

export type SyncState = "synced" | "changed" | "roles-broken" | "offline" | "local"

/** What the store gives the controller. The default is lib/storage (localStorage). */
export interface SyncStore {
  getWorkflows(): SavedComfyWorkflow[]
  /** Saves a workflow that replaces one with the same id; may drop the version history to make room. */
  saveWorkflow(workflow: SavedComfyWorkflow): boolean
  pushVersion(workflowId: string, version: ComfyWorkflowVersion): boolean
  getVersions(workflowId: string): ComfyWorkflowVersion[]
  dropVersion(workflowId: string, at: number): boolean
  getOverrides(workflowId: string): ComfyWorkflowOverrides
  setOverrides(workflowId: string, entry: ComfyWorkflowOverrides): boolean
}

export interface LockManagerLike {
  request<T>(name: string, callback: () => Promise<T>): Promise<T>
}

export interface AppliedUpdate {
  workflow: SavedComfyWorkflow
  /** `at` of the version saved for undo, or null when there was no room for it. */
  versionAt: number | null
  summary: string[]
  /** Roles that no longer point at anything. Prompt or output: Send needs the panel. */
  broken: RoleName[]
  /** Quick-bar values ComfyUI also changed: the quick-bar value still wins. */
  conflicts: Override[]
  /** Overrides whose node is gone, dropped. */
  droppedOverrides: number
}

export type SyncEvent =
  | { type: "applied"; update: AppliedUpdate; visible: boolean }
  | { type: "save-failed"; workflow: SavedComfyWorkflow }
  | { type: "fetch-failed"; workflow: SavedComfyWorkflow }

export interface LiveSyncSnapshot {
  url: string
  /** The add-on announces changes (0.2.0+). Null until known. */
  live: boolean | null
  /** The bridge answered the last time we asked. */
  online: boolean
  /** Prompts ComfyUI still has to run (all of them, also those queued in ComfyUI). Null until known. */
  queueRemaining: number | null
  /** Per saved workflow id. */
  states: Record<string, SyncState>
  /** Workflow ids being updated right now. */
  applying: string[]
}

export interface LiveSyncOptions {
  url: string
  client?: ComfyClient
  WebSocketImpl?: WebSocketCtor | null
  store?: SyncStore
  locks?: LockManagerLike | null
  isVisible?: () => boolean
  now?: () => number
  timing?: { pollLiveMs?: number; pollLegacyMs?: number; hiddenDelayMs?: number; backoffMs?: (attempt: number) => number }
}

const EVENT = "booru_bridge.workflow_updated"

function conflictKey(o: Override): string {
  return o.kind === "lora" ? `${o.nodeId}|lora|${o.file}` : `${o.nodeId}|input|${o.input}`
}

function newConflicts(
  prevApi: SavedComfyWorkflow["api"],
  prevSet: OverrideSet,
  nextApi: SavedComfyWorkflow["api"],
  nextSet: OverrideSet,
  map: Map<string, string>,
): Override[] {
  const before = new Set(conflictingOverrides(prevApi, prevSet).map((o) => conflictKey({ ...o, nodeId: map.get(o.nodeId) ?? o.nodeId })))
  return conflictingOverrides(nextApi, nextSet).filter((o) => !before.has(conflictKey(o)))
}

function noLock(): LockManagerLike {
  return { request: (_name, cb) => cb() }
}

function defaultLocks(): LockManagerLike | null {
  const locks = (globalThis as { navigator?: { locks?: { request?: unknown } } }).navigator?.locks
  if (!locks || typeof locks.request !== "function") return null
  return { request: (name, cb) => (locks as unknown as { request: (n: string, cb: () => Promise<unknown>) => Promise<unknown> }).request(name, cb) as Promise<never> }
}

function randomId(): string {
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto
  return c?.randomUUID ? c.randomUUID() : `s${Math.random().toString(36).slice(2)}`
}

function updatedOf(s: BridgeWorkflowSummary): number {
  const n = typeof s.updated === "number" ? s.updated : Date.parse(String(s.updated))
  return Number.isFinite(n) ? n : 0
}

export function createLiveSync(options: LiveSyncOptions) {
  const url = options.url.replace(/\/+$/, "")
  const client = options.client ?? createComfyClient(url)
  const WS = options.WebSocketImpl === undefined ? (globalThis as { WebSocket?: WebSocketCtor }).WebSocket ?? null : options.WebSocketImpl
  const store: SyncStore = options.store ?? (null as unknown as SyncStore)
  const locks = options.locks === undefined ? defaultLocks() ?? noLock() : options.locks ?? noLock()
  const isVisible = options.isVisible ?? (() => typeof document === "undefined" || document.visibilityState === "visible")
  const now = options.now ?? (() => Date.now())
  const pollLiveMs = options.timing?.pollLiveMs ?? 5000
  const pollLegacyMs = options.timing?.pollLegacyMs ?? 15000
  const hiddenDelayMs = options.timing?.hiddenDelayMs ?? 1500
  const backoffMs = options.timing?.backoffMs ?? ((n: number) => Math.min(1000 * 2 ** n, 30000))

  let live: boolean | null = null
  let online = true
  let queueRemaining: number | null = null
  const remote = new Map<string, BridgeWorkflowSummary>()
  const applying = new Set<string>()
  let socket: WebSocketLike | null = null
  let socketOpen = false
  let attempt = 0
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null
  let pollTimer: ReturnType<typeof setTimeout> | null = null
  let stopped = false
  const listeners = new Set<() => void>()
  const eventListeners = new Set<(e: SyncEvent) => void>()
  let snapshot: LiveSyncSnapshot = { url, live, online, queueRemaining, states: {}, applying: [] }

  function unref(t: unknown) {
    ;(t as { unref?: () => void })?.unref?.()
  }

  // --- State ------------------------------------------------------------------------

  function stateOf(w: SavedComfyWorkflow): SyncState {
    if (!rolesFit(w.api, w.roles) || !w.roles.prompt) return "roles-broken"
    if (w.source !== "bridge" || !w.bridgeId) return "local"
    if (!online) return "offline"
    const r = remote.get(w.bridgeId)
    if (!r) return live === null ? "synced" : "offline"
    if (r.hash && w.bridgeHash) return r.hash === w.bridgeHash ? "synced" : "changed"
    if (w.bridgeUpdated !== undefined) return updatedOf(r) > w.bridgeUpdated ? "changed" : "synced"
    return updatedOf(r) > w.savedAt ? "changed" : "synced"
  }

  function emit() {
    const states: Record<string, SyncState> = {}
    for (const w of store.getWorkflows()) states[w.id] = stateOf(w)
    const next: LiveSyncSnapshot = { url, live, online, queueRemaining, states, applying: [...applying] }
    if (JSON.stringify(next) === JSON.stringify(snapshot)) return
    snapshot = next
    for (const l of Array.from(listeners)) l()
  }

  function announce(e: SyncEvent) {
    for (const l of Array.from(eventListeners)) l(e)
  }

  // --- Applying an update -----------------------------------------------------------

  /** Brings one saved workflow up to date with the bridge. Resolves with what changed, or null. */
  async function apply(workflowId: string, opts: { force?: boolean } = {}): Promise<AppliedUpdate | null> {
    if (applying.has(workflowId)) return null
    applying.add(workflowId)
    emit()
    try {
      if (!isVisible() && hiddenDelayMs > 0) await new Promise((r) => unref(setTimeout(r, hiddenDelayMs)))
      return await locks.request(`comfy-live-sync:${workflowId}`, async () => {
        // Read again under the lock: another tab may have done it already.
        const current = store.getWorkflows().find((w) => w.id === workflowId)
        if (!current?.bridgeId) return null
        let record
        try {
          record = await client.getBridgeWorkflow(current.bridgeId)
        } catch {
          online = false
          announce({ type: "fetch-failed", workflow: current })
          return null
        }
        online = true
        const fresh = store.getWorkflows().find((w) => w.id === workflowId) ?? current
        const hash = record.hash
        if (hash && fresh.bridgeHash === hash) return null
        if (!opts.force && hash && fresh.heldHash === hash) return null
        const imported = importBridgeRecord(record)
        if (!imported.ok) return null
        const next = imported.workflow
        const map = matchNodes(fresh.api, next.api)
        const diff = diffGraphs(fresh.api, next.api)
        const { roles, broken } = remapRoles(fresh.api, next.api, fresh.roles, map)
        if (fresh.roles.negative === undefined) roles.negative = detectRoles(next.api).roles.negative ?? null
        const summary = summarizeDiff(diff)

        const updated: SavedComfyWorkflow = {
          ...fresh,
          name: next.name,
          api: next.api,
          ui: next.ui,
          roles,
          bridgeHash: hash,
          bridgeUpdated: updatedOf(record),
          savedAt: now(),
        }
        delete updated.heldHash
        if (JSON.stringify(roles) !== JSON.stringify(fresh.roles)) delete updated.testedAt

        const version: ComfyWorkflowVersion = {
          api: fresh.api,
          ui: fresh.ui,
          roles: fresh.roles,
          ...(fresh.bridgeHash ? { bridgeHash: fresh.bridgeHash } : {}),
          ...(fresh.bridgeUpdated !== undefined ? { bridgeUpdated: fresh.bridgeUpdated } : {}),
          at: now(),
          summary,
        }
        const versionSaved = store.pushVersion(workflowId, version)
        if (!store.saveWorkflow(updated)) {
          if (versionSaved) store.dropVersion(workflowId, version.at)
          announce({ type: "save-failed", workflow: fresh })
          return null
        }

        // Overrides and presets follow their nodes; those whose node is gone are dropped.
        const entry = store.getOverrides(workflowId)
        const current2 = remapOverrides(entry.current, map)
        const dropped = entry.current.values.length - current2.values.length
        if (entry.current.values.length || entry.presets.length) {
          store.setOverrides(workflowId, { current: current2, presets: entry.presets.map((p) => ({ ...p, set: remapOverrides(p.set, map) })) })
        }
        const update: AppliedUpdate = {
          workflow: updated,
          versionAt: versionSaved && store.getVersions(workflowId).some((v) => v.at === version.at) ? version.at : null,
          summary,
          broken,
          // Only conflicts this update created: older ones were already told.
          conflicts: newConflicts(fresh.api, entry.current, next.api, current2, map),
          droppedOverrides: dropped,
        }
        remote.set(current.bridgeId, { id: record.id, name: record.name, updated: record.updated, hash })
        announce({ type: "applied", update, visible: isVisible() })
        return update
      })
    } finally {
      applying.delete(workflowId)
      emit()
    }
  }

  /** Puts back the copy from before an update, and holds that update until ComfyUI changes again. */
  function undo(workflowId: string, versionAt: number): boolean {
    const current = store.getWorkflows().find((w) => w.id === workflowId)
    const version = store.getVersions(workflowId).find((v) => v.at === versionAt)
    if (!current || !version) return false
    const restored: SavedComfyWorkflow = {
      ...current,
      api: version.api,
      ui: version.ui,
      roles: version.roles,
      savedAt: now(),
      ...(current.bridgeHash ? { heldHash: current.bridgeHash } : {}),
    }
    if (version.bridgeHash) restored.bridgeHash = version.bridgeHash
    else delete restored.bridgeHash
    if (version.bridgeUpdated !== undefined) restored.bridgeUpdated = version.bridgeUpdated
    else delete restored.bridgeUpdated
    if (!store.saveWorkflow(restored)) return false
    const map = matchNodes(current.api, version.api)
    const entry = store.getOverrides(workflowId)
    if (entry.current.values.length || entry.presets.length) {
      store.setOverrides(workflowId, { current: remapOverrides(entry.current, map), presets: entry.presets.map((p) => ({ ...p, set: remapOverrides(p.set, map) })) })
    }
    store.dropVersion(workflowId, versionAt)
    emit()
    return true
  }

  /** A bridge summary arrived (event or poll): update what follows it. */
  function onRemote(summary: BridgeWorkflowSummary) {
    remote.set(summary.id, summary)
    if (live) {
      for (const w of store.getWorkflows()) {
        if (w.bridgeId !== summary.id) continue
        if (summary.hash && (w.bridgeHash === summary.hash || w.heldHash === summary.hash)) continue
        if (!summary.hash) continue
        void apply(w.id)
      }
    }
    emit()
  }

  // --- Polling ----------------------------------------------------------------------

  async function poll() {
    pollTimer = null
    if (stopped) return
    if (isVisible()) {
      try {
        const list = await client.listBridgeWorkflows()
        online = true
        const linked = new Set(store.getWorkflows().map((w) => w.bridgeId).filter(Boolean))
        for (const s of list) {
          if (!linked.has(s.id)) {
            remote.set(s.id, s)
            continue
          }
          const before = remote.get(s.id)
          if (!before || before.hash !== s.hash || before.updated !== s.updated || live) onRemote(s)
        }
      } catch {
        online = false
      }
      emit()
    }
    schedulePoll()
  }

  function schedulePoll() {
    if (stopped || pollTimer) return
    // Live add-on with the socket up: the socket tells us; poll only as a slow check.
    const gap = live === false ? pollLegacyMs : socketOpen ? pollLegacyMs * 4 : pollLiveMs
    pollTimer = setTimeout(() => void poll(), gap)
    unref(pollTimer)
  }

  // --- Socket -----------------------------------------------------------------------

  function openSocket() {
    if (stopped || socket || !WS || !live) return
    let s: WebSocketLike
    try {
      s = new WS(`${url.replace(/^http/i, "ws")}/ws?clientId=${encodeURIComponent(`bpg-sync-${randomId()}`)}`)
    } catch {
      scheduleReconnect()
      return
    }
    socket = s
    s.onopen = () => {
      if (socket !== s) return
      socketOpen = true
      const again = attempt > 0
      attempt = 0
      // Changes may have happened while the socket was down.
      if (again) void poll()
      emit()
    }
    s.onmessage = (event) => {
      if (socket !== s || typeof event.data !== "string") return
      let msg: { type?: string; data?: Record<string, unknown> }
      try {
        msg = JSON.parse(event.data)
      } catch {
        return
      }
      if (msg.type === EVENT && msg.data && typeof msg.data.id === "string") {
        onRemote(msg.data as unknown as BridgeWorkflowSummary)
      } else if (msg.type === "status") {
        const q = (msg.data?.status as { exec_info?: { queue_remaining?: unknown } } | undefined)?.exec_info?.queue_remaining
        if (typeof q === "number") {
          queueRemaining = q
          emit()
        }
      }
    }
    s.onclose = () => {
      if (socket !== s) return
      socket = null
      socketOpen = false
      queueRemaining = null
      emit()
      scheduleReconnect()
    }
    s.onerror = () => {
      /* onclose follows */
    }
  }

  function scheduleReconnect() {
    if (stopped || reconnectTimer) return
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null
      attempt++
      openSocket()
    }, backoffMs(attempt))
    unref(reconnectTimer)
  }

  // --- Lifecycle --------------------------------------------------------------------

  async function start() {
    try {
      const info = await client.bridgeInfo()
      live = Array.isArray(info.features) && info.features.includes("sync")
      online = true
    } catch {
      online = false
    }
    if (stopped) return
    emit()
    if (live) openSocket()
    await poll()
  }

  function stop() {
    stopped = true
    if (pollTimer) clearTimeout(pollTimer)
    if (reconnectTimer) clearTimeout(reconnectTimer)
    pollTimer = reconnectTimer = null
    const s = socket
    socket = null
    socketOpen = false
    if (s) {
      s.onopen = s.onmessage = s.onclose = s.onerror = null
      try {
        s.close()
      } catch {
        /* already closed */
      }
    }
  }

  /** Checks now (tab came back, user asked). */
  function refresh() {
    if (pollTimer) clearTimeout(pollTimer)
    pollTimer = null
    if (live === null) return start()
    if (live && !socket) openSocket()
    return poll()
  }

  return {
    start,
    stop,
    refresh,
    apply,
    undo,
    /** Store changed elsewhere (another tab, the panel): recompute states. */
    recompute: emit,
    getSnapshot: () => snapshot,
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    onEvent(listener: (e: SyncEvent) => void) {
      eventListeners.add(listener)
      return () => eventListeners.delete(listener)
    },
  }
}

export type LiveSync = ReturnType<typeof createLiveSync>
