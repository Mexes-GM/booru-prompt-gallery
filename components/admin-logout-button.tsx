'use client'

import { createClient } from '@/lib/supabase/client'
import { Button } from '@/components/ui/button'
import { LogOut } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { toast } from '@/hooks/use-toast'
import { toastError } from '@/lib/toast-error'
import { tCurrent, useI18n } from '@/lib/i18n/use-i18n'

export function LogoutButton() {
  useI18n()
  const router = useRouter()
  const supabase = createClient()

  const handleLogout = async () => {
    if (!supabase) return
    try {
      const { error } = await supabase.auth.signOut()
      if (error) throw error
      toast({
        title: tCurrent("admin.logout.successTitle"),
        description: tCurrent("admin.logout.successBody"),
      })
      router.refresh()
      router.push('/admin/login')
    } catch (error) {
      console.error("Logout error:", error)
      toastError({
        title: tCurrent("admin.logout.failedTitle"),
        description: tCurrent("admin.logout.failedBody"),
        errorSource: "admin_logout",
      })
    }
  }

  return (
    <Button 
      variant="ghost" 
      size="sm" 
      onClick={handleLogout} 
      className="text-muted-foreground hover:text-destructive-text hover:bg-destructive/10 transition-colors gap-2"
    >
      <LogOut className="h-4 w-4" />
      {tCurrent("admin.logout.button")}
    </Button>
  )
}
