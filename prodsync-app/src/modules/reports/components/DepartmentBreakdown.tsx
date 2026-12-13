import { useState } from 'react'
import type { ProjectCurrency, ReportDepartmentRow } from '@/types'
import { cn, formatCurrency } from '@/utils'

interface DepartmentBreakdownProps {
  departments: ReportDepartmentRow[]
  totalBudget: number
  currency?: ProjectCurrency
}

type MixMode = 'actual' | 'allocated_pending'

const MONOCHROME_ORANGE_SHADES = [
  'bg-[color:var(--app-accent)]',
  'bg-[color:var(--app-accent)]/75',
  'bg-[color:var(--app-accent)]/50',
  'bg-[color:var(--app-text)]/55',
  'bg-[color:var(--app-text)]/40',
  'bg-[color:var(--app-text)]/28',
  'bg-[color:var(--app-muted)]/60',
]

export function DepartmentBreakdown({
  departments,
  totalBudget,
  currency = 'INR',
}: DepartmentBreakdownProps) {
  const [mixMode, setMixMode] = useState<MixMode>('actual')

  const totalActualSpend = departments.reduce((sum, d) => sum + Number(d.spent || 0), 0)
  const totalAllocatedAndPending = departments.reduce(
    (sum, d) => sum + Number(d.budget || 0) + Number(d.pendingApprovals || 0),
    0,
  )

  const sortedRows = [...departments]
    .map(row => {
      const value =
        mixMode === 'actual'
          ? Number(row.spent || 0)
          : Number(row.budget || 0) + Number(row.pendingApprovals || 0)
      return {
        ...row,
        displayValue: value,
      }
    })
    .sort((a, b) => b.displayValue - a.displayValue)

  const denominator =
    mixMode === 'actual' ? totalActualSpend : Math.max(totalAllocatedAndPending, totalBudget, 0)

  return (
    <div className="min-w-0">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-[color:var(--app-muted)]">
            Department Mix
          </p>
          <h2 className="mt-0.5 text-[15px] font-semibold tracking-tight text-[color:var(--app-text)]">
            {mixMode === 'actual' ? 'Actual Spend Share' : 'Allocated & Pending Mix'}
          </h2>
        </div>

        <div
          role="group"
          aria-label="Spend mix mode"
          className="inline-flex items-center rounded-lg border border-[color:var(--app-border)] bg-[color:var(--app-surface-recessed)] p-0.5"
        >
          {(
            [
              { id: 'actual', label: 'Actual Spend' },
              { id: 'allocated_pending', label: 'Allocated + Pending' },
            ] as const
          ).map(opt => {
            const active = mixMode === opt.id
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => setMixMode(opt.id)}
                className={cn(
                  'h-6 rounded-md px-2 text-[11px] font-medium transition-colors',
                  active
                    ? 'bg-[color:var(--app-accent-soft)] text-[color:var(--app-accent-soft-text)]'
                    : 'text-[color:var(--app-muted)] hover:text-[color:var(--app-text)]',
                )}
              >
                {opt.label}
              </button>
            )
          })}
        </div>
      </div>

      {mixMode === 'actual' && totalActualSpend <= 0 ? (
        <div className="mt-6 flex flex-col items-center justify-center py-8 text-center">
          <div className="relative flex h-32 w-32 items-center justify-center rounded-full border-[10px] border-[color:var(--app-border)] bg-[color:var(--app-surface-recessed)]">
            <div className="text-center">
              <p className="text-base font-semibold tabular-nums text-[color:var(--app-text)]">
                {formatCurrency(0, currency)}
              </p>
              <p className="text-[10px] uppercase tracking-wider text-[color:var(--app-muted)]">
                Spent
              </p>
            </div>
          </div>
          <p className="mt-3 text-[12.5px] font-medium tabular-nums text-[color:var(--app-text-secondary)]">
            {formatCurrency(0, currency)} spent · {formatCurrency(totalBudget, currency)} allocated
          </p>
          <p className="mt-0.5 text-[11.5px] text-[color:var(--app-muted)]">
            Switch to Allocated + Pending to inspect planned departmental weighting.
          </p>
        </div>
      ) : (
        <div className="mt-4 space-y-3">
          {/* Proportional stacked strip */}
          <div
            className="flex h-2 w-full overflow-hidden rounded-full bg-[color:var(--app-surface-recessed)]"
            aria-hidden="true"
          >
            {sortedRows
              .filter(r => r.displayValue > 0 && denominator > 0)
              .map((row, idx) => (
                <div
                  key={row.department}
                  className={cn(
                    'h-full transition-all duration-300',
                    MONOCHROME_ORANGE_SHADES[idx % MONOCHROME_ORANGE_SHADES.length],
                  )}
                  style={{ width: `${Math.max((row.displayValue / denominator) * 100, 2)}%` }}
                />
              ))}
          </div>

          {/* Ranked horizontal bars */}
          <div className="divide-y divide-[color:var(--app-hairline)]">
            {sortedRows.map((row, idx) => {
              const pct = denominator > 0 ? Math.round((row.displayValue / denominator) * 1000) / 10 : 0
              const shade = MONOCHROME_ORANGE_SHADES[idx % MONOCHROME_ORANGE_SHADES.length]
              return (
                <div key={row.department} className="py-2 first:pt-1 last:pb-0">
                  <div className="flex items-center justify-between gap-2 text-[12.5px]">
                    <div className="flex min-w-0 items-center gap-2">
                      <span className={cn('h-2 w-2 shrink-0 rounded-full', shade)} />
                      <span className="truncate font-medium text-[color:var(--app-text)]">
                        {row.label}
                      </span>
                    </div>
                    <div className="flex shrink-0 items-center gap-3 tabular-nums">
                      <span className="text-[12px] text-[color:var(--app-muted)]">{pct}%</span>
                      <span className="w-24 text-right font-medium text-[color:var(--app-text)]">
                        {formatCurrency(row.displayValue, currency)}
                      </span>
                    </div>
                  </div>
                  <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[color:var(--app-hairline)]">
                    <div
                      className={cn('h-full rounded-full transition-all duration-300', shade)}
                      style={{ width: `${Math.min(Math.max(pct, 0), 100)}%` }}
                    />
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}
