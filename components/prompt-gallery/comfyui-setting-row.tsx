"use client"

import { useId, useState } from "react"
import { Button } from "@/components/ui/button"
import { Switch } from "@/components/ui/switch"
import { useComfyUISettings } from "@/hooks/use-comfyui-settings"
import type { MessageKey, MessageParams } from "@/lib/i18n"
import { useI18n } from "@/lib/i18n/use-i18n"
import { needsSetup } from "@/lib/comfyui/setup-steps"
import { shortStatusLine, useComfyStatus, type StatusTone } from "@/lib/comfyui/status"
import type { Diagnosis } from "@/lib/comfyui/types"
import { cn } from "@/lib/utils"
import { ComfyUIDialog, preloadComfyDialogs } from "./comfyui-panel-host"
import { ComfyStatusDot } from "./comfyui-status"

function rowStatus(
  enabled: boolean,
  canTurnOn: boolean,
  workflowName: string | null,
  diagnosis: Diagnosis | null,
  checking: boolean,
  t: (key: MessageKey, params?: MessageParams) => string,
): { tone: StatusTone | null; hint: string } {
  if (!enabled) {
    return {
      tone: null,
      hint: canTurnOn ? t("comfy.setting.offHint") : t("comfy.setting.setupFirst"),
    }
  }
  if (!workflowName) return { tone: "problem", hint: t("comfy.setting.chooseWorkflowHint") }
  const line = shortStatusLine(diagnosis)
  const tone = checking && !diagnosis ? "checking" : line.tone
  if (line.tone === "ok") return { tone, hint: t("comfy.setting.connected", { workflow: workflowName }) }
  if (line.tone === "checking") return { tone, hint: t("comfy.setting.checking", { workflow: workflowName }) }
  return { tone, hint: line.text }
}

/** The switch stays off until a workflow is saved, since Send has nothing to send with before that. */
export function ComfyUISettingRow() {
  const { t } = useI18n()
  const { enabled, url, activeWorkflow, workflows, setupDone, setEnabled } = useComfyUISettings()
  const { diagnosis, checking } = useComfyStatus(url, enabled)
  const [open, setOpen] = useState(false)
  const [mounted, setMounted] = useState(false)
  const id = useId()

  const canTurnOn = workflows.length > 0
  // Until a test has passed once, the button and the switch open the setup guide.
  const setUp = !enabled && needsSetup({ workflows, setupDone })
  const openDialog = () => {
    setMounted(true)
    setOpen(true)
  }

  const { tone, hint } = rowStatus(enabled, canTurnOn, activeWorkflow?.name ?? null, diagnosis, checking, t)

  return (
    <div
      className={cn(
        "flex min-h-[56px] items-center justify-between gap-3 py-2 transition-colors duration-200",
        enabled
          ? cn(
              "-mx-2 my-1 rounded-lg border px-2 sm:-mx-3 sm:px-3",
              tone === "problem" ? "border-warning-border bg-warning-soft" : "border-primary/25 bg-primary/[0.07]",
            )
          : "border-t border-border/50",
      )}
    >
      <div className="flex min-w-0 flex-col gap-0.5">
        <label htmlFor={`${id}-switch`} className={cn("text-sm text-foreground", canTurnOn || enabled ? "cursor-pointer" : "cursor-default", enabled && "font-medium")}>
          {t("comfy.setting.label")}
        </label>
        <span
          id={`${id}-hint`}
          role={enabled ? "status" : undefined}
          aria-live={enabled ? "polite" : undefined}
          className={cn("flex min-w-0 items-center gap-1.5 text-xs", enabled ? "text-foreground/80" : "text-muted-foreground")}
        >
          {tone && <ComfyStatusDot tone={tone} />}
          <span className="line-clamp-2 text-pretty" title={hint}>{hint}</span>
        </span>
      </div>
      <div className="flex shrink-0 items-center gap-3">
        <Button
          type="button"
          variant={setUp ? "default" : "outline"}
          size="sm"
          onPointerEnter={preloadComfyDialogs}
          onFocus={preloadComfyDialogs}
          onClick={openDialog}
          aria-haspopup="dialog"
          aria-label={setUp ? t("comfy.setting.setupAria") : t("comfy.setting.editAria")}
          className={cn(
            "relative h-8 px-2.5 text-xs pointer-coarse:after:absolute pointer-coarse:after:inset-x-0 pointer-coarse:after:-inset-y-1.5",
            enabled && "bg-background",
          )}
        >
          {setUp ? t("comfy.setting.setup") : t("comfy.setting.edit")}
        </Button>
        <Switch
          id={`${id}-switch`}
          checked={enabled}
          disabled={!enabled && !canTurnOn}
          onCheckedChange={(v) => {
            if (v && setUp) openDialog()
            else setEnabled(v)
          }}
          aria-describedby={`${id}-hint`}
          className="shrink-0"
        />
      </div>
      {mounted && <ComfyUIDialog open={open} onOpenChange={setOpen} />}
    </div>
  )
}
