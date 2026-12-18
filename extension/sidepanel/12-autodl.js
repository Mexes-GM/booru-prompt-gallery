// sidepanel/12-autodl.js — Auto-Download: SeaArt observer, prompt matching, PNG metadata + chrome.downloads.
//
// An observer in the SeaArt page reports every newly rendered generated image;
// this page pairs it with its prompt and saves it with the prompt embedded.

/** URLs already downloaded this session (dedupe across observer notifications). */
const autoDLDownloaded = new Set();

/**
 * Prompts queued per character this session (not persisted), keyed by the
 * character's folder name. Counted at enqueue time, so the first images of a
 * batch also land in the subfolder.
 */
const characterQueuedCounts = new Map();

/** Prompts of one character queued this session before its images get a subfolder. */
const CHARACTER_SUBFOLDER_THRESHOLD = 3;

/** Folder under Downloads; chrome.downloads creates intermediate folders. */
const AUTODL_ROOT_FOLDER = "Booru Prompt Auto Download";

/**
 * Download path under AUTODL_ROOT_FOLDER, in a per-character subfolder once
 * that character reached CHARACTER_SUBFOLDER_THRESHOLD (when enabled).
 */
function buildAutoDLPath(character, baseFilename) {
  if (!characterSubfoldersEnabled || !character) {
    return `${AUTODL_ROOT_FOLDER}/${baseFilename}`;
  }
  const queuedCount = characterQueuedCounts.get(character) || 0;
  if (queuedCount < CHARACTER_SUBFOLDER_THRESHOLD) {
    return `${AUTODL_ROOT_FOLDER}/${baseFilename}`;
  }
  // The name is already folder-safe; strip path-breaking characters anyway.
  const safeCharacter = character.replace(/[\\/:*?"<>|]/g, "").trim();
  return `${AUTODL_ROOT_FOLDER}/${safeCharacter || character}/${baseFilename}`;
}

/**
 * Prompts sent to SeaArt and not yet paired with an image, as
 * { prompt, character, jobId }. Not a FIFO: completions arrive out of send
 * order (concurrent slots, bursts when a background tab regains focus).
 * Images are paired by the jobId tagged on their history card, or by the
 * card's prompt text (see matchSentPromptForImage).
 */
const sentPromptsQueue = [];

/** Jobs whose image was already paired through their jobId. A fast generation
 *  can finish before processNext records its prompt, and that late entry must
 *  not stay in the pool for a later, unrelated image to claim. */
const autoDLPairedJobIds = new Set();

/** Adds a just-submitted prompt to the pool (see sentPromptsQueue). */
function recordSentPrompt(entry) {
  if (entry.jobId && autoDLPairedJobIds.has(entry.jobId)) return;
  sentPromptsQueue.push(entry);
}

/**
 * Normalized tag tokens of a prompt, tolerant of how SeaArt reformats it in
 * the history card: no weights or brackets, "long_hair" equals "long hair".
 */
function tokenizePrompt(s) {
  const set = new Set();
  if (!s) return set;
  for (const part of String(s).split(",")) {
    const tag = part
      .replace(/[()[\]{}<>]/g, " ") // weight/emphasis brackets
      .replace(/:\s*[\d.]+/g, " ")  // numeric weights like ":1.2"
      .replace(/_/g, " ")           // underscore <-> space normalization
      .replace(/\s+/g, " ")
      .trim()
      .toLowerCase();
    if (tag) set.add(tag);
  }
  return set;
}

/**
 * Similarity in [0..1] of a card prompt (maybe truncated) to a sent prompt.
 * Mostly coverage of the card's tags, so a truncated prompt still scores ~1;
 * a small Jaccard term breaks ties toward the closest-sized match.
 */
function promptSimilarity(domPrompt, candidate) {
  const domTokens = tokenizePrompt(domPrompt);
  const candTokens = tokenizePrompt(candidate);
  if (domTokens.size === 0 || candTokens.size === 0) return 0;
  let covered = 0;
  for (const t of domTokens) if (candTokens.has(t)) covered++;
  const coverage = covered / domTokens.size;
  const union = domTokens.size + candTokens.size - covered;
  const jaccard = union > 0 ? covered / union : 0;
  return coverage * 0.8 + jaccard * 0.2;
}

/** Minimum similarity for a DOM prompt to be considered the same generation. */
const PROMPT_MATCH_THRESHOLD = 0.5;

/**
 * Picks the prompt to embed in a finished image, from the job tagged on its
 * history card (`jobId`) and the card's prompt text (`domPrompt`):
 *   1. `jobId` → that job's prompt, taken from the pool, or from the ledger
 *      (a task with several images reports its jobId once per image).
 *   2. Best content match of `domPrompt` in the pool above the threshold
 *      (taken from the pool; ties go to the oldest entry).
 *   3. `domPrompt` with no match (a generation from outside the queue) →
 *      `domPrompt` itself; the pool is left intact.
 *   4. No key → the pool's only entry, if there is exactly one. With more,
 *      the image gets no prompt rather than a guess.
 * Returns { prompt, character, jobId, source, score?, index? }.
 */
function matchSentPromptForImage(domPrompt, jobId) {
  if (jobId) {
    const poolIdx = sentPromptsQueue.findIndex((entry) => entry.jobId === jobId);
    if (poolIdx >= 0) {
      const [entry] = sentPromptsQueue.splice(poolIdx, 1);
      autoDLPairedJobIds.add(jobId);
      return { prompt: entry.prompt, character: entry.character, jobId, source: "job-id" };
    }
    const job = ledgerGet(jobId);
    if (job) {
      autoDLPairedJobIds.add(jobId);
      return { prompt: job.prompt, character: job.character, jobId, source: "job-id-ledger" };
    }
  }

  const hasDom = !!(domPrompt && domPrompt.trim());

  if (sentPromptsQueue.length === 0) {
    return { prompt: hasDom ? domPrompt : "", source: hasDom ? "dom-only" : "empty" };
  }

  if (!hasDom) {
    if (sentPromptsQueue.length === 1) {
      const [only] = sentPromptsQueue.splice(0, 1);
      return { prompt: only.prompt, character: only.character, jobId: only.jobId, source: "single-pending" };
    }
    return { prompt: "", source: "unpaired" };
  }

  let bestIdx = -1;
  let bestScore = 0;
  for (let i = 0; i < sentPromptsQueue.length; i++) {
    const score = promptSimilarity(domPrompt, sentPromptsQueue[i].prompt);
    if (score > bestScore) {
      bestScore = score;
      bestIdx = i;
    }
  }

  if (bestIdx >= 0 && bestScore >= PROMPT_MATCH_THRESHOLD) {
    const [matched] = sentPromptsQueue.splice(bestIdx, 1);
    return { prompt: matched.prompt, character: matched.character, jobId: matched.jobId, source: "matched", score: bestScore, index: bestIdx };
  }

  return { prompt: domPrompt, source: "dom-nomatch", score: bestScore };
}

/** How long an armed job waits for its history card; older arms belong to a
 *  click that created no task. Passed as an argument to the page functions. */
const AUTODL_ARM_TTL_MS = 60000;

/**
 * Installed into the SeaArt page. Marks the images already shown as seen, then
 * reports each new loaded image as AUTODL_NEW_IMAGE with the job tagged on its
 * history card. Idempotent.
 */
function installAutoDownloadObserverInPage(armTtlMs) {
  const LOG = (...a) => console.log("%c[AutoDL]", "color:#a855f7;font-weight:bold", ...a);

  // processNext() re-installs on every item; re-seeding a live observer could
  // mark a just-finished image as seen before it is reported.
  if (window.__booruAutoDLActive && window.__booruAutoDLObserver) {
    LOG("observer already active — skipping re-install (seen:", window.__booruAutoDLSeen?.size || 0, ")");
    return { status: "already_active", seen: window.__booruAutoDLSeen?.size || 0 };
  }

  if (window.__booruAutoDLObserver) { try { window.__booruAutoDLObserver.disconnect(); } catch (e) {} }
  if (window.__booruAutoDLInterval) { try { clearInterval(window.__booruAutoDLInterval); } catch (e) {} }
  window.__booruAutoDLObserver = null;
  window.__booruAutoDLInterval = null;

  window.__booruAutoDLActive = true;
  window.__booruAutoDLSeen = window.__booruAutoDLSeen || new Set();

  // Same audio keep-alive as 03-keepalive.js, for this page's scan interval.
  if (!window.__booruAutoDLKeepAliveCtx) {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) {
        const ctx = new AudioCtx();
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.frequency.value = 10; // sub-audible (below ~20 Hz)
        gain.gain.value = 0.02;   // low but non-zero energy
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start();
        window.__booruAutoDLKeepAliveCtx = ctx;
        LOG("background-tab keep-alive oscillator started (ctx state:", ctx.state, ")");
        // Without a user gesture it starts suspended; resume on the next interaction.
        if (ctx.state === "suspended") {
          const tryResume = () => { ctx.resume().catch(() => {}); };
          document.addEventListener("pointerdown", tryResume, { once: true, capture: true });
          document.addEventListener("keydown", tryResume, { once: true, capture: true });
        }
      }
    } catch (e) {
      LOG("keep-alive oscillator failed to start:", e);
    }
  }

  // querySelectorAll that also descends into open shadow roots.
  const querySelectorAllDeep = (selector, root = document) => {
    const list = [];
    const seen = new Set();
    const find = (node) => {
      if (!node) return;
      if (node.querySelectorAll) {
        const matches = node.querySelectorAll(selector);
        for (const m of matches) {
          if (!seen.has(m)) {
            seen.add(m);
            list.push(m);
          }
        }
      }
      if (node.shadowRoot) find(node.shadowRoot);
      if (node.children) {
        for (const child of node.children) find(child);
      }
    };
    find(root);
    return list;
  };

  // Each Generate click inserts one history card at the top of the list, and
  // the task's images render inside it later. The card has no prompt unless
  // the workflow outputs text, so the side panel arms the job it is about to
  // submit (armAutoDLJobInPage) and the next new card is tagged with it.
  const CARD_SELECTOR = ".c-workflow-history-item";
  const JOB_ATTR = "data-booru-job-id";
  window.__booruAutoDLKnownCards = window.__booruAutoDLKnownCards || new WeakSet();

  const findHistoryCard = (img) => {
    let node = img;
    while (node) {
      if (node.matches && node.matches(CARD_SELECTOR)) return node;
      node = node.parentNode || node.host;
    }
    return null;
  };

  const getPrompt = (card) => {
    const el = querySelectorAllDeep(".c-text-content", card)[0];
    return el ? el.textContent.trim() : "";
  };

  /**
   * Tags the armed job's card: exactly one unseen card, first in its list and
   * without images. Several at once are a list reload; cards loaded by
   * scrolling are appended below or already hold images.
   */
  const tagNewHistoryCards = (cards) => {
    const known = window.__booruAutoDLKnownCards;
    const fresh = cards.filter((card) => !known.has(card));
    fresh.forEach((card) => known.add(card));
    if (fresh.length !== 1) return;
    const card = fresh[0];
    if (card.hasAttribute(JOB_ATTR)) return;
    const firstInList = card.parentNode && card.parentNode.querySelector(CARD_SELECTOR);
    if (firstInList !== card || card.querySelector(".media-attachments-img, .c-history-img")) return;

    const arm = window.__booruAutoDLArm;
    const missedAt = window.__booruAutoDLMissedCardAt;
    window.__booruAutoDLArm = null;
    window.__booruAutoDLMissedCardAt = null;
    if (missedAt && Date.now() - missedAt < armTtlMs) {
      // The previous job's card never came, so this one could be either job's.
      LOG("new history card left untagged: the previous job's card never appeared, so it is ambiguous");
      return;
    }
    if (!arm || Date.now() - arm.at > armTtlMs) return; // a generation started outside the queue
    card.setAttribute(JOB_ATTR, arm.jobId);
    LOG("tagged new history card with", arm.jobId);
  };

  const report = (img) => {
    const src = img.currentSrc || img.src || img.getAttribute("src") || "";
    if (!src || !/^https?:/.test(src) || src.startsWith("data:") || src.startsWith("blob:")) return;
    if (img.naturalWidth <= 1) return; // not a real decoded image yet
    if (window.__booruAutoDLSeen.has(src)) return;
    const card = findHistoryCard(img);
    const prompt = card ? getPrompt(card) : "";
    const jobId = (card && card.getAttribute(JOB_ATTR)) || "";
    LOG("new image →", src.slice(0, 80), "| job:", jobId || "none", "| prompt:", prompt.slice(0, 50));
    try {
      chrome.runtime.sendMessage({ type: "AUTODL_NEW_IMAGE", src, prompt, jobId });
      window.__booruAutoDLSeen.add(src); // Only mark as seen AFTER successful send
    } catch (e) {
      LOG("send failed — extension context likely invalidated, flagging for re-install", e);
      // Not marked seen, so a re-installed observer reports it again.
      window.__booruAutoDLActive = false;
    }
  };

  const handleImg = (img) => {
    // The card header's avatar matches ".c-workflow-history-item img" too.
    if (img.matches && img.matches(".workflow-history-item__avatar")) return;
    // Lazy images in a background tab may never load until scrolled into view.
    if (img.loading === "lazy") { try { img.loading = "eager"; } catch (_) {} }
    if (img.complete && img.naturalWidth > 1) report(img);
    else img.addEventListener("load", () => report(img), { once: true });
  };

  // Seed: existing images and cards are history, never reported or tagged.
  const seedSelector = ".c-history-img .media-attachments-img, .media-attachments-img, .c-workflow-history-item img";
  querySelectorAllDeep(seedSelector).forEach(img => {
    const src = img.currentSrc || img.src || img.getAttribute("src") || "";
    if (src && /^https?:/.test(src)) window.__booruAutoDLSeen.add(src);
  });
  querySelectorAllDeep(CARD_SELECTOR).forEach((card) => window.__booruAutoDLKnownCards.add(card));

  const observer = new MutationObserver((mutations) => {
    const addedCards = [];
    const images = [];
    for (const m of mutations) {
      if (m.type === "attributes" && m.target.matches && m.target.matches(".media-attachments-img")) {
        images.push(m.target);
        continue;
      }
      for (const node of m.addedNodes) {
        if (!node || node.nodeType !== 1) continue;
        if (node.matches && node.matches(CARD_SELECTOR)) addedCards.push(node);
        else if (node.querySelectorAll) addedCards.push(...node.querySelectorAll(CARD_SELECTOR));
        if (node.matches && node.matches(".media-attachments-img")) images.push(node);
        if (node.querySelectorAll) {
          images.push(...node.querySelectorAll(".c-history-img .media-attachments-img"));
        }
      }
    }
    // Cards first: a card has to be tagged before any image inside it reports.
    if (addedCards.length) tagNewHistoryCards(addedCards);
    images.forEach(handleImg);
  });
  observer.observe(document.body, {
    childList: true, subtree: true, attributes: true, attributeFilter: ["src"]
  });
  window.__booruAutoDLObserver = observer;

  // Polling scan: also covers cards and images inside shadow roots.
  const scan = () => {
    const cards = [];
    const images = [];
    for (const el of querySelectorAllDeep(`${CARD_SELECTOR}, .media-attachments-img, .c-history-img img, .c-workflow-history-item img`)) {
      (el.matches(CARD_SELECTOR) ? cards : images).push(el);
    }
    tagNewHistoryCards(cards);
    images.forEach(handleImg);
  };

  // Logs when throttling stretches the 1.5 s interval past 3x.
  let __booruAutoDLLastScanAt = Date.now();
  const scanWithDriftCheck = () => {
    const now = Date.now();
    const drift = now - __booruAutoDLLastScanAt;
    __booruAutoDLLastScanAt = now;
    if (drift > 4500) {
      LOG(`⚠ scan() cadence drifted to ${drift}ms (expected ~1500ms) — likely background-tab timer throttling still landing despite keep-alive. document.hidden=${document.hidden}`);
    }
    scan();
  };

  scan();
  const intervalId = setInterval(scanWithDriftCheck, 1500);
  window.__booruAutoDLInterval = intervalId;

  LOG(`observer installed (seeded ${window.__booruAutoDLSeen.size} existing image(s) + Shadow DOM polling)`);
  return { status: "installed", seen: window.__booruAutoDLSeen.size };
}

