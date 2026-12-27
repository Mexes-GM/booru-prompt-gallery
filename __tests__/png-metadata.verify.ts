/**
 * The prompt fields read from a PNG's text chunks (lib/png-metadata.ts), with the chunks
 * image generators write: the negative prompt is never taken for the prompt, whatever the
 * order of the chunks or of the nodes in a ComfyUI graph.
 *
 * Run with: npx ts-node --project __tests__/tsconfig.json __tests__/png-metadata.verify.ts
 */
import assert from "node:assert/strict"
import { extractPNGMetadata } from "../lib/png-metadata"

let passed = 0
const check = (name: string, fn: () => void) => {
  try {
    fn()
    passed++
  } catch (err) {
    console.error(`FAIL: ${name}`)
    throw err
  }
}

function chunk(type: string, data: Buffer): Buffer {
  const length = Buffer.alloc(4)
  length.writeUInt32BE(data.length)
  return Buffer.concat([length, Buffer.from(type, "latin1"), data, Buffer.alloc(4)])
}
const tEXt = (keyword: string, text: string) => chunk("tEXt", Buffer.from(`${keyword}\0${text}`, "utf8"))
const iTXt = (keyword: string, text: string, language = "", translated = "") =>
  chunk("iTXt", Buffer.from(`${keyword}\0\0\0${language}\0${translated}\0${text}`, "utf8"))
const read = (...chunks: Buffer[]) =>
  extractPNGMetadata(new Uint8Array(Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", Buffer.alloc(13)),
    ...chunks,
    chunk("IEND", Buffer.alloc(0)),
  ])))

for (const [name, text] of [["tEXt", tEXt], ["iTXt", iTXt]] as const) {
  check(`${name}: negative_prompt before or after prompt`, () => {
    const negative = text("negative_prompt", "blurry")
    const prompt = text("prompt", "1girl, solo")
    assert.deepEqual(read(negative, prompt), { negativePrompt: "blurry", prompt: "1girl, solo" })
    assert.deepEqual(read(prompt, negative), { negativePrompt: "blurry", prompt: "1girl, solo" })
  })

  check(`${name}: a negative prompt alone is not a prompt`, () => {
    assert.deepEqual(read(text("Negative Prompt", "blurry")), { negativePrompt: "blurry" })
  })

  check(`${name}: the other fields, first chunk wins`, () => {
    assert.deepEqual(
      read(text("parameters", "a"), text("parameters", "b"), text("Description", "c"), text("Comment", "d")),
      { parameters: "a", description: "c", comment: "d" },
    )
  })
}

check("iTXt: language and translated keyword stay out of the text", () => {
  assert.equal(read(iTXt("parameters", "1girl, 初音ミク", "ja", "設定")).parameters, "1girl, 初音ミク")
})

const encode = (text: string) => ({ class_type: "CLIPTextEncode", inputs: { text, clip: ["4", 1] } })
const sampler = (positive: string, negative: string) => ({
  class_type: "KSampler",
  inputs: { seed: 1, model: ["4", 0], positive: [positive, 0], negative: [negative, 0], latent_image: ["5", 0] },
})
const latent = { class_type: "EmptyLatentImage", inputs: { width: 832, height: 1216, batch_size: 1 } }

check("ComfyUI: each prompt comes from the sampler input it feeds", () => {
  const graph = { "3": sampler("7", "6"), "5": latent, "6": encode("blurry"), "7": encode("1girl") }
  assert.deepEqual(read(tEXt("prompt", JSON.stringify(graph))), { prompt: "1girl", negativePrompt: "blurry" })
})

check("ComfyUI: a node between the prompt and the sampler", () => {
  const graph = {
    "3": sampler("8", "6"),
    "5": latent,
    "6": encode("blurry"),
    "7": encode("1girl"),
    "8": { class_type: "ConditioningSetTimestepRange", inputs: { start: 0, end: 1, conditioning: ["7", 0] } },
  }
  assert.deepEqual(read(tEXt("prompt", JSON.stringify(graph))), { prompt: "1girl", negativePrompt: "blurry" })
})

check("ComfyUI: a positive that can't be followed never falls back to the negative", () => {
  const graph = {
    "3": sampler("8", "6"),
    "5": latent,
    "6": encode("blurry"),
    "7": encode("1girl"),
    "8": { class_type: "SomeCustomNode", inputs: { source: ["7", 0] } },
  }
  assert.equal(read(tEXt("prompt", JSON.stringify(graph))).prompt, "1girl")
})

check("ComfyUI: an unreadable graph keeps its raw text", () => {
  const broken = '{"3": {"class_type": "KSampler"'
  assert.equal(read(tEXt("prompt", broken)).prompt, broken)
})

console.log(`${passed} passed`)
