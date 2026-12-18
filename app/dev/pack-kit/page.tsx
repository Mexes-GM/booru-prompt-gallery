import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { PackKitPreview } from "./preview"

export const metadata: Metadata = {
  title: "Pack kit",
  robots: { index: false, follow: false },
}

// Dev-only preview of the components/prompt-gallery/pack components.
export default function PackKitPage() {
  if (process.env.NODE_ENV === "production") notFound()
  return <PackKitPreview />
}
