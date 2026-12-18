export const PROVIDER_URLS = {
  DANBOORU: 'https://danbooru.donmai.us',
  AIBOORU: 'https://aibooru.online',
  RULE34: 'https://api.rule34.xxx',
  RULE34_WEB: 'https://rule34.xxx',
  E621: 'https://e621.net',
  E926: 'https://e926.net',
  FLOOFGENS: 'https://floofgens.net',
  GELBOORU: 'https://gelbooru.com',
} as const

const PROVIDER_POST_URLS = {
  DANBOORU: (id: number | string) => `${PROVIDER_URLS.DANBOORU}/posts/${id}`,
  AIBOORU: (id: number | string) => `${PROVIDER_URLS.AIBOORU}/posts/${id}`,
  RULE34: (id: number | string) => `${PROVIDER_URLS.RULE34_WEB}/index.php?page=post&s=view&id=${id}`,
  E621: (id: number | string) => `${PROVIDER_URLS.E621}/posts/${id}`,
  FLOOFGENS: (id: number | string) => `${PROVIDER_URLS.FLOOFGENS}/posts/${id}`,
  GELBOORU: (id: number | string) => `${PROVIDER_URLS.GELBOORU}/index.php?page=post&s=view&id=${id}`,
} as const

// `isAiPost` (ai_metadata present) only matters for Danbooru-shaped posts that live on Aibooru.
export function getPostUrl(provider: string, id: number | string, isAiPost = false): string {
  switch (provider) {
    case 'aibooru': return PROVIDER_POST_URLS.AIBOORU(id)
    case 'rule34': return PROVIDER_POST_URLS.RULE34(id)
    case 'e621': return PROVIDER_POST_URLS.E621(id)
    case 'floofgens': return PROVIDER_POST_URLS.FLOOFGENS(id)
    case 'gelbooru': return PROVIDER_POST_URLS.GELBOORU(id)
    case 'danbooru': return isAiPost ? PROVIDER_POST_URLS.AIBOORU(id) : PROVIDER_POST_URLS.DANBOORU(id)
    default: return PROVIDER_POST_URLS.DANBOORU(id)
  }
}

export function getProviderSearchUrl(provider: string, tag: string): string {
  const encoded = encodeURIComponent(tag)
  switch (provider.toLowerCase()) {
    case 'danbooru':
      return `${PROVIDER_URLS.DANBOORU}/posts?tags=${encoded}`
    case 'aibooru':
      return `${PROVIDER_URLS.AIBOORU}/posts?tags=${encoded}`
    case 'rule34':
      return `${PROVIDER_URLS.RULE34_WEB}/index.php?page=post&s=list&tags=${encoded}`
    case 'e621':
      return `${PROVIDER_URLS.E621}/posts?tags=${encoded}`
    case 'floofgens':
      return `${PROVIDER_URLS.FLOOFGENS}/posts?tags=${encoded}`
    case 'gelbooru':
      return `${PROVIDER_URLS.GELBOORU}/index.php?page=post&s=list&tags=${encoded}`
    default:
      return `${PROVIDER_URLS.DANBOORU}/posts?tags=${encoded}`
  }
}

export function getProviderWikiUrl(provider: string, tag: string): string {
  // Wiki slugs use underscores, unlike the search URLs above.
  const slug = encodeURIComponent(tag.trim().replace(/\s+/g, '_'))
  switch (provider.toLowerCase()) {
    case 'danbooru':
      return `${PROVIDER_URLS.DANBOORU}/wiki_pages/${slug}`
    case 'aibooru':
      return `${PROVIDER_URLS.AIBOORU}/wiki_pages/${slug}`
    case 'rule34':
      // Rule34 has no wiki; Gelbooru's shares its tag vocabulary.
      return `${PROVIDER_URLS.GELBOORU}/index.php?page=wiki&s=view&title=${slug}`
    case 'e621':
      return `${PROVIDER_URLS.E621}/wiki_pages/${slug}`
    case 'floofgens':
      return `${PROVIDER_URLS.FLOOFGENS}/wiki_pages/${slug}`
    case 'gelbooru':
      return `${PROVIDER_URLS.GELBOORU}/index.php?page=wiki&s=view&title=${slug}`
    default:
      return `${PROVIDER_URLS.DANBOORU}/wiki_pages/${slug}`
  }
}

