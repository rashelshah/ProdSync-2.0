import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  AlertTriangle,
  ArrowUpRight,
  BarChart3,
  Check,
  ChevronRight,
  History,
  PieChart,
  RotateCcw,
  Settings2,
  SlidersHorizontal,
} from 'lucide-react'
import { TaperedDivider } from '@/components/shared/TaperedDivider'
import { cn, formatCurrency, formatDate, timeAgo } from '@/utils'
import {
  MIN_DASHBOARD_METRICS,
  reconcileDepartmentBudgetRows,
  type DashboardMetricDefinition,
  type DashboardMetricId,
  type RenderedMetric,
} from '../dashboardMetrics'
import type { LocationDashboardRecord, LocationTimelineRecord } from '@/modules/locations/types'
import type {
  ActivityEvent,
  AlertItem,
  ProjectBudgetAllocation,
  ProjectRecord,
  ReportDepartmentRow,
} from '@/types'
import { BudgetAuditModal, BudgetHistoryTable } from './BudgetHistorySection'

function resolveAlertRoute(source?: string): string {
  switch (source) {
    case 'transport':
      return '/transport'
    case 'crew':
      return '/crew'
    case 'locations':
      return '/locations'
    case 'food_beverages':
      return '/food-beverages'
    case 'camera':
      return '/camera'
    case 'expenses':
      return '/expenses'
    case 'approvals':
      return '/approvals'
    case 'wardrobe':
      return '/wardrobe'
    case 'actors':
      return '/actors'
    case 'accommodation':
      return '/accommodation'
    default:
      return '/settings'
  }
}

function resolveActivityRoute(moduleName?: string): string {
  const normalized = (moduleName ?? '').toLowerCase()
  if (normalized.includes('location')) return '/locations'
  if (normalized.includes('transport') || normalized.includes('trip') || normalized.includes('fuel')) return '/transport'
  if (normalized.includes('crew') || normalized.includes('wage') || normalized.includes('attendance')) return '/crew'
  if (normalized.includes('food') || normalized.includes('cater') || normalized.includes('meal')) return '/food-beverages'
  if (normalized.includes('camera') || normalized.includes('asset')) return '/camera'
  if (normalized.includes('art') || normalized.includes('expense') || normalized.includes('prop')) return '/expenses'
  if (normalized.includes('wardrobe') || normalized.includes('costume')) return '/wardrobe'
  if (normalized.includes('actor') || normalized.includes('junior') || normalized.includes('cast')) return '/actors'
  if (normalized.includes('accom') || normalized.includes('hotel')) return '/accommodation'
  if (normalized.includes('approv')) return '/approvals'
  if (normalized.includes('budget') || normalized.includes('phase') || normalized.includes('setting')) return '/settings'
  return '/reports'
}