/** Removes the observer from the SeaArt page. */
function uninstallAutoDownloadObserverInPage() {
  if (window.__booruAutoDLObserver) { try { window.__booruAutoDLObserver.disconnect(); } catch (e) {} }
  if (window.__booruAutoDLInterval) { try { clearInterval(window.__booruAutoDLInterval); } catch (e) {} }
  if (window.__booruAutoDLKeepAliveCtx) { try { window.__booruAutoDLKeepAliveCtx.close(); } catch (e) {} window.__booruAutoDLKeepAliveCtx = null; }
  window.__booruAutoDLObserver = null;
  window.__booruAutoDLInterval = null;
  window.__booruAutoDLActive = false;
  return { status: "removed" };
}

/**
 * Runs in the SeaArt page right before Generate is clicked: the next new
 * history card belongs to `jobId`. Shares `window` with the observer.
 */
function armAutoDLJobInPage(jobId, armTtlMs) {
  const prev = window.__booruAutoDLArm;
  if (prev && prev.jobId !== jobId && Date.now() - prev.at < armTtlMs) {
    // The previous job's card never appeared and may still arrive late.
    window.__booruAutoDLMissedCardAt = Date.now();
  }
  window.__booruAutoDLArm = { jobId, at: Date.now() };
}

/** Undoes armAutoDLJobInPage when the click created no task (see disarmAutoDLJob). */
function disarmAutoDLJobInPage(jobId) {
  if (window.__booruAutoDLArm && window.__booruAutoDLArm.jobId === jobId) {
    window.__booruAutoDLArm = null;
  }
}

