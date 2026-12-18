/**
 * Structured JSON logger: one JSON object per line with timestamp, level,
 * event, requestId (from x-request-id), layer and any child() context fields.
 * Debug lines are dropped when NODE_ENV=production.
 */

export type LogLevel = "debug" | "info" | "warn" | "error"

export interface LogEntry {
  timestamp: string
  level: LogLevel
  event: string
  requestId?: string
  layer?: string
  [key: string]: unknown
}

const LOG_LEVEL_NUM: Record<LogLevel, number> = {
  debug: 0,
  info: 1,
  warn: 2,
  error: 3,
}

const DEFAULT_MIN_LEVEL: LogLevel =
  process.env.NODE_ENV === "production" ? "info" : "debug"

export class Logger {
  private context: Record<string, unknown>
  private minLevel: LogLevel

  constructor(
    context: Record<string, unknown> = {},
    minLevel: LogLevel = DEFAULT_MIN_LEVEL
  ) {
    this.context = context
    this.minLevel = minLevel
  }

  child(extra: Record<string, unknown>): Logger {
    return new Logger({ ...this.context, ...extra }, this.minLevel)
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
    if (LOG_LEVEL_NUM[level] < LOG_LEVEL_NUM[this.minLevel]) return

    const entry: LogEntry = {
      timestamp: new Date().toISOString(),
      level,
      event,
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

/** Root logger — create child loggers per-request or per-module. */
export const rootLogger = new Logger()

export function generateRequestId(): string {
  if (typeof crypto !== "undefined" && crypto.randomUUID) {
    return crypto.randomUUID()
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}
