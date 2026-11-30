// sidepanel/07-targeting.js — Target system: pick the prompt/generate/queue/size fields on the page.
//
// startTargeting() injects armTargetingInPage into every frame of the
// generation tab. The user's click there builds a locator and reports it as
// TARGET_RESULT phase:"selected"; every phase is relayed to the app as
// TARGET_STATUS, and the locator is saved into the origin's SiteProfile.

const TARGET_TIMEOUT_MS = 30000; // Auto-cancel selection mode after 30s of no click
let targetingActive = false;
let targetingTabId = null;
let targetingTimeoutId = null;

/** Relay targeting status to the React iframe + log it. */
function sendTargetStatus(state, detail) {
  try {
    appFrame.contentWindow.postMessage({ type: "TARGET_STATUS", state, detail: detail || null }, "*");
  } catch (_) { /* iframe not ready */ }
  dlog(`[Target] ▶ state="${state}"`, detail || "");
}

/** Resolve the generation tab + platform name from the current window's tabs. */
function resolveTargetTab(allTabs) {
  // The active tab (where the user just clicked Target) wins over any platform
  // tab left open in the background; the fallbacks only apply when it isn't
  // injectable.
  const activeTab = allTabs.find(t => t.active);
  // chrome.tabs.query reports url:"" for tabs we have no host permission for
  // (activeTab doesn't help: side panel clicks don't grant it). Report that as
  // urlHidden so startTargeting can request <all_urls> and retry, instead of
  // falling back to some background tab.
  const activeTabUrlHidden = !!(activeTab && !activeTab.url && typeof activeTab.id === "number");
  const isValidActiveTab = isInjectableTabUrl(activeTab && activeTab.url);
  dlog(`[Target][resolveTargetTab] all tabs in currentWindow:`, allTabs.map(t => ({ id: t.id, active: t.active, url: (t.url || "").slice(0, 80) })));

  let tab =
    (isValidActiveTab ? activeTab : null) ||
    (activeTabUrlHidden ? null : allTabs.find(t => t.active && t.url && (urlHasAnyHost(t.url, PLATFORM_DOMAINS) || isLocalUiUrl(t.url)))) ||
    (activeTabUrlHidden ? null : allTabs.find(t => t.url && urlHasAnyHost(t.url, PLATFORM_DOMAINS))) ||
    (activeTabUrlHidden ? null : allTabs.find(t => t.active && isInjectableTabUrl(t.url)));

  if (isValidActiveTab && tab === activeTab) {
    dlog(`[Target][resolveTargetTab] picked the ACTIVE tab (id=${tab.id}): "${tab.url}"`);
  } else if (activeTabUrlHidden && !tab) {
    dlog(`[Target][resolveTargetTab] ⚠ active tab id=${activeTab.id} has a HIDDEN url (no host permission yet) — signaling urlHidden so startTargeting can request <all_urls>.`);
  } else if (tab) {
    dlog(`[Target][resolveTargetTab] ⚠ active tab was not usable — fell back to tab id=${tab.id} (active=${tab.active}): "${tab.url}"`);
  }

  if (!tab && activeTabUrlHidden) {
    return { tab: null, platform: "Unknown", urlHidden: true, hiddenTabId: activeTab.id };
  }

  if (!tab) return { tab: null, platform: "Unknown" };

  return { tab, platform: platformFromUrl(tab.url) };
}

/** Stop selection mode: clear timeout + tell the page to remove listeners. */
function stopTargeting(reason) {
  if (targetingTimeoutId) { clearTimeout(targetingTimeoutId); targetingTimeoutId = null; }
  const wasActive = targetingActive;
  targetingActive = false;
  if (wasActive && targetingTabId != null) {
    chrome.scripting.executeScript({
      target: { tabId: targetingTabId, allFrames: true },
      func: () => { if (window.__booruTargetCleanup) { try { window.__booruTargetCleanup(); } catch (e) {} } }
    }).catch(() => {});
  }
  dlog(`[Target] ■ stopped (${reason || "manual"})`);
}

