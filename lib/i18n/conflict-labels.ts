import { tCurrent } from "./use-i18n"

/**
 * Translates a conflict reason when the full sentence is shown.
 * Plain tag names returned by `pinnedConflicts` pass through unchanged.
 */
export function conflictReasonLabel(reason: string): string {
  const text = reason.trim()
  if (text === "Needs more than one person") return tCurrent("conflict.needsCompany")

  let match = /^Conflicts with '(.+)'$/.exec(text)
  if (match) return tCurrent("conflict.with", { tag: match[1] })

  match = /^Out of frame in a '(.+)' shot$/.exec(text)
  if (match) return tCurrent("conflict.outOfFrame", { shot: match[1] })

  match = /^Close shot \('(.+)'\): legs aren't in frame$/.exec(text)
  if (match) return tCurrent("conflict.closeShot", { shot: match[1] })

  return reason
}
