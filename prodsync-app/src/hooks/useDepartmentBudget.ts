import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { canViewBudget } from '@/features/auth/role-capabilities'
import { useProjectUser } from '@/features/projects/useProjectUser'
import { projectsService } from '@/services/projects.service'
import { reportsService } from '@/services/reports.service'
import type { BudgetAllocationDepartment } from '@/types'

function normalizeDepartment(value: string) {
  return value.trim().toLowerCase().replace(/[\s&/-]+/g, '_')
}

export function useDepartmentBudget(
  projectId: string | null,
  department: BudgetAllocationDepartment,
  options?: { liveUsedBudget?: number | null; fallbackAllocatedBudget?: number | null },
) {
  const user = useProjectUser()
  const canViewReports = Boolean(user?.modules.includes('reports'))
  const canViewAllocations = canViewBudget(user)

  const departmentsQ = useQuery({
    queryKey: ['reports-departments', projectId],
    queryFn: () => reportsService.getDepartments(projectId!),
    enabled: Boolean(projectId) && canViewReports,
    staleTime: 30_000,
  })

  const allocationsQ = useQuery({
    queryKey: ['budget-allocations', projectId],
    queryFn: () => projectsService.getBudgetAllocations(projectId!),
    enabled: Boolean(projectId) && canViewAllocations,
    staleTime: 30_000,
  })

  return useMemo(() => {
    const reportRow = departmentsQ.data?.find(
      (item) => normalizeDepartment(item.department) === department,
    )
    const allocationRow = allocationsQ.data?.find(
      (item) => normalizeDepartment(item.department) === department,
    )

    const allocatedBudget =
      (allocationRow && allocationRow.allocatedAmount > 0 ? allocationRow.allocatedAmount : null) ??
      (reportRow && reportRow.budget > 0 ? reportRow.budget : null) ??
      options?.fallbackAllocatedBudget ??
      0

    const liveUsed =
      typeof options?.liveUsedBudget === 'number' && Number.isFinite(options.liveUsedBudget)
        ? options.liveUsedBudget
        : null

    const usedBudget =
      liveUsed !== null
        ? Math.max(liveUsed, reportRow?.spent ?? 0)
        : (reportRow?.spent ?? 0)

    const remainingBudget = allocatedBudget - usedBudget
    const utilizationPercent =
      allocatedBudget > 0 ? Number(((usedBudget / allocatedBudget) * 100).toFixed(1)) : 0
    const isExceeded = allocatedBudget > 0 ? usedBudget > allocatedBudget : usedBudget > 0

    return {
      canView: canViewReports || canViewAllocations,
      allocatedBudget,
      usedBudget,
      remainingBudget,
      utilizationPercent,
      isExceeded,
      isLoading:
        (canViewReports && departmentsQ.isLoading) ||
        (canViewAllocations && allocationsQ.isLoading),
    }
  }, [
    allocationsQ.data,
    allocationsQ.isLoading,
    canViewAllocations,
    canViewReports,
    department,
    departmentsQ.data,
    departmentsQ.isLoading,
    options?.fallbackAllocatedBudget,
    options?.liveUsedBudget,
  ])
}
