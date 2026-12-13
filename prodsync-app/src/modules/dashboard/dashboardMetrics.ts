import { formatCurrency } from '@/utils'
import type { LocationDashboardRecord } from '@/modules/locations/types'
import type {
  DashboardKpis,
  ProjectBudgetAllocation,
  ProjectRecord,
  ReportDepartmentRow,
} from '@/types'

export type DashboardMetricId =
  | 'total-budget'
  | 'actual-spent'
  | 'active-crew'
  | 'permissions-readiness'
  | 'pending-approvals'
  | 'todays-spend'
  | 'cash-flow'
  | 'ot-cost'
  | 'active-locations'
  | 'shoot-ready'
  | 'expired-permissions'

export interface DashboardMetricDefinition {
  id: DashboardMetricId
  label: string
  description: string
  requiresBudget?: boolean
  defaultEnabled: boolean
}

export const DASHBOARD_METRIC_CATALOG: DashboardMetricDefinition[] = [
  { id: 'total-budget', label: 'Total Budget', description: 'Project cap and department allocation coverage', requiresBudget: true, defaultEnabled: true },
  { id: 'actual-spent', label: 'Actual Spent', description: 'Recorded spend and remaining project balance', requiresBudget: true, defaultEnabled: true },
  { id: 'active-crew', label: 'Active Crew', description: 'Onboarded crew assigned to this project', defaultEnabled: true },
  { id: 'permissions-readiness', label: 'Permissions & Readiness', description: 'Shoot-ready sets and pending permits', defaultEnabled: true },
  { id: 'pending-approvals', label: 'Pending Approvals', description: 'Requests awaiting sign-off', defaultEnabled: true },
  { id: 'todays-spend', label: "Today's Spend", description: 'Daily financial expenditure snapshot', requiresBudget: true, defaultEnabled: false },
  { id: 'cash-flow', label: 'Cash Flow', description: 'Net available cash position', requiresBudget: true, defaultEnabled: false },
  { id: 'ot-cost', label: 'OT Cost Today', description: 'Estimated overtime liability today', defaultEnabled: false },
  { id: 'active-locations', label: 'Active Locations', description: 'Total scouted and active locations', defaultEnabled: false },
  { id: 'shoot-ready', label: 'Shoot Ready', description: 'Locations cleared for filming', defaultEnabled: false },
  { id: 'expired-permissions', label: 'Expired Permissions', description: 'Expired permits and 7-day renewals', defaultEnabled: false },
]

export const MIN_DASHBOARD_METRICS = 3

export function getDefaultDashboardMetricIds(canSeeBudget: boolean): DashboardMetricId[] {
  const allowed = DASHBOARD_METRIC_CATALOG.filter(item => canSeeBudget || !item.requiresBudget)
  const defaults = allowed.filter(item => item.defaultEnabled).map(item => item.id)
  if (defaults.length >= MIN_DASHBOARD_METRICS) return defaults
  return allowed.slice(0, Math.min(4, allowed.length)).map(item => item.id)
}

export function loadSavedMetricIds(storageKey: string, canSeeBudget: boolean): DashboardMetricId[] {
  const defaults = getDefaultDashboardMetricIds(canSeeBudget)
  if (typeof window === 'undefined') return defaults
  try {
    const raw = window.localStorage.getItem(storageKey)
    if (!raw) return defaults
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return defaults
    const validIds = new Set(
      DASHBOARD_METRIC_CATALOG.filter(item => canSeeBudget || !item.requiresBudget).map(item => item.id),
    )
    const filtered = parsed.filter((id): id is DashboardMetricId => typeof id === 'string' && validIds.has(id as DashboardMetricId))
    return filtered.length >= MIN_DASHBOARD_METRICS ? filtered : defaults
  } catch {
    return defaults
  }
}

export interface RenderedMetric {
  id: DashboardMetricId
  label: string
  value: string
  subLabel: string
  tone?: 'default' | 'warning' | 'critical'
}

export interface ReconciledDepartmentBudgetRow {
  department: string
  label: string
  allocated: number
  spent: number
}

export function reconcileDepartmentBudgetRows({
  budgetAllocations = [],
  reportDepartments = [],
  totalBudget = 0,
}: {
  budgetAllocations?: ProjectBudgetAllocation[]
  reportDepartments?: ReportDepartmentRow[]
  totalBudget?: number
}) {
  const map = new Map<string, ReconciledDepartmentBudgetRow>()

  for (const alloc of budgetAllocations) {
    const key = String(alloc.department).toLowerCase()
    const label = alloc.department.charAt(0).toUpperCase() + alloc.department.slice(1)
    const derivedFromPct =
      totalBudget > 0 && (alloc.allocatedPercentage ?? 0) > 0
        ? Number(((alloc.allocatedPercentage / 100) * totalBudget).toFixed(2))
        : 0
    const allocated = (alloc.allocatedAmount ?? 0) > 0 ? alloc.allocatedAmount : derivedFromPct
    map.set(key, {
      department: key,
      label,
      allocated,
      spent: 0,
    })
  }

  for (const row of reportDepartments) {
    const key = String(row.department).toLowerCase()
    const existing = map.get(key)
    const allocated = existing && existing.allocated > 0 ? existing.allocated : Math.max(0, row.budget ?? 0)
    map.set(key, {
      department: key,
      label: row.label || existing?.label || key.charAt(0).toUpperCase() + key.slice(1),
      allocated,
      spent: row.spent ?? 0,
    })
  }

  const rows = Array.from(map.values()).sort(
    (a, b) => Math.max(b.allocated, b.spent) - Math.max(a.allocated, a.spent),
  )
  const totalAllocated = Number(rows.reduce((sum, item) => sum + item.allocated, 0).toFixed(2))
  const totalSpent = Number(rows.reduce((sum, item) => sum + item.spent, 0).toFixed(2))
  const allocatedPct =
    totalBudget > 0 ? Number(((totalAllocated / totalBudget) * 100).toFixed(1)) : 0

  return {
    rows,
    totalAllocated,
    totalSpent,
    allocatedPct,
  }
}

