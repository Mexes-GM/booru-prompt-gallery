import { tCurrent } from "@/lib/i18n/use-i18n"

export const VIEWER_TEXT = {
  get title() {
    return tCurrent("comfy.viewer.title")
  },
  get open() {
    return tCurrent("comfy.viewer.open")
  },
  get download() {
    return tCurrent("comfy.viewer.download")
  },
  get newTab() {
    return tCurrent("comfy.viewer.newTab")
  },
  get close() {
    return tCurrent("comfy.viewer.close")
  },
  get retry() {
    return tCurrent("comfy.viewer.retry")
  },
  get imageFailed() {
    return tCurrent("comfy.viewer.imageFailed")
  },
  get fileFailed() {
    return tCurrent("comfy.viewer.fileFailed")
  },
  get whatRan() {
    return tCurrent("comfy.viewer.whatRan")
  },
  get whatRanTitle() {
    return tCurrent("comfy.viewer.whatRanTitle")
  },
  get whatRanLoading() {
    return tCurrent("comfy.viewer.whatRanLoading")
  },
  get whatRanFailed() {
    return tCurrent("comfy.viewer.whatRanFailed")
  },
} as const
