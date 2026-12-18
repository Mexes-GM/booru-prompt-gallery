'use client'

import * as React from 'react'
import {
  ThemeProvider as NextThemesProvider,
  type ThemeProviderProps,
} from 'next-themes'

// next-themes' pre-hydration inline <script> makes React 19 log two dev-only warnings that can't be fixed
// from here (next-themes#259, shadcn-ui/ui#10104); silence just those messages in development.
if (process.env.NODE_ENV !== 'production' && typeof window !== 'undefined') {
  const suppressedWarnings = [
    'Encountered a script tag while rendering',
    'flushSync was called from inside a lifecycle method',
  ]
  const originalConsoleError = console.error
  console.error = (...args: unknown[]) => {
    if (
      typeof args[0] === 'string' &&
      suppressedWarnings.some((warning) => (args[0] as string).includes(warning))
    ) {
      return
    }
    originalConsoleError(...args)
  }
}

export function ThemeProvider({ children, ...props }: ThemeProviderProps) {
  const [mounted, setMounted] = React.useState(false)

  React.useEffect(() => {
    setMounted(true)
  }, [])

  if (!mounted) {
    return <>{children}</>
  }

  return <NextThemesProvider {...props}>{children}</NextThemesProvider>
}
