import { createClient } from "@/lib/supabase/client"

/**
 * The Supabase access token as a Bearer header, so our Worker and routes can key adaptive
 * rate limits by user (only read when ADAPTIVE_LIMITS is on); `{}` without a session.
 * getSession() reads local storage and only refreshes over the network, so it's cheap.
 */
export async function getAuthHeader(): Promise<Record<string, string>> {
  try {
    const supabase = createClient()
    if (!supabase) return {}
    const { data } = await supabase.auth.getSession()
    const token = data.session?.access_token
    return token ? { Authorization: `Bearer ${token}` } : {}
  } catch {
    return {}
  }
}
