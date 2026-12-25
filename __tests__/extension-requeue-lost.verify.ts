/**
 * The extension's job ledger: requeueing lost jobs, the batch report and the watchdog.
 * The side panel's own scripts (extension/sidepanel) run as-is in a `vm` context with
 * stubbed chrome APIs, driven by the messages the app sends them.
 *
 * Covers:
 *   1. Only failed, rejected and stalled jobs go back in the queue, with their prompt,
 *      character, size and target, their retries at zero and their history kept.
 *   2. Requeueing clears every pause, saves the queue, starts it and tells the app how many.
 *   3. Clearing the batch report: everything when idle, only finished jobs while running.
 *   4. The watchdog: jobs that expect no download complete; the others stall after six
 *      minutes plus 20 s per job in flight.
 *   5. Clearing the queue empties the ledger too.
 *
 * Run with: npx ts-node --project __tests__/tsconfig.json __tests__/extension-requeue-lost.verify.ts
 */
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import * as vm from "node:vm"

let passed = 0
const check = (name: string, fn: () => void) => {
  try { fn(); passed++ } catch (err) { console.error(`FAIL: ${name}`); throw err }
}

interface Job {
  jobId: string
  state: string
  updatedAt: number
  injectRetries: number
  submitRetries: number
  history: Array<{ state: string; evidence?: Record<string, unknown> }>
}

const SEAART = "https://www.seaart.ai"
const TENSOR = "https://tensor.art"
const MINUTE = 60_000

function createSidepanel() {
  const quiet = { log() {}, warn() {}, error() {} }
  const posted: any[] = []
  const saved: Record<string, any> = {}
  const started = { count: 0 }
  const appWindow = { postMessage: (msg: unknown) => { posted.push(JSON.parse(JSON.stringify(msg))) } }
  let onMessage: (e: unknown) => void = () => {}
  const ctx: any = {
    console: quiet,
    URL,
    setInterval,
    dlog() {},
    processNext() { started.count++ },
    appFrame: { src: "https://app.example/extension", contentWindow: appWindow },
    window: { addEventListener: (_type: string, fn: typeof onMessage) => { onMessage = fn } },
    chrome: {
      storage: { local: { set: (values: object) => { Object.assign(saved, JSON.parse(JSON.stringify(values))) }, get() {} } },
      runtime: { onMessage: { addListener() {} } },
    },
  }
  vm.createContext(ctx)
  for (const file of ["02-queue-state.js", "05-host-bridge.js", "11-ledger.js", "12-autodl.js"]) {
    vm.runInContext(readFileSync(join(__dirname, "../extension/sidepanel", file), "utf8"), ctx, { filename: file })
  }
  const run = (code: string) => vm.runInContext(code, ctx)
  // Values come back as JSON: objects of another vm context are not deepEqual to ours.
  const read = <T,>(code: string): T => JSON.parse(run(`JSON.stringify(${code})`))
  return {
    run, read, posted, saved, started,
    /** Creates a job and moves it to `state`; `ageMs` is how long ago that happened. */
    job(state: string, args: unknown[] = ["1girl"], ageMs = 0): string {
      const id: string = run(`ledgerCreate(...${JSON.stringify(args)})`)
      if (state !== "queued") run(`ledgerTransition("${id}", "${state}")`)
      run(`jobLedger.get("${id}").updatedAt -= ${ageMs}`)
      return id
    },
    get: (id: string) => read<Job>(`ledgerGet("${id}")`),
    send: (action: string) => onMessage({ source: appWindow, origin: "https://app.example", data: { type: "QUEUE_ACTION", action } }),
  }
}

check("requeue: only lost jobs, with everything they were sent with", () => {
  const panel = createSidepanel()
  const done = panel.job("completed")
  const waiting = panel.job("submitted")
  const failed = panel.job("failed", ["1boy, smile", null, 512, 768, TENSOR])
  const rejected = panel.job("rejected", ["scenery"])
  const stalled = panel.job("stalled", ["blue hair", "aqua", 1024, 1024, SEAART])
  panel.run(`jobLedger.get("${failed}").injectRetries = 3; jobLedger.get("${failed}").submitRetries = 2`)

  panel.send("requeue_lost_jobs")

  assert.deepEqual(panel.read("promptQueue"), [
    { prompt: "1boy, smile", jobId: failed, width: 512, height: 768, targetOrigin: TENSOR },
    { prompt: "scenery", jobId: rejected },
    { prompt: "blue hair", jobId: stalled, width: 1024, height: 1024, character: "aqua", targetOrigin: SEAART },
  ])
  const job = panel.get(failed)
  assert.equal(job.injectRetries, 0)
  assert.equal(job.submitRetries, 0)
  assert.deepEqual(job.history.map((h) => h.state), ["queued", "failed", "queued"])
  assert.equal(job.history[2].evidence?.reason, "retry_lost_manual")
  assert.equal(panel.get(done).state, "completed")
  assert.equal(panel.get(waiting).state, "submitted")
  const tally = panel.read<Record<string, number>>("ledgerTally()")
  assert.deepEqual([tally.total, tally.queued, tally.failed, tally.rejected, tally.stalled], [5, 3, 0, 0, 0])
  assert.equal(panel.run(`characterQueuedCounts.get("aqua")`), 1)
})

