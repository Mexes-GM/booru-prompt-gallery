"use client"

import { useEffect } from "react"
import { ToastAction } from "@/components/ui/toast"
import { toast } from "@/hooks/use-toast"
import { subscribeComfySettings, useComfyUISettings } from "@/hooks/use-comfyui-settings"
import { startLiveSync, stopLiveSync } from "@/hooks/use-comfy-live-sync"
import { openComfyPanel } from "@/lib/comfyui/panel-request"
import { loraDisplayName } from "@/lib/comfyui/graph-diff"
import type { AppliedUpdate, LiveSync, SyncEvent } from "@/lib/comfyui/live-sync"

const ROLE_LABEL: Record<string, string> = {
  prompt: "prompt",
  output: "image output",
  seed: "seed",
  width: "width",
  height: "height",
  negative: "negative prompt",
}

function listOf(words: string[]): string {
  if (words.length <= 1) return words.join("")
  return `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`
}

/** "radblack 0.6 → 0.9, Model: x" plus what the quick bar still decides. */
function describe(update: AppliedUpdate): string {
  const parts: string[] = []
  parts.push(update.summary.length ? update.summary.join(", ") : "Layout changes only")
  if (update.conflicts.length) {
    const names = listOf([...new Set(update.conflicts.map((o) => (o.kind === "lora" ? loraDisplayName(o.file) : o.input)))])
    parts.push(`Your quick-setting value for ${names} still applies`)
  }
  if (update.droppedOverrides === 1) parts.push("One quick setting was removed because its node is gone")
  else if (update.droppedOverrides > 1) parts.push(`${update.droppedOverrides} quick settings were removed because their nodes are gone`)
  return `${parts.join(". ")}.`
}

/** Updates applied while this tab was in the background, told when it comes back (the newest per workflow). */
const heldWhileHidden = new Map<string, SyncEvent & { type: "applied" }>()

function showEvent(sync: LiveSync, event: SyncEvent) {
  if (event.type === "fetch-failed") return // the status chip shows ComfyUI is off
  if (event.type === "save-failed") {
    toast({
      title: `Couldn't update “${event.workflow.name}”`,
      description: "Browser storage is full. Remove a workflow you don't use, then update again.",
      variant: "destructive",
      duration: 8000,
      action: (
        <ToastAction altText="Open the ComfyUI settings" onClick={() => openComfyPanel("workflow")}>
          Open settings
        </ToastAction>
      ),
    })
    return
  }
  if (!event.visible) {
    heldWhileHidden.set(event.update.workflow.id, event)
    return
  }
  const { update } = event
  const undo =
    update.versionAt !== null ? (
      <ToastAction altText={`Undo the update of ${update.workflow.name}`} onClick={() => sync.undo(update.workflow.id, update.versionAt!)}>
        Undo
      </ToastAction>
    ) : null
  const mustFix = update.broken.filter((r) => r === "prompt" || r === "output")
  if (mustFix.length) {
    toast({
      title: `“${update.workflow.name}” changed in ComfyUI`,
      description: `The ${listOf(mustFix.map((r) => ROLE_LABEL[r]))} node is gone. Choose it again before sending.`,
      variant: "destructive",
      duration: 12000,
      action: (
        <div className="flex shrink-0 flex-col gap-1.5">
          <ToastAction altText="Choose the node again in the graph" onClick={() => openComfyPanel("prompt-role")}>
            Choose node
          </ToastAction>
          {undo}
        </div>
      ),
    })
    return
  }
  const minor = update.broken.filter((r) => r !== "prompt" && r !== "output")
  toast({
    title: `Updated from ComfyUI: ${update.workflow.name}`,
    description:
      describe(update) + (minor.length ? ` The ${listOf(minor.map((r) => ROLE_LABEL[r] ?? r))} input is gone; it's left as set in ComfyUI.` : ""),
    duration: 6000,
    action: undo ?? undefined,
  })
}

/**
 * Runs the live sync while Send to ComfyUI is on: listens for saves in
 * ComfyUI, checks again when the tab comes back, and tells the user what
 * changed. Mounted once, next to the panel host.
 */
export function ComfyLiveSyncHost() {
  const { enabled, url } = useComfyUISettings()

  useEffect(() => {
    if (!enabled) {
      stopLiveSync()
      return
    }
    const sync = startLiveSync(url)
    const offEvent = sync.onEvent((e) => showEvent(sync, e))
    const offStore = subscribeComfySettings(() => sync.recompute())
    const onVisible = () => {
      if (document.visibilityState !== "visible") return
      void sync.refresh()
      const held = [...heldWhileHidden.values()]
      heldWhileHidden.clear()
      for (const e of held) showEvent(sync, { ...e, visible: true })
    }

    document.addEventListener("visibilitychange", onVisible)
    return () => {
      offEvent()
      offStore()
      document.removeEventListener("visibilitychange", onVisible)
    }
  }, [enabled, url])

  useEffect(() => () => stopLiveSync(), [])

  // Ctrl/⌘ + Shift + Enter sends the last prompt again, with the current quick settings.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Enter" || !e.shiftKey || !(e.ctrlKey || e.metaKey) || e.altKey || e.repeat) return
      e.preventDefault()
      void import("./comfyui-send").then(async ({ canResendLast, resendLast }) => {
        if (!canResendLast()) {
          toast({ title: "Nothing to send again yet", description: "Send a prompt to ComfyUI first." })
          return
        }
        const sent = await resendLast()
        if (sent) toast({ title: sent.jobIds.length > 1 ? `Sent again, ${sent.jobIds.length} images` : "Sent again", duration: 2500 })
      })
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [])

  return null
}
