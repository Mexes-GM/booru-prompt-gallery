// PostHog reverse proxy (first-party path, so ad-blockers don't drop events).
// The app sets PostHog's `api_host` to `${WORKER_URL}/ingest`:
//   /ingest/static/*, /ingest/array/*  ->  us-assets.i.posthog.com
//   /ingest/*                          ->  us.i.posthog.com

const POSTHOG_API_HOST = 'us.i.posthog.com'
const POSTHOG_ASSETS_HOST = 'us-assets.i.posthog.com'

/** Lazily loaded JS bundles (recorder.js, surveys.js, array.js, ...). */
function isAssetPath(path: string): boolean {
  return path.startsWith('/static/') || path.startsWith('/array/')
}

export async function posthogIngestHandler(request: Request): Promise<Response> {
  const url = new URL(request.url)

  // No normalization: trailing slashes are significant to PostHog (/e/, /s/, /flags/).
  const path = url.pathname.replace(/^\/ingest/, '') || '/'
  const host = isAssetPath(path) ? POSTHOG_ASSETS_HOST : POSTHOG_API_HOST
  const targetUrl = `https://${host}${path}${url.search}`

  // A plain RequestInit: passing the incoming Request as init fails in Workers
  // with "Invalid URL: [object Request]". Cookie is dropped so the Supabase
  // session never reaches PostHog; Host so the runtime derives it from
  // targetUrl. The body is buffered (no streaming/duplex quirks) and forwarded
  // with its original Content-Encoding. CORS is added in index.ts.
  const headers = new Headers(request.headers)
  headers.delete('cookie')
  headers.delete('host')

  const init: RequestInit = { method: request.method, headers }
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    init.body = await request.arrayBuffer()
  }

  return fetch(targetUrl, init)
}
