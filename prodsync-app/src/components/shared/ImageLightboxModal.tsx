import { useEffect } from 'react'
import { createPortal } from 'react-dom'
import { ChevronLeft, ChevronRight, Image as ImageIcon, X } from 'lucide-react'
import { useScrollLock } from '@/hooks/useScrollLock'

export interface LightboxItem {
  id: string
  imageUrl: string | null
  title: string
  subtitle?: string
  badges?: string[]
  notes?: string | null
  timestamp?: string
}

export function ImageLightboxModal({
  items,
  activeIndex,
  onClose,
  onChangeIndex,
}: {
  items: LightboxItem[]
  activeIndex: number | null
  onClose: () => void
  onChangeIndex: (nextIndex: number) => void
}) {
  const isOpen = activeIndex !== null && activeIndex >= 0 && activeIndex < items.length
  const item = isOpen ? items[activeIndex] : null

  useScrollLock(isOpen)

  useEffect(() => {
    if (!isOpen) return undefined

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        onClose()
      } else if (event.key === 'ArrowLeft' && items.length > 1) {
        event.preventDefault()
        onChangeIndex((activeIndex! - 1 + items.length) % items.length)
      } else if (event.key === 'ArrowRight' && items.length > 1) {
        event.preventDefault()
        onChangeIndex((activeIndex! + 1) % items.length)
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [activeIndex, isOpen, items.length, onChangeIndex, onClose])

  if (!isOpen || !item || typeof document === 'undefined') {
    return null
  }

  return createPortal(
    <div
      className="fixed inset-0 z-[110] flex h-[100dvh] w-screen flex-col bg-black/85 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-label={item.title}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose()
        }
      }}
    >
      <div className="flex shrink-0 items-center justify-between gap-4 border-b border-white/[0.08] px-5 py-3.5 text-white">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <span className="truncate text-[14px] font-semibold text-neutral-100">{item.title}</span>
          {item.subtitle ? (
            <span className="truncate text-[12.5px] text-neutral-400">· {item.subtitle}</span>
          ) : null}
          {item.badges?.map((badge) => (
            <span
              key={badge}
              className="rounded-md border border-white/[0.12] bg-white/[0.06] px-2 py-0.5 text-[11px] font-medium text-neutral-200"
            >
              {badge}
            </span>
          ))}
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {items.length > 1 ? (
            <span className="mr-1 text-[12px] tabular-nums text-neutral-400">
              {activeIndex! + 1} / {items.length}
            </span>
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

      <div
        className="relative flex min-h-0 flex-1 items-center justify-center px-4 py-6 sm:px-14"
        onMouseDown={(event) => {
          if (event.target === event.currentTarget) {
            onClose()
          }
        }}
      >
        {items.length > 1 ? (
          <button
            type="button"
            onClick={() => onChangeIndex((activeIndex! - 1 + items.length) % items.length)}
            aria-label="Previous image"
            className="absolute left-3 top-1/2 z-10 inline-flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full border border-white/[0.14] bg-black/60 text-neutral-100 transition-colors hover:border-orange-500/50 hover:bg-black/80 sm:left-5"
          >
            <ChevronLeft className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
          </button>
        ) : null}

        {item.imageUrl ? (
          <img
            src={item.imageUrl}
            alt={item.title}
            className="max-h-[70dvh] w-auto max-w-full rounded-lg border border-white/[0.08] object-contain shadow-2xl"
          />
        ) : (
          <div className="flex h-64 w-64 flex-col items-center justify-center rounded-xl border border-white/[0.08] bg-white/[0.03] text-neutral-400">
            <ImageIcon className="h-10 w-10" strokeWidth={1.5} aria-hidden="true" />
            <span className="mt-2 text-xs">No image available</span>
          </div>
        )}

        {items.length > 1 ? (
          <button
            type="button"
            onClick={() => onChangeIndex((activeIndex! + 1) % items.length)}
            aria-label="Next image"
            className="absolute right-3 top-1/2 z-10 inline-flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full border border-white/[0.14] bg-black/60 text-neutral-100 transition-colors hover:border-orange-500/50 hover:bg-black/80 sm:right-5"
          >
            <ChevronRight className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
          </button>
        ) : null}
      </div>

      {item.notes || item.timestamp ? (
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-white/[0.08] bg-black/50 px-5 py-3 text-[12.5px] text-neutral-300">
          <p className="min-w-0 flex-1">{item.notes || 'No notes recorded.'}</p>
          {item.timestamp ? (
            <span className="shrink-0 tabular-nums text-[12px] text-neutral-400">
              {item.timestamp}
            </span>
          ) : null}
        </div>
      ) : null}
    </div>,
    document.body,
  )
}
