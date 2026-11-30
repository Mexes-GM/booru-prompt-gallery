import { Env } from '../types'
import { isAllowedImageHost } from '../lib/constants'
import { jsonResponse, errorResponse } from '../utils'
import { Redis } from '@upstash/redis/cloudflare'
import { Ratelimit } from '@upstash/ratelimit'
import { verifyTurnstile } from '../lib/turnstile'
import { AI_CONVERT_LIMITS, type WindowLimit } from '../lib/limits'

const SYSTEM_PROMPT = `You are an expert prompt engineer for Anima, a text-to-image model focused on anime/illustration style. Convert booru tags into a descriptive natural language paragraph.

STRUCTURE: character identity → appearance → clothing/outfit → pose/action → setting → lighting/style.

RULES:
- Replace underscores with spaces (except score_7, score_9).
- Capitalize character/series/artist names properly.
- Natural prose for poses, expressions, spatial relationships. Tags for identity, body, hair, eyes, outfit, background.
- Outfit detail should be dense with redundancy.
- Only describe what the tags say.

OUTPUT LENGTH:
- Write exactly as much as the tags describe — many tags → longer paragraph, few tags → shorter.
- Target 2–6 sentences. Never pad with filler or truncate mid-description.
- One flowing paragraph. No bullet points, markdown, or analysis.

FORBIDDEN (violating any of these ruins the output):
1. MULTI-CHARACTER: The word "both" is FORBIDDEN. Never use "both" or "their" to group characters. Describe each character fully and sequentially, without merging. "Reisalin has X and wears Y. Yumia has Z and wears W." Only shared element allowed: the background.
2. NO personality words: "confident", "playful", "shy", "carefree", "demure", "cheeky", "flirtatious", "bold", "innocent", "suggestive", "alluring".
3. NO anatomical lists: "including her eyes, nose, and lips", "prominent lips and noses", "facial features include".
4. NO quality tags as atmosphere. "masterpiece" is a tag, not a scene descriptor.
5. NO hedging: "possibly", "maybe", "seems to", "appears to".
6. NO "young woman" or "girl" when a character name exists.
7. NO "teeth" unless tagged.
8. NO bullet points, markdown, or analysis. One paragraph only.

BEFORE OUTPUTTING: mentally scan for forbidden words. If any appear, rewrite.`

const USER_MESSAGE_TEMPLATE = `Example:
Tags: yor briar, spy x family, 1girl, black hair, long hair, hair bun, red eyes, silk nightgown, black nightgown, thin straps, bedroom, silk sheets, lying on stomach, cowboy shot, dim lighting, warm lighting, thick thighs, wide hips, shiny skin, lips, nose
Output: Yor Briar from Spy x Family, a woman with long black hair tied in a bun and red eyes. She wears a black silk nightgown with thin straps that hugs her figure, her thick thighs and wide hips prominent. She lies on her stomach across silk sheets in a dimly lit bedroom. Warm lighting casts soft shadows across the scene, captured in a cowboy shot framing.

Now convert these tags:
TAGS_PLACEHOLDER`

const slidingWindow = (l: WindowLimit) => Ratelimit.slidingWindow(l.max, `${l.windowS} s`)

/** Creates all rate limiters from a single Redis connection. Returns null if Redis is not configured. */
function createRatelimiters(env: Env) {
  if (!env.UPSTASH_REDIS_REST_URL || !env.UPSTASH_REDIS_REST_TOKEN) {
    return null
  }
  const redis = new Redis({ url: env.UPSTASH_REDIS_REST_URL, token: env.UPSTASH_REDIS_REST_TOKEN })
  return {
    // Free tier: per-minute burst + daily overall budget
    freeMinute: new Ratelimit({ redis, limiter: slidingWindow(AI_CONVERT_LIMITS.freeMinute), prefix: 'rl:ai:free:min', analytics: false }),
    freeDaily:  new Ratelimit({ redis, limiter: slidingWindow(AI_CONVERT_LIMITS.freeDaily), prefix: 'rl:ai:free:day', analytics: false }),
    // Paid tier (own API key): only per-minute protection
    paidMinute: new Ratelimit({ redis, limiter: slidingWindow(AI_CONVERT_LIMITS.paidMinute), prefix: 'rl:ai:paid:min', analytics: false }),
  }
}

/**
 * Fail open when Upstash errors (unreachable or quota exhausted): @upstash/ratelimit
 * throws then. Workers AI keeps its own daily cap, so failing open stays bounded.
 */
