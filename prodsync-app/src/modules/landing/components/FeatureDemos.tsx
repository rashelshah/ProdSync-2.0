/**
 * The app's own screens on sample data. Every component below is the one signed-in users see;
 * this file only supplies props and keeps changes in local state.
 */
import { useMemo, useState, type ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { ClipboardList, Coins, Fuel, GitPullRequest, MapPin, QrCode, Radio, TrendingUp, Wallet } from 'lucide-react'
import { OpenKpiStrip } from '@/components/shared/DepartmentCanvas'
import { ModuleTabs, type ModuleTabItem } from '@/components/shared/ModuleTabs'
import { PageHeader } from '@/components/shared/PageHeader'
import { EmptyState } from '@/components/system/SystemStates'
import { showInfo, showSuccess } from '@/lib/toast'
import { PendingApprovalsTable } from '@/modules/approvals/components/PendingApprovalsTable'
import { CameraLogsTab, CameraRequestsTab } from '@/modules/camera/components/CameraWorkspaceTabs'
import { CrewRollCallTab, CrewWagesBattaTab } from '@/modules/crew/components/CrewWorkspaceTabs'
import { buildCrewPayrollRows, type ManualWrapRecord } from '@/modules/crew/utils/crewAttendanceAdapter'
import { DashboardKpiStrip, DepartmentBudgetChart, LiveSignalsFeed } from '@/modules/dashboard/components/DashboardMetricsSection'
import { buildDashboardMetrics, getDefaultDashboardMetricIds } from '@/modules/dashboard/dashboardMetrics'
import * as sample from '@/modules/landing/data/sampleProject'
import { CrewSheet } from '@/modules/projects/components/ProjectPlanningWizard'
import { BudgetComparison } from '@/modules/reports/components/BudgetComparison'
import { BurnChart } from '@/modules/reports/components/BurnChart'
import { FuelAuditTab, LiveMapAndFleetTab } from '@/modules/transport/views/TransportWorkspaceTabs'
import { formatCurrency } from '@/utils'

/** Actions that open a form or leave the page in the app. */
const needsProject = () => showInfo('This is a sample project. Create your own to use this.', { id: 'landing-demo' })

function Workspace<T extends string>({ name, eyebrow, title, tabs, children }: {
  name: string
  eyebrow: string
  title: string
  tabs: ModuleTabItem<T>[]
  children: (tab: T) => ReactNode
}) {
  const [tab, setTab] = useState<T>(tabs[0].id)
  return (
    <>
      <PageHeader eyebrow={eyebrow} title={title} />
      <ModuleTabs tabs={tabs} activeTab={tab} onChange={setTab} ariaLabel={`${title} sample`} idPrefix={`demo-${name}`} />
      <div role="tabpanel" id={`demo-${name}-panel-${tab}`} aria-labelledby={`demo-${name}-${tab}`} className="lp-app-body">{children(tab)}</div>
    </>
  )
}

export function CrewDemo() {
  const [history, setHistory] = useState(sample.CREW_HISTORY)
  const [wraps, setWraps] = useState<Record<string, ManualWrapRecord>>({})
  const [batta, setBatta] = useState(sample.BATTA)
  const payroll = useMemo(
    () => buildCrewPayrollRows({ crew: sample.CREW, history, payouts: batta, battaResolutions: {}, shiftRules: sample.SHIFT_RULES }),
    [batta, history],
  )
  const setStatus = (id: string, status: (typeof batta)[number]['status']) =>
    setBatta(rows => rows.map(row => row.id === id ? { ...row, status } : row))

  function bulkWrap() {
    const dateKey = new Date().toISOString().slice(0, 10)
    setWraps(Object.fromEntries(sample.CREW.filter(member => member.state === 'checked_in').map(({ userId = '' }) =>
      [`${userId}:${dateKey}`, { userId, dateKey, wrappedAt: new Date().toISOString() }])))
  }

  return (
    <Workspace
      name="crew"
      eyebrow="CREW & PAYROLL"
      title="Crew & Wages"
      tabs={[
        { id: 'roll', label: 'Live Roll Call', icon: Radio, badge: sample.CREW.length },
        { id: 'wages', label: 'Wages & Batta', icon: Wallet, badge: batta.filter(row => row.status === 'requested').length || undefined },
      ]}
    >
      {tab => tab === 'roll' ? (
        <CrewRollCallTab
          crew={sample.CREW}
          historyToday={history}
          manualWraps={wraps}
          shiftRules={sample.SHIFT_RULES}
          canSeeFinancials
          currency="INR"
          onBulkWrap={bulkWrap}
          onOpenResolveFlag={item => setHistory(rows => rows.map(row => row.id === item.id ? { ...row, anomalies: [], verificationState: 'Verified', resolutionStatus: 'resolved' } : row))}
          onOpenSelfie={needsProject}
        />
      ) : (
        <CrewWagesBattaTab
          battaQueue={batta}
          payrollRows={payroll.slice(0, 3)}
          resolutions={{}}
          currency="INR"
          canApproveBatta
          canMarkBattaPaid
          approvingPayoutId={null}
          onApproveBatta={id => setStatus(id, 'approved')}
          onRejectBatta={item => setStatus(item.id, 'rejected')}
          onSettlePayout={item => setStatus(item.id, 'paid')}
          onExportPayrollCsv={needsProject}
        />
      )}
    </Workspace>
  )
}

export function TransportDemo() {
  return (
    <Workspace
      name="transport"
      eyebrow="Fleet Operations"
      title="Transport & Logistics"
      tabs={[
        { id: 'live', label: 'Live Map & Fleet', icon: MapPin, badge: sample.VEHICLES.length },
        { id: 'fuel', label: 'Fuel & OCR Audit', icon: Fuel, badge: sample.FUEL_LOGS.length },
      ]}
    >
      {tab => tab === 'live' ? (
        <LiveMapAndFleetTab
          vehicles={sample.VEHICLES}
          liveLocations={sample.LIVE_LOCATIONS}
          liveMeta={sample.LIVE_META}
          trackingLoading={false}
          activeTrips={sample.TRIPS}
          leafletFocusLocation={null}
          mapModeOverride="osm"
          onChangeMapMode={needsProject}
          onExpandMap={needsProject}
          onStartTrip={needsProject}
          onEndTrip={needsProject}
          onLogFuel={needsProject}
          onEditVehicle={needsProject}
          onAddVehicle={needsProject}
        />
      ) : (
        <FuelAuditTab fuelLogs={sample.FUEL_LOGS} onLogFuel={needsProject} onInspectLog={needsProject} />
      )}
    </Workspace>
  )
}

export function ApprovalsDemo() {
  const [items, setItems] = useState(sample.APPROVALS)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [decided, setDecided] = useState({ approved: 0, rejected: 0 })
  const actionable = items.filter(item => item.canAct !== false)

  function decide(id: string, outcome: 'approved' | 'rejected') {
    setItems(rows => rows.filter(row => row.id !== id))
    setDecided(counts => ({ ...counts, [outcome]: counts[outcome] + 1 }))
    showSuccess(outcome === 'approved' ? 'Approved successfully' : 'Request denied', { id: 'landing-demo' })
  }

  return (
    <>
      <PageHeader eyebrow="DECISION LAYER" title="Approvals Center" />
      <OpenKpiStrip
        items={[
          { id: 'pending-queue', label: 'Pending Queue', value: String(items.length), subtext: `${items.filter(item => item.priority !== 'normal').length} high-value priority` },
          { id: 'financial-exposure', label: 'Financial Exposure', value: formatCurrency(items.reduce((sum, item) => sum + item.amountINR, 0), 'INR'), subtext: 'Awaiting sign-off' },
          { id: 'decided-today', label: 'Decided Today', value: String(decided.approved + decided.rejected), subtext: `${decided.approved} approved · ${decided.rejected} rejected` },
        ]}
      />
      {items.length === 0 ? (
        <div className="py-12">
          <EmptyState icon="verified_user" title="All caught up" description="There are no pending approvals waiting for review." />
        </div>
      ) : (
        <PendingApprovalsTable
          items={items}
          currency="INR"
          canDecide
          canOverrideAll
          activeAction={null}
          selectedIds={selected}
          onToggleAll={() => setSelected(selected.size === actionable.length ? new Set() : new Set(actionable.map(item => item.id)))}
          onToggle={id => setSelected(current => {
            const next = new Set(current)
            if (!next.delete(id)) next.add(id)
            return next
          })}
          onInspect={needsProject}
          onApprove={item => decide(item.id, 'approved')}
          onDeny={item => decide(item.id, 'rejected')}
          onOverride={item => decide(item.id, 'approved')}
        />
      )}
    </>
  )
}

export function CameraDemo() {
  const [requests, setRequests] = useState(sample.GEAR_REQUESTS)
  const [logs, setLogs] = useState(sample.GEAR_LOGS)

  /** Scans the asset that moved longest ago, the other way. */
  function scan() {
    setLogs(current => {
      const last = current[sample.GEAR_LOGS.length - 1]
      const next = sample.gearLog(`scan-${current.length}`, last.assetId, last.assetName, 'You', last.status === 'checked_in' ? 'checked_out' : 'checked_in', new Date().toISOString(), 'Scanned just now')
      return [next, ...current.filter(log => log.id !== last.id)]
    })
  }

  return (
    <Workspace
      name="camera"
      eyebrow="Asset Operations"
      title="Camera & Assets"
      tabs={[
        { id: 'logs', label: 'QR Activity Log', icon: QrCode, badge: logs.length },
        { id: 'requests', label: 'Requests & Approvals', icon: GitPullRequest, badge: requests.length },
      ]}
    >
      {tab => tab === 'logs' ? (
        <CameraLogsTab logs={logs} canCreateMovementLogs onOpenScan={scan} />
      ) : (
        <CameraRequestsTab
          requests={requests}
          canCreateCameraRequests
          canApproveRequest={request => request.status === 'pending_dop' || request.status === 'pending_producer'}
          nextApprovalStatus={request => request.status === 'pending_dop' ? 'pending_producer' : request.status === 'pending_producer' ? 'approved' : null}
          onRequestGear={needsProject}
          onOpenApproval={(request, status) => setRequests(rows => rows.map(row => row.id === request.id ? { ...row, status } : row))}
        />
      )}
    </Workspace>
  )
}

const { budgetUSD: budget, spentAmount: spent } = sample.PROJECT
const BURN_KPIS = [
  { id: 'spend', label: 'Total Spend & Burn', value: formatCurrency(spent, 'INR'), subtext: `${Math.round((spent / budget) * 100)}% of budget used` },
  { id: 'cash', label: 'Available Cash Flow', value: formatCurrency(budget - spent, 'INR'), subtext: 'Remaining budget' },
  { id: 'variance', label: 'Budget Variance', value: formatCurrency(sample.BURN[5].actual - sample.BURN[5].planned, 'INR'), subtext: 'Against plan, week 6' },
]

export function BudgetDemo() {
  const [plan, setPlan] = useState(sample.CREW_PLAN)
  return (
    <Workspace
      name="budget"
      eyebrow={sample.PROJECT.name}
      title="Budget"
      tabs={[
        { id: 'sheet', label: 'Budget Sheet', icon: ClipboardList },
        { id: 'burn', label: 'Financial & Burn', icon: TrendingUp },
        { id: 'departments', label: 'Departments', icon: Coins },
      ]}
    >
      {tab => tab === 'sheet'
        ? <CrewSheet projectId="landing-demo" departments={plan} setDepartments={setPlan} currency="INR" />
        : tab === 'burn'
          ? (
            <div className="space-y-5">
              <OpenKpiStrip items={BURN_KPIS} />
              <BurnChart data={sample.BURN} currency="INR" timeframeLabel="All Time" />
            </div>
          )
          : <BudgetComparison departments={sample.REPORT_DEPARTMENTS} currency="INR" />}
    </Workspace>
  )
}

const client = new QueryClient()
const METRICS = buildDashboardMetrics({
  selectedIds: getDefaultDashboardMetricIds(true),
  canSeeBudget: true,
  kpis: sample.KPIS,
  activeProject: sample.PROJECT,
  reportDepartments: sample.REPORT_DEPARTMENTS,
  pendingApprovalsCount: sample.APPROVALS.length,
  locationsDashboard: sample.LOCATIONS,
})

export function DashboardDemo() {
  return (
    <QueryClientProvider client={client}>
      <PageHeader eyebrow="Production" title={sample.PROJECT.name} subtitle={`Chennai · Production · ${sample.ALERTS.length} Alerts`} />
      <DashboardKpiStrip metrics={METRICS} />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="min-w-0 lg:col-span-7">
          <DepartmentBudgetChart
            activeProject={sample.PROJECT}
            reportDepartments={sample.REPORT_DEPARTMENTS}
            canSeeBudget
            locationsDashboard={sample.LOCATIONS}
            onConfigureBudget={needsProject}
          />
        </div>
        {/* A signal opens its module in the app; here that would land on the login page. */}
        <div
          className="min-w-0 lg:col-span-5"
          onClickCapture={event => {
            if (!(event.target as HTMLElement).closest('.divide-y button')) return
            event.stopPropagation()
            needsProject()
          }}
        >
          <LiveSignalsFeed alerts={sample.ALERTS} events={sample.EVENTS} />
        </div>
      </div>
    </QueryClientProvider>
  )
}
