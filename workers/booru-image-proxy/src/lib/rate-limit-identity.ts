// Rate-limit identity for the Worker. It is called cross-origin, so it never
// sees the app's Supabase cookies: the frontend sends the access token as
// `Authorization: Bearer <jwt>` instead. Only active with ADAPTIVE_LIMITS='1';
// any failure falls back to the anonymous IP key.

import { Env } from '../types'
import { verifySupabaseJwt } from '../../../../lib/jwt-verify'

function isAdaptiveLimitsEnabled(env: Env): boolean {
  return env.ADAPTIVE_LIMITS === '1'
}

function extractBearerToken(request: Request): string | null {
  const header = request.headers.get('Authorization') || request.headers.get('authorization')
  if (!header) return null
  const match = /^Bearer\s+(.+)$/i.exec(header.trim())
  return match ? match[1] : null
}

/** Verified Supabase user id for rate-limit keying, or null (anonymous). Never throws. */
export async function resolveRateLimitUserId(request: Request, env: Env): Promise<string | null> {
  if (!isAdaptiveLimitsEnabled(env)) return null
  const hsSecret = env.SUPABASE_JWT_SECRET
  const supabaseUrl = env.SUPABASE_URL
  if (!hsSecret && !supabaseUrl) return null
  try {
    const token = extractBearerToken(request)
    if (!token) return null
    return await verifySupabaseJwt(token, { hsSecret, supabaseUrl })
  } catch {
    return null
  }
}
