// sidepanel/08-queue-wait.js — Waiting strategies: SeaArt/TensorArt, generic button (L1), queue container (L2).

/**
 * After clicking Generate, polls the page to detect whether SeaArt/TensorArt
 * accepted the generation or rejected it (upgrade modal / "task creation
 * failed"). SeaArt's ComfyUI Generate button never becomes busy, so polling
 * continues for POST_CLICK_MODAL_WATCH_MS whatever the button state.
 *
 * Resolves to:
 *   { status: "free" }                             – generation accepted
 *   { status: "limit_reached", activeTasks, ... }  – upgrade modal or error
 *   { status: "error" }                            – scripting failure
 *   { status: "timeout" }                          – 5-min deadline hit
 */
function waitForGenerateButtonFree(tabId) {
  return new Promise((resolve) => {
    const deadline = Date.now() + GENERATE_TIMEOUT_MS;
    const modalWatchUntil = Date.now() + POST_CLICK_MODAL_WATCH_MS;

    // Give SeaArt a moment to register the click before first poll
    setTimeout(poll, 1500);

    function poll() {
      if (Date.now() > deadline) {
        console.warn("[Queue] Timed out waiting for generation response.");
        resolve({ status: "timeout" });
        return;
      }

      chrome.scripting.executeScript(
        {
          target: { tabId, allFrames: true },
          func: () => {
            // The document and every open shadow root, in the order a deep query visits
            // them. Listed once per injection, so each query below runs once per root.
            const listRoots = () => {
              const list = [];
              const visit = (root) => {
                if (!root.querySelectorAll) return;
                list.push(root);
                const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT);
                while (walker.nextNode()) {
                  const { shadowRoot } = walker.currentNode;
                  if (shadowRoot) visit(shadowRoot);
                }
              };
              visit(document);
              return list;
            };
            let roots = listRoots();
            const querySelectorAllDeep = (selector) => {
              const found = new Set();
              for (const root of roots) {
                for (const m of root.querySelectorAll(selector)) found.add(m);
              }
              return [...found];
            };
            const querySelectorDeep = (selector) => {
              const list = querySelectorAllDeep(selector);
              return list.length > 0 ? list[0] : null;
            };

            // ── 1. Count active tasks (SeaArt & TensorArt) ──
            let activeTasks = querySelectorAllDeep(".message-process-loading-span").length;
            if (activeTasks === 0) {
              const historyItems = querySelectorAllDeep(".c-workflow-history-item");
              for (const item of historyItems) {
                const t = item.textContent?.trim() || "";
                if (
                  t.includes("Task is being created") ||
                  t.includes("Waiting to start") ||
                  t.includes("Running") ||
                  t.includes("Queued")
                ) {
                  activeTasks++;
                }
              }
            }
            
            // TensorArt shows task states in h2 elements; skip hidden ones
            // (e.g. the mobile sidebar).
            const tensorTasks = querySelectorAllDeep("h2").filter(el => {
              if (el.offsetParent === null) return false;
              const style = window.getComputedStyle(el);
              if (style.display === "none" || style.visibility === "hidden") return false;

              const txt = el.textContent?.trim() || "";
              return txt === "Generating" || txt === "Queued" || txt === "Pending" || txt === "Running";
            });
            activeTasks += tensorTasks.length;
            if (activeTasks === 0) {
              const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, null, false);
              let node;
              while (node = walker.nextNode()) {
                const txt = node.nodeValue?.trim() || "";
                if (txt.startsWith("Task is being created") || txt.startsWith("Waiting to start")) activeTasks++;
              }
            }

            // ── 2. Upgrade / paywall / queue-full modals ──
            const upgradeModalBtn = querySelectorDeep(".user-upgrade-close");
            const businessModal = querySelectorDeep(
              ".business-modal-backdrop, .user-upgrade, .hy-business-dialog"
            );
            
            const tensorModal = querySelectorDeep(".n-dialog");
            let isTensorQueueFull = false;
            let tensorCloseBtn = null;
            if (tensorModal) {
              const textContent = tensorModal.textContent || "";
              if (textContent.includes("Generate failed") && textContent.includes("Generation queue is full")) {
                isTensorQueueFull = true;
                tensorCloseBtn = tensorModal.querySelector(".n-dialog__close, .n-base-close");
              }
            }

            let hitLimit = false;
            let detectedLimit = null;

            if (upgradeModalBtn || businessModal || isTensorQueueFull) {
              hitLimit = true;

              // The limit is however many tasks were active when the modal appeared.
              detectedLimit = activeTasks || null;

              try {
                if (upgradeModalBtn) upgradeModalBtn.click();
                if (tensorCloseBtn) tensorCloseBtn.click();
                document.dispatchEvent(
                  new KeyboardEvent("keydown", {
                    key: "Escape", code: "Escape",
                    keyCode: 27, which: 27, bubbles: true,
                  })
                );
              } catch (e) { /* ignore */ }
              roots = listRoots(); // closing the modal can change the page
            }

            // ── 3. "Task creation failed" notification ──
            let taskFailed = false;
            const errorEls = querySelectorAllDeep(
              ".el-notification, .el-message, .el-message--error, " +
              "[class*='notification'], [class*='message-error'], " +
              ".el-notification__content, [class*='error-tip']"
            );
            for (const el of errorEls) {
              const txt = (el.textContent || "").toLowerCase();
              if (
                txt.includes("task creation failed") ||
                txt.includes("task failed") ||
                txt.includes("creation failed") ||
                txt.includes("tarea fallida")
              ) {
                taskFailed = true;
                break;
              }
            }

            // ── 3.5 TensorArt success toast / loading spinners ──
            let taskSucceeded = false;
            let globalBusy = false;

            if (querySelectorDeep(".n-message__icon--success-type") || 
                querySelectorAllDeep(".n-message, .n-message__content").some(el => (el.textContent || "").includes("successfully"))) {
              taskSucceeded = true;
            }

            if (querySelectorDeep(".n-spin-body, .__spin-dark-njtao5-m, .n-base-loading")) {
              globalBusy = true;
            }

            // ── 4. Generate button state ──
            const btn =
              querySelectorDeep('button[data-gtm-event="Complete Generation Image"]') ||
              querySelectorDeep('button[data-gtm-event*="Generation"]') ||
              querySelectorDeep("#txt2img_generate") ||
              querySelectorDeep(".work-flow-bottom-btn-main-text") ||
              querySelectorDeep(".work-flow-bottom-btn") ||
              (() => {
                const buttons = querySelectorAllDeep("button");
                return buttons.find((b) => {
                  const text = b.textContent?.trim().toLowerCase();
                  return (
                    text &&
                    (text === "generate" || text === "generar" ||
                     text.includes("generate image") || text.includes("generar imagen"))
                  );
                });
              })();

            if (!btn) {
              return { hitLimit, activeTasks, detectedLimit, taskFailed, taskSucceeded, globalBusy, found: false, busy: false };
            }

            const actualBtn = btn.closest("button") || btn.closest(".work-flow-bottom-btn") || btn;
            const isDisabled = actualBtn.disabled || actualBtn.getAttribute("aria-disabled") === "true" ||
              actualBtn.classList.contains("is-disabled") || actualBtn.classList.contains("disabled");
            const hasSpinner = !!actualBtn.querySelector(
              ".animate-spin, .loading, [class*='spinner'], [class*='loading']"
            );
            const computedStyle = window.getComputedStyle(actualBtn);
            const hasLowOpacity = parseFloat(computedStyle.opacity) < 0.6;
            const isPointerDisabled = computedStyle.pointerEvents === "none" || computedStyle.cursor === "not-allowed";
            const text = actualBtn.textContent?.trim().toLowerCase() || "";
            const isGeneratingText =
              text.includes("generating") || text.includes("generando") ||
              text.includes("processing") || text.includes("procesando");

            const busy = isDisabled || hasSpinner || hasLowOpacity || isPointerDisabled || isGeneratingText;
            return { hitLimit, activeTasks, detectedLimit, taskFailed, taskSucceeded, globalBusy, found: true, busy };
          },
        },
        (results) => {
          if (chrome.runtime.lastError) {
            console.warn("[Queue] Tab scripting error:", chrome.runtime.lastError.message);
            resolve({ status: "error" });
            return;
          }

          if (!results || results.length === 0) {
            resolve({ status: "error" });
            return;
          }

          let anyHitLimit = false;
          let anyTaskFailed = false;
          let anyTaskSucceeded = false;
          let anyGlobalBusy = false;
          let maxTasks = 0;
          let detectedLimit = null;
          let buttonFound = false;
          let buttonBusy = false;

          for (const r of results) {
            if (r.result?.hitLimit) anyHitLimit = true;
            if (r.result?.taskFailed) anyTaskFailed = true;
            if (r.result?.taskSucceeded) anyTaskSucceeded = true;
            if (r.result?.globalBusy) anyGlobalBusy = true;
            if (r.result?.activeTasks) maxTasks = Math.max(maxTasks, r.result.activeTasks);
            if (r.result?.detectedLimit) detectedLimit = r.result.detectedLimit;
            if (r.result?.found) {
              buttonFound = true;
              if (r.result.busy) buttonBusy = true;
            }
          }

          if (anyHitLimit) {
            console.warn(`[Queue] Upgrade modal detected! Tasks: ${maxTasks}, Limit: ${detectedLimit}`);
            resolve({ status: "limit_reached", activeTasks: maxTasks, detectedLimit, taskFailed: anyTaskFailed });
            return;
          }

          if (anyTaskFailed) {
            console.warn(`[Queue] "task creation failed" detected! Tasks: ${maxTasks}`);
            resolve({ status: "limit_reached", activeTasks: maxTasks, detectedLimit, taskFailed: true });
            return;
          }

          if (anyTaskSucceeded) {
            dlog(`[Queue] Task submitted successfully (fast-track resolve).`);
            resolve({ status: "free" });
            return;
          }

          // The upgrade modal can appear 2-4 s after the click, so keep polling
          // through the watch window even if the button looks free.
          if (anyGlobalBusy) {
            setTimeout(poll, 800);
            return;
          }

          const stillWatching = Date.now() < modalWatchUntil;
          if (stillWatching) {
            setTimeout(poll, 800);
            return;
          }

          // At capacity without the modal is not a block: SeaArt queues
          // tasks beyond the displayed limit.
          if (seaArtLimit && maxTasks >= seaArtLimit) {
            dlog(`[Queue] Active tasks at capacity (${maxTasks}/${seaArtLimit}) but no modal — generation was accepted.`);
          }
          if (!buttonFound || !buttonBusy) {
            resolve({ status: "free" });
          } else {
            setTimeout(poll, POLL_INTERVAL_MS);
          }
        }
      );
    }
  });
}