// Outbound identity for every booru request (the Worker imports it too): Danbooru
// asks for a descriptive User-Agent and e621 requires a contact. Browsers cannot
// set User-Agent, so direct e621 calls send it as the `_client` param.
export const APP_CONTACT_URL = 'https://booru-prompt-gallery.com'
export const USER_AGENT = `Boorugallery/10.0 (+${APP_CONTACT_URL})`

// Names the Danbooru account (DANBOORU_USERNAME) so its admins can reach us.
export function getDanbooruUserAgent(): string {
  const username = process.env.DANBOORU_USERNAME
  return username
    ? `Boorugallery/10.0 (+${APP_CONTACT_URL}; Danbooru user: ${username})`
    : USER_AGENT
}

/**
 * Headers for a server-side Danbooru **API** request. The only place the
 * Danbooru API key is attached, so it can never reach another host.
 */
export function danbooruApiHeaders(): Record<string, string> {
  const headers: Record<string, string> = {
    'User-Agent': getDanbooruUserAgent(),
    Accept: 'application/json',
  }
  const username = process.env.DANBOORU_USERNAME
  const apiKey = process.env.DANBOORU_API_KEY
  if (username && apiKey) {
    headers['Authorization'] = `Basic ${btoa(`${username}:${apiKey}`)}`
  }
  return headers
}

// CDN hosts the image and download proxies may fetch, never API/site hosts, so
// neither can read provider API pages. Shared with the Worker.
const IMAGE_HOSTS = new Set([
  'cdn.donmai.us',
  'cdn.aibooru.download',
  'static1.e621.net',
  'static1.e926.net',
  'static1.floofgens.net',
  'img1.gelbooru.com', 'img2.gelbooru.com', 'img3.gelbooru.com',
  'img4.gelbooru.com', 'img5.gelbooru.com', 'video-cdn1.gelbooru.com',
  'video-cdn2.gelbooru.com', 'video-cdn3.gelbooru.com', 'video-cdn4.gelbooru.com',
])
const NON_IMAGE_RULE34_HOSTS = new Set(['api.rule34.xxx', 'rule34.xxx', 'www.rule34.xxx'])

export function isAllowedImageHost(hostname: string): boolean {
  const host = hostname.toLowerCase()
  if (NON_IMAGE_RULE34_HOSTS.has(host)) return false
  return IMAGE_HOSTS.has(host) || host.endsWith('.rule34.xxx')
}

/** True for a Content-Type the download proxy may relay. */
export function isMediaContentType(contentType: string | null): boolean {
  if (!contentType) return false
  const type = contentType.split(';')[0].trim().toLowerCase()
  return type.startsWith('image/') || type.startsWith('video/')
}

export const PROVIDER_REFERERS: Record<string, string> = {
  DANBOORU: `${PROVIDER_URLS.DANBOORU}/`,
  AIBOORU: `${PROVIDER_URLS.AIBOORU}/`,
  RULE34: `${PROVIDER_URLS.RULE34_WEB}/`,
  E621: `${PROVIDER_URLS.E621}/`,
  FLOOFGENS: `${PROVIDER_URLS.FLOOFGENS}/`,
  GELBOORU: `${PROVIDER_URLS.GELBOORU}/`,
}

export const DEFAULT_BLACKLIST = ['guro', 'scat'] as const

export const SOCIAL_URLS = {
  CIVITAI_PROFILE: 'https://civitai.com/user/Mexes',
  CIVITAI_ARTICLE: 'https://civitai.com/articles/17747',
  TENSOR_ART: 'https://tensor.art/u/616420638671868313',
  SEAART: 'https://www.seaart.ai/user/e9f2dc73eaf4495fce59838fea87187c?u_code=EUY1AJ3T',
  BUY_ME_A_COFFEE: 'https://buymeacoffee.com/Mexes',
  GITHUB: 'https://github.com/Mexes-GM/booru-prompt-gallery',
  NETLIFY: 'https://booru-prompt-gallery.netlify.app',
  VERCEL: 'https://booru-prompt-gallery.vercel.app',
} as const
