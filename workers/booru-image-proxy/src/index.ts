import { AutoRouter } from 'itty-router'
import { postsHandler } from './routes/posts'
import { favoritesHandler } from './routes/favorites'
import { booruTagsHandler } from './routes/booru-tags'
import { tagsHandler } from './routes/tags'
import { downloadHandler } from './routes/download'
import { feedbackHandler } from './routes/feedback'
import { healthHandler } from './routes/health'
import { versionHandler } from './routes/version'
import { convertPromptHandler } from './routes/convert-prompt'
import { getCorsHeaders } from './utils'
import { imageProxyHandler } from './routes/image-proxy'
import { securityTxtHandler, robotsTxtHandler } from './routes/security-txt'
import { posthogIngestHandler } from './routes/posthog-ingest'
import { logger } from './logger'
import { Env } from './types'

const router = AutoRouter()

router.get('/api/posts', postsHandler)
router.post('/api/favorites', favoritesHandler)
router.get('/api/booru/tags', booruTagsHandler)
router.get('/api/tags', tagsHandler)
router.get('/api/download', downloadHandler)
router.post('/api/feedback', feedbackHandler)
router.get('/api/health', healthHandler)
router.get('/api/version', versionHandler)
router.post('/api/llm/convert', convertPromptHandler)

router.get('/security.txt', securityTxtHandler)

// OPTIONS preflight is answered before routing (see fetch below).
router.all('/ingest/*', posthogIngestHandler)

// Image proxy (NEXT_PUBLIC_IMAGE_PROXY_URL points at the root path).
router.get('/', imageProxyHandler)

router.options('*', (request: Request) => new Response(null, {
  status: 204,
  headers: getCorsHeaders(request.headers.get('Origin')),
}))

router.all('*', (request: Request) => new Response(JSON.stringify({ error: 'Not found' }), {
  status: 404,
  headers: { 'Content-Type': 'application/json', ...getCorsHeaders(request.headers.get('Origin')) },
}))

export default {
  async fetch(request: Request, env: Record<string, string | undefined>, ctx: ExecutionContext): Promise<Response> {
    // itty-router doesn't match /.well-known/ paths.
    const url = new URL(request.url)
    if (url.pathname === '/.well-known/security.txt') {
      return securityTxtHandler()
    }
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: getCorsHeaders(request.headers.get('Origin')) })
    }

    const startMs = Date.now()
    const requestId = request.headers.get('x-request-id') ?? undefined
    const log = requestId ? logger.child({ requestId }) : logger

    const response = await router.fetch(request, env, ctx)
    const durationMs = Date.now() - startMs

    // Workers Logs already keeps one record per invocation with path, status
    // and timing, so only failed requests get a structured line of their own.
    const statusClass = Math.floor(response.status / 100) + 'xx'
    const logFields = { path: url.pathname, method: request.method, status: response.status, statusClass, durationMs }
    if (response.status >= 500) {
      log.error('request', logFields)
    } else if (response.status >= 400) {
      log.warn('request', logFields)
    }

    const headers = new Headers(response.headers)
    if (requestId) headers.set('x-request-id', requestId)
    const requestCorsHeaders = getCorsHeaders(request.headers.get('Origin'))
    for (const [k, v] of Object.entries(requestCorsHeaders)) {
      headers.set(k, v)
    }
    // ACAO echoes the caller's origin on cacheable responses: without
    // Vary: Origin a browser reuses one deployment's cached response on
    // another and the CORS check fails.
    const vary = headers.get('Vary')
    if (!vary?.split(',').some((v) => v.trim().toLowerCase() === 'origin')) {
      headers.set('Vary', vary ? `${vary}, Origin` : 'Origin')
    }
    return new Response(response.body, { status: response.status, headers })
  },
}