// ── Generic strategies for any site ──────────────────────────────────────────
//   Level 0 (pacing): wait a fixed delay after the click (pacingMs, or
//     GENERATE_PACING_DEFAULT_MS).
//   Level 1 (watch button): poll the Generate button for disabled / spinner /
//     opacity / "generating" text cues, with a hard timeout.
const GENERATE_PACING_DEFAULT_MS = 6000;
// Level 0 delay for sites marked "unlimited": just enough for the click to register.
const UNLIMITED_PACING_MS = 500;
const GENERIC_BUTTON_WATCH_TIMEOUT_MS = 2 * 60 * 1000; // 2 minutes — shorter than the SeaArt-specific 5 min, since there's no modal to wait out
const GENERIC_BUTTON_POLL_INTERVAL_MS = 1000;

/**
 * Level 1: poll the Generate button (persisted locator first, then a text
 * search) until it no longer looks busy. No platform-specific logic, so it is
 * safe on unknown sites. Resolves { status: "free" | "timeout" | "no_button" }.
 */
function waitForGenericButtonFree(tabId, generateLocator, unlimited) {
  return new Promise((resolve) => {
    if (unlimited) {
      dlog(`[Queue][L1] ▶ waitForGenericButtonFree tabId=${tabId} unlimited=true → skipping button-busy polling, resolving free immediately.`);
      resolve({ status: "free" });
      return;
    }
    const deadline = Date.now() + GENERIC_BUTTON_WATCH_TIMEOUT_MS;
    const startedAt = Date.now();
    let pollCount = 0;
    dlog(`[Queue][L1] ▶ waitForGenericButtonFree tabId=${tabId} hasLocator=${!!generateLocator} timeoutMs=${GENERIC_BUTTON_WATCH_TIMEOUT_MS}`);
    setTimeout(poll, 800); // let the click register before the first poll

    function poll() {
      if (Date.now() > deadline) {
        dlog(`[Queue][L1] ◀ TIMEOUT after ${pollCount} poll(s) / ${Date.now() - startedAt}ms`);
        resolve({ status: "timeout" });
        return;
      }
      pollCount++;
      chrome.scripting.executeScript(
        {
          target: { tabId, allFrames: true },
          func: (locator) => {
            const tryQuery = (root, selector) => { try { return root.querySelector(selector); } catch (_) { return null; } };
            let btn = null;
            if (locator && Array.isArray(locator.candidates)) {
              for (const cand of locator.candidates) {
                if (cand.type === "stable-attribute" || cand.type === "structural-path") {
                  btn = tryQuery(document, cand.selector);
                } else if (cand.type === "shadow-path" && Array.isArray(cand.selectors)) {
                  let root = document, el = null;
                  for (let i = 0; i < cand.selectors.length; i++) {
                    el = tryQuery(root, cand.selectors[i]);
                    if (!el) break;
                    if (i < cand.selectors.length - 1) {
                      if (!el.shadowRoot) { el = null; break; }
                      root = el.shadowRoot;
                    }
                  }
                  btn = el;
                }
                if (btn) break;
              }
            }
            if (!btn) {
              const buttons = Array.from(document.querySelectorAll("button"));
              btn = buttons.find((b) => {
                const t = b.textContent?.trim().toLowerCase();
                return t && (t === "generate" || t === "generar" || t.includes("generate image") || t.includes("generar imagen"));
              });
            }
            if (!btn) return { found: false, busy: false };

            const actualBtn = btn.closest("button") || btn.closest(".work-flow-bottom-btn") || btn;
            const isDisabled = actualBtn.disabled || actualBtn.getAttribute("aria-disabled") === "true" ||
              actualBtn.classList.contains("is-disabled") || actualBtn.classList.contains("disabled");
            const hasSpinner = !!actualBtn.querySelector(".animate-spin, .loading, [class*='spinner'], [class*='loading']");
            const computedStyle = window.getComputedStyle(actualBtn);
            const hasLowOpacity = parseFloat(computedStyle.opacity) < 0.6;
            const isPointerDisabled = computedStyle.pointerEvents === "none" || computedStyle.cursor === "not-allowed";
            const text = actualBtn.textContent?.trim().toLowerCase() || "";
            const isGeneratingText = text.includes("generating") || text.includes("generando") || text.includes("processing") || text.includes("procesando");
            return { found: true, busy: isDisabled || hasSpinner || hasLowOpacity || isPointerDisabled || isGeneratingText };
          },
          args: [generateLocator || null],
        },
        (results) => {
          if (chrome.runtime.lastError || !results || results.length === 0) {
            dlog(`[Queue][L1] ◀ poll#${pollCount} scripting error/no-results (lastError=${chrome.runtime.lastError?.message || "none"}) → no_button`);
            resolve({ status: "no_button" });
            return;
          }
          let anyFound = false, anyBusy = false;
          for (const r of results) {
            if (r.result?.found) anyFound = true;
            if (r.result?.busy) anyBusy = true;
          }
          dlog(`[Queue][L1]   poll#${pollCount} (${Date.now() - startedAt}ms elapsed): found=${anyFound} busy=${anyBusy}`);
          if (!anyFound) { dlog(`[Queue][L1] ◀ button not found on page → no_button`); resolve({ status: "no_button" }); return; }
          if (anyBusy) { setTimeout(poll, GENERIC_BUTTON_POLL_INTERVAL_MS); return; }
          dlog(`[Queue][L1] ◀ free after ${pollCount} poll(s) / ${Date.now() - startedAt}ms`);
          resolve({ status: "free" });
        }
      );
    }
  });
}