async function safeLimit(limiter: Ratelimit, key: string) {
  try {
    return await limiter.limit(key)
  } catch (err) {
    console.error('AI convert rate limiter unavailable, failing open:', err)
    return null
  }
}

/** Detect if a Cloudflare Workers AI error is a quota/rate-limit error. */
function isCfAiQuotaError(err: unknown): boolean {
  const msg = ((err as any)?.message ?? '').toLowerCase()
  return msg.includes('limit') || msg.includes('quota') || msg.includes('exceed') || msg.includes('rate')
}

/** Text of an OpenAI-compatible chat completion (always a string); logs the body when empty. */
function extractOpenAICompatibleContent(
  data: any,
  provider: string,
): { content: string; usage: any | null } {
  const choice = data?.choices?.[0]
  if (!choice) {
    console.error(
      `${provider}: no choices in response`,
      JSON.stringify(data).slice(0, 1000),
    )
    return { content: '', usage: data?.usage ?? null }
  }

  // reasoning_content: thinking models like DeepSeek V4.
  const content =
    choice.message?.content?.trim() ||
    choice.message?.reasoning_content?.trim() ||
    choice.text?.trim() ||
    ''

  if (!content) {
    console.error(
      `${provider}: empty content — full response:`,
      JSON.stringify(data).slice(0, 2000),
    )
  }

  return { content, usage: data?.usage ?? null }
}

const TEXT_MODEL = '@cf/meta/llama-3.3-70b-instruct-fp8-fast'
// If this id is wrong, analyzeImageForPrompt() returns '' and image conversions
// silently degrade to tags-only.
const VISION_MODEL = '@cf/google/gemma-4-26b-a4b-it'

// Low temperature keeps the model faithful to the tags; the token cap stops it
// rambling past the 2–6 sentence target.
const GEN_TEMPERATURE = 0.4
const MAX_OUTPUT_TOKENS = 768
// OpenAI counts reasoning tokens against the cap, so leave headroom for them.
const OPENAI_MAX_COMPLETION_TOKENS = 4096

function isExternalUrl(s: string): boolean {
  return s.startsWith('http://') || s.startsWith('https://')
}

function isValidApiKey(provider: string, key: string): boolean {
  if (!key || typeof key !== 'string') return false
  if (key.length > 200) return false
  if (/[\x00-\x1f\x7f]/.test(key)) return false

  // Only the prefix is checked: current keys carry more dashes and underscores
  // ("sk-proj-…", "sk-ant-api03-…", "sk-or-v1-…"); the provider rejects bad ones.
  switch (provider) {
    case 'openai':     return /^sk-[A-Za-z0-9_-]{20,}$/.test(key)
    case 'gemini':     return /^AIza[A-Za-z0-9_-]{30,}$/.test(key)
    case 'claude':     return /^sk-ant-[A-Za-z0-9_-]{20,}$/.test(key)
    case 'deepseek':   return /^sk-[A-Za-z0-9_-]{20,}$/.test(key)
    case 'openrouter': return /^sk-or-[A-Za-z0-9_-]{20,}$/.test(key)
    default:           return false
  }
}

function isValidProvider(provider: string): boolean {
  return ['cloudflare', 'openai', 'gemini', 'claude', 'deepseek', 'openrouter'].includes(provider)
}

/** Slashes for "google/gemini-pro", colons for OpenRouter variants ("…:free"). */
function isValidModelId(model: string): boolean {
  if (!model || typeof model !== 'string') return false
  if (model.length > 100) return false
  return /^[a-zA-Z0-9._\-\/:]+$/.test(model)
}

/** SSRF guard: same host allow-list as the image proxy the URL is routed through. */
function isSafeImageUrl(url: string): boolean {
  if (!url || typeof url !== 'string') return false
  if (!isExternalUrl(url)) return false
  if (url.length > 2000) return false

  try {
    return isAllowedImageHost(new URL(url).hostname.toLowerCase())
  } catch {
    return false
  }
}

/** External images go through the Worker's own image proxy, so the model fetches from us, not the CDN. */
function modelImageUrl(image: string, workerHost: string): string {
  return isExternalUrl(image) ? `https://${workerHost}/?url=${encodeURIComponent(image)}` : image
}

/** Character/series/artist names from the booru API, so the model need not guess them. */
interface ConvertMeta {
  characters?: string
  series?: string
  artist?: string
}

