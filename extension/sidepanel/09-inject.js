// sidepanel/09-inject.js — Inject a prompt (and optional size) into the target tab and click Generate.

/**
 * Writes `promptText` into the page's prompt field and clicks Generate.
 * `promptLocator` / `generateLocator` (from the SiteProfile) are tried first,
 * then the built-in SeaArt/TensorArt/A1111 selector cascades.
 *
 * `sizeConfig` ("Match image resolution", optional):
 * `{ width?, height?, widthLocator?, heightLocator?, liteGraphApplied? }`.
 * On LiteGraph sites processNext has already set the size in the MAIN world
 * (liteGraphApplied); otherwise the located DOM fields are set after the
 * prompt and before the click. A missing piece only skips resizing.
 */
function injectPromptToTab(tabId, promptText, promptLocator, generateLocator, sizeConfig) {
  return new Promise((resolve) => {
    chrome.scripting.executeScript(
      {
        target: { tabId, allFrames: true },
        func: async (text, promptLocator, generateLocator, sizeConfig) => {
          // ── 1. Find the prompt field ──
          // Persisted locator > targeted marker class > platform selectors > generic.
          // Resolvers are inline: chrome.scripting only serializes this function.
          let promptTextarea = null;

          if (promptLocator && Array.isArray(promptLocator.candidates)) {
            const tryQuery = (root, selector) => { try { return root.querySelector(selector); } catch (_) { return null; } };
            for (const cand of promptLocator.candidates) {
              try {
                if (cand.type === "stable-attribute") {
                  const found = tryQuery(document, cand.selector);
                  if (found) {
                    // Only a unique match counts: on SeaArt/ComfyUI every
                    // textarea shares placeholder="text" and the same class.
                    try {
                      const allMatches = document.querySelectorAll(cand.selector);
                      if (allMatches.length === 1) { promptTextarea = found; break; }
                    } catch (_) {
                      promptTextarea = found; break;
                    }
                  }
                } else if (cand.type === "structural-path") {
                  // A changed workflow can shift nth-of-type onto another
                  // element, so the class must still match the saved one.
                  const found = tryQuery(document, cand.selector);
                  if (found) {
                    const savedClass = promptLocator.meta && promptLocator.meta.className;
                    const foundClass = typeof found.className === "string" ? found.className.slice(0, 160) : "";
                    if (!savedClass || foundClass === savedClass || (savedClass && foundClass.startsWith(savedClass.split(" ")[0]))) {
                      promptTextarea = found; break;
                    }
                  }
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
                  if (el) { promptTextarea = el; break; }
                } else if (cand.type === "coordinates") {
                  // Closest element to the saved position (ComfyUI textareas
                  // differ only by canvas position).
                  const firstClass = cand.className && cand.className.trim().split(/\s+/)[0];
                  const pool = firstClass
                    ? Array.from(document.querySelectorAll(`.${CSS.escape(firstClass)}`))
                    : Array.from(document.querySelectorAll("textarea, input"));
                  const tol = cand.tolerance || 120;
                  let closest = null, closestDist = Infinity;
                  for (const el of pool) {
                    const r = el.getBoundingClientRect();
                    if (r.width === 0 || r.height === 0) continue;
                    const ref = cand.widgetRect || cand.rect;
                    const widget = el.closest && el.closest(".dom-widget");
                    const wr = widget ? widget.getBoundingClientRect() : null;
                    const compRect = (cand.widgetRect && wr) ? wr : r;
                    const dx = compRect.x - ref.x;
                    const dy = compRect.y - ref.y;
                    const dist = Math.sqrt(dx * dx + dy * dy);
                    if (dist < tol && dist < closestDist) {
                      closestDist = dist;
                      closest = el;
                    }
                  }
                  if (closest) { promptTextarea = closest; break; }
                }
              } catch (_) { /* try next candidate */ }
            }
            // Fuzzy fallback: same kind + matching metadata.
            if (!promptTextarea && promptLocator.meta) {
              const { kind, placeholder, ariaLabel, text: metaText, className } = promptLocator.meta;
              const selectorByKind = {
                textarea: "textarea",
                input: "input",
                contenteditable: "[contenteditable='true'], [contenteditable='']",
                other: "textarea, input, [contenteditable='true'], [contenteditable='']",
              };
              const querySelectorAllDeep = (selector, root = document) => {
                const found = new Set();
                const search = (node) => {
                  if (!node || !node.querySelectorAll) return;
                  for (const m of node.querySelectorAll(selector)) found.add(m);
                  if (node.shadowRoot) search(node.shadowRoot);
                  const walker = document.createTreeWalker(node, NodeFilter.SHOW_ELEMENT);
                  while (walker.nextNode()) {
                    const { shadowRoot } = walker.currentNode;
                    if (shadowRoot) search(shadowRoot);
                  }
                };
                search(root);
                return [...found];
              };
              const pool = querySelectorAllDeep(selectorByKind[kind] || selectorByKind.other);
              // Shared placeholder/aria values (ComfyUI) don't disambiguate, so
              // they only score when unique in the pool.
              const phCount  = placeholder ? pool.filter(e => e.getAttribute && e.getAttribute("placeholder") === placeholder).length : 0;
              const alCount  = ariaLabel   ? pool.filter(e => e.getAttribute && e.getAttribute("aria-label")   === ariaLabel).length   : 0;
              let best = null, bestScore = 0;
              for (const cand of pool) {
                let score = 0;
                if (placeholder && phCount === 1 && cand.getAttribute && cand.getAttribute("placeholder") === placeholder) score += 3;
                if (ariaLabel   && alCount === 1 && cand.getAttribute && cand.getAttribute("aria-label")   === ariaLabel)   score += 3;
                if (metaText && (cand.textContent || "").trim().slice(0, 60) === metaText) score += 2;
                if (className && typeof cand.className === "string" && cand.className.slice(0, 160) === className) score += 1;
                if (score > bestScore) { bestScore = score; best = cand; }
              }
              if (best && bestScore >= 2) promptTextarea = best;
            }
          }

          const usedPersistedLocator = !!promptTextarea;

          if (!promptTextarea) {
            promptTextarea =
              document.querySelector(".booru-target-textarea") ||
              document.querySelector("#txt2img_prompt textarea") ||
              document.querySelector("#txt2img_prompt_row textarea") ||
              document.querySelector("textarea[placeholder*='Prompt (press Ctrl+Enter to generate)']") ||
              document.querySelector("#txt2img_prompt_row #txt2img_prompt textarea") ||
              document.querySelector("textarea.comfy-multiline-input"); // SeaArt
          }

          // Generic fallback: only textareas that look like prompt inputs.
          if (!promptTextarea) {
            const textareas = Array.from(document.querySelectorAll("textarea"));
            promptTextarea =
              textareas.find((t) => t.classList.contains("group-input")) ||
              textareas.find((t) => t.placeholder && t.placeholder.toLowerCase().includes("prompt")) ||
              textareas.find((t) => {
                const style = window.getComputedStyle(t);
                if (style.display === "none" || style.visibility === "hidden") return false;
                // Skip search-bar-like textareas (small, single-line).
                const rect = t.getBoundingClientRect();
                if (rect.height < 40 && t.rows <= 1) return false;
                return true;
              });
          }

          if (!promptTextarea) {
            return { success: false, hasButton: false, reason: "no_textarea" };
          }

          // ── 1b. Read/write helpers for textarea, input and contenteditable ──
          const isTextareaLike = promptTextarea.tagName === "TEXTAREA";
          const isInputLike = promptTextarea.tagName === "INPUT";
          const isContentEditableLike = !isTextareaLike && !isInputLike && !!promptTextarea.isContentEditable;

          const readFieldValue = () => {
            if (isTextareaLike || isInputLike) return promptTextarea.value || "";
            if (isContentEditableLike) return promptTextarea.textContent || "";
            return promptTextarea.value || promptTextarea.textContent || "";
          };

          const writeFieldValue = (value) => {
            if (isTextareaLike) {
              try {
                const nativeSetter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, "value").set;
                nativeSetter.call(promptTextarea, value);
              } catch (e) { promptTextarea.value = value; }
            } else if (isInputLike) {
              try {
                const nativeSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set;
                nativeSetter.call(promptTextarea, value);
              } catch (e) { promptTextarea.value = value; }
            } else if (isContentEditableLike) {
              // execCommand keeps the undo stack and fires real input events.
              promptTextarea.focus();
              try {
                const sel = window.getSelection();
                const range = document.createRange();
                range.selectNodeContents(promptTextarea);
                sel.removeAllRanges();
                sel.addRange(range);
              } catch (e) { /* selection API not available in this frame */ }
              let usedExecCommand = false;
              try {
                usedExecCommand = document.execCommand && document.execCommand("insertText", false, value);
              } catch (e) { usedExecCommand = false; }
              if (!usedExecCommand) {
                promptTextarea.dispatchEvent(new InputEvent("beforeinput", { bubbles: true, cancelable: true, inputType: "insertText", data: value }));
                promptTextarea.textContent = value;
              }
            } else {
              promptTextarea.value = value;
            }
          };

          // execCommand("insertText") goes through the browser's real editing
          // pipeline. Needed where a framework ignores synthetic events: on
          // comfy.civitai.com the DOM value updated but generation used a
          // stale prompt.
          const writeFieldValueViaRealTyping = (value) => {
            if (!isTextareaLike && !isInputLike) return false;
            try {
              promptTextarea.focus();
              promptTextarea.select();
              const ok = document.execCommand && document.execCommand("insertText", false, value);
              return !!ok;
            } catch (e) {
              return false;
            }
          };

          const dispatchInputEvents = () => {
            // Vue widgets over LiteGraph canvases may sync only on InputEvents
            // with inputType, or on key events, so fire a realistic sequence.
            try {
              promptTextarea.dispatchEvent(new InputEvent("beforeinput", { bubbles: true, cancelable: true, inputType: "insertText", data: promptTextarea.value }));
            } catch (_) { /* InputEvent construction can fail on some engines */ }
            try {
              promptTextarea.dispatchEvent(new InputEvent("input", { bubbles: true, cancelable: false, inputType: "insertText", data: promptTextarea.value }));
            } catch (_) {
              promptTextarea.dispatchEvent(new Event("input", { bubbles: true }));
            }
            promptTextarea.dispatchEvent(new Event("change", { bubbles: true }));
            // Some Vue widgets sync on keyup/blur rather than input/change.
            promptTextarea.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key: "a" }));
            promptTextarea.dispatchEvent(new KeyboardEvent("keyup", { bubbles: true, cancelable: true, key: "a" }));
          };

          // Diagnostics only: is the field Vue-managed (instance refs or
          // data-v-* attributes)? Page expandos are invisible from the
          // isolated world; on Firefox, wrappedJSObject reaches them.
          const detectFramework = () => {
            let el = promptTextarea;
            let hasVueMarker = false;
            let hasDataV = false;
            let depth = 0;
            while (el && depth < 6) {
              const unwrapped = el.wrappedJSObject || el;
              if (unwrapped.__vueParentComponent || unwrapped.__vnode || unwrapped._vnode) hasVueMarker = true;
              if (el.attributes) {
                for (const attr of el.attributes) {
                  if (attr.name.startsWith("data-v-")) { hasDataV = true; break; }
                }
              }
              el = el.parentElement;
              depth++;
            }
            return { hasVueMarker, hasDataV };
          };
          const frameworkInfo = detectFramework();

          // Diagnostics only: are ComfyUI's LiteGraph globals visible here?
          const comfyGlobals = {
            hasWindowApp: typeof window.app !== "undefined",
            hasWindowGraph: typeof window.graph !== "undefined",
            appHasGraph: typeof window.app !== "undefined" && !!window.app?.graph,
            graphNodeCount: (() => {
              try {
                const g = window.graph || window.app?.graph;
                return g && Array.isArray(g._nodes) ? g._nodes.length : (g && g.nodes ? Object.keys(g.nodes).length : null);
              } catch (_) { return null; }
            })(),
          };

          const valuesMatch = () => readFieldValue().trim() === text.trim();

          // ── 2. Inject the prompt: real typing first, then native setter + events ──
          const previousValue = readFieldValue();

          let usedRealTyping = false;
          if ((isTextareaLike || isInputLike) && writeFieldValueViaRealTyping(text)) {
            usedRealTyping = true;
          } else {
            writeFieldValue(text);
            dispatchInputEvents();
          }

          // Give React/Vue time to update its state before verifying
          await new Promise((r) => setTimeout(r, 400));

          const fieldKind = isTextareaLike ? "textarea" : isInputLike ? "input" : isContentEditableLike ? "contenteditable" : "unknown";
          let firstAttemptMatched = valuesMatch();
          let usedAggressiveRetry = false;

          // ── 3. Verify before any blur; retry the write (not the blur) once ──
          if (!valuesMatch()) {
            usedAggressiveRetry = true;
            // The framework (e.g., TensorArt's React state) might have overwritten our injection.
            promptTextarea.focus();
            if (!((isTextareaLike || isInputLike) && writeFieldValueViaRealTyping(text))) {
              writeFieldValue(text);
              dispatchInputEvents();
            }

            await new Promise((r) => setTimeout(r, 400));

            // Still wrong: stop. Blurring would let the widget commit the
            // wrong value (seen on comfy.civitai.com).
            if (!valuesMatch()) {
              return { 
                success: false, 
                hasButton: false, 
                reason: "verification_failed",
                actualValue: readFieldValue().substring(0, 300),
                expectedValue: text.substring(0, 300),
                fieldKind,
                usedPersistedLocator,
                firstAttemptMatched,
                usedAggressiveRetry,
                usedRealTyping,
              };
            }
          }

          // LiteGraph DOM widgets copy the value into the graph node only on
          // blur. Blur exactly once, after verification: some widgets append
          // on blur, so repeating it duplicates the text.
          if (isTextareaLike || isInputLike) {
            promptTextarea.blur();
            await new Promise((r) => setTimeout(r, 250));
          }

          // ── 4. "Match image resolution": width/height before the click ──
          // Each dimension is independent; an unresolvable field is skipped.
          let widthSet = false;
          let heightSet = false;
          let sizeMethod = "none";
          if (sizeConfig) {
            // On LiteGraph canvases the size widgets aren't DOM elements;
            // processNext writes them in the MAIN world beforehand.
            if (sizeConfig.liteGraphApplied) {
              widthSet = true;
              heightSet = true;
              sizeMethod = "litegraph";
            }

            const tryResolveNumericField = (locator) => {
              if (!locator || !Array.isArray(locator.candidates)) return null;
              const tryQuery = (root, selector) => { try { return root.querySelector(selector); } catch (_) { return null; } };
              let field = null;
              for (const cand of locator.candidates) {
                try {
                  if (cand.type === "stable-attribute" || cand.type === "structural-path") {
                    const found = tryQuery(document, cand.selector);
                    if (found) { field = found; break; }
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
                    if (el) { field = el; break; }
                  }
                } catch (_) { /* try next candidate */ }
              }
              // Fuzzy fallback: same kind + matching placeholder/aria-label.
              if (!field && locator.meta) {
                const { kind: fieldKind2, placeholder, ariaLabel } = locator.meta;
                const selector = fieldKind2 === "contenteditable" ? "[contenteditable='true'], [contenteditable='']" : "input";
                const pool = Array.from(document.querySelectorAll(selector));
                let best = null, bestScore = 0;
                for (const cand of pool) {
                  let score = 0;
                  if (placeholder && cand.getAttribute && cand.getAttribute("placeholder") === placeholder) score += 3;
                  if (ariaLabel && cand.getAttribute && cand.getAttribute("aria-label") === ariaLabel) score += 3;
                  if (score > bestScore) { bestScore = score; best = cand; }
                }
                if (best && bestScore >= 3) field = best;
              }
              return field;
            };

            const writeNumericField = (field, value) => {
              if (!field) return false;
              try {
                if (field.tagName === "INPUT") {
                  const nativeSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set;
                  field.focus();
                  nativeSetter.call(field, String(value));
                  field.dispatchEvent(new InputEvent("input", { bubbles: true, cancelable: false, inputType: "insertText", data: String(value) }));
                  field.dispatchEvent(new Event("change", { bubbles: true }));
                  field.blur();
                } else if (field.isContentEditable) {
                  field.focus();
                  try {
                    const sel = window.getSelection();
                    const range = document.createRange();
                    range.selectNodeContents(field);
                    sel.removeAllRanges();
                    sel.addRange(range);
                  } catch (_) { /* selection API unavailable in this frame */ }
                  if (!(document.execCommand && document.execCommand("insertText", false, String(value)))) {
                    field.textContent = String(value);
                    field.dispatchEvent(new Event("input", { bubbles: true }));
                  }
                  field.blur();
                } else {
                  return false;
                }
                return true;
              } catch (_) {
                return false;
              }
            };

            if (sizeMethod !== "litegraph") {
              if (typeof sizeConfig.width === "number" && sizeConfig.widthLocator) {
                const widthField = tryResolveNumericField(sizeConfig.widthLocator);
                widthSet = writeNumericField(widthField, sizeConfig.width);
              }
              if (typeof sizeConfig.height === "number" && sizeConfig.heightLocator) {
                const heightField = tryResolveNumericField(sizeConfig.heightLocator);
                heightSet = writeNumericField(heightField, sizeConfig.height);
              }
              if (widthSet || heightSet) sizeMethod = "dom";
            }
            if (widthSet || heightSet) {
              // Let the page's own state (React/Vue) settle before Generate.
              await new Promise((r) => setTimeout(r, 200));
            }
          }

          // ── 5. Find the Generate button: locator > platform selectors > text ──
          let genBtn = null;
          let usedPersistedGenerateLocator = false;

          if (generateLocator && Array.isArray(generateLocator.candidates)) {
            const tryQuery = (root, selector) => { try { return root.querySelector(selector); } catch (_) { return null; } };
            for (const cand of generateLocator.candidates) {
              try {
                if (cand.type === "stable-attribute" || cand.type === "structural-path") {
                  const found = tryQuery(document, cand.selector);
                  if (found) { genBtn = found; break; }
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
                  if (el) { genBtn = el; break; }
                }
              } catch (_) { /* try next candidate */ }
            }
            if (!genBtn && generateLocator.meta) {
              const { ariaLabel, text: metaText, className } = generateLocator.meta;
              const querySelectorAllDeep = (selector, root = document) => {
                const found = new Set();
                const search = (node) => {
                  if (!node || !node.querySelectorAll) return;
                  for (const m of node.querySelectorAll(selector)) found.add(m);
                  if (node.shadowRoot) search(node.shadowRoot);
                  const walker = document.createTreeWalker(node, NodeFilter.SHOW_ELEMENT);
                  while (walker.nextNode()) {
                    const { shadowRoot } = walker.currentNode;
                    if (shadowRoot) search(shadowRoot);
                  }
                };
                search(root);
                return [...found];
              };
              const pool = querySelectorAllDeep("button, [role='button'], a, input[type='submit'], input[type='button']");
              let best = null, bestScore = 0;
              for (const cand of pool) {
                let score = 0;
                if (ariaLabel && cand.getAttribute && cand.getAttribute("aria-label") === ariaLabel) score += 3;
                if (metaText && (cand.textContent || "").trim().slice(0, 60) === metaText) score += 2;
                if (className && typeof cand.className === "string" && cand.className.slice(0, 160) === className) score += 1;
                if (score > bestScore) { bestScore = score; best = cand; }
              }
              if (best && bestScore >= 2) genBtn = best;
            }
            usedPersistedGenerateLocator = !!genBtn;
          }

          if (!genBtn) {
            genBtn =
              document.querySelector("#txt2img_generate") ||
              document.querySelector('button[data-gtm-event="Complete Generation Image"]') ||
              document.querySelector('button[data-gtm-event*="Generation"]') ||
              document.querySelector(".work-flow-bottom-btn-main-text") ||
              document.querySelector(".work-flow-bottom-btn");
          }

          if (!genBtn) {
            const buttons = Array.from(document.querySelectorAll("button"));
            genBtn = buttons.find((b) => {
              const bText = b.textContent?.trim().toLowerCase();
              return (
                bText &&
                (bText === "generate" ||
                  bText === "generar" ||
                  bText.includes("generate image") ||
                  bText.includes("generar imagen"))
              );
            });
          }

          // ── 6. Re-read before clicking: warning only, since a widget's blur
          // sync may reformat the value; the pre-blur check is what counts. ──
          const valueBeforeClick = readFieldValue().trim();
          if (valueBeforeClick !== text.trim()) {
            console.warn("[Queue] pre-click value differs from what we wrote (likely the page's own blur-sync reformatting it) — proceeding anyway since the pre-blur write was verified.", { valueBeforeClick: valueBeforeClick.slice(0, 100), expected: text.slice(0, 100) });
          }

          // ── 7. Click Generate ──
          // This runs in every frame. With only heuristics (no persisted
          // locator, which is frame-specific), several frames could each find
          // a field and button and click, submitting twice; then only the top
          // frame clicks.
          const isAmbiguousHeuristicFrame = !usedPersistedLocator && !usedPersistedGenerateLocator && window !== window.top;
          if (genBtn && isAmbiguousHeuristicFrame) {
            return {
              success: true,
              hasButton: true,
              reason: "skipped_click_ambiguous_subframe",
              usedPersistedLocator,
              usedPersistedGenerateLocator,
              previousValue: previousValue.substring(0, 100),
              injectedValue: text.substring(0, 100),
              actualValueAfterClick: readFieldValue().trim().substring(0, 100),
              fieldKind,
              firstAttemptMatched,
              usedAggressiveRetry,
              frameworkInfo,
              comfyGlobals,
              usedRealTyping,
              widthSet,
              heightSet,
              sizeMethod,
              skippedClick: true,
            };
          }
          if (genBtn) {
            // Clean up old TensorArt toast messages so they don't falsely trigger the fast-track resolve
            document.querySelectorAll(".n-message").forEach(el => el.remove());

            // Remove stale TensorArt rejection dialogs from a previous prompt
            // (closing them can be throttled in a background tab); otherwise
            // waitForGenerateButtonFree reads this submission as rejected and
            // the retry sends the same prompt twice.
            document.querySelectorAll(".n-dialog").forEach((dlg) => {
              const t = dlg.textContent || "";
              if (t.includes("Generation queue is full") || t.includes("Generate failed")) {
                const close = dlg.querySelector(".n-dialog__close, .n-base-close");
                if (close) { try { close.click(); } catch (_) {} }
                try { dlg.remove(); } catch (_) {}
              }
            });

            // Wait out a cooldown or disabled state (e.g. SeaArt's 2-3s cooldown).
            const isButtonBusy = (el) => {
              if (!el) return false;
              const b = el.closest("button") || el.closest(".work-flow-bottom-btn") || el;
              if (b.disabled || b.getAttribute("aria-disabled") === "true") return true;
              if (b.classList.contains("is-disabled") || b.classList.contains("disabled")) return true;
              const cs = window.getComputedStyle(b);
              if (cs.pointerEvents === "none" || cs.cursor === "not-allowed") return true;
              if (parseFloat(cs.opacity) < 0.6) return true;
              const t = (b.textContent || "").trim().toLowerCase();
              if (t.includes("generating") || t.includes("generando") || t.includes("processing") || t.includes("procesando")) return true;
              return false;
            };

            const waitStart = Date.now();
            while (isButtonBusy(genBtn) && Date.now() - waitStart < 6000) {
              await new Promise((r) => setTimeout(r, 300));
            }

            // Clicking a still-busy button does nothing and would drop the
            // prompt, so fail and let processNext retry.
            if (isButtonBusy(genBtn)) {
              console.warn("[Queue] Generate button still busy after 6s wait — aborting click for this attempt (will retry via processNext backoff, not a silent no-op click).");
              return {
                success: false,
                hasButton: true,
                reason: "generate_button_busy_timeout",
                fieldKind,
                usedPersistedLocator,
                firstAttemptMatched,
                usedAggressiveRetry,
                usedRealTyping,
              };
            }

            // Click exactly one element, the innermost known target: the
            // click bubbles to the button's handler, and a second click on
            // another element would submit twice.
            const innerText = genBtn.querySelector(".work-flow-bottom-btn-main-text");
            const clickTarget = innerText || genBtn;

            // Real event order (down/up before click), so handlers that
            // activate on mouseup don't fire twice.
            const pointerEventsBeforeClick = ["pointerdown", "mousedown", "pointerup", "mouseup"];
            for (const type of pointerEventsBeforeClick) {
              clickTarget.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true }));
            }
            clickTarget.click();
          }
          return { 
            success: true, 
            hasButton: !!genBtn, 
            usedPersistedLocator,
            usedPersistedGenerateLocator,
            previousValue: previousValue.substring(0, 100),
            injectedValue: text.substring(0, 100),
            // Read after the click, to catch frameworks that reset the field on click.
            actualValueAfterClick: readFieldValue().trim().substring(0, 100),
            fieldKind,
            firstAttemptMatched,
            usedAggressiveRetry,
            frameworkInfo,
            comfyGlobals,
            usedRealTyping,
            widthSet,
            heightSet,
            sizeMethod,
          };
        },
        args: [promptText, promptLocator || null, generateLocator || null, sizeConfig || null],
      },
      (results) => {
        if (chrome.runtime.lastError) {
          console.warn("[Queue] Injection error:", chrome.runtime.lastError.message);
          resolve({ success: false, reason: "scripting_error" });
          return;
        }
        
        // Prefer a frame that actually clicked over one that skipped the click.
        const successfulFrame =
          results?.find(r => r.result && r.result.success && !r.result.skippedClick) ||
          results?.find(r => r.result && r.result.success);
        if (successfulFrame) {
          const r = successfulFrame.result;
          dlog(`[Queue] ✓ Prompt injected (field: ${r.usedPersistedLocator ? "persisted locator" : "legacy heuristic"}[${r.fieldKind}], button: ${r.usedPersistedGenerateLocator ? "persisted locator" : "legacy heuristic"}, size: widthSet=${r.widthSet} heightSet=${r.heightSet} method=${r.sizeMethod}). usedRealTyping=${r.usedRealTyping} firstAttemptMatched=${r.firstAttemptMatched} usedAggressiveRetry=${r.usedAggressiveRetry} frameworkInfo=${JSON.stringify(r.frameworkInfo)} comfyGlobals=${JSON.stringify(r.comfyGlobals)}. Previous: "${r.previousValue}..." → Injected: "${r.injectedValue}..." → ActualAfterClick: "${r.actualValueAfterClick}..."`);
          if (r.actualValueAfterClick && r.injectedValue && !r.actualValueAfterClick.startsWith(r.injectedValue.slice(0, 40))) {
            console.warn(`[Queue] ⚠ Field value AFTER clicking Generate does not match what we injected — the page's own framework likely reset/overwrote it on click. This means Generate may have fired with the WRONG (old/empty) prompt.`, { injected: r.injectedValue, actualAfterClick: r.actualValueAfterClick });
          }
          resolve({ 
            success: true, 
            hasButton: r.hasButton && !r.skippedClick,
            widthSet: r.widthSet,
            heightSet: r.heightSet,
            sizeMethod: r.sizeMethod,
          });
        } else {
          const failedFrame = results?.find(r => r.result && r.result.reason);
          const reason = failedFrame?.result?.reason || "unknown";
          console.warn(`[Queue] ✗ Injection failed: ${reason}`, failedFrame?.result);
          resolve({ success: false, reason });
        }
      }
    );
  });
}
