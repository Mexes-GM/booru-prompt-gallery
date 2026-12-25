"use client"

import dynamic from "next/dynamic"
import { AppShell } from "@/components/prompt-gallery/app-shell"
import { prefetchFirstPostsPage } from "@/lib/booru/posts-prefetch"
import { loadStoredLocale } from "@/lib/i18n/use-i18n"

// With the visitor's language, so the gallery doesn't open in English and then switch.
const loadGallery = () =>
  Promise.all([import("@/components/prompt-gallery/gallery-root"), loadStoredLocale()]).then(([mod]) => mod)

// Runs when this chunk loads, before the gallery chunk below is even requested.
prefetchFirstPostsPage()

// Starts the gallery's chunks as soon as this chunk runs instead of when the
// page first renders. Not preloaded from the HTML on purpose: there they
// compete with the page's own scripts for the first paint.
if (typeof window !== "undefined") void loadGallery()

const GalleryRoot = dynamic(
  () => loadGallery().then((mod) => mod.GalleryRoot),
  {
    ssr: false,
    loading: () => <AppShell />,
  },
)

export default function PageClient() {
  return <GalleryRoot />
}
