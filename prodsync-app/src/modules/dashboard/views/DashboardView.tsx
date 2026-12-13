import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { Plus } from 'lucide-react'
import { useDashboardData } from '../hooks/useDashboardData'
import {
  CustomizeKpisPopover,
  DashboardKpiStrip,
  DepartmentBudgetChart,
  LiveSignalsFeed,
} from '../components/DashboardMetricsSection'
import {
  buildDashboardMetrics,
  DASHBOARD_METRIC_CATALOG,
  getDefaultDashboardMetricIds,
  loadSavedMetricIds,
  MIN_DASHBOARD_METRICS,
  type DashboardMetricId,
} from '../dashboardMetrics'
import { PageHeader } from '@/components/shared/PageHeader'
import { TaperedDivider } from '@/components/shared/TaperedDivider'
import { EmptyState, ErrorState, PageLoader } from '@/components/system/SystemStates'
import { useAuthStore } from '@/features/auth/auth.store'
import { useResolvedProjectContext } from '@/features/projects/useResolvedProjectContext'
import { formatProjectPhase, useProjectWorkflow } from '@/features/workflow/projectWorkflow'
import { normalizeCrewPlanningDepartments, summarizeCrewPlanningDepartments } from '@/modules/projects/planningTemplates'
import { projectsService } from '@/services/projects.service'
import { cn, formatCurrency } from '@/utils'
import { MissionControlMobile } from '../components/mission_control_mobile'

