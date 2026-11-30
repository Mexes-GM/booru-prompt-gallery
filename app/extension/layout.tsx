import type { Metadata } from "next"
import type React from "react"

export const metadata: Metadata = {
  title: "Booru Prompt Gallery - Pocket Extension",
  description: "A pocket version of Booru Prompt Gallery optimized for browser sidebars.",
}

// Adds `extension-mode` before paint so the sidebar iframe doesn't flash the full layout.
const extensionModeBootstrap = `(function () {
  try {
    document.documentElement.classList.add("extension-mode");
  } catch (e) {}
})();`

export default function ExtensionLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <>
      <script dangerouslySetInnerHTML={{ __html: extensionModeBootstrap }} />
      {children}
    </>
  )
}
