import * as React from "react"
import { useState, useEffect } from "react"
import { Input } from "@/components/ui/input"

interface DebouncedInputProps extends Omit<React.ComponentPropsWithoutRef<"input">, "value" | "onChange"> {
  value: string
  onChange: (value: string) => void
  debounceTime?: number
}

function useDebouncedInput(value: string, onChange: (value: string) => void, debounceTime: number) {
  const [internalValue, setInternalValue] = useState(value)

  useEffect(() => {
    setInternalValue(value)
  }, [value])

  useEffect(() => {
    const handler = setTimeout(() => {
      if (internalValue !== value) {
        onChange(internalValue)
      }
    }, debounceTime)

    return () => {
      clearTimeout(handler)
    }
  }, [internalValue, value, debounceTime, onChange])

  return { value: internalValue, onChange: (e: React.ChangeEvent<HTMLInputElement>) => setInternalValue(e.target.value) }
}

export function DebouncedInput({ 
  value, 
  onChange, 
  debounceTime = 500, 
  ...props 
}: DebouncedInputProps) {
  const debounced = useDebouncedInput(value, onChange, debounceTime)
  return <Input {...props} {...debounced} />
}

export function DebouncedHTMLInput({ 
  value, 
  onChange, 
  debounceTime = 500, 
  ...props 
}: Omit<React.InputHTMLAttributes<HTMLInputElement>, "value" | "onChange"> & { value: string; onChange: (value: string) => void; debounceTime?: number }) {
  const debounced = useDebouncedInput(value, onChange, debounceTime)
  return <input {...props} {...debounced} />
}
