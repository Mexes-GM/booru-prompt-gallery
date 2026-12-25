/** The short lines Send buttons show for a job, shared by cards and footers. */
import { getLocaleSnapshot, tCurrent } from "@/lib/i18n/use-i18n"
import type { ComfyJob } from "./session"
import type { ApiWorkflow } from "./types"
import { nodeTitle } from "./role-choices"

const SUFFIX: Record<string, string> = { one: "st", two: "nd", few: "rd", other: "th" }
const ENGLISH_ORDINALS = new Intl.PluralRules("en", { type: "ordinal" })

function ordinal(n: number, locale = getLocaleSnapshot()): string {
  if (locale !== "en") return String(n)
  return `${n}${SUFFIX[ENGLISH_ORDINALS.select(n)] ?? "th"}`
}

/** "Next in queue", "2nd in queue", or "In queue" before ComfyUI says. */
export function queueLabel(job: ComfyJob): string {
  if (job.queuePosition === undefined) return tCurrent("comfy.job.inQueue")
  return job.queuePosition === 0
    ? tCurrent("comfy.job.nextInQueue")
    : tCurrent("comfy.job.queuePosition", { position: ordinal(job.queuePosition + 1) })
}

/** "Step 14 of 28", or "Generating" while ComfyUI runs a node without steps. */
export function stepLabel(job: ComfyJob): string {
  return job.totalSteps
    ? tCurrent("comfy.job.step", {
        step: Math.min(job.step ?? 0, job.totalSteps),
        total: job.totalSteps,
      })
    : tCurrent("comfy.job.generating")
}

/** 0 to 1, or null when there are no steps to count. */
export function stepProgress(job: ComfyJob): number | null {
  return job.status === "running" && job.totalSteps ? Math.min(1, (job.step ?? 0) / job.totalSteps) : null
}

/** The error with the failing node's title in front, when ComfyUI named it. */
export function errorLine(job: ComfyJob, api: ApiWorkflow | null): string {
  const message = (job.error?.message ?? "").trim() || tCurrent("comfy.job.generationFailed")
  const node = job.error?.node && api?.[job.error.node] ? nodeTitle(api, job.error.node) : null
  return node ? `${node}: ${message}` : message
}

/** What a screen reader hears when the job changes state (not on every step). */
export function announcement(job: ComfyJob): string {
  switch (job.status) {
    case "queued":
      return tCurrent("comfy.job.announceQueued")
    case "running":
      return tCurrent("comfy.job.announceRunning")
    case "done":
      return tCurrent("comfy.job.announceDone")
    case "error":
      return tCurrent("comfy.job.announceError")
    case "cancelled":
      return tCurrent("comfy.job.announceCancelled")
  }
}