/** Runs a page-side helper in the SeaArt tab's top frame (where the observer
 *  lives). Never rejects: a failed arm only costs that image its jobId. */
function runInSeaArtPage(tabId, func, args) {
  return new Promise((resolve) => {
    chrome.scripting.executeScript({ target: { tabId, allFrames: false }, func, args }, () => {
      if (chrome.runtime.lastError) console.warn("[AutoDL] page script error:", chrome.runtime.lastError.message);
      resolve();
    });
  });
}

/** Arms `jobId` in the SeaArt page; call right before the Generate click. */
function armAutoDLJob(tabId, jobId) {
  if (!autoDownloadEnabled || currentPlatform !== "SeaArt" || !jobId) return Promise.resolve();
  autoDLPairedJobIds.delete(jobId); // a new generation attempt for this job
  return runInSeaArtPage(tabId, armAutoDLJobInPage, [jobId, AUTODL_ARM_TTL_MS]);
}

/** Withdraws an arm when the click is known to have created no task
 *  (injection failed, or SeaArt's task-limit modal blocked it). */
function disarmAutoDLJob(tabId, jobId) {
  if (!autoDownloadEnabled || currentPlatform !== "SeaArt" || !jobId) return Promise.resolve();
  return runInSeaArtPage(tabId, disarmAutoDLJobInPage, [jobId]);
}

