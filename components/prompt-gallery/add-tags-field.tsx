"use client"

/** Inline "Add" editor for Pack Builder chips: tag autocomplete, Add, optional Done, refused-tags note. */
import { useId, useState } from "react"
import { Button } from "@/components/ui/button"
import { TagAutocompleteTextarea } from "./tag-autocomplete-textarea"
import { tCurrent, useI18n } from "@/lib/i18n/use-i18n"

export function AddTagsField({
  label,
  labelHidden = false,
  onAdd,
  onDone,
  refusedMessage,
  placeholder = tCurrent("tags.addPlaceholder"),
  autoFocus = true,
}: {
  label: string
  /** Label for screen readers only. */
  labelHidden?: boolean
  /** Returns true when some tags were refused (people counts). */
  onAdd: (text: string) => boolean
  /** Without it there is no Done button. */
  onDone?: () => void
  refusedMessage?: string
  placeholder?: string
  autoFocus?: boolean
}) {
  useI18n()
  const id = useId()
  const [draft, setDraft] = useState("")
  const [refused, setRefused] = useState(false)
  const submit = () => {
    if (!draft.trim()) return
    setRefused(onAdd(draft))
    setDraft("")
  }
  return (
    <div className="space-y-1">
      <label htmlFor={id} className={labelHidden ? "sr-only" : "text-xs font-medium text-muted-foreground"}>
        {label}
      </label>
      <div className="flex items-start gap-1.5">
        <TagAutocompleteTextarea
          id={id}
          value={draft}
          onValueChange={(value) => {
            setDraft(value)
            setRefused(false)
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.defaultPrevented) {
              e.preventDefault()
              submit()
            }
          }}
          placeholder={placeholder}
          rows={1}
          autoFocus={autoFocus}
          onFocus={autoFocus ? (e) => e.currentTarget.scrollIntoView({ block: "center", behavior: "smooth" }) : undefined}
          className="text-xs font-mono min-h-[2.25rem] h-9 resize-none py-2"
        />
        <Button type="button" variant="outline" size="sm" onClick={submit} disabled={!draft.trim()} className="h-9 pointer-coarse:h-11 text-xs">
          {tCurrent("tags.add")}
        </Button>
        {onDone && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              setDraft("")
              setRefused(false)
              onDone()
            }}
            className="h-9 pointer-coarse:h-11 text-xs"
          >
            {tCurrent("tags.done")}
          </Button>
        )}
      </div>
      {refused && refusedMessage && (
        <p className="text-xs text-warning-text" role="status">{refusedMessage}</p>
      )}
    </div>
  )
}
