import { Check, Mountain, Shirt, Smile, User } from "lucide-react"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import type { ClassifiedTags, TagCategory } from "@/lib/tag-classifier"
import { PROMPT_FORMATS, PROMPT_FORMAT_KEYS, type PromptFormat } from "@/lib/prompt/prompt-format"
import { preloadNaturalPrompt } from "@/lib/prompt/natural-prompt-loader"
import { cn } from "@/lib/utils"
import type { ReactNode } from "react"
import { useI18n } from "@/lib/i18n/use-i18n"
import type { MessageKey } from "@/lib/i18n"

interface CopyOptionsDropdownProps {
  classifiedTags: ClassifiedTags
  onCopyCategory: (category: TagCategory) => void
  disabled?: boolean
  /** The DropdownMenuTrigger child; each call site styles its own button. */
  trigger: ReactNode
  contentClassName?: string
  /** Adds "Copy as" items: the prompt in another format, once, without changing the setting. */
  copyAs?: {
    current: PromptFormat
    onSelect: (format: PromptFormat) => void
  }
  /** Adds "Send as" items above "Copy as" (ComfyUI mode). Uses copyAs's current format. */
  sendAs?: (format: PromptFormat) => void
}

const CATEGORY_ITEMS: { category: TagCategory; labelKey: MessageKey; Icon: typeof Mountain }[] = [
  { category: "scenery", labelKey: "copy.category.scenery", Icon: Mountain },
  { category: "pose", labelKey: "copy.category.pose", Icon: User },
  { category: "clothing", labelKey: "copy.category.clothing", Icon: Shirt },
  { category: "appearance", labelKey: "copy.category.appearance", Icon: Smile },
]

export function CopyOptionsDropdown({
  classifiedTags,
  onCopyCategory,
  disabled,
  trigger,
  contentClassName,
  copyAs,
  sendAs,
}: CopyOptionsDropdownProps) {
  const { t } = useI18n()
  const formatItems = (current: PromptFormat, onSelect: (format: PromptFormat) => void) =>
    PROMPT_FORMATS.map((format) => {
      const isCurrent = format === current
      return (
        <DropdownMenuItem
          key={format}
          onClick={() => onSelect(format)}
          // Warm the converter while the pointer or focus is on a text format.
          onFocus={format === "tags" ? undefined : preloadNaturalPrompt}
        >
          <Check className={cn("mr-2 h-4 w-4", !isCurrent && "invisible")} aria-hidden="true" />
          <span className="flex-1">
            {t(PROMPT_FORMAT_KEYS[format].label)}
            {isCurrent && <span className="sr-only">{" "}{t('copy.currentFormat')}</span>}
          </span>
          <span className="ml-3 text-xs text-muted-foreground">{t(PROMPT_FORMAT_KEYS[format].contents)}</span>
        </DropdownMenuItem>
      )
    })

  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild disabled={disabled}>
        {trigger}
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        // With Send as the menu is tall: it scrolls instead of running off short screens.
        className={cn(copyAs && "w-60 max-h-(--radix-dropdown-menu-content-available-height) overflow-y-auto", contentClassName)}
      >
        {copyAs ? (
          <>
            {sendAs && (
              <>
                <DropdownMenuLabel>{t('copy.sendAs')}</DropdownMenuLabel>
                {formatItems(copyAs.current, sendAs)}
                <DropdownMenuSeparator />
              </>
            )}
            <DropdownMenuLabel>{t('copy.copyAs')}</DropdownMenuLabel>
            {formatItems(copyAs.current, copyAs.onSelect)}
            <DropdownMenuSeparator />
            <DropdownMenuLabel>{t('copy.copyOnly')}</DropdownMenuLabel>
          </>
        ) : (
          <>
            <DropdownMenuLabel>{t('copy.options')}</DropdownMenuLabel>
            <DropdownMenuSeparator />
          </>
        )}
        {CATEGORY_ITEMS.map(({ category, labelKey, Icon }) => (
          <DropdownMenuItem key={category} onClick={() => onCopyCategory(category)}>
            <Icon className="mr-2 h-4 w-4" />
            <span className="flex-1">{t(labelKey)}</span>
            <span className="ml-2 text-xs tabular-nums text-muted-foreground bg-muted px-1.5 py-0.5 rounded-full min-w-[1.5rem] text-center">
              {classifiedTags[category].length}
            </span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
