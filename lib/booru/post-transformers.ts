import type { BooruPost } from "@/lib/booru/types"
import { type E621ParsedPost, extractE621Posts, parseE621Post } from "./e621-format"

// Kept apart from api-client.ts so hooks/use-booru-posts-by-ids.ts can use them without an
// import cycle.

/** A raw post of the Danbooru engine. Danbooru keeps its meta tags, Aibooru its AI metadata. */
function transformDanbooruEnginePost(post: unknown, provider: 'danbooru' | 'aibooru'): BooruPost {
  if (!post || typeof post !== 'object') {
    throw new Error(`Invalid post data from ${provider === 'danbooru' ? 'Danbooru' : 'Aibooru'}`)
  }
  const typedPost = post as Record<string, unknown>
  return {
    id: (typedPost.id as number) || 0,
    file_url: (typedPost.file_url as string) || '',
    large_file_url: (typedPost.large_file_url as string) || (typedPost.file_url as string) || '',
    preview_file_url: (typedPost.preview_file_url as string) || (typedPost.file_url as string) || '',
    tag_string: (typedPost.tag_string as string) || '',
    tag_string_artist: (typedPost.tag_string_artist as string) || '',
    tag_string_character: (typedPost.tag_string_character as string) || '',
    tag_string_copyright: (typedPost.tag_string_copyright as string) || '',
    ...(provider === 'danbooru' ? { tag_string_meta: (typedPost.tag_string_meta as string) || undefined } : {}),
    rating: (typedPost.rating as string) || 'q',
    score: (typedPost.score as number) || 0,
    ...(provider === 'aibooru' ? { ai_metadata: typedPost.ai_metadata as BooruPost['ai_metadata'] } : {}),
    width: (typedPost.image_width as number) || (typedPost.width as number) || 0,
    height: (typedPost.image_height as number) || (typedPost.height as number) || 0,
    _provider: provider,
  }
}

export const transformDanbooruPost = (post: unknown): BooruPost => transformDanbooruEnginePost(post, 'danbooru')

export const transformAibooruPost = (post: unknown): BooruPost => transformDanbooruEnginePost(post, 'aibooru')

// e621-engine posts (e621, Floofgens) in either API format: only the fields the gallery uses.
const toE621BooruPost = (post: E621ParsedPost, provider: 'e621' | 'floofgens'): BooruPost => ({
  id: post.id,
  file_url: post.file_url,
  large_file_url: post.large_file_url,
  preview_file_url: post.preview_file_url,
  tag_string: post.tag_string,
  tag_string_artist: post.tag_string_artist,
  tag_string_character: post.tag_string_character,
  tag_string_copyright: post.tag_string_copyright,
  rating: post.rating || 'q',
  score: post.score,
  width: post.width,
  height: post.height,
  _provider: provider,
})

/** One raw e621-engine post. Throws when it is deleted or has no file. */
export const transformE621Post = (post: unknown, provider: 'e621' | 'floofgens' = 'e621'): BooruPost => {
  const parsed = parseE621Post(post)
  if (!parsed) throw new Error(`Invalid post data from ${provider}`)
  return toE621BooruPost(parsed, provider)
}

/** Every usable post of an e621-engine posts response; deleted and fileless posts are dropped. */
export const transformE621Posts = (data: unknown, provider: 'e621' | 'floofgens' = 'e621'): BooruPost[] => {
  const posts: BooruPost[] = []
  for (const raw of extractE621Posts(data)) {
    const parsed = parseE621Post(raw)
    if (parsed) posts.push(toE621BooruPost(parsed, provider))
  }
  return posts
}
