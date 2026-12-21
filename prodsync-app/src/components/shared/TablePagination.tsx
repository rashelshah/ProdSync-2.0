import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useTheme } from '@/components/theme/ThemeProvider'
import { cn } from '@/utils'

export interface TablePaginationProps {
  page: number
  pageSize: number
  totalItems: number
  onPageChange: (page: number) => void
  onPageSizeChange?: (pageSize: number) => void
  pageSizeOptions?: readonly number[]
  itemLabel?: string
  className?: string
}

type PageToken = number | 'ellipsis-left' | 'ellipsis-right'

function buildPageTokens(currentPage: number, totalPages: number): PageToken[] {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, idx) => idx + 1)
  }

  if (currentPage <= 4) {
    return [1, 2, 3, 4, 5, 'ellipsis-right', totalPages]
  }

  if (currentPage >= totalPages - 3) {
    return [
      1,
      'ellipsis-left',
      totalPages - 4,
      totalPages - 3,
      totalPages - 2,
      totalPages - 1,
      totalPages,
    ]
  }

  return [
    1,
    'ellipsis-left',
    currentPage - 1,
    currentPage,
    currentPage + 1,
    'ellipsis-right',
    totalPages,
  ]
}

export function TablePagination({
  page,
  pageSize,
  totalItems,
  onPageChange,
  onPageSizeChange,
  pageSizeOptions = [5, 10, 15],
  itemLabel = 'results',
  className,
}: TablePaginationProps) {
  const { reducedMotion } = useTheme()
  if (totalItems <= 0) {
    return null
  }

  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize))
  const safePage = Math.min(Math.max(1, page), totalPages)
  const rangeStart = (safePage - 1) * pageSize + 1
  const rangeEnd = Math.min(totalItems, safePage * pageSize)
  const tokens = buildPageTokens(safePage, totalPages)

  return (
    <div
      className={cn(
        'flex flex-col gap-3 border-t border-[color:var(--app-hairline)] pt-3.5 text-[12px] text-[color:var(--app-muted)] sm:flex-row sm:items-center sm:justify-between',
        className,
      )}
    >
      <div className="flex flex-wrap items-center gap-3">
        <span className="tabular-nums">
          Showing{' '}
          <span className="font-medium text-[color:var(--app-text)]">
            {rangeStart} to {rangeEnd}
          </span>{' '}
          of <span className="font-medium text-[color:var(--app-text)]">{totalItems}</span>{' '}
          {itemLabel}
        </span>

        {onPageSizeChange ? (
          <div className="inline-flex items-center gap-1 border-l border-[color:var(--app-hairline)] pl-3">
            <span className="mr-1 text-[11px] uppercase tracking-wider text-[color:var(--app-muted)]">
              Rows
            </span>
            {pageSizeOptions.map((option) => {
              const active = option === pageSize
              return (
                <button
                  key={option}
                  type="button"
                  onClick={() => {
                    if (option !== pageSize) {
                      onPageSizeChange(option)
                    }
                  }}
                  aria-label={`Show ${option} rows per page`}
                  aria-pressed={active}
                  className={cn(
                    'inline-flex h-6 min-w-[26px] cursor-pointer items-center justify-center rounded-md border px-1.5 text-[11px] font-medium tabular-nums transition-all duration-150 ease-out',
                    !reducedMotion && 'active:scale-[0.98]',
                    active
                      ? 'border-[color:var(--app-accent-border)] bg-[color:var(--app-accent-soft)] text-[color:var(--app-accent-soft-text)]'
                      : 'border-transparent text-[color:var(--app-muted)] hover:border-[color:var(--app-border)] hover:bg-[color:var(--app-surface-hover)] hover:text-[color:var(--app-text)]',
                  )}
                >
                  {option}
                </button>
              )
            })}
          </div>
        ) : null}
      </div>

      <nav
        aria-label="Pagination"
        className="flex flex-wrap items-center gap-1 self-start sm:self-auto"
      >
        <button
          type="button"
          onClick={() => onPageChange(safePage - 1)}
          disabled={safePage <= 1}
          aria-label="Previous page"
          className={cn(
            'inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg border border-[color:var(--app-border)] bg-[color:var(--app-surface)] px-2.5 text-[12px] font-medium text-[color:var(--app-text-secondary)] transition-all duration-150 ease-out hover:border-[color:var(--app-border-strong)] hover:bg-[color:var(--app-surface-hover)] hover:text-[color:var(--app-text)] disabled:cursor-not-allowed disabled:opacity-40',
            !reducedMotion && 'active:scale-[0.98]',
          )}
        >
          <ChevronLeft className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
          <span className="hidden xs:inline sm:inline">Previous</span>
        </button>

        <div className="flex items-center gap-1 px-0.5">
          {tokens.map((token) => {
            if (typeof token !== 'number') {
              return (
                <span
                  key={token}
                  className="inline-flex h-7 w-6 items-center justify-center text-[color:var(--app-muted)]"
                  aria-hidden="true"
                >
                  ...
                </span>
              )
            }

            const isCurrent = token === safePage
            return (
              <button
                key={token}
                type="button"
                onClick={() => onPageChange(token)}
                aria-label={`Page ${token}`}
                aria-current={isCurrent ? 'page' : undefined}
                className={cn(
                  'inline-flex h-7 min-w-[28px] cursor-pointer items-center justify-center rounded-lg border px-2 text-[12px] font-medium tabular-nums transition-all duration-150 ease-out',
                  !reducedMotion && 'active:scale-[0.98]',
                  isCurrent
                    ? 'border-[color:var(--app-accent-border)] bg-[color:var(--app-accent-soft)] text-[color:var(--app-accent-soft-text)]'
                    : 'border-transparent text-[color:var(--app-muted)] hover:border-[color:var(--app-border)] hover:bg-[color:var(--app-surface-hover)] hover:text-[color:var(--app-text)]',
                )}
              >
                {token}
              </button>
            )
          })}
        </div>

        <button
          type="button"
          onClick={() => onPageChange(safePage + 1)}
          disabled={safePage >= totalPages}
          aria-label="Next page"
          className={cn(
            'inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg border border-[color:var(--app-border)] bg-[color:var(--app-surface)] px-2.5 text-[12px] font-medium text-[color:var(--app-text-secondary)] transition-all duration-150 ease-out hover:border-[color:var(--app-border-strong)] hover:bg-[color:var(--app-surface-hover)] hover:text-[color:var(--app-text)] disabled:cursor-not-allowed disabled:opacity-40',
            !reducedMotion && 'active:scale-[0.98]',
          )}
        >
          <span className="hidden xs:inline sm:inline">Next</span>
          <ChevronRight className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
        </button>
      </nav>
    </div>
  )
}
