import { Metadata } from "next"
import { AboutContent } from "./about-content"

export const metadata: Metadata = {
  title: "About",
  description:
    "Booru Prompt Gallery extracts and cleans booru tags into ready-to-use prompts for AI art models like Illustrious, Pony, and SDXL.",
}

export default function AboutPage() {
  return <AboutContent />
}