/**
 * Injected into every frame to arm selection mode. `targetKind` decides what
 * is selectable: "prompt" (text fields), "generate" (clickables), "queue"
 * (any element) or "width"/"height" (numeric inputs). While armed,
 * ArrowUp/ArrowDown move the candidate to its parent and back, for when the
 * right target is a wrapper or the hit is a span inside the real button.
 */
function armTargetingInPage(targetKind, devMode) {
  const LOG = (...a) => { if (devMode) console.log("%c[BooruTarget]", "color:#3b82f6;font-weight:bold", ...a); };
  const kind = targetKind || "prompt";

  // Tear down any prior session in this frame
  if (window.__booruTargetCleanup) { try { window.__booruTargetCleanup(); } catch (e) {} }

  // Clear the marker left by a previous targeting session (an earlier wizard step).
  document.querySelectorAll(".booru-target-textarea").forEach(el => el.classList.remove("booru-target-textarea"));

  const styleId = "booru-target-style";
  if (!document.getElementById(styleId)) {
    const style = document.createElement("style");
    style.id = styleId;
    style.textContent = `
      .booru-selectable-target {
        outline: 3px solid #3b82f6 !important;
        outline-offset: 1px !important;
        background-color: rgba(59,130,246,0.12) !important;
      }
      .booru-target-textarea {
        outline: 2px solid #22c55e !important;
        outline-offset: 1px !important;
      }
      .booru-target-adjust-hint {
        outline: 3px dashed #f59e0b !important;
        outline-offset: 2px !important;
      }
      html.booru-targeting-cursor, html.booru-targeting-cursor * {
        cursor: crosshair !important;
      }
    `;
    document.head.appendChild(style);
  }

  const safeSend = (payload) => {
    try { chrome.runtime.sendMessage(payload); } catch (e) { LOG("sendMessage failed", e); }
  };

  const SELECTOR_BY_KIND = {
    prompt: "textarea, [contenteditable='true'], [contenteditable='']",
    generate: "button, [role='button'], a, input[type='submit'], input[type='button'], .work-flow-bottom-btn, .work-flow-bottom-btn-main-text, div[class*='btn'], div[class*='button']",
    queue: "*",
    // For slider+input pairs, ArrowUp/ArrowDown let the user reach the input.
    width: "input, [contenteditable='true'], [contenteditable=''], [role='spinbutton']",
    height: "input, [contenteditable='true'], [contenteditable=''], [role='spinbutton']",
  };
  const SELECTOR = SELECTOR_BY_KIND[kind] || SELECTOR_BY_KIND.prompt;

  // composedPath() pierces shadow DOM; then hit-test at the pointer.
  const resolveFromEvent = (e) => {
    const path = (e.composedPath && e.composedPath()) || [];
    for (const node of path) {
      if (node && node.nodeType === 1 && node.matches && node.matches(SELECTOR)) return node;
    }
    let el = document.elementFromPoint(e.clientX, e.clientY);
    if (el) {
      if (kind === "queue") return el; // any element qualifies — the raw hit is fine
      if (el.matches && el.matches(SELECTOR)) return el;
      const inner = el.querySelector && el.querySelector(SELECTOR);
      if (inner) return inner;
      const up = el.closest && el.closest(SELECTOR);
      if (up) return up;
      // SeaArt: clicking the .dom-widget wrapper → find its textarea
      if (kind === "prompt") {
        const widget = el.closest && el.closest(".dom-widget");
        if (widget) { const ta = widget.querySelector("textarea, [contenteditable]"); if (ta) return ta; }
      }
    }
    // ComfyUI editors float overlays (toolbars, node panels) above the
    // `.dom-widget` textarea, so walk the whole element stack at the pointer
    // to look through them.
    if (kind === "prompt" && document.elementsFromPoint) {
      const stack = document.elementsFromPoint(e.clientX, e.clientY);
      for (const cand of stack) {
        if (!cand || cand.nodeType !== 1) continue;
        if (cand.matches && cand.matches(SELECTOR)) { LOG("resolved via elementsFromPoint stack-walk (overlay pierced):", cand.tagName, cand.className); return cand; }
        const widget = cand.classList && cand.classList.contains("dom-widget") ? cand : (cand.closest && cand.closest(".dom-widget"));
        if (widget) {
          const ta = widget.querySelector("textarea, [contenteditable]");
          if (ta) { LOG("resolved via elementsFromPoint stack-walk → .dom-widget textarea (overlay pierced):", ta.tagName); return ta; }
        }
      }
    }
    return null;
  };

  let lastHighlighted = null;
  // The candidate a click will commit; ArrowUp/ArrowDown move it.
  let adjustable = null;
  const childHistory = []; // stack of previously-visited descendants, for ArrowDown to retrace

  const clearHighlight = () => {
    if (lastHighlighted) { lastHighlighted.classList.remove("booru-selectable-target"); lastHighlighted = null; }
  };
  const clearAdjustHint = () => {
    if (adjustable) adjustable.classList.remove("booru-target-adjust-hint");
  };

  const onMove = (e) => {
    const input = resolveFromEvent(e);
    if (input === lastHighlighted) return;
    clearHighlight();
    if (input) {
      input.classList.add("booru-selectable-target");
      lastHighlighted = input;
      clearAdjustHint();
      adjustable = input;
      childHistory.length = 0;
    }
  };

  const adjustToParent = () => {
    if (!adjustable || !adjustable.parentElement) return;
    childHistory.push(adjustable);
    clearHighlight();
    clearAdjustHint();
    adjustable = adjustable.parentElement;
    adjustable.classList.add("booru-target-adjust-hint");
    lastHighlighted = null; // parent may not match SELECTOR; adjust-hint styling carries it
    LOG("adjust ↑ parent:", adjustable.tagName, adjustable.className);
  };

  const adjustToChild = () => {
    if (childHistory.length === 0) return;
    clearAdjustHint();
    adjustable = childHistory.pop();
    adjustable.classList.add("booru-target-adjust-hint");
    LOG("adjust ↓ child:", adjustable.tagName, adjustable.className);
  };

  const onKeyDown = (e) => {
    if (e.key === "ArrowUp") { e.preventDefault(); adjustToParent(); }
    else if (e.key === "ArrowDown") { e.preventDefault(); adjustToChild(); }
    else if (e.key === "Escape") { e.preventDefault(); cleanup(); safeSend({ type: "TARGET_RESULT", phase: "cancelled" }); }
  };

  const onClickCapture = (e) => {
    // A keyboard-adjusted candidate is committed even if it doesn't match SELECTOR.
    const input = adjustable || resolveFromEvent(e);
    if (!input) { LOG("click ignored — no resolvable target at", e.clientX, e.clientY); return; } // clicked elsewhere — stay armed, let the page handle it

    LOG("click captured — committing target:", input.tagName, input.className, "(via", adjustable ? "keyboard-adjusted candidate" : "resolveFromEvent", ")");

    e.preventDefault();
    e.stopPropagation();
    if (e.stopImmediatePropagation) e.stopImmediatePropagation();

    document.querySelectorAll(".booru-target-textarea").forEach(el => el.classList.remove("booru-target-textarea"));
    input.classList.add("booru-target-textarea"); // legacy live-highlight marker (session-only)
    clearHighlight();
    clearAdjustHint();
    cleanup();

    // Persistent locator: candidate selectors, most robust first, plus
    // metadata for fuzzy re-resolution. Inline because chrome.scripting only
    // serializes this function's own source.
    const locator = (() => {
      const escSel = (s) => { try { return CSS.escape(String(s)); } catch (_) { return String(s).replace(/[^a-zA-Z0-9_-]/g, "\\$&"); } };
      const candidates = [];
      const el = input;
      if (el.id) candidates.push({ type: "stable-attribute", selector: `#${escSel(el.id)}` });
      for (const attr of ["data-testid", "data-test-id", "data-qa", "data-id", "name"]) {
        const v = el.getAttribute && el.getAttribute(attr);
        if (v) candidates.push({ type: "stable-attribute", selector: `${el.tagName.toLowerCase()}[${attr}="${escSel(v)}"]` });
      }
      const ariaLabelAttr = el.getAttribute && el.getAttribute("aria-label");
      // aria-label/placeholder only count when unique: ComfyUI gives every
      // text node placeholder="text".
      if (ariaLabelAttr) {
        const ariaMatches = document.querySelectorAll(`${el.tagName.toLowerCase()}[aria-label="${CSS.escape(ariaLabelAttr)}"]`);
        if (ariaMatches.length === 1) candidates.push({ type: "stable-attribute", selector: `${el.tagName.toLowerCase()}[aria-label="${escSel(ariaLabelAttr)}"]` });
      }
      const placeholderAttr = el.getAttribute && el.getAttribute("placeholder");
      if (placeholderAttr) {
        const phMatches = document.querySelectorAll(`${el.tagName.toLowerCase()}[placeholder="${CSS.escape(placeholderAttr)}"]`);
        if (phMatches.length === 1) candidates.push({ type: "stable-attribute", selector: `${el.tagName.toLowerCase()}[placeholder="${escSel(placeholderAttr)}"]` });
      }

      const buildStructuralSelector = (node, root) => {
        const segments = [];
        let cur = node;
        while (cur && cur !== root && cur.nodeType === 1) {
          const parent = cur.parentElement;
          if (!parent) break;
          const siblingsOfType = Array.from(parent.children).filter(c => c.tagName === cur.tagName);
          const idx = siblingsOfType.indexOf(cur) + 1;
          segments.unshift(`${cur.tagName.toLowerCase()}:nth-of-type(${idx})`);
          cur = parent;
          if (cur === root) break;
        }
        return segments.join(" > ");
      };

      let shadowHops = [];
      {
        let node = el;
        let segmentStart = el;
        while (node) {
          const rootNode = node.getRootNode ? node.getRootNode() : document;
          const isShadow = typeof ShadowRoot !== "undefined" && rootNode instanceof ShadowRoot;
          if (!isShadow) {
            shadowHops.unshift(buildStructuralSelector(segmentStart, rootNode === document ? document.body : rootNode));
            break;
          }
          shadowHops.unshift(buildStructuralSelector(segmentStart, rootNode));
          node = rootNode.host;
          segmentStart = node;
          if (!node) break;
        }
      }
      if (shadowHops.length > 1) candidates.push({ type: "shadow-path", selectors: shadowHops });

      const structural = buildStructuralSelector(el, document.body);
      if (structural) candidates.push({ type: "structural-path", selector: structural });

      // Coordinates (last resort): SeaArt's ComfyUI textareas have no stable
      // attributes, and the structural path shifts when the workflow or node
      // order changes. At injection time the closest element within
      // `tolerance` px wins.
      const hasStableCandidate = candidates.some(c => c.type === "stable-attribute");
      try {
        const r = el.getBoundingClientRect();
        if (r.width > 0 && r.height > 0) {
          // The ComfyUI node's .dom-widget moves as a unit, so its rect is steadier.
          const widget = el.closest && el.closest(".dom-widget");
          const wr = widget ? widget.getBoundingClientRect() : null;
          candidates.push({
            type: "coordinates",
            rect: { x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) },
            widgetRect: wr ? { x: Math.round(wr.x), y: Math.round(wr.y), width: Math.round(wr.width), height: Math.round(wr.height) } : null,
            className: typeof el.className === "string" ? el.className.slice(0, 200) : "",
            // Wider when nothing else is stable: the canvas may have scrolled.
            tolerance: hasStableCandidate ? 60 : 120,
          });
        }
      } catch (_) { /* getBoundingClientRect failed — no coordinates candidate */ }

      if (candidates.length === 0) return null;

      let elKind = "other";
      if (el.tagName === "TEXTAREA") elKind = "textarea";
      else if (el.tagName === "INPUT") elKind = "input";
      else if (el.isContentEditable) elKind = "contenteditable";
      else if (el.tagName === "BUTTON" || el.getAttribute("role") === "button" || el.tagName === "A") elKind = "clickable";
      else if (kind === "queue") elKind = "container";

      return {
        v: 1,
        candidates,
        meta: {
          tag: el.tagName,
          kind: elKind,
          className: typeof el.className === "string" ? el.className.slice(0, 160) : "",
          text: (el.textContent || "").trim().slice(0, 60),
          placeholder: placeholderAttr || "",
          ariaLabel: ariaLabelAttr || "",
          frameUrl: location.href.slice(0, 200),
          isTop: window === window.top,
        },
      };
    })();

    const info = {
      tag: input.tagName,
      className: typeof input.className === "string" ? input.className.slice(0, 80) : "",
      placeholder: input.getAttribute ? (input.getAttribute("placeholder") || "") : "",
      frameUrl: location.href.slice(0, 120),
      targetKind: kind,
      locator,
    };
    LOG("selected", info, "| locator candidates:", locator?.candidates?.length || 0, locator?.candidates?.map(c => c.type));
    safeSend({ type: "TARGET_RESULT", phase: "selected", info });
  };

  function cleanup() {
    document.removeEventListener("click", onClickCapture, true);
    document.removeEventListener("mousemove", onMove, true);
    document.removeEventListener("keydown", onKeyDown, true);
    document.documentElement.classList.remove("booru-targeting-cursor");
    clearHighlight();
    clearAdjustHint();
    window.__booruTargetCleanup = null;
  }

  // Capture phase: robust against overlays, shadow DOM and framework handlers.
  document.addEventListener("click", onClickCapture, true);
  document.addEventListener("mousemove", onMove, true);
  document.addEventListener("keydown", onKeyDown, true);
  document.documentElement.classList.add("booru-targeting-cursor");
  window.__booruTargetCleanup = cleanup;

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

  // Diagnostics. For "queue" the selector is "*", so count container-ish elements.
  const diagSelector = kind === "queue" ? "div, section, ul, ol, aside, [class*='list'], [class*='queue'], [class*='history']" : SELECTOR;
  const allInputs = querySelectorAllDeep(diagSelector).filter(el => {
    const cs = window.getComputedStyle(el);
    return cs.display !== "none" && cs.visibility !== "hidden";
  });
  const diag = {
    frameUrl: location.href.slice(0, 120),
    isTop: window === window.top,
    targetKind: kind,
    counts: {
      textareas: querySelectorAllDeep("textarea").length,
      editables: querySelectorAllDeep("[contenteditable]").length,
      comfyWidgets: querySelectorAllDeep(".comfy-multiline-input").length,
      candidates: allInputs.length
    }
  };
  LOG("armed (delegated capture)", diag);
  safeSend({ type: "TARGET_RESULT", phase: "armed", diag });
  return diag;
}