function findSeaArtTab() {
  return new Promise((resolve) => {
    chrome.tabs.query({ currentWindow: true }, (tabs) => {
      const t = tabs.find(t => t.url && t.url.includes("seaart.ai"));
      resolve(t || null);
    });
  });
}

async function startAutoDownloadObserver() {
  const tab = await findSeaArtTab();
  if (!tab || !tab.id) {
    console.warn("[AutoDL] No SeaArt tab found — observer not installed");
    return;
  }
  currentPlatform = "SeaArt"; // we have a confirmed SeaArt tab
  chrome.scripting.executeScript(
    { target: { tabId: tab.id, allFrames: false }, func: installAutoDownloadObserverInPage, args: [AUTODL_ARM_TTL_MS] },
    (res) => {
      if (chrome.runtime.lastError) { console.warn("[AutoDL] install error:", chrome.runtime.lastError.message); return; }
      dlog("[AutoDL] observer:", res?.[0]?.result);
    }
  );
}

async function stopAutoDownloadObserver() {
  const tab = await findSeaArtTab();
  if (!tab || !tab.id) return;
  chrome.scripting.executeScript(
    { target: { tabId: tab.id, allFrames: false }, func: uninstallAutoDownloadObserverInPage }
  ).catch(() => {});
}

// New images from the page observer. Failed downloads retry with backoff;
// after AUTODL_MAX_RETRIES the src counts as done so a broken URL stops.
const AUTODL_MAX_RETRIES = 3;
const AUTODL_RETRY_BASE_MS = 2000;
/** URLs being downloaded, so a duplicate notification doesn't start another. */
const autoDLInFlight = new Set();

