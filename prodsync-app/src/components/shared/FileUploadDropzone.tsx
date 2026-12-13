import { useEffect, useMemo, useRef, useState } from 'react'
import { ImagePlus, RefreshCw, Trash2, UploadCloud } from 'lucide-react'
import { cn } from '@/utils'

const DEFAULT_ALLOWED_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
]

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

export function FileUploadDropzone({
  file,
  onChange,
  accept = 'image/png,image/jpeg,image/webp,image/heic,image/heif',
  allowedMimeTypes = DEFAULT_ALLOWED_TYPES,
  maxSizeMb = 10,
  disabled = false,
  error,
  onValidationError,
  helperText = 'PNG, JPG, WEBP or HEIC up to 10 MB',
}: {
  file: File | null
  onChange: (file: File | null) => void
  accept?: string
  allowedMimeTypes?: string[]
  maxSizeMb?: number
  disabled?: boolean
  error?: string | null
  onValidationError?: (message: string | null) => void
  helperText?: string
}) {
  const inputRef = useRef<HTMLInputElement | null>(null)
  const [isDragging, setIsDragging] = useState(false)
  const [localError, setLocalError] = useState<string | null>(null)

  const previewUrl = useMemo(() => {
    if (!file) return null
    return URL.createObjectURL(file)
  }, [file])

  useEffect(() => {
    return () => {
      if (previewUrl) {
        URL.revokeObjectURL(previewUrl)
      }
    }
  }, [previewUrl])

  function validateAndAssign(candidate: File | null) {
    if (!candidate) return

    const maxBytes = maxSizeMb * 1024 * 1024
    const normalizedType = candidate.type.toLowerCase()
    const isImageExtension = /\.(png|jpe?g|webp|heic|heif)$/i.test(candidate.name)
    const isVideoExtension = /\.(mp4|mov|webm)$/i.test(candidate.name)
    const isDocExtension = /\.(pdf|docx?|xlsx?|csv|txt)$/i.test(candidate.name)
    const allowsPdf = allowedMimeTypes.includes('application/pdf')
    const allowsVideo = allowedMimeTypes.some((m) => m.startsWith('video/'))

    const extensionAccepted =
      isImageExtension || (allowsPdf && isDocExtension) || (allowsVideo && isVideoExtension)

    if (
      normalizedType &&
      !allowedMimeTypes.includes(normalizedType) &&
      !extensionAccepted
    ) {
      const msg = allowsPdf
        ? 'Unsupported file format. Upload a PDF, document, or image.'
        : 'Unsupported file format. Upload a supported image or media file.'
      setLocalError(msg)
      onValidationError?.(msg)
      return
    }

    if (candidate.size > maxBytes) {
      const msg = `File exceeds the ${maxSizeMb} MB limit.`
      setLocalError(msg)
      onValidationError?.(msg)
      return
    }

    setLocalError(null)
    onValidationError?.(null)
    onChange(candidate)
  }

  const displayedError = error || localError

  return (
    <div className="space-y-1.5">
      <input
        ref={inputRef}
        type="file"
        accept={accept}
        disabled={disabled}
        className="hidden"
        onChange={(event) => {
          const picked = event.target.files?.[0] ?? null
          validateAndAssign(picked)
          event.target.value = ''
        }}
      />

      {!file ? (
        <button
          type="button"
          disabled={disabled}
          onClick={() => inputRef.current?.click()}
          onDragOver={(event) => {
            event.preventDefault()
            if (!disabled) setIsDragging(true)
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={(event) => {
            event.preventDefault()
            setIsDragging(false)
            if (disabled) return
            const dropped = event.dataTransfer.files?.[0] ?? null
            validateAndAssign(dropped)
          }}
          className={cn(
            'flex w-full flex-col items-center justify-center rounded-lg border border-dashed px-4 py-5 text-center transition-colors',
            isDragging
              ? 'border-orange-500 bg-orange-500/10'
              : 'border-zinc-300 bg-zinc-50/70 hover:border-orange-500/50 hover:bg-zinc-100/70 dark:border-white/[0.14] dark:bg-white/[0.02] dark:hover:border-orange-500/50 dark:hover:bg-white/[0.04]',
            disabled && 'pointer-events-none opacity-55',
          )}
        >
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-zinc-200/80 text-zinc-600 dark:bg-white/[0.06] dark:text-neutral-300">
            <UploadCloud className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
          </div>
          <p className="mt-2.5 text-[13px] font-medium text-zinc-800 dark:text-neutral-200">
            Drag &amp; drop an image, or{' '}
            <span className="text-orange-500">browse files</span>
          </p>
          <p className="mt-0.5 text-[11.5px] text-zinc-500 dark:text-neutral-400">
            {helperText}
          </p>
        </button>
      ) : (
        <div className="flex items-center justify-between gap-3 rounded-lg border border-zinc-200 bg-zinc-50 p-2.5 dark:border-white/[0.1] dark:bg-white/[0.03]">
          <div className="flex min-w-0 items-center gap-3">
            {previewUrl ? (
              <img
                src={previewUrl}
                alt={file.name}
                className="h-12 w-12 shrink-0 rounded-md border border-zinc-200 object-cover dark:border-white/[0.08]"
              />
            ) : (
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-md bg-zinc-200 dark:bg-white/[0.06]">
                <ImagePlus className="h-5 w-5 text-zinc-500" />
              </div>
            )}
            <div className="min-w-0">
              <p className="truncate text-[13px] font-medium text-zinc-900 dark:text-neutral-100">
                {file.name}
              </p>
              <p className="mt-0.5 text-[11.5px] tabular-nums text-zinc-500 dark:text-neutral-400">
                {formatBytes(file.size)}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              disabled={disabled}
              onClick={() => inputRef.current?.click()}
              className="inline-flex h-8 items-center gap-1 rounded-lg border border-zinc-200 px-2.5 text-[12px] font-medium text-zinc-700 transition-colors hover:bg-zinc-100 dark:border-white/[0.1] dark:text-neutral-200 dark:hover:bg-white/[0.05]"
            >
              <RefreshCw className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
              Replace
            </button>
            <button
              type="button"
              disabled={disabled}
              onClick={() => {
                setLocalError(null)
                onValidationError?.(null)
                onChange(null)
              }}
              aria-label="Remove file"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-transparent text-zinc-400 transition-colors hover:border-red-500/30 hover:bg-red-500/10 hover:text-red-400"
            >
              <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {displayedError ? (
        <p className="text-[11.5px] font-medium text-red-500 dark:text-red-400">
          {displayedError}
        </p>
      ) : null}
    </div>
  )
}
