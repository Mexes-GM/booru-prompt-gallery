'use client'

import { useState } from "react"
import { Button } from "@/components/ui/button"
import { ClipboardCheck } from "lucide-react"
import { useRouter } from "next/navigation"
import { QuickReviewModal } from "@/components/quick-review-modal"
import { tCurrent, useI18n } from "@/lib/i18n/use-i18n"

export function QuickReviewButton() {
  useI18n()
  const [open, setOpen] = useState(false)
  const router = useRouter()

  return (
    <>
      <Button onClick={() => setOpen(true)} className="gap-2">
        <ClipboardCheck className="h-4 w-4" />
        {tCurrent("admin.review.button")}
      </Button>
      <QuickReviewModal
        open={open}
        onOpenChange={(val) => {
          setOpen(val)
          // Refresh on close only: refreshing per decision re-runs the server component mid-session.
          if (!val) router.refresh()
        }}
      />
    </>
  )
}
