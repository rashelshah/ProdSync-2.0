import { useEffect, useMemo, useRef, useState } from 'react'
import { ImagePlus, Plus, RefreshCw, Trash2, UploadCloud, X } from 'lucide-react'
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
  files,
  onChange,
  multiple = false,
  maxFiles = 5,
  onFilesChange,
  accept = 'image/png,image/jpeg,image/webp,image/heic,image/heif',
  allowedMimeTypes = DEFAULT_ALLOWED_TYPES,
  maxSizeMb = 10,
  disabled = false,
  error,
  onValidationError,
  helperText = 'PNG, JPG, WEBP or HEIC up to 10 MB',
}: {
  file: File | null
  files?: File[]
  onChange: (file: File | null) => void
  multiple?: boolean
  maxFiles?: number
  onFilesChange?: (files: File[]) => void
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

  const multiPreviewUrls = useMemo(() => {
    if (!multiple || !files || files.length === 0) return []
    return files.map(item => ({ file: item, url: URL.createObjectURL(item) }))
  }, [files, multiple])

  useEffect(() => {
    return () => {
      if (previewUrl) {
        URL.revokeObjectURL(previewUrl)
      }
    }
  }, [previewUrl])

  useEffect(() => {
    return () => {
      for (const item of multiPreviewUrls) {
        URL.revokeObjectURL(item.url)
      }
    }
  }, [multiPreviewUrls])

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

  function validateAndAssignMany(candidates: File[]) {
    if (candidates.length === 0) return
    const existing = files ?? []
    const combined = [...existing, ...candidates]
    if (combined.length > maxFiles) {
      const msg = `You can upload up to ${maxFiles} images at a time.`
      setLocalError(msg)
      onValidationError?.(msg)
    } else {
      setLocalError(null)
      onValidationError?.(null)
    }

    const accepted: File[] = []
    for (const candidate of combined.slice(0, maxFiles)) {
      const maxBytes = maxSizeMb * 1024 * 1024
      if (candidate.size > maxBytes) {
        const msg = `File exceeds the ${maxSizeMb} MB limit.`
        setLocalError(msg)
        onValidationError?.(msg)
        return
      }
      accepted.push(candidate)
    }

    if (onFilesChange) {
      onFilesChange(accepted)
    } else {
      onChange(accepted[0] ?? null)
    }
  }

  const displayedError = error || localError

  return (
    <div className="space-y-1.5">
      <input
        ref={inputRef}
        type="file"
        multiple={multiple}
        accept={accept}
        disabled={disabled}
        className="hidden"
        onChange={(event) => {
          if (multiple && onFilesChange) {
            validateAndAssignMany(Array.from(event.target.files ?? []))
          } else {
            const picked = event.target.files?.[0] ?? null
            validateAndAssign(picked)
          }
          event.target.value = ''
        }}
      />

      {multiple && files && files.length > 0 ? (
        <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-2.5 dark:border-white/[0.1] dark:bg-white/[0.03]">
          <div className="mb-2 flex items-center justify-between text-[11.5px] text-zinc-500 dark:text-neutral-400">
            <span>{files.length} / {maxFiles} images selected</span>
            <button
              type="button"
              disabled={disabled}
              onClick={() => {
                if (onFilesChange) {
                  onFilesChange([])
                } else {
                  onChange(null)
                }
                setLocalError(null)
                onValidationError?.(null)
              }}
              className="text-[11px] font-medium text-red-500 hover:underline disabled:opacity-40"
            >
              Clear all
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {multiPreviewUrls.map((item, idx) => (
              <div
                key={`${item.file.name}-${item.file.size}-${idx}`}
                className="group relative h-14 w-14 shrink-0 overflow-hidden rounded-md border border-zinc-200 dark:border-white/[0.1]"
                title={item.file.name}
              >
                <img src={item.url} alt={item.file.name} className="h-full w-full object-cover" />
                <button
                  type="button"
                  disabled={disabled}
                  aria-label={`Remove ${item.file.name}`}
                  onClick={() => {
                    const next = files.filter((_, i) => i !== idx)
                    if (onFilesChange) {
                      onFilesChange(next)
                    } else {
                      onChange(next[0] ?? null)
                    }
                  }}
                  className="absolute right-0.5 top-0.5 inline-flex h-4 w-4 items-center justify-center rounded-full bg-black/75 text-white opacity-90 transition hover:bg-red-600"
                >
                  <X className="h-2.5 w-2.5" />
                </button>
              </div>
            ))}
            {files.length < maxFiles ? (
              <button
                type="button"
                disabled={disabled}
                onClick={() => inputRef.current?.click()}
                className="flex h-14 w-14 shrink-0 flex-col items-center justify-center rounded-md border border-dashed border-zinc-300 text-zinc-500 transition-colors hover:border-orange-500 hover:text-orange-500 dark:border-white/[0.16] dark:text-neutral-400"
                title="Add more images"
              >
                <Plus className="h-4 w-4" />
                <span className="text-[9.5px] font-medium">Add</span>
              </button>
            ) : null}
          </div>
        </div>
      ) : !file ? (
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
            if (multiple && onFilesChange) {
              validateAndAssignMany(Array.from(event.dataTransfer.files ?? []))
            } else {
              const dropped = event.dataTransfer.files?.[0] ?? null
              validateAndAssign(dropped)
            }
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
