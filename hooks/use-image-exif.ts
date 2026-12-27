'use client'

import { useState, useCallback } from 'react'
import piexif from 'piexifjs'
import { useI18n } from '@/lib/i18n/use-i18n'
import { extractPNGMetadata } from '@/lib/png-metadata'

export interface ExifExtractionResult {
  success: boolean
  prompt?: string
  metadata?: Record<string, string>
  fileInfo?: {
    name: string
    type: string
    size: number
  }
  error?: string
}

export interface UseImageExifOptions {
  onSuccess?: (result: ExifExtractionResult) => void
  onError?: (error: string) => void
}

/** Handles image drops/uploads and extracts the prompt metadata (PNG, JPEG, WebP). */
export function useImageExif(options: UseImageExifOptions = {}) {
  const { t } = useI18n()
  const [isLoading, setIsLoading] = useState(false)
  const [isDragActive, setIsDragActive] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const extractExif = useCallback(
    async (file: File): Promise<ExifExtractionResult | null> => {
      const fail = (message: string) => {
        setError(message)
        options.onError?.(message)
      }

      const allowedMimeTypes = ['image/png', 'image/jpeg', 'image/webp']
      if (!allowedMimeTypes.includes(file.type)) {
        fail(t('exif.unsupportedType'))
        return null
      }

      const maxSize = 50 * 1024 * 1024
      if (file.size > maxSize) {
        fail(t('exif.tooLarge'))
        return null
      }

      setIsLoading(true)
      setError(null)

      try {
        const buffer = await file.arrayBuffer()
        const uint8Array = new Uint8Array(buffer)
        const exifMetadata: Record<string, string> = {}

        const isPNG =
          uint8Array.length > 8 &&
          uint8Array[0] === 0x89 &&
          uint8Array[1] === 0x50 &&
          uint8Array[2] === 0x4e &&
          uint8Array[3] === 0x47

        if (!isPNG) {
          try {
            // Only the first 1MB, to avoid call stack limits and excessive memory use
            const chunk = uint8Array.slice(0, Math.min(uint8Array.length, 1024 * 1024))

            let binaryString = ''
            const len = chunk.byteLength
            for (let i = 0; i < len; i++) {
              binaryString += String.fromCharCode(chunk[i])
            }

            const exifDict = piexif.load(binaryString)

            const exifFieldsToCheck = [
              [piexif.ImageIFD.ImageDescription, 'description'],
              [piexif.ImageIFD.XPComment, 'userComment'],
              [piexif.ImageIFD.XPKeywords, 'keywords'],
              [37510, 'comment'], // UserComment is 37510
            ]

            for (const [tag, key] of exifFieldsToCheck) {
              let value = null
              if (exifDict['0th'] && exifDict['0th'][tag as number]) {
                value = exifDict['0th'][tag as number]
              } else if (exifDict['Exif'] && exifDict['Exif'][tag as number]) {
                value = exifDict['Exif'][tag as number]
              }

              if (value) {
                let strValue = Array.isArray(value) ? value[0] : value

                if (typeof strValue === 'string') {
                  strValue = strValue.replace(/^(UNICODE|ASCII)\x00+/ig, '')
                  strValue = strValue.replace(/\x00/g, '')
                  exifMetadata[key] = strValue.trim()
                }
              }
            }
          } catch (exifError) {
            console.debug('EXIF parsing failed')
          }
        }

        if (isPNG || file.type === 'image/png') {
          try {
            const pngMetadata = extractPNGMetadata(uint8Array)
            Object.assign(exifMetadata, pngMetadata)
          } catch (pngError) {
            console.debug('PNG metadata extraction failed:', pngError)
          }
        }

        let foundPrompt =
          exifMetadata.prompt ||
          exifMetadata.parameters ||
          exifMetadata.comment ||
          exifMetadata.userComment ||
          exifMetadata.description ||
          ''

        if (foundPrompt) {
          const negMatch = foundPrompt.match(/negative prompt:/i)
          if (negMatch && negMatch.index !== undefined) {
            foundPrompt = foundPrompt.substring(0, negMatch.index).trim()
          }
          const stepsMatch = foundPrompt.match(/\nsteps:/i)
          if (stepsMatch && stepsMatch.index !== undefined) {
            foundPrompt = foundPrompt.substring(0, stepsMatch.index).trim()
          }
        }

        const result: ExifExtractionResult = {
          success: true,
          prompt: foundPrompt,
          metadata: exifMetadata,
          fileInfo: {
            name: file.name,
            type: file.type,
            size: file.size,
          },
        }

        if (!result.prompt || result.prompt.trim() === '') {
          fail(t('exif.noPrompt'))
        }

        options.onSuccess?.(result)
        return result
      } catch {
        fail(t('exif.unknownError'))
        return null
      } finally {
        setIsLoading(false)
      }
    },
    [options, t]
  )

  const handleDragEnter = useCallback(
    (e: React.DragEvent<HTMLDivElement>) => {
      e.preventDefault()
      e.stopPropagation()
      setIsDragActive(true)
    },
    []
  )

  const handleDragLeave = useCallback(
    (e: React.DragEvent<HTMLDivElement>) => {
      e.preventDefault()
      e.stopPropagation()
      setIsDragActive(false)
    },
    []
  )

  const handleDragOver = useCallback((e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault()
    e.stopPropagation()
  }, [])

  const handleDrop = useCallback(
    async (e: React.DragEvent<HTMLDivElement>) => {
      e.preventDefault()
      e.stopPropagation()
      setIsDragActive(false)

      const files = e.dataTransfer.files
      if (files.length === 0) return

      const file = files[0]
      await extractExif(file)
    },
    [extractExif]
  )

  const handleFileInputChange = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const files = e.currentTarget.files
      if (!files || files.length === 0) return

      const file = files[0]
      await extractExif(file)
    },
    [extractExif]
  )

  return {
    isLoading,
    isDragActive,
    error,
    extractExif,
    handleDragEnter,
    handleDragLeave,
    handleDragOver,
    handleDrop,
    handleFileInputChange,
    clearError: () => setError(null),
  }
}
