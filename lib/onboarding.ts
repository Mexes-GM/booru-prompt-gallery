/**
 * Shared by the two things that open on their own: the welcome tour
 * (components/prompt-gallery/main-tour.tsx) and the release dialog
 * (components/prompt-gallery/feature-intro.tsx). The tour runs on the first
 * visit; the dialog waits for a later one.
 */

/** Set once the welcome tour has started (it never auto-starts again). */
export const MAIN_TOUR_STORAGE_KEY = "booru_main_tour_done"
/** The same, for the extension's tour. */
export const EXTENSION_TOUR_STORAGE_KEY = "booru_extension_tour_done"

/** The site or the extension was already opened in this browser: one of the tours has started. */
export function hasVisitedBefore(): boolean {
  try {
    return [MAIN_TOUR_STORAGE_KEY, EXTENSION_TOUR_STORAGE_KEY].some((key) => localStorage.getItem(key) === "1")
  } catch {
    return false
  }
}

const OVERLAY_SELECTOR =
  '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"], [aria-expanded="true"], .react-joyride__overlay'

/**
 * A dialog, menu, popover, list or tour is on screen. Parts of the page that are
 * mounted but inert (a closed screen kept for its state) don't count.
 */
export function isOverlayOpen(): boolean {
  return Array.from(document.querySelectorAll(OVERLAY_SELECTOR)).some((el) => !el.closest("[inert]"))
}

/** Dev-only `/?feature-intro`: shows the release dialog right away and nothing else. */
export function isFeatureIntroPreview(): boolean {
  return process.env.NODE_ENV !== "production" && new URLSearchParams(window.location.search).has("feature-intro")
}
