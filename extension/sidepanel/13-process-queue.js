// sidepanel/13-process-queue.js — processNext: the queue driver (one item at a time).

/**
 * Marks the job submitted, recording whether the active task count rose
 * since the pre-click snapshot. Report only: SeaArt shows new tasks seconds
 * late, and re-queuing on "no increase yet" re-submitted successful prompts.
 */
async function confirmSubmitByDelta(jobId, tabId, preClickSnapshot, context) {
  if (!jobId) return true; // no ledger entry to update (e.g. legacy path) -- nothing to do
  const job = ledgerGet(jobId);
  if (!job || job.state !== JOB_STATE.INJECTED) return true; // already transitioned (e.g. rejected) -- don't override

  const postSnapshot = await countActiveTasks(tabId);
  const activeTasksIncreased = postSnapshot.activeTasks > preClickSnapshot.activeTasks;
  console.log(`[Queue][Ledger][confirmSubmitByDelta] ${jobId} context="${context}" activeTasks ${preClickSnapshot.activeTasks} -> ${postSnapshot.activeTasks} (increased=${activeTasksIncreased}) seaArtLimit=${seaArtLimit} currentPlatform="${currentPlatform}"`);

  ledgerTransition(jobId, JOB_STATE.SUBMITTED, {
    via: context,
    activeTasksBefore: preClickSnapshot.activeTasks,
    activeTasksAfter: postSnapshot.activeTasks,
    confidence: activeTasksIncreased ? "confirmed" : "no_delta_observed",
  });
  return true;
}

