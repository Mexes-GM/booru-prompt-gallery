"use client"

import { Button } from '@/components/ui/button'
import { AlertTriangle, Home } from 'lucide-react'
import { Alert, AlertDescription } from '@/components/ui/alert'
import Link from 'next/link'
import { tCurrent, useI18n } from '@/lib/i18n/use-i18n'

export default function AuthCodeErrorPage() {
  useI18n()
  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-background">
      <div className="max-w-md w-full space-y-6">
        <div className="text-center space-y-2">
          <div className="mx-auto h-16 w-16 rounded-full bg-destructive/10 flex items-center justify-center mb-4">
            <AlertTriangle className="h-8 w-8 text-destructive-text" />
          </div>
          <h1 className="text-2xl font-bold">{tCurrent("authError.title")}</h1>
        </div>

        <Alert variant="destructive">
          <AlertTriangle className="h-4 w-4" />
          <AlertDescription>
            {tCurrent("authError.desc")}
          </AlertDescription>
        </Alert>

        <div className="flex flex-col gap-2">
          <Button asChild className="w-full">
            <Link href="/">
              <Home className="h-4 w-4 mr-2" />
              {tCurrent("authError.home")}
            </Link>
          </Button>
        </div>

        <div className="text-center text-sm text-muted-foreground">
          <p>{tCurrent("authError.report")}</p>
        </div>
      </div>
    </div>
  )
}
