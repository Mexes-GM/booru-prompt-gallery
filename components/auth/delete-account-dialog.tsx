"use client"

import { useState } from "react"
import { Loader2 } from "lucide-react"
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { createClient } from "@/lib/supabase/client"
import { toastError } from "@/lib/toast-error"
import { deleteAccount } from "@/app/actions/account"
import { clearCloudSyncedPreferences } from "@/hooks/use-preferences-sync"
import { useI18n } from "@/lib/i18n/use-i18n"
import { actionMessage } from "@/lib/i18n/action-message"

const CONFIRM_WORD = "DELETE"

export function DeleteAccountDialog({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const { t } = useI18n()
  const [confirmText, setConfirmText] = useState("")
  const [isDeleting, setIsDeleting] = useState(false)

  const handleOpenChange = (next: boolean) => {
    if (isDeleting) return
    if (!next) setConfirmText("")
    onOpenChange(next)
  }

  const handleDelete = async () => {
    setIsDeleting(true)
    const result = await deleteAccount()
    if (!result.success) {
      setIsDeleting(false)
      toastError({
        title: t('account.deleteFailedTitle'),
        description: actionMessage(result.message, 'account.deleteFailedBody'),
        errorSource: "account_delete",
      })
      return
    }
    // The server already removed the user; drop the now-dead local session
    // and this account's cached settings, then start fresh.
    await createClient()?.auth.signOut({ scope: "local" }).catch(() => {})
    clearCloudSyncedPreferences()
    window.location.assign("/")
  }

  return (
    <AlertDialog open={open} onOpenChange={handleOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t('account.deleteTitle')}</AlertDialogTitle>
          <AlertDialogDescription>
            {t('account.deleteDesc')}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <div className="space-y-2">
          <Label htmlFor="delete-confirm">
            {t('account.typeBefore')}<span className="font-mono font-semibold">{CONFIRM_WORD}</span>{t('account.typeAfter')}
          </Label>
          <Input
            id="delete-confirm"
            value={confirmText}
            onChange={(e) => setConfirmText(e.target.value)}
            autoComplete="off"
            disabled={isDeleting}
          />
        </div>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={isDeleting}>{t('common.cancel')}</AlertDialogCancel>
          <Button
            variant="destructive"
            onClick={handleDelete}
            disabled={confirmText !== CONFIRM_WORD || isDeleting}
          >
            {isDeleting ? <Loader2 className="h-4 w-4 animate-spin" /> : t('account.delete')}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