chrome.runtime.onMessage.addListener((msg, sender) => {
  if (!msg || msg.type !== "AUTODL_NEW_IMAGE") return;
  if (!autoDownloadEnabled) return;
  // Trust the sender tab: the observer only runs on SeaArt pages.
  const tabId = sender.tab?.id;
  const fromSeaArt = sender.tab?.url?.includes("seaart.ai");
  if (!tabId || !fromSeaArt) return;
  if (!msg.src || autoDLDownloaded.has(msg.src) || autoDLInFlight.has(msg.src)) return;
  autoDLInFlight.add(msg.src);

  const match = matchSentPromptForImage(msg.prompt, msg.jobId);
  const promptToEmbed = match.prompt || "";
  console.log(`[AutoDL] new image detected: ${msg.src.slice(0, 80)} | jobId=${match.jobId || "none"} | prompt source=${match.source}${match.score !== undefined ? ` (score=${match.score.toFixed(2)})` : ""} | pool left=${sentPromptsQueue.length}`);

  (async () => {
    let lastError = null;
    for (let attempt = 1; attempt <= AUTODL_MAX_RETRIES; attempt++) {
      const result = await triggerAutoDownload(tabId, msg.src, promptToEmbed, match.character, match.jobId);
      if (result.success) {
        autoDLDownloaded.add(msg.src);
        autoDLInFlight.delete(msg.src);
        if (match.jobId) ledgerTransition(match.jobId, JOB_STATE.COMPLETED, { downloadId: result.downloadId, attempt });
        console.log(`[AutoDL] ✓ Download confirmed jobId=${match.jobId || "none"} downloadId=${result.downloadId} attempt=${attempt}`);
        updateQueueUI();
        return;
      }
      lastError = result.error;
      console.warn(`[AutoDL] Download attempt ${attempt}/${AUTODL_MAX_RETRIES} failed for ${msg.src.slice(0, 80)}: ${lastError}`);
      if (attempt < AUTODL_MAX_RETRIES) {
        await new Promise((r) => setTimeout(r, AUTODL_RETRY_BASE_MS * attempt));
      }
    }
    console.error(`[AutoDL] Giving up on ${msg.src.slice(0, 80)} after ${AUTODL_MAX_RETRIES} attempts: ${lastError}`);
    autoDLDownloaded.add(msg.src);
    autoDLInFlight.delete(msg.src);
    if (match.jobId) ledgerTransition(match.jobId, JOB_STATE.FAILED, { reason: "download_failed", error: lastError });
    updateQueueUI();
  })();
});


