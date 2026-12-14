import { useCallback, useRef, useState, type ImgHTMLAttributes } from 'react'
import { Image as ImageIcon } from 'lucide-react'
import { deleteImageUrlFromCache, isImageUrlCached, markImageUrlLoaded } from '@/lib/imageCache'
import { cn } from '@/utils'

interface CachedImageProps extends Omit<ImgHTMLAttributes<HTMLImageElement>, 'src'> {
  src: string | null | undefined
  alt: string
  fallbackClassName?: string
  onRetryExpiredUrl?: () => void
}

export function CachedImage({
  src,
  alt,
  className,
  fallbackClassName,
  onRetryExpiredUrl,
  loading = 'eager',
  decoding = 'async',
  ...rest
}: CachedImageProps) {
  const retriedSrcRef = useRef<string | null>(null)
  const [loadedSrc, setLoadedSrc] = useState<string | null>(() =>
    isImageUrlCached(src) ? (src ?? null) : null,
  )
  const [failedSrc, setFailedSrc] = useState<string | null>(null)

  const isCached = Boolean(src && (isImageUrlCached(src) || loadedSrc === src))
  const hasFailed = Boolean(src && failedSrc === src)

  const attachImgRef = useCallback(
    (node: HTMLImageElement | null) => {
      if (!node || !src) return
      if (node.complete && node.naturalWidth > 0 && !isImageUrlCached(src)) {
        markImageUrlLoaded(src)
        queueMicrotask(() => setLoadedSrc(src))
      }
    },
    [src],
  )

  const handleLoad = useCallback(() => {
    if (!src) return
    markImageUrlLoaded(src)
    setLoadedSrc(src)
    setFailedSrc(null)
  }, [src])

  const handleError = useCallback(() => {
    if (!src) return
    deleteImageUrlFromCache(src)
    if (onRetryExpiredUrl && retriedSrcRef.current !== src) {
      retriedSrcRef.current = src
      onRetryExpiredUrl()
      return
    }
    setFailedSrc(src)
  }, [onRetryExpiredUrl, src])

  if (!src || hasFailed) {
    return (
      <div
        className={cn(
          'flex h-full w-full items-center justify-center bg-zinc-200/70 text-zinc-400 dark:bg-zinc-900 dark:text-neutral-600',
          fallbackClassName,
        )}
      >
        <ImageIcon className="h-8 w-8" strokeWidth={1.5} aria-hidden="true" />
      </div>
    )
  }

  return (
    <>
      {!isCached ? (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-zinc-200/60 dark:bg-zinc-900/70"
        />
      ) : null}
      <img
        ref={attachImgRef}
        src={src}
        alt={alt}
        loading={loading}
        decoding={decoding}
        onLoad={handleLoad}
        onError={handleError}
        className={cn(
          className,
          isCached
            ? 'opacity-100'
            : 'opacity-0 transition-opacity duration-200 ease-out',
        )}
        {...rest}
      />
    </>
  )
}
