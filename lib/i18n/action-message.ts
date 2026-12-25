import type { MessageKey } from "./index"
import { tCurrent } from "./use-i18n"

const EXACT: Record<string, MessageKey> = {
  "You need to be signed in.": "action.signInRequired",
  "Could not export your data. Please try again.": "action.exportFailed",
  "Could not delete your account. Please try again or contact us.": "action.deleteFailed",
  "Invalid data format": "action.invalidData",
  "Those tags aren't classifiable: they're artist, character, series or metadata tags, not descriptions of the image.": "action.unclassifiable",
  "Too many requests. Please try again later.": "action.tooManyRequests",
  "Failed to validate tags": "action.validateTagsFailed",
  "No valid tags found to suggest": "action.noValidTags",
  "Failed to submit suggestions": "action.submitFailed",
  "Failed to undo that suggestion": "action.undoFailed",
  "Suggestion not found": "action.suggestionNotFound",
  "Invalid category": "action.invalidCategory",
  "Unauthorized": "action.notAuthorized",
  "Rate limit exceeded. Please wait a moment before mining again.": "action.autoRateLimited",
  "Tag taxonomy lookup failed; aborting to avoid writing unvalidated tags.": "action.autoLookupFailed",
  "Invalid tag name": "action.invalidTag",
  "Failed to record suggestion": "action.recordFailed",
  "This site needs broader page access before it can be configured. Click Target again and allow access when prompted.": "ext.target.err.broaderAccess",
  "No generation tab found. Open SeaArt/TensorArt and try again.": "ext.target.err.noTab",
  "This page needs permission before it can be configured. Click Target again and allow access when prompted.": "ext.target.err.pagePermission",
  "This page needs permission before it can be configured. Re-run the Prompt step first to grant access.": "ext.target.err.promptPermission",
  "No generation tab found for busy-signal capture.": "ext.target.err.noBusyTab",
  "Target the queue container first before capturing a busy signal.": "ext.target.err.noContainer",
  "Could not read the queue container on the page.": "ext.target.err.captureFailed",
  "Capture the idle snapshot first, then trigger a generation and capture again.": "ext.target.err.noIdleSnapshot",
  "No new classes appeared while busy. Try a container that includes the spinner/progress element, or use the keyword-based signal instead.": "ext.target.err.noNewClasses",
  "No generation tab found to configure concurrency for.": "ext.target.err.noConcurrencyTab",
}

/** Shows a server action's known English message in the current language. */
export function actionMessage(message: unknown, fallback: MessageKey): string {
  if (typeof message !== "string") return tCurrent(fallback)
  const text = message.trim()
  const exact = EXACT[text]
  if (exact) return tCurrent(exact)

  let match = /^Danbooru API failed: (\d+)$/.exec(text)
  if (match) return tCurrent("action.autoApiFailed", { status: match[1] })

  match = /^Invalid category: (.+)$/.exec(text)
  if (match) return tCurrent("action.invalidCategoryValue", { category: match[1] })

  match = /^Invalid subcategory '(.+)' for category '(.+)'$/.exec(text)
  if (match) return tCurrent("action.invalidSubcategory", { subcategory: match[1], category: match[2] })

  match = /^"(.+)" is a (.+) tag, not a description of the image\.$/.exec(text)
  if (match) return tCurrent("action.tagNotDescriptive", { tag: match[1], reason: match[2] })

  return tCurrent(fallback)
}
