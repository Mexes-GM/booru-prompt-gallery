"use client"

// Loaded on the first Send, so pages that never send skip the ComfyUI client.
import { ToastAction } from "@/components/ui/toast"
import { toast } from "@/hooks/use-toast"
import { getComfyUISettings } from "@/hooks/use-comfyui-settings"
import { BRIDGE_INSTALL_STEP, BRIDGE_NAME } from "@/lib/comfyui/bridge"
import { openComfyPanel } from "@/lib/comfyui/panel-request"
import { negativeRoleOf, randomSeed } from "@/lib/comfyui/roles"
import { getComfySession } from "@/lib/comfyui/session"
import { getComfyStatus, refreshComfyStatus } from "@/lib/comfyui/status"
import { ComfyError, type ApiWorkflow, type Diagnosis } from "@/lib/comfyui/types"
import { chooseSendSize, type SendSizePrefs } from "@/lib/comfyui/send-size"
import { clampMaxLongSide } from "@/lib/extension/generation-resolution"
import { getComfyOverrides, userPreferences } from "@/lib/storage"
import { MAX_VARIATIONS } from "@/lib/comfyui/controls"

interface ComfySendRequest {
  /** Exactly the text Copy would copy. */
  prompt: string
  sourceWidth?: number
  sourceHeight?: number
  /** A final size (as Pack shows it): sent as is, still only when matching the size is on and the workflow has size roles. */
  exactWidth?: number
  exactHeight?: number
  /** The job shown where this was sent from; this one takes its place there, not in ComfyUI's queue. */
  previousJobId?: string | null
  onCopyInstead?: () => void
}

export interface ComfySent {
  jobId: string
  api: ApiWorkflow
  /** Every job queued by this send: more than one with variations. */
  jobIds: string[]
}

let lastRequest: ComfySendRequest | null = null

/** Whether a prompt was sent on this page, so it can be sent again. */
export function canResendLast(): boolean {
  return lastRequest !== null
}

/** Sends the last prompt again, with the workflow and quick-bar values as they are now. */
export function resendLast(): Promise<ComfySent | null> {
  if (!lastRequest) return Promise.resolve(null)
  return sendToComfy({ ...lastRequest, previousJobId: null })
}

function reasonFor(d: Diagnosis): string {
  switch (d.state) {
    case "unsupported-browser":
      return "This browser can't reach ComfyUI on your computer."
    case "invalid-url":
      return "The ComfyUI address isn't a local one."
    case "local-network-denied":
      return "Your browser blocks this site from your local network."
    case "unreachable":
      return "ComfyUI isn't answering. Check that it's running."
    case "bridge-missing":
      return `ComfyUI blocks this site. ${BRIDGE_INSTALL_STEP}`
    case "bridge-outdated":
    case "bridge-inactive":
      return `${BRIDGE_NAME} needs an update.`
    case "ok":
      return "ComfyUI didn't take the prompt. Try again."
  }
}

function showFailure(description: string, onCopyInstead?: () => void) {
  toast({
    title: "Couldn't send to ComfyUI",
    description,
    variant: "destructive",
    duration: 8000,
    action: (
      <div className="flex shrink-0 flex-col gap-1.5">
        <ToastAction altText="Open the ComfyUI settings" onClick={() => openComfyPanel()}>
          Open settings
        </ToastAction>
        {onCopyInstead && (
          <ToastAction altText="Copy the prompt instead" onClick={onCopyInstead}>
            Copy prompt
          </ToastAction>
        )}
      </div>
    ),
  })
}

function sizePrefs(): SendSizePrefs {
  let prefs: SendSizePrefs = { maxLongSide: 1536, strictCap: false, snapToBucket: false }
  try {
    prefs = {
      maxLongSide: clampMaxLongSide(userPreferences.getMatchResolutionMaxLongSide()),
      strictCap: userPreferences.getMatchResolutionStrictCap(),
      snapToBucket: userPreferences.getMatchResolutionSnapToBucket(),
    }
  } catch {
    // Defaults above.
  }
  return prefs
}

/** Null when nothing was sent: the panel opened (workflow not ready) or a toast says why. */
export async function sendToComfy(req: ComfySendRequest): Promise<ComfySent | null> {
  const { url, activeWorkflow: workflow, options } = getComfyUISettings()
  if (!workflow) {
    openComfyPanel("workflow")
    return null
  }
  if (!workflow.roles.prompt) {
    openComfyPanel("prompt-role")
    return null
  }

  const roles = workflow.roles.negative === undefined ? { ...workflow.roles, negative: negativeRoleOf(workflow) } : workflow.roles
  const size = chooseSendSize(req, options.matchPostResolution, roles, sizePrefs())
  const session = getComfySession(url)
  const overrides = getComfyOverrides(workflow.id).current
  lastRequest = { ...req, previousJobId: null }

  // A fixed seed from the quick bar wins over "random seed"; variations count up from the first seed.
  const firstSeed = !roles.seed ? undefined : overrides.seed ?? (options.randomSeed ? randomSeed() : undefined)
  const count = roles.seed ? Math.min(Math.max(overrides.variations ?? 1, 1), MAX_VARIATIONS) : 1
  const seedFor = (i: number) => {
    if (i === 0) return firstSeed
    const own = roles.seed ? Number(workflow.api[roles.seed.nodeId]?.inputs[roles.seed.input]) : NaN
    const base = firstSeed ?? (Number.isSafeInteger(own) ? own : randomSeed())
    return (base + i) % 2 ** 53
  }

  try {
    // One after another on purpose: variations reach ComfyUI's queue in seed order,
    // and the first failure stops the rest.
    const sendFrom = async (i: number): Promise<string[]> => {
      if (i >= count) return []
      const id = await session.send({
        api: workflow.api,
        roles,
        prompt: req.prompt,
        seed: seedFor(i),
        width: size.width,
        height: size.height,
        negative: overrides.negative,
        overrides,
        preview: options.livePreview,
      })
      return [id, ...(await sendFrom(i + 1))]
    }
    const jobIds = await sendFrom(0)
    const jobId = jobIds[0]
    // Sending again adds to ComfyUI's queue: the earlier job still runs there, only no longer shown here.
    if (req.previousJobId && req.previousJobId !== jobId) session.forget(req.previousJobId)
    // A send that went through proves the connection; refresh a status that says otherwise.
    const known = getComfyStatus()
    if (known.url !== url || known.diagnosis?.state !== "ok") void refreshComfyStatus(url)
    return { jobId, api: workflow.api, jobIds }
  } catch (error) {
    if (!(error instanceof ComfyError)) {
      // applyRoles refuses roles that no longer point at a typed input.
      showFailure("The workflow's roles no longer match it. Check them in the ComfyUI settings.")
      return null
    }
    const diagnosis = await refreshComfyStatus(url)
    showFailure(reasonFor(diagnosis), req.onCopyInstead)
    return null
  }
}