// ── Level 2: queue container + busy signal ───────────────────────────────────
// queue.mode === "container": the user targeted the page's queue container.
// Busy while a count reaches concurrencyLimit (default 1), counting by
// busySignal.type:
//   "text"  — occurrences of the comma-separated keywords in the container's text;
//   "class" — elements matching busySignal.value (a CSS selector);
//   none    — the container's direct children.
const CONTAINER_QUEUE_POLL_INTERVAL_MS = 1500;
const CONTAINER_QUEUE_TIMEOUT_MS = 5 * 60 * 1000; // 5 minutes, matches the platform-specific ceiling

/**
 * Level 2: poll the queue container until it no longer looks busy.
 * Resolves { status: "free" | "timeout" | "no_container" }. The arguments are
 * the starting config; every poll re-reads the live profile so wizard changes
 * made during a (up to 5 minute) wait take effect.
 */
function waitForContainerQueueFree(tabId, containerLocator, busySignal, concurrencyLimit, unlimited) {
  return new Promise((resolve) => {
    if (unlimited) {
      dlog(`[Queue][L2] ▶ waitForContainerQueueFree tabId=${tabId} unlimited=true → skipping all polling, resolving free immediately.`);
      resolve({ status: "free" });
      return;
    }
    const deadline = Date.now() + CONTAINER_QUEUE_TIMEOUT_MS;
    const startedAt = Date.now();
    let pollCount = 0;
    dlog(`[Queue][L2] ▶ waitForContainerQueueFree tabId=${tabId} hasContainerLocator=${!!containerLocator} busySignal=${busySignal ? `${busySignal.type}:"${busySignal.value}"` : "none (child-count fallback)"} concurrencyLimit=${concurrencyLimit ?? "1 (default)"} timeoutMs=${CONTAINER_QUEUE_TIMEOUT_MS}`);
    setTimeout(poll, 800);

    async function poll() {
      if (Date.now() > deadline) {
        dlog(`[Queue][L2] ◀ TIMEOUT after ${pollCount} poll(s) / ${Date.now() - startedAt}ms`);
        resolve({ status: "timeout" });
        return;
      }
      pollCount++;

      const liveConfig = await resolveQueueConfigForTab(tabId);
      if (liveConfig.unlimited) {
        dlog(`[Queue][L2] ◀ unlimited turned on mid-wait (poll#${pollCount}) → resolving free immediately.`);
        resolve({ status: "free" });
        return;
      }
      const liveContainerLocator = (await resolveQueueContainerLocatorForTab(tabId)) || containerLocator;
      const liveBusySignal = liveConfig.busySignal || null;
      const liveConcurrencyLimit = liveConfig.concurrencyLimit;

      chrome.scripting.executeScript(
        {
          target: { tabId, allFrames: true },
          func: (locator, signal, limit) => {
            const tryQuery = (root, selector) => { try { return root.querySelector(selector); } catch (_) { return null; } };
            let container = null;
            if (locator && Array.isArray(locator.candidates)) {
              for (const cand of locator.candidates) {
                if (cand.type === "stable-attribute" || cand.type === "structural-path") {
                  container = tryQuery(document, cand.selector);
                } else if (cand.type === "shadow-path" && Array.isArray(cand.selectors)) {
                  let root = document, el = null;
                  for (let i = 0; i < cand.selectors.length; i++) {
                    el = tryQuery(root, cand.selectors[i]);
                    if (!el) break;
                    if (i < cand.selectors.length - 1) {
                      if (!el.shadowRoot) { el = null; break; }
                      root = el.shadowRoot;
                    }
                  }
                  container = el;
                }
                if (container) break;
              }
            }
            if (!container) return { found: false, busy: false };

            if (signal && signal.type === "text" && signal.value) {
              const keywords = String(signal.value).split(",").map(s => s.trim().toLowerCase()).filter(Boolean);
              const text = (container.textContent || "").toLowerCase();
              // Keyword occurrences approximate how many items are active.
              let matchCount = 0;
              for (const kw of keywords) {
                if (!kw) continue;
                matchCount += text.split(kw).length - 1;
              }
              const effectiveLimit = typeof limit === "number" && limit > 0 ? limit : 1;
              const busy = matchCount >= effectiveLimit;
              return { found: true, busy, signalType: "text", matchCount, effectiveLimit, matchedKeywords: keywords.filter(kw => text.includes(kw)) };
            }
            if (signal && signal.type === "class" && signal.value) {
              let count = 0;
              try { count = container.querySelectorAll(signal.value).length; } catch (_) { count = 0; }
              const effectiveLimit = typeof limit === "number" && limit > 0 ? limit : 1;
              const busy = count >= effectiveLimit;
              return { found: true, busy, signalType: "class", matchCount: count, effectiveLimit };
            }
            const childCount = container.children ? container.children.length : 0;
            const effectiveLimit = typeof limit === "number" && limit > 0 ? limit : 1;
            return { found: true, busy: childCount >= effectiveLimit, childCount, signalType: "child-count", effectiveLimit };
          },
          args: [liveContainerLocator || null, liveBusySignal, liveConcurrencyLimit || null],
        },
        (results) => {
          if (chrome.runtime.lastError || !results || results.length === 0) {
            dlog(`[Queue][L2] ◀ poll#${pollCount} scripting error/no-results (lastError=${chrome.runtime.lastError?.message || "none"}) → no_container`);
            resolve({ status: "no_container" });
            return;
          }
          let anyFound = false, anyBusy = false;
          let detail = null;
          for (const r of results) {
            if (r.result?.found) { anyFound = true; detail = r.result; }
            if (r.result?.busy) anyBusy = true;
          }
          dlog(`[Queue][L2]   poll#${pollCount} (${Date.now() - startedAt}ms elapsed): found=${anyFound} busy=${anyBusy}`, detail || {});
          if (!anyFound) { dlog(`[Queue][L2] ◀ container not found on page → no_container`); resolve({ status: "no_container" }); return; }
          if (anyBusy) { setTimeout(poll, CONTAINER_QUEUE_POLL_INTERVAL_MS); return; }
          dlog(`[Queue][L2] ◀ free after ${pollCount} poll(s) / ${Date.now() - startedAt}ms`);
          resolve({ status: "free" });
        }
      );
    }
  });
}

