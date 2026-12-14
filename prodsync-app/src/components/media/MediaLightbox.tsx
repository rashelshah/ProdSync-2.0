import { useEffect, useMemo, useRef } from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, motion } from 'motion/react'
import { ChevronLeft, ChevronRight, Download, Image as ImageIcon, X } from 'lucide-react'
import { CachedImage } from '@/components/media/CachedImage'
import { preloadImageUrl } from '@/lib/imageCache'
import { useScrollLock } from '@/hooks/useScrollLock'
import { backdropTransition, PRODSYNC_EASE } from '@/lib/motion'
import { cn } from '@/utils'

export interface MediaLightboxImage {
  id: string
  url: string | null
  caption?: string | null
}

export interface MediaLightboxEntry {
  id: string
  title: string
  subtitle?: string | null
  badges?: string[]
  notes?: string | null
  timestamp?: string
  images: MediaLightboxImage[]
}

export function MediaLightbox({
  entry,
  activeImageIndex,
  onChangeImageIndex,
  onClose,
  onRetryExpiredUrl,
}: {
  entry: MediaLightboxEntry | null
  activeImageIndex: number
  onChangeImageIndex: (nextIndex: number) => void
  onClose: () => void
  onRetryExpiredUrl?: () => void
}) {
  const isOpen = Boolean(entry)
  const images = useMemo(() => entry?.images ?? [], [entry?.images])
  const count = images.length
  const safeIndex = count > 0 ? ((activeImageIndex % count) + count) % count : 0
  const currentImage = images[safeIndex] ?? null
  const touchStartX = useRef<number | null>(null)

  useScrollLock(isOpen)

  useEffect(() => {
    if (!isOpen) return undefined

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        onClose()
      } else if (event.key === 'ArrowLeft' && count > 1) {
        event.preventDefault()
        onChangeImageIndex((safeIndex - 1 + count) % count)
      } else if (event.key === 'ArrowRight' && count > 1) {
        event.preventDefault()
        onChangeImageIndex((safeIndex + 1) % count)
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [count, isOpen, onChangeImageIndex, onClose, safeIndex])

  useEffect(() => {
    if (!isOpen || count <= 1) return
    const prevUrl = images[(safeIndex - 1 + count) % count]?.url
    const nextUrl = images[(safeIndex + 1) % count]?.url
    preloadImageUrl(prevUrl)
    preloadImageUrl(nextUrl)
  }, [count, images, isOpen, safeIndex])

  if (typeof document === 'undefined') {
    return null
  }

  return createPortal(
    <AnimatePresence>
      {entry ? (
        <motion.div
          key="media-lightbox-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={backdropTransition}
          className="fixed inset-0 z-[115] flex h-[100dvh] w-screen flex-col bg-black/88 backdrop-blur-md"
          role="dialog"
          aria-modal="true"
          aria-label={entry.title}
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              onClose()
            }
          }}
        >
          {/* Top Metadata & Actions Bar */}
          <div className="flex shrink-0 items-center justify-between gap-4 border-b border-white/[0.08] px-5 py-3.5 text-white">
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <span className="truncate text-[14px] font-semibold text-neutral-100">
                {entry.title}
              </span>
              {entry.subtitle ? (
                <span className="truncate text-[12.5px] text-neutral-400">
                  · {entry.subtitle}
                </span>
              ) : null}
              {entry.badges?.map((badge) => (
                <span
                  key={badge}
                  className="rounded-md border border-white/[0.12] bg-white/[0.06] px-2 py-0.5 text-[11px] font-medium text-neutral-200"
                >
                  {badge}
                </span>
              ))}
              {entry.timestamp ? (
                <span className="hidden text-[11.5px] tabular-nums text-neutral-400 md:inline">
                  · {entry.timestamp}
                </span>
              ) : null}
            </div>

            <div className="flex shrink-0 items-center gap-2">
              {count > 1 ? (
                <span className="mr-1 rounded-md border border-white/[0.1] bg-white/[0.05] px-2 py-0.5 text-[12px] font-medium tabular-nums text-neutral-200">
                  {safeIndex + 1} / {count}
                </span>
              ) : null}
              {currentImage?.url ? (
                <a
                  href={currentImage.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  download
                  aria-label="Open or download image"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-white/[0.1] bg-white/[0.04] text-neutral-200 transition-colors hover:bg-white/[0.1]"
                >
                  <Download className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                </a>
              ) : null}
              <button
                type="button"
                onClick={onClose}
                aria-label="Close lightbox"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-white/[0.1] bg-white/[0.04] text-neutral-200 transition-colors hover:bg-white/[0.1]"
              >
                <X className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* Main Media Stage */}
          <motion.div
            initial={{ opacity: 0, scale: 0.985 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.985 }}
            transition={{ duration: 0.22, ease: PRODSYNC_EASE }}
            className="relative flex min-h-0 flex-1 items-center justify-center px-4 py-4 sm:px-14"
            onMouseDown={(event) => {
              if (event.target === event.currentTarget) {
                onClose()
              }
            }}
            onTouchStart={(event) => {
              touchStartX.current = event.changedTouches[0]?.clientX ?? null
            }}
            onTouchEnd={(event) => {
              if (count <= 1 || touchStartX.current === null) return
              const endX = event.changedTouches[0]?.clientX ?? touchStartX.current
              const delta = endX - touchStartX.current
              touchStartX.current = null
              if (Math.abs(delta) < 40) return
              if (delta > 0) {
                onChangeImageIndex((safeIndex - 1 + count) % count)
              } else {
                onChangeImageIndex((safeIndex + 1) % count)
              }
            }}
          >
            {count > 1 ? (
              <button
                type="button"
                onClick={() => onChangeImageIndex((safeIndex - 1 + count) % count)}
                aria-label="Previous image"
                className="absolute left-3 top-1/2 z-10 inline-flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full border border-white/[0.14] bg-black/65 text-neutral-100 transition-colors hover:border-orange-500/60 hover:bg-black/85 sm:left-5"
              >
                <ChevronLeft className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
              </button>
            ) : null}

            <div className="relative flex max-h-[68dvh] max-w-full items-center justify-center">
              {currentImage?.url ? (
                <CachedImage
                  key={currentImage.id}
                  src={currentImage.url}
                  alt={currentImage.caption || entry.title}
                  onRetryExpiredUrl={onRetryExpiredUrl}
                  className="max-h-[68dvh] w-auto max-w-full rounded-lg border border-white/[0.08] object-contain shadow-2xl"
                />
              ) : (
                <div className="flex h-64 w-64 flex-col items-center justify-center rounded-xl border border-white/[0.08] bg-white/[0.03] text-neutral-400">
                  <ImageIcon className="h-10 w-10" strokeWidth={1.5} aria-hidden="true" />
                  <span className="mt-2 text-xs">No image available</span>
                </div>
              )}
            </div>

            {count > 1 ? (
              <button
                type="button"
                onClick={() => onChangeImageIndex((safeIndex + 1) % count)}
                aria-label="Next image"
                className="absolute right-3 top-1/2 z-10 inline-flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full border border-white/[0.14] bg-black/65 text-neutral-100 transition-colors hover:border-orange-500/60 hover:bg-black/85 sm:right-5"
              >
                <ChevronRight className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
              </button>
            ) : null}
          </motion.div>

          {/* Compact Filmstrip + Notes Footer */}
          {(count > 1 || entry.notes || currentImage?.caption) ? (
            <div className="shrink-0 space-y-2.5 border-t border-white/[0.08] bg-black/45 px-5 py-3 text-center">
              {count > 1 ? (
                <div className="no-scrollbar mx-auto flex max-w-3xl items-center justify-center gap-2 overflow-x-auto py-0.5">
                  {images.map((img, idx) => {
                    const active = idx === safeIndex
                    return (
                      <button
                        key={img.id}
                        type="button"
                        onClick={() => onChangeImageIndex(idx)}
                        aria-label={`View image ${idx + 1} of ${count}`}
                        className={cn(
                          'relative h-12 w-12 shrink-0 overflow-hidden rounded-lg border transition-all duration-150',
                          active
                            ? 'border-[#FF6B00] ring-2 ring-[#FF6B00]/40'
                            : 'border-white/[0.12] opacity-60 hover:opacity-100',
                        )}
                      >
                        <CachedImage
                          src={img.url}
                          alt={`${entry.title} thumbnail ${idx + 1}`}
                          className="h-full w-full object-cover"
                        />
                      </button>
                    )
                  })}
                </div>
              ) : null}

              {(currentImage?.caption || entry.notes) ? (
                <p className="mx-auto max-w-2xl text-[12.5px] leading-relaxed text-neutral-300">
                  {currentImage?.caption ?? entry.notes}
                </p>
              ) : null}
            </div>
          ) : null}
        </motion.div>
      ) : null}
    </AnimatePresence>,
    document.body,
  )
}
