import { NextResponse } from 'next/server'
import type { NextRequest } from 'next/server'
import { updateSession } from '@/lib/supabase/middleware'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { generateRequestId } from '@/lib/logger'
import { isAdminMfaRequired } from '@/lib/auth/mfa'

/** Every response passes through this so x-request-id is always present. */
function withRequestId(response: NextResponse, requestId: string): NextResponse {
  response.headers.set('x-request-id', requestId)
  return response
}

export async function proxy(request: NextRequest) {
  const url = request.nextUrl

  const requestId = request.headers.get('x-request-id') ?? generateRequestId()

  // Maintenance: static pages are outside the matcher and render their own
  // curtain at build time; this blocks API, admin and auth.
  if (process.env.MAINTENANCE_MODE === "1") {
    return withRequestId(NextResponse.json(
      { error: 'The app is temporarily offline for maintenance. Please check back in a few minutes.' },
      { status: 503 }
    ), requestId)
  }

  // API routes need no session update, which saves a Supabase round-trip.
  if (url.pathname.startsWith('/api/')) {
    const response = NextResponse.next()

    response.headers.set('X-Content-Type-Options', 'nosniff')
    response.headers.set('Access-Control-Allow-Origin', url.origin)
    response.headers.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
    response.headers.set('Access-Control-Allow-Headers', 'Content-Type, Authorization')

    return withRequestId(response, requestId)
  }

  // Without a `sb-<ref>-auth-token` cookie getUser() would return null, so skip it.
  const hasAuthCookie = request.cookies.getAll().some(
    c => c.name.startsWith('sb-') && c.name.endsWith('-auth-token')
  )

  if (!hasAuthCookie && !url.pathname.startsWith('/admin')) {
    return withRequestId(NextResponse.next(), requestId)
  }

  const { response, user } = await updateSession(request)

  if (url.pathname.startsWith('/admin')) {
    if (url.pathname === '/admin/login') {
      if (user) {
        return withRequestId(NextResponse.redirect(new URL('/admin', request.url)), requestId)
      }
    } else {
      if (!user) {
        const loginUrl = new URL('/admin/login', request.url)
        return withRequestId(NextResponse.redirect(loginUrl), requestId)
      }

      const { data: profile } = await supabaseAdmin
        .from('profiles')
        .select('role')
        .eq('id', user.id)
        .single()

      if (!profile || profile.role !== 'admin') {
        return withRequestId(NextResponse.redirect(new URL('/', request.url)), requestId)
      }

      // Second factor: an admin session must be aal2 (TOTP verified) before it
      // can reach anything but the MFA enroll/verify screen itself.
      if (isAdminMfaRequired() && user.aal !== 'aal2' && url.pathname !== '/admin/mfa') {
        return withRequestId(NextResponse.redirect(new URL('/admin/mfa', request.url)), requestId)
      }
    }
  }

  return withRequestId(response, requestId)
}

// Only routes that need per-request logic: on Netlify, middleware runs before
// the CDN cache, so a matched page pays an edge invocation on every request.
// Security headers (CSP included) and the /?code= redirect live in next.config.mjs.
export const config = {
  matcher: ['/api/:path*', '/admin/:path*', '/auth/:path*'],
}
