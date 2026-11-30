// Identity that keys rate limits: a verified Supabase user (adaptive limits)
// or the anonymous IP. Only active with ADAPTIVE_LIMITS; the session JWT is
// verified locally (lib/jwt-verify.ts), and any failure falls back to anonymous.

import { base64UrlToBytes, verifySupabaseJwt } from "@/lib/jwt-verify"

function isAdaptiveLimitsEnabled(): boolean {
  return process.env.ADAPTIVE_LIMITS === "1" || process.env.NEXT_PUBLIC_ADAPTIVE_LIMITS === "1"
}

interface HasCookies {
  cookies: { getAll(): { name: string; value: string }[] }
}

/**
 * Reassemble the Supabase auth cookie (which @supabase/ssr may split into
 * `sb-<ref>-auth-token.0`, `.1`, …) and extract the access_token JWT.
 */
function extractAccessToken(req: HasCookies): string | null {
  const chunks = req.cookies
    .getAll()
    .filter((c) => /^sb-.*-auth-token(\.\d+)?$/.test(c.name))
  if (chunks.length === 0) return null

  chunks.sort((a, b) => {
    const ai = a.name.includes(".") ? parseInt(a.name.split(".").pop() || "0", 10) : 0
    const bi = b.name.includes(".") ? parseInt(b.name.split(".").pop() || "0", 10) : 0
    return ai - bi
  })

  let raw = chunks.map((c) => c.value).join("")
  if (raw.startsWith("base64-")) {
    try {
      raw = new TextDecoder().decode(base64UrlToBytes(raw.slice("base64-".length)))
    } catch {
      return null
    }
  }

  try {
    const parsed = JSON.parse(raw)
    // Newer SSR format: { access_token, ... }. Older: [access_token, refresh, …].
    if (Array.isArray(parsed)) return typeof parsed[0] === "string" ? parsed[0] : null
    if (parsed && typeof parsed.access_token === "string") return parsed.access_token
    return null
  } catch {
    return null
  }
}

/** Verified Supabase user id for rate-limit keying, or null (anonymous). Never throws. */
export async function resolveRateLimitUserId(req: HasCookies): Promise<string | null> {
  if (!isAdaptiveLimitsEnabled()) return null
  const hsSecret = process.env.SUPABASE_JWT_SECRET
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
  if (!hsSecret && !supabaseUrl) return null
  try {
    const token = extractAccessToken(req)
    if (!token) return null
    return await verifySupabaseJwt(token, { hsSecret, supabaseUrl })
  } catch {
    return null
  }
}