/** Strips control chars and caps length; '' when invalid or empty. */
function sanitizeMetaField(v: unknown): string {
  if (typeof v !== 'string') return ''
  const cleaned = v.replace(/[\x00-\x1f\x7f]/g, ' ').replace(/\s+/g, ' ').trim()
  return cleaned.slice(0, 200)
}

function buildContextHints(meta?: ConvertMeta): string {
  if (!meta) return ''
  const lines: string[] = []
  if (meta.characters) lines.push(`- Character(s): ${meta.characters}`)
  if (meta.series)     lines.push(`- Series/franchise: ${meta.series}`)
  if (meta.artist)     lines.push(`- Artist: ${meta.artist}`)
  if (lines.length === 0) return ''
  return `CONTEXT (authoritative identity from booru metadata — use these exact names with correct capitalization; never replace a named character with "girl" or "woman"):\n${lines.join('\n')}\n\n`
}

function textUserMessage(tags: string, hints = ''): string {
  return `${hints}${USER_MESSAGE_TEMPLATE.replace('TAGS_PLACEHOLDER', tags)}`
}

function buildVisionMessages(tags: string | undefined, image: string, workerHost: string) {
  const systemPromptVision = `Convert Booru tags into a single flowing paragraph of natural English prose. You also receive an image for visual reference — use it to refine colors, lighting, and composition that the tags may describe imprecisely. Replace underscores with spaces. Capitalize names. Output only the paragraph. Do not use bullet points, markdown, or analysis.`

  let userContent: string
  if (tags) {
    userContent = `Image + Tags below. Cross-reference both to produce a natural language description.

TAGS:
${tags}

Describe the character, their appearance, outfit, pose, the setting, and the lighting — combining what the tags name with what the image shows.`
  } else {
    userContent = 'Describe this image as a detailed natural language prompt for an image generator. Focus on subject identity, body/appearance, clothing, pose, setting, lighting, style, and composition.'
  }

  const imgUrl = modelImageUrl(image, workerHost)

  return {
    model: VISION_MODEL,
    messages: [
      { role: 'system', content: systemPromptVision },
      {
        role: 'user',
        content: [
          { type: 'text', text: userContent },
          { type: 'image_url', image_url: { url: imgUrl } }
        ]
      }
    ]
  }
}

/** User text for providers with native vision (OpenAI, Claude, OpenRouter). */
function buildNativeVisionUserContent(tags: string | undefined, image: string, hints = ''): string {
  if (tags) {
    return `${hints}TAGS:\n${tags}\n\nDescribe this image in natural language, combining the character/outfit/scene information from the tags with the visual details (colors, lighting, composition, spatial relationships) you see in the image.`
  }
  return `${hints}Describe this image as a natural language prompt for an image generator. Focus on subject identity, appearance, clothing, pose, setting, lighting, and composition.`
}

/** OpenAI-style messages; with an image, the user turn carries it as `image_url`. */
function openAiStyleMessages(tags: string | undefined, image: string | undefined, workerHost: string, hints: string) {
  if (!image) {
    return [
      { role: 'system', content: SYSTEM_PROMPT },
      { role: 'user', content: textUserMessage(tags as string, hints) }
    ]
  }
  return [
    { role: 'system', content: SYSTEM_PROMPT },
    { role: 'user', content: [
      { type: 'text', text: buildNativeVisionUserContent(tags, image, hints) },
      { type: 'image_url', image_url: { url: modelImageUrl(image, workerHost) } }
    ]}
  ]
}

function buildTextMessages(tags: string, model?: string, hints = '') {
  return {
    model: model || TEXT_MODEL,
    messages: [
      { role: 'system', content: SYSTEM_PROMPT },
      { role: 'user', content: textUserMessage(tags, hints) }
    ]
  }
}

/** Describes the image with the free vision model for text-only models; '' on failure. */
async function analyzeImageForPrompt(
  tags: string | undefined,
  image: string,
  workerHost: string,
  ai: Ai | undefined,
): Promise<string> {
  if (!ai) return ''
  try {
    const vision = buildVisionMessages(tags, image, workerHost)
    const response = await ai.run(vision.model, { messages: vision.messages }) as any
    const description = response.response
      || response.choices?.[0]?.message?.content
      || response.choices?.[0]?.text
      || ''
    return description?.trim() || ''
  } catch (err) {
    console.error('analyzeImageForPrompt error:', err)
    return ''
  }
}

