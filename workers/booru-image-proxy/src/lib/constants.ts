// Shared with the app; the Danbooru helpers below take the Worker's `env`
// instead of `process.env`.
import { APP_CONTACT_URL, USER_AGENT, PROVIDER_REFERERS } from '../../../../lib/constants'

export {
  PROVIDER_URLS,
  PROVIDER_REFERERS,
  USER_AGENT,
  isAllowedImageHost,
  isMediaContentType,
} from '../../../../lib/constants'

export function getDanbooruUserAgent(username?: string): string {
  return username
    ? `Boorugallery/10.0 (+${APP_CONTACT_URL}; Danbooru user: ${username})`
    : USER_AGENT
}

/** Hosts that belong to Danbooru itself (API + CDN). */
export function isDanbooruHost(hostname: string): boolean {
  return hostname === 'donmai.us' || hostname.endsWith('.donmai.us')
}

/**
 * Headers for a Danbooru **API** request. The Basic auth credentials are only
 * attached here, so they can never leak to another host (Aibooru, image CDNs):
 * callers that talk to anything but danbooru.donmai.us must not use this.
 */
export function danbooruApiHeaders(env: {
  DANBOORU_USERNAME?: string
  DANBOORU_API_KEY?: string
}): Record<string, string> {
  const headers: Record<string, string> = {
    'User-Agent': getDanbooruUserAgent(env.DANBOORU_USERNAME),
    Accept: 'application/json',
  }
  if (env.DANBOORU_USERNAME && env.DANBOORU_API_KEY) {
    headers['Authorization'] = `Basic ${btoa(`${env.DANBOORU_USERNAME}:${env.DANBOORU_API_KEY}`)}`
  }
  return headers
}

/** Anti-hotlink Referer to send with an image fetch from `hostname`. */
export function refererForImageHost(hostname: string): string | undefined {
  if (isDanbooruHost(hostname)) return PROVIDER_REFERERS.DANBOORU
  if (hostname.endsWith('rule34.xxx')) return PROVIDER_REFERERS.RULE34
  if (hostname.endsWith('aibooru.download')) return PROVIDER_REFERERS.AIBOORU
  if (hostname.endsWith('e621.net') || hostname.endsWith('e926.net')) return PROVIDER_REFERERS.E621
  if (hostname === 'floofgens.net' || hostname.endsWith('.floofgens.net')) return PROVIDER_REFERERS.FLOOFGENS
  if (hostname.endsWith('gelbooru.com')) return PROVIDER_REFERERS.GELBOORU
  return undefined
}

// Single EVAL that atomically INCR+EXPIRE both per-IP and global rate-limit keys.
// Replaces two separate incrWithExpire() calls → ~30% fewer Redis commands on the Danbooru hot path.
//
// Fixed window: the TTL is set only when the counter is created (count == 1),
// or repaired if a key somehow lost it (TTL == -1). Re-running EXPIRE on every
// hit would slide the expiry forward forever, so under steady traffic the
// counter never reset and a shared global key blocked everyone indefinitely.
export const MERGED_RATELIMIT_SCRIPT = `
  local user = redis.call('INCR', KEYS[1])
  if user == 1 or redis.call('TTL', KEYS[1]) == -1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end
  local global = redis.call('INCR', KEYS[2])
  if global == 1 or redis.call('TTL', KEYS[2]) == -1 then redis.call('EXPIRE', KEYS[2], ARGV[1]) end
  return {user, global}
`

// Cost-weighted variant: INCRBY instead of INCR, for surfaces where one
// request fans out to several upstream calls (favorites hydration). Charging
// the real upstream cost is what makes the per-IP/global caps actually bound
// the load on the provider. ARGV[1] = window TTL, ARGV[2] = cost charged to
// KEYS[1] (per-client), ARGV[3] = cost charged to KEYS[2] (global; skipped
// when 0, e.g. a batch with no Danbooru calls).
export const COST_RATELIMIT_SCRIPT = `
  local userCost = tonumber(ARGV[2])
  local user = redis.call('INCRBY', KEYS[1], userCost)
  if user == userCost or redis.call('TTL', KEYS[1]) == -1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end
  local globalCost = tonumber(ARGV[3])
  local global = 0
  if globalCost > 0 then
    global = redis.call('INCRBY', KEYS[2], globalCost)
    if global == globalCost or redis.call('TTL', KEYS[2]) == -1 then redis.call('EXPIRE', KEYS[2], ARGV[1]) end
  end
  return {user, global}
`