export function buildDashboardMetrics({
  selectedIds,
  canSeeBudget,
  kpis,
  activeProject,
  budgetAllocations = [],
  reportDepartments = [],
  pendingApprovalsCount,
  locationsDashboard,
}: {
  selectedIds: DashboardMetricId[]
  canSeeBudget: boolean
  kpis: DashboardKpis
  activeProject: ProjectRecord | null
  budgetAllocations?: ProjectBudgetAllocation[]
  reportDepartments?: ReportDepartmentRow[]
  pendingApprovalsCount: number
  locationsDashboard?: LocationDashboardRecord
}): RenderedMetric[] {
  const currency = activeProject?.currency ?? 'INR'
  const totalBudget = Math.max(activeProject?.budgetUSD ?? 0, kpis.budgetTotalUSD ?? 0)
  const actualSpent = kpis.budgetActualUSD || activeProject?.spentAmount || 0
  const { allocatedPct } = reconcileDepartmentBudgetRows({
    budgetAllocations,
    reportDepartments,
    totalBudget,
  })
  const formattedAllocatedPct = allocatedPct.toFixed(1).replace(/\.0$/, '')
  const remaining = totalBudget - actualSpent
  const crewCount = activeProject?.activeCrew ?? kpis.activeCrew ?? 0

  const byId: Record<DashboardMetricId, RenderedMetric> = {
    'total-budget': {
      id: 'total-budget',
      label: 'Total Budget',
      value: formatCurrency(totalBudget, currency),
      subLabel: totalBudget > 0 ? `${formattedAllocatedPct}% allocated` : 'Not configured yet',
    },
    'actual-spent': {
      id: 'actual-spent',
      label: 'Actual Spent',
      value: formatCurrency(actualSpent, currency),
      subLabel:
        totalBudget > 0
          ? remaining >= 0
            ? `${formatCurrency(remaining, currency)} remaining`
            : `Over by ${formatCurrency(Math.abs(remaining), currency)}`
          : 'No spend logged',
      tone: remaining < 0 ? 'critical' : 'default',
    },
    'active-crew': {
      id: 'active-crew',
      label: 'Active Crew',
      value: String(crewCount),
      subLabel: `${crewCount === 1 ? '1 member' : `${crewCount} members`} assigned`,
    },
    'permissions-readiness': {
      id: 'permissions-readiness',
      label: 'Readiness',
      value: `${locationsDashboard?.shootReadyLocations ?? 0}/${locationsDashboard?.activeLocations ?? 0}`,
      subLabel: `${locationsDashboard?.pendingPermissions ?? 0} pending permits`,
      tone: (locationsDashboard?.expiredPermissions ?? 0) > 0 ? 'warning' : 'default',
    },
    'pending-approvals': {
      id: 'pending-approvals',
      label: 'Pending Approvals',
      value: String(pendingApprovalsCount),
      subLabel: pendingApprovalsCount === 0 ? 'All caught up' : 'Awaiting sign-off',
      tone: pendingApprovalsCount > 0 ? 'warning' : 'default',
    },
    'todays-spend': {
      id: 'todays-spend',
      label: "Today's Spend",
      value: formatCurrency(kpis.todaySpendUSD ?? 0, currency),
      subLabel: 'Current daily total',
    },
    'cash-flow': {
      id: 'cash-flow',
      label: 'Cash Flow',
      value: formatCurrency(kpis.cashFlowUSD ?? 0, currency),
      subLabel: 'Available reserve',
    },
    'ot-cost': {
      id: 'ot-cost',
      label: 'OT Cost Today',
      value: formatCurrency(kpis.otCostTodayUSD ?? 0, currency),
      subLabel: kpis.otCostTodayUSD > 0 ? 'From active OT groups' : 'No overtime logged',
      tone: kpis.otCostTodayUSD > 5000 ? 'warning' : 'default',
    },
    'active-locations': {
      id: 'active-locations',
      label: 'Active Locations',
      value: String(locationsDashboard?.activeLocations ?? 0),
      subLabel: 'Scouted & active sets',
    },
    'shoot-ready': {
      id: 'shoot-ready',
      label: 'Shoot Ready',
      value: String(locationsDashboard?.shootReadyLocations ?? 0),
      subLabel: 'Cleared for filming',
    },
    'expired-permissions': {
      id: 'expired-permissions',
      label: 'Expired Permits',
      value: String(locationsDashboard?.expiredPermissions ?? 0),
      subLabel: `${locationsDashboard?.expiringPermissions7Days ?? 0} expiring in 7 days`,
      tone: (locationsDashboard?.expiredPermissions ?? 0) > 0 ? 'critical' : 'default',
    },
  }

  return selectedIds
    .filter(id => canSeeBudget || !DASHBOARD_METRIC_CATALOG.find(item => item.id === id)?.requiresBudget)
    .map(id => byId[id])
}
