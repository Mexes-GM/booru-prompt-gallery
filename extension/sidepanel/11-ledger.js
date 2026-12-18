// sidepanel/11-ledger.js — Job ledger: per-prompt state machine, batch tally, watchdog.
//
// Every queued prompt is a job with a jobId, tracked through the pipeline;
// the ledger backs the batch report. States:
//   queued → injected → submitted → completed
//   submitted → stalled (no image within the watchdog threshold)
//   injected → rejected (queue full / paywall), then failed if the retry is blocked too
//   failed: injection retries exhausted, or the download failed
// Failed, rejected and stalled jobs stay in the ledger so the report counts
// them, and the user can requeue them.
const JOB_STATE = Object.freeze({
  QUEUED: "queued",
  INJECTED: "injected",
  SUBMITTED: "submitted",
  COMPLETED: "completed",
  REJECTED: "rejected",
  UNCONFIRMED: "unconfirmed",
  FAILED: "failed",
  STALLED: "stalled",
});

/** Jobs keyed by jobId (persisted via persistLedger). */
const jobLedger = new Map();

// The counter keeps ids unique when several prompts arrive in the same millisecond.
let jobIdCounter = 0;
function nextJobId() {
  jobIdCounter += 1;
  return `job_${Date.now()}_${jobIdCounter}`;
}

/** Registers a new job at enqueue time and returns its jobId. */
function ledgerCreate(prompt, character, width, height, targetOrigin) {
  const jobId = nextJobId();
  jobLedger.set(jobId, {
    jobId,
    prompt,
    character: character || undefined,
    width: typeof width === "number" ? width : undefined,
    height: typeof height === "number" ? height : undefined,
    targetOrigin: targetOrigin || undefined,
    state: JOB_STATE.QUEUED,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    injectRetries: 0,
    submitRetries: 0,
    history: [{ state: JOB_STATE.QUEUED, at: Date.now() }],
  });
  persistLedger();
  return jobId;
}

/** Records a state transition. `evidence` is free-form, kept for the exported log only. */
function ledgerTransition(jobId, state, evidence) {
  const job = jobLedger.get(jobId);
  if (!job) return null;
  job.state = state;
  job.updatedAt = Date.now();
  job.history.push({ state, at: Date.now(), evidence: evidence || undefined });
  console.log(`[Ledger] ${jobId} → ${state}${evidence ? ` ${JSON.stringify(evidence)}` : ""}`);
  persistLedger();
  return job;
}

function ledgerGet(jobId) {
  return jobLedger.get(jobId) || null;
}

/** Counts per state, for the batch report and the queue pill. */
function ledgerTally() {
  const tally = {
    total: jobLedger.size,
    queued: 0, injected: 0, submitted: 0, completed: 0,
    rejected: 0, unconfirmed: 0, failed: 0, stalled: 0,
  };
  for (const job of jobLedger.values()) {
    if (tally[job.state] !== undefined) tally[job.state]++;
  }
  return tally;
}

/** The ledger as plain objects, for the app's "export_job_ledger" action. */
function exportJobLedger() {
  return Array.from(jobLedger.values()).map((job) => ({
    jobId: job.jobId,
    prompt: job.prompt,
    character: job.character || null,
    width: job.width || null,
    height: job.height || null,
    targetOrigin: job.targetOrigin || null,
    state: job.state,
    createdAt: job.createdAt,
    updatedAt: job.updatedAt,
    injectRetries: job.injectRetries,
    submitRetries: job.submitRetries,
    history: job.history,
  }));
}

/**
 * Puts every failed, rejected or stalled job back in the queue (same prompt,
 * character, size and target), keeping its ledger history. Returns the count.
 */
function requeueLostJobs() {
  const lostJobs = [];
  for (const job of jobLedger.values()) {
    if ([JOB_STATE.FAILED, JOB_STATE.REJECTED, JOB_STATE.STALLED].includes(job.state)) {
      lostJobs.push(job);
    }
  }

  if (lostJobs.length === 0) {
    dlog("[Queue] requeueLostJobs called, but no lost jobs found in ledger.");
    return 0;
  }

  dlog(`[Queue] Re-enqueueing ${lostJobs.length} lost jobs to queue for generation.`);

  for (const job of lostJobs) {
    job.injectRetries = 0;
    job.submitRetries = 0;
    ledgerTransition(job.jobId, JOB_STATE.QUEUED, { reason: "retry_lost_manual" });

    const queueItem = {
      prompt: job.prompt,
      jobId: job.jobId,
    };

    if (typeof job.width === "number" && typeof job.height === "number") {
      queueItem.width = job.width;
      queueItem.height = job.height;
    }
    if (job.character) {
      queueItem.character = job.character;
      characterQueuedCounts.set(job.character, (characterQueuedCounts.get(job.character) || 0) + 1);
    }
    if (job.targetOrigin) {
      queueItem.targetOrigin = job.targetOrigin;
    }

    promptQueue.push(queueItem);
  }

  persistQueue();
  persistLedger();

  // Clear every pause flag so processNext() runs.
  isProcessing = false;
  isWaitingForSlot = false;
  isPausedForVisibility = false;
  isPausedForError = false;
  isPausedManually = false;
  consecutiveSamePrompt = 0;
  lastGeneratedPrompt = null;

  updateQueueUI();
  processNext();

  return lostJobs.length;
}

/**
 * Watchdog: a SUBMITTED job whose image never arrives (a server-side error
 * after submission, or an image the observer missed) becomes STALLED. It is
 * not requeued automatically: the image may still arrive, and resubmitting
 * could generate it twice. Jobs that expect no download complete instead.
 */
const STALLED_THRESHOLD_MS = 6 * 60 * 1000; // 6 minutes — generous vs. GENERATE_TIMEOUT_MS (5 min) elsewhere
// Extra grace per job still in flight: a long SeaArt backlog can take longer
// than the base threshold to reach a job.
const STALLED_PER_INFLIGHT_JOB_MS = 20 * 1000; // ~20s/job of extra grace per job still ahead in the pipeline
const WATCHDOG_INTERVAL_MS = 30 * 1000;
let ledgerWatchdogTimer = null;

function ledgerWatchdogTick() {
  const now = Date.now();
  let changed = false;
  let inFlightCount = 0;
  for (const job of jobLedger.values()) {
    if (job.state === JOB_STATE.QUEUED || job.state === JOB_STATE.INJECTED || job.state === JOB_STATE.SUBMITTED) {
      inFlightCount++;
    }
  }
  const dynamicThresholdMs = STALLED_THRESHOLD_MS + inFlightCount * STALLED_PER_INFLIGHT_JOB_MS;
  for (const job of jobLedger.values()) {
    if (job.state === JOB_STATE.SUBMITTED) {
      const expectsDownload = autoDownloadEnabled && (
        (job.targetOrigin && job.targetOrigin.includes("seaart.ai")) ||
        (!job.targetOrigin && currentPlatform === "SeaArt")
      );
      if (!expectsDownload) {
        ledgerTransition(job.jobId, JOB_STATE.COMPLETED, { via: "no_download_tracking" });
        changed = true;
      } else if (now - job.updatedAt > dynamicThresholdMs) {
        ledgerTransition(job.jobId, JOB_STATE.STALLED, { staleForMs: now - job.updatedAt, thresholdUsedMs: dynamicThresholdMs, inFlightCount });
        changed = true;
      }
    }
  }
  if (changed) updateQueueUI();
}

function startLedgerWatchdog() {
  if (ledgerWatchdogTimer) return;
  ledgerWatchdogTimer = setInterval(ledgerWatchdogTick, WATCHDOG_INTERVAL_MS);
}
