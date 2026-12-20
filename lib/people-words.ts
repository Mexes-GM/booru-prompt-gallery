/**
 * "woman" and "man" in tags. No booru writes "1woman" or "dragon woman", but a replace rule
 * ("*girl*" -> "woman") does, and everything that reads who is in the picture knows the booru words.
 */
const COUNT_RE = /^(?:\d+\+? ?(?:wom[ae]ns?|m[ae]ns?|girls?|boys?)){1,2}$|^multiple (?:wom[ae]ns?|m[ae]ns?)$/
const booruWord = (_: string, female: string | undefined, vowel: string, s: string) => `${female ? "girl" : "boy"}${vowel === "e" || s ? "s" : ""}`

/** The booru count tag a replaced one stands for ("1woman" -> "1girl", "1man1woman" -> "1boy1girl"); others unchanged. */
export function booruCountTag(tag: string): string {
  return COUNT_RE.test(tag) ? tag.replace(/(\d\+?) /g, "$1").replace(/(wo)?m([ae])n(s?)/g, booruWord) : tag
}

/** "dragon woman" -> "dragon girl", "2women" and "2womans" -> "2girls"; other tags come back as they are. */
export function asBooruPeopleWords(tag: string): string {
  return booruCountTag(tag).replace(/\b(wo)?m([ae])n(s?)\b/g, booruWord)
}

/** Like booruCountTag, and a bare "woman" or "man" (what "1girl" -> "woman" leaves) is one person. */
export function booruPersonTag(tag: string): string {
  return tag === "woman" ? "1girl" : tag === "man" ? "1boy" : booruCountTag(tag)
}
