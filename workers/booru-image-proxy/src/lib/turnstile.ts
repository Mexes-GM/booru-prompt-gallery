import { Env } from '../types'

const TURNSTILE_SITEVERIFY = 'https://challenges.cloudflare.com/turnstile/v0/siteverify'

/**
 * Verifies a Turnstile token. Without TURNSTILE_SECRET_KEY it returns true
 * (feature off); with it, a valid token is required and errors fail closed.
 */
export async function verifyTurnstile(
  env: Env,
  token: string | undefined | null,
  remoteIp?: string | null
): Promise<boolean> {
  const secret = env.TURNSTILE_SECRET_KEY
  if (!secret) return true // not configured → skip (feature off)
  if (!token) return false

  try {
    const body = new URLSearchParams()
    body.set('secret', secret)
    body.set('response', token)
    if (remoteIp && remoteIp !== 'anonymous' && remoteIp !== 'unknown') {
      body.set('remoteip', remoteIp)
    }

    const res = await fetch(TURNSTILE_SITEVERIFY, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
    })
    const data = (await res.json()) as { success: boolean }
    return data.success === true
  } catch (err) {
    console.error('[turnstile] verify failed:', err)
    return false // fail closed when the feature is enabled
  }
}
