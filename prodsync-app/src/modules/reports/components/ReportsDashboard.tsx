import { useMemo, useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import {
  Activity,
  ArrowRight,
  Download,
  FileSpreadsheet,
  FileText,
  TrendingUp,
  Wallet,
} from 'lucide-react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { ActionMenu } from '@/components/shared/ActionMenu'
import { AppModal } from '@/components/shared/AppModal'
import { AppSelect } from '@/components/shared/AppSelect'
import {
  OpenKpiStrip,
  OperationalAlertBanner,
  type OpenKpiItem,
} from '@/components/shared/DepartmentCanvas'
import { ModuleTabs, type ModuleTabItem } from '@/components/shared/ModuleTabs'
import { PageHeader } from '@/components/shared/PageHeader'
import { TaperedDivider } from '@/components/shared/TaperedDivider'
import { FORM_BTN_PRIMARY, FORM_BTN_SECONDARY } from '@/components/shared/formClasses'
import { EmptyState, ErrorState, PageLoader } from '@/components/system/SystemStates'
import { showError, showLoading, showSuccess } from '@/lib/toast'
import { foodBeveragesService } from '@/modules/food-beverages/service'
import { accommodationService } from '@/services/accommodation.service'
import { actorsService } from '@/services/actors.service'
import { artService } from '@/services/art.service'
import { cameraService } from '@/services/camera.service'
import { crewService } from '@/services/crew.service'
import { locationsService } from '@/services/locations.service'
import { reportsService } from '@/services/reports.service'
import { transportService } from '@/services/transport.service'
import { wardrobeService } from '@/services/wardrobe.service'
import type { ProjectCurrency, ReportDepartmentRow } from '@/types'
import { cn, formatCurrency, formatDate, formatTime } from '@/utils'
import { useReportsData } from '../hooks/useReportsData'
import { BudgetComparison } from './BudgetComparison'
import { BurnChart } from './BurnChart'
import { DepartmentBreakdown } from './DepartmentBreakdown'
import { VendorSettlementsTab } from './VendorSettlementsTab'

type ReportsTabId = 'financial' | 'readiness' | 'settlements' | 'exports'
type TimeframeId = '7d' | '30d' | '90d' | 'all'

function departmentRoute(department: ReportDepartmentRow['department']) {
  if (department === 'art') return '/expenses'
  if (department === 'camera') return '/camera'
  if (department === 'transport') return '/transport'
  if (department === 'wardrobe') return '/wardrobe'
  if (department === 'crew') return '/crew'
  return '/settings?tab=budget'
}

function timeframeLabel(tf: TimeframeId) {
  if (tf === '7d') return '7D'
  if (tf === '30d') return '30D'
  if (tf === '90d') return '90D'
  return 'All Time'
}

function timeframeDays(tf: TimeframeId) {
  if (tf === '7d') return 7
  if (tf === '30d') return 30
  if (tf === '90d') return 90
  return null
}

export function ReportsDashboard() {
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const {
    activeProjectId,
    activeProject,
    summary,
    burnChart,
    departments,
    alerts,
    isLoading,
    isError,
  } = useReportsData()

  const rawTab = searchParams.get('tab')
  const activeTab: ReportsTabId =
    rawTab === 'readiness' || rawTab === 'settlements' || rawTab === 'exports'
      ? rawTab
      : 'financial'

  const setActiveTab = (tab: ReportsTabId) => {
    setSearchParams(
      prev => {
        const next = new URLSearchParams(prev)
        if (tab === 'financial') next.delete('tab')
        else next.set('tab', tab)
        return next
      },
      { replace: true },
    )
  }

  const [deptScope, setDeptScope] = useState<string>('all')
  const [timeframe, setTimeframe] = useState<TimeframeId>('all')
  const [alertsModalOpen, setAlertsModalOpen] = useState(false)
  const [lastExportAt, setLastExportAt] = useState<Partial<Record<'pdf' | 'csv' | 'xlsx', string>>>(
    {},
  )

  // Department readiness live queries (lightweight, cached)
  const locationsReportsQ = useQuery({
    queryKey: ['locations-reports', activeProjectId],
    queryFn: () => locationsService.getReports(activeProjectId!),
    enabled: Boolean(activeProjectId) && activeTab === 'readiness',
    staleTime: 60_000,
  })
  const accomAllocationsQ = useQuery({
    queryKey: ['accommodation-allocations', activeProjectId],
    queryFn: () => accommodationService.getAllocations(activeProjectId!),
    enabled: Boolean(activeProjectId) && activeTab === 'readiness',
    staleTime: 60_000,
  })
  const accomAlertsQ = useQuery({
    queryKey: ['accommodation-alerts', activeProjectId],
    queryFn: () => accommodationService.getAlerts(activeProjectId!),
    enabled: Boolean(activeProjectId) && activeTab === 'readiness',
    staleTime: 60_000,
  })
  const vehiclesQ = useQuery({
    queryKey: ['transport-vehicles', activeProjectId],
    queryFn: () => transportService.getVehicles(activeProjectId!),
    enabled: Boolean(activeProjectId) && activeTab === 'readiness',
    staleTime: 60_000,
  })
  const tripsQ = useQuery({
    queryKey: ['transport-trips', activeProjectId],
    queryFn: () => transportService.getTrips(activeProjectId!),
    enabled: Boolean(activeProjectId) && activeTab === 'readiness',
    staleTime: 60_000,
  })
  const fuelLogsQ = useQuery({
    queryKey: ['transport-fuel-logs', activeProjectId],
    queryFn: () => transportService.getFuelLogs(activeProjectId!),
    enabled: Boolean(activeProjectId) && activeTab === 'readiness',
    staleTime: 60_000,
  })
  const fnbOverviewQ = useQuery({
    queryKey: ['fnb-overview', activeProjectId],
    queryFn: () => foodBeveragesService.getOverview(activeProjectId!),
    enabled: Boolean(activeProjectId) && activeTab === 'readiness',
    staleTime: 60_000,
  })
  const fnbInvoicesQ = useQuery({
    queryKey: ['fnb-invoices', activeProjectId],
    queryFn: () => foodBeveragesService.getInvoices(activeProjectId!),
    enabled: Boolean(activeProjectId) && activeTab === 'readiness',
    staleTime: 60_000,
  })
  const crewDashQ = useQuery({
    queryKey: ['crew-dashboard', activeProjectId],
    queryFn: () => crewService.getDashboard(activeProjectId!),
    enabled: Boolean(activeProjectId) && activeTab === 'readiness',
    staleTime: 60_000,
  })
  const juniorLogsQ = useQuery({
    queryKey: ['actors-junior-logs', activeProjectId],
    queryFn: () => actorsService.getJuniorLogs(activeProjectId!),
    enabled: Boolean(activeProjectId) && activeTab === 'readiness',
    staleTime: 60_000,
  })
  const artPropsQ = useQuery({
    queryKey: ['art-props', activeProjectId],
    queryFn: () => artService.getProps(activeProjectId!),
    enabled: Boolean(activeProjectId) && activeTab === 'readiness',
    staleTime: 60_000,
  })
  const artAlertsQ = useQuery({
    queryKey: ['art-alerts', activeProjectId],
    queryFn: () => artService.getAlerts(activeProjectId!),
    enabled: Boolean(activeProjectId) && activeTab === 'readiness',
    staleTime: 60_000,
  })
  const cameraReqQ = useQuery({
    queryKey: ['camera-requests', activeProjectId],
    queryFn: () => cameraService.getRequests(activeProjectId!),
    enabled: Boolean(activeProjectId) && activeTab === 'readiness',
    staleTime: 60_000,
  })
  const cameraAlertsQ = useQuery({
    queryKey: ['camera-alerts', activeProjectId],
    queryFn: () => cameraService.getAlerts(activeProjectId!),
    enabled: Boolean(activeProjectId) && activeTab === 'readiness',
    staleTime: 60_000,
  })
  const wardrobeContinuityQ = useQuery({
    queryKey: ['wardrobe-continuity', activeProjectId],
    queryFn: () => wardrobeService.getContinuity(activeProjectId!),
    enabled: Boolean(activeProjectId) && activeTab === 'readiness',
    staleTime: 60_000,
  })
  const wardrobeAlertsQ = useQuery({
    queryKey: ['wardrobe-alerts', activeProjectId],
    queryFn: () => wardrobeService.getAlerts(activeProjectId!),
    enabled: Boolean(activeProjectId) && activeTab === 'readiness',
    staleTime: 60_000,
  })

  const exportMutation = useMutation({
    mutationFn: async (type: 'pdf' | 'csv' | 'xlsx') => {
      if (!activeProjectId) {
        throw new Error('Select a project before exporting reports.')
      }
      await reportsService.exportReport(activeProjectId, type)
      return type
    },
  })

  async function handleExport(type: 'pdf' | 'csv' | 'xlsx') {
    const label = type === 'xlsx' ? 'Budget Workbook' : `${type.toUpperCase()} Report`
    const toastId = `reports-export-${type}`
    showLoading(`Preparing ${label}...`, { id: toastId })
    try {
      await exportMutation.mutateAsync(type)
      setLastExportAt(prev => ({ ...prev, [type]: new Date().toISOString() }))
      showSuccess(`${label} downloaded.`, { id: toastId })
    } catch (error) {
      showError(error instanceof Error ? error.message : 'Export failed.', { id: toastId })
    }
  }

  const currency: ProjectCurrency = activeProject?.currency ?? 'INR'

  const filteredDepartments = useMemo(
    () =>
      deptScope === 'all' ? departments : departments.filter(row => row.department === deptScope),
    [departments, deptScope],
  )

  const filteredBurnChart = useMemo(() => {
    const days = timeframeDays(timeframe)
    const slice = days && burnChart.length > days ? burnChart.slice(-days) : burnChart
    if (deptScope === 'all') return slice

    const key = deptScope as keyof (typeof slice)[number]
    return slice.map(point => {
      const deptVal = Number(point[key] ?? 0)
      return {
        ...point,
        actual: Number.isFinite(deptVal) ? deptVal : point.actual,
      }
    })
  }, [burnChart, timeframe, deptScope])

  const filteredAlerts = useMemo(
    () =>
      deptScope === 'all' ? alerts : alerts.filter(alert => alert.department === deptScope),
    [alerts, deptScope],
  )

  if (isLoading) return <PageLoader open message="Loading reports and insights..." />
  if (isError || !summary) return <ErrorState message="Failed to load reports" />

  // Reconciled financial metrics (Project-Wide uses summary totals; single-dept derives cleanly)
  const scopedApprovedSpend =
    deptScope === 'all'
      ? summary.totalSpend
      : filteredDepartments.reduce((s, r) => s + Number(r.spent || 0), 0)
  const scopedBudget =
    deptScope === 'all'
      ? summary.budget
      : filteredDepartments.reduce((s, r) => s + Number(r.budget || 0), 0)
  const scopedPendingExposure =
    deptScope === 'all'
      ? summary.pendingApprovals
      : filteredDepartments.reduce((s, r) => s + Number(r.pendingApprovals || 0), 0)
  const scopedOtLiability =
    deptScope === 'all'
      ? summary.overtimeLiability
      : filteredDepartments.reduce((s, r) => s + Number(r.overtimeLiability || 0), 0)
  const scopedCashFlow =
    deptScope === 'all'
      ? summary.cashFlow
      : Math.max(
          scopedBudget - (scopedApprovedSpend + scopedPendingExposure + scopedOtLiability),
          0,
        )
  const scopedVariance =
    deptScope === 'all' ? summary.variance : scopedApprovedSpend - scopedBudget
  const burnPct =
    scopedBudget > 0 ? Math.min(Math.round((scopedApprovedSpend / scopedBudget) * 100), 100) : 0
  const isOverBudget = scopedVariance > 0

  const kpiItems: OpenKpiItem[] = [
    {
      id: 'spend-burn',
      label: 'Total Spend & Burn',
      value: formatCurrency(scopedApprovedSpend, currency),
      subtext: `${burnPct}% of ${formatCurrency(scopedBudget, currency)} budget`,
      tone: isOverBudget ? 'critical' : 'default',
      progress: {
        percent: burnPct,
        isExceeded: isOverBudget,
      },
    },
    {
      id: 'cash-flow',
      label: 'Available Cash Flow',
      value: formatCurrency(scopedCashFlow, currency),
      subtext: `${formatCurrency(scopedPendingExposure, currency)} pending approval`,
      tone: scopedPendingExposure > 0 ? 'warning' : 'default',
    },
    {
      id: 'variance',
      label: 'Budget Variance',
      value: `${scopedVariance > 0 ? '+' : ''}${formatCurrency(scopedVariance, currency)}`,
      subtext: isOverBudget ? 'Over budget guardrail' : 'Within guardrails',
      tone: isOverBudget ? 'critical' : 'default',
    },
    {
      id: 'projected-ot',
      label: 'Projected Total & OT',
      value: formatCurrency(deptScope === 'all' ? summary.predictedTotal : scopedApprovedSpend + scopedPendingExposure + scopedOtLiability, currency),
      subtext: `${formatCurrency(scopedOtLiability, currency)} OT liability (${summary.activeCrewCount} active)`,
      tone: scopedOtLiability > 0 ? 'warning' : 'default',
    },
  ]

  const criticalAlerts = filteredAlerts.filter(a => a.severity === 'RED').length

  const tabs: ModuleTabItem<ReportsTabId>[] = [
    { id: 'financial', label: 'Financial & Burn', icon: TrendingUp },
    { id: 'readiness', label: 'Department Readiness', icon: Activity },
    { id: 'settlements', label: 'Vendors & Settlements', icon: Wallet },
    { id: 'exports', label: 'Exports & Snapshots', icon: FileSpreadsheet },
  ]

  // Readiness matrix calculations
  const locData = locationsReportsQ.data
  const locApproved = locData?.permissionCompliance.approved ?? 0
  const locTotal = locData?.permissionCompliance.total ?? 0
  const locPct = locTotal > 0 ? Math.round((locApproved / locTotal) * 100) : 0

  const stays = accomAllocationsQ.data ?? []
  const activeStays = stays.filter(s => s.bookingStatus === 'checked_in' || s.bookingStatus === 'confirmed').length
  const stayOverstays = (accomAlertsQ.data ?? []).filter(a => a.type.includes('overstay') || a.type.includes('checkout')).length
  const unassignedPickups = stays.filter(s => !s.linkedTripId && s.bookingStatus !== 'cancelled').length
  const staysPct = stays.length > 0 ? Math.round((activeStays / stays.length) * 100) : 0

  const vehicles = vehiclesQ.data ?? []
  const activeVehicles = vehicles.filter(v => v.status === 'active').length
  const tripsCount = (tripsQ.data ?? []).length
  const ocrFlagsCount = (fuelLogsQ.data ?? []).filter(f => f.auditStatus === 'mismatch').length
  const fleetPct = vehicles.length > 0 ? Math.round((activeVehicles / vehicles.length) * 100) : 0

  const fnbOverview = fnbOverviewQ.data
  const fnbAccuracy =
    fnbOverview && fnbOverview.todaysForecast > 0
      ? Math.max(0, Math.min(100, Math.round((fnbOverview.mealsServed / fnbOverview.todaysForecast) * 100)))
      : 0
  const fnbPendingInvoices = (fnbInvoicesQ.data ?? []).filter(
    i => i.status === 'submitted' || i.approvalStatus === 'pending',
  ).length

  const crewDash = crewDashQ.data
  const checkedInCrew = (crewDash?.crew ?? []).filter(c => c.status === 'active' || c.status === 'ot').length
  const otCrewCount = crewDash?.summary.activeOTCrew ?? 0
  const juniorSpend = (juniorLogsQ.data ?? []).reduce((sum, l) => sum + Number(l.totalCost || 0), 0)
  const pendingBattaCount = (crewDash?.battaQueue ?? []).length
  const crewPct =
    crewDash?.summary.totalCrew && crewDash.summary.totalCrew > 0
      ? Math.round((checkedInCrew / crewDash.summary.totalCrew) * 100)
      : 0

  const overdueProps = (artPropsQ.data ?? []).filter(p => p.isOverdue).length
  const pendingGear = (cameraReqQ.data ?? []).filter(r => r.status !== 'approved' && r.status !== 'rejected').length
  const continuityLogsCount = (wardrobeContinuityQ.data ?? []).length
  const unitAlertsTotal =
    (artAlertsQ.data ?? []).length +
    (cameraAlertsQ.data ?? []).length +
    (wardrobeAlertsQ.data ?? []).length
  const opsPct = unitAlertsTotal === 0 ? 100 : Math.max(20, 100 - unitAlertsTotal * 12)

  const readinessPillars = [
    {
      id: 'locations',
      title: 'Locations & Permits',
      route: '/locations',
      percent: locPct,
      primary: `${locApproved} / ${locTotal} permits approved`,
      metrics: `${locData?.readinessStatus.ready ?? 0} Ready · ${locData?.readinessStatus.notReady ?? 0} Pending`,
      meta: `${locData?.uploadActivity.mediaCount ?? 0} media · ${locData?.uploadActivity.documentCount ?? 0} docs`,
    },
    {
      id: 'accommodation',
      title: 'Accommodation & Stays',
      route: '/accommodation',
      percent: staysPct,
      primary: `${activeStays} / ${stays.length} active stays`,
      metrics: `${stayOverstays} overstay flags`,
      meta: `${unassignedPickups} unassigned pickups`,
    },
    {
      id: 'transport',
      title: 'Transport & Fleet',
      route: '/transport',
      percent: fleetPct,
      primary: `${activeVehicles} / ${vehicles.length} units active`,
      metrics: `${tripsCount} trips logged`,
      meta: `${ocrFlagsCount} fuel OCR flag${ocrFlagsCount === 1 ? '' : 's'}`,
    },
    {
      id: 'food',
      title: 'Food & Catering',
      route: '/food-beverages',
      percent: fnbAccuracy,
      primary: `${fnbAccuracy}% forecast accuracy`,
      metrics: `${fnbOverview?.wastePercent ?? 0}% waste · ${formatCurrency(fnbOverview?.monthlyBurn ?? 0, currency)} burn`,
      meta: `${fnbPendingInvoices} pending invoice${fnbPendingInvoices === 1 ? '' : 's'}`,
    },
    {
      id: 'crew',
      title: 'Crew & Cast',
      route: '/crew',
      percent: crewPct,
      primary: `${checkedInCrew} crew on set · ${otCrewCount} in OT`,
      metrics: `${formatCurrency(juniorSpend, currency)} junior spend`,
      meta: `${pendingBattaCount} pending Batta payout${pendingBattaCount === 1 ? '' : 's'}`,
    },
    {
      id: 'craft',
      title: 'Art, Camera & Wardrobe',
      route: '/expenses',
      percent: opsPct,
      primary: `${overdueProps} overdue prop returns`,
      metrics: `${pendingGear} pending gear requests · ${continuityLogsCount} continuity logs`,
      meta: `${unitAlertsTotal} active department alert${unitAlertsTotal === 1 ? '' : 's'}`,
    },
  ]

  const hasFinancialData =
    burnChart.length > 0 ||
    departments.some(row => row.spent > 0 || row.pendingApprovals > 0 || row.budget > 0)

  return (
    <div className="page-shell page-shell-narrow">
      <PageHeader
        eyebrow="FINANCIAL & OPS INTELLIGENCE"
        title="Reports & Insights"
        subtitle="Live spend analytics, department readiness, and financial exports."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <div className="w-40">
              <AppSelect
                value={deptScope}
                onChange={setDeptScope}
                ariaLabel="Department Scope"
                options={[
                  { value: 'all', label: 'Project-Wide' },
                  ...departments.map(dept => ({ value: dept.department, label: dept.label })),
                ]}
              />
            </div>

            <div className="w-28">
              <AppSelect
                value={timeframe}
                onChange={val => setTimeframe(val as TimeframeId)}
                ariaLabel="Timeframe"
                options={[
                  { value: '7d', label: '7D' },
                  { value: '30d', label: '30D' },
                  { value: '90d', label: '90D' },
                  { value: 'all', label: 'All Time' },
                ]}
              />
            </div>

            <ActionMenu
              triggerLabel="Export reports"
              triggerClassName={cn(FORM_BTN_PRIMARY, 'w-auto px-3.5 gap-1.5')}
              triggerIcon={
                <>
                  <Download className="h-3.5 w-3.5" strokeWidth={2} />
                  <span>{exportMutation.isPending ? 'Exporting...' : 'Export'}</span>
                </>
              }
              items={[
                {
                  id: 'export-pdf',
                  label: 'Export PDF',
                  icon: <FileText className="h-3.5 w-3.5" strokeWidth={1.75} />,
                  disabled: exportMutation.isPending,
                  onSelect: () => void handleExport('pdf'),
                },
                {
                  id: 'export-csv',
                  label: 'Export CSV',
                  icon: <FileSpreadsheet className="h-3.5 w-3.5" strokeWidth={1.75} />,
                  disabled: exportMutation.isPending,
                  onSelect: () => void handleExport('csv'),
                },
                {
                  id: 'export-xlsx',
                  label: 'Budget Sheet (.xlsx)',
                  icon: <FileSpreadsheet className="h-3.5 w-3.5" strokeWidth={1.75} />,
                  disabled: exportMutation.isPending,
                  onSelect: () => void handleExport('xlsx'),
                },
              ]}
            />
          </div>
        }
      />

      <OpenKpiStrip items={kpiItems} />

      <OperationalAlertBanner
        count={filteredAlerts.length}
        tone={criticalAlerts > 0 ? 'critical' : 'warning'}
        summary={`${filteredAlerts.length} reporting anomal${filteredAlerts.length === 1 ? 'y' : 'ies'}${
          criticalAlerts > 0 ? ` · ${criticalAlerts} critical` : ''
        }: ${filteredAlerts[0]?.message ?? ''}`}
        actionLabel="Inspect Alerts"
        onViewAlerts={() => setAlertsModalOpen(true)}
      />

      <ModuleTabs
        tabs={tabs}
        activeTab={activeTab}
        onChange={setActiveTab}
        ariaLabel="Reports & insights tabs"
        idPrefix="reports-tab"
      />

      <section
        role="tabpanel"
        id={`reports-tab-panel-${activeTab}`}
        aria-labelledby={`reports-tab-${activeTab}`}
        className="pt-0.5"
      >
        {activeTab === 'financial' ? (
          !hasFinancialData ? (
            <div className="py-12">
              <EmptyState
                icon="analytics"
                title="No reporting activity yet"
                description="Financial and attendance insights will appear here once entries are recorded."
              />
            </div>
          ) : (
            <div className="space-y-6">
              <div className="relative grid grid-cols-1 gap-6 lg:grid-cols-12">
                <div className="relative min-w-0 lg:col-span-7 lg:pr-4">
                  <BurnChart
                    data={filteredBurnChart}
                    currency={currency}
                    timeframeLabel={timeframeLabel(timeframe)}
                  />
                  <TaperedDivider
                    orientation="vertical"
                    className="pointer-events-none absolute bottom-0 right-0 top-0 hidden lg:block"
                  />
                </div>
                <div className="min-w-0 lg:col-span-5">
                  <DepartmentBreakdown
                    departments={filteredDepartments}
                    totalBudget={scopedBudget}
                    currency={currency}
                  />
                </div>
              </div>

              <TaperedDivider />

              <BudgetComparison
                departments={filteredDepartments}
                currency={currency}
                onDrillDown={dept => navigate(departmentRoute(dept))}
              />
            </div>
          )
        ) : activeTab === 'readiness' ? (
          <div className="grid grid-cols-1 border-y border-[color:var(--app-border)] md:grid-cols-2 xl:grid-cols-3">
            {readinessPillars.map((pillar, index) => (
              <button
                key={pillar.id}
                type="button"
                onClick={() => navigate(pillar.route)}
                className={cn(
                  'group flex min-w-0 flex-col justify-between p-4 text-left transition-colors hover:bg-[color:var(--app-surface-hover)]',
                  'border-b border-[color:var(--app-hairline)]',
                  index % 2 === 1 && 'md:border-l md:border-[color:var(--app-hairline)]',
                  index % 3 !== 0 && 'xl:border-l xl:border-[color:var(--app-hairline)]',
                )}
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-[color:var(--app-muted)]">
                      Operational Pillar
                    </p>
                    <h3 className="mt-0.5 text-[14px] font-semibold text-[color:var(--app-text)]">
                      {pillar.title}
                    </h3>
                  </div>
                  <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-[color:var(--app-border)] text-[color:var(--app-muted)] transition-colors group-hover:border-[color:var(--app-accent-soft-border)] group-hover:text-[color:var(--app-accent-soft-text)]">
                    <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.75} />
                  </span>
                </div>

                <div className="my-3.5 space-y-1.5">
                  <div className="flex items-baseline justify-between gap-2">
                    <p className="text-[14px] font-semibold tabular-nums text-[color:var(--app-text)]">
                      {pillar.primary}
                    </p>
                    <span className="text-xs font-medium tabular-nums text-[color:var(--app-accent-soft-text)]">
                      {pillar.percent}%
                    </span>
                  </div>
                  <div className="h-[3px] w-full overflow-hidden rounded-full bg-[color:var(--app-hairline)]">
                    <div
                      className="h-full rounded-full bg-[color:var(--app-accent)] transition-all duration-300"
                      style={{ width: `${Math.min(Math.max(pillar.percent, 0), 100)}%` }}
                    />
                  </div>
                </div>

                <div className="space-y-0.5 text-[12px] tabular-nums">
                  <p className="truncate text-[color:var(--app-text-secondary)]">{pillar.metrics}</p>
                  <p className="truncate text-[color:var(--app-muted)]">{pillar.meta}</p>
                </div>
              </button>
            ))}
          </div>
        ) : activeTab === 'settlements' && activeProjectId ? (
          <VendorSettlementsTab projectId={activeProjectId} currency={currency} />
        ) : (
          <div className="grid grid-cols-1 border-y border-[color:var(--app-border)] md:grid-cols-3 md:divide-x md:divide-[color:var(--app-hairline)]">
            {(
              [
                {
                  type: 'pdf' as const,
                  title: 'Executive Summary PDF',
                  subtitle: `Formatted management snapshot · ${deptScope === 'all' ? 'All Departments' : deptScope.toUpperCase()}`,
                  countLabel: `${filteredDepartments.length} departments · ${filteredAlerts.length} alerts`,
                  icon: FileText,
                },
                {
                  type: 'csv' as const,
                  title: 'Department Budget CSV',
                  subtitle: `Line-item variance & utilization ledger · ${timeframeLabel(timeframe)}`,
                  countLabel: `${filteredDepartments.length} department rows · ${formatCurrency(scopedBudget, currency)} total`,
                  icon: FileSpreadsheet,
                },
                {
                  type: 'xlsx' as const,
                  title: 'Full Accounting Workbook',
                  subtitle: 'Multi-sheet Excel workbook reconciled for production accounts',
                  countLabel: `${filteredBurnChart.length} burn snapshots · ${filteredDepartments.length} depts`,
                  icon: FileSpreadsheet,
                },
              ] as const
            ).map(card => {
              const Icon = card.icon
              const lastIso = lastExportAt[card.type]
              return (
                <div
                  key={card.type}
                  className="flex min-w-0 flex-col justify-between gap-4 p-5"
                >
                  <div>
                    <div className="flex items-center gap-2 text-[color:var(--app-muted)]">
                      <Icon className="h-4 w-4 text-[color:var(--app-accent-soft-text)]" />
                      <span className="text-[11px] font-medium uppercase tracking-[0.14em]">
                        {card.type.toUpperCase()} Export
                      </span>
                    </div>
                    <h3 className="mt-1.5 text-[15px] font-semibold text-[color:var(--app-text)]">
                      {card.title}
                    </h3>
                    <p className="mt-1 text-[12.5px] leading-relaxed text-[color:var(--app-muted)]">
                      {card.subtitle}
                    </p>
                  </div>

                  <div className="space-y-3 border-t border-[color:var(--app-hairline)] pt-3">
                    <div className="flex items-center justify-between gap-2 text-xs tabular-nums text-[color:var(--app-text-secondary)]">
                      <span>{card.countLabel}</span>
                      {lastIso ? (
                        <span className="text-[11px] text-[color:var(--app-muted)]">
                          Last {formatTime(lastIso)}
                        </span>
                      ) : null}
                    </div>
                    <button
                      type="button"
                      disabled={exportMutation.isPending}
                      onClick={() => void handleExport(card.type)}
                      className={cn(
                        card.type === 'pdf' ? FORM_BTN_PRIMARY : FORM_BTN_SECONDARY,
                        'w-full justify-center',
                      )}
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span>Download {card.type.toUpperCase()}</span>
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </section>

      {/* Active Signals Modal */}
      <AppModal
        open={alertsModalOpen}
        onClose={() => setAlertsModalOpen(false)}
        title="Reporting Anomalies & Signals"
        subtitle={`${filteredAlerts.length} active signal${filteredAlerts.length === 1 ? '' : 's'}`}
        footer={
          <button
            type="button"
            onClick={() => setAlertsModalOpen(false)}
            className={FORM_BTN_SECONDARY}
          >
            Close
          </button>
        }
      >
        <div className="divide-y divide-[color:var(--app-hairline)]">
          {filteredAlerts.map(alert => (
            <div key={alert.id} className="flex items-start justify-between gap-3 py-3 first:pt-0 last:pb-0">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span
                    className={cn(
                      'h-2 w-2 shrink-0 rounded-full',
                      alert.severity === 'RED'
                        ? 'bg-red-500'
                        : alert.severity === 'YELLOW'
                          ? 'bg-amber-500'
                          : 'bg-emerald-500',
                    )}
                  />
                  <p className="text-[13px] font-semibold text-[color:var(--app-text)]">
                    {alert.type.replace(/_/g, ' ')}
                  </p>
                </div>
                <p className="mt-1 text-[12.5px] leading-relaxed text-[color:var(--app-text-secondary)]">
                  {alert.message}
                </p>
                <p className="mt-1 text-[11px] uppercase tracking-wider text-[color:var(--app-muted)]">
                  {alert.department ?? 'project'} · {formatDate(alert.createdAt)} ·{' '}
                  {formatTime(alert.createdAt)}
                </p>
              </div>
              {alert.department ? (
                <button
                  type="button"
                  onClick={() => {
                    setAlertsModalOpen(false)
                    navigate(departmentRoute(alert.department!))
                  }}
                  className={cn(FORM_BTN_SECONDARY, 'h-8 shrink-0 px-2.5 text-xs')}
                >
                  Open
                </button>
              ) : null}
            </div>
          ))}
        </div>
      </AppModal>
    </div>
  )
}
