"use client"

import { useEffect } from "react"
import { ToastAction } from "@/components/ui/toast"
import { toast } from "@/hooks/use-toast"
import { subscribeComfySettings, useComfyUISettings } from "@/hooks/use-comfyui-settings"
import { startLiveSync, stopLiveSync } from "@/hooks/use-comfy-live-sync"
import { openComfyPanel } from "@/lib/comfyui/panel-request"
import { loraDisplayName } from "@/lib/comfyui/graph-diff"
import type { AppliedUpdate, LiveSync, SyncEvent } from "@/lib/comfyui/live-sync"
import type { MessageKey, MessageParams } from "@/lib/i18n"
import { useI18n } from "@/lib/i18n/use-i18n"

const ROLE_LABEL: Record<string, MessageKey> = {
  prompt: "comfy.sync.roles.prompt",
  output: "comfy.sync.roles.output",
  seed: "comfy.sync.roles.seed",
  width: "comfy.sync.roles.width",
  height: "comfy.sync.roles.height",
  negative: "comfy.sync.roles.negative",
}

type Translator = (key: MessageKey, params?: MessageParams) => string

function listOf(words: string[], t: Translator): string {
  if (words.length <= 1) return words.join("")
  return t("comfy.sync.listAnd", {
    first: words.slice(0, -1).join(t("common.listJoin")),
    last: words[words.length - 1],
  })
}

/** "radblack 0.6 → 0.9, Model: x" plus what the quick bar still decides. */
function describe(update: AppliedUpdate, t: Translator): string {
  const parts: string[] = []
  parts.push(update.summary.length ? update.summary.join(t("common.listJoin")) : t("comfy.sync.layoutOnly"))
  if (update.conflicts.length) {
    const names = listOf(
      [...new Set(update.conflicts.map((o) => (o.kind === "lora" ? loraDisplayName(o.file) : o.input)))],
      t,
    )
    parts.push(t("comfy.sync.conflict", { names }))
  }
  if (update.droppedOverrides === 1) parts.push(t("comfy.sync.removedOne"))
  else if (update.droppedOverrides > 1) parts.push(t("comfy.sync.removedMany", { count: update.droppedOverrides }))
  return parts.join(t("common.sentenceJoin")) + t("common.sentenceEnd")
}

/** Updates applied while this tab was in the background, told when it comes back (the newest per workflow). */
const heldWhileHidden = new Map<string, SyncEvent & { type: "applied" }>()

function showEvent(sync: LiveSync, event: SyncEvent, t: Translator) {
  if (event.type === "fetch-failed") return // the status chip shows ComfyUI is off
  if (event.type === "save-failed") {
    toast({
      title: t("comfy.sync.saveFailedTitle", { workflow: event.workflow.name }),
      description: t("comfy.sync.saveFailedBody"),
      variant: "destructive",
      duration: 8000,
      action: (
        <ToastAction altText={t("comfy.sync.openSettingsAria")} onClick={() => openComfyPanel("workflow")}>
          {t("comfy.sync.openSettings")}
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
      <ToastAction
        altText={t("comfy.sync.undoAria", { workflow: update.workflow.name })}
        onClick={() => sync.undo(update.workflow.id, update.versionAt!)}
      >
        {t("comfy.sync.undo")}
      </ToastAction>
    ) : null
  const mustFix = update.broken.filter((r) => r === "prompt" || r === "output")
  if (mustFix.length) {
    toast({
      title: t("comfy.sync.changedTitle", { workflow: update.workflow.name }),
      description: t("comfy.sync.missingRequired", {
        roles: listOf(mustFix.map((r) => t(ROLE_LABEL[r])), t),
      }),
      variant: "destructive",
      duration: 12000,
      action: (
        <div className="flex shrink-0 flex-col gap-1.5">
          <ToastAction altText={t("comfy.sync.chooseNodeAria")} onClick={() => openComfyPanel("prompt-role")}>
            {t("comfy.sync.chooseNode")}
          </ToastAction>
          {undo}
        </div>
      ),
    })
    return
  }
  const minor = update.broken.filter((r) => r !== "prompt" && r !== "output")
  toast({
    title: t("comfy.sync.updatedTitle", { workflow: update.workflow.name }),
    description:
      describe(update, t) +
      (minor.length
        ? t("comfy.sync.missingOptional", {
            roles: listOf(minor.map((r) => (ROLE_LABEL[r] ? t(ROLE_LABEL[r]) : r)), t),
          })
        : ""),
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
  const { t } = useI18n()
  const { enabled, url } = useComfyUISettings()

  useEffect(() => {
    if (!enabled) {
      stopLiveSync()
      return
    }
    const sync = startLiveSync(url)
    const offEvent = sync.onEvent((e) => showEvent(sync, e, t))
    const offStore = subscribeComfySettings(() => sync.recompute())
    const onVisible = () => {
      if (document.visibilityState !== "visible") return
      void sync.refresh()
      const held = [...heldWhileHidden.values()]
      heldWhileHidden.clear()
      for (const e of held) showEvent(sync, { ...e, visible: true }, t)
    }

    document.addEventListener("visibilitychange", onVisible)
    return () => {
      offEvent()
      offStore()
      document.removeEventListener("visibilitychange", onVisible)
    }
  }, [enabled, url, t])

  useEffect(() => () => stopLiveSync(), [])

  // Ctrl/⌘ + Shift + Enter sends the last prompt again, with the current quick settings.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Enter" || !e.shiftKey || !(e.ctrlKey || e.metaKey) || e.altKey || e.repeat) return
      e.preventDefault()
      void import("./comfyui-send").then(async ({ canResendLast, resendLast }) => {
        if (!canResendLast()) {
          toast({ title: t("comfy.sync.nothingTitle"), description: t("comfy.sync.nothingBody") })
          return
        }
        const sent = await resendLast()
        if (sent) {
          toast({
            title:
              sent.jobIds.length > 1
                ? t("comfy.sync.sentAgainMany", { count: sent.jobIds.length })
                : t("comfy.sync.sentAgain"),
            duration: 2500,
          })
        }
      })
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [t])

  return null
}
