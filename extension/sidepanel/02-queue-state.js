// sidepanel/02-queue-state.js — Queue state, persistence (chrome.storage.local) and clearQueue.

/**
 * `width`/`height` come from "Match image resolution" and are applied to the
 * site's size fields right before Generate is clicked.
 * @type {{ prompt: string, width?: number, height?: number }[]}
 */
const promptQueue = [];
let isProcessing = false;
let isWaitingForSlot = false; // True when paused due to SeaArt task limit
let isPausedForVisibility = false; // True when target tab is hidden
let isPausedManually = false; // True when the user paused via the queue pill
let currentActiveTasks = 0;   // Last known active task count
let seaArtLimit = 5;          // Default to 5 (Standard plan). Auto-updated if upgrade modal reveals a different number.
let currentPlatform = "Unknown";
let autoDownloadEnabled = false; // Auto-download images with metadata when generation completes (SeaArt only)
// Auto-download "group by character" (opt-out): see CHARACTER_SUBFOLDER_THRESHOLD.
let characterSubfoldersEnabled = true;
// Keep generating while the target tab is hidden, with the audio keep-alive
// running against background timer throttling (see 03-keepalive.js).
let backgroundGenerationEnabled = false;

// ── Safety: duplicate / stuck-prompt detection ──────────────────────────────
let lastGeneratedPrompt = null;     // Track the last prompt that was successfully sent to Generate
let consecutiveSamePrompt = 0;      // How many times in a row the same prompt was generated
const MAX_CONSECUTIVE_SAME = 2;     // Pause queue if same prompt generated more than this many times
let currentPromptRetries = 0;       // Retry counter for the current prompt
const MAX_PROMPT_RETRIES = 3;       // Max retries before skipping a prompt
let isPausedForError = false;       // True when paused due to safety error (stuck prompt, etc.)

// Timeout (ms) to wait for the Generate button to free up before giving up on an item
const GENERATE_TIMEOUT_MS = 5 * 60 * 1000; // 5 minutes
// Polling interval (ms) to check if the Generate button is free
const POLL_INTERVAL_MS = 1500;
// Interval (ms) to poll while waiting for a task slot to open
const SLOT_POLL_INTERVAL_MS = 3000;
// How long to keep watching for SeaArt's upgrade modal after clicking Generate.
// The ComfyUI Generate button never becomes busy, so this wait is mandatory.
const POST_CLICK_MODAL_WATCH_MS = 6000;
// Cooldown after the button frees up before the next injection (SeaArt has ~2-3s).
const GRACE_PERIOD_MS = 3500;

// ── Persistence (chrome.storage.local) ──────────────────────────────────────
const QUEUE_STORAGE_KEY = "booru_prompt_queue";
const AUTODL_STORAGE_KEY = "booru_auto_download_enabled";
const BACKGROUND_GEN_STORAGE_KEY = "booru_background_generation_enabled";
const CHARACTER_SUBFOLDERS_STORAGE_KEY = "booru_character_subfolders_enabled";
const LEDGER_STORAGE_KEY = "booru_prompt_job_ledger";

function persistQueue() {
  try {
    chrome.storage.local.set({
      [QUEUE_STORAGE_KEY]: [...promptQueue],
      [AUTODL_STORAGE_KEY]: autoDownloadEnabled,
      [BACKGROUND_GEN_STORAGE_KEY]: backgroundGenerationEnabled,
      [CHARACTER_SUBFOLDERS_STORAGE_KEY]: characterSubfoldersEnabled
    });
  } catch (e) {
    console.warn("[Queue] Failed to persist queue:", e);
  }
}

function persistLedger() {
  try {
    const serialized = Array.from(jobLedger.entries());
    chrome.storage.local.set({ [LEDGER_STORAGE_KEY]: serialized });
  } catch (e) {
    console.warn("[Ledger] Failed to persist ledger:", e);
  }
}

function restoreLedger() {
  return new Promise((resolve) => {
    try {
      chrome.storage.local.get([LEDGER_STORAGE_KEY], (result) => {
        const saved = result[LEDGER_STORAGE_KEY];
        if (Array.isArray(saved) && saved.length > 0) {
          for (const [jobId, job] of saved) {
            if (jobId && job && typeof job === "object") {
              jobLedger.set(jobId, job);
            }
          }
          dlog(`[Ledger] Restored ${jobLedger.size} jobs from storage.`);
        }
        resolve();
      });
    } catch (_) {
      resolve();
    }
  });
}

function restoreQueue() {
  return new Promise((resolve) => {
    try {
      chrome.storage.local.get([QUEUE_STORAGE_KEY, AUTODL_STORAGE_KEY, BACKGROUND_GEN_STORAGE_KEY, CHARACTER_SUBFOLDERS_STORAGE_KEY], (result) => {
        const saved = result[QUEUE_STORAGE_KEY];
        if (Array.isArray(saved) && saved.length > 0) {
          // Legacy queues stored bare strings; arrays may mix both shapes.
          const normalized = saved
            .map((item) => {
              if (typeof item === "string") return { prompt: item };
              if (item && typeof item.prompt === "string") return item;
              return null;
            })
            .filter(Boolean)
            .map((item) => ({
              ...item,
              jobId: item.jobId && jobLedger.has(item.jobId)
                ? item.jobId
                : ledgerCreate(item.prompt, item.character, item.width, item.height, item.targetOrigin)
            }));
          promptQueue.push(...normalized);
          dlog(`[Queue] Restored ${normalized.length} prompts from storage.`);
        }

        const savedAutoDL = result[AUTODL_STORAGE_KEY];
        if (typeof savedAutoDL === "boolean") {
          autoDownloadEnabled = savedAutoDL;
          dlog(`[Queue] Restored autoDownloadEnabled: ${autoDownloadEnabled}`);
          if (autoDownloadEnabled) {
            startAutoDownloadObserver();
          }
        }

        const savedBackgroundGen = result[BACKGROUND_GEN_STORAGE_KEY];
        if (typeof savedBackgroundGen === "boolean") {
          backgroundGenerationEnabled = savedBackgroundGen;
          dlog(`[Queue] Restored backgroundGenerationEnabled: ${backgroundGenerationEnabled}`);
          // The audio keep-alive is not started here: AudioContext needs a user
          // gesture, and startup has none. The settings toggle arms it.
        }

        const savedCharacterSubfolders = result[CHARACTER_SUBFOLDERS_STORAGE_KEY];
        if (typeof savedCharacterSubfolders === "boolean") {
          characterSubfoldersEnabled = savedCharacterSubfolders;
          dlog(`[Queue] Restored characterSubfoldersEnabled: ${characterSubfoldersEnabled}`);
        }

        updateQueueUI();
        resolve();
      });
    } catch (e) {
      console.warn("[Queue] Failed to restore queue:", e);
      resolve();
    }
  });
}

// QUEUE_ACTION "clear": empty the queue and reset safety state.
function clearQueue() {
  promptQueue.length = 0;
  isPausedForError = false;
  consecutiveSamePrompt = 0;
  currentPromptRetries = 0;
  lastGeneratedPrompt = null;
  sentPromptsQueue.length = 0;
  autoDLPairedJobIds.clear();
  jobLedger.clear();
  persistLedger();
  persistQueue();
  updateQueueUI();
}
