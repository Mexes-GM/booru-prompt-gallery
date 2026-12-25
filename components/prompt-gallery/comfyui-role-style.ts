import type { RoleKey } from "@/lib/comfyui/role-choices"
import type { MessageKey } from "@/lib/i18n"
import { tCurrent } from "@/lib/i18n/use-i18n"

const ROLE_LABEL: Record<RoleKey, MessageKey> = {
  prompt: "comfy.role.prompt",
  seed: "comfy.role.seed",
  size: "comfy.role.size",
  output: "comfy.role.output",
}

export function roleLabel(role: RoleKey): string {
  return tCurrent(ROLE_LABEL[role])
}

/** Each role also carries its name in text, so color is never the only cue. */
export const ROLE_STYLE: Record<RoleKey, { label: string; swatch: string; chip: string; row: string; hint: string }> = {
  prompt: {
    get label() { return roleLabel("prompt") },
    swatch: "bg-tag-general",
    chip: "bg-tag-general text-tag-general-foreground",
    row: "bg-tag-general-soft border-tag-general-border text-foreground",
    hint: "border-dashed border-tag-general-border",
  },
  seed: {
    get label() { return roleLabel("seed") },
    swatch: "bg-warning",
    chip: "bg-warning text-warning-foreground",
    row: "bg-warning-soft border-warning-border text-foreground",
    hint: "border-dashed border-warning-border",
  },
  size: {
    get label() { return roleLabel("size") },
    swatch: "bg-tag-character",
    chip: "bg-tag-character text-tag-character-foreground",
    row: "bg-tag-character-soft border-tag-character-border text-foreground",
    hint: "border-dashed border-tag-character-border",
  },
  output: {
    get label() { return roleLabel("output") },
    swatch: "bg-tag-copyright",
    chip: "bg-tag-copyright text-tag-copyright-foreground",
    row: "bg-tag-copyright-soft border-tag-copyright-border text-foreground",
    hint: "border-dashed border-tag-copyright-border",
  },
}
