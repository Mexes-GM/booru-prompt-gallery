'use client'

import { useState, useRef } from 'react'
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Card, CardHeader, CardTitle, CardContent, CardDescription, CardFooter } from "@/components/ui/card"
import { useRouter } from 'next/navigation'
import { Lock, AlertCircle, ArrowRight, Loader2, Mail } from 'lucide-react'
import { motion } from 'framer-motion'
import { cn } from "@/lib/utils"
import { createClient } from '@/lib/supabase/client'
import { tCurrent, useI18n } from '@/lib/i18n/use-i18n'
import { Label } from '@/components/ui/label'

export default function AdminLoginPage() {
  useI18n()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [isLoading, setIsLoading] = useState(false)
  const [isMagicLinkSent, setIsMagicLinkSent] = useState(false)
  const [otpCode, setOtpCode] = useState('')
  const rateLimitResetRef = useRef<number | null>(null)
  const router = useRouter()
  const supabase = createClient()

  const handleRateLimit = (remaining: number, reset: number) => {
    if (remaining <= 0) {
      rateLimitResetRef.current = reset
      setTimeout(() => { rateLimitResetRef.current = null }, reset - Date.now())
    }
  }

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!supabase) return

    const isRateLimited = rateLimitResetRef.current !== null && Date.now() < rateLimitResetRef.current
    if (isRateLimited) {
      setError(tCurrent('admin.login.tooMany'))
      return
    }
    
    setIsLoading(true)
    setError('')

    try {
      if (password) {
        const { error: signInError } = await supabase.auth.signInWithPassword({
          email,
          password,
        })

        if (signInError) {
          if (signInError.message.includes('Invalid login credentials')) {
            throw new Error(tCurrent('admin.login.invalidCredentials'))
          }
          if (signInError.message.includes('rate limit')) {
            throw new Error(tCurrent('admin.login.tooMany'))
          }
          throw signInError
        }
        
        router.refresh()
        router.push('/admin')
      } else {
        const { error: magicLinkError } = await supabase.auth.signInWithOtp({
          email,
          options: {
            emailRedirectTo: `${window.location.origin}/auth/callback?next=/admin`,
            shouldCreateUser: false,
          }
        })
        
        if (magicLinkError) {
          if (magicLinkError.message.includes('rate limit')) {
            throw new Error(tCurrent('admin.login.tooManyMagic'))
          }
          throw magicLinkError
        }
        
        setIsMagicLinkSent(true)
      }

    } catch (err) {
      const message = err instanceof Error ? err.message : ''
      const known = [
        tCurrent('admin.login.invalidCredentials'),
        tCurrent('admin.login.tooMany'),
        tCurrent('admin.login.tooManyMagic'),
      ].includes(message)
      setError(known ? message : tCurrent('admin.login.authFailed'))
    } finally {
      setIsLoading(false)
    }
  }

  const handleVerifyCode = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!supabase) return
    setIsLoading(true)
    setError('')

    try {
      const { error: verifyError } = await supabase.auth.verifyOtp({
        email,
        token: otpCode,
        type: 'email',
      })

      if (verifyError) {
        if (verifyError.message.includes('rate limit')) {
          throw new Error(tCurrent('admin.login.tooMany'))
        }
        throw new Error(tCurrent('admin.login.invalidCode'))
      }

      router.refresh()
      router.push('/admin')
    } catch (err) {
      setError(tCurrent('admin.login.verificationFailed'))
    } finally {
      setIsLoading(false)
    }
  }

  if (!supabase) {
    return (
      <div className="flex min-h-screen w-full items-center justify-center bg-background px-4">
        <Card className="w-full max-w-sm">
          <CardHeader>
            <CardTitle>{tCurrent('admin.login.unavailable')}</CardTitle>
            <CardDescription>
              {tCurrent('admin.login.unavailableDesc')}
            </CardDescription>
          </CardHeader>
        </Card>
      </div>
    )
  }

  if (isMagicLinkSent) {
    return (
      <div className="relative flex min-h-screen w-full items-center justify-center overflow-hidden bg-background">
        <Card className="w-full max-w-sm">
          <CardHeader>
            <CardTitle>{tCurrent('admin.login.checkEmail')}</CardTitle>
            <CardDescription>
              {tCurrent('admin.login.sent', { email })}
            </CardDescription>
          </CardHeader>
          <form onSubmit={handleVerifyCode}>
            <CardContent className="space-y-2">
              <Label htmlFor="otp">{tCurrent('admin.login.otp')}</Label>
              <Input
                id="otp"
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9]*"
                maxLength={10}
                placeholder="123456"
                value={otpCode}
                onChange={(e) => {
                  setOtpCode(e.target.value.replace(/\D/g, ''))
                  setError('')
                }}
                disabled={isLoading}
                className="h-11 text-center font-mono text-lg tracking-[0.4em]"
                autoFocus
              />
              {error && (
                <div className="flex items-center gap-2 text-sm text-destructive-text bg-destructive/10 p-3 rounded-md">
                  <AlertCircle className="h-4 w-4" />
                  <p>{error}</p>
                </div>
              )}
            </CardContent>
            <CardFooter className="flex flex-col gap-2 pt-4">
              <Button type="submit" className="w-full h-11" disabled={isLoading || otpCode.length < 6}>
                {isLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : tCurrent('admin.login.verifyCode')}
              </Button>
              <Button
                type="button"
                variant="outline"
                className="w-full"
                onClick={() => {
                  setIsMagicLinkSent(false)
                  setOtpCode('')
                  setError('')
                }}
              >
                {tCurrent('admin.login.backToLogin')}
              </Button>
            </CardFooter>
          </form>
        </Card>
      </div>
    )
  }

  return (
    <div className="relative flex min-h-screen w-full items-center justify-center overflow-hidden bg-background">
      <div className="absolute inset-0 z-0">
        <div className="absolute top-0 left-1/4 h-96 w-96 rounded-full bg-primary/10 blur-3xl opacity-50" />
        <div className="absolute bottom-0 right-1/4 h-96 w-96 rounded-full bg-secondary/10 blur-3xl opacity-50" />
        <div className="absolute inset-0 bg-[url('/grid.svg')] bg-center [mask-image:linear-gradient(180deg,white,rgba(255,255,255,0))]" />
      </div>

      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5, type: "spring", stiffness: 100 }}
        className="z-10 w-full max-w-sm px-4"
      >
        <Card className="border-border/50 bg-background/60 backdrop-blur-xl shadow-2xl">
          <CardHeader className="space-y-1 text-center pb-8">
            <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-primary/10">
              <Lock className="h-6 w-6 text-primary-text" />
            </div>
            <CardTitle className="text-2xl font-bold tracking-tight">{tCurrent('admin.login.title')}</CardTitle>
            <CardDescription>
              {tCurrent('admin.login.subtitle')}
            </CardDescription>
          </CardHeader>
          <form onSubmit={handleLogin}>
            <CardContent className="space-y-4">

              <div className="space-y-2">
                <Label htmlFor="email">{tCurrent('admin.login.email')}</Label>
                <div className="relative group">
                  <Input
                    id="email"
                    type="email"
                    placeholder="name@example.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    disabled={isLoading}
                    className="pl-10"
                    required
                  />
                  <Mail className="absolute left-3 top-3.5 h-4 w-4 text-muted-foreground group-focus-within:text-primary-text transition-colors" />
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label htmlFor="password">{tCurrent('admin.login.password')}</Label>
                </div>
                <div className="relative group">
                  <Input
                    id="password"
                    type="password"
                    placeholder={tCurrent('admin.login.magicPlaceholder')}
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value)
                      setError('')
                    }}
                    disabled={isLoading}
                    className={cn(
                      "pl-10 h-11 bg-muted/30 border-border/50 transition-all focus:bg-background",
                      error && "border-destructive/50 focus:border-destructive"
                    )}
                  />
                  <Lock className="absolute left-3 top-3.5 h-4 w-4 text-muted-foreground group-focus-within:text-primary-text transition-colors" />
                </div>
              </div>

              <motion.div
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: error ? 'auto' : 0, opacity: error ? 1 : 0 }}
                className="overflow-hidden"
              >
                <div className="flex items-center gap-2 text-sm text-destructive-text bg-destructive/10 p-3 rounded-md">
                  <AlertCircle className="h-4 w-4" />
                  <p>{error}</p>
                </div>
              </motion.div>
            </CardContent>
            <CardFooter className="pt-4">
              <Button
                className="w-full h-11 group relative overflow-hidden"
                type="submit"
                disabled={isLoading || !email}
              >
                {isLoading ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <span className="flex items-center gap-2">
                    {tCurrent(password ? 'admin.login.signIn' : 'admin.login.sendMagic')}
                    <ArrowRight className="h-4 w-4 group-hover:translate-x-1 transition-transform" />
                  </span>
                )}
              </Button>
            </CardFooter>
          </form>
        </Card>
      </motion.div>
    </div>
  )
}
