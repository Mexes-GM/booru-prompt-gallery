// sidepanel/10-slots.js — Active task counting + system readiness checks.

/**
 * Counts active tasks on the SeaArt/TensorArt page (the max across frames)
 * and closes SeaArt's upgrade modal if it is open.
 * Resolves { activeTasks, detectedLimit, hasUpgradeModal, isHidden }.
 */
function countActiveTasks(tabId) {
  return new Promise((resolve) => {
    chrome.scripting.executeScript({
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
        const roots = listRoots();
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

        // History items that show the loading spinner.
        const loadingSpans = querySelectorAllDeep(".message-process-loading-span");
        let active = loadingSpans.length;

        // Text indicators, in case the spinner class changes.
        if (active === 0) {
          const historyItems = querySelectorAllDeep(".c-workflow-history-item");
          for (const item of historyItems) {
            const text = item.textContent?.trim() || "";
            if (
              text.includes("Task is being created") ||
              text.includes("Waiting to start") ||
              text.includes("Running") ||
              text.includes("Queued")
            ) {
              active++;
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
        active += tensorTasks.length;

        if (active === 0) {
          const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, null, false);
          let node;
          while (node = walker.nextNode()) {
            const txt = node.nodeValue?.trim() || "";
            if (txt.startsWith("Task is being created") || txt.startsWith("Waiting to start")) {
              active++;
            }
          }
        }

        let detectedLimit = null;
        const upgradeModal = querySelectorDeep(".user-upgrade, .hy-business-dialog, .business-modal-backdrop");
        if (upgradeModal) {
          // The limit is however many tasks were active when the modal appeared.
          detectedLimit = active || null;

          try {
            const closeBtn = upgradeModal.querySelector(".user-upgrade-close");
            if (closeBtn) closeBtn.click();
            document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, which: 27, bubbles: true }));
          } catch (e) { /* ignore */ }
        }

        return { active, detectedLimit, hasUpgradeModal: !!upgradeModal, isHidden: document.hidden };
      }
    }, (results) => {
      if (chrome.runtime.lastError || !results || results.length === 0) {
        resolve({ activeTasks: 0, detectedLimit: null, hasUpgradeModal: false, isHidden: false });
        return;
      }

      let totalActive = 0;
      let detectedLimit = null;
      let hasUpgradeModal = false;
      let isHidden = false;

      for (const r of results) {
        if (r.result) {
          totalActive = Math.max(totalActive, r.result.active || 0);
          if (r.result.detectedLimit) detectedLimit = r.result.detectedLimit;
          if (r.result.hasUpgradeModal) hasUpgradeModal = true;
          if (r.result.isHidden) isHidden = true;
        }
      }

      resolve({ activeTasks: totalActive, detectedLimit, hasUpgradeModal, isHidden });
    });
  });
}

/**
 * Resolves once SeaArt has a free task slot, showing "Waiting for slot"
 * meanwhile. Without a known limit it resolves at once.
 */
async function waitUntilSystemReady(tabId) {
  if (!seaArtLimit) return; // Not discovered yet — proceed optimistically

  return new Promise(resolve => {
    function check() {
      countActiveTasks(tabId).then(({ activeTasks, detectedLimit, hasUpgradeModal, isHidden }) => {
        if (detectedLimit && detectedLimit > 0) {
          seaArtLimit = detectedLimit;
        }
        // The upgrade modal itself confirms we're at the limit.
        if (hasUpgradeModal && !seaArtLimit) {
          seaArtLimit = Math.max(1, activeTasks);
        }

        // Pause queue if the tab is hidden — UNLESS background generation is on.
        if (isHidden && !backgroundGenerationEnabled) {
          if (!isPausedForVisibility) {
            dlog("[SeaArt Queue] Tab is hidden. Pausing queue to prevent lost prompts.");
            isPausedForVisibility = true;
            isWaitingForSlot = false;
            updateQueueUI();
          }
          setTimeout(check, 2000); // Check every 2s if it's visible again
          return;
        } else if (isPausedForVisibility) {
          isPausedForVisibility = false;
        }

        let effectiveTasks = activeTasks;
        if (hasUpgradeModal) {
          effectiveTasks = Math.max(effectiveTasks, seaArtLimit || 1);
        }

        currentActiveTasks = effectiveTasks;
        dlog(`[SeaArt Queue] Active tasks: ${effectiveTasks}/${seaArtLimit}`);

        if (effectiveTasks < seaArtLimit) {
          isWaitingForSlot = false;
          updateQueueUI();
          resolve();
        } else {
          isWaitingForSlot = true;
          updateQueueUI();
          setTimeout(check, SLOT_POLL_INTERVAL_MS);
        }
      });
    }
    check();
  });
}
