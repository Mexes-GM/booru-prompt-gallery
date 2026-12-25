"use client"

// Error toasts with a "Report" action that opens the FeedbackDialog pre-filled. It never
// submits by itself: /api/feedback allows 3 requests/hour per IP, and auto-reports would
// use up the quota for a report the user actually wants to write.
import { toast as rawToast } from "@/hooks/use-toast"
import { ToastAction } from "@/components/ui/toast"
import { openPrefilledFeedback } from "@/components/feedback-prefill-context"
import { safeTrack } from "@/lib/analytics"
import { tCurrent } from "@/lib/i18n/use-i18n"

// The base ToastAction's transparent outline is barely visible on a solid red toast.
const REPORT_ACTION_CLASSNAME =
  "border-transparent bg-destructive-foreground text-destructive font-semibold hover:bg-destructive-foreground/90 hover:text-destructive focus:ring-destructive-foreground focus:ring-offset-destructive"

interface ToastErrorOptions {
  title: string
  description: string
  /** Stable id of the call site ("download_image", "toggle_favorite"), for the report. */
  errorSource: string
  /** Extra context (provider, postId, raw error) merged into the report metadata. */
  context?: Record<string, unknown>
  /** false hides the "Report" action. Defaults to true. */
  reportable?: boolean
}

/** Use this instead of `toast({ variant: "destructive" })` for any user-facing error. */
export function toastError(options: ToastErrorOptions): void {
  const { title, description, errorSource, context, reportable = true } = options

  // The denominator of the report rate (against `feedback_submitted`).
  safeTrack('error_shown', { error_source: errorSource, ...context })

  const handleReportClick = () => {
    safeTrack('error_report_clicked', { error_source: errorSource, ...context })
    openPrefilledFeedback({
      type: "bug",
      content: buildReportContent({ title, description, errorSource, context }),
      metadata: {
        error_source: errorSource,
        raw_description: description,
        ...context,
      },
    })
  }

  rawToast({
    title,
    description,
    variant: "destructive",
    action: reportable ? (
      <ToastAction altText={tCurrent('toastError.reportAria')} onClick={handleReportClick} className={REPORT_ACTION_CLASSNAME}>
        {tCurrent('toastError.report')}
      </ToastAction>
    ) : undefined,
  })
}

function buildReportContent(opts: {
  title: string
  description: string
  errorSource: string
  context?: Record<string, unknown>
}): string {
  const { title, description, errorSource, context } = opts
  const lines = [`[Auto-reported] ${title}: ${description}`, "", `Source: ${errorSource}`]

  if (context) {
    for (const [key, value] of Object.entries(context)) {
      if (value === undefined || value === null || value === "") continue
      lines.push(`${key}: ${String(value)}`)
    }
  }

  lines.push("", "(Feel free to add more details about what you were doing.)")
  return lines.join("\n")
}
