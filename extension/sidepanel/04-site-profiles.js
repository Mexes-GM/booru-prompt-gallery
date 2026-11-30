// sidepanel/04-site-profiles.js — Per-site target configuration store + LiteGraph resolution helpers.
//
// A site profile, keyed by URL origin in chrome.storage.local, says where the
// prompt goes, which button generates and how to read the queue:
//   {
//     version: 1,
//     promptField / generateButton / widthField / heightField: { locator, frameUrl, kind } | null,
//     queue: { mode: "none"|"button"|"container", container?, busySignal?,
//              concurrencyLimit?, unlimited?, pacingMs? },
//     updatedAt: <epoch ms>
//   }
const SITE_PROFILES_STORAGE_KEY = "booru_site_profiles";
const SITE_PROFILES_SCHEMA_VERSION = 1;

/** In-memory cache of the store, kept in sync with chrome.storage.local. */
let siteProfiles = {};

// Built-ins have no locators: the hardcoded selector cascades in
// injectPromptToTab / countActiveTasks / waitForGenerateButtonFree handle them.
const BUILTIN_SITE_PROFILES = {
  "https://www.seaart.ai": { version: 1, promptField: null, generateButton: null, queue: { mode: "button" }, builtin: true },
  "https://seaart.ai": { version: 1, promptField: null, generateButton: null, queue: { mode: "button" }, builtin: true },
  "https://www.tensor.art": { version: 1, promptField: null, generateButton: null, queue: { mode: "button" }, builtin: true },
  "https://tensor.art": { version: 1, promptField: null, generateButton: null, queue: { mode: "button" }, builtin: true },
};

/** Generation platforms with built-in support. */
const PLATFORM_DOMAINS = ["seaart.ai", "tensor.art", "tensorhub.net", "yodayo.com"];

/** Local UIs (A1111/ComfyUI on this machine, or a Gradio share link). */
function isLocalUiUrl(u) {
  return u && (u.includes("127.0.0.1") || u.includes("localhost") || u.includes("gradio.live"));
}

function originFromUrl(url) {
  try { return new URL(url).origin; } catch (_) { return null; }
}

/** Human-readable platform label for a URL or origin ("Unknown" when unparseable). */
function platformFromUrl(url) {
  const u = url || "";
  if (urlHasHost(u, "seaart.ai")) return "SeaArt";
  if (urlHasHost(u, "tensor.art")) return "TensorArt";
  if (urlHasHost(u, "tensorhub.net")) return "TensorHub";
  if (urlHasHost(u, "yodayo.com")) return "Yodayo";
  if (isLocalUiUrl(u)) return "Local";
  try { return new URL(u).hostname.replace("www.", ""); } catch (_) { return "Unknown"; }
}

function loadSiteProfiles() {
  return new Promise((resolve) => {
    try {
      chrome.storage.local.get([SITE_PROFILES_STORAGE_KEY], (result) => {
        const saved = result[SITE_PROFILES_STORAGE_KEY];
        siteProfiles = (saved && typeof saved === "object") ? saved : {};
        // Seed built-ins without overwriting a user-customized profile.
        let changed = false;
        for (const [origin, profile] of Object.entries(BUILTIN_SITE_PROFILES)) {
          if (!siteProfiles[origin]) { siteProfiles[origin] = { ...profile, updatedAt: Date.now() }; changed = true; }
        }
        if (changed) persistSiteProfiles();
        dlog(`[SiteProfiles] Loaded ${Object.keys(siteProfiles).length} profile(s).`);
        resolve(siteProfiles);
      });
    } catch (e) {
      console.warn("[SiteProfiles] Failed to load:", e);
      resolve(siteProfiles);
    }
  });
}

function persistSiteProfiles() {
  try {
    chrome.storage.local.set({ [SITE_PROFILES_STORAGE_KEY]: siteProfiles });
  } catch (e) {
    console.warn("[SiteProfiles] Failed to persist:", e);
  }
}

/** The profile for an origin, or an empty skeleton if none exists yet. */
function getSiteProfile(origin) {
  if (!origin) return null;
  return siteProfiles[origin] || {
    version: SITE_PROFILES_SCHEMA_VERSION,
    promptField: null,
    generateButton: null,
    queue: { mode: "none", pacingMs: 6000 },
    updatedAt: 0,
  };
}

/** Merges `patch` (and `patch.queue`) into the origin's profile and persists it. */
function updateSiteProfile(origin, patch) {
  if (!origin) return null;
  const current = getSiteProfile(origin);
  const next = {
    ...current,
    ...patch,
    queue: { ...(current.queue || {}), ...(patch.queue || {}) },
    updatedAt: Date.now(),
  };
  siteProfiles[origin] = next;
  persistSiteProfiles();
  return next;
}

/**
 * Posts SITE_PROFILE_STATUS for the active tab's origin to the app (status
 * panel + setup wizard). `queueLevel`: 0 = pacing only, 1 = generate button
 * watched, 2 = queue container configured.
 */