async function processNext() {
  // Guard: only one processNext flow at a time
  if (isProcessing || isWaitingForSlot || isPausedForError || isPausedManually || promptQueue.length === 0) return;

  isProcessing = true;
  updateQueueUI();

  // The target tab is found independently of the active tab, so the queue
  // keeps running when the user switches tabs.
  const WORKFLOW_PATHS = ["/workflow", "/canvas", "/comfyui", "/generate", "/models"];

  chrome.tabs.query({ currentWindow: true }, async (allTabs) => {
    // Peek (don't shift yet) to honor the origin pinned at enqueue time.
    const pinnedItem = promptQueue[0];
    const pinnedOrigin = pinnedItem && pinnedItem.targetOrigin ? pinnedItem.targetOrigin : null;

    let activeTab = null;
    const currentActive = allTabs.find(t => t.active);

    // 0. A pinned prompt only goes to its own origin, or the same platform
    //    (www vs non-www), never to another platform.
    if (pinnedOrigin) {
      activeTab =
        allTabs.find(t => t.url && originFromUrl(t.url) === pinnedOrigin) ||
        allTabs.find(t => {
          if (!t.url) return false;
          const p = platformFromUrl(pinnedOrigin);
          return p !== "Unknown" && platformFromUrl(t.url) === p;
        }) ||
        null;

      if (!activeTab) {
        // Pause; adding a prompt or clearing the queue resumes.
        console.warn(`[Queue] Target site for the next prompt (${pinnedOrigin}) is not open — pausing so it isn't sent to a different platform.`);
        isProcessing = false;
        updateQueueUI();
        return;
      }
      dlog(`[Queue][processNext] Pinned to origin "${pinnedOrigin}" → tab id=${activeTab.id} url="${activeTab.url}"`);
    }

    // 1. The active tab, if it's a supported platform or a local UI.
    if (!activeTab && currentActive && currentActive.url && (
      urlHasAnyHost(currentActive.url, PLATFORM_DOMAINS) ||
      isLocalUiUrl(currentActive.url)
    )) {
      activeTab = currentActive;
    }

    // 1b. The active tab, if the user configured its site via Target, so it
    //     beats background platform tabs.
    if (!activeTab && currentActive && isInjectableTabUrl(currentActive.url)) {
      const activeOrigin = originFromUrl(currentActive.url);
      if (activeOrigin && siteProfiles[activeOrigin]) {
        activeTab = currentActive;
        dlog(`[Queue][processNext] Active tab has a configured SiteProfile ("${activeOrigin}") not on PLATFORM_DOMAINS — using it over any background platform tab.`);
      }
    }

    // 2. A workflow/canvas page on a supported platform.
    if (!activeTab) {
      activeTab = allTabs.find(t =>
        t.url && PLATFORM_DOMAINS.some(d => t.url.includes(d)) &&
        WORKFLOW_PATHS.some(p => t.url.includes(p))
      );
    }

    // 3. Any tab on a supported platform.
    if (!activeTab) {
      activeTab = allTabs.find(t =>
        t.url && PLATFORM_DOMAINS.some(d => t.url.includes(d))
      );
    }

    // 4. Last resort: the currently active tab (even if we don't recognize the URL)
    if (!activeTab) activeTab = currentActive;

    if (
      !activeTab ||
      !activeTab.id ||
      !isInjectableTabUrl(activeTab.url)
    ) {
      console.warn("[Queue] No valid tab found, pausing queue.");
      isProcessing = false;
      updateQueueUI();
      return;
    }

    const tabId = activeTab.id;

    // The platform logic and the auto-download gate follow the tab in use.
    currentPlatform = platformFromUrl(activeTab.url);

    // Wait while the tab is hidden (unless background generation is on).
    async function waitForVisibility() {
      return new Promise(resolve => {
        async function check() {
          const { isHidden } = await countActiveTasks(tabId);
          if (isHidden && !backgroundGenerationEnabled) {
            if (!isPausedForVisibility) {
              dlog("[SeaArt Queue] Tab is hidden. Pausing queue before injection.");
              isPausedForVisibility = true;
              updateQueueUI();
            }
            setTimeout(check, 2000);
          } else {
            if (isPausedForVisibility) {
              isPausedForVisibility = false;
              updateQueueUI();
            }
            resolve();
          }
        }
        check();
      });
    }

    await waitForVisibility();

    // Queue strategy: mode "button" on a known platform gets the paywall- and
    // modal-aware logic; otherwise Level 2 (container), Level 1 (button watch)
    // or Level 0 (pacing) after injection. "unlimited" skips all of them.
    const queueConfig = await resolveQueueConfigForTab(tabId);
    const KNOWN_PLATFORMS = ["SeaArt", "TensorArt", "TensorHub", "Yodayo"];
    const usePlatformSpecificQueueLogic = !queueConfig.unlimited && queueConfig.mode === "button" && KNOWN_PLATFORMS.includes(currentPlatform);
    dlog(`[Queue][processNext] ▶ tabId=${tabId} platform="${currentPlatform}" queueConfig.mode="${queueConfig.mode}" unlimited=${!!queueConfig.unlimited} → usePlatformSpecificQueueLogic=${usePlatformSpecificQueueLogic} (${queueConfig.unlimited ? "unlimited override: skipping all queue waits" : usePlatformSpecificQueueLogic ? "platform-specific pre-flight + waitForGenerateButtonFree" : queueConfig.mode === "container" ? "will use Level 2 container watch post-injection" : "will use Level 1 button-watch or Level 0 pacing post-injection"})`);

    // Pre-flight (platform path only): don't inject while at the task limit,
    // which would only trigger the upgrade modal.
    if (usePlatformSpecificQueueLogic) {
    dlog(`[Queue][Platform] Pre-flight check: probing task counter/paywall modal before injection (platform="${currentPlatform}")...`);
    const preCheck = await countActiveTasks(tabId);
    currentActiveTasks = preCheck.activeTasks;

    if (preCheck.detectedLimit) seaArtLimit = preCheck.detectedLimit;
    if (preCheck.hasUpgradeModal && !seaArtLimit) {
      seaArtLimit = Math.max(1, preCheck.activeTasks);
    }

    if (seaArtLimit && preCheck.activeTasks >= seaArtLimit) {
      dlog(`[SeaArt Queue] Pre-flight: at limit (${preCheck.activeTasks}/${seaArtLimit}). Waiting for slot...`);
      isWaitingForSlot = true;
      // isProcessing stays true to prevent re-entry during the wait.
      updateQueueUI();
      await waitUntilSystemReady(tabId);
      isProcessing = false;
      isWaitingForSlot = false;
      processNext();
      return;
    }

    await waitUntilSystemReady(tabId);
    } // end usePlatformSpecificQueueLogic pre-flight

    const queueItem = promptQueue.shift();
    persistQueue();

    const promptText = queueItem && typeof queueItem.prompt === "string" ? queueItem.prompt : null;

    // Always logged, to correlate with the exported ledger.
    console.log(`[Queue] ▶ Pulling next item — jobId=${queueItem?.jobId || "none"} remainingInQueue=${promptQueue.length} prompt="${(promptText || "").slice(0, 60)}..."`);

    if (!promptText || promptText.trim() === "") {
      console.warn("[Queue] Invalid or empty prompt pulled from queue, skipping:", queueItem);
      isProcessing = false;
      isWaitingForSlot = false;
      updateQueueUI();
      processNext();
      return;
    }

    // Safety: pause when the same prompt repeats more than MAX_CONSECUTIVE_SAME times.
    if (lastGeneratedPrompt !== null && promptText.trim() === lastGeneratedPrompt.trim()) {
      consecutiveSamePrompt++;
      console.warn(`[Queue Safety] Same prompt as last generation (${consecutiveSamePrompt}/${MAX_CONSECUTIVE_SAME}): "${promptText.substring(0, 80)}..." jobId=${queueItem?.jobId || "none"}`);
      if (consecutiveSamePrompt > MAX_CONSECUTIVE_SAME) {
        console.error(`[Queue Safety] ⚠ PAUSING QUEUE: Same prompt generated ${consecutiveSamePrompt} times in a row. This looks like a bug. jobId=${queueItem?.jobId || "none"} remainingInQueue=${promptQueue.length}`);
        if (queueItem?.jobId) {
          const job = ledgerGet(queueItem.jobId);
          console.error(`[Queue Safety]   Ledger history for ${queueItem.jobId}:`, job ? JSON.stringify(job.history) : "not found");
        }
        promptQueue.unshift(queueItem); // Put it back
        persistQueue();
        isPausedForError = true;
        isProcessing = false;
        updateQueueUI();
        return;
      }
    } else {
      consecutiveSamePrompt = 0;
    }

    // Re-installs the observer if the page was reloaded (idempotent).
    if (autoDownloadEnabled && currentPlatform === "SeaArt") {
      startAutoDownloadObserver();
    }

    const promptLocator = await resolveFieldLocatorForTab(tabId, "promptField");
    const generateLocator = await resolveFieldLocatorForTab(tabId, "generateButton");
    const queueContainerLocator = await resolveQueueContainerLocatorForTab(tabId);

    // "Match image resolution": the item carries width/height only when enabled.
    const hasSizeRequest = typeof queueItem.width === "number" && typeof queueItem.height === "number";
    dlog(`[Queue][MatchResolution] queueItem=${JSON.stringify(queueItem)} hasSizeRequest=${hasSizeRequest}`);

    // LiteGraph first, in its own MAIN-world call (see tryApplyLiteGraphSize);
    // a quick no-op elsewhere.
    let liteGraphApplied = false;
    if (hasSizeRequest) {
      const liteGraphResult = await tryApplyLiteGraphSize(tabId, queueItem.width, queueItem.height);
      liteGraphApplied = liteGraphResult.applied;
    }

    const widthLocator = (hasSizeRequest && !liteGraphApplied) ? await resolveFieldLocatorForTab(tabId, "widthField") : null;
    const heightLocator = (hasSizeRequest && !liteGraphApplied) ? await resolveFieldLocatorForTab(tabId, "heightField") : null;
    const sizeConfig = hasSizeRequest
      ? { width: queueItem.width, height: queueItem.height, widthLocator, heightLocator, liteGraphApplied }
      : null;
    if (hasSizeRequest) {
      dlog(`[Queue][MatchResolution] sizeConfig for this send: ${JSON.stringify({ width: sizeConfig.width, height: sizeConfig.height, liteGraphApplied })}`);
    }
    if (hasSizeRequest && !liteGraphApplied && (!widthLocator || !heightLocator)) {
      dlog(`[Queue][MatchResolution] Size requested (${queueItem.width}x${queueItem.height}) — LiteGraph path didn't apply and width/height fields aren't Target-configured for this origin. Sending prompt without resizing.`);
    }

    // Baseline for confirmSubmitByDelta.
    const preClickSnapshot = await countActiveTasks(tabId);
    // The history card this click creates gets tagged with the jobId.
    await armAutoDLJob(tabId, queueItem.jobId);
    const injectResult = await injectPromptToTab(tabId, promptText, promptLocator, generateLocator, sizeConfig);

    if (!injectResult.success) {
      disarmAutoDLJob(tabId, queueItem.jobId);
      currentPromptRetries++;
      console.warn(`[Queue] Prompt injection failed (attempt ${currentPromptRetries}/${MAX_PROMPT_RETRIES}), reason: ${injectResult.reason}`);
      if (queueItem.jobId) ledgerTransition(queueItem.jobId, JOB_STATE.QUEUED, { reason: "inject_failed", detail: injectResult.reason, attempt: currentPromptRetries });

      if (currentPromptRetries >= MAX_PROMPT_RETRIES) {
        console.error(`[Queue] ✗ Skipping prompt after ${MAX_PROMPT_RETRIES} failed attempts: "${promptText.substring(0, 80)}..."`);
        console.error(`[Queue]   Last failure reason: ${injectResult.reason}`);
        currentPromptRetries = 0;
        if (queueItem.jobId) ledgerTransition(queueItem.jobId, JOB_STATE.FAILED, { reason: "max_inject_retries_exhausted", lastReason: injectResult.reason });
        persistQueue();
        isProcessing = false;
        updateQueueUI();
        setTimeout(processNext, 2000);
        return;
      }

      promptQueue.unshift(queueItem);
      persistQueue();
      isProcessing = false;
      updateQueueUI();
      // Exponential backoff: 2s, 4s, 8s
      const backoffMs = 2000 * Math.pow(2, currentPromptRetries - 1);
      dlog(`[Queue] Retrying in ${backoffMs}ms...`);
      setTimeout(processNext, backoffMs);
      return;
    }

    currentPromptRetries = 0;
    lastGeneratedPrompt = promptText;
    console.log(`[Queue] ✓ Injected jobId=${queueItem.jobId || "none"} hasButton=${injectResult.hasButton} usePlatformSpecificQueueLogic=${usePlatformSpecificQueueLogic} queueConfig.mode="${queueConfig.mode}" platform="${currentPlatform}"`);
    if (queueItem.jobId) ledgerTransition(queueItem.jobId, JOB_STATE.INJECTED, { hasButton: injectResult.hasButton });
    // On the platform path the prompt is recorded once the paywall check
    // passes, so each image maps to exactly one entry.
    if (!(injectResult.hasButton && usePlatformSpecificQueueLogic)) {
      recordSentPrompt({ prompt: promptText, character: queueItem.character, jobId: queueItem.jobId });
    }

    if (injectResult.hasButton && usePlatformSpecificQueueLogic) {
      dlog(`[Queue][Platform] Watching Generate button with platform-specific paywall/modal-aware logic (waitForGenerateButtonFree)...`);
      const waitResult = await waitForGenerateButtonFree(tabId);

      if (waitResult?.status === "limit_reached") {
        dlog("[SeaArt Queue] Hit paywall/upgrade modal! Recalibrating queue knowledge.");
        if (waitResult.detectedLimit) {
          seaArtLimit = waitResult.detectedLimit;
        } else if (!seaArtLimit) {
          const postCheck = await countActiveTasks(tabId);
          seaArtLimit = Math.max(1, postCheck.detectedLimit || postCheck.activeTasks || waitResult.activeTasks || 1);
        }

        currentActiveTasks = seaArtLimit;
        console.warn(`[SeaArt Queue] Limit reached. Calibrated: ${currentActiveTasks}/${seaArtLimit}.`);
        if (queueItem.jobId) ledgerTransition(queueItem.jobId, JOB_STATE.REJECTED, { reason: "limit_reached", detectedLimit: seaArtLimit });
        disarmAutoDLJob(tabId, queueItem.jobId); // the modal blocked it: no task, no history card

        // Retry once when a slot opens, without re-queuing (that would loop);
        // if still blocked, skip the prompt.
        isWaitingForSlot = true;
        updateQueueUI();

        dlog(`[SeaArt Queue] Waiting for slot before retrying prompt (no re-queue)...`);
        await waitUntilSystemReady(tabId);
        isWaitingForSlot = false;
        updateQueueUI();

        dlog(`[SeaArt Queue] Retrying blocked prompt: "${promptText.substring(0, 60)}..."`);
        await armAutoDLJob(tabId, queueItem.jobId);
        const retryResult = await injectPromptToTab(tabId, promptText, promptLocator, generateLocator, sizeConfig);

        if (!retryResult.success) {
          disarmAutoDLJob(tabId, queueItem.jobId);
          console.warn(`[SeaArt Queue] Retry injection failed (${retryResult.reason}), skipping prompt.`);
          consecutiveSamePrompt = 0;
          if (queueItem.jobId) ledgerTransition(queueItem.jobId, JOB_STATE.FAILED, { reason: "retry_after_limit_inject_failed", detail: retryResult.reason });
          isProcessing = false;
          updateQueueUI();
          processNext();
          return;
        }

        if (retryResult.hasButton) {
          const retryWait = await waitForGenerateButtonFree(tabId);
          if (retryWait?.status === "limit_reached") {
            console.warn(`[SeaArt Queue] Prompt still blocked after retry, skipping to next.`);
            disarmAutoDLJob(tabId, queueItem.jobId);
            consecutiveSamePrompt = 0;
            if (queueItem.jobId) ledgerTransition(queueItem.jobId, JOB_STATE.FAILED, { reason: "still_limit_reached_after_retry" });
            isProcessing = false;
            updateQueueUI();
            processNext();
            return;
          }
        }

        consecutiveSamePrompt = 0;
        lastGeneratedPrompt = promptText;
        recordSentPrompt({ prompt: promptText, character: queueItem.character, jobId: queueItem.jobId });
        if (queueItem.jobId) ledgerTransition(queueItem.jobId, JOB_STATE.SUBMITTED, { via: "retry_after_limit" });
        await new Promise((r) => setTimeout(r, GRACE_PERIOD_MS));
        isProcessing = false;
        updateQueueUI();
        processNext();
        return;
      }

      if (waitResult?.status !== "free") {
        console.warn("[Queue] Generate button did not free up within timeout, moving on.");
      }

      // No paywall/limit modal appeared — the generation was accepted.
      recordSentPrompt({ prompt: promptText, character: queueItem.character, jobId: queueItem.jobId });
      await confirmSubmitByDelta(queueItem.jobId, tabId, preClickSnapshot, `platform (${waitResult?.status || "unknown"})`);

      await new Promise((r) => setTimeout(r, GRACE_PERIOD_MS));
    } else if (queueConfig.mode === "container" && queueContainerLocator) {
      dlog(`[Queue][L2] Branch chosen: queueConfig.mode="container" + container locator present. busySignal: ${queueConfig.busySignal ? queueConfig.busySignal.type : "child-count"})...`);
      const waitResult = await waitForContainerQueueFree(tabId, queueContainerLocator, queueConfig.busySignal, queueConfig.concurrencyLimit, queueConfig.unlimited);
      if (waitResult.status !== "free") {
        dlog(`[Queue][L2] container watch ended with status="${waitResult.status}", proceeding anyway.`);
      }
      // No confirmSubmitByDelta here: the container watch resolves before
      // new tasks show up, so the delta always reads zero. The watch itself
      // is this mode's confirmation.
      if (queueItem.jobId) ledgerTransition(queueItem.jobId, JOB_STATE.SUBMITTED, { via: `container (${waitResult.status})` });
      await new Promise((r) => setTimeout(r, GRACE_PERIOD_MS));
    } else if (injectResult.hasButton) {
      dlog(`[Queue][L1] Branch chosen: button found post-injection, queueConfig.mode="${queueConfig.mode}" (not container, or container unconfigured)...`);
      const waitResult = await waitForGenericButtonFree(tabId, generateLocator, queueConfig.unlimited);
      if (waitResult.status !== "free") {
        dlog(`[Queue][L1] button watch ended with status="${waitResult.status}", proceeding anyway.`);
      }
      await confirmSubmitByDelta(queueItem.jobId, tabId, preClickSnapshot, `generic-button (${waitResult.status})`);
      await new Promise((r) => setTimeout(r, GRACE_PERIOD_MS));
    } else {
      const pacingMs = queueConfig.unlimited
        ? UNLIMITED_PACING_MS
        : ((queueConfig && typeof queueConfig.pacingMs === "number") ? queueConfig.pacingMs : GENERATE_PACING_DEFAULT_MS);
      dlog(`[Queue][L0] Branch chosen: no Generate button resolved (injectResult.hasButton=false). Waiting ${queueConfig.unlimited ? "minimal unlimited" : "fixed"} pacing (${pacingMs}ms).`);
      await new Promise((r) => setTimeout(r, pacingMs));
      // Best-effort "submitted"; the watchdog still flags it if no image arrives.
      if (queueItem.jobId) ledgerTransition(queueItem.jobId, JOB_STATE.SUBMITTED, { via: "level0_pacing_no_signal" });
    }

    const expectsAutoDownload = autoDownloadEnabled && (
      (queueItem.targetOrigin && queueItem.targetOrigin.includes("seaart.ai")) ||
      (!queueItem.targetOrigin && currentPlatform === "SeaArt")
    );
    if (!expectsAutoDownload && queueItem.jobId) {
      const currentJob = ledgerGet(queueItem.jobId);
      if (currentJob && currentJob.state === JOB_STATE.SUBMITTED) {
        ledgerTransition(queueItem.jobId, JOB_STATE.COMPLETED, { via: "submitted_no_download_tracking" });
      }
    }

    isProcessing = false;
    isWaitingForSlot = false;
    console.log(`[Queue] ◀ Finished cycle for jobId=${queueItem.jobId || "none"} — state=${queueItem.jobId ? (ledgerGet(queueItem.jobId)?.state || "unknown") : "no-ledger"} remainingInQueue=${promptQueue.length}`);
    updateQueueUI();
    processNext();
  });
}
