import { PROVIDER_URLS } from "@/lib/constants"

// The Cloudflare Worker serves the image proxy and the /api/* routes; when unset (local
// dev), the same-origin /api/* routes answer.
const API_BASE = process.env.NEXT_PUBLIC_IMAGE_PROXY_URL || ""

export function apiUrl(path: string): string {
  return `${API_BASE}${path}`
}

/**
 * Whether the URL's host is `host` or a subdomain of it. Use it instead of
 * `url.includes(host)`, which also matches `https://evil.com/?x=e621.net` (CodeQL
 * js/incomplete-url-substring-sanitization). Relative URLs return false.
 */
export function urlHasHost(url: string, host: string): boolean {
  try {
    const h = new URL(url, "http://relative.invalid").hostname.toLowerCase()
    const target = host.toLowerCase()
    return h === target || h.endsWith("." + target)
  } catch {
    return false
  }
}

const DANBOORU_ONLY_FIELDS =
  "id,file_url,large_file_url,preview_file_url,tag_string,tag_string_artist,tag_string_character,tag_string_copyright,tag_string_meta,rating,score,image_width,image_height"

/**
 * Up to 100 posts by id in one request (`id:a,b,c` counts as one tag), for favorites and
 * history from the browser: the user's own Danbooru quota, not the Worker's.
 */
export function buildDanbooruIdsUrl(ids: number[]): string {
  const params = new URLSearchParams({
    limit: String(ids.length),
    only: DANBOORU_ONLY_FIELDS,
    tags: `id:${ids.join(",")}`,
  })
  return `${PROVIDER_URLS.DANBOORU}/posts.json?${params.toString()}`
}

/** A seeded random order adds `_seed`, so pages stay consistent within a session. */
export function buildDirectDanbooruUrl(
  query: string,
  page: string,
  order: string,
  randomSeed?: number,
  pageIndex?: number
): string {
  let finalTags: string
  const isRandom = order === "random" || /order:random|random:\d+/i.test(query)

  if (order === "recent") {
    finalTags = query || ""
  } else if (isRandom) {
    const cleanTags = query ? query.replace(/order:random|random:\d+/gi, "").trim() : ""
    finalTags = cleanTags ? `${cleanTags} random:30` : "random:30"
  } else {
    finalTags = query ? `${query} order:rank` : "order:rank"
  }

  const params = new URLSearchParams({
    limit: "30",
    only: DANBOORU_ONLY_FIELDS,
    page,
    tags: finalTags,
  })

  if (isRandom && randomSeed !== undefined && pageIndex !== undefined) {
    params.append("_seed", `${randomSeed}_${pageIndex}`)
  }

  return `${PROVIDER_URLS.DANBOORU}/posts.json?${params.toString()}`
}
