"use client"

import Link from "next/link"
import { Home, Search } from "lucide-react"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { tCurrent, useI18n } from "@/lib/i18n/use-i18n"

export function NotFoundContent() {
  useI18n()
  return (
    <main className="container mx-auto flex min-h-[70vh] max-w-2xl items-center justify-center px-4 py-8">
      <Card className="glass-effect w-full text-center">
        <CardHeader>
          <p className="text-6xl font-bold tracking-tight text-primary-text" aria-hidden="true">
            404
          </p>
          <CardTitle className="mt-2 text-2xl">{tCurrent("notFound.title")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-6">
          <p className="text-muted-foreground">{tCurrent("notFound.desc")}</p>
          <div className="flex flex-col items-center justify-center gap-3 sm:flex-row">
            <Button asChild>
              <Link href="/">
                <Home />
                {tCurrent("notFound.back")}
              </Link>
            </Button>
            <Button asChild variant="outline">
              <Link href="/about">
                <Search />
                {tCurrent("notFound.learn")}
              </Link>
            </Button>
          </div>
        </CardContent>
      </Card>
    </main>
  )
}
