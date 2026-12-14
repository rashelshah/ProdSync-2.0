import { useCallback, useEffect, useState } from 'react'

export interface QueuedOfflineOperation<T = Record<string, unknown>> {
  id: string
  idempotencyKey: string
  createdAt: string
  payload: T
  lastError?: string | null
}

function readStoredQueue<T>(storageKey: string): QueuedOfflineOperation<T>[] {
  if (typeof window === 'undefined') return []
  try {
    const raw = window.localStorage.getItem(storageKey)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? (parsed as QueuedOfflineOperation<T>[]) : []
  } catch {
    return []
  }
}

function writeStoredQueue<T>(storageKey: string, items: QueuedOfflineOperation<T>[]) {
  if (typeof window === 'undefined') return
  try {
    if (items.length === 0) {
      window.localStorage.removeItem(storageKey)
    } else {
      window.localStorage.setItem(storageKey, JSON.stringify(items))
    }
  } catch {
    // Ignore storage quota issues so UI remains responsive.
  }
}

function isNetworkFailureError(error: unknown): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true
  if (error instanceof TypeError) return true
  if (error instanceof Error && /failed to fetch|network|offline|load failed/i.test(error.message)) {
    return true
  }
  return false
}

export function useOfflineQueue<T>(
  storageKey: string,
  executor: (payload: T, meta: { idempotencyKey: string }) => Promise<unknown>,
) {
  const [items, setItems] = useState<QueuedOfflineOperation<T>[]>(() => readStoredQueue<T>(storageKey))
  const [isSyncing, setIsSyncing] = useState(false)
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine,
  )

  useEffect(() => {
    setItems(readStoredQueue<T>(storageKey))
  }, [storageKey])

  const enqueue = useCallback(
    (payload: T): QueuedOfflineOperation<T> => {
      const id = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `offline-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
      const entry: QueuedOfflineOperation<T> = {
        id,
        idempotencyKey: id,
        createdAt: new Date().toISOString(),
        payload,
      }
      const next = [...readStoredQueue<T>(storageKey), entry]
      writeStoredQueue(storageKey, next)
      setItems(next)
      return entry
    },
    [storageKey],
  )

  const flush = useCallback(async () => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) return 0
    const pending = readStoredQueue<T>(storageKey)
    if (pending.length === 0) return 0

    setIsSyncing(true)
    const remaining: QueuedOfflineOperation<T>[] = []
    let flushedCount = 0

    for (const item of pending) {
      try {
        await executor(item.payload, { idempotencyKey: item.idempotencyKey })
        flushedCount += 1
      } catch (error) {
        if (isNetworkFailureError(error)) {
          remaining.push({
            ...item,
            lastError: error instanceof Error ? error.message : 'Network unavailable',
          })
        }
      }
    }

    writeStoredQueue(storageKey, remaining)
    setItems(remaining)
    setIsSyncing(false)
    return flushedCount
  }, [executor, storageKey])

  const clear = useCallback(() => {
    writeStoredQueue(storageKey, [])
    setItems([])
  }, [storageKey])

  useEffect(() => {
    if (typeof window === 'undefined') return undefined

    const handleOnline = () => {
      setIsOnline(true)
      void flush()
    }
    const handleOffline = () => {
      setIsOnline(false)
    }

    window.addEventListener('online', handleOnline)
    window.addEventListener('offline', handleOffline)
    return () => {
      window.removeEventListener('online', handleOnline)
      window.removeEventListener('offline', handleOffline)
    }
  }, [flush])

  return {
    items,
    pendingCount: items.length,
    isSyncing,
    isOnline,
    enqueue,
    flush,
    clear,
  }
}
