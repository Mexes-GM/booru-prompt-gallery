// Client-side instrumentation. PostHog handles analytics and error tracking:
// unhandled exceptions are autocaptured, caught ones go through lib/error-reporting.ts.

import type { CaptureResult, PostHogInterface } from "posthog-js";
import { getTranslationState, initTranslationTracing } from "@/lib/error-context";
import {
  QUEUED_TIMESTAMP_PROP,
  applyQueuedMetadata,
  setPostHogClient,
  withPostHog,
} from "@/lib/posthog-queue";

// Exception messages that are non-actionable noise: browser extensions,
// translators, and transient network failures.
const IGNORED_EXCEPTION_MESSAGES = [
  "Event `Event` (type=error) captured as promise rejection",
  "ResizeObserver loop limit exceeded",
  "ResizeObserver loop completed with undelivered notifications",
  "The play() request was interrupted",
  // Google Translate / browser translator errors
  "window.google",
  "google_translate",
  // Common non-actionable browser errors
  "NetworkError when attempting to fetch resource",
  "Load failed",
  "Failed to fetch",
  "Request failed with status code 0",
  "Script error.",
  // Third-party extension noise
  "chrome-extension://",
  "moz-extension://",
  "safari-extension://",
  // DOM manipulation errors (caused by browser extensions/translators)
  "Failed to execute 'removeChild' on 'Node'",
  "Failed to execute 'insertBefore' on 'Node'",
  "Failed to execute 'appendChild' on 'Node'",
  "The node to be removed is not a child of this node",
  "The node before which the new node is to be inserted is not a child of this node",
  // Crypto-wallet extensions probing window.ethereum
  "window.ethereum.selectedAddress",
  // posthog-js's own ingestion timeouts
  "PostHog request timed out",
];

const EXTENSION_PROTOCOLS = ["file://", "chrome-extension://", "moz-extension://", "safari-extension://"];

type ExceptionEntry = {
  value?: string;
  stacktrace?: { frames?: Array<{ filename?: string }> };
};

// Drops noisy exception events and enriches React #185 crashes with the
// browser-translation state. Non-exception events pass through untouched.
function filterExceptions(event: CaptureResult | null): CaptureResult | null {
  if (!event || event.event !== "$exception") return event;

  const list = event.properties?.$exception_list as ExceptionEntry[] | undefined;
  const first = list?.[0];
  const message = first?.value ?? "";

  if (IGNORED_EXCEPTION_MESSAGES.some((m) => message.includes(m))) return null;
  if (first?.stacktrace?.frames?.some((f) => EXTENSION_PROTOCOLS.some((p) => f.filename?.startsWith(p)))) {
    return null;
  }

  // React #185 ("Maximum update depth exceeded") is suspected to come from
  // Google Translate mutating the DOM, so attach the translation state.
  if (message.includes("Maximum update depth exceeded") || message.includes("#185")) {
    try {
      const translation = getTranslationState();
      event.properties = {
        ...event.properties,
        error_type: "render_loop",
        page_translated: translation.detected,
        likely_cause: translation.detected ? "browser_translator" : "render_loop",
        translation,
      };
    } catch {
      /* non-fatal: enrichment is best-effort */
    }
  }

  return event;
}

// Web Vitals debugging (LCP element, CLS nodes, INP targets) only with NEXT_PUBLIC_PERF_DEBUG=1.
if (process.env.NEXT_PUBLIC_PERF_DEBUG === "1") {
  import("@/lib/web-vitals-debug")
    .then((m) => m.initWebVitalsDebug())
    .catch(() => {
      /* non-fatal: debug instrumentation is best-effort */
    });
}

// PostHog is initialized only here. Do not import posthog-js as a value
// elsewhere: the app goes through lib/posthog-queue.ts, which queues calls until
// the SDK loads. Local dev is skipped because .env.local carries the real key.
const isLocalHost =
  typeof window !== 'undefined' &&
  /^(localhost|127\.0\.0\.1|\[::1\]|.+\.localhost)$/.test(window.location.hostname)

// Starts session replay once the page has loaded and the main thread is idle.
function startDeferredFeatures(ph: PostHogInterface) {
  const start = () => {
    ph.startSessionRecording();
  };
  const whenIdle = () => {
    if (typeof window.requestIdleCallback === "function") {
      window.requestIdleCallback(start, { timeout: 5000 });
    } else {
      setTimeout(start, 2000);
    }
  };
  if (document.readyState === "complete") whenIdle();
  else window.addEventListener("load", whenIdle, { once: true });
}

// Runs `load` once the page has loaded and is idle, so the SDK never competes
// with the app's scripts before the first paint. A tap, a key press or the tab
// going to the background loads it at once (so later clicks are autocaptured
// and queued events can be sent before the tab closes). The timer covers a
// `load` event held back by a slow image.
function loadAfterFirstPaint(load: () => void) {
  let started = false;
  const onHidden = () => {
    if (document.visibilityState === "hidden") start();
  };
  const start = () => {
    if (started) return;
    started = true;
    clearTimeout(timer);
    window.removeEventListener("pointerdown", start, true);
    window.removeEventListener("keydown", start, true);
    document.removeEventListener("visibilitychange", onHidden);
    load();
  };
  const whenIdle = () => {
    if (typeof window.requestIdleCallback === "function") {
      window.requestIdleCallback(start, { timeout: 2000 });
    } else {
      setTimeout(start, 1);
    }
  };
  if (document.readyState === "complete") whenIdle();
  else window.addEventListener("load", whenIdle, { once: true });
  const timer = setTimeout(whenIdle, 10000);
  window.addEventListener("pointerdown", start, { capture: true, passive: true });
  window.addEventListener("keydown", start, { capture: true, passive: true });
  document.addEventListener("visibilitychange", onHidden);
}

