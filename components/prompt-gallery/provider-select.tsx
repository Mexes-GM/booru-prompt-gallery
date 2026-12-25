"use client"

import { useState } from "react"
import { track } from "@/lib/analytics"
import { Check, ChevronDown } from "lucide-react"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogFooter,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogAction,
  AlertDialogCancel,
} from "@/components/ui/alert-dialog"
import type { BooruProvider } from "@/lib/api-client"
import { userPreferences } from "@/lib/storage"
import { shouldConfirmProvider, ADULT_ONLY_PROVIDER } from "@/lib/nsfw-consent"
import { cn } from "@/lib/utils"
import { useI18n } from "@/lib/i18n/use-i18n"

/** The boorus the gallery searches, in the order its menu lists them. */
export const PROVIDERS = ['danbooru', 'gelbooru', 'aibooru', 'rule34', 'e621', 'floofgens'] as const

export const PROVIDER_LABELS: Record<typeof PROVIDERS[number], string> = {
  danbooru: 'Danbooru',
  gelbooru: 'Gelbooru',
  aibooru: 'Aibooru',
  rule34: 'Rule34',
  e621: 'e621',
  floofgens: 'Floofgens',
}

interface ProviderSelectProps {
  booruProvider: BooruProvider
  setBooruProvider: (provider: BooruProvider) => void
  /** Called after the switch (the host leaves Favorites/History and tracks it). */
  onProviderChange: (provider: BooruProvider) => void
  className?: string
}

/** Booru provider picker, docked as the search input's prefix. */
export function ProviderSelect({ booruProvider, setBooruProvider, onProviderChange, className }: ProviderSelectProps) {
  const { t } = useI18n()
  // First switch to Rule34 (adult-only, can't be rating-filtered) asks for confirmation once.
  const [rule34DialogOpen, setRule34DialogOpen] = useState(false)
  const providerLabel = PROVIDER_LABELS[booruProvider as typeof PROVIDERS[number]] ?? booruProvider

  const applyProvider = (p: BooruProvider) => {
    setBooruProvider(p)
    onProviderChange(p)
    track('provider_changed', { provider: p })
  }

  const handleSelectProvider = (p: BooruProvider) => {
    if (p === booruProvider) return
    if (shouldConfirmProvider(p, userPreferences.getRule34Acknowledged())) {
      setRule34DialogOpen(true)
      return
    }
    applyProvider(p)
  }

  const confirmRule34 = () => {
    userPreferences.setRule34Acknowledged(true)
    applyProvider(ADULT_ONLY_PROVIDER as BooruProvider)
    setRule34DialogOpen(false)
    track('rule34_consent_confirmed')
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            data-tour="provider"
            aria-label={t('provider.aria', { provider: providerLabel })}
            className={cn(
              "flex h-full shrink-0 items-center gap-1.5 border-r border-input bg-muted/40 px-3 text-sm font-semibold text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
              className
            )}
          >
            {providerLabel}
            <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-48">
          <DropdownMenuLabel className="text-xs text-muted-foreground">{t('provider.searchFrom')}</DropdownMenuLabel>
          <DropdownMenuSeparator />
          {PROVIDERS.map((p) => (
            <DropdownMenuItem key={p} onSelect={() => handleSelectProvider(p)} className="justify-between cursor-pointer">
              {PROVIDER_LABELS[p]}
              {booruProvider === p && <Check className="h-4 w-4 text-primary-text" />}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>

      <AlertDialog open={rule34DialogOpen} onOpenChange={setRule34DialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('provider.rule34.title')}</AlertDialogTitle>
            <AlertDialogDescription>
              {t('provider.rule34.body')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel type="button">{t('common.cancel')}</AlertDialogCancel>
            <AlertDialogAction type="button" onClick={confirmRule34}>
              {t('provider.rule34.continue')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
