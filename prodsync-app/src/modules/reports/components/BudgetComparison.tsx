import { ArrowUpRight } from 'lucide-react'
import { CANVAS_ROW, CANVAS_TH, CANVAS_THEAD_ROW } from '@/components/shared/DepartmentCanvas'
import type { ProjectCurrency, ReportDepartmentRow } from '@/types'
import { cn, formatCurrency } from '@/utils'

interface BudgetComparisonProps {
  departments: ReportDepartmentRow[]
  currency?: ProjectCurrency
  onDrillDown?: (department: ReportDepartmentRow['department']) => void
}

function statusDotClass(status: ReportDepartmentRow['status']) {
  if (status === 'red') return 'bg-red-500'
  if (status === 'yellow') return 'bg-amber-500'
  return 'bg-emerald-500'
}

export function BudgetComparison({
  departments,
  currency = 'INR',
  onDrillDown,
}: BudgetComparisonProps) {
  const totalAllocated = departments.reduce((sum, row) => sum + Number(row.budget || 0), 0)
  const totalSpent = departments.reduce((sum, row) => sum + Number(row.spent || 0), 0)
  const totalPending = departments.reduce((sum, row) => sum + Number(row.pendingApprovals || 0), 0)
  const totalOt = departments.reduce((sum, row) => sum + Number(row.overtimeLiability || 0), 0)
  const totalVariance = totalSpent - totalAllocated
  const totalUtilPct =
    totalAllocated > 0 ? Math.min(Math.round((totalSpent / totalAllocated) * 100), 100) : 0

  return (
    <div className="space-y-3">
      <div>
        <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-[color:var(--app-muted)]">
          Budget Guardrails
        </p>
        <h2 className="mt-0.5 text-[15px] font-semibold tracking-tight text-[color:var(--app-text)]">
          Department Budget vs. Actuals &amp; Exposure
        </h2>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[740px] border-collapse text-left">
          <thead>
            <tr className={CANVAS_THEAD_ROW}>
              <th className={CANVAS_TH}>Department</th>
              <th className={cn(CANVAS_TH, 'text-right')}>Allocated</th>
              <th className={cn(CANVAS_TH, 'text-right')}>Actual Spent</th>
              <th className={cn(CANVAS_TH, 'text-right')}>Pending</th>
              <th className={cn(CANVAS_TH, 'text-right')}>OT Liability</th>
              <th className={cn(CANVAS_TH, 'text-right')}>Utilization &amp; Variance</th>
            </tr>
          </thead>
          <tbody>
            {departments.map(row => {
              const utilization =
                row.budget > 0
                  ? Math.min((row.spent / row.budget) * 100, 100)
                  : row.spent > 0
                    ? 100
                    : 0
              const isOver = row.variance > 0

              return (
                <tr
                  key={row.department}
                  onClick={() => onDrillDown?.(row.department)}
                  className={cn(CANVAS_ROW, onDrillDown && 'cursor-pointer')}
                >
                  <td className="px-3 py-3 align-middle">
                    <div className="flex items-center gap-2">
                      <span
                        className={cn('h-1.5 w-1.5 shrink-0 rounded-full', statusDotClass(row.status))}
                        aria-hidden="true"
                      />
                      <span className="text-[13.5px] font-medium text-[color:var(--app-text)]">
                        {row.label}
                      </span>
                      {onDrillDown ? (
                        <ArrowUpRight className="h-3.5 w-3.5 text-[color:var(--app-muted)]" />
                      ) : null}
                    </div>
                  </td>
                  <td className="px-3 py-3 text-right align-middle text-[13px] tabular-nums text-[color:var(--app-text-secondary)]">
                    {formatCurrency(row.budget, currency)}
                  </td>
                  <td className="px-3 py-3 text-right align-middle text-[13px] font-medium tabular-nums text-[color:var(--app-text)]">
                    {formatCurrency(row.spent, currency)}
                  </td>
                  <td className="px-3 py-3 text-right align-middle text-[13px] tabular-nums text-[color:var(--app-text-secondary)]">
                    {formatCurrency(row.pendingApprovals, currency)}
                  </td>
                  <td className="px-3 py-3 text-right align-middle text-[13px] tabular-nums text-[color:var(--app-text-secondary)]">
                    {formatCurrency(row.overtimeLiability, currency)}
                  </td>
                  <td className="px-3 py-3 text-right align-middle">
                    <div className="ml-auto flex max-w-[210px] items-center justify-end gap-2.5">
                      <div className="h-1.5 w-20 overflow-hidden rounded-full bg-[color:var(--app-hairline)]">
                        <div
                          className={cn(
                            'h-full rounded-full',
                            isOver ? 'bg-red-500' : 'bg-[color:var(--app-accent)]',
                          )}
                          style={{ width: `${utilization}%` }}
                        />
                      </div>
                      <span
                        className={cn(
                          'w-24 text-right text-[12.5px] font-medium tabular-nums',
                          isOver ? 'text-red-500' : 'text-[color:var(--app-text-secondary)]',
                        )}
                      >
                        {isOver ? `+${formatCurrency(row.variance, currency)}` : formatCurrency(row.variance, currency)}
                      </span>
                    </div>
                  </td>
                </tr>
              )
            })}
          </tbody>
          <tfoot>
            <tr className="border-t border-[color:var(--app-border-strong)] bg-[color:var(--app-surface-recessed)] font-semibold">
              <td className="px-3 py-3 text-[13px] text-[color:var(--app-text)]">
                Project Totals
              </td>
              <td className="px-3 py-3 text-right text-[13px] tabular-nums text-[color:var(--app-text)]">
                {formatCurrency(totalAllocated, currency)}
              </td>
              <td className="px-3 py-3 text-right text-[13px] tabular-nums text-[color:var(--app-text)]">
                {formatCurrency(totalSpent, currency)}
              </td>
              <td className="px-3 py-3 text-right text-[13px] tabular-nums text-[color:var(--app-text)]">
                {formatCurrency(totalPending, currency)}
              </td>
              <td className="px-3 py-3 text-right text-[13px] tabular-nums text-[color:var(--app-text)]">
                {formatCurrency(totalOt, currency)}
              </td>
              <td className="px-3 py-3 text-right text-[13px] tabular-nums text-[color:var(--app-text)]">
                {totalUtilPct}% ·{' '}
                {totalVariance > 0
                  ? `+${formatCurrency(totalVariance, currency)}`
                  : formatCurrency(totalVariance, currency)}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  )
}
