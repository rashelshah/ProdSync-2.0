import { Surface } from '@/components/shared/Surface'
import { StatusBadge } from '@/components/shared/StatusBadge'
import type { ReportDepartmentRow } from '@/types'
import { formatCurrency } from '@/utils'

interface BudgetComparisonProps {
  departments: ReportDepartmentRow[]
  variant?: 'desktop' | 'mobile'
}

function statusVariant(status: ReportDepartmentRow['status']) {
  if (status === 'red') return 'over' as const
  if (status === 'yellow') return 'warning' as const
  return 'stable' as const
}

export function BudgetComparison({ departments, variant = 'desktop' }: BudgetComparisonProps) {
  if (variant === 'mobile') {
    return (
      <section className="space-y-3">
        <div className="flex justify-between items-center px-1">
          <h2 className="section-title">Budget Guardrails</h2>
        </div>
        <div className="space-y-3">
          {departments.map(row => {
            const budgetUsage = row.budget > 0 ? Math.min((row.spent / row.budget) * 100, 100) : row.spent > 0 ? 100 : 0
            const progressColor = row.status === 'red' ? 'bg-red-500' : 'bg-orange-500'

            return (
              <div key={row.department} className="bg-white dark:bg-zinc-900 p-4 rounded-xl border border-zinc-200 dark:border-zinc-800 flex flex-col gap-3">
                <div className="flex justify-between items-start">
                  <div>
                    <h3 className="font-semibold text-[13.5px] text-zinc-900 dark:text-white">{row.label}</h3>
                    <p className="text-xs text-zinc-500 mt-0.5 tabular-nums">
                      Spent: {formatCurrency(row.spent)} · Budget: <span className={row.status === 'red' ? 'text-red-400 font-semibold' : ''}>{formatCurrency(row.budget)}</span>
                    </p>
                  </div>
                  <div className="scale-90 origin-top-right flex flex-col items-end gap-1">
                    <StatusBadge variant={statusVariant(row.status)} label={row.status} />
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <div className="flex-1 h-1.5 bg-zinc-100 dark:bg-zinc-800 rounded-full overflow-hidden">
                    <div className={`h-full ${progressColor} rounded-full`} style={{ width: `${budgetUsage}%` }} />
                  </div>
                  <span className="text-xs tabular-nums text-zinc-500 dark:text-zinc-400">{Math.round(budgetUsage)}%</span>
                </div>
                <div className="flex justify-between items-center pt-2 border-t border-zinc-200 dark:border-zinc-800/70 tabular-nums">
                  <p className="text-xs text-zinc-500">Var: {formatCurrency(row.variance)}</p>
                  <p className="text-xs text-zinc-500">OT: {formatCurrency(row.overtimeLiability)}</p>
                </div>
              </div>
            )
          })}
        </div>
      </section>
    )
  }

  return (
    <Surface variant="table" padding="none" className="overflow-hidden">
      <div className="border-b border-zinc-200/80 px-5 py-3.5 dark:border-zinc-800">
        <p className="section-kicker">Budget Guardrails</p>
        <h2 className="section-title mt-0.5">Budget vs Actual</h2>
        <p className="section-description">Variance, pending approvals, and OT liability by department.</p>
      </div>

      <div className="max-h-[420px] divide-y divide-zinc-200/70 overflow-y-auto px-5 settings-scrollbar dark:divide-zinc-800/80">
        {departments.map(row => {
          const budgetUsage = row.budget > 0 ? Math.min((row.spent / row.budget) * 100, 100) : row.spent > 0 ? 100 : 0

          return (
            <div key={row.department} className="py-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2.5">
                    <p className="text-[13.5px] font-semibold text-zinc-900 dark:text-white">{row.label}</p>
                    <StatusBadge variant={statusVariant(row.status)} label={row.status} />
                  </div>
                  <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400 tabular-nums">
                    {formatCurrency(row.spent)} spent against {formatCurrency(row.budget)} budget
                  </p>
                </div>
                <div className="text-right text-xs text-zinc-500 dark:text-zinc-400 tabular-nums">
                  <p>Variance {formatCurrency(row.variance)}</p>
                  <p className="mt-0.5">Pending {formatCurrency(row.pendingApprovals)}</p>
                </div>
              </div>

              <div className="mt-2.5 h-2 overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-800">
                <div
                  className={`h-full rounded-full ${row.status === 'red' ? 'bg-red-500' : 'bg-orange-500'}`}
                  style={{ width: `${budgetUsage}%` }}
                />
              </div>

              <div className="mt-2 flex flex-wrap items-center justify-between gap-3 text-[11px] font-medium uppercase tracking-[0.12em] text-zinc-500 dark:text-zinc-400 tabular-nums">
                <span>{row.share}% of spend</span>
                <span>OT {formatCurrency(row.overtimeLiability)}</span>
              </div>
            </div>
          )
        })}
      </div>
    </Surface>
  )
}
