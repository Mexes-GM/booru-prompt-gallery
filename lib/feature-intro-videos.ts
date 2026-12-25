/**
 * The videos the "what's new" dialog (components/prompt-gallery/feature-intro-dialog.tsx)
 * presents for the release, in the order of its tabs, and the small rules it plays them by.
 *
 * Each chapter's `at` is where it starts, in seconds: keep it in step with the video's
 * chapter file in video/src (frames / 30). The chapter list doubles as the text version
 * of a video, which has no audio.
 */
import { tCurrent } from "@/lib/i18n/use-i18n"

export type FeatureVideoId = "pack" | "comfyui"

export interface FeatureChapter {
  at: number
  title: string
  body: string
}

export interface FeatureVideo {
  id: FeatureVideoId
  /** The tab, and the feature's name. */
  label: string
  /** Path without extension: the dialog offers `.webm` and `.mp4`. */
  src: string
  poster: string
  description: string
  /** The video's name for screen readers. */
  videoLabel: string
  /** The dialog's main button for this video. */
  action: string
  chapters: readonly FeatureChapter[]
}

/** Mirrors video/src/pack-chapters.ts. */
const PACK: FeatureVideo = {
  id: "pack",
  get label() { return tCurrent("feature.pack.label") },
  src: "/whats-new/10.9.0-pack-mode",
  poster: "/whats-new/10.9.0-pack-mode-poster.jpg",
  get description() { return tCurrent("feature.pack.desc") },
  get videoLabel() { return tCurrent("feature.pack.video") },
  get action() { return tCurrent("feature.pack.action") },
  chapters: [
    {
      at: 0,
      get title() { return tCurrent("feature.pack.c1.title") },
      get body() { return tCurrent("feature.pack.c1.body") },
    },
    {
      at: 8,
      get title() { return tCurrent("feature.pack.c2.title") },
      get body() { return tCurrent("feature.pack.c2.body") },
    },
    {
      at: 16,
      get title() { return tCurrent("feature.pack.c3.title") },
      get body() { return tCurrent("feature.pack.c3.body") },
    },
    {
      at: 24,
      get title() { return tCurrent("feature.pack.c4.title") },
      get body() { return tCurrent("feature.pack.c4.body") },
    },
  ],
}

/** Mirrors video/src/send-to-comfy-chapters.ts. */
const COMFYUI: FeatureVideo = {
  id: "comfyui",
  get label() { return tCurrent("feature.comfy.label") },
  src: "/whats-new/10.9.0-send-to-comfyui",
  poster: "/whats-new/10.9.0-send-to-comfyui-poster.jpg",
  get description() { return tCurrent("feature.comfy.desc") },
  get videoLabel() { return tCurrent("feature.comfy.video") },
  get action() { return tCurrent("feature.comfy.action") },
  chapters: [
    { at: 0, get title() { return tCurrent("feature.comfy.c1.title") }, get body() { return tCurrent("feature.comfy.c1.body") } },
    {
      at: 6.5,
      get title() { return tCurrent("feature.comfy.c2.title") },
      get body() { return tCurrent("feature.comfy.c2.body") },
    },
    { at: 14, get title() { return tCurrent("feature.comfy.c3.title") }, get body() { return tCurrent("feature.comfy.c3.body") } },
    {
      at: 18,
      get title() { return tCurrent("feature.comfy.c4.title") },
      get body() { return tCurrent("feature.comfy.c4.body") },
    },
    { at: 28, get title() { return tCurrent("feature.comfy.c5.title") }, get body() { return tCurrent("feature.comfy.c5.body") } },
  ],
}

/** In tab order: the first one is the one the dialog opens on. */
export const FEATURE_VIDEOS: readonly FeatureVideo[] = [PACK, COMFYUI]

/** The chapter playing at `seconds`: the last one that has started (the first before any has). */
export function chapterAt(chapters: readonly Pick<FeatureChapter, "at">[], seconds: number): number {
  let index = 0
  chapters.forEach((c, i) => {
    if (seconds >= c.at) index = i
  })
  return index
}

/** How far through chapter `index` the playhead is, 0 to 1; the last chapter ends with the video. */
export function chapterProgress(chapters: readonly Pick<FeatureChapter, "at">[], index: number, seconds: number, duration: number): number {
  const start = chapters[index].at
  const end = chapters[index + 1]?.at ?? (Number.isFinite(duration) && duration > start ? duration : start + 1)
  return Math.min(1, Math.max(0, (seconds - start) / (end - start)))
}

/**
 * The dialog's buttons on tab `index`, besides Close. The tabs are a sequence: every tab but
 * the last offers only Next, so no feature's button closes the dialog before the rest have
 * been shown. The last tab opens its own feature, and also offers every earlier one.
 */
export type StepActions =
  | { kind: "next"; next: FeatureVideoId }
  | { kind: "try"; video: FeatureVideoId; others: FeatureVideoId[] }

export function stepActions(videos: readonly Pick<FeatureVideo, "id">[], index: number): StepActions {
  const last = videos.length - 1
  if (index < last) return { kind: "next", next: videos[index + 1].id }
  return { kind: "try", video: videos[last].id, others: videos.slice(0, last).map((v) => v.id) }
}

/** The tab a key moves to from `index` (arrows wrap, Home and End jump), or null for any other key. */
export function tabAfterKey(index: number, key: string, count: number): number | null {
  switch (key) {
    case "ArrowRight":
    case "ArrowDown":
      return (index + 1) % count
    case "ArrowLeft":
    case "ArrowUp":
      return (index - 1 + count) % count
    case "Home":
      return 0
    case "End":
      return count - 1
    default:
      return null
  }
}
