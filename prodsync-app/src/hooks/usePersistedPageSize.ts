import { useCallback, useState } from 'react'

export function usePersistedPageSize(
  storageKey: string,
  defaultSize = 10,
  allowed: readonly number[] = [5, 10, 15],
) {
  const [pageSize, setPageSizeState] = useState<number>(() => {
    if (typeof window === 'undefined') return defaultSize
    try {
      const raw = Number(window.localStorage.getItem(storageKey))
      return allowed.includes(raw) ? raw : defaultSize
    } catch {
      return defaultSize
    }
  })

  const setPageSize = useCallback(
    (nextSize: number) => {
      const valid = allowed.includes(nextSize) ? nextSize : defaultSize
      setPageSizeState(valid)
      try {
        window.localStorage.setItem(storageKey, String(valid))
      } catch {
        // Ignore storage write restriction
      }
    },
    [allowed, defaultSize, storageKey],
  )

  return [pageSize, setPageSize] as const
}
