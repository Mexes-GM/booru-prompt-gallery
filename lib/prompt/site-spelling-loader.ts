/**
 * Loads Danbooru's spelling of other boorus' tags (tag-spelling.ts) on demand: only cards
 * from a site that spells tags its own way pay for the alias table.
 */
import type { BooruProvider } from "@/lib/booru/types"

export type SiteSpelling = typeof import("./tag-spelling").respellTagString

/** Sites whose tags get Danbooru's spelling ("big breasts" -> "large breasts", "butt" -> "ass"). */
const SPELLING_PROVIDERS: ReadonlySet<string> = new Set<BooruProvider>(["rule34", "e621", "floofgens"])

export function usesSiteSpelling(provider: string | null | undefined): boolean {
  return !!provider && SPELLING_PROVIDERS.has(provider)
}

let loaded: SiteSpelling | null = null
let loading: Promise<SiteSpelling> | null = null

/** The respelling function once loaded, or null. */
export function getSiteSpelling(): SiteSpelling | null {
  return loaded
}

export function loadSiteSpelling(): Promise<SiteSpelling> {
  if (loaded) return Promise.resolve(loaded)
  loading ??= import("./tag-spelling").then((m) => (loaded = m.respellTagString)).catch((error) => {
    loading = null
    throw error
  })
  return loading
}
