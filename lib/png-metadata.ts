import { detectRoles } from '@/lib/comfyui/roles'
import type { ApiWorkflow, InputRef } from '@/lib/comfyui/types'

function readUInt32BE(buffer: Uint8Array, offset: number): number {
  return (
    ((buffer[offset] << 24) |
      (buffer[offset + 1] << 16) |
      (buffer[offset + 2] << 8) |
      buffer[offset + 3]) >>>
    0
  )
}

/** The prompts of a ComfyUI API graph, told apart by the sampler inputs they feed. */
function comfyPrompts(json: string): { prompt?: string; negative?: string } {
  const api = JSON.parse(json) as ApiWorkflow
  const { roles } = detectRoles(api)
  const textAt = (ref: InputRef | null | undefined): string | undefined => {
    const value = ref ? api[ref.nodeId]?.inputs[ref.input] : undefined
    return typeof value === 'string' && value ? value : undefined
  }

  const negative = textAt(roles.negative)
  let prompt = textAt(roles.prompt)
  if (!prompt) {
    // A sampler the detection can't follow: the first text node that isn't the negative one.
    for (const [id, node] of Object.entries(api)) {
      if (id === roles.negative?.nodeId || !node.class_type?.startsWith('CLIPTextEncode')) continue
      prompt = textAt({ nodeId: id, input: 'text' })
      if (prompt) break
    }
  }
  return { prompt, negative }
}

/** Files one text chunk under the field its keyword names; the first chunk for a field wins. */
function storeText(metadata: Record<string, string>, keyword: string, text: string): void {
  const key = keyword.toLowerCase()

  if (key === 'generation_data') {
    try {
      const data = JSON.parse(text)
      if (data.prompt) metadata.prompt = data.prompt
      if (data.negativePrompt) metadata.negativePrompt = data.negativePrompt
      metadata.generation_data = text
    } catch { /* not JSON: nothing to read */ }
    return
  }

  if (key === 'prompt' && text.startsWith('{') && text.includes('"class_type"')) {
    let found: ReturnType<typeof comfyPrompts> = {}
    try {
      found = comfyPrompts(text)
    } catch { /* unreadable graph: keep its raw text below */ }
    metadata.prompt ||= found.prompt ?? text
    if (found.negative) metadata.negativePrompt ||= found.negative
    return
  }

  // "negative" goes first: `negative_prompt` also contains "prompt".
  if (key.includes('negative')) metadata.negativePrompt ||= text
  else if (key.includes('prompt')) metadata.prompt ||= text
  else if (key.includes('parameter')) metadata.parameters ||= text
  else if (key.includes('description')) metadata.description ||= text
  else if (key.includes('comment')) metadata.comment ||= text
}

/** Reads the prompt fields from a PNG's uncompressed text chunks (tEXt, iTXt). */
export function extractPNGMetadata(uint8Array: Uint8Array): Record<string, string> {
  const metadata: Record<string, string> = {}
  const textDecoder = new TextDecoder('utf-8')
  const latin1Decoder = new TextDecoder('iso-8859-1')

  let offset = 8
  while (offset < uint8Array.length) {
    const length = readUInt32BE(uint8Array, offset)
    const chunkType = latin1Decoder.decode(uint8Array.subarray(offset + 4, offset + 8))
    const data = uint8Array.subarray(offset + 8, offset + 8 + length)
    const keywordEnd = chunkType === 'tEXt' || chunkType === 'iTXt' ? data.indexOf(0) : -1

    if (keywordEnd > 0) {
      const keyword = latin1Decoder.decode(data.subarray(0, keywordEnd))
      if (chunkType === 'tEXt') {
        storeText(metadata, keyword, textDecoder.decode(data.subarray(keywordEnd + 1)))
      } else if (data[keywordEnd + 1] === 0) {
        // iTXt: keyword, compression flag and method, language, translated keyword, text.
        const languageEnd = data.indexOf(0, keywordEnd + 3)
        const translatedEnd = languageEnd < 0 ? -1 : data.indexOf(0, languageEnd + 1)
        if (translatedEnd > 0) storeText(metadata, keyword, textDecoder.decode(data.subarray(translatedEnd + 1)))
      }
    }

    offset += length + 12
  }

  return metadata
}