// ── Embed PNG tEXt metadata + save via chrome.downloads ──────────────────────
// Runs in the side panel, not in the page (Firefox rejects a page clicking an
// extension-minted Blob URL) nor in background.js (Chrome's MV3 service worker
// has no URL.createObjectURL).

function autoDLCrc32(data) {
  let crc = 0xFFFFFFFF;
  for (let i = 0; i < data.length; i++) {
    crc ^= data[i];
    for (let j = 0; j < 8; j++) crc = (crc >>> 1) ^ (crc & 1 ? 0xEDB88320 : 0);
  }
  return (crc ^ 0xFFFFFFFF) >>> 0;
}

/** Builds a PNG tEXt chunk (length + "tEXt" + keyword\0text + CRC32). */
function autoDLCreateTextChunk(keyword, text) {
  const kBytes = new TextEncoder().encode(keyword);
  const tBytes = new TextEncoder().encode(text);
  const dataLen = kBytes.length + 1 + tBytes.length;
  const chunk = new Uint8Array(4 + 4 + dataLen + 4);
  let o = 0;
  chunk[o++] = (dataLen >> 24) & 0xFF; chunk[o++] = (dataLen >> 16) & 0xFF;
  chunk[o++] = (dataLen >> 8) & 0xFF;  chunk[o++] = dataLen & 0xFF;
  chunk[o++] = 0x74; chunk[o++] = 0x45; chunk[o++] = 0x58; chunk[o++] = 0x74; // tEXt
  chunk.set(kBytes, o); o += kBytes.length;
  chunk[o++] = 0;
  chunk.set(tBytes, o); o += tBytes.length;
  const crc = autoDLCrc32(chunk.subarray(4, o));
  chunk[o++] = (crc >> 24) & 0xFF; chunk[o++] = (crc >> 16) & 0xFF;
  chunk[o++] = (crc >> 8) & 0xFF;  chunk[o++] = crc & 0xFF;
  return chunk;
}