// The landing URL and when the tab was first visible, as the SDK would have
// recorded them had it loaded with the page.
const landing =
  typeof window !== "undefined"
    ? {
        href: window.location.href,
        pathname: window.location.pathname,
        visibleAt: document.visibilityState === "visible" ? Date.now() : null as number | null,
      }
    : null;
let initialPageviewSeen = false;

// Restores the original time (and the uuid shown to the user) on events queued
// before PostHog loaded, and gives the initial $pageview, captured at the late
// init, the time the page was first shown.
function restoreQueuedTiming(event: CaptureResult | null): CaptureResult | null {
  if (!event) return event;
  applyQueuedMetadata(event);
  if (event.event === "$pageview" && !initialPageviewSeen) {
    initialPageviewSeen = true;
    if (landing?.visibleAt && event.properties?.$pathname === landing.pathname) {
      event.timestamp = new Date(landing.visibleAt);
    }
  }
  return event;
}

// Exception autocapture only wraps window.onerror/onunhandledrejection well
// after the first paint. Until then these listeners report unhandled errors the
// way the autocapture would, with their original time.
let pageOnError: typeof window.onerror = null;
let pageOnRejection: typeof window.onunhandledrejection = null;
function stopEarlyExceptionCapture() {
  window.removeEventListener("error", onEarlyError);
  window.removeEventListener("unhandledrejection", onEarlyRejection);
}
function captureEarlyException(input: unknown) {
  if (window.onerror !== pageOnError || window.onunhandledrejection !== pageOnRejection) {
    // The SDK's handlers are in place and report this one themselves.
    stopEarlyExceptionCapture();
    return;
  }
  const at = Date.now();
  withPostHog((ph) => {
    if (!ph.exceptions) return;
    const props = ph.exceptions.buildProperties(input, { handled: false });
    ph.exceptions.sendExceptionEvent({ ...props, [QUEUED_TIMESTAMP_PROP]: at });
  });
}
const onEarlyError = (e: ErrorEvent) => captureEarlyException(e.error ?? e);
const onEarlyRejection = (e: PromiseRejectionEvent) => captureEarlyException(e);

if (typeof window !== "undefined" && process.env.NEXT_PUBLIC_POSTHOG_KEY && !isLocalHost) {
  pageOnError = window.onerror;
  pageOnRejection = window.onunhandledrejection;
  window.addEventListener("error", onEarlyError);
  window.addEventListener("unhandledrejection", onEarlyRejection);
  if (landing && landing.visibleAt === null) {
    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      landing.visibleAt = Date.now();
      document.removeEventListener("visibilitychange", onVisible);
    };
    document.addEventListener("visibilitychange", onVisible);
  }

  // The Worker proxies ingestion (routes/posthog-ingest.ts) so it stays
  // first-party; PostHog directly when no Worker is configured.
  const workerUrl = (process.env.NEXT_PUBLIC_IMAGE_PROXY_URL || '').trim().replace(/\/$/, '')
  const posthogApiHost = workerUrl ? `${workerUrl}/ingest` : 'https://us.i.posthog.com'

  loadAfterFirstPaint(() => {
    import("posthog-js").then(({ default: posthog }) => {
      // If exception autocapture is off in PostHog's settings the handlers are
      // never wrapped, so the early listeners also stop on a timer.
      setTimeout(stopEarlyExceptionCapture, 10000);
      posthog.init(process.env.NEXT_PUBLIC_POSTHOG_KEY!, {
        api_host: posthogApiHost,
        ui_host: "https://us.posthog.com",
        defaults: "2026-01-30",
        person_profiles: "identified_only",
        // One $pageview at init and one per pathname change; ?tags= rewrites are
        // searches, not pageviews. Manual captures before this async init are dropped.
        capture_pageview: "history_change",
        capture_pageleave: true,
        // Each flush is a request through the Worker, which also serves the API (5s is the SDK maximum).
        request_queue_config: { flush_interval_ms: 5000 },
        // Heatmaps otherwise flush every 5s while the mouse moves; they are also
        // sent on beforeunload. An object here forces heatmaps on regardless of PostHog's settings.
        capture_heatmaps: { flush_interval_milliseconds: 30000 },
        capture_exceptions: true,
        // Replay starts later (startDeferredFeatures). No survey UI, so surveys stay off.
        disable_session_recording: true,
        disable_surveys: true,
        before_send: [restoreQueuedTiming, filterExceptions],
        // Multi-clicking a text field selects words, not frustration.
        rageclick: {
          css_selector_ignorelist: ['.ph-no-rageclick', 'input', 'textarea', '[contenteditable="true"]'],
        },
        debug: false,
        // Translation tracing registers super properties, so it waits for the SDK.
        loaded: (ph) => {
          startDeferredFeatures(ph);
          // Replays the calls queued before init, in order; the translation super
          // properties go first so the queued events carry them too.
          setPostHogClient(posthog, () => {
            if (document.readyState === "loading") {
              window.addEventListener("DOMContentLoaded", () => initTranslationTracing(), { once: true });
            } else {
              initTranslationTracing();
            }
            // Navigated before the SDK loaded: record the landing page too.
            if (landing && window.location.pathname !== landing.pathname) {
              ph.capture(
                "$pageview",
                { $current_url: landing.href, $pathname: landing.pathname },
                { timestamp: new Date(landing.visibleAt ?? Date.now()) },
              );
            }
          });
        },
      });
    });
  });
}