/**
 * Ensures host permission for `url`'s origin, requesting just that origin
 * (from optional_host_permissions) when missing. Resolves false when denied.
 *
 * permissions.request() needs a user gesture; it relies on the Target click's
 * activation surviving the iframe's postMessage hop, which isn't guaranteed on
 * every Chrome version. A refusal shows an error and the user clicks again.
 */
function ensureHostPermission(url) {
  return new Promise((resolve) => {
    const origin = originFromUrl(url);
    if (!origin) { resolve(false); return; }
    const originPattern = `${origin}/*`;
    try {
      chrome.permissions.contains({ origins: [originPattern] }, (already) => {
        if (chrome.runtime.lastError) { resolve(false); return; }
        if (already) { resolve(true); return; }
        dlog(`[Permissions] Requesting on-demand host permission for ${originPattern}...`);
        chrome.permissions.request({ origins: [originPattern] }, (granted) => {
          if (chrome.runtime.lastError) { console.warn("[Permissions] request error:", chrome.runtime.lastError.message); resolve(false); return; }
          dlog(`[Permissions] ${granted ? "Granted" : "Denied"} for ${originPattern}.`);
          resolve(!!granted);
        });
      });
    } catch (e) {
      console.warn("[Permissions] contains/request threw:", e);
      resolve(false);
    }
  });
}