export function CustomizeKpisPopover({
  availableMetrics,
  selectedIds,
  onToggle,
  onReset,
}: {
  availableMetrics: DashboardMetricDefinition[]
  selectedIds: DashboardMetricId[]
  onToggle: (id: DashboardMetricId) => void
  onReset: () => void
}) {
  const [open, setOpen] = useState(false)
  const containerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const handleOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false)
      }
    }
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', handleOutside)
    document.addEventListener('keydown', handleKey)
    return () => {
      document.removeEventListener('mousedown', handleOutside)
      document.removeEventListener('keydown', handleKey)
    }
  }, [open])

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen(prev => !prev)}
        className="btn-soft"
        aria-expanded={open}
        aria-haspopup="dialog"
      >
        <SlidersHorizontal className="h-3.5 w-3.5" strokeWidth={1.75} />
        Customize
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Customize dashboard KPIs"
          className="absolute right-0 top-full z-40 mt-2 w-80 max-w-[calc(100vw-2rem)] rounded-xl border border-[color:var(--app-border-strong)] bg-[color:var(--app-surface-strong)] p-4 shadow-xl"
        >
          <div className="flex items-center justify-between gap-2 border-b border-[color:var(--app-border)] pb-3">
            <div>
              <p className="text-[13px] font-semibold text-[color:var(--app-text)]">Visible KPIs</p>
              <p className="text-[11px] text-[color:var(--app-muted)] tabular-nums">
                {selectedIds.length} of {availableMetrics.length} metrics shown · Min {MIN_DASHBOARD_METRICS}
              </p>
            </div>
            <button
              type="button"
              onClick={onReset}
              className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium text-[color:var(--app-accent-soft-text)] transition-colors hover:bg-[color:var(--app-accent-soft)]"
            >
              <RotateCcw className="h-3 w-3" />
              Reset
            </button>
          </div>

          <div className="mt-2 max-h-72 space-y-1 overflow-y-auto pr-1 settings-scrollbar">
            {availableMetrics.map(metric => {
              const isSelected = selectedIds.includes(metric.id)
              const isLocked = isSelected && selectedIds.length <= MIN_DASHBOARD_METRICS
              return (
                <button
                  key={metric.id}
                  type="button"
                  disabled={isLocked}
                  onClick={() => onToggle(metric.id)}
                  className={cn(
                    'flex w-full items-center justify-between gap-3 rounded-lg px-2.5 py-2 text-left transition-colors',
                    isSelected
                      ? 'bg-[color:var(--app-accent-soft)] text-[color:var(--app-text)]'
                      : 'text-[color:var(--app-text-secondary)] hover:bg-[color:var(--app-surface-muted)]',
                    isLocked && 'cursor-not-allowed opacity-70',
                  )}
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13px] font-medium">{metric.label}</p>
                    <p className="truncate text-[11px] text-[color:var(--app-muted)]">{metric.description}</p>
                  </div>
                  <span
                    className={cn(
                      'flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors',
                      isSelected
                        ? 'border-[color:var(--app-accent)] bg-[color:var(--app-accent)] text-[color:var(--app-accent-fg)]'
                        : 'border-[color:var(--app-border-strong)]',
                    )}
                  >
                    {isSelected ? <Check className="h-3 w-3" strokeWidth={2.5} /> : null}
                  </span>
                </button>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}

export function DashboardKpiStrip({ metrics }: { metrics: RenderedMetric[] }) {
  const count = metrics.length
  const gridColsClass =
    count <= 3
      ? 'grid-cols-1 sm:grid-cols-3'
      : count === 4
        ? 'grid-cols-2 lg:grid-cols-4'
        : count === 5
          ? 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-5'
          : 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-4'

  return (
    <div className="py-1">
      <TaperedDivider />
      <div className={cn('grid gap-x-6 gap-y-5 py-4', gridColsClass)}>
        {metrics.map((metric, idx) => (
          <div key={metric.id} className="relative flex min-w-0 items-stretch gap-5">
            {idx > 0 && count <= 5 && (
              <TaperedDivider orientation="vertical" className="-ml-3 hidden lg:block" />
            )}
            <div className="flex min-w-0 flex-1 flex-col justify-between gap-1.5">
              <p
                title={metric.label}
                className="truncate text-[11px] font-medium uppercase tracking-[0.14em] text-[color:var(--app-muted)]"
              >
                {metric.label}
              </p>
              <p className="truncate text-xl font-semibold tracking-tight text-[color:var(--app-text)] tabular-nums sm:text-2xl">
                {metric.value}
              </p>
              <p
                className={cn(
                  'truncate text-xs font-medium',
                  metric.tone === 'critical'
                    ? 'text-red-500 dark:text-red-400'
                    : metric.tone === 'warning'
                      ? 'text-[color:var(--app-accent-soft-text)]'
                      : 'text-[color:var(--app-muted)]',
                )}
              >
                {metric.subLabel}
              </p>
            </div>
          </div>
        ))}
      </div>
      <TaperedDivider />
    </div>
  )
}

export function DepartmentBudgetChart({
  activeProject,
  budgetAllocations = [],
  reportDepartments,
  canSeeBudget,
  locationsDashboard,
  onConfigureBudget,
}: {
  activeProject: ProjectRecord | null
  budgetAllocations?: ProjectBudgetAllocation[]
  reportDepartments: ReportDepartmentRow[]
  canSeeBudget: boolean
  locationsDashboard?: LocationDashboardRecord
  onConfigureBudget: () => void
}) {
  const [mode, setMode] = useState<'breakdown' | 'readiness' | 'history'>(
    canSeeBudget ? 'breakdown' : 'readiness',
  )
  const [hoveredDept, setHoveredDept] = useState<string | null>(null)
  const [auditModalOpen, setAuditModalOpen] = useState(false)
  const currency = activeProject?.currency ?? 'INR'
  const projectBudget = activeProject?.budgetUSD ?? 0

  const reconciled = useMemo(
    () =>
      reconcileDepartmentBudgetRows({
        budgetAllocations,
        reportDepartments,
        totalBudget: projectBudget,
      }),
    [budgetAllocations, projectBudget, reportDepartments],
  )

  const { rows, totalAllocated, totalSpent, allocatedPct } = reconciled
  const effectiveBudget = projectBudget > 0 ? projectBudget : totalAllocated
  const maxBarValue = rows.reduce((max, item) => Math.max(max, item.allocated, item.spent), 0)
  const hasFinancialRows = rows.some(r => r.allocated > 0 || r.spent > 0)

  const readinessTotal = locationsDashboard?.activeLocations ?? 0
  const readinessReady = locationsDashboard?.shootReadyLocations ?? 0
  const readinessPct = readinessTotal > 0 ? Math.round((readinessReady / readinessTotal) * 100) : 0

  return (
    <div className="flex min-w-0 flex-col justify-between">
      <div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-[15px] font-semibold tracking-tight text-[color:var(--app-text)]">
              {mode === 'history'
                ? 'Budget Revision History'
                : mode === 'breakdown' && canSeeBudget
                  ? 'Department Budget vs. Actuals'
                  : 'Operational Readiness & Spend Mix'}
            </h2>
            <p className="mt-0.5 text-[12.5px] text-[color:var(--app-muted)]">
              {mode === 'history'
                ? 'Audited changes to project cap, department allocations, and expenses.'
                : mode === 'breakdown' && canSeeBudget
                  ? `${allocatedPct.toFixed(1).replace(/\.0$/, '')}% allocated · ${formatCurrency(totalAllocated, currency)} across departments`
                  : 'Budget utilization and location permission status.'}
            </p>
          </div>

          <div className="flex items-center gap-0.5 rounded-lg border border-[color:var(--app-border)] bg-[color:var(--app-surface)] p-0.5">
            {canSeeBudget && (
              <button
                type="button"
                onClick={() => setMode('breakdown')}
                className={cn(
                  'inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-[11.5px] font-medium transition-colors',
                  mode === 'breakdown'
                    ? 'bg-[color:var(--app-accent)] font-semibold text-[color:var(--app-accent-fg)]'
                    : 'text-[color:var(--app-muted)] hover:text-[color:var(--app-text)]',
                )}
              >
                <BarChart3 className="h-3.5 w-3.5" aria-hidden="true" />
                Breakdown
              </button>
            )}
            <button
              type="button"
              onClick={() => setMode('readiness')}
              className={cn(
                'inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-[11.5px] font-medium transition-colors',
                mode === 'readiness'
                  ? 'bg-[color:var(--app-accent)] font-semibold text-[color:var(--app-accent-fg)]'
                  : 'text-[color:var(--app-muted)] hover:text-[color:var(--app-text)]',
              )}
            >
              <PieChart className="h-3.5 w-3.5" aria-hidden="true" />
              Summary
            </button>
            {canSeeBudget && (
              <button
                type="button"
                onClick={() => setMode('history')}
                className={cn(
                  'inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-[11.5px] font-medium transition-colors',
                  mode === 'history'
                    ? 'bg-[color:var(--app-accent)] font-semibold text-[color:var(--app-accent-fg)]'
                    : 'text-[color:var(--app-muted)] hover:text-[color:var(--app-text)]',
                )}
              >
                <History className="h-3.5 w-3.5" aria-hidden="true" />
                Budget History
              </button>
            )}
          </div>
        </div>

        <TaperedDivider className="my-4" />

        {mode === 'history' && canSeeBudget ? (
          <BudgetHistoryTable
            projectId={activeProject?.id}
            currency={currency}
            defaultPageSize={5}
            onOpenFullAudit={() => setAuditModalOpen(true)}
          />
        ) : mode === 'breakdown' && canSeeBudget ? (
          !hasFinancialRows ? (
            <div className="flex flex-col items-center justify-center py-10 text-center">
              <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-[color:var(--app-border)] bg-[color:var(--app-surface)] text-[color:var(--app-muted)]">
                <BarChart3 className="h-5 w-5" strokeWidth={1.75} />
              </div>
              <p className="mt-3 text-sm font-medium text-[color:var(--app-text)]">No department spend recorded yet</p>
              <p className="mt-1 max-w-sm text-[13px] text-[color:var(--app-muted)]">
                Allocate department budgets in Settings to track planned caps against live production expenses.
              </p>
              <button
                type="button"
                onClick={onConfigureBudget}
                className="btn-primary mt-4 h-8 px-3 text-xs"
              >
                <Settings2 className="h-3.5 w-3.5" />
                Configure Budget
              </button>
            </div>
          ) : (
            <div className="max-h-[360px] space-y-3 overflow-y-auto pr-1 settings-scrollbar">
              {rows.map(row => {
                const base = maxBarValue > 0 ? maxBarValue : 1
                const allocWidth = Math.max(0, Math.min((row.allocated / base) * 100, 100))
                const spentWidth = Math.max(0, Math.min((row.spent / base) * 100, 100))
                const ratio = row.allocated > 0 ? Math.round((row.spent / row.allocated) * 100) : row.spent > 0 ? 100 : 0
                const isOver = row.allocated > 0 ? row.spent > row.allocated : row.spent > 0

                return (
                  <div
                    key={row.department}
                    onMouseEnter={() => setHoveredDept(row.department)}
                    onMouseLeave={() => setHoveredDept(null)}
                    className={cn(
                      'rounded-lg px-2 py-1.5 transition-colors',
                      hoveredDept === row.department && 'bg-[color:var(--app-surface-recessed)]',
                    )}
                    title={`${row.label}: ${formatCurrency(row.spent, currency)} spent of ${formatCurrency(row.allocated, currency)} allocated (${ratio}%)`}
                  >
                    <div className="flex items-center justify-between gap-3 text-[13px]">
                      <span className="truncate font-medium text-[color:var(--app-text)]">{row.label}</span>
                      <div className="flex shrink-0 items-center gap-2.5 tabular-nums">
                        <span className="text-xs text-[color:var(--app-muted)]">
                          {formatCurrency(row.spent, currency)} / {formatCurrency(row.allocated, currency)}
                        </span>
                        <span className={cn('w-10 text-right text-xs font-semibold', isOver ? 'text-red-500' : 'text-[color:var(--app-text)]')}>
                          {ratio}%
                        </span>
                      </div>
                    </div>
                    <div className="relative mt-2 h-2 w-full overflow-hidden rounded-full bg-[color:var(--app-surface-muted)]">
                      <div
                        className="absolute inset-y-0 left-0 rounded-full bg-[color:var(--app-accent)]/25"
                        style={{ width: `${allocWidth}%` }}
                      />
                      <div
                        className={cn('relative h-full rounded-full transition-[width] duration-300', isOver ? 'bg-red-500' : 'bg-[color:var(--app-accent)]')}
                        style={{ width: `${spentWidth}%` }}
                      />
                    </div>
                  </div>
                )
              })}
            </div>
          )
        ) : (
          <div className="space-y-5 py-1">
            {canSeeBudget && (
              <div>
                <div className="flex items-center justify-between text-[13px]">
                  <span className="font-medium text-[color:var(--app-text)]">Spend vs. Total Budget</span>
                  <span className="tabular-nums text-xs text-[color:var(--app-muted)]">
                    {formatCurrency(totalSpent, currency)} / {formatCurrency(effectiveBudget, currency)}
                  </span>
                </div>
                <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-[color:var(--app-surface-muted)]">
                  <div
                    className={cn(
                      'h-full rounded-full transition-[width]',
                      totalSpent > effectiveBudget && effectiveBudget > 0 ? 'bg-red-500' : 'bg-[color:var(--app-accent)]',
                    )}
                    style={{ width: `${effectiveBudget > 0 ? Math.min(100, Math.round((totalSpent / effectiveBudget) * 100)) : 0}%` }}
                  />
                </div>
              </div>
            )}

            <div>
              <div className="flex items-center justify-between text-[13px]">
                <span className="font-medium text-[color:var(--app-text)]">Location Readiness</span>
                <span className="tabular-nums text-xs font-semibold text-[color:var(--app-text)]">
                  {readinessReady} / {readinessTotal} Shoot Ready ({readinessPct}%)
                </span>
              </div>
              <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-[color:var(--app-surface-muted)]">
                <div
                  className="h-full rounded-full bg-[color:var(--app-accent)] transition-[width]"
                  style={{ width: `${readinessPct}%` }}
                />
              </div>
              <div className="mt-3 grid grid-cols-3 divide-x divide-[color:var(--app-hairline)] text-xs">
                <div className="pr-3">
                  <span className="text-[color:var(--app-muted)]">Active Sets</span>
                  <p className="mt-0.5 font-semibold text-[color:var(--app-text)] tabular-nums">{readinessTotal}</p>
                </div>
                <div className="px-3">
                  <span className="text-[color:var(--app-muted)]">Pending Permits</span>
                  <p className="mt-0.5 font-semibold text-[color:var(--app-text)] tabular-nums">{locationsDashboard?.pendingPermissions ?? 0}</p>
                </div>
                <div className="pl-3">
                  <span className="text-[color:var(--app-muted)]">Expiring (7d)</span>
                  <p className={cn('mt-0.5 font-semibold tabular-nums', (locationsDashboard?.expiringPermissions7Days ?? 0) > 0 ? 'text-[color:var(--app-accent)]' : 'text-[color:var(--app-text)]')}>
                    {locationsDashboard?.expiringPermissions7Days ?? 0}
                  </p>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {canSeeBudget && mode !== 'history' && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[color:var(--app-hairline)] pt-3 text-xs text-[color:var(--app-muted)]">
          <div className="flex items-center gap-4">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-[color:var(--app-accent)]" />
              Actual Spent
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-[color:var(--app-accent)]/35" />
              Allocated Cap
            </span>
          </div>
          <button
            type="button"
            onClick={onConfigureBudget}
            className="inline-flex items-center gap-1 font-medium text-[color:var(--app-accent-soft-text)] transition-colors hover:opacity-85"
          >
            Manage Budget
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      <BudgetAuditModal
        open={auditModalOpen}
        onClose={() => setAuditModalOpen(false)}
        projectId={activeProject?.id}
        projectName={activeProject?.name}
        currency={currency}
      />
    </div>
  )
}

export function LiveSignalsFeed({
  alerts,
  events,
  locationEvents = [],
}: {
  alerts: AlertItem[]
  events: ActivityEvent[]
  locationEvents?: LocationTimelineRecord[]
}) {
  const navigate = useNavigate()
  const [tab, setTab] = useState<'alerts' | 'activity'>(alerts.length > 0 ? 'alerts' : 'activity')

  const combinedActivity = useMemo(() => {
    const items = [
      ...events.map(event => ({
        id: `ev-${event.id}`,
        title: event.title,
        description: event.description,
        meta: `${event.module} · ${timeAgo(new Date(event.timestamp))}`,
        href: resolveActivityRoute(event.module),
        sortAt: new Date(event.timestamp).getTime(),
      })),
      ...locationEvents.map(event => ({
        id: `loc-${event.id}`,
        title: event.title,
        description: event.description,
        meta: `Locations · ${formatDate(event.eventAt)}`,
        href: '/locations',
        sortAt: new Date(event.eventAt).getTime(),
      })),
    ]
    return items.sort((a, b) => (Number.isNaN(b.sortAt) ? 0 : b.sortAt) - (Number.isNaN(a.sortAt) ? 0 : a.sortAt))
  }, [events, locationEvents])

  return (
    <div className="flex min-w-0 flex-col">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="text-[15px] font-semibold tracking-tight text-[color:var(--app-text)]">Live Signals</h2>
          <p className="mt-0.5 text-[12.5px] text-[color:var(--app-muted)]">
            Operational warnings and cross-department milestones.
          </p>
        </div>

        <div className="flex items-center gap-0.5 rounded-lg border border-[color:var(--app-border)] bg-[color:var(--app-surface)] p-0.5">
          <button
            type="button"
            onClick={() => setTab('alerts')}
            className={cn(
              'inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-[11.5px] font-medium transition-colors',
              tab === 'alerts'
                ? 'bg-[color:var(--app-accent)] font-semibold text-[color:var(--app-accent-fg)]'
                : 'text-[color:var(--app-muted)] hover:text-[color:var(--app-text)]',
            )}
          >
            Alerts
            <span className="tabular-nums opacity-80">({alerts.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('activity')}
            className={cn(
              'inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-[11.5px] font-medium transition-colors',
              tab === 'activity'
                ? 'bg-[color:var(--app-accent)] font-semibold text-[color:var(--app-accent-fg)]'
                : 'text-[color:var(--app-muted)] hover:text-[color:var(--app-text)]',
            )}
          >
            Activity
            <span className="tabular-nums opacity-80">({combinedActivity.length})</span>
          </button>
        </div>
      </div>

      <TaperedDivider className="my-4" />

      <div className="max-h-[420px] divide-y divide-[color:var(--app-hairline)] overflow-y-auto pr-1 settings-scrollbar">
        {tab === 'alerts' ? (
          alerts.length === 0 ? (
            <div className="py-12 text-center text-[13px] text-[color:var(--app-muted)]">
              No active priority alerts.
            </div>
          ) : (
            alerts.map(alert => (
              <button
                key={alert.id}
                type="button"
                onClick={() => navigate(resolveAlertRoute(alert.source))}
                className="group flex w-full items-start gap-3 px-2 py-3 text-left transition-colors hover:bg-[color:var(--app-surface-recessed)]"
              >
                <span
                  className={cn(
                    'mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg',
                    alert.severity === 'critical'
                      ? 'bg-[color:var(--app-danger-soft)] text-red-500 dark:text-red-400'
                      : 'bg-[color:var(--app-accent-soft)] text-[color:var(--app-accent-soft-text)]',
                  )}
                >
                  <AlertTriangle className="h-3.5 w-3.5" strokeWidth={1.75} />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <p className="truncate text-[13px] font-medium text-[color:var(--app-text)]">
                      {alert.title}
                    </p>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <span
                        className={cn(
                          'text-[10.5px] font-semibold uppercase tracking-wider',
                          alert.severity === 'critical'
                            ? 'text-red-500 dark:text-red-400'
                            : 'text-[color:var(--app-accent-soft-text)]',
                        )}
                      >
                        {alert.severity}
                      </span>
                      <ArrowUpRight className="h-3.5 w-3.5 text-[color:var(--app-muted)] opacity-0 transition-opacity group-hover:opacity-100" />
                    </div>
                  </div>
                  <p className="mt-0.5 line-clamp-2 text-[12px] leading-relaxed text-[color:var(--app-muted)]">
                    {alert.message}
                  </p>
                </div>
              </button>
            ))
          )
        ) : combinedActivity.length === 0 ? (
          <div className="py-12 text-center text-[13px] text-[color:var(--app-muted)]">
            No project activity recorded yet.
          </div>
        ) : (
          combinedActivity.map(item => (
            <button
              key={item.id}
              type="button"
              onClick={() => navigate(item.href)}
              className="group block w-full px-2 py-3 text-left transition-colors hover:bg-[color:var(--app-surface-recessed)]"
            >
              <div className="flex items-center justify-between gap-3">
                <p className="truncate text-[13px] font-medium text-[color:var(--app-text)]">
                  {item.title}
                </p>
                <div className="flex shrink-0 items-center gap-1.5 text-[11px] text-[color:var(--app-muted)]">
                  <span>{item.meta}</span>
                  <ArrowUpRight className="h-3 w-3 opacity-0 transition-opacity group-hover:opacity-100" />
                </div>
              </div>
              {item.description ? (
                <p className="mt-0.5 line-clamp-2 text-[12px] leading-relaxed text-[color:var(--app-muted)]">
                  {item.description}
                </p>
              ) : null}
            </button>
          ))
        )}
      </div>
    </div>
  )
}
