import { createClient } from '@/lib/supabase/client'
import { User, Session, AuthChangeEvent } from '@supabase/supabase-js'
import { useState, useEffect, useCallback, useMemo } from 'react'
import { reportError } from "@/lib/error-reporting"
import { capture, withPostHog } from '@/lib/posthog-queue'

// Every useUser() caller mounts its own onAuthStateChange listener, and Supabase emits SIGNED_IN on
// re-syncs and each listener's initial delivery, not only on real logins. This shared guard
// captures `user_authenticated` only when the identity changes to a new signed-in user.
let lastAuthedUserId: string | null = null

function captureAuthOnce(userId: string) {
  if (typeof window === 'undefined') return
  if (lastAuthedUserId === userId) return
  lastAuthedUserId = userId
  capture('user_authenticated')
}

export function useUser() {
  const [user, setUser] = useState<User | null>(null)
  const [session, setSession] = useState<Session | null>(null)
  const [loading, setLoading] = useState(true)
  const [mounted, setMounted] = useState(false)

  useEffect(() => {
    setMounted(true)
  }, [])

  const supabase = useMemo(() => {
    if (!mounted) return null
    return createClient()
  }, [mounted])

  useEffect(() => {
    if (!mounted) return
    if (!supabase) {
      setLoading(false)
      return
    }

    let isSubscribed = true

    supabase.auth.getSession().then(({ data: { session }, error }: { data: { session: Session | null }; error: unknown }) => {
      if (error) {
        reportError(error, { tags: { context: "use_user_get_session" } })
      }
      if (!isSubscribed) return

      // Re-identify on page refresh so returning sessions map to the right person.
      if (session?.user) {
        const userId = session.user.id
        withPostHog((posthog) => posthog.identify(userId))
      }
      setUser(session?.user ?? null)
      setSession(session ?? null)
      setLoading(false)
    })

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event: AuthChangeEvent, session: Session | null) => {
      if (!isSubscribed) return

      if (typeof window !== 'undefined') {
        if (session?.user) {
          const userId = session.user.id
          withPostHog((posthog) => posthog.identify(userId))
        } else {
          // "No session" fires for anonymous visitors on every load; reset only a still-identified
          // user, or each visit would get a new distinct_id.
          withPostHog((posthog) => {
            if (posthog.get_property('$user_state') === 'identified') {
              posthog.reset()
            }
          })
          lastAuthedUserId = null
        }

        if (event === 'SIGNED_IN' && session?.user) {
          captureAuthOnce(session.user.id)
        }
      }
      
      setUser(session?.user ?? null)
      setSession(session ?? null)
      setLoading(false)
    })

    return () => {
      isSubscribed = false
      subscription.unsubscribe()
    }
  }, [mounted, supabase])

  return { user, session, loading }
}