/**
 * Requests `<all_urls>` for a tab whose URL is hidden: a permission can't be
 * requested for an origin we can't read. One prompt per install; afterwards
 * chrome.tabs.query reveals every URL. Resolves false when denied.
 */
function ensureAllUrlsPermission() {
  return new Promise((resolve) => {
    try {
      chrome.permissions.contains({ origins: ["<all_urls>"] }, (already) => {
        if (chrome.runtime.lastError) { resolve(false); return; }
        if (already) { resolve(true); return; }
        dlog(`[Permissions] Tab URL is hidden (no host permission covers it) — requesting <all_urls> to break the catch-22...`);
        chrome.permissions.request({ origins: ["<all_urls>"] }, (granted) => {
          if (chrome.runtime.lastError) { console.warn("[Permissions] <all_urls> request error:", chrome.runtime.lastError.message); resolve(false); return; }
          dlog(`[Permissions] <all_urls> ${granted ? "granted" : "denied"}.`);
          resolve(!!granted);
        });
      });
    } catch (e) {
      console.warn("[Permissions] <all_urls> contains/request threw:", e);
      resolve(false);
    }
  });
}

/** Entry point: begin selection mode. `targetKind` defaults to "prompt". */
function startTargeting(targetKind) {
  const kind = targetKind || "prompt";
  dlog(`[Target][startTargeting] ▶ targetKind="${kind}"`);
  chrome.tabs.query({ currentWindow: true }, async (allTabs) => {
    let { tab, platform, urlHidden, hiddenTabId } = resolveTargetTab(allTabs);
    dlog(`[Target][startTargeting]   resolveTargetTab → tabId=${tab?.id ?? "none"} platform="${platform}" url="${tab?.url || "n/a"}" urlHidden=${!!urlHidden}`);

    // Hidden URL: get <all_urls>, then re-query so the tab resolves normally.
    if (urlHidden && hiddenTabId != null) {
      sendTargetStatus("arming", { platform: "Unknown", targetKind: kind, requestingPermission: true, reason: "url_hidden" });
      dlog(`[Target][startTargeting]   tab id=${hiddenTabId} url is hidden — requesting <all_urls> before we can even see it...`);
      const gotAllUrls = await ensureAllUrlsPermission();
      dlog(`[Target][startTargeting]   <all_urls> result: ${gotAllUrls}`);
      if (!gotAllUrls) {
        console.warn(`[Target] ✗ <all_urls> permission denied — cannot configure this site.`);
        sendTargetStatus("error", {
          reason: "permission_denied",
          message: "This site needs broader page access before it can be configured. Click Target again and allow access when prompted.",
        });
        return;
      }
      const refreshedTabs = await new Promise((resolve) => chrome.tabs.query({ currentWindow: true }, resolve));
      const reResolved = resolveTargetTab(refreshedTabs);
      tab = reResolved.tab;
      platform = reResolved.platform;
      dlog(`[Target][startTargeting]   re-resolved after <all_urls> grant → tabId=${tab?.id ?? "none"} platform="${platform}" url="${tab?.url || "n/a"}"`);
    }

    if (!tab || !tab.id || !isInjectableTabUrl(tab.url)) {
      console.warn("[Target] ✗ No valid generation tab found", allTabs.map(t => t.url));
      sendTargetStatus("error", { reason: "no_tab", message: "No generation tab found. Open SeaArt/TensorArt and try again." });
      return;
    }

    // Ask now, while the Target click's user gesture is still available.
    sendTargetStatus("arming", { platform, targetKind: kind, requestingPermission: true });
    dlog(`[Target][startTargeting]   requesting host permission for ${tab.url}...`);
    const hasPermission = await ensureHostPermission(tab.url);
    dlog(`[Target][startTargeting]   host permission result: ${hasPermission}`);
    if (!hasPermission) {
      console.warn(`[Target] ✗ Host permission denied/unavailable for ${tab.url}`);
      sendTargetStatus("error", {
        reason: "permission_denied",
        message: "This page needs permission before it can be configured. Click Target again and allow access when prompted.",
      });
      return;
    }

    currentPlatform = platform;
    targetingTabId = tab.id;
    targetingActive = true;
    updateQueueUI();

    dlog(`[Target] ◆ arming on tab ${tab.id} (${platform}, kind="${kind}") — ${tab.url}`);
    sendTargetStatus("arming", { platform, targetKind: kind });

    chrome.scripting.executeScript(
      { target: { tabId: tab.id, allFrames: true }, func: armTargetingInPage, args: [kind, DEV_MODE] },
      (results) => {
        if (chrome.runtime.lastError) {
          console.error("[Target] ✗ injection error:", chrome.runtime.lastError.message);
          targetingActive = false;
          sendTargetStatus("error", { reason: "injection_failed", message: chrome.runtime.lastError.message });
          return;
        }

        let totalCandidates = 0;
        const frames = [];
        for (const r of (results || [])) {
          const d = r.result;
          if (d && d.counts) {
            totalCandidates += d.counts.candidates || 0;
            frames.push({ frame: r.frameId, ...d.counts, isTop: d.isTop });
          }
        }
        dlog(`[Target] ◆ armed across ${results?.length || 0} frame(s), ${totalCandidates} candidate input(s):`, frames);

        if (totalCandidates === 0) {
          dlog(`[Target] ⚠ No candidate inputs pre-detected. Keeping selection mode armed as fallback.`);
        }

        sendTargetStatus("waiting", { candidates: totalCandidates, platform, targetKind: kind });

        // Selection arrives only as TARGET_RESULT from onClickCapture: polling
        // for the page marker could report a stale one without any click.
        if (targetingTimeoutId) clearTimeout(targetingTimeoutId);
        targetingTimeoutId = setTimeout(() => {
          if (targetingActive) {
            dlog("[Target] ⏱ No click received within timeout — cancelling.");
            stopTargeting("timeout");
            sendTargetStatus("cancelled", { reason: "timeout", targetKind: kind });
          }
        }, TARGET_TIMEOUT_MS);
      }
    );
  });
}