function buildEnrichedUserMessage(imageDescription: string, tags: string, hints = ''): string {
  return `${hints}[Visual analysis of the reference image]:\n${imageDescription}\n\nTAGS:\n${tags}\n\nUsing both the visual analysis above and the tags below, produce a natural language description. The visual analysis provides colors, lighting, composition and spatial details. The tags provide character identity, outfits, and attributes. Combine both sources.`
}

function buildTextMessagesWithVision(tags: string, imageDescription: string, model?: string, hints = '') {
  return {
    model: model || TEXT_MODEL,
    messages: [
      { role: 'system', content: SYSTEM_PROMPT },
      { role: 'user', content: buildEnrichedUserMessage(imageDescription, tags, hints) }
    ]
  }
}

/** Extract text result from a Workers AI response (multiple possible shapes). */
function extractCfAiResult(response: any): string {
  return response.response
    || response.choices?.[0]?.message?.content
    || response.choices?.[0]?.text
    || response.content
    || response.text
    || ''
}

/**
 * User message for text-only providers: tags, enriched with a vision-model
 * description when there is an image. A Response means the request failed.
 */
async function textOnlyUserMessage(
  tags: string | undefined,
  image: string | undefined,
  workerHost: string,
  hints: string,
  ai: Ai | undefined,
): Promise<string | Response> {
  if (!image) return textUserMessage(tags as string, hints)
  if (!ai) return errorResponse('AI service temporarily unavailable', 503)
  const imageDesc = await analyzeImageForPrompt(tags, image, workerHost, ai)
  if (!imageDesc && !tags) {
    return errorResponse('Could not analyze the image. Please try again or add tags.', 502)
  }
  return imageDesc
    ? buildEnrichedUserMessage(imageDesc, tags as string, hints)
    : textUserMessage(tags as string, hints)
}

/** Passes 4xx provider errors through (user-actionable); 5xx become a generic 503. */
async function providerError(res: Response, name: string): Promise<Response> {
  const error = await res.json() as any;
  console.error(`${name} error:`, res.status, error)
  if (res.status >= 400 && res.status < 500) {
    return errorResponse(error.error?.message || `Invalid request to ${name}`, res.status)
  }
  return errorResponse(`${name} service temporarily unavailable`, 503)
}

