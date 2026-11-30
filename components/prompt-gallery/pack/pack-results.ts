"use client"

// What both pack builders' prompt lists share: the text a prompt copies and sends, and the size option.
import { useCallback, useState } from "react"
import { toast } from "@/hooks/use-toast"
import type { PackSendRow } from "@/hooks/use-pack-comfy-send"
import { packSendRequest } from "@/lib/pack/pack-comfy-send"
import type { PackPrompt } from "@/lib/pack/pack-generator"
import type { NaturalPromptSource } from "@/lib/prompt/natural-format"
import { convertPromptOnce } from "@/lib/prompt/natural-prompt-loader"
import type { PromptFormat } from "@/lib/prompt/prompt-format"
import { userPreferences } from "@/lib/storage"
import { BUILDER_TEXT } from "./pack-text"

export interface PromptBody {
  text: string
  /** The converter couldn't load: the text is the tags. */
  failed: boolean
}

export const warnTagsCopied = () => toast({ description: BUILDER_TEXT.convertFailed, variant: "destructive", duration: 3000 })
export const warnTagsSent = () => toast({ description: BUILDER_TEXT.convertFailedSend, variant: "destructive", duration: 3000 })

/** A prompt in the chosen format: the text its row shows, or one conversion. */
export function usePromptBody(
  format: PromptFormat,
  fullDetail: boolean,
  naturalSourceOf: (prompt: PackPrompt) => NaturalPromptSource,
  overrides: Record<string, string>,
) {
  return useCallback(async (p: PackPrompt, shown?: string): Promise<PromptBody> => {
    if (format === "tags") return { text: p.prompt, failed: false }
    if (shown) return { text: shown, failed: false }
    try {
      return { text: (await convertPromptOnce(format, naturalSourceOf(p), overrides, fullDetail)).text, failed: false }
    } catch {
      return { text: p.prompt, failed: true }
    }
  }, [format, fullDetail, naturalSourceOf, overrides])
}

/** "Add size as [WIDTHxHEIGHT]" on copied prompts, the form the extension's Import List reads. */
export function usePackAddResolution(): [boolean, (next: boolean) => void] {
  const [on, setOn] = useState(() => {
    try {
      return userPreferences.getPackAddResolution()
    } catch {
      return false
    }
  })
  const change = useCallback((next: boolean) => {
    setOn(next)
    try {
      userPreferences.setPackAddResolution(next)
    } catch {
      // Storage unavailable: the choice lasts this session.
    }
  }, [])
  return [on, change]
}

/** A row sends what its Copy copies, without the size prefix: the size goes as the image size. */
export function packSendRow(key: number, p: PackPrompt, body: () => Promise<PromptBody>, warn: () => void, copyInstead: () => void): PackSendRow {
  return {
    key,
    forPrompt: p.prompt,
    build: async () => {
      const b = await body()
      if (b.failed) warn()
      return packSendRequest(p, b.text)
    },
    onCopyInstead: copyInstead,
  }
}

/** `fn`, called the first time only: one warning for a whole pack. */
export function once(fn: () => void): () => void {
  let called = false
  return () => {
    if (!called) fn()
    called = true
  }
}
