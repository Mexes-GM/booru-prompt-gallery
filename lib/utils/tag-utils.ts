/** Splits on `separator` (default whitespace), trimming and dropping empty parts. */
export const splitTags = (
  tagString: string,
  separator: RegExp | string = /\s+/
): string[] => {
  if (!tagString) return []
  return tagString.split(separator).reduce<string[]>((acc, tag) => {
    const trimmed = tag.trim()
    if (trimmed) acc.push(trimmed)
    return acc
  }, [])
}

export const splitCommaSeparatedTags = (tagString: string): string[] => {
  return splitTags(tagString, ',')
}

/** Joins the non-empty tags (default separator ', '). */
export const joinTags = (tags: string[], separator: string = ', '): string => {
  return tags.filter(Boolean).join(separator)
}