/** The persisted queue container locator for the tab's origin, or null. */
async function resolveQueueContainerLocatorForTab(tabId) {
  const profile = await getTabProfile(tabId);
  return (profile && profile.queue && profile.queue.container && profile.queue.container.locator) || null;
}

/** Container classes captured by the "idle" step. */
let busySignalIdleSnapshot = null;

/**
 * One step of learning the busy signal live: snapshot the classes inside the
 * queue container while idle, then while a generation runs. A class that only
 * appears while busy (spinner-like names preferred) is saved as
 * `queue.busySignal = { type: "class", value: selector }`. Progress goes to
 * the app as TARGET_STATUS.
 */
function captureBusySignalStep(step) {
  dlog(`[BusySignal] ▶ captureBusySignalStep step="${step}"`);
  chrome.tabs.query({ currentWindow: true }, (allTabs) => {
    const { tab, urlHidden } = resolveTargetTab(allTabs);
    if (!tab || !tab.id) {
      // A hidden URL means <all_urls> was revoked after the Prompt step granted it.
      dlog(`[BusySignal] ◀ no_tab${urlHidden ? " (url hidden — missing <all_urls> permission)" : ""}`);
      sendTargetStatus("error", {
        reason: urlHidden ? "permission_denied" : "no_tab",
        message: urlHidden
          ? "This page needs permission before it can be configured. Re-run the Prompt step first to grant access."
          : "No generation tab found for busy-signal capture.",
      });
      return;
    }
    resolveQueueContainerLocatorForTab(tab.id).then((containerLocator) => {
      if (!containerLocator) {
        dlog(`[BusySignal] ◀ no_container (queue container locator not persisted for this origin yet)`);
        sendTargetStatus("error", { reason: "no_container", message: "Target the queue container first before capturing a busy signal." });
        return;
      }
      dlog(`[BusySignal]   resolved container locator, scanning descendant classes on tab ${tab.id}...`);
      chrome.scripting.executeScript(
        {
          target: { tabId: tab.id, allFrames: true },
          func: (locator) => {
            const tryQuery = (root, selector) => { try { return root.querySelector(selector); } catch (_) { return null; } };
            let container = null;
            if (locator && Array.isArray(locator.candidates)) {
              for (const cand of locator.candidates) {
                if (cand.type === "stable-attribute" || cand.type === "structural-path") {
                  container = tryQuery(document, cand.selector);
                } else if (cand.type === "shadow-path" && Array.isArray(cand.selectors)) {
                  let root = document, el = null;
                  for (let i = 0; i < cand.selectors.length; i++) {
                    el = tryQuery(root, cand.selectors[i]);
                    if (!el) break;
                    if (i < cand.selectors.length - 1) {
                      if (!el.shadowRoot) { el = null; break; }
                      root = el.shadowRoot;
                    }
                  }
                  container = el;
                }
                if (container) break;
              }
            }
            if (!container) return null;
            const classes = new Set();
            const walk = (node) => {
              if (node.nodeType === 1) {
                if (typeof node.className === "string") {
                  node.className.split(/\s+/).filter(Boolean).forEach(c => classes.add(c));
                }
                for (const child of node.children) walk(child);
              }
            };
            walk(container);
            return Array.from(classes);
          },
          args: [containerLocator],
        },
        (results) => {
          if (chrome.runtime.lastError || !results || results.length === 0) {
            dlog(`[BusySignal] ◀ capture_failed (lastError=${chrome.runtime.lastError?.message || "none"})`);
            sendTargetStatus("error", { reason: "capture_failed", message: "Could not read the queue container on the page." });
            return;
          }
          const classes = new Set();
          for (const r of results) if (Array.isArray(r.result)) for (const c of r.result) classes.add(c);

          if (step === "idle") {
            busySignalIdleSnapshot = classes;
            dlog(`[BusySignal] ◀ idle snapshot captured: ${classes.size} class(es):`, Array.from(classes));
            sendTargetStatus("busy_signal_idle_captured", { classCount: classes.size });
            return;
          }

          if (!busySignalIdleSnapshot) {
            dlog(`[BusySignal] ◀ no_idle_snapshot (busy step called before idle step)`);
            sendTargetStatus("error", { reason: "no_idle_snapshot", message: "Capture the idle snapshot first, then trigger a generation and capture again." });
            return;
          }
          const newClasses = Array.from(classes).filter(c => !busySignalIdleSnapshot.has(c));
          dlog(`[BusySignal]   busy snapshot: ${classes.size} class(es) total, ${newClasses.length} new vs idle:`, newClasses);
          if (newClasses.length === 0) {
            dlog(`[BusySignal] ◀ no_new_classes (idle and busy snapshots identical)`);
            sendTargetStatus("error", {
              reason: "no_new_classes",
              message: "No new classes appeared while busy. Try a container that includes the spinner/progress element, or use the keyword-based signal instead.",
            });
            return;
          }
          // Prefer spinner-like class names over layout utilities.
          const spinnerLike = newClasses.find(c => /spin|load|progress|busy|active|pending|queue/i.test(c));
          const chosen = spinnerLike || newClasses[0];
          const selector = `.${chosen.replace(/([^a-zA-Z0-9_-])/g, "\\$1")}`;
          dlog(`[BusySignal]   heuristic pick: "${chosen}" (spinnerLike=${!!spinnerLike}) → selector="${selector}"`);

          const origin = originFromUrl(tab.url);
          if (origin) {
            const profile = getSiteProfile(origin);
            updateSiteProfile(origin, { queue: { ...(profile.queue || {}), mode: "container", busySignal: { type: "class", value: selector } } });
            dlog(`[BusySignal] ◀ learned busySignal for "${origin}": ${selector} (from ${newClasses.length} candidate class(es)).`);
            sendSiteProfileStatus(); // keep the React status panel/wizard live
          } else {
            console.warn(`[BusySignal] Could not resolve origin for tab ${tab.id}; busySignal not persisted.`);
          }
          busySignalIdleSnapshot = null;
          sendTargetStatus("busy_signal_learned", { selector, candidateCount: newClasses.length });
        }
      );
    });
  });
}

