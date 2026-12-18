/** Posts that are photographs of real people, not drawn pictures (boorus tag them `photo (medium)` / `real life`). */
import type { BooruPost } from '../../booru/types'

const PHOTO_TAGS = new Set(['photo (medium)', 'real life', 'cosplay photo'])

const tagsOf = (field: string | undefined): string[] =>
  field ? field.split(/\s+/).filter(Boolean).map((tag) => tag.toLowerCase().replace(/_/g, ' ')) : []

export function isPhotoPost(post: BooruPost): boolean {
  return [post.tag_string, post.tag_string_meta, post.tag_string_copyright].some((field) =>
    tagsOf(field).some((tag) => PHOTO_TAGS.has(tag))
  )
}