/** Splices generation_data + prompt tEXt chunks in right after IHDR. */
function autoDLInjectPngChunks(bytes, generationData, workflow) {
  const IHDR_END = 33; // 8-byte signature + 4+4+13+4 IHDR
  const chunks = [
    autoDLCreateTextChunk("generation_data", JSON.stringify(generationData)),
    autoDLCreateTextChunk("prompt", JSON.stringify(workflow))
  ];
  const extra = chunks.reduce((s, c) => s + c.length, 0);
  const result = new Uint8Array(bytes.length + extra);
  result.set(bytes.subarray(0, IHDR_END), 0);
  let offset = IHDR_END;
  for (const c of chunks) { result.set(c, offset); offset += c.length; }
  result.set(bytes.subarray(IHDR_END), offset);
  return result;
}

/** base64 → Blob, without round-tripping through a data: URL. */
function autoDLBase64ToBlob(b64, mimeType) {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type: mimeType || "application/octet-stream" });
}

/**
 * Waits for a download to finish: the download() callback only means accepted,
 * and it can still be interrupted. Resolves { success, state, error? }. On
 * timeout (onChanged sometimes never fires in MV3) it counts as saved.
 */
function autoDLWaitForDownloadSettled(downloadId, timeoutMs = 15000) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      try { chrome.downloads.onChanged.removeListener(listener); } catch (_) {}
      clearTimeout(timer);
      resolve(result);
    };
    const listener = (delta) => {
      if (delta.id !== downloadId || !delta.state) return;
      const state = delta.state.current;
      if (state === "complete") finish({ success: true, state });
      else if (state === "interrupted") finish({ success: false, state, error: "download_interrupted" });
      // "in_progress" — keep waiting
    };
    chrome.downloads.onChanged.addListener(listener);
    // It may have settled before the listener was attached.
    try {
      chrome.downloads.search({ id: downloadId }, (items) => {
        const item = items && items[0];
        if (item && item.state === "complete") finish({ success: true, state: "complete" });
        else if (item && item.state === "interrupted") finish({ success: false, state: "interrupted", error: "download_interrupted" });
      });
    } catch (_) { /* ignore — onChanged listener still covers it */ }
    const timer = setTimeout(() => finish({ success: true, state: "unknown_timeout" }), timeoutMs);
  });
}