/**
 * Saves the active tab origin's `queue.concurrencyLimit` (how many
 * simultaneous generations count as busy; invalid values become 1) and
 * `queue.unlimited` (skip all queue waits). Turning unlimited off restores
 * the saved limit.
 */
function setConcurrencyLimitForActiveTab(value, unlimited) {
  const parsed = Number.parseInt(value, 10);
  const concurrencyLimit = Number.isFinite(parsed) && parsed > 0 ? parsed : 1;
  const unlimitedFlag = !!unlimited;
  dlog(`[Queue][concurrencyLimit] ▶ setConcurrencyLimitForActiveTab(value=${value}, unlimited=${unlimited}) → concurrencyLimit=${concurrencyLimit} unlimited=${unlimitedFlag}`);
  chrome.tabs.query({ currentWindow: true }, (allTabs) => {
    const { tab } = resolveTargetTab(allTabs);
    if (!tab || !tab.url) {
      dlog(`[Queue][concurrencyLimit] ◀ no_tab — could not resolve an origin to persist against.`);
      sendTargetStatus("error", { reason: "no_tab", message: "No generation tab found to configure concurrency for." });
      return;
    }
    const origin = originFromUrl(tab.url);
    if (!origin) {
      dlog(`[Queue][concurrencyLimit] ◀ could not resolve origin from url="${tab.url}"`);
      return;
    }
    const profile = getSiteProfile(origin);
    updateSiteProfile(origin, { queue: { ...(profile.queue || {}), concurrencyLimit, unlimited: unlimitedFlag } });
    dlog(`[Queue][concurrencyLimit] ◀ persisted concurrencyLimit=${concurrencyLimit} unlimited=${unlimitedFlag} for origin "${origin}".`);
    sendSiteProfileStatus(); // keep the React status panel/wizard live
  });
}
