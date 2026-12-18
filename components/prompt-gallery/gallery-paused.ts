"use client"

import { createContext, useContext } from "react"

/** True while a layer over the gallery (the pack builder) has it paused: parts
 *  that run on a timer read it and stop until the layer closes. */
export const GalleryPausedContext = createContext(false)

export function useGalleryPaused(): boolean {
  return useContext(GalleryPausedContext)
}