/** Re-encodes the image as PNG with the metadata chunks and saves it. Resolves { success, downloadId?, error? }. */
async function autoDLSavePngWithMetadata({ base64, mimeType, prompt, filename }) {
  const promptText = prompt || "";

  const generationData = {
    prompt: promptText, negativePrompt: "",
    width: 1024, height: 1024, imageCount: 1,
    samplerName: "Euler a", steps: 30, cfgScale: 4, seed: "-1",
    clipSkip: 2, sdVae: "Automatic", etaNoiseSeedDelta: 31337
  };

  // Minimal ComfyUI workflow carrying the prompt
  const workflow = {
    "10051": { class_type: "CLIPTextEncode", inputs: { text: promptText } }
  };

  // tEXt chunks need PNG, and SeaArt serves some JPEG/WebP. Unlike <img>,
  // createImageBitmap needs no img-src CSP allowance.
  const bitmap = await createImageBitmap(autoDLBase64ToBlob(base64, mimeType));
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  canvas.getContext("2d").drawImage(bitmap, 0, 0);
  bitmap.close();
  const pngBlob = await canvas.convertToBlob({ type: "image/png" });
  const pngBytes = new Uint8Array(await pngBlob.arrayBuffer());

  const finalBlob = new Blob(
    [autoDLInjectPngChunks(pngBytes, generationData, workflow)],
    { type: "image/png" }
  );

  const blobUrl = URL.createObjectURL(finalBlob);
  try {
    const downloadResult = await new Promise((resolve) => {
      chrome.downloads.download(
        { url: blobUrl, filename, saveAs: false, conflictAction: "uniquify" },
        (downloadId) => {
          if (chrome.runtime.lastError || downloadId === undefined) {
            resolve({ success: false, error: chrome.runtime.lastError?.message || "download failed" });
          } else {
            resolve({ success: true, downloadId });
          }
        }
      );
    });
    if (!downloadResult.success) return downloadResult;

    const settleResult = await autoDLWaitForDownloadSettled(downloadResult.downloadId);
    if (!settleResult.success) {
      return { success: false, downloadId: downloadResult.downloadId, error: settleResult.error || "download_interrupted" };
    }
    return { success: true, downloadId: downloadResult.downloadId };
  } finally {
    // Revoking at once can race the download's own fetch of the URL.
    setTimeout(() => URL.revokeObjectURL(blobUrl), 30000);
  }
}

/**
 * Downloads a finished SeaArt image with the prompt embedded as PNG metadata:
 * fetched through background.js (no CORS), saved from this page. `tabId` and
 * `jobId` are unused. Doesn't check `currentPlatform`, which may point at
 * another tab by now; the caller checked the sender is SeaArt.
 * Returns { success, downloadId?, error? }.
 */
async function triggerAutoDownload(tabId, imageUrl, prompt, character, jobId) { // eslint-disable-line no-unused-vars
  if (!autoDownloadEnabled) return { success: false, error: "auto_download_disabled" };

  // Step 1: full-resolution URL
  let downloadUrl = imageUrl;
  try {
    const urlResponse = await chrome.runtime.sendMessage({
      action: "getFullResUrl",
      imageUrl
    });
    if (urlResponse?.success && urlResponse.url) downloadUrl = urlResponse.url;
  } catch (e) {
    console.warn("[AutoDL] Could not get full-res URL, using original:", e);
  }

  // Step 2: image bytes
  let imageBase64, mimeType;
  try {
    const fetchResponse = await chrome.runtime.sendMessage({
      action: "fetchImage",
      imageUrl: downloadUrl
    });
    if (!fetchResponse?.success) throw new Error(fetchResponse?.error || "fetch failed");
    imageBase64 = fetchResponse.base64;
    mimeType = fetchResponse.mimeType || "";
  } catch (e) {
    console.error("[AutoDL] Failed to fetch image:", e);
    return { success: false, error: `fetch_failed: ${e.message || e}` };
  }

  // Step 3: embed metadata + save
  const now = new Date();
  const ts = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}-${String(now.getHours()).padStart(2, "0")}-${String(now.getMinutes()).padStart(2, "0")}-${String(now.getSeconds()).padStart(2, "0")}`;
  const slug = (prompt || "").toLowerCase().replace(/[^a-z0-9]/g, "").substring(0, 10);
  const relativePath = buildAutoDLPath(character, `SA-${ts}-${slug}.png`);
  try {
    const saveResponse = await autoDLSavePngWithMetadata({
      base64: imageBase64,
      mimeType,
      prompt: prompt || "",
      filename: relativePath,
    });
    if (!saveResponse?.success) {
      console.error("[AutoDL] Download failed:", saveResponse?.error);
      return { success: false, error: saveResponse?.error || "save_failed" };
    }
    dlog(`[AutoDL] saved (downloadId=${saveResponse.downloadId})`);
    return { success: true, downloadId: saveResponse.downloadId };
  } catch (e) {
    console.error("[AutoDL] Failed to embed metadata / save image:", e);
    return { success: false, error: `embed_failed: ${e.message || e}` };
  }
}
