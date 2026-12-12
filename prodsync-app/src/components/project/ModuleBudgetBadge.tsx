import { useQuery } from '@tanstack/react-query'
import { useProjectUser } from '@/features/projects/useProjectUser'
import { reportsService } from '@/services/reports.service'
import type { BudgetAllocationDepartment, ProjectCurrency } from '@/types'
import { formatCurrency } from '@/utils'

function normalizeDepartment(value: string) {
  return value.trim().toLowerCase().replace(/[\s&/-]+/g, '_')
}

export function ModuleBudgetBadge({
  projectId,
  department,
  currency = 'INR',
}: {
  projectId: string
  department: BudgetAllocationDepartment
  currency?: ProjectCurrency
}) {
  const user = useProjectUser()
  const canView = Boolean(user?.modules.includes('reports'))
  const departmentQ = useQuery({
    queryKey: ['reports-departments', projectId],
    queryFn: () => reportsService.getDepartments(projectId),
    enabled: Boolean(projectId) && canView,
    staleTime: 30_000,
  })

  const row = departmentQ.data?.find(item => normalizeDepartment(item.department) === department)

  if (!row || !canView) {
    return null
  }

  const remaining = Math.max(row.budget - row.spent, 0)

  return (
    <div className="inline-flex h-9 items-center gap-3 rounded-lg border border-orange-500/25 bg-orange-500/[0.06] px-3 text-xs tabular-nums">
      <div className="flex items-center gap-1.5">
        <span className="text-[10.5px] font-medium uppercase tracking-[0.12em] text-orange-600/80 dark:text-orange-400/80">Budget</span>
        <span className="font-semibold text-zinc-900 dark:text-white">{formatCurrency(row.budget, currency)}</span>
      </div>
      <span className="h-3.5 w-px bg-orange-500/25" aria-hidden="true" />
      <div className="flex items-center gap-1.5">
        <span className="text-[10.5px] font-medium uppercase tracking-[0.12em] text-orange-600/80 dark:text-orange-400/80">Used</span>
        <span className="font-semibold text-zinc-900 dark:text-white">{formatCurrency(row.spent, currency)}</span>
      </div>
      <span className="hidden h-3.5 w-px bg-orange-500/25 sm:inline-block" aria-hidden="true" />
      <div className="hidden items-center gap-1.5 sm:flex">
        <span className="text-[10.5px] font-medium uppercase tracking-[0.12em] text-orange-600/80 dark:text-orange-400/80">Left</span>
        <span className="font-semibold text-orange-600 dark:text-orange-400">{formatCurrency(remaining, currency)}</span>
      </div>
    </div>
  )
}
