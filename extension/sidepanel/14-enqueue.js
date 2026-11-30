// sidepanel/14-enqueue.js — INJECT_PROMPT listener, enqueue pinning, iframe load resync.

/**
 * The generation tab a new prompt is pinned to: the active tab when it's a
 * supported platform, a local UI or a site configured via Target, else any
 * such tab. Resolves { origin, platform }, or null (the item queues unpinned).
 */
function resolveEnqueueTarget() {
  return new Promise((resolve) => {
    chrome.tabs.query({ currentWindow: true }, (allTabs) => {
      const isGenerationTab = (t) => {
        if (!t || !isInjectableTabUrl(t.url)) return false;
        const origin = originFromUrl(t.url);
        return PLATFORM_DOMAINS.some(d => t.url.includes(d)) || isLocalUiUrl(t.url) || !!(origin && siteProfiles[origin]);
      };

      const currentActive = allTabs.find(t => t.active);
      let tab = (currentActive && isGenerationTab(currentActive)) ? currentActive : null;
      if (!tab) tab = allTabs.find(isGenerationTab) || null;

      if (!tab || !tab.url) { resolve(null); return; }
      resolve({ origin: originFromUrl(tab.url), platform: platformFromUrl(tab.url) });
    });
  });
}

window.addEventListener("message", (event) => {
  if (!event.data) return;

  if (event.source !== appFrame.contentWindow) return;
  try { if (event.origin !== new URL(appFrame.src).origin) return; } catch (_) { return; }
  if (event.data.type === "INJECT_PROMPT") {
    const promptText = event.data.prompt;
    if (!promptText) return;

    // "Match image resolution": invalid sizes are dropped; the prompt still queues.
    const rawWidth = event.data.width;
    const rawHeight = event.data.height;
    const hasValidSize =
      typeof rawWidth === "number" && Number.isFinite(rawWidth) && rawWidth > 0 &&
      typeof rawHeight === "number" && Number.isFinite(rawHeight) && rawHeight > 0;

    const queueItem = hasValidSize
      ? { prompt: promptText, width: rawWidth, height: rawHeight }
      : { prompt: promptText };

    // Character folder name for auto-download's "group by character".
    if (typeof event.data.character === "string" && event.data.character.trim()) {
      queueItem.character = event.data.character.trim();
    }

    // Pin to the current generation tab's origin, so switching tabs mid-queue
    // doesn't send the remaining prompts to another site.
    resolveEnqueueTarget().then((target) => {
      if (target && target.origin) queueItem.targetOrigin = target.origin;
      dlog(`[Queue] Enqueue pinned to origin="${target?.origin || "none"}" (platform="${target?.platform || "Unknown"}").`);
      enqueueAndProcess(queueItem);
    });
  }
});

/** Adds the item as a new ledger job and starts processing; a new prompt
 *  also lifts the error pause. */
function enqueueAndProcess(queueItem) {
  // A fresh batch from an idle queue starts with an empty ledger.
  if (promptQueue.length === 0 && !isProcessing) {
    const hasActiveJobs = Array.from(jobLedger.values()).some(j =>
      j.state === JOB_STATE.QUEUED || j.state === JOB_STATE.INJECTED
    );
    if (!hasActiveJobs) {
      jobLedger.clear();
      persistLedger();
    }
  }

  promptQueue.push(queueItem);

  queueItem.jobId = ledgerCreate(queueItem.prompt, queueItem.character, queueItem.width, queueItem.height, queueItem.targetOrigin);
  dlog(`[Queue] + Enqueued jobId=${queueItem.jobId} queueLength=${promptQueue.length} targetOrigin="${queueItem.targetOrigin || "unpinned"}" prompt="${(queueItem.prompt || "").slice(0, 60)}..."`);

  if (queueItem.character) {
    characterQueuedCounts.set(queueItem.character, (characterQueuedCounts.get(queueItem.character) || 0) + 1);
  }

  persistQueue();

  if (isPausedForError) {
    dlog("[Queue] Resuming from error pause — user added new prompt.");
    isPausedForError = false;
    consecutiveSamePrompt = 0;
  }

  updateQueueUI();
  processNext();
}

// Status sent before the iframe loaded was lost; send it again.
appFrame.addEventListener("load", () => {
  updateQueueUI();
});
