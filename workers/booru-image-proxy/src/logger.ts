/**
 * Structured JSON logger for the Worker: one JSON object per line with
 * timestamp, level, event, layer "worker", requestId (from x-request-id) and
 * any context fields. Unlike the app's lib/logger.ts it has no minimum level.
 */

type LogLevel = "debug" | "info" | "warn" | "error"

interface LogEntry {
  timestamp: string
  level: LogLevel
  event: string
  requestId?: string
  layer: string
  [key: string]: unknown
}

class Logger {
  private context: Record<string, unknown>

  constructor(context: Record<string, unknown> = {}) {
    this.context = context
  }

  child(extra: Record<string, unknown>): Logger {
    return new Logger({ ...this.context, ...extra })
  }

  debug(event: string, fields: Record<string, unknown> = {}): void {
    this.log("debug", event, fields)
  }

  info(event: string, fields: Record<string, unknown> = {}): void {
    this.log("info", event, fields)
  }

  warn(event: string, fields: Record<string, unknown> = {}): void {
    this.log("warn", event, fields)
  }

  error(event: string, fields: Record<string, unknown> = {}): void {
    this.log("error", event, fields)
  }

  private log(level: LogLevel, event: string, fields: Record<string, unknown>): void {
    const entry: LogEntry = {
      timestamp: new Date().toISOString(),
      level,
      event,
      layer: "worker",
      ...this.context,
      ...fields,
    }

    const output = JSON.stringify(entry)

    switch (level) {
      case "error":
        console.error(output)
        break
      case "warn":
        console.warn(output)
        break
      default:
        console.log(output)
    }
  }
}

export const logger = new Logger()

// Same `ratelimit_block` schema as the app's lib/observability.ts.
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
  scope: "per-ip" | "global" | "circuit" | "client"
  origin?: string
  [key: string]: unknown
}

/** Emit one structured `ratelimit_block` line for a 429 on a cost-bearing surface. */
export function logRateLimitBlock(
  request: Request,
  fields: RateLimitBlockFields
): void {
  const requestId = request.headers.get("x-request-id") ?? undefined
  logger.child({ component: "rate-limit", requestId }).warn("ratelimit_block", fields)
}