function sendSiteProfileStatus() {
  chrome.tabs.query({ currentWindow: true, active: true }, (tabs) => {
    const tab = tabs && tabs[0];
    const origin = tab && tab.url ? originFromUrl(tab.url) : null;
    if (!origin) {
      sendTargetStatus("site_profile", { origin: null, configured: false });
      return;
    }
    const profile = siteProfiles[origin] || null;
    const queue = profile?.queue;
    const hasPrompt = !!profile?.promptField?.locator;
    const hasGenerate = !!profile?.generateButton?.locator;
    const hasWidth = !!profile?.widthField?.locator;
    const hasHeight = !!profile?.heightField?.locator;
    const queueMode = queue?.mode || "none";
    const hasQueueContainer = !!queue?.container?.locator;
    const hasBusySignal = !!queue?.busySignal;
    const concurrencyLimit = typeof queue?.concurrencyLimit === "number" ? queue.concurrencyLimit : 1;
    const unlimited = !!queue?.unlimited;

    let queueLevel = 0;
    if (queueMode === "container" && hasQueueContainer) queueLevel = 2;
    else if (queueMode === "button" || hasGenerate) queueLevel = 1;

    const post = (liteGraphResolutionAvailable) => {
      try {
        appFrame.contentWindow.postMessage({
          type: "SITE_PROFILE_STATUS",
          origin,
          builtin: !!profile?.builtin,
          promptConfigured: hasPrompt,
          generateConfigured: hasGenerate,
          widthConfigured: hasWidth,
          heightConfigured: hasHeight,
          liteGraphResolutionAvailable,
          queueLevel,
          queueMode,
          hasBusySignal,
          concurrencyLimit,
          unlimited,
        }, "*");
      } catch (_) { /* iframe not ready */ }
    };

    // On LiteGraph/ComfyUI sites (SeaArt) width/height needs no Target step,
    // so probe for it and let the wizard skip that step.
    if (!tab || !tab.id) { post(false); return; }
    chrome.scripting.executeScript(
      { target: { tabId: tab.id, allFrames: true }, world: "MAIN", func: detectLiteGraphResolutionNode },
      (results) => {
        if (chrome.runtime.lastError) {
          dlog(`[SiteProfile] LiteGraph detection error: ${chrome.runtime.lastError.message}`);
          post(false);
          return;
        }
        if (!Array.isArray(results)) {
          dlog(`[SiteProfile] LiteGraph detection returned non-array results:`, results);
          post(false);
          return;
        }

        const available = results.some((r) => r.result && r.result.found);
        dlog(`[SiteProfile] LiteGraph detection: checked ${results.length} frames, available=${available}`,
          results.map(r => ({ found: r.result?.found, nodeTitle: r.result?.nodeTitle, frameId: r.frameId })));
        post(available);
      }
    );
  });
}

/**
 * Injected probe: does this frame's LiteGraph graph have a node with both a
 * "width" and a "height" widget? Read-only.
 *
 * Must run with { world: "MAIN" }: window.app / window.graph belong to the
 * page's realm and are invisible from the default ISOLATED world. Check the
 * shape, not just `typeof`: window.X can resolve to an element with id="X".
 */
function detectLiteGraphResolutionNode() {
  try {
    // wrappedJSObject first for Firefox, then direct access.
    const windowObj = (typeof wrappedJSObject !== 'undefined' && wrappedJSObject) ? wrappedJSObject : window;
    const g = windowObj.app && windowObj.app.graph ? windowObj.app.graph : windowObj.graph;
    if (!g) return { found: false };
    const nodes = g._nodes || Object.values(g.nodes || {});
    if (!Array.isArray(nodes)) return { found: false };
    const node = nodes.find((n) => {
      const names = (n.widgets || []).map((w) => w.name);
      return names.includes("width") && names.includes("height");
    });
    return { found: !!node, nodeTitle: node ? (node.title || node.type || null) : null };
  } catch (e) {
    console.error('[BooruTarget] detectLiteGraphResolutionNode error:', e);
    return { found: false };
  }
}

/**
 * Injected: writes width/height into the LiteGraph node's data model. Must
 * run with { world: "MAIN" } (see detectLiteGraphResolutionNode). `devMode`
 * gates the trace log so the page console stays quiet for end users.
 */
