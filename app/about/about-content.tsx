"use client"

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { tCurrent, useI18n } from "@/lib/i18n/use-i18n"
import type { MessageKey } from "@/lib/i18n"

function Feature({ title, body }: { title: MessageKey; body: MessageKey }) {
  return (
    <li>
      <strong>{tCurrent(title)}:</strong> {tCurrent(body)}
    </li>
  )
}

export function AboutContent() {
  useI18n()
  return (
    <main className="container mx-auto px-4 py-8 max-w-4xl">
      <h1 className="text-3xl font-bold mb-6">{tCurrent("about.title")}</h1>
      <div className="grid gap-6">
        <Card className="glass-effect">
          <CardHeader><CardTitle>{tCurrent("about.missionTitle")}</CardTitle></CardHeader>
          <CardContent className="space-y-4">
            <p>{tCurrent("about.mission1")}</p>
            <p>{tCurrent("about.mission2")}</p>
          </CardContent>
        </Card>
        <Card className="glass-effect">
          <CardHeader><CardTitle>{tCurrent("about.featuresTitle")}</CardTitle></CardHeader>
          <CardContent>
            <ul className="list-disc pl-6 space-y-2">
              <Feature title="about.f1Title" body="about.f1Body" />
              <Feature title="about.f2Title" body="about.f2Body" />
              <Feature title="about.f3Title" body="about.f3Body" />
              <Feature title="about.f4Title" body="about.f4Body" />
              <Feature title="about.f5Title" body="about.f5Body" />
              <Feature title="about.f6Title" body="about.f6Body" />
              <Feature title="about.f7Title" body="about.f7Body" />
              <Feature title="about.f8Title" body="about.f8Body" />
            </ul>
          </CardContent>
        </Card>
        <Card className="glass-effect">
          <CardHeader><CardTitle>{tCurrent("about.dataTitle")}</CardTitle></CardHeader>
          <CardContent>
            <p>
              {tCurrent("about.dataBefore")}{" "}
              <a href="https://huggingface.co/datasets/Mexes/danbooru-added-tags" target="_blank" rel="noopener noreferrer" className="underline underline-offset-2 hover:text-primary-text">Mexes/danbooru-added-tags</a>
              {tCurrent("about.dataMiddle")}{" "}
              <a href="https://huggingface.co/datasets/BootsofLagrangian/danbooru-multitier-captions-202606" target="_blank" rel="noopener noreferrer" className="underline underline-offset-2 hover:text-primary-text">BootsofLagrangian/danbooru-multitier-captions-202606</a>
              {tCurrent("about.dataAfter")}{" "}
              <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener noreferrer" className="underline underline-offset-2 hover:text-primary-text">CC BY 4.0</a>.
            </p>
          </CardContent>
        </Card>
        <Card className="glass-effect">
          <CardHeader><CardTitle>{tCurrent("about.creatorTitle")}</CardTitle></CardHeader>
          <CardContent className="flex items-center gap-4">
            <div>
              <p className="mb-2">
                {tCurrent("about.creatorBefore")} <strong>Mexes</strong> {tCurrent("about.creatorBody")}
              </p>
              <div className="flex gap-2">
                <Badge variant="outline">{tCurrent("about.developer")}</Badge>
                <Badge variant="outline">{tCurrent("about.aiArtist")}</Badge>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>
    </main>
  )
}
