import { rootLogger } from "./logger"

const log = rootLogger.child({ module: "observability" })

// One structured line per 429 on a cost-bearing surface, with a stable schema so
// blocks can be graphed by surface, identity and upstream origin.
type RateLimitSurface =
  | "posts"
  | "image"
  | "download"
  | "tags"
  | "ai"
  | "auth"
  | "feedback"
  | "favorites"

interface RateLimitBlockFields {
  surface: RateLimitSurface
  keyType: "anon" | "authed"
  /** Which counter tripped: the per-key window or the shared global budget. */
  scope: "per-ip" | "global" | "circuit" | "client"
  /** Upstream origin the surface protects (for cost attribution). */
  origin?: string
  requestId?: string
  [key: string]: unknown
}

export function logRateLimitBlock(fields: RateLimitBlockFields): void {
  log.warn("ratelimit_block", { layer: "rate-limit", ...fields })
}