function trySetLiteGraphSizeInPage(width, height, devMode) {
  const LG = (...a) => { if (devMode) console.log("%c[BooruMatchRes]", "color:#8b5cf6;font-weight:bold", ...a); };
  try {
    // wrappedJSObject first for Firefox, then direct access.
    const windowObj = (typeof wrappedJSObject !== 'undefined' && wrappedJSObject) ? wrappedJSObject : window;
    const g = windowObj.app && windowObj.app.graph ? windowObj.app.graph : windowObj.graph;
    if (!g) {
      LG('no_graph: window.app.graph and window.graph both missing');
      return { success: false, reason: "no_graph" };
    }

    const nodes = g._nodes || Object.values(g.nodes || {});
    if (!Array.isArray(nodes) || nodes.length === 0) {
      LG(`no_nodes: nodes array is ${!Array.isArray(nodes) ? 'not an array' : 'empty'}`);
      return { success: false, reason: "no_nodes" };
    }

    const node = nodes.find((n) => {
      const names = (n.widgets || []).map((w) => w.name);
      return names.includes("width") && names.includes("height");
    });
    if (!node) {
      LG(`no_matching_node: searched ${nodes.length} nodes, none had both width and height widgets`);
      return { success: false, reason: "no_matching_node" };
    }

    const wWidget = node.widgets.find((w) => w.name === "width");
    const hWidget = node.widgets.find((w) => w.name === "height");
    if (!wWidget || !hWidget) {
      LG('widgets_missing: node has names but widgets lookup failed');
      return { success: false, reason: "widgets_missing" };
    }

    const clamp = (val, opts) => {
      const min = (opts && typeof opts.min === "number") ? opts.min : -Infinity;
      const max = (opts && typeof opts.max === "number") ? opts.max : Infinity;
      return Math.min(max, Math.max(min, val));
    };

    const targetWidth = clamp(width, wWidget.options);
    const targetHeight = clamp(height, hWidget.options);

    wWidget.value = targetWidth;
    hWidget.value = targetHeight;
    if (typeof wWidget.callback === "function") { try { wWidget.callback(wWidget.value); } catch (_) { /* ignore */ } }
    if (typeof hWidget.callback === "function") { try { hWidget.callback(hWidget.value); } catch (_) { /* ignore */ } }
    if (node.setDirtyCanvas) { try { node.setDirtyCanvas(true, true); } catch (_) { /* cosmetic */ } }

    LG(`applied node id=${node.id} title="${node.title || node.type}" → width=${wWidget.value} height=${hWidget.value} (requested ${width}x${height})`);
    return { success: true, appliedWidth: wWidget.value, appliedHeight: hWidget.value };
  } catch (e) {
    LG("threw exception:", e && e.message);
    return { success: false, reason: "exception", errorMessage: e && e.message };
  }
}

/**
 * Runs trySetLiteGraphSizeInPage in every frame. Resolves { applied, detail }
 * and never rejects, so callers can fall back to the DOM fields.
 */
function tryApplyLiteGraphSize(tabId, width, height) {
  return new Promise((resolve) => {
    chrome.scripting.executeScript(
      { target: { tabId, allFrames: true }, world: "MAIN", func: trySetLiteGraphSizeInPage, args: [width, height, DEV_MODE] },
      (results) => {
        if (chrome.runtime.lastError) {
          dlog(`[Queue][MatchResolution] tryApplyLiteGraphSize MAIN-world error: ${chrome.runtime.lastError.message}`);
          resolve({ applied: false, detail: { reason: "scripting_error" } });
          return;
        }
        const successFrame = (results || []).find((r) => r.result && r.result.success);
        if (successFrame) {
          dlog(`[Queue][MatchResolution] LiteGraph size applied via MAIN world:`, successFrame.result);
          resolve({ applied: true, detail: successFrame.result });
          return;
        }
        const anyDetail = (results || []).map((r) => r.result).find(Boolean);
        dlog(`[Queue][MatchResolution] LiteGraph size NOT applied. Sample detail:`, anyDetail);
        resolve({ applied: false, detail: anyDetail || { reason: "no_result" } });
      }
    );
  });
}

/** The SiteProfile of the tab's origin, or null/undefined when it has none. */
function getTabProfile(tabId) {
  return new Promise((resolve) => {
    chrome.tabs.get(tabId, (tab) => {
      if (chrome.runtime.lastError || !tab || !tab.url) { resolve(null); return; }
      const origin = originFromUrl(tab.url);
      resolve(origin ? siteProfiles[origin] : null);
    });
  });
}

/**
 * Persisted locator of a profile field ("promptField", "generateButton",
 * "widthField", "heightField"), or null when unconfigured: the caller then
 * uses its built-in selector cascade, or skips the field.
 */
async function resolveFieldLocatorForTab(tabId, field) {
  const profile = await getTabProfile(tabId);
  return (profile && profile[field] && profile[field].locator) || null;
}

/**
 * The origin's `queue` config, or the Level-0 default `{ mode: "none",
 * pacingMs: 6000 }` when it has no profile, so unconfigured sites still work.
 */
function resolveQueueConfigForTab(tabId) {
  return new Promise((resolve) => {
    const fallback = { mode: "none", pacingMs: 6000 };
    dlog(`[Queue][resolveQueueConfigForTab] ▶ tabId=${tabId}`);
    chrome.tabs.get(tabId, (tab) => {
      if (chrome.runtime.lastError || !tab || !tab.url) {
        dlog(`[Queue][resolveQueueConfigForTab] ◀ no tab/url (lastError=${chrome.runtime.lastError?.message || "none"}) → fallback`, fallback);
        resolve(fallback);
        return;
      }
      const origin = originFromUrl(tab.url);
      const profile = origin ? siteProfiles[origin] : null;
      const result = (profile && profile.queue) || fallback;
      dlog(`[Queue][resolveQueueConfigForTab] ◀ origin="${origin}" hasProfile=${!!profile} builtin=${!!profile?.builtin} →`, result);
      resolve(result);
    });
  });
}