export function DashboardView() {
  const {
    isLoading,
    isError,
    kpis,
    deptSnapshots,
    pendingApprovals,
    alerts,
    events,
    locationsDashboard,
    reportDepartments,
    budgetAllocations,
    canSeeBudget,
  } = useDashboardData()

  const user = useAuthStore(s => s.user)
  const { activeProject, activeProjectId } = useResolvedProjectContext()
  const { phase, quickActions } = useProjectWorkflow()
  const navigate = useNavigate()
  const [metricOverrides, setMetricOverrides] = useState<Record<string, DashboardMetricId[]>>({})

  const storageKey = `prodsync.dashboard.kpis:${user?.id ?? 'anon'}:${activeProjectId ?? 'none'}`

  const availableMetrics = useMemo(
    () => DASHBOARD_METRIC_CATALOG.filter(item => canSeeBudget || !item.requiresBudget),
    [canSeeBudget],
  )

  const selectedMetricIds = useMemo(
    () => metricOverrides[storageKey] ?? loadSavedMetricIds(storageKey, canSeeBudget),
    [canSeeBudget, metricOverrides, storageKey],
  )

  function handleToggleMetric(metricId: DashboardMetricId) {
    const exists = selectedMetricIds.includes(metricId)
    if (exists && selectedMetricIds.length <= MIN_DASHBOARD_METRICS) return
    const nextIds = exists
      ? selectedMetricIds.filter(id => id !== metricId)
      : [...selectedMetricIds, metricId]

    try {
      window.localStorage.setItem(storageKey, JSON.stringify(nextIds))
    } catch {
      // Ignore storage quota issues.
    }
    setMetricOverrides(prev => ({ ...prev, [storageKey]: nextIds }))
  }

  function handleResetMetrics() {
    const defaults = getDefaultDashboardMetricIds(canSeeBudget)
    try {
      window.localStorage.removeItem(storageKey)
    } catch {
      // Ignore storage errors.
    }
    setMetricOverrides(prev => ({ ...prev, [storageKey]: defaults }))
  }

  const planningQ = useQuery({
    queryKey: ['project-planning', activeProjectId],
    queryFn: () => projectsService.getProjectPlanning(activeProjectId!),
    enabled: Boolean(activeProjectId) && canSeeBudget,
    staleTime: 20_000,
  })

  const renderedMetrics = useMemo(
    () =>
      buildDashboardMetrics({
        selectedIds: selectedMetricIds,
        canSeeBudget,
        kpis,
        activeProject,
        budgetAllocations,
        reportDepartments,
        pendingApprovalsCount: pendingApprovals.length,
        locationsDashboard,
      }),
    [activeProject, budgetAllocations, canSeeBudget, kpis, locationsDashboard, pendingApprovals.length, reportDepartments, selectedMetricIds],
  )

  const planning = planningQ.data
  const planningSections = planning?.sections ?? []
  const getPlanningPayload = (sectionType: string) =>
    planningSections.find(section => section.sectionType === sectionType)?.payload ?? {}
  const crewPlanning = getPlanningPayload('crew_planning')
  const castPlanning = getPlanningPayload('cast_planning')
  const expensePlanning = getPlanningPayload('expense_planning')
  // The planning view is the budget estimate; without budget access, show the operational dashboard instead.
  const isPlanningPhase = canSeeBudget && (!activeProject || activeProject.projectPhase === 'planning')

  if (isPlanningPhase) {
    const crewSummary = summarizeCrewPlanningDepartments(normalizeCrewPlanningDepartments(crewPlanning))
    const estimatedCrew = crewSummary.estimatedCrew || Number(crewPlanning.estimatedCrew ?? 0)
    const estimatedCast = Number(castPlanning.estimatedCast ?? 0)
    const estimatedBudget =
      (crewSummary.estimatedCost || Number(crewPlanning.estimatedCost ?? 0)) +
      Number(castPlanning.estimatedCost ?? 0) +
      Number(expensePlanning.estimatedCost ?? 0)
    const nextStep = planningSections.find(section => !section.isCompleted && !section.isSkipped)
    const currency = activeProject?.currency ?? 'INR'

    return (
      <div className="page-shell page-shell-narrow">
        <PageHeader
          eyebrow={formatProjectPhase(phase)}
          title={activeProject?.name ?? 'Production Planning'}
          subtitle={
            activeProject
              ? `${activeProject.location?.trim() || 'Location pending'} · ${planning?.progressPercent ?? 0}% planning complete`
              : 'Complete project planning setup steps before production begins.'
          }
          actions={
            <>
              {quickActions.slice(0, 3).map(action => (
                <button
                  key={action.id}
                  className={action.id === 'continue-planning' ? 'btn-primary' : 'btn-soft'}
                  onClick={() =>
                    navigate(
                      action.id === 'continue-planning' && activeProjectId
                        ? `/projects/${activeProjectId}/planning`
                        : action.path,
                    )
                  }
                >
                  {action.label}
                </button>
              ))}
            </>
          }
        />

        <div>
          <TaperedDivider />
          <div className="grid grid-cols-2 gap-x-6 gap-y-4 py-4 lg:grid-cols-4">
            <div className="flex min-w-0 flex-col justify-between gap-1">
              <span className="truncate text-[11px] font-medium uppercase tracking-[0.14em] text-zinc-500 dark:text-zinc-400">Planning Progress</span>
              <span className="truncate text-xl font-semibold text-zinc-900 tabular-nums dark:text-white sm:text-2xl">{planning?.progressPercent ?? 0}%</span>
              <span className="truncate text-xs text-zinc-500 dark:text-zinc-400">{nextStep ? `Next: ${nextStep.sectionType.replace(/_/g, ' ')}` : 'All sections complete'}</span>
            </div>
            <div className="flex min-w-0 flex-col justify-between gap-1">
              <span className="truncate text-[11px] font-medium uppercase tracking-[0.14em] text-zinc-500 dark:text-zinc-400">Estimated Budget</span>
              <span className="truncate text-xl font-semibold text-zinc-900 tabular-nums dark:text-white sm:text-2xl">{formatCurrency(estimatedBudget, currency)}</span>
              <span className="truncate text-xs text-zinc-500 dark:text-zinc-400">Planning estimate</span>
            </div>
            <div className="flex min-w-0 flex-col justify-between gap-1">
              <span className="truncate text-[11px] font-medium uppercase tracking-[0.14em] text-zinc-500 dark:text-zinc-400">Estimated Crew</span>
              <span className="truncate text-xl font-semibold text-zinc-900 tabular-nums dark:text-white sm:text-2xl">{estimatedCrew}</span>
              <span className="truncate text-xs text-zinc-500 dark:text-zinc-400">Crew staffing plan</span>
            </div>
            <div className="flex min-w-0 flex-col justify-between gap-1">
              <span className="truncate text-[11px] font-medium uppercase tracking-[0.14em] text-zinc-500 dark:text-zinc-400">Estimated Cast</span>
              <span className="truncate text-xl font-semibold text-zinc-900 tabular-nums dark:text-white sm:text-2xl">{estimatedCast}</span>
              <span className="truncate text-xs text-zinc-500 dark:text-zinc-400">Cast coordination</span>
            </div>
          </div>
          <TaperedDivider />
        </div>

        <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="relative min-w-0 lg:col-span-7">
            <div className="border-b border-[color:var(--app-border)] pb-3">
              <h2 className="text-[15px] font-semibold tracking-tight text-[color:var(--app-text)]">Planning Progress Tracker</h2>
            </div>
            <div className="divide-y divide-[color:var(--app-hairline)]">
              {planningSections.map(section => (
                <div key={section.sectionType} className="flex items-center justify-between py-3">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span className="material-symbols-outlined text-[18px] text-[color:var(--app-accent)]">
                      {section.isCompleted ? 'check_circle' : section.isSkipped ? 'remove_circle' : 'radio_button_unchecked'}
                    </span>
                    <p className="truncate text-[13.5px] font-medium capitalize text-[color:var(--app-text)]">
                      {section.sectionType.replace(/_/g, ' ')}
                    </p>
                  </div>
                  <span
                    className={cn(
                      'text-[11px] font-medium uppercase tracking-[0.12em]',
                      section.isCompleted ? 'text-[color:var(--app-accent-soft-text)]' : 'text-[color:var(--app-muted)]',
                    )}
                  >
                    {section.isCompleted ? 'Completed' : section.isSkipped ? 'Skipped' : 'Upcoming'}
                  </span>
                </div>
              ))}
            </div>
            <TaperedDivider orientation="vertical" className="absolute -right-3 bottom-0 top-0 hidden lg:block" />
          </div>

          <div className="min-w-0 lg:col-span-5">
            <div className="border-b border-[color:var(--app-border)] pb-3">
              <h2 className="text-[15px] font-semibold tracking-tight text-[color:var(--app-text)]">Recent Activity &amp; Approvals</h2>
            </div>
            <div className="max-h-[340px] divide-y divide-[color:var(--app-hairline)] overflow-y-auto settings-scrollbar">
              {pendingApprovals.length === 0 && events.length === 0 ? (
                <div className="py-8">
                  <EmptyState icon="task_alt" title="Nothing urgent yet" description="Planning activity and pending approvals will appear here." />
                </div>
              ) : (
                <>
                  {pendingApprovals.map(approval => (
                    <div key={approval.id} className="py-3 text-[13px] font-medium text-[color:var(--app-accent-soft-text)]">
                      Pending approval: {approval.type}
                    </div>
                  ))}
                  {events.slice(0, 5).map(event => (
                    <div key={event.id} className="py-3">
                      <p className="text-[13.5px] font-medium text-[color:var(--app-text)]">{event.title}</p>
                      <p className="mt-0.5 text-xs text-[color:var(--app-muted)]">{event.description}</p>
                    </div>
                  ))}
                </>
              )}
            </div>
          </div>
        </section>
      </div>
    )
  }

  if (isLoading) return <PageLoader open message="Loading dashboard..." />
  if (isError) return <ErrorState message="Failed to load dashboard data" />

  const headerQuickActions = quickActions
    .filter(action => canSeeBudget || (action.path !== '/reports' && !/budget|planning/.test(action.id)))
    .slice(0, 2)

  return (
    <div className="page-shell page-shell-narrow pb-24">
      {/* Mobile */}
      <div className="block md:hidden">
        <MissionControlMobile
          canSeeBudget={canSeeBudget}
          kpis={kpis}
          deptSnapshots={deptSnapshots}
          pendingApprovals={pendingApprovals}
          alerts={alerts}
          events={events}
          activeProject={activeProject}
        />
      </div>

      {/* Desktop */}
      <div className="hidden md:block space-y-6">
        <PageHeader
          eyebrow={formatProjectPhase(phase)}
          title={activeProject?.name ?? 'Production Overview'}
          subtitle={`${activeProject?.location?.trim() || 'Location pending'} · ${formatProjectPhase(phase)} · ${alerts.length} ${alerts.length === 1 ? 'Alert' : 'Alerts'}`}
          actions={
            <>
              {headerQuickActions.map(action => (
                <button
                  key={action.id}
                  type="button"
                  onClick={() => navigate(action.path)}
                  className="btn-soft"
                >
                  <Plus className="h-3.5 w-3.5" strokeWidth={2} />
                  {action.label.replace(/^Add\s+|^Create\s+/i, '')}
                </button>
              ))}
              <CustomizeKpisPopover
                availableMetrics={availableMetrics}
                selectedIds={selectedMetricIds}
                onToggle={handleToggleMetric}
                onReset={handleResetMetrics}
              />
            </>
          }
        />

        <DashboardKpiStrip metrics={renderedMetrics} />

        <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="relative min-w-0 lg:col-span-7">
            <DepartmentBudgetChart
              activeProject={activeProject}
              budgetAllocations={budgetAllocations}
              reportDepartments={reportDepartments}
              canSeeBudget={canSeeBudget}
              locationsDashboard={locationsDashboard}
              onConfigureBudget={() => navigate('/settings?tab=budget')}
            />
            <TaperedDivider orientation="vertical" className="absolute -right-3 bottom-0 top-0 hidden lg:block" />
          </div>

          <div className="min-w-0 lg:col-span-5">
            <LiveSignalsFeed
              alerts={alerts}
              events={events}
              locationEvents={locationsDashboard?.recentActivity ?? []}
            />
          </div>
        </section>
      </div>
    </div>
  )
}
