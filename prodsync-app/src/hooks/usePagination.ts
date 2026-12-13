import { useCallback, useMemo, useState } from 'react'

export interface UsePaginationOptions<T> {
  items: readonly T[]
  defaultPageSize?: number
  resetKey?: string | number
}

export interface UsePaginationResult<T> {
  page: number
  pageSize: number
  totalItems: number
  totalPages: number
  paginatedItems: T[]
  setPage: (nextPage: number) => void
  setPageSize: (nextSize: number) => void
}

/**
 * Client-side pagination state that automatically resets to page 1 on filter/search changes
 * and cleanly steps back when deleting items shrinks the total page count.
 */
export function usePagination<T>({
  items,
  defaultPageSize = 5,
  resetKey = '',
}: UsePaginationOptions<T>): UsePaginationResult<T> {
  const [pageSize, setPageSizeState] = useState(defaultPageSize)
  const [pageState, setPageState] = useState<{ page: number; key: string | number }>({
    page: 1,
    key: resetKey,
  })

  const totalItems = items.length
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize))

  const rawPage = pageState.key === resetKey ? pageState.page : 1
  const page = Math.min(Math.max(1, rawPage), totalPages)

  const setPage = useCallback(
    (nextPage: number) => {
      const clamped = Math.min(Math.max(1, nextPage), totalPages)
      setPageState({ page: clamped, key: resetKey })
    },
    [resetKey, totalPages],
  )

  const setPageSize = useCallback(
    (nextSize: number) => {
      setPageSizeState(nextSize)
      setPageState({ page: 1, key: resetKey })
    },
    [resetKey],
  )

  const paginatedItems = useMemo(() => {
    const start = (page - 1) * pageSize
    return items.slice(start, start + pageSize)
  }, [items, page, pageSize])

  return {
    page,
    pageSize,
    totalItems,
    totalPages,
    paginatedItems,
    setPage,
    setPageSize,
  }
}
