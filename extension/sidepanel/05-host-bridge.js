// sidepanel/05-host-bridge.js — Queue status -> iframe, and QUEUE_ACTION / REQUEST_* / THEME_CHANGE from the iframe.

// The queue UI is rendered by the app in the iframe; this page owns the queue
// logic and pushes its state there.
function updateQueueUI() {
  try {
    // "*" because the iframe and this page have different origins; the app
    // checks event.source === window.parent instead.
    appFrame.contentWindow.postMessage({ type: "QUEUE_STATUS", queueLength: promptQueue.length, isProcessing, isWaitingForSlot, isPausedForVisibility, isPausedForError, isPausedManually, currentActiveTasks, seaArtLimit, platform: currentPlatform, batchTally: ledgerTally(), autoDownloadEnabled, backgroundGenerationEnabled, characterSubfoldersEnabled }, "*");
  } catch (_) {
    // iframe may not be ready yet
  }
}

window.addEventListener("message", (e) => {
  if (e.source !== appFrame.contentWindow) return;
  try { if (e.origin !== new URL(appFrame.src).origin) return; } catch (_) { return; }
  if (e.data && e.data.type === "QUEUE_ACTION") {
    // targetKind: "prompt" (default) | "generate" | "queue" | "width" | "height".
    if (e.data.action === "target") startTargeting(e.data.targetKind);
    if (e.data.action === "clear") clearQueue();
    // Manual pause is not cleared by new prompts, unlike the automatic pauses.
    if (e.data.action === "pause") {
      isPausedManually = true;
      updateQueueUI();
    }
    if (e.data.action === "resume") {
      isPausedManually = false;
      updateQueueUI();
      processNext();
    }
    if (e.data.action === "set_auto_download") {
      autoDownloadEnabled = !!e.data.value;
      persistQueue();
      if (autoDownloadEnabled) startAutoDownloadObserver();
      else stopAutoDownloadObserver();
    }
    if (e.data.action === "set_character_subfolders") {
      characterSubfoldersEnabled = !!e.data.value;
      persistQueue();
      updateQueueUI();
    }
    // The toggle click's user gesture survives this postMessage hop, which is
    // what lets AudioContext.resume() succeed.
    if (e.data.action === "set_background_generation") {
      backgroundGenerationEnabled = !!e.data.value;
      persistQueue();
      if (backgroundGenerationEnabled) {
        startBackgroundAudioKeepAlive();
        if (isPausedForVisibility) {
          isPausedForVisibility = false;
          updateQueueUI();
          processNext();
        }
      } else {
        stopBackgroundAudioKeepAlive();
      }
      updateQueueUI();
    }
    // step: "idle" | "busy"
    if (e.data.action === "capture_busy_signal") captureBusySignalStep(e.data.step);
    // value: positive int; unlimited: true skips all queue waits for the origin.
    if (e.data.action === "set_concurrency_limit") setConcurrencyLimitForActiveTab(e.data.value, e.data.unlimited);
    if (e.data.action === "export_job_ledger") {
      try {
        appFrame.contentWindow.postMessage({ type: "JOB_LEDGER_EXPORT", jobs: exportJobLedger(), tally: ledgerTally() }, "*");
      } catch (_) { /* iframe not ready */ }
    }
    if (e.data.action === "requeue_lost_jobs" || e.data.action === "retry_lost_jobs") {
      const count = requeueLostJobs();
      try {
        appFrame.contentWindow.postMessage({
          type: "REQUEUE_LOST_ACK",
          count,
          queueLength: promptQueue.length,
          success: true,
        }, "*");
      } catch (_) { /* iframe not ready */ }
    }
    // Start the next batch report from zero. When idle, clear the whole ledger
    // so lingering submitted jobs don't stall later.
    if (e.data.action === "clear_batch_report") {
      if (promptQueue.length === 0 && !isProcessing) {
        jobLedger.clear();
      } else {
        for (const [jobId, job] of jobLedger.entries()) {
          if ([JOB_STATE.COMPLETED, JOB_STATE.FAILED, JOB_STATE.REJECTED, JOB_STATE.STALLED, JOB_STATE.SUBMITTED].includes(job.state)) {
            jobLedger.delete(jobId);
          }
        }
      }
      persistLedger();
      updateQueueUI();
    }
  }
  // Older deployments don't send POCKET_READY but always request the status on mount.
  if (e.data && (e.data.type === "POCKET_READY" || e.data.type === "REQUEST_QUEUE_STATUS")) {
    bootMarkReady();
  }
  if (e.data && e.data.type === "REQUEST_QUEUE_STATUS") {
    updateQueueUI();
  }
  if (e.data && e.data.type === "REQUEST_SITE_PROFILE_STATUS") {
    sendSiteProfileStatus();
  }
  // The app's resolved theme, so the wrapper matches an in-app override.
  if (e.data && e.data.type === "THEME_CHANGE") {
    const t = e.data.theme === "light" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", t);
    try { localStorage.setItem("booru_sidebar_theme", t); } catch (_) {}
  }
  if (e.data && e.data.type === "LOCALE_CHANGE") {
    applyHostLocale(e.data.locale);
  }
});
