/**
 * Product analytics: every helper here goes to PostHog through capture(). PostHog
 * is the only analytics tool (the SDK captures pageviews), so Vercel and Netlify
 * report identically.
 */

import { capture as queuedCapture } from "@/lib/posthog-queue"
import { setErrorContext } from "@/lib/error-reporting"

// Never throws and skips SSR. Events tracked before posthog-js loads (after first
// paint) wait in lib/posthog-queue.ts and keep their original timestamps.
function capture(event: string, props?: Record<string, unknown>) {
  if (typeof window === 'undefined') return
  queuedCapture(event, props)
}

/** Tracks a product event. Use this instead of importing posthog-js. */
export function track(event: string, props?: Record<string, unknown>) {
  capture(event, props)
}

export function safeTrack(event: string, props: Record<string, any> = {}) {
  capture(event, props)
}

// Scroll depth and time on page would be too noisy: deliberately no-ops.
export function initScrollDepthTracking() { return () => { } }
export function trackTimeOnPage(_startTime: number) { }

// Once per page load when the ?tags= URL sync trips its circuit breaker (useBooruSearch).
// Diagnostic for a URL flapping loop seen on iOS Safari that was never reproduced: it
// carries enough context to identify the competing writer.
export function trackUrlSyncLoop(props: {
  writes: number
  windowMs: number
  /** Last few history writes: method, target URL, Next-internal flag, top stack frames. */
  recentWrites: { method: string; url: string; nextInternal: boolean; stack: string }[]
}) {
  capture('url_sync_loop_detected', props)
}

export function trackExternalLink(href: string, context?: string) {
  capture('external_link_clicked', { href, context })
}

export function trackFavorite(postId: number, action: 'add' | 'remove') {
  capture(action === 'add' ? 'favorite_added' : 'favorite_removed', { post_id: postId })
}

export function trackLoadMore(params: { order: string; nextPage: number; currentCount: number }) {
  capture('results_load_more', {
    order: params.order,
    next_page: params.nextPage,
    current_count: params.currentCount,
  })
}

export function trackScaleChange(scale: string) {
  capture('card_scale_changed', { scale })
}

export function trackRefresh(order: string) {
  capture('results_refreshed', { order })
}

export function trackProviderChange(provider: string) {
  // Provider is the main triage dimension: attach it to every later event and exception too.
  setErrorContext({ provider })
  capture('provider_changed', { provider })
}
