"use client"

import { SCALE_CONFIG } from "@/components/scale-config"
import { HeroText } from "@/components/prompt-gallery/hero-text"
import { HERO_GRID_CLASS } from "@/components/prompt-gallery/hero-layout"
import { useI18n } from "@/lib/i18n/use-i18n"

/**
 * Server-rendered loading shell shown while the client-only PromptGallery loads.
 * It follows the live page's layout so the swap moves little, and uses the real
 * HeroText (its pitch paragraph is the LCP element, so it paints at TTFB).
 * The slow/failed notes are CSS-driven, so they work before hydration.
 */

const GRID_CELLS = 12

// Slow-load note at ~4s, then replaced by the failure message at 15s. Only delays,
// no durations: the global reduced-motion rule shortens durations but not delays.
const SHELL_TIMERS_CSS = `
@keyframes shell-show{to{visibility:visible}}
@keyframes shell-hide{to{visibility:hidden}}
.shell-slow{visibility:hidden;animation:shell-show 0s 4s forwards,shell-hide 0s 15s forwards}
.shell-failed{visibility:hidden;animation:shell-show 0s 15s forwards}
`

const block = "rounded-md border border-border/70 bg-muted/60"

export function AppShell() {
  const { t } = useI18n()
  return (
    <div className="relative min-h-screen bg-background">
      <style>{SHELL_TIMERS_CSS}</style>

      {/* Mirrors SiteCornerMenu. */}
      <div aria-hidden="true" className="absolute right-4 top-3 z-30 flex items-center gap-1 sm:right-6 sm:top-4">
        <div className={`h-10 w-[93px] rounded-full ${block}`} />
        <div className={`h-10 w-10 sm:w-[104px] ${block}`} />
        <div className="h-10 w-10 rounded-md" />
      </div>

      <main id="main-content" aria-busy="true" className="container mx-auto px-4 py-4 sm:py-8">
        <p role="status" className="sr-only">
          {t('appShell.loadingAria')}
        </p>

        <div className="w-full max-w-6xl mx-auto mb-4 sm:mb-8 space-y-4 sm:space-y-6">
          <div className={HERO_GRID_CLASS}>
            <HeroText />

            <div aria-hidden="true">
              <div
                className={`flex min-h-11 items-center px-4 text-sm text-muted-foreground sm:hidden ${block}`}
              >
                {t('hero.showSpecimen')}
              </div>
              <div className={`hidden h-[217px] sm:block ${block}`} />
            </div>
          </div>

          {/* mt-14 leaves room for the folder tabs, as on the live page. */}
          <div aria-hidden="true" className="relative !mt-14 rounded-xl border border-border bg-card/60">
            <div className="absolute bottom-full inset-x-3 sm:inset-x-6 mb-px flex items-end justify-between gap-2">
              <div className={`h-9 w-28 rounded-b-none ${block}`} />
              <div className="flex gap-2">
                <div className={`h-9 w-20 rounded-b-none ${block}`} />
                <div className={`hidden h-9 w-20 rounded-b-none sm:block ${block}`} />
              </div>
            </div>
            <div className="space-y-5 p-4 sm:p-6">
              <div className="space-y-2">
                <div className={`h-11 ${block}`} />
                <div className="h-5 w-2/3 rounded-md bg-muted/40" />
                <div className="h-5 w-1/2 rounded-md bg-muted/40 sm:hidden" />
              </div>
              <div className={`h-10 sm:hidden ${block}`} />
              <div className="flex flex-wrap gap-2">
                <div className={`h-10 w-24 ${block}`} />
                <div className={`h-10 w-24 ${block}`} />
                <div className={`h-10 w-24 ${block}`} />
              </div>
              <div className="grid gap-3 md:grid-cols-2">
                <div className={`h-24 md:h-[69px] ${block}`} />
                <div className={`h-24 md:h-[69px] ${block}`} />
              </div>
            </div>
          </div>
        </div>

        <div
          aria-hidden="true"
          className="grid grid-cols-2 gap-4 sm:[grid-template-columns:repeat(auto-fill,minmax(var(--shell-col),1fr))]"
          style={{ "--shell-col": `${SCALE_CONFIG.medium.minColumnWidth}px` } as React.CSSProperties}
        >
          {Array.from({ length: GRID_CELLS }).map((_, i) => (
            <div key={i} className="overflow-hidden rounded-lg border border-border/70">
              <div className="aspect-[3/4] bg-muted/60" />
              <div
                className="flex flex-col justify-between gap-2 p-2"
                style={{ height: SCALE_CONFIG.medium.footerHeight }}
              >
                <div className="flex-1 rounded-md bg-muted/40" />
                <div className="h-8 w-20 rounded-md bg-muted/60" />
              </div>
            </div>
          ))}
        </div>
      </main>

      <div className="pointer-events-none fixed inset-x-4 bottom-4 flex justify-center">
        <p
          className="shell-slow rounded-md border border-border bg-card px-3 py-2 text-sm text-muted-foreground shadow-sm"
        >
          {t('appShell.slow')}
        </p>
        <p
          role="alert"
          className="shell-failed pointer-events-auto absolute rounded-md border border-border bg-card px-3 py-2 text-sm text-foreground shadow-sm"
        >
          {t('appShell.failedBefore')}
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- a full reload is the point */}
          <a href="/" className="font-medium underline underline-offset-4">
            {t('appShell.failedLink')}
          </a>
          {t('appShell.failedAfter')}
        </p>
      </div>
    </div>
  )
}
