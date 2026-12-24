"use client"

import { toast } from "@/hooks/use-toast"
import { toastError } from "@/lib/toast-error"
import { tCurrent } from "@/lib/i18n/use-i18n"

/** "Copied", with a short line only when it says what was copied. */
export function toastCopied(description?: string): void {
  toast({ title: tCurrent('copyToast.copiedTitle'), description })
}

/** The one message for a copy the browser refused. `errorSource` tells reports apart. */
export function toastCopyFailed(errorSource: string, context?: Record<string, unknown>): void {
  toastError({
    title: tCurrent('copyToast.failedTitle'),
    description: tCurrent('copyToast.failedBody'),
    errorSource,
    context,
  })
}
