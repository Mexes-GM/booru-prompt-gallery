/**
 * The Update Notes panel's releases, and which of them a visitor sees: every release newer than the
 * last one they opened, so releases that ship close together don't hide each other's notes.
 */
export type NoteKind = 'new' | 'improved' | 'fixed'

export type UpdateNote = {
  kind: NoteKind
  title: string
  body: string
}

export type Release = {
  version: string
  notes: UpdateNote[]
  /** A big release: under Earlier updates it stays open, so its notes don't hide behind a smaller one. */
  highlight?: boolean
}

/** How many releases RELEASES keeps: someone away for longer sees these and the Full changelog link. */
export const KEPT_RELEASES = 5

/**
 * Newest first; the first one is package.json's version. A release adds its entry on top and drops
 * the oldest past KEPT_RELEASES. Notes in any order within a release (the panel sorts them by kind).
 */
export const RELEASES: Release[] = [
  {
    version: '10.14.2',
    notes: [
      { kind: 'improved', title: 'Earlier updates stay in this panel', body: 'Below the newest notes, Earlier updates keeps the last few releases, so you can look back at what changed after you\'ve read them.' },
    ],
  },
  {
    version: '10.14.1',
    notes: [
      { kind: 'fixed', title: 'Sending to ComfyUI adds to the queue', body: 'Sending another prompt from the same card, footer or Pack row canceled the earlier one if ComfyUI hadn\'t started it yet. Every send now joins the queue, and the earlier prompts still run.' },
    ],
  },
  {
    version: '10.14.0',
    notes: [
      { kind: 'new', title: 'Outfits from the posts', body: 'In Pack Mode, choose From the posts in Wearing and each prompt wears a different outfit taken from the pack\'s own posts. Use Choose outfits to keep only the ones you want.' },
      { kind: 'fixed', title: 'Outfit styles replace the usual outfit', body: 'With a named character, choosing an outfit style in Wearing, such as Summer, kept the character\'s usual outfit in every prompt. Each prompt now wears an outfit of that style.' },
    ],
  },
  {
    version: '10.13.0',
    notes: [
      { kind: 'new', title: 'Danbooru tag names for Rule34 and e621', body: 'Prompts from Rule34 and e621 posts now use Danbooru\'s names for tags those sites spell their own way, such as blush instead of blushing, so models trained on Danbooru tags read them better. To keep each site\'s own tags, turn off Danbooru tag names in Customize prompt.' },
      { kind: 'improved', title: 'Notes from every update you missed', body: 'If you come back after a few updates, this panel now lists what changed in each of them, not only in the latest.' },
    ],
  },
  {
    version: '10.12.0',
    highlight: true,
    notes: [
      { kind: 'new', title: 'Invented scenes', body: 'In Pack Mode, turn on Invented scenes, under the scene count, to mix scenes written by a small AI model in with the real posts. The model runs in your browser and downloads once, about 9 MB. The classic builder has the same switch.' },
      { kind: 'new', title: 'Fill a short pack', body: 'When few scenes match what you asked for, Add invented scenes writes new ones that do, so the pack no longer runs short.' },
      { kind: 'new', title: 'Packs for your own character', body: 'Paste your character\'s prompt and turn on Invented scenes: the pack works without a named character or any posts of it.' },
      { kind: 'new', title: 'Scene ideas and tag suggestions', body: 'With the model loaded, Pack Mode suggests scene ideas for your character and tags for Doing, Where and Also, and marks a tag that rarely goes with the rest.' },
      { kind: 'new', title: 'Choose outfits in Wearing', body: 'After you add an outfit style such as Summer outfits, Choose outfits lets you search its outfits by garment and pick the ones the pack uses. Each prompt then wears one of them.' },
      { kind: 'fixed', title: 'Outfits fit the shot', body: 'In Pack Mode, outfits no longer add shoes to cowboy shots, or shoes and stockings to close shots. Close shots also keep their framing when the outfit changes.' },
      { kind: 'fixed', title: 'Framing in Also', body: 'A framing you add in Also, such as cowboy shot, now replaces the scene\'s own, and every prompt still wears an outfit from the style you picked in Wearing, even when the style has fewer outfits than the pack has prompts.' },
    ],
  },
]

/** -1, 0 or 1 for "10.9.1" against "10.12.0" (numeric parts; anything unreadable counts as 0). */
export function compareVersions(a: string, b: string): number {
  const pa = a.split('.').map((n) => Number.parseInt(n, 10) || 0)
  const pb = b.split('.').map((n) => Number.parseInt(n, 10) || 0)
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0)
    if (d !== 0) return d < 0 ? -1 : 1
  }
  return 0
}

/**
 * The releases the panel shows to someone who last opened it at `seen`: every kept release newer
 * than that. A first visit (nothing seen) or nothing new shows the latest release only.
 */
export function releasesToShow(releases: readonly Release[], seen: string | null): Release[] {
  if (releases.length === 0) return []
  if (!seen) return [releases[0]]
  const unseen = releases.filter((r) => compareVersions(r.version, seen) > 0)
  return unseen.length > 0 ? unseen : [releases[0]]
}

/** The kept releases releasesToShow left out, newest first: the panel lists them under Earlier updates. */
export function earlierReleases(releases: readonly Release[], shown: readonly Release[]): Release[] {
  return releases.filter((r) => !shown.includes(r))
}
