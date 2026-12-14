import { useMemo, useState, type ReactNode } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { cn } from '@/utils'

export function GroupedMediaGrid<T>({
  items,
  renderCard,
  getItemKey,
  pageSize = 10,
  resetKey,
  gridClassName,
}: {
  items: T[]
  renderCard: (item: T, indexOnPage: number) => ReactNode
  getItemKey: (item: T) => string
  pageSize?: number
  resetKey?: string
  gridClassName?: string
}) {
  const [pageState, setPageState] = useState<{ key: string | undefined; page: number }>({
    key: resetKey,
    page: 1,
  })

  const totalItems = items.length
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize))
  const currentPage = pageState.key === resetKey ? pageState.page : 1
  const safePage = Math.min(Math.max(1, currentPage), totalPages)
  const setPage = (updater: number | ((prev: number) => number)) => {
    setPageState((prev) => {
      const base = prev.key === resetKey ? Math.min(prev.page, totalPages) : 1
      const next = typeof updater === 'function' ? updater(base) : updater
      return { key: resetKey, page: Math.min(Math.max(1, next), totalPages) }
    })
  }
  const startIndex = (safePage - 1) * pageSize
  const pageItems = useMemo(
    () => items.slice(startIndex, startIndex + pageSize),
    [items, pageSize, startIndex],
  )

  const pageNumbers = useMemo(() => {
    const pages: Array<number | 'ellipsis'> = []
    if (totalPages <= 7) {
      for (let p = 1; p <= totalPages; p += 1) pages.push(p)
      return pages
    }
    pages.push(1)
    const left = Math.max(2, safePage - 1)
    const right = Math.min(totalPages - 1, safePage + 1)
    if (left > 2) pages.push('ellipsis')
    for (let p = left; p <= right; p += 1) pages.push(p)
    if (right < totalPages - 1) pages.push('ellipsis')
    pages.push(totalPages)
    return pages
  }, [safePage, totalPages])

  const startItem = totalItems === 0 ? 0 : startIndex + 1
  const endItem = Math.min(totalItems, startIndex + pageSize)

  return (
    <div className="space-y-4 pb-4">
      {/* 5 columns × 2 rows on xl+ viewports (10 cards per page) */}
      <div
        className={cn(
          'grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5',
          gridClassName,
        )}
      >
        {pageItems.map((item, idx) => (
          <div key={getItemKey(item)} className="min-w-0">
            {renderCard(item, idx)}
          </div>
        ))}
      </div>

      {totalPages > 1 ? (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[color:var(--app-hairline)] pt-3.5 text-[12px] text-[color:var(--app-muted)]">
          <span className="tabular-nums">
            Showing {startItem}–{endItem} of {totalItems}
          </span>

          <div className="flex items-center gap-1">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="inline-flex h-8 items-center gap-1 rounded-lg border border-[color:var(--app-border)] bg-[color:var(--app-surface)] px-2.5 text-[12px] font-medium text-[color:var(--app-text-secondary)] transition-colors hover:bg-[color:var(--app-surface-hover)] disabled:pointer-events-none disabled:opacity-40"
            >
              <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Previous</span>
            </button>

            {pageNumbers.map((num, idx) =>
              num === 'ellipsis' ? (
                <span key={`e-${idx}`} className="px-1.5 text-[color:var(--app-muted)]">
                  …
                </span>
              ) : (
                <button
                  key={num}
                  type="button"
                  onClick={() => setPage(num)}
                  aria-current={num === safePage ? 'page' : undefined}
                  className={cn(
                    'inline-flex h-8 min-w-8 items-center justify-center rounded-lg border px-2 text-[12px] font-medium tabular-nums transition-colors',
                    num === safePage
                      ? 'border-[color:var(--app-accent-border)] bg-[color:var(--app-accent-soft)] text-[color:var(--app-accent-soft-text)]'
                      : 'border-[color:var(--app-border)] bg-[color:var(--app-surface)] text-[color:var(--app-muted)] hover:bg-[color:var(--app-surface-hover)] hover:text-[color:var(--app-text)]',
                  )}
                >
                  {num}
                </button>
              ),
            )}

            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="inline-flex h-8 items-center gap-1 rounded-lg border border-[color:var(--app-border)] bg-[color:var(--app-surface)] px-2.5 text-[12px] font-medium text-[color:var(--app-text-secondary)] transition-colors hover:bg-[color:var(--app-surface-hover)] disabled:pointer-events-none disabled:opacity-40"
            >
              <span>Next</span>
              <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      ) : null}
    </div>
  )
}
