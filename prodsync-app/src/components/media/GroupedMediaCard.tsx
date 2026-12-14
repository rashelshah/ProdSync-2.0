import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ChevronLeft, ChevronRight, Layers } from 'lucide-react'
import { CachedImage } from '@/components/media/CachedImage'
import type { MediaLightboxImage } from '@/components/media/MediaLightbox'
import { cn } from '@/utils'

const CYCLE_INTERVAL_MS = 4000
const STAGGER_STEP_MS = 350

export function GroupedMediaCard({
  images,
  cardIndex,
  lightboxOpen,
  title,
  subtitle,
  badges,
  metaLine,
  aspectClassName = 'aspect-[3/4]',
  topLeftSlot,
  topRightSlot,
  customMediaSlot,
  onOpenAtIndex,
  onRetryExpiredUrl,
}: {
  images: MediaLightboxImage[]
  cardIndex: number
  lightboxOpen: boolean
  title: string
  subtitle?: string | null
  badges?: string[]
  metaLine?: string | null
  aspectClassName?: string
  topLeftSlot?: ReactNode
  topRightSlot?: ReactNode
  customMediaSlot?: ReactNode
  onOpenAtIndex: (activeImageIndex: number) => void
  onRetryExpiredUrl?: () => void
}) {
  const cardRef = useRef<HTMLDivElement | null>(null)
  const [activeIndex, setActiveIndex] = useState(0)
  const [isHovered, setIsHovered] = useState(false)
  const [isFocused, setIsFocused] = useState(false)
  const [isInViewport, setIsInViewport] = useState(true)
  const [isTabHidden, setIsTabHidden] = useState(() =>
    typeof document !== 'undefined' ? document.visibilityState === 'hidden' : false,
  )
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false,
  )

  const count = images.length
  const safeIndex = count > 0 ? activeIndex % count : 0

  useEffect(() => {
    if (typeof document === 'undefined') return undefined
    const handleVisibility = () => {
      setIsTabHidden(document.visibilityState === 'hidden')
    }
    document.addEventListener('visibilitychange', handleVisibility)
    return () => document.removeEventListener('visibilitychange', handleVisibility)
  }, [])

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return undefined
    const media = window.matchMedia('(prefers-reduced-motion: reduce)')
    const onChange = () => setPrefersReducedMotion(media.matches)
    media.addEventListener('change', onChange)
    return () => media.removeEventListener('change', onChange)
  }, [])

  useEffect(() => {
    const node = cardRef.current
    if (!node || typeof IntersectionObserver === 'undefined') return undefined
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0]
        if (entry) {
          setIsInViewport(entry.isIntersecting)
        }
      },
      { threshold: 0.15 },
    )
    observer.observe(node)
    return () => observer.disconnect()
  }, [])

  const shouldCycle =
    count > 1 &&
    !customMediaSlot &&
    !isHovered &&
    !isFocused &&
    !lightboxOpen &&
    !isTabHidden &&
    isInViewport &&
    !prefersReducedMotion

  useEffect(() => {
    if (!shouldCycle) return undefined

    let intervalId: number | null = null
    const staggerMs = STAGGER_STEP_MS * (cardIndex % 5)

    const starterId = window.setTimeout(() => {
      setActiveIndex((prev) => (prev + 1) % count)
      intervalId = window.setInterval(() => {
        setActiveIndex((prev) => (prev + 1) % count)
      }, CYCLE_INTERVAL_MS)
    }, CYCLE_INTERVAL_MS + staggerMs)

    return () => {
      window.clearTimeout(starterId)
      if (intervalId !== null) window.clearInterval(intervalId)
    }
  }, [cardIndex, count, shouldCycle])

  return (
    <div
      ref={cardRef}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      onFocus={() => setIsFocused(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          setIsFocused(false)
        }
      }}
      className="group relative overflow-hidden rounded-xl border border-black/10 bg-zinc-100 transition-colors hover:border-black/20 dark:border-white/10 dark:bg-zinc-900 dark:hover:border-white/20"
    >
      <button
        type="button"
        onClick={() => onOpenAtIndex(safeIndex)}
        className="block w-full text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--app-accent)]"
      >
        <div
          className={cn(
            'relative w-full overflow-hidden bg-zinc-200 dark:bg-zinc-950',
            aspectClassName,
          )}
        >
          {customMediaSlot ? (
            customMediaSlot
          ) : count === 0 ? (
            <CachedImage
              src={null}
              alt={title}
              className="h-full w-full object-cover"
            />
          ) : (
            images.map((img, idx) => {
              const isActive = idx === safeIndex
              return (
                <div
                  key={img.id}
                  aria-hidden={!isActive}
                  className={cn(
                    'absolute inset-0 transition-opacity duration-500 ease-out will-change-[opacity]',
                    isActive ? 'z-[1] opacity-100' : 'pointer-events-none z-0 opacity-0',
                  )}
                >
                  <CachedImage
                    src={img.url}
                    alt={`${title}${count > 1 ? ` (${idx + 1} of ${count})` : ''}`}
                    onRetryExpiredUrl={onRetryExpiredUrl}
                    className="h-full w-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.03]"
                  />
                </div>
              )
            })
          )}

          {/* Top Bar Badges & Multi-Image Count */}
          <div className="pointer-events-none absolute inset-x-0 top-0 z-10 flex items-start justify-between gap-1.5 p-2">
            <div className="flex flex-wrap items-center gap-1">
              {topLeftSlot}
              {count > 1 ? (
                <span className="inline-flex items-center gap-1 rounded-md border border-white/15 bg-black/65 px-1.5 py-0.5 text-[10.5px] font-medium tabular-nums text-white backdrop-blur-sm">
                  <Layers className="h-2.5 w-2.5 text-[#FF8C38]" aria-hidden="true" />
                  <span>
                    {safeIndex + 1}/{count}
                  </span>
                </span>
              ) : null}
            </div>
          </div>

          {/* Bottom Gradient Scrim & Metadata */}
          <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 bg-gradient-to-t from-black/90 via-black/55 to-transparent px-3 pb-2.5 pt-8 text-white">
            <div className="flex items-end justify-between gap-2">
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13px] font-semibold leading-tight text-white">
                  {title}
                </p>
                {(subtitle || (badges && badges.length > 0)) ? (
                  <div className="mt-0.5 flex flex-wrap items-center gap-1 text-[11px] text-neutral-300">
                    {badges?.map((badge) => (
                      <span
                        key={badge}
                        className="rounded bg-white/15 px-1.5 py-0.5 text-[10px] font-medium text-white"
                      >
                        {badge}
                      </span>
                    ))}
                    {subtitle ? <span className="truncate">{subtitle}</span> : null}
                  </div>
                ) : null}
                {metaLine ? (
                  <p className="mt-1 truncate text-[10.5px] tabular-nums text-neutral-400">
                    {metaLine}
                  </p>
                ) : null}
              </div>

              {count > 1 ? (
                <div className="mb-0.5 flex shrink-0 items-center gap-1">
                  {images.map((img, idx) => (
                    <span
                      key={img.id}
                      className={cn(
                        'h-1.5 rounded-full transition-all duration-300',
                        idx === safeIndex ? 'w-3 bg-[#FF6B00]' : 'w-1.5 bg-white/40',
                      )}
                    />
                  ))}
                </div>
              ) : null}
            </div>
          </div>
        </div>
      </button>

      {/* Subtle Hover Chevrons for Quick Peek */}
      {count > 1 && !customMediaSlot ? (
        <>
          <button
            type="button"
            aria-label="Previous angle"
            onClick={(e) => {
              e.stopPropagation()
              setActiveIndex((safeIndex - 1 + count) % count)
            }}
            className="absolute left-1.5 top-1/2 z-20 inline-flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-full border border-white/15 bg-black/60 text-white opacity-0 backdrop-blur-sm transition-opacity duration-150 hover:bg-black/85 group-hover:opacity-100 focus-visible:opacity-100"
          >
            <ChevronLeft className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />
          </button>
          <button
            type="button"
            aria-label="Next angle"
            onClick={(e) => {
              e.stopPropagation()
              setActiveIndex((safeIndex + 1) % count)
            }}
            className="absolute right-1.5 top-1/2 z-20 inline-flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-full border border-white/15 bg-black/60 text-white opacity-0 backdrop-blur-sm transition-opacity duration-150 hover:bg-black/85 group-hover:opacity-100 focus-visible:opacity-100"
          >
            <ChevronRight className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />
          </button>
        </>
      ) : null}

      {/* Top-Right Action Slot (Delete / Cover actions) */}
      {topRightSlot ? (
        <div className="absolute right-2 top-2 z-20 flex items-center gap-1">
          {topRightSlot}
        </div>
      ) : null}
    </div>
  )
}
