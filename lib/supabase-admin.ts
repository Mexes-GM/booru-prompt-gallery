import { createClient, type SupabaseClient } from '@supabase/supabase-js'

// Lazy singleton: env vars may be missing at build / page-data collection time,
// so nothing may throw at module load.
let _client: SupabaseClient | null = null
let _initAttempted = false

function getClient(): SupabaseClient | null {
  if (_client) return _client
  if (_initAttempted) return null
  _initAttempted = true

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
  const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!supabaseUrl || !supabaseServiceKey) {
    console.warn('Supabase admin not configured — admin features disabled')
    return null
  }
  _client = createClient(supabaseUrl, supabaseServiceKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false
    }
  })
  return _client
}

/**
 * A chainable no-op standing in for the PostgREST query builder: every access or
 * call returns another one, and awaiting it gives { data: null, error }.
 */
function createNoopChain(): any {
  const noopResult = { data: null, error: new Error('Supabase not configured') }

  const handler: ProxyHandler<() => any> = {
    get(_target, prop) {
      if (prop === 'then') {
        return (resolve: (v: any) => void) => resolve(noopResult)
      }
      if (prop === 'catch') {
        return (reject: (e: any) => void) => reject(noopResult.error)
      }
      return createNoopChain()
    },
    apply(_target, _thisArg, _args) {
      return createNoopChain()
    }
  }

  return new Proxy(() => {}, handler)
}

// The real client when configured, else the no-op chain. Server-side only.
export const supabaseAdmin = new Proxy({} as SupabaseClient, {
  get(_target, prop) {
    const client = getClient()
    if (!client) {
      return createNoopChain()
    }
    return Reflect.get(client as object, prop)
  },
  has(_target, prop) {
    const client = getClient()
    if (!client) return false
    return prop in (client as object)
  }
})