check("requeue: clears the pauses, saves, starts the queue and answers the app", () => {
  const panel = createSidepanel()
  panel.job("failed")
  const flags = ["isProcessing", "isWaitingForSlot", "isPausedForVisibility", "isPausedForError", "isPausedManually"]
  panel.run(flags.map((flag) => `${flag} = true`).join(";"))
  panel.send("requeue_lost_jobs")
  assert.deepEqual(panel.read(`[${flags.join()}]`), flags.map(() => false))
  assert.equal(panel.saved.booru_prompt_queue.length, 1)
  assert.equal(panel.started.count, 1)
  assert.deepEqual(panel.posted.at(-1), { type: "REQUEUE_LOST_ACK", count: 1, queueLength: 1, success: true })

  // Nothing lost any more: the queue stays as it is and nothing starts.
  panel.send("requeue_lost_jobs")
  assert.equal(panel.posted.at(-1).count, 0)
  assert.equal(panel.run("promptQueue.length"), 1)
  assert.equal(panel.started.count, 1)
})

check("batch report: cleared whole when idle, only its finished jobs while running", () => {
  const panel = createSidepanel()
  for (const state of ["completed", "failed", "rejected", "stalled", "submitted"]) panel.job(state)
  const queued = panel.job("queued")
  const injected = panel.job("injected")
  panel.run("isProcessing = true")
  panel.send("clear_batch_report")
  assert.deepEqual(panel.read("[...jobLedger.keys()]"), [queued, injected])
  panel.run("isProcessing = false")
  panel.send("clear_batch_report")
  assert.equal(panel.run("jobLedger.size"), 0)
})

check("watchdog: jobs that expect no download complete instead of stalling", () => {
  const panel = createSidepanel()
  panel.run(`autoDownloadEnabled = false; currentPlatform = "SeaArt"`)
  const noDownload = panel.job("submitted", ["a", null, null, null, SEAART], 60 * MINUTE)
  panel.run("ledgerWatchdogTick()")
  assert.equal(panel.get(noDownload).state, "completed")

  panel.run("autoDownloadEnabled = true")
  const otherSite = panel.job("submitted", ["b", null, null, null, TENSOR], 60 * MINUTE)
  const byPlatform = panel.job("submitted", ["c"], 60 * MINUTE)
  panel.run("ledgerWatchdogTick()")
  assert.equal(panel.get(otherSite).state, "completed")
  assert.equal(panel.get(byPlatform).state, "stalled")
})

check("watchdog: six minutes, plus 20 seconds per job in flight", () => {
  const panel = createSidepanel()
  panel.run("autoDownloadEnabled = true")
  const sent = panel.job("submitted", ["a", null, null, null, SEAART], 6 * MINUTE + 10_000)
  // One job in flight (itself): the limit is 6 min 20 s.
  panel.run("ledgerWatchdogTick()")
  assert.equal(panel.get(sent).state, "submitted")
  panel.run(`jobLedger.get("${sent}").updatedAt -= 20000`)
  // Three more waiting: 7 min 20 s.
  const waiting = [panel.job("queued"), panel.job("queued"), panel.job("injected")]
  panel.run("ledgerWatchdogTick()")
  assert.equal(panel.get(sent).state, "submitted")
  for (const id of waiting) panel.run(`ledgerTransition("${id}", "completed")`)
  panel.run("ledgerWatchdogTick()")
  assert.equal(panel.get(sent).state, "stalled")
})

check("clearing the queue empties the ledger", () => {
  const panel = createSidepanel()
  panel.job("failed")
  panel.send("requeue_lost_jobs")
  panel.send("clear")
  assert.deepEqual(panel.read("[promptQueue.length, jobLedger.size]"), [0, 0])
  assert.deepEqual(panel.saved.booru_prompt_queue, [])
  assert.deepEqual(panel.saved.booru_prompt_job_ledger, [])
})

console.log(`extension-requeue-lost: ${passed} checks passed`)
