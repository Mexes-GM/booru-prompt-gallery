"use client"

import { useEffect, useState } from "react"

interface ClientFormattedDateProps {
  timestamp: number | string | Date
  className?: string
}

/** Formats only after mount: the server's locale/timezone differs from the browser's and would break hydration. */
export function ClientFormattedDate({ timestamp, className }: ClientFormattedDateProps) {
  const [formatted, setFormatted] = useState("")

  useEffect(() => {
    setFormatted(new Date(timestamp).toLocaleString())
  }, [timestamp])

  return <span className={className}>{formatted}</span>
}
