"use client"

import { ChevronDown, Globe } from "lucide-react"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { isLocale, LOCALES, LOCALE_NAMES } from "@/lib/i18n"
import { useI18n } from "@/lib/i18n/use-i18n"

/**
 * Top-right language dropdown. Every entry of LOCALES is listed here
 * automatically, so adding a language does not touch this component.
 */
export function LanguageMenu() {
  const { t, locale, setLocale } = useI18n()

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          aria-label={`${t("language.label")}: ${LOCALE_NAMES[locale]}`}
          className="relative h-9 gap-1.5 px-2 focus-ring pointer-coarse:after:absolute pointer-coarse:after:-inset-0.5"
        >
          <Globe className="h-4 w-4" aria-hidden="true" />
          <span className="hidden text-sm font-medium sm:inline">{LOCALE_NAMES[locale]}</span>
          <ChevronDown className="hidden h-3.5 w-3.5 text-muted-foreground sm:block" aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-44">
        <DropdownMenuLabel>{t("language.label")}</DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuRadioGroup
          value={locale}
          onValueChange={(value) => {
            if (isLocale(value)) setLocale(value)
          }}
        >
          {LOCALES.map((code) => (
            <DropdownMenuRadioItem key={code} value={code} className="cursor-pointer">
              {LOCALE_NAMES[code]}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
