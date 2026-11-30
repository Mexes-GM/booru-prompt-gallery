import type { Metadata } from "next"
import PageClient from "./page-client"
import { VercelPauseCurtain } from "@/components/prompt-gallery/vercel-pause-curtain"

// Fully static, so "/" is served from the CDN without a function call.
export const dynamic = "force-static"

export const metadata: Metadata = {
  title: "Booru Prompt Gallery - By Mexes",
}

export default function DanbooruPromptGenerator() {
  // MAINTENANCE_MODE=1: proxy.ts blocks the other routes.
  if (process.env.MAINTENANCE_MODE === "1") {
    return <VercelPauseCurtain />
  }

  return <PageClient />
}
