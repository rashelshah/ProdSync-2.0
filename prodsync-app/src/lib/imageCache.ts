/**
 * Tracks image URLs already painted/decoded in this session.
 * Paired with backend Redis-cached signed URLs (identical signed token strings across visits),
 * switching departments paints cached photos immediately at opacity-100 with zero fade delay or skeleton flash.
 */
const loadedImageUrls = new Set<string>()
const MAX_TRACKED_URLS = 2500

export function markImageUrlLoaded(url: string | null | undefined) {
  if (!url) return
  if (loadedImageUrls.size >= MAX_TRACKED_URLS) {
    const first = loadedImageUrls.values().next().value
    if (first) loadedImageUrls.delete(first)
  }
  loadedImageUrls.add(url)
}

export function isImageUrlCached(url: string | null | undefined): boolean {
  return Boolean(url && loadedImageUrls.has(url))
}

export function deleteImageUrlFromCache(url: string | null | undefined) {
  if (url) loadedImageUrls.delete(url)
}

export function preloadImageUrl(url: string | null | undefined) {
  if (!url || typeof Image === 'undefined' || loadedImageUrls.has(url)) return
  const img = new Image()
  img.onload = () => markImageUrlLoaded(url)
  img.src = url
}
