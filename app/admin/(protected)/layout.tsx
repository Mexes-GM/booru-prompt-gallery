import { createClient } from "@/lib/supabase/server"
import { redirect } from "next/navigation"
import { isAdminMfaRequired } from "@/lib/auth/mfa"
import { hasAal2 } from "@/lib/auth/authorization"

import { LogoutButton } from "@/components/admin-logout-button"
import { AdminNav } from "@/components/admin/admin-nav"

export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode
}) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()

  if (!user) {
    return redirect('/admin/login')
  }

  const { data: profile } = await supabase
    .from('profiles')
    .select('role')
    .eq('id', user.id)
    .single()

  if (profile?.role !== 'admin') {
     return redirect('/')
  }

  if (isAdminMfaRequired() && !(await hasAal2())) {
    return redirect('/admin/mfa')
  }

  return (
    <div className="flex min-h-screen flex-col">
      <header className="flex h-16 shrink-0 items-center gap-2 border-b px-4 justify-between">
        <AdminNav />
        <LogoutButton />
      </header>
      <div className="flex flex-1 flex-col gap-4 p-4 pt-0">
        {children}
      </div>
    </div>
  )
}
