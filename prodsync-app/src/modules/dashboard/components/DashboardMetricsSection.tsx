import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle, BarChart3, Check, ChevronRight, PieChart, RotateCcw, Settings2, SlidersHorizontal } from 'lucide-react'
import { Surface } from '@/components/shared/Surface'
import { TaperedDivider } from '@/components/shared/TaperedDivider'
import { cn, formatCurrency, formatDate, timeAgo } from '@/utils'
import {
  MIN_DASHBOARD_METRICS,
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
          className="absolute right-0 top-full z-40 mt-2 w-80 max-w-[calc(100vw-2rem)] rounded-xl border border-zinc-200 bg-white p-4 shadow-xl dark:border-zinc-800 dark:bg-zinc-950"
        >
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-zinc-200/80 dark:border-zinc-800">
            <div>
              <p className="text-[13px] font-semibold text-zinc-900 dark:text-white">Visible KPIs</p>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400 tabular-nums">
                {selectedIds.length} of {availableMetrics.length} metrics shown · Min {MIN_DASHBOARD_METRICS}
              </p>
            </div>
            <button
              type="button"
              onClick={onReset}
              className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium text-orange-600 transition-colors hover:bg-orange-500/10 dark:text-orange-400"
            >
              <RotateCcw className="h-3 w-3" />
              Reset
            </button>
          </div>

          <div className="mt-2 max-h-72 space-y-1 overflow-y-auto settings-scrollbar pr-1">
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
                      ? 'bg-orange-500/10 text-zinc-900 dark:text-white'
                      : 'text-zinc-600 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-900',
                    isLocked && 'cursor-not-allowed opacity-70',
                  )}
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13px] font-medium">{metric.label}</p>
                    <p className="truncate text-[11px] text-zinc-500 dark:text-zinc-400">{metric.description}</p>
                  </div>
                  <span
                    className={cn(
                      'flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors',
                      isSelected
                        ? 'border-orange-500 bg-orange-500 text-black'
                        : 'border-zinc-300 dark:border-zinc-700',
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
              <TaperedDivider orientation="vertical" className="hidden lg:block -ml-3" />
            )}
            <div className="flex min-w-0 flex-1 flex-col justify-between gap-1.5">
              <p
                title={metric.label}
                className="truncate text-[11px] font-medium uppercase tracking-[0.14em] text-zinc-500 dark:text-zinc-400"
              >
                {metric.label}
              </p>
              <p className="truncate text-xl font-semibold tracking-tight text-zinc-900 tabular-nums dark:text-white sm:text-2xl">
                {metric.value}
              </p>
              <p
                className={cn(
                  'truncate text-xs font-medium',
                  metric.tone === 'critical'
                    ? 'text-red-500 dark:text-red-400'
                    : metric.tone === 'warning'
                      ? 'text-orange-600 dark:text-orange-400'
                      : 'text-zinc-500 dark:text-zinc-400',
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

interface DepartmentBarDatum {
  department: string
  label: string
  allocated: number
  spent: number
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
  const [mode, setMode] = useState<'breakdown' | 'readiness'>(canSeeBudget ? 'breakdown' : 'readiness')
  const [hoveredDept, setHoveredDept] = useState<string | null>(null)
  const currency = activeProject?.currency ?? 'INR'

  const rows: DepartmentBarDatum[] = useMemo(() => {
    const map = new Map<string, DepartmentBarDatum>()

    for (const alloc of budgetAllocations) {
      const key = String(alloc.department).toLowerCase()
      const label = alloc.department.charAt(0).toUpperCase() + alloc.department.slice(1)
      map.set(key, {
        department: key,
        label,
        allocated: alloc.allocatedAmount ?? 0,
        spent: 0,
      })
    }

    for (const row of reportDepartments) {
      const key = String(row.department).toLowerCase()
      const existing = map.get(key)
      map.set(key, {
        department: key,
        label: row.label || existing?.label || key,
        allocated: row.budget > 0 ? row.budget : existing?.allocated ?? 0,
        spent: row.spent ?? 0,
      })
    }

    return Array.from(map.values()).sort((a, b) => Math.max(b.allocated, b.spent) - Math.max(a.allocated, a.spent))
  }, [budgetAllocations, reportDepartments])

  const totalAllocated = rows.reduce((sum, item) => sum + item.allocated, 0)
  const totalSpent = rows.reduce((sum, item) => sum + item.spent, 0)
  const projectBudget = activeProject?.budgetUSD ?? totalAllocated
  const maxBarValue = rows.reduce((max, item) => Math.max(max, item.allocated, item.spent), 0)
  const hasFinancialRows = rows.some(r => r.allocated > 0 || r.spent > 0)

  const readinessTotal = locationsDashboard?.activeLocations ?? 0
  const readinessReady = locationsDashboard?.shootReadyLocations ?? 0
  const readinessPct = readinessTotal > 0 ? Math.round((readinessReady / readinessTotal) * 100) : 0

  return (
    <Surface variant="raised" padding="none" className="p-5 flex flex-col justify-between">
      <div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="section-title">
              {mode === 'breakdown' && canSeeBudget ? 'Department Budget vs. Actuals' : 'Operational Readiness & Spend Mix'}
            </h2>
            <p className="mt-0.5 text-[13px] text-zinc-500 dark:text-zinc-400">
              {mode === 'breakdown' && canSeeBudget
                ? 'Allocated budgets compared against recorded actual spend.'
                : 'Budget utilization and location permission status.'}
            </p>
          </div>

          <div className="flex items-center gap-1 rounded-lg border border-zinc-200 bg-zinc-50 p-0.5 dark:border-zinc-800 dark:bg-zinc-900">
            {canSeeBudget && (
              <button
                type="button"
                onClick={() => setMode('breakdown')}
                className={cn(
                  'inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium transition-colors',
                  mode === 'breakdown'
                    ? 'bg-orange-500 text-black font-semibold'
                    : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-white',
                )}
              >
                <BarChart3 className="h-3.5 w-3.5" />
                Breakdown
              </button>
            )}
            <button
              type="button"
              onClick={() => setMode('readiness')}
              className={cn(
                'inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium transition-colors',
                mode === 'readiness'
                  ? 'bg-orange-500 text-black font-semibold'
                  : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-white',
              )}
            >
              <PieChart className="h-3.5 w-3.5" />
              Summary
            </button>
          </div>
        </div>

        <TaperedDivider className="my-4" />

        {mode === 'breakdown' && canSeeBudget ? (
          !hasFinancialRows ? (
            <div className="flex flex-col items-center justify-center py-10 text-center">
              <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-zinc-200 bg-zinc-50 text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400">
                <BarChart3 className="h-5 w-5" strokeWidth={1.75} />
              </div>
              <p className="mt-3 text-sm font-medium text-zinc-900 dark:text-white">No department spend recorded yet</p>
              <p className="mt-1 max-w-sm text-[13px] text-zinc-500 dark:text-zinc-400">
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
            <div className="max-h-[340px] space-y-3.5 overflow-y-auto pr-1 settings-scrollbar">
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
                      hoveredDept === row.department && 'bg-zinc-100/70 dark:bg-white/[0.03]',
                    )}
                    title={`${row.label}: ${formatCurrency(row.spent, currency)} spent of ${formatCurrency(row.allocated, currency)} allocated (${ratio}%)`}
                  >
                    <div className="flex items-center justify-between gap-3 text-[13px]">
                      <span className="truncate font-medium text-zinc-900 dark:text-white">{row.label}</span>
                      <div className="flex shrink-0 items-center gap-2.5 tabular-nums">
                        <span className="text-xs text-zinc-500 dark:text-zinc-400">
                          {formatCurrency(row.spent, currency)} / {formatCurrency(row.allocated, currency)}
                        </span>
                        <span className={cn('w-10 text-right text-xs font-semibold', isOver ? 'text-red-500' : 'text-zinc-900 dark:text-white')}>
                          {ratio}%
                        </span>
                      </div>
                    </div>
                    <div className="relative mt-2 h-2 w-full overflow-hidden rounded-full bg-zinc-200/80 dark:bg-zinc-800">
                      <div
                        className="absolute inset-y-0 left-0 rounded-full bg-orange-500/25"
                        style={{ width: `${allocWidth}%` }}
                      />
                      <div
                        className={cn('relative h-full rounded-full transition-[width] duration-300', isOver ? 'bg-red-500' : 'bg-orange-500')}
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
                  <span className="font-medium text-zinc-900 dark:text-white">Spend vs. Total Budget</span>
                  <span className="tabular-nums text-xs text-zinc-500 dark:text-zinc-400">
                    {formatCurrency(totalSpent, currency)} / {formatCurrency(projectBudget, currency)}
                  </span>
                </div>
                <div className="mt-2 h-2.5 w-full overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-800">
                  <div
                    className={cn(
                      'h-full rounded-full transition-[width]',
                      totalSpent > projectBudget && projectBudget > 0 ? 'bg-red-500' : 'bg-orange-500',
                    )}
                    style={{ width: `${projectBudget > 0 ? Math.min(100, Math.round((totalSpent / projectBudget) * 100)) : 0}%` }}
                  />
                </div>
              </div>
            )}

            <div>
              <div className="flex items-center justify-between text-[13px]">
                <span className="font-medium text-zinc-900 dark:text-white">Location Readiness</span>
                <span className="tabular-nums text-xs font-semibold text-zinc-900 dark:text-white">
                  {readinessReady} / {readinessTotal} Shoot Ready ({readinessPct}%)
                </span>
              </div>
              <div className="mt-2 h-2.5 w-full overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-800">
                <div
                  className="h-full rounded-full bg-orange-500 transition-[width]"
                  style={{ width: `${readinessPct}%` }}
                />
              </div>
              <div className="mt-3 grid grid-cols-3 divide-x divide-zinc-200/70 text-xs dark:divide-zinc-800">
                <div className="pr-3">
                  <span className="text-zinc-500 dark:text-zinc-400">Active Sets</span>
                  <p className="mt-0.5 font-semibold text-zinc-900 tabular-nums dark:text-white">{readinessTotal}</p>
                </div>
                <div className="px-3">
                  <span className="text-zinc-500 dark:text-zinc-400">Pending Permits</span>
                  <p className="mt-0.5 font-semibold text-zinc-900 tabular-nums dark:text-white">{locationsDashboard?.pendingPermissions ?? 0}</p>
                </div>
                <div className="pl-3">
                  <span className="text-zinc-500 dark:text-zinc-400">Expiring (7d)</span>
                  <p className={cn('mt-0.5 font-semibold tabular-nums', (locationsDashboard?.expiringPermissions7Days ?? 0) > 0 ? 'text-orange-500' : 'text-zinc-900 dark:text-white')}>
                    {locationsDashboard?.expiringPermissions7Days ?? 0}
                  </p>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {canSeeBudget && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-zinc-200/70 pt-3 text-xs text-zinc-500 dark:border-zinc-800 dark:text-zinc-400">
          <div className="flex items-center gap-4">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-orange-500" />
              Actual Spent
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-orange-500/35" />
              Allocated Cap
            </span>
          </div>
          <button
            type="button"
            onClick={onConfigureBudget}
            className="inline-flex items-center gap-1 font-medium text-orange-600 transition-colors hover:text-orange-500 dark:text-orange-400"
          >
            Manage Budget
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </Surface>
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
  const [tab, setTab] = useState<'alerts' | 'activity'>(alerts.length > 0 ? 'alerts' : 'activity')

  const combinedActivity = useMemo(() => {
    const items = [
      ...events.map(event => ({
        id: `ev-${event.id}`,
        title: event.title,
        description: event.description,
        meta: `${event.module} · ${timeAgo(new Date(event.timestamp))}`,
        sortAt: new Date(event.timestamp).getTime(),
      })),
      ...locationEvents.map(event => ({
        id: `loc-${event.id}`,
        title: event.title,
        description: event.description,
        meta: `Locations · ${formatDate(event.eventAt)}`,
        sortAt: new Date(event.eventAt).getTime(),
      })),
    ]
    return items.sort((a, b) => (Number.isNaN(b.sortAt) ? 0 : b.sortAt) - (Number.isNaN(a.sortAt) ? 0 : a.sortAt))
  }, [events, locationEvents])

  return (
    <Surface variant="raised" padding="none" className="flex flex-col overflow-hidden">
      <div className="flex items-center justify-between gap-3 border-b border-zinc-200/80 px-5 py-3.5 dark:border-zinc-800">
        <h2 className="section-title">Live Signals</h2>
        <div className="flex items-center gap-1 rounded-lg border border-zinc-200 bg-zinc-50 p-0.5 dark:border-zinc-800 dark:bg-zinc-900">
          <button
            type="button"
            onClick={() => setTab('alerts')}
            className={cn(
              'inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium transition-colors',
              tab === 'alerts'
                ? 'bg-orange-500 text-black font-semibold'
                : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-white',
            )}
          >
            Alerts
            <span className="tabular-nums opacity-80">({alerts.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('activity')}
            className={cn(
              'inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium transition-colors',
              tab === 'activity'
                ? 'bg-orange-500 text-black font-semibold'
                : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-white',
            )}
          >
            Activity
            <span className="tabular-nums opacity-80">({combinedActivity.length})</span>
          </button>
        </div>
      </div>

      <div className="max-h-[420px] divide-y divide-zinc-200/70 overflow-y-auto px-5 settings-scrollbar dark:divide-zinc-800/80">
        {tab === 'alerts' ? (
          alerts.length === 0 ? (
            <div className="py-12 text-center text-[13px] text-zinc-500 dark:text-zinc-400">
              No active priority alerts.
            </div>
          ) : (
            alerts.map(alert => (
              <div key={alert.id} className="flex items-start gap-3 py-3.5">
                <span
                  className={cn(
                    'mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg',
                    alert.severity === 'critical'
                      ? 'bg-red-500/10 text-red-500'
                      : 'bg-orange-500/10 text-orange-500',
                  )}
                >
                  <AlertTriangle className="h-3.5 w-3.5" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <p className="truncate text-[13.5px] font-medium text-zinc-900 dark:text-white">{alert.title}</p>
                    <span
                      className={cn(
                        'shrink-0 text-[10.5px] font-semibold uppercase tracking-wider',
                        alert.severity === 'critical' ? 'text-red-500' : 'text-orange-500',
                      )}
                    >
                      {alert.severity}
                    </span>
                  </div>
                  <p className="mt-0.5 line-clamp-2 text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">{alert.message}</p>
                </div>
              </div>
            ))
          )
        ) : combinedActivity.length === 0 ? (
          <div className="py-12 text-center text-[13px] text-zinc-500 dark:text-zinc-400">
            No project activity recorded yet.
          </div>
        ) : (
          combinedActivity.map(item => (
            <Fragment key={item.id}>
              <div className="py-3.5">
                <div className="flex items-center justify-between gap-3">
                  <p className="truncate text-[13.5px] font-medium text-zinc-900 dark:text-white">{item.title}</p>
                  <span className="shrink-0 text-[11px] text-zinc-500 dark:text-zinc-400">{item.meta}</span>
                </div>
                {item.description && (
                  <p className="mt-0.5 line-clamp-2 text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">{item.description}</p>
                )}
              </div>
            </Fragment>
          ))
        )}
      </div>
    </Surface>
  )
}
