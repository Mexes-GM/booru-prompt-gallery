import type { MessageKey } from "@/lib/i18n"
import { describeSearchError } from "./search-error-reason"

/**
 * User-facing toast description for a failed search. The raw technical details
 * stay in telemetry (`describeSearchError` is still attached to the report).
 */
export function searchErrorBodyKey(error: unknown): MessageKey {
  const { reason, status } = describeSearchError(error)
  if (reason === "circuit_open") return "errors.saturatedBody"
  if (reason === "rate_limited") return "errors.rateLimitedBody"
  if (reason === "timeout") return "errors.timeoutBody"
  if (reason === "invalid_response") return "errors.invalidResponseBody"
  if (reason === "network") return "errors.networkBody"
  if (reason === "http_401" || status === 401) return "errors.authRequiredBody"
  if (reason === "http_403" || status === 403) return "errors.forbiddenBody"
  if (reason === "http_429") return "errors.rateLimitedBody"
  if (status !== undefined && status >= 500) return "errors.serverBody"
  return "errors.unknownBody"
}