chrome.runtime.onMessage.addListener((msg, sender) => {
  if (!msg || msg.type !== "TARGET_RESULT") return;
  if (msg.phase === "selected") {
    dlog(`[Target][TARGET_RESULT] ▶ phase="selected" targetKind="${msg.info?.targetKind || "prompt"}" tag="${msg.info?.tag}" fromTabUrl="${sender?.tab?.url || "n/a"}"`);
    stopTargeting("selected");
    sendTargetStatus("selected", msg.info || null);

    // Persist into the origin's SiteProfile; the field depends on targetKind.
    const locator = msg.info && msg.info.locator;
    const targetKind = (msg.info && msg.info.targetKind) || "prompt";
    if (locator) {
      const senderUrl = (sender && sender.tab && sender.tab.url) || (msg.info && msg.info.frameUrl);
      const origin = originFromUrl(senderUrl);
      dlog(`[Target][TARGET_RESULT]   locator has ${locator.candidates?.length || 0} candidate(s), kind="${locator.meta?.kind}", origin="${origin}"`);
      if (origin) {
        const fieldDescriptor = {
          locator,
          frameUrl: msg.info.frameUrl || "",
          kind: (locator.meta && locator.meta.kind) || "textarea",
        };
        if (targetKind === "queue") {
          const profile = getSiteProfile(origin);
          updateSiteProfile(origin, { queue: { ...(profile.queue || {}), mode: "container", container: fieldDescriptor } });
          dlog(`[SiteProfiles] ◀ Persisted queue container locator for origin "${origin}" (queue.mode → "container").`);
        } else {
          const fieldByKind = { generate: "generateButton", width: "widthField", height: "heightField" };
          const field = Object.hasOwn(fieldByKind, targetKind) ? fieldByKind[targetKind] : "promptField";
          updateSiteProfile(origin, { [field]: fieldDescriptor });
          dlog(`[SiteProfiles] ◀ Persisted ${field} locator for origin "${origin}".`);
        }
        sendSiteProfileStatus(); // keep the React status panel/wizard live
      } else {
        console.warn("[SiteProfiles] Could not resolve origin for the selected target; locator not persisted.");
      }
    } else {
      dlog(`[Target][TARGET_RESULT]   ⚠ no locator in msg.info — nothing will be persisted for this selection.`);
    }
  }
  else if (msg.phase === "armed") {
    dlog("[Target][TARGET_RESULT]   ↳ frame armed:", msg.diag);
  } else if (msg.phase === "cancelled") {
    dlog(`[Target][TARGET_RESULT] ▶ phase="cancelled" (user pressed Escape in-page)`);
  }
});