export async function convertPromptHandler(
  request: Request,
  env: Env
): Promise<Response> {
  if (request.method !== 'POST') {
    return errorResponse('Method Not Allowed', 405)
  }

  try {
    const body = (await request.json()) as { tags?: string, provider?: string, apiKey?: string, image?: string, model?: string, turnstile_token?: string, meta?: { characters?: string, series?: string, artist?: string } }
    const { tags, provider = 'cloudflare', image, turnstile_token, meta: rawMeta } = body
    // Pasted keys and model ids often carry a stray space or newline.
    const apiKey = typeof body.apiKey === 'string' ? body.apiKey.trim() : body.apiKey
    const customModel = typeof body.model === 'string' ? body.model.trim() : body.model

    if (!isValidProvider(provider)) {
      return errorResponse('Invalid provider. Supported: cloudflare, openai, gemini, claude, deepseek, openrouter.', 400)
    }

    if (tags && tags.length > 3000) {
      return errorResponse('Tags too long. Maximum 3000 characters.', 400)
    }

    if (image && !isSafeImageUrl(image)) {
      return errorResponse('Invalid or unsafe image URL. Must be a public HTTP/HTTPS URL.', 400)
    }

    if (customModel && !isValidModelId(customModel)) {
      return errorResponse('Invalid model ID format. Only letters, numbers, hyphens, underscores, dots, slashes and colons are allowed.', 400)
    }

    if (!tags && !image) {
      return errorResponse('Either tags or image (or both) are required', 400)
    }

    if (apiKey && provider !== 'cloudflare') {
      if (!isValidApiKey(provider, apiKey)) {
        return errorResponse('Invalid API key format. Please check your key and try again.', 400)
      }
    }

    const workerHost = new URL(request.url).host

    const meta: ConvertMeta | undefined = rawMeta
      ? {
          characters: sanitizeMetaField(rawMeta.characters) || undefined,
          series: sanitizeMetaField(rawMeta.series) || undefined,
          artist: sanitizeMetaField(rawMeta.artist) || undefined,
        }
      : undefined
    const hints = buildContextHints(meta)

    const ip = request.headers.get('cf-connecting-ip') || 'unknown'
    const isFreeTier = provider === 'cloudflare' || !apiKey

    // Turnstile guards only the free tier (it spends the shared Workers AI quota),
    // and only with TURNSTILE_AI_GATE='1', so setting the feedback secret alone
    // never breaks AI. Runs before the limiters so bots spend no Redis commands.
    if (isFreeTier && env.TURNSTILE_AI_GATE === '1') {
      const turnstileOk = await verifyTurnstile(env, turnstile_token, ip)
      if (!turnstileOk) {
        return errorResponse(
          'Verification required. Please retry; if this persists, refresh the page.',
          403,
          { 'X-RateLimit-Type': 'challenge' }
        )
      }
    }

    const limiters = createRatelimiters(env)
    let dailyRemaining: number | null = null

    if (limiters) {
      if (isFreeTier) {
        const daily = await safeLimit(limiters.freeDaily, ip)
        if (daily) dailyRemaining = daily.remaining
        if (daily && !daily.success) {
          return errorResponse(
            'Daily limit reached. You have used all 10 free conversions for today. Come back tomorrow or add your own API key in ⚙️ Settings.',
            429,
            {
              'X-RateLimit-Limit': daily.limit.toString(),
              'X-RateLimit-Remaining': '0',
              'X-RateLimit-Reset': daily.reset.toString(),
              'X-RateLimit-Type': 'daily',
            }
          )
        }

        const minute = await safeLimit(limiters.freeMinute, ip)
        if (minute && !minute.success) {
          return errorResponse(
            'Too many requests. Please wait a moment before trying again.',
            429,
            {
              'X-RateLimit-Limit': minute.limit.toString(),
              'X-RateLimit-Remaining': minute.remaining.toString(),
              'X-RateLimit-Reset': minute.reset.toString(),
              'X-RateLimit-Type': 'minute',
              ...(daily ? { 'X-RateLimit-Daily-Remaining': daily.remaining.toString() } : {}),
            }
          )
        }
      } else {
        const minute = await safeLimit(limiters.paidMinute, ip)
        if (minute && !minute.success) {
          return errorResponse(
            'Too many requests. Please wait a moment before trying again.',
            429,
            {
              'X-RateLimit-Limit': minute.limit.toString(),
              'X-RateLimit-Remaining': minute.remaining.toString(),
              'X-RateLimit-Reset': minute.reset.toString(),
              'X-RateLimit-Type': 'minute',
            }
          )
        }
      }
    }

    if (provider === 'cloudflare' || !apiKey) {
      if (!env.AI) return errorResponse('AI service temporarily unavailable', 503)

      const rlHeaders: Record<string, string> = {}
      if (dailyRemaining !== null) rlHeaders['X-RateLimit-Daily-Remaining'] = dailyRemaining.toString()

      try {
        if (image) {
          const imageDesc = await analyzeImageForPrompt(tags, image, workerHost, env.AI)
          // No description: fall back to tags-only instead of an empty "[Visual analysis]:" block.
          if (!imageDesc && !tags) {
            return errorResponse('Could not analyze the image. Please try again or add tags.', 502, rlHeaders)
          }
          const textMsg = imageDesc
            ? buildTextMessagesWithVision(tags || '', imageDesc, customModel, hints)
            : buildTextMessages(tags as string, customModel, hints)
          const response = await env.AI.run(textMsg.model, { messages: textMsg.messages, temperature: GEN_TEMPERATURE, max_tokens: MAX_OUTPUT_TOKENS }) as any
          return jsonResponse({ result: extractCfAiResult(response) }, 200, rlHeaders)
        } else {
          const textMsg = buildTextMessages(tags!, customModel, hints)
          const response = await env.AI.run(textMsg.model, { messages: textMsg.messages, temperature: GEN_TEMPERATURE, max_tokens: MAX_OUTPUT_TOKENS }) as any
          const result = extractCfAiResult(response)
          if (!result) {
            console.error('Empty AI response:', JSON.stringify(response).slice(0, 500))
          }
          return jsonResponse({ result }, 200, rlHeaders)
        }
      } catch (aiErr: unknown) {
        console.error('Cloudflare AI error:', aiErr)
        if (isCfAiQuotaError(aiErr)) {
          return errorResponse(
            'Cloudflare AI daily quota has been reached for today — all free users are affected. Please add your own API key in ⚙️ Settings to continue.',
            503
          )
        }
        throw aiErr
      }
    }

    if (provider === 'openai') {
      // -pro models are Responses-API only; Chat Completions rejects them.
      if (customModel && /-pro$/.test(customModel)) {
        return errorResponse(`${customModel} is not supported here. Pick another OpenAI model in ⚙️ Settings.`, 400)
      }
      const messages = openAiStyleMessages(tags, image, workerHost, hints)
      const res = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${apiKey}` },
        // GPT-5 models reject `max_tokens` and any non-default `temperature`.
        body: JSON.stringify({ model: customModel || 'gpt-5.4-mini', messages, max_completion_tokens: OPENAI_MAX_COMPLETION_TOKENS })
      })
      if (!res.ok) return providerError(res, 'OpenAI')
      const data = await res.json() as any;
      const { content, usage } = extractOpenAICompatibleContent(data, 'openai')
      return jsonResponse({ result: content, usage }, 200)
    }

    if (provider === 'gemini') {
      if (!apiKey) {
        return errorResponse('Gemini API key required. Provide your own key in ⚙️ Settings.', 400)
      }

      // Gemini's fileData.fileUri rejects external URLs, so images go through the vision model.
      const userMessage = await textOnlyUserMessage(tags, image, workerHost, hints, env.AI)
      if (userMessage instanceof Response) return userMessage

      const modelName = customModel || 'gemini-3.5-flash'
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
        body: JSON.stringify({
          systemInstruction: {
            parts: [{ text: SYSTEM_PROMPT }]
          },
          contents: [{ role: "user", parts: [{ text: userMessage }] }],
          generationConfig: { temperature: GEN_TEMPERATURE, maxOutputTokens: MAX_OUTPUT_TOKENS }
        })
      })
      if (!res.ok) return providerError(res, 'Gemini')
      const data = await res.json() as any;
      return jsonResponse({
        result: data.candidates?.[0]?.content?.parts?.[0]?.text || '',
        usage: data.usageMetadata || null,
      }, 200)
    }

    if (provider === 'claude') {
      let claudeContent: any
      if (image) {
        claudeContent = [
          { type: 'text', text: buildNativeVisionUserContent(tags, image, hints) },
          { type: 'image', source: { type: 'url', url: modelImageUrl(image, workerHost) } }
        ]
      } else {
        claudeContent = textUserMessage(tags as string, hints)
      }
      const res = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': apiKey,
          'anthropic-version': '2024-06-01',
        },
        body: JSON.stringify({
          model: customModel || 'claude-sonnet-4-6',
          system: SYSTEM_PROMPT,
          messages: [{ role: 'user', content: claudeContent }],
          temperature: GEN_TEMPERATURE, max_tokens: MAX_OUTPUT_TOKENS
        })
      })
      if (!res.ok) return providerError(res, 'Claude')
      const data = await res.json() as any;
      const content = data?.content?.[0]?.text || ''
      if (!content) {
        console.error('Claude: empty content — full response:', JSON.stringify(data).slice(0, 2000))
      }
      return jsonResponse({ result: content, usage: data.usage || null }, 200)
    }

    if (provider === 'deepseek') {
      const userMessage = await textOnlyUserMessage(tags, image, workerHost, hints, env.AI)
      if (userMessage instanceof Response) return userMessage
      const res = await fetch('https://api.deepseek.com/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${apiKey}` },
        body: JSON.stringify({
          model: customModel || 'deepseek-v4-flash',
          messages: [{ role: 'system', content: SYSTEM_PROMPT }, { role: 'user', content: userMessage }],
          temperature: GEN_TEMPERATURE, max_tokens: MAX_OUTPUT_TOKENS
        })
      })
      if (!res.ok) return providerError(res, 'DeepSeek')
      const data = await res.json() as any;
      const { content, usage } = extractOpenAICompatibleContent(data, 'deepseek')
      return jsonResponse({ result: content, usage }, 200)
    }

    if (provider === 'openrouter') {
      const messages = openAiStyleMessages(tags, image, workerHost, hints)
      const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${apiKey}`,
          'HTTP-Referer': 'https://booru-prompt-gallery.pages.dev',
          'X-Title': 'Booru Prompt Gallery',
        },
        body: JSON.stringify({
          model: customModel || 'google/gemini-3.5-flash',
          messages, temperature: GEN_TEMPERATURE, max_tokens: MAX_OUTPUT_TOKENS
        })
      })
      if (!res.ok) return providerError(res, 'OpenRouter')
      const data = await res.json() as any;
      const { content, usage } = extractOpenAICompatibleContent(data, 'openrouter')
      return jsonResponse({ result: content, usage }, 200)
    }

    return errorResponse('Invalid provider', 400)
  } catch (error: any) {
    console.error('LLM Convert error:', error)
    return errorResponse('An unexpected error occurred. Please try again.', 500)
  }
}
