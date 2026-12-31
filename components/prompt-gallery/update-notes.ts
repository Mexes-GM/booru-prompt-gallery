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
    version: '10.21.0',
    highlight: true,
    notes: [
      { kind: 'new', title: 'Packs for a character without a name', body: "A pack no longer needs a character tag. Describe your own character, or paste the prompt you use with reference images or a LoRA, and its outfits, poses and places come from real posts like in any other pack." },
      { kind: 'new', title: 'Choose what varies in your prompt', body: 'When you start a pack from a prompt, you now see how it was read and choose whether its outfit, pose and place stay the same or vary. You can change it later in the pack.' },
      { kind: 'improved', title: 'Packs understand more of your prompt', body: 'Descriptions that are not booru tags, like "silver breastplate armor", now go to the right row instead of Style. Plain sentences work too.' },
      { kind: 'fixed', title: "The right gender and species", body: 'A male character without a name no longer turns into a girl, and packs stop picking up the animal traits of the character in the original post, such as "wolf girl".' },
    ],
  },
  {
    version: '10.20.3',
    notes: [
      { kind: 'improved', title: 'Long favorites lists load sooner', body: 'If you have more than a thousand favorites, the whole list now appears much sooner.' },
      { kind: 'improved', title: 'Searches start sooner', body: 'A new search or filter on Danbooru, Gelbooru or Rule34 no longer waits an extra second before it starts, unless you just made another one.' },
      { kind: 'improved', title: 'Smoother pack building', body: 'Changing an option in a pack no longer freezes the page while the scenes are worked out again.' },
      { kind: 'improved', title: 'Prompt History opens sooner', body: 'In the extension panel, a long Prompt History opens and responds faster.' },
    ],
  },
  {
    version: '10.20.2',
    notes: [
      { kind: 'fixed', title: 'Right prompt when importing an image', body: "Import & Clean could fill in an image's negative prompt instead of its prompt, for example with some ComfyUI images. It now picks the right one, and it also reads prompts with Japanese or other non-Latin text that it used to miss." },
    ],
  },
  {
    version: '10.20.1',
    notes: [
      { kind: 'improved', title: "Easier to choose your language", body: "If the site is available in your browser's language, it now asks in the middle of the screen instead of in a corner." },
    ],
  },
  {
    version: '10.20.0',
    highlight: true,
    notes: [
      { kind: 'new', title: "In Japanese and Russian", body: "The gallery can now be read in Japanese or Russian too, next to Spanish and Simplified Chinese. Choose your language in the globe menu at the top right." },
      { kind: 'improved', title: "Opens in your language", body: "On your first visit the site opens in your browser's language when it has it. If you were already using it in English, it asks once whether you want to switch." },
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
