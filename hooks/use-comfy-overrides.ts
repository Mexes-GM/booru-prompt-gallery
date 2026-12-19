import { useCallback, useSyncExternalStore } from "react"
import { subscribeComfySettings } from "@/hooks/use-comfyui-settings"
import { getComfyOverrides, MAX_COMFYUI_PRESETS, setComfyOverrides, type ComfyWorkflowOverrides } from "@/lib/storage"
import type { OverrideSet } from "@/lib/comfyui/controls"

const NONE: ComfyWorkflowOverrides = { current: { values: [] }, presets: [] }
const getServer = () => NONE

/** A workflow's quick-bar values and presets, shared with other tabs. Every setter returns false when nothing was stored. */
export function useComfyOverrides(workflowId: string | null | undefined) {
  const getSnapshot = useCallback(() => (workflowId ? getComfyOverrides(workflowId) : NONE), [workflowId])
  const entry = useSyncExternalStore(subscribeComfySettings, getSnapshot, getServer)

  const write = useCallback(
    (change: (e: ComfyWorkflowOverrides) => ComfyWorkflowOverrides) => {
      if (!workflowId) return false
      return setComfyOverrides(workflowId, change(getComfyOverrides(workflowId)))
    },
    [workflowId],
  )

  return {
    entry,
    setCurrent: useCallback((set: OverrideSet) => write((e) => ({ ...e, current: set })), [write]),
    savePreset: useCallback(
      (name: string) =>
        write((e) => {
          const trimmed = name.trim().slice(0, 40)
          const others = e.presets.filter((p) => p.name !== trimmed)
          return { ...e, presets: [...others, { name: trimmed, set: e.current }].slice(-MAX_COMFYUI_PRESETS) }
        }),
      [write],
    ),
    applyPreset: useCallback(
      (name: string) =>
        write((e) => {
          const preset = e.presets.find((p) => p.name === name)
          return preset ? { ...e, current: preset.set } : e
        }),
      [write],
    ),
    deletePreset: useCallback((name: string) => write((e) => ({ ...e, presets: e.presets.filter((p) => p.name !== name) })), [write]),
  }
}

