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
    version: '10.18.1',
    notes: [
      { kind: 'new', title: 'Simplified Chinese interface', body: 'The gallery, cards, filters, settings, favorites, Pack Mode, ComfyUI and extension can now be switched to Simplified Chinese from the language menu. Choose English or 简体中文 at any time, and the Update Notes follow the selected language too.' },
      { kind: 'improved', title: 'Clearer search errors', body: 'A failed search now shows a short localized message in an in-page toast instead of a development error overlay, and provider authentication failures explain that the site needs API credentials.' },
    ],
  },
  {
    version: '10.18.0',
    notes: [
      { kind: 'new', title: 'Your own character lists', body: 'Random characters in a pack can now come from a list you make. In Who, open Random characters, choose My lists and add characters by name, or paste several separated by commas. Each prompt gets one of them at random. You can keep several lists and edit them whenever you like.' },
    ],
  },
  {
    version: '10.17.0',
    highlight: true,
    notes: [
      { kind: 'new', title: 'Detailed backgrounds in packs', body: 'Each scene prompt now gets a place, light and mood that fit its scene instead of a plain background. A scene with a place of its own keeps it and gets matching light, and adult scenes only go to private or secluded places. To keep each scene\'s own background, choose Original backgrounds next to Where.' },
      { kind: 'new', title: 'Repeat general tags', body: 'A new switch in Customize prompt puts the general tag before specific clothing and hair tags, like skirt, black skirt. Some models, such as Anima, follow denser prompts better.' },
      { kind: 'improved', title: 'Cleaner pack prompts', body: 'Scene prompts leave out what image models tend to draw badly: tiny props like cups or phones, hands pressed together, earrings and rings in full-body shots, and two-person adult content in prompts of one person unless you ask for it. A standing full-body shot on a tall picture becomes a cowboy shot so the figure isn\'t squashed.' },
      { kind: 'fixed', title: 'Characters in their own outfit', body: 'With the usual outfit chosen, many popular characters used to keep the clothes of each scene because the site didn\'t know their outfit. Many more characters now have one, and packs of random characters wait for each new character\'s outfit before making the prompts. Random draws also no longer pick a costume or companion of a character as if it were someone else.' },
      { kind: 'fixed', title: 'Questionable and explicit packs', body: 'With your character in their usual outfit or one you picked, each prompt now keeps what its scene shows, so the pose and the clothes no longer contradict each other. Scenes where the site leaves a partner uncounted now go under the right People choice, instead of showing up as Alone with the partner\'s tags left in.' },
    ],
  },
  {
    version: '10.16.1',
    notes: [
      { kind: 'fixed', title: 'Tag rules in sentence prompts', body: 'With a rule such as girl to woman, prompts written as sentences now describe "a woman". They used to say "a figure" and list 1woman at the end as an extra detail. Random outfit also works again on those prompts.' },
    ],
  },
  {
    version: '10.16.0',
    highlight: true,
    notes: [
      { kind: 'new', title: 'Workflows stay in sync with ComfyUI', body: 'Save a workflow in ComfyUI and the gallery picks up the change on its own, with Undo and a short list of what changed. Your node choices carry over. Update the Booru Prompt Gallery node in ComfyUI to get this; with an older node, Quick settings shows Changed in ComfyUI and one click brings it in.' },
      { kind: 'new', title: 'Quick settings next to Send', body: 'The sliders button beside the ComfyUI chip changes LoRA strength, model, steps, CFG, sampler, scheduler, seed and the negative prompt for your next sends, without touching the workflow. Images per Send makes up to 8 images, each with its own seed. Your values stay when the workflow updates, and you can save them as presets.' },
      { kind: 'improved', title: 'Faster ComfyUI checks', body: 'Ctrl+Shift+Enter sends the last prompt again. The full-size image shows What ran, the settings ComfyUI used. Quick settings warns when your ComfyUI is missing a model or LoRA from the workflow, and points at the setting where ComfyUI stopped with an error.' },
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
