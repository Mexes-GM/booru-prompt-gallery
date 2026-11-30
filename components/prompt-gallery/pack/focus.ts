/**
 * Keeping keyboard focus in place when the focused control goes away. Each helper runs after
 * React has committed the change, and only moves focus if it was actually lost.
 */
import type { SlotId } from "./slots"

const lost = () => {
  const active = document.activeElement
  return !active || active === document.body
}

/** Runs `fn` after the update that removed the focused control. */
export function afterUpdate(fn: () => void) {
  requestAnimationFrame(fn)
}

/** Puts focus back where it was before an action, otherwise in the field of the row it touched. */
export function restoreFocus(previous: Element | null, root: ParentNode | null | undefined, slot?: SlotId) {
  afterUpdate(() => {
    if (!lost()) return
    if (previous instanceof HTMLElement && previous.isConnected) previous.focus()
    else if (slot) root?.querySelector<HTMLInputElement>(`input[data-slot-entry="${slot}"]`)?.focus()
  })
}


/** Selector for the controls a chip row moves focus between. */
export const CHIP_ACTION = "[data-chip-action]"
