"use client"

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Button } from "@/components/ui/button"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { useState } from "react"
import { useUser } from "@/hooks/use-user"
import { LoginDialog } from "./login-dialog"
import { LogOut, User as UserIcon, Download, Trash2 } from "lucide-react"
import { toastError } from "@/lib/toast-error"
import { createClient } from "@/lib/supabase/client"
import { clearCloudSyncedPreferences } from "@/hooks/use-preferences-sync"
import { exportAccountData } from "@/app/actions/account"
import { DeleteAccountDialog } from "./delete-account-dialog"
import { useI18n } from "@/lib/i18n/use-i18n"
import { actionMessage } from "@/lib/i18n/action-message"

function downloadJson(filename: string, data: unknown) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" })
  const url = URL.createObjectURL(blob)
  const a = document.createElement("a")
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

export function UserNav() {
  const { user, loading } = useUser()
  const { t } = useI18n()
  const supabase = createClient()
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [isExporting, setIsExporting] = useState(false)

  if (!supabase) return null

  if (loading) {
    return <div className="h-9 w-9 rounded-full bg-muted animate-pulse" />
  }

  if (!user) {
    return (
      <LoginDialog>
        {/* The hover fill is clipped by its own wrapper rather than by the
            button, so the button's ::after can reach 44px on touch screens. */}
        {/* aria-label: on phones the button is icon-only, and hidden text names nothing. */}
        <Button variant="ghost" size="sm" aria-label={t('auth.signIn')} className="gap-2 relative group pointer-coarse:after:absolute pointer-coarse:after:-inset-x-0.5 pointer-coarse:after:-inset-y-1">
          <span className="absolute inset-0 overflow-hidden rounded-[inherit]" aria-hidden="true">
            <span className="absolute inset-0 bg-primary/10 translate-y-[100%] group-hover:translate-y-0 transition-transform duration-300" />
          </span>
          <UserIcon className="h-4 w-4 text-muted-foreground group-hover:text-primary-text transition-colors" aria-hidden="true" />
          <span className="hidden sm:inline font-medium text-muted-foreground group-hover:text-foreground transition-colors">{t('auth.signIn')}</span>
        </Button>
      </LoginDialog>
    )
  }

  const handleSignOut = async () => {
    try {
      const { error } = await supabase.auth.signOut()
      if (error) throw error
      // Don't leave this account's settings behind for whoever uses this
      // browser next (they'd see them, and the next sign-in would merge them).
      // A full reload resets every hook that already read them into state.
      clearCloudSyncedPreferences()
      window.location.assign("/")
    } catch (error) {
      console.warn("Logout error:", error)
      toastError({
        title: t('auth.signOutFailedTitle'),
        description: t('common.tryAgain'),
        errorSource: "user_logout",
      })
    }
  }

  const handleExport = async () => {
    setIsExporting(true)
    try {
      const result = await exportAccountData()
      if (!result.success) throw new Error(result.message)
      downloadJson(`booru-gallery-data-${new Date().toISOString().slice(0, 10)}.json`, result.data)
    } catch (error) {
      toastError({
        title: t('account.exportFailedTitle'),
        description: actionMessage(error instanceof Error ? error.message : null, 'account.exportFailedBody'),
        errorSource: "account_export",
      })
    } finally {
      setIsExporting(false)
    }
  }

  const initials = user.email
    ? user.email.slice(0, 2).toUpperCase()
    : "U"

  return (
    <>
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" className="relative h-9 w-9 rounded-full ring-offset-background transition-all hover:ring-2 hover:ring-primary/20 focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2">
          <Avatar className="h-9 w-9 border border-border/50">
            <AvatarImage src={user.user_metadata.avatar_url} alt={user.email || ""} />
            <AvatarFallback className="bg-primary/5 text-primary-text font-medium">{initials}</AvatarFallback>
          </Avatar>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-64 p-2" align="end" forceMount>
        <DropdownMenuLabel className="font-normal p-2">
          <div className="flex flex-col space-y-1">
            <p className="text-sm font-medium leading-none">{user.user_metadata.full_name || t('auth.user')}</p>
            <p className="text-xs leading-none text-muted-foreground">
              {user.email}
            </p>
          </div>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />

        <DropdownMenuItem onClick={handleExport} disabled={isExporting} className="cursor-pointer p-2">
          <Download className="mr-2 h-4 w-4" />
          <span>{isExporting ? t('account.preparingExport') : t('account.exportData')}</span>
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => setDeleteOpen(true)} className="cursor-pointer p-2 text-destructive-text focus:bg-destructive/5 focus:text-destructive-text">
          <Trash2 className="mr-2 h-4 w-4" />
          <span>{t('account.delete')}</span>
        </DropdownMenuItem>
        <DropdownMenuSeparator />

        <DropdownMenuItem onClick={handleSignOut} className="cursor-pointer p-2 text-destructive-text focus:bg-destructive/5 focus:text-destructive-text">
          <LogOut className="mr-2 h-4 w-4" />
          <span>{t('auth.signOut')}</span>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
    <DeleteAccountDialog open={deleteOpen} onOpenChange={setDeleteOpen} />
    </>
  )
}
