import { createClient } from '@/lib/supabase/server'
import { NextResponse } from 'next/server'

export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url)
  const code = searchParams.get('code')
  const error = searchParams.get('error')
  const errorDescription = searchParams.get('error_description')

  const next = searchParams.get('next') ?? '/'

  // User-caused outcomes (other device, expired or reused link, 30s rate limit)
  // aren't logged, so they don't bury real failures.
  const isExpectedAuthError = (msg: string | null | undefined): boolean => {
    if (!msg) return false
    const m = msg.toLowerCase()
    return (
      m.includes('pkce') ||
      m.includes('code verifier') ||
      m.includes('expired') ||
      m.includes('otp_expired') ||
      m.includes('access_denied') ||
      m.includes('invalid flow state') ||
      m.includes('flow state') ||
      m.includes('for security purposes') ||      // 30s rate limit
      m.includes('only request this after') ||
      m.includes('both auth code and code verifier should be non-empty')
    )
  }

  // Open-redirect guard: only relative paths, not protocol-relative "//".
  const redirectTo = next.startsWith('/') && !next.startsWith('//') ? next : '/'

  if (error) {
    const description = errorDescription || error
    if (!isExpectedAuthError(description)) {
      console.warn(`[auth_callback_error] ${description}`)
    }
    const errorUrl = new URL(`${origin}/auth/auth-code-error`)
    if (errorDescription) {
      errorUrl.searchParams.set('error_description', errorDescription)
    }
    return NextResponse.redirect(errorUrl.toString())
  }

  if (code) {
    const supabase = await createClient()
    const { error: exchangeError } = await supabase.auth.exchangeCodeForSession(code)
    if (!exchangeError) {
      return NextResponse.redirect(`${origin}${redirectTo}`)
    }

    if (!isExpectedAuthError(exchangeError.message)) {
      console.error("[auth_code_exchange]", exchangeError)
    }
    const errorUrl = new URL(`${origin}/auth/auth-code-error`)
    errorUrl.searchParams.set('error_description', exchangeError.message || 'Failed to exchange code for session')
    return NextResponse.redirect(errorUrl.toString())
  }

  return NextResponse.redirect(`${origin}/auth/auth-code-error`)
}
