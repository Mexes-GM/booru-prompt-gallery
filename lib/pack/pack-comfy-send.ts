/** Send to ComfyUI from a pack: one prompt, and Send all, which queues prompts one after another via sendToComfy. */
import type { PackPrompt } from './pack-generator'

export interface PackSendRequest {
  /** The prompt as Copy copies it, in the pack's format. */
  prompt: string
  /** Row size from the pack's resolution settings, sent as is (not recomputed from a post); only when ComfyUI's match-size option is on. */
  exactWidth?: number
  exactHeight?: number
}

/** The "[WIDTHxHEIGHT] " prefix Copy can add is an Import List line format, so it never goes into `body`; the size goes as the image size instead. */
export function packSendRequest(p: Pick<PackPrompt, 'width' | 'height'>, body: string): PackSendRequest {
  return p.width && p.height ? { prompt: body, exactWidth: p.width, exactHeight: p.height } : { prompt: body }
}

export interface SendAllProgress {
  done: number
  total: number
}

export interface SendAllResult {
  sent: number
  total: number
}

export type SendAllState =
  | { kind: 'idle' }
  | ({ kind: 'sending' } & SendAllProgress)
  | ({ kind: 'ended' } & SendAllResult)

/**
 * Sends `items` one at a time, in order. Stops at the first that doesn't go (ComfyUI unreachable, or the panel
 * opened because the workflow isn't ready), since the rest would fail the same way, or when `stopped()` is true.
 */
export async function sendInOrder<T>(
  items: readonly T[],
  send: (item: T, index: number) => Promise<boolean>,
  onProgress?: (progress: SendAllProgress) => void,
  stopped?: () => boolean
): Promise<SendAllResult> {
  const total = items.length
  let sent = 0
  onProgress?.({ done: 0, total })
  for (let i = 0; i < total; i++) {
    if (stopped?.()) break
    let ok = false
    try {
      ok = await send(items[i], i)
    } catch {
      ok = false
    }
    if (!ok) break
    sent++
    onProgress?.({ done: sent, total })
  }
  return { sent, total }
}
