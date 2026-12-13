import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  Eye,
  FileText,
  History,
  Inbox,
  Search,
  ShieldAlert,
  X,
} from 'lucide-react'
import { useSearchParams } from 'react-router-dom'
import { ActionMenu } from '@/components/shared/ActionMenu'
import { AppDrawer, AppModal } from '@/components/shared/AppModal'
import { AppSelect } from '@/components/shared/AppSelect'
import {
  CANVAS_ROW,
  CANVAS_TH,
  CANVAS_THEAD_ROW,
  OpenKpiStrip,
  type OpenKpiItem,
} from '@/components/shared/DepartmentCanvas'
import { ModuleTabs, type ModuleTabItem } from '@/components/shared/ModuleTabs'
import { PageHeader } from '@/components/shared/PageHeader'
import { TablePagination } from '@/components/shared/TablePagination'
import { TaperedDivider } from '@/components/shared/TaperedDivider'
import { FORM_BTN_PRIMARY, FORM_BTN_SECONDARY, FORM_INPUT_CLASS } from '@/components/shared/formClasses'
import { EmptyState, ErrorState, PageLoader } from '@/components/system/SystemStates'
import { invalidateProjectData } from '@/context/project-sync'
import { ProducerOnly } from '@/features/auth/RoleGuard'
import { useProjectUser } from '@/features/projects/useProjectUser'
import { useResolvedProjectContext } from '@/features/projects/useResolvedProjectContext'
import { resolveErrorMessage, showError, showLoading, showSuccess } from '@/lib/toast'
import { approvalsService } from '@/services/approvals.service'
import { projectsService } from '@/services/projects.service'
import { reportsService } from '@/services/reports.service'
import type { ApprovalHistory, ApprovalRequest, ProjectCurrency } from '@/types'
import { cn, formatCurrency, formatDate, formatTime, timeAgo } from '@/utils'

type ApprovalsTabId = 'pending' | 'history'
type QueueFilterMode = 'all' | 'actionable' | 'waiting_hod'
type HistoryDecisionFilter = 'all' | 'approved' | 'rejected' | 'overridden'

interface InspectTarget {
  kind: 'pending' | 'history'
  pending?: ApprovalRequest
  history?: ApprovalHistory
}

const PRIORITY_WEIGHT: Record<string, number> = {
  emergency: 4,
  high: 3,
  normal: 2,
  low: 1,
}

function formatPriorityLabel(priority: string) {
  if (priority === 'emergency') return 'High Priority'
  if (priority === 'high') return 'Urgent'
  if (priority === 'low') return 'Low'
  return 'Normal'
}

function normalizeDepartmentKey(value?: string | null) {
  const key = (value ?? '').trim().toLowerCase().replace(/\s+/g, '_')
  if (key.includes('art')) return 'art'
  if (key.includes('camera')) return 'camera'
  if (key.includes('transport')) return 'transport'
  if (key.includes('wardrobe') || key.includes('costume')) return 'wardrobe'
  if (key.includes('crew') || key.includes('wage')) return 'crew'
  if (key.includes('post')) return 'post'
  return 'production'
}

function buildStageChain(item: ApprovalRequest) {
  const ws = item.workflowStatus ?? 'pending'
  if (ws === 'pending_art_director') {
    return {
      firstLabel: 'Art Director',
      firstState: 'waiting' as const,
      secondLabel: 'Executive Producer',
      secondState: 'upcoming' as const,
      tooltip: 'Awaiting Art Director review before Executive Producer sign-off unlocks.',
    }
  }
  if (ws === 'pending_dop') {
    return {
      firstLabel: 'DOP',
      firstState: 'waiting' as const,
      secondLabel: 'Executive Producer',
      secondState: 'upcoming' as const,
      tooltip: 'Awaiting DOP sign-off before Executive Producer approval unlocks.',
    }
  }
  if (ws === 'pending_producer') {
    const firstStage = item.sourceModule === 'camera' ? 'DOP' : 'HOD'
    return {
      firstLabel: firstStage,
      firstState: 'done' as const,
      secondLabel: 'Executive Producer',
      secondState: 'ready' as const,
      tooltip: `${firstStage} cleared. Ready for Executive Producer sign-off.`,
    }
  }
  return {
    firstLabel: 'Department',
    firstState: 'done' as const,
    secondLabel: 'Executive Producer',
    secondState: 'ready' as const,
    tooltip: 'Ready for Executive Producer / Line Producer decision.',
  }
}

function StageChainIndicator({ item }: { item: ApprovalRequest }) {
  const chain = buildStageChain(item)
  return (
    <div
      title={chain.tooltip}
      className="inline-flex flex-wrap items-center gap-1.5 text-[12px] text-[color:var(--app-text-secondary)]"
    >
      <span className="inline-flex items-center gap-1">
        <span
          className={cn(
            'h-1.5 w-1.5 rounded-full',
            chain.firstState === 'done'
              ? 'bg-emerald-500'
              : 'bg-[color:var(--app-accent)]',
          )}
          aria-hidden="true"
        />
        <span className={chain.firstState === 'waiting' ? 'font-medium text-[color:var(--app-text)]' : ''}>
          {chain.firstLabel}
          {chain.firstState === 'waiting' ? ' (Waiting)' : ''}
        </span>
      </span>
      <ArrowRight className="h-3 w-3 shrink-0 text-[color:var(--app-muted)]" aria-hidden="true" />
      <span className="inline-flex items-center gap-1">
        <span
          className={cn(
            'h-1.5 w-1.5 rounded-full',
            chain.secondState === 'ready'
              ? 'bg-[color:var(--app-accent)]'
              : 'border border-[color:var(--app-muted)] bg-transparent',
          )}
          aria-hidden="true"
        />
        <span className={chain.secondState === 'ready' ? 'font-medium text-[color:var(--app-text)]' : 'text-[color:var(--app-muted)]'}>
          {chain.secondLabel}
          {chain.secondState === 'ready' ? ' (Ready)' : ''}
        </span>
      </span>
    </div>
  )
}

export function ApprovalsView() {
  const qc = useQueryClient()
  const [searchParams, setSearchParams] = useSearchParams()
  const projectUser = useProjectUser()
  const { activeProjectId, activeProject, isLoadingProjectContext, isErrorProjectContext } =
    useResolvedProjectContext()

  const rawTab = searchParams.get('tab')
  const activeTab: ApprovalsTabId = rawTab === 'history' ? 'history' : 'pending'

  const setActiveTab = (tab: ApprovalsTabId) => {
    setSearchParams(
      prev => {
        const next = new URLSearchParams(prev)
        if (tab === 'pending') next.delete('tab')
        else next.set('tab', tab)
        return next
      },
      { replace: true },
    )
  }

  const [activeAction, setActiveAction] = useState<string | null>(null)
  const [searchTerm, setSearchTerm] = useState('')
  const [categoryFilter, setCategoryFilter] = useState('all')
  const [priorityFilter, setPriorityFilter] = useState('all')
  const [queueFilterMode, setQueueFilterMode] = useState<QueueFilterMode>('all')
  const [pendingPage, setPendingPage] = useState(1)
  const [pendingPageSize, setPendingPageSize] = useState(5)

  const [historySearch, setHistorySearch] = useState('')
  const [historyDecisionFilter, setHistoryDecisionFilter] = useState<HistoryDecisionFilter>('all')
  const [historyDeptFilter, setHistoryDeptFilter] = useState('all')
  const [historyPage, setHistoryPage] = useState(1)
  const [historyPageSize, setHistoryPageSize] = useState(5)

  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [bulkConfirmOpen, setBulkConfirmOpen] = useState(false)
  const [inspectTarget, setInspectTarget] = useState<InspectTarget | null>(null)
  const [denyTarget, setDenyTarget] = useState<ApprovalRequest | null>(null)
  const [denyReason, setDenyReason] = useState('')
  const [denyError, setDenyError] = useState<string | null>(null)
  const [overrideTarget, setOverrideTarget] = useState<ApprovalRequest | null>(null)
  const [overrideReason, setOverrideReason] = useState('')
  const [overrideError, setOverrideError] = useState<string | null>(null)

  const pendingQ = useQuery({
    queryKey: ['pending-approvals', activeProjectId],
    queryFn: () => approvalsService.getPendingApprovals(activeProjectId!),
    enabled: Boolean(activeProjectId),
  })
  const historyQ = useQuery({
    queryKey: ['approval-history', activeProjectId],
    queryFn: () => approvalsService.getApprovalHistory(activeProjectId!),
    enabled: Boolean(activeProjectId),
  })
  const kpisQ = useQuery({
    queryKey: ['approvals-kpis', activeProjectId],
    queryFn: () => approvalsService.getKpis(activeProjectId!),
    enabled: Boolean(activeProjectId),
  })
  const budgetAllocationsQ = useQuery({
    queryKey: ['budget-allocations', activeProjectId],
    queryFn: () => projectsService.getBudgetAllocations(activeProjectId!),
    enabled: Boolean(activeProjectId),
    staleTime: 60_000,
  })
  const reportDepartmentsQ = useQuery({
    queryKey: ['reports-departments', activeProjectId],
    queryFn: () => reportsService.getDepartments(activeProjectId!),
    enabled: Boolean(activeProjectId),
    staleTime: 60_000,
  })

  const currency: ProjectCurrency = activeProject?.currency ?? 'INR'

  const invalidateApprovalQueries = async () => {
    await invalidateProjectData(qc, {
      projectId: activeProjectId,
      userId: projectUser?.id,
    })
  }

  const approveSelectedMutation = useMutation({
    mutationFn: async (ids: string[]) => {
      if (!activeProjectId || ids.length === 0) return
      await Promise.all(ids.map(id => approvalsService.approveItem(activeProjectId, id)))
    },
  })

  async function runApprovalAction(
    action: () => Promise<unknown>,
    options: {
      successMessage: string
      loadingKey: string
      loadingMessage: string
      errorMessage: string
    },
  ) {
    setActiveAction(options.loadingKey)
    showLoading(options.loadingMessage, { id: options.loadingKey })

    try {
      await action()
      await invalidateApprovalQueries()
      showSuccess(options.successMessage, { id: options.loadingKey })
    } catch (error) {
      await invalidateApprovalQueries()
      showError(resolveErrorMessage(error, options.errorMessage), { id: options.loadingKey })
      throw error
    } finally {
      setActiveAction(null)
    }
  }

  const rawPending = useMemo(() => pendingQ.data ?? [], [pendingQ.data])
  const rawHistory = useMemo(() => historyQ.data ?? [], [historyQ.data])
  const kpis = kpisQ.data

  const approvalCategories = useMemo(
    () =>
      Array.from(
        new Set(rawPending.map(item => item.sourceModule || item.department || 'Production')),
      ),
    [rawPending],
  )

  const historyDepartments = useMemo(
    () =>
      Array.from(
        new Set(rawHistory.map(item => item.department || item.sourceModule || 'Production')),
      ),
    [rawHistory],
  )

  const filteredPending = useMemo(() => {
    const normalizedSearch = searchTerm.trim().toLowerCase()
    return rawPending
      .filter(
        item =>
          categoryFilter === 'all' ||
          (item.sourceModule || item.department || 'Production') === categoryFilter,
      )
      .filter(item => priorityFilter === 'all' || item.priority === priorityFilter)
      .filter(item => {
        if (queueFilterMode === 'actionable') return item.canAct !== false
        if (queueFilterMode === 'waiting_hod') return item.canAct === false
        return true
      })
      .filter(item => {
        if (!normalizedSearch) return true
        return [item.type, item.department, item.requestedBy, item.notes, item.sourceModule]
          .filter(Boolean)
          .some(val => String(val).toLowerCase().includes(normalizedSearch))
      })
      .sort((left, right) => {
        const priorityDelta =
          (PRIORITY_WEIGHT[right.priority] ?? 0) - (PRIORITY_WEIGHT[left.priority] ?? 0)
        if (priorityDelta !== 0) return priorityDelta
        return new Date(right.timestamp).getTime() - new Date(left.timestamp).getTime()
      })
  }, [rawPending, categoryFilter, priorityFilter, queueFilterMode, searchTerm])

  const filteredHistory = useMemo(() => {
    const q = historySearch.trim().toLowerCase()
    return rawHistory
      .filter(item => {
        if (historyDecisionFilter === 'all') return true
        if (historyDecisionFilter === 'overridden') return Boolean(item.isEscalatedOverride)
        return item.action === historyDecisionFilter
      })
      .filter(
        item =>
          historyDeptFilter === 'all' ||
          (item.department || item.sourceModule || 'Production') === historyDeptFilter,
      )
      .filter(item => {
        if (!q) return true
        return [item.requestId, item.department, item.approvedBy, item.auditNote]
          .filter(Boolean)
          .some(val => String(val).toLowerCase().includes(q))
      })
  }, [rawHistory, historySearch, historyDecisionFilter, historyDeptFilter])

  const safePendingPage = Math.max(
    1,
    Math.min(pendingPage, Math.max(1, Math.ceil(filteredPending.length / pendingPageSize))),
  )
  const paginatedPending = useMemo(() => {
    const start = (safePendingPage - 1) * pendingPageSize
    return filteredPending.slice(start, start + pendingPageSize)
  }, [filteredPending, safePendingPage, pendingPageSize])

  const safeHistoryPage = Math.max(
    1,
    Math.min(historyPage, Math.max(1, Math.ceil(filteredHistory.length / historyPageSize))),
  )
  const paginatedHistory = useMemo(() => {
    const start = (safeHistoryPage - 1) * historyPageSize
    return filteredHistory.slice(start, start + historyPageSize)
  }, [filteredHistory, safeHistoryPage, historyPageSize])

  const actionableSelectedItems = useMemo(
    () =>
      rawPending.filter(item => item.canAct !== false && selectedIds.has(item.id)),
    [rawPending, selectedIds],
  )
  const selectedTotalValue = useMemo(
    () => actionableSelectedItems.reduce((sum, item) => sum + Number(item.amountINR || 0), 0),
    [actionableSelectedItems],
  )

  const pageActionableIds = useMemo(
    () => paginatedPending.filter(item => item.canAct !== false).map(item => item.id),
    [paginatedPending],
  )
  const allVisibleActionableSelected =
    pageActionableIds.length > 0 && pageActionableIds.every(id => selectedIds.has(id))

  const toggleSelectAllVisible = () => {
    setSelectedIds(prev => {
      const next = new Set(prev)
      if (allVisibleActionableSelected) {
        pageActionableIds.forEach(id => next.delete(id))
      } else {
        pageActionableIds.forEach(id => next.add(id))
      }
      return next
    })
  }

  const toggleRowSelection = (id: string) => {
    setSelectedIds(prev => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const getBudgetImpactForDepartment = (dept?: string | null, amountINR = 0) => {
    const deptKey = normalizeDepartmentKey(dept)
    const allocRow = (budgetAllocationsQ.data ?? []).find(row => row.department === deptKey)
    const reportRow = (reportDepartmentsQ.data ?? []).find(row => row.department === deptKey)
    const allocated = Number(allocRow?.allocatedAmount ?? reportRow?.budget ?? 0)
    const spent = Number(reportRow?.spent ?? 0)
    const currentRemaining = Math.max(allocated - spent, 0)
    const afterRemaining = allocated - (spent + amountINR)
    return {
      deptKey,
      allocated,
      spent,
      currentRemaining,
      afterRemaining,
      willExceed: allocated > 0 && afterRemaining < 0,
    }
  }

  if (isLoadingProjectContext || pendingQ.isLoading) {
    return <PageLoader open message="Loading approvals..." />
  }
  if (isErrorProjectContext || pendingQ.isError || historyQ.isError || kpisQ.isError) {
    return <ErrorState message="Failed to load approvals" />
  }

  const decidedTodayTotal = (kpis?.approvedToday ?? 0) + (kpis?.rejectedToday ?? 0)
  const kpiItems: OpenKpiItem[] = [
    {
      id: 'pending-queue',
      label: 'Pending Queue',
      value: String(kpis?.totalPending ?? 0),
      subtext: `${kpis?.highValue ?? 0} high-value priority`,
    },
    {
      id: 'financial-exposure',
      label: 'Financial Exposure',
      value: formatCurrency(kpis?.pendingValueINR ?? 0, currency),
      subtext: 'Awaiting sign-off',
    },
    {
      id: 'decided-today',
      label: 'Decided Today',
      value: String(decidedTodayTotal),
      subtext: `${kpis?.approvedToday ?? 0} approved · ${kpis?.rejectedToday ?? 0} rejected`,
    },
    {
      id: 'avg-turnaround',
      label: 'Avg Turnaround',
      value: `${kpis?.avgActionTimeMinutes ?? 0}m`,
      subtext: 'Average decision time',
    },
  ]

  const tabs: ModuleTabItem<ApprovalsTabId>[] = [
    { id: 'pending', label: 'Pending Queue', icon: Inbox, badge: rawPending.length },
    { id: 'history', label: 'Decision History', icon: History, badge: rawHistory.length },
  ]

  const handleConfirmBulkApprove = async () => {
    const ids = actionableSelectedItems.map(item => item.id)
    if (ids.length === 0) return
    await runApprovalAction(() => approveSelectedMutation.mutateAsync(ids), {
      successMessage: `Approved ${ids.length} selected request${ids.length === 1 ? '' : 's'}.`,
      loadingKey: 'approve-selected',
      loadingMessage: `Approving ${ids.length} selected requests...`,
      errorMessage: 'Bulk approval failed.',
    })
    setSelectedIds(new Set())
    setBulkConfirmOpen(false)
  }

  const handleConfirmDeny = async () => {
    if (!activeProjectId || !denyTarget) return
    const trimmed = denyReason.trim()
    if (trimmed.length < 3) {
      setDenyError('Please enter a brief rejection reason (min 3 characters).')
      return
    }
    setDenyError(null)
    await runApprovalAction(
      () => approvalsService.rejectItem(activeProjectId, denyTarget.id, trimmed),
      {
        successMessage: 'Request denied',
        loadingKey: `reject-${denyTarget.id}`,
        loadingMessage: 'Denying request...',
        errorMessage: 'Request could not be denied.',
      },
    )
    setSelectedIds(prev => {
      const next = new Set(prev)
      next.delete(denyTarget.id)
      return next
    })
    setDenyTarget(null)
    setDenyReason('')
    if (inspectTarget?.pending?.id === denyTarget.id) {
      setInspectTarget(null)
    }
  }

  const handleConfirmOverride = async () => {
    if (!activeProjectId || !overrideTarget) return
    const trimmed = overrideReason.trim()
    if (trimmed.length < 3) {
      setOverrideError('Provide an escalation reason (at least 3 characters).')
      return
    }
    setOverrideError(null)
    await runApprovalAction(
      () => approvalsService.overrideItem(activeProjectId, overrideTarget.id, trimmed),
      {
        successMessage: 'Stage overridden and request approved.',
        loadingKey: `override-${overrideTarget.id}`,
        loadingMessage: 'Applying EP escalation override...',
        errorMessage: 'Could not override approval stage.',
      },
    )
    setOverrideTarget(null)
    setOverrideReason('')
    if (inspectTarget?.pending?.id === overrideTarget.id) {
      setInspectTarget(null)
    }
  }

  const isEpOrOwner =
    Boolean(activeProject?.ownerId && projectUser?.id && activeProject.ownerId === projectUser.id) ||
    projectUser?.role === 'EP'

  const inspectPending = inspectTarget?.kind === 'pending' ? inspectTarget.pending : undefined
  const inspectHistory = inspectTarget?.kind === 'history' ? inspectTarget.history : undefined
  const inspectBudgetImpact = inspectPending
    ? getBudgetImpactForDepartment(inspectPending.departmentKey ?? inspectPending.department, inspectPending.amountINR)
    : null

  return (
    <div className="page-shell page-shell-narrow">
      <PageHeader
        eyebrow="DECISION LAYER"
        title="Approvals Center"
        subtitle="Review, inspect, and sign off on pending department requests."
        actions={
          <ProducerOnly>
            {actionableSelectedItems.length > 0 ? (
              <button
                type="button"
                onClick={() => setBulkConfirmOpen(true)}
                disabled={activeAction !== null}
                className={FORM_BTN_PRIMARY}
              >
                <CheckCircle2 className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
                <span className="tabular-nums">
                  Approve Selected ({actionableSelectedItems.length} ·{' '}
                  {formatCurrency(selectedTotalValue, currency)})
                </span>
              </button>
            ) : null}
          </ProducerOnly>
        }
      />

      <OpenKpiStrip items={kpiItems} />

      <ModuleTabs
        tabs={tabs}
        activeTab={activeTab}
        onChange={tab => setActiveTab(tab)}
        ariaLabel="Approvals workspace tabs"
        idPrefix="approvals-tab"
      />

      <section
        role="tabpanel"
        id={`approvals-tab-panel-${activeTab}`}
        aria-labelledby={`approvals-tab-${activeTab}`}
        className="pt-0.5"
      >
        {activeTab === 'pending' ? (
          <div className="space-y-4">
            {/* Single-Row Unified Filter Toolbar */}
            <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
              <div className="flex flex-wrap items-center gap-2">
                {(
                  [
                    { id: 'all', label: `All (${rawPending.length})` },
                    {
                      id: 'actionable',
                      label: `Actionable by Me (${rawPending.filter(i => i.canAct !== false).length})`,
                    },
                    {
                      id: 'waiting_hod',
                      label: `Waiting on HOD (${rawPending.filter(i => i.canAct === false).length})`,
                    },
                  ] as const
                ).map(pill => {
                  const active = queueFilterMode === pill.id
                  return (
                    <button
                      key={pill.id}
                      type="button"
                      onClick={() => {
                        setQueueFilterMode(pill.id)
                        setPendingPage(1)
                      }}
                      className={cn(
                        'inline-flex h-8 items-center rounded-lg border px-2.5 text-[12px] font-medium transition-colors',
                        active
                          ? 'border-[color:var(--app-accent-soft-border)] bg-[color:var(--app-accent-soft)] text-[color:var(--app-accent-soft-text)]'
                          : 'border-[color:var(--app-border)] text-[color:var(--app-muted)] hover:border-[color:var(--app-border-strong)] hover:text-[color:var(--app-text)]',
                      )}
                    >
                      {pill.label}
                    </button>
                  )
                })}
              </div>

              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <div className="relative w-full sm:w-64">
                  <Search
                    className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[color:var(--app-muted)]"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  <input
                    value={searchTerm}
                    onChange={e => {
                      setSearchTerm(e.target.value)
                      setPendingPage(1)
                    }}
                    placeholder="Search vendor, department, requester..."
                    aria-label="Search pending approvals"
                    className={cn(FORM_INPUT_CLASS, 'pl-8 pr-8')}
                  />
                  {searchTerm ? (
                    <button
                      type="button"
                      onClick={() => {
                        setSearchTerm('')
                        setPendingPage(1)
                      }}
                      aria-label="Clear search"
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[color:var(--app-muted)] hover:text-[color:var(--app-text)]"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  ) : null}
                </div>

                <div className="w-full sm:w-44">
                  <AppSelect
                    value={categoryFilter}
                    onChange={val => {
                      setCategoryFilter(val)
                      setPendingPage(1)
                    }}
                    ariaLabel="Filter by department"
                    options={[
                      { value: 'all', label: 'All Departments' },
                      ...approvalCategories.map(cat => ({
                        value: cat,
                        label: cat.replace(/_/g, ' '),
                      })),
                    ]}
                  />
                </div>

                <div className="w-full sm:w-40">
                  <AppSelect
                    value={priorityFilter}
                    onChange={val => {
                      setPriorityFilter(val)
                      setPendingPage(1)
                    }}
                    ariaLabel="Filter by priority"
                    options={[
                      { value: 'all', label: 'All Priorities' },
                      { value: 'emergency', label: 'High Priority' },
                      { value: 'high', label: 'Urgent' },
                      { value: 'normal', label: 'Normal' },
                      { value: 'low', label: 'Low' },
                    ]}
                  />
                </div>
              </div>
            </div>

            {filteredPending.length === 0 ? (
              <div className="py-12">
                <EmptyState
                  icon="verified_user"
                  title={rawPending.length === 0 ? 'All caught up' : 'No matching pending requests'}
                  description={
                    rawPending.length === 0
                      ? 'There are no pending approvals waiting for review.'
                      : 'Adjust your search query or filters to see pending requests.'
                  }
                />
              </div>
            ) : (
              <>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[780px] border-collapse text-left">
                    <thead>
                      <tr className={CANVAS_THEAD_ROW}>
                        <th className={cn(CANVAS_TH, 'w-10')}>
                          <ProducerOnly>
                            <input
                              type="checkbox"
                              checked={allVisibleActionableSelected}
                              disabled={pageActionableIds.length === 0}
                              onChange={toggleSelectAllVisible}
                              aria-label="Select all actionable requests on page"
                              className="h-4 w-4 rounded border-[color:var(--app-border-strong)] accent-[color:var(--app-accent)] disabled:opacity-40"
                            />
                          </ProducerOnly>
                        </th>
                        <th className={CANVAS_TH}>Request &amp; Department</th>
                        <th className={cn(CANVAS_TH, 'text-right')}>Amount &amp; Summary</th>
                        <th className={CANVAS_TH}>Approval Stage</th>
                        <th className={cn(CANVAS_TH, 'text-right')}>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {paginatedPending.map(item => {
                        const actionable = item.canAct !== false
                        const allowOverride = Boolean(item.canOverride ?? isEpOrOwner) && !actionable
                        const isBusy =
                          activeAction === `approve-${item.id}` ||
                          activeAction === `reject-${item.id}` ||
                          activeAction === `override-${item.id}`

                        return (
                          <tr
                            key={item.id}
                            onClick={() => setInspectTarget({ kind: 'pending', pending: item })}
                            className={cn(CANVAS_ROW, 'cursor-pointer')}
                          >
                            <td
                              className="px-3 py-3 align-middle"
                              onClick={e => e.stopPropagation()}
                            >
                              <ProducerOnly>
                                <input
                                  type="checkbox"
                                  checked={selectedIds.has(item.id)}
                                  disabled={!actionable || activeAction !== null}
                                  onChange={() => toggleRowSelection(item.id)}
                                  aria-label={`Select ${item.type}`}
                                  className="h-4 w-4 rounded border-[color:var(--app-border-strong)] accent-[color:var(--app-accent)] disabled:opacity-35"
                                />
                              </ProducerOnly>
                            </td>

                            <td className="max-w-[290px] px-3 py-3 align-middle">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="truncate text-[13.5px] font-medium text-[color:var(--app-text)]">
                                  {item.type}
                                </span>
                                <span className="rounded-md bg-[color:var(--app-surface-recessed)] px-1.5 py-0.5 text-[10.5px] font-medium uppercase tracking-wider text-[color:var(--app-text-secondary)]">
                                  {(item.sourceModule || item.department || 'Production').replace(/_/g, ' ')}
                                </span>
                                {(item.priority === 'emergency' || item.priority === 'high') && (
                                  <span className="inline-flex items-center gap-1 rounded-md border border-[color:var(--app-accent-soft-border)] bg-[color:var(--app-accent-soft)] px-1.5 py-0.5 text-[10.5px] font-semibold text-[color:var(--app-accent-soft-text)]">
                                    {formatPriorityLabel(item.priority)}
                                  </span>
                                )}
                              </div>
                              <p className="mt-0.5 truncate text-[12px] text-[color:var(--app-muted)]">
                                {item.requestedBy} · {timeAgo(item.timestamp)}
                              </p>
                            </td>

                            <td className="max-w-[220px] px-3 py-3 text-right align-middle">
                              <p className="text-[13.5px] font-semibold tabular-nums text-[color:var(--app-text)]">
                                {formatCurrency(item.amountINR, currency)}
                              </p>
                              <p className="mt-0.5 truncate text-[11.5px] text-[color:var(--app-muted)]">
                                {item.ocrStatus === 'missing'
                                  ? 'Missing receipt'
                                  : item.description || item.notes || 'Ready for review'}
                              </p>
                            </td>

                            <td className="px-3 py-3 align-middle">
                              <StageChainIndicator item={item} />
                            </td>

                            <td
                              className="px-3 py-3 text-right align-middle"
                              onClick={e => e.stopPropagation()}
                            >
                              <div className="inline-flex items-center justify-end gap-1.5">
                                {actionable ? (
                                  <ProducerOnly>
                                    <button
                                      type="button"
                                      disabled={activeAction !== null}
                                      onClick={() =>
                                        void runApprovalAction(
                                          () => approvalsService.approveItem(activeProjectId!, item.id),
                                          {
                                            successMessage: 'Approved successfully',
                                            loadingKey: `approve-${item.id}`,
                                            loadingMessage: 'Approving request...',
                                            errorMessage: 'Approval failed.',
                                          },
                                        )
                                      }
                                      className="inline-flex h-8 items-center gap-1 rounded-lg border border-emerald-500/35 bg-emerald-500/[0.08] px-2.5 text-[12px] font-medium text-emerald-700 transition-colors hover:bg-emerald-500/15 disabled:opacity-50 dark:text-emerald-300"
                                    >
                                      <Check className="h-3.5 w-3.5" strokeWidth={2} />
                                      <span>{isBusy && activeAction === `approve-${item.id}` ? 'Saving...' : 'Approve'}</span>
                                    </button>
                                    <button
                                      type="button"
                                      disabled={activeAction !== null}
                                      onClick={() => {
                                        setDenyTarget(item)
                                        setDenyReason('')
                                        setDenyError(null)
                                      }}
                                      className="inline-flex h-8 items-center rounded-lg border border-red-500/25 px-2.5 text-[12px] font-medium text-red-600 transition-colors hover:border-red-500/45 hover:bg-red-500/10 disabled:opacity-50 dark:text-red-400"
                                    >
                                      Deny
                                    </button>
                                  </ProducerOnly>
                                ) : null}

                                <button
                                  type="button"
                                  onClick={() => setInspectTarget({ kind: 'pending', pending: item })}
                                  className="inline-flex h-8 items-center gap-1 rounded-lg border border-[color:var(--app-border)] px-2.5 text-[12px] font-medium text-[color:var(--app-text-secondary)] transition-colors hover:border-[color:var(--app-border-strong)] hover:text-[color:var(--app-text)]"
                                >
                                  <Eye className="h-3.5 w-3.5" strokeWidth={1.75} />
                                  <span>Inspect</span>
                                </button>

                                {allowOverride ? (
                                  <ActionMenu
                                    triggerLabel={`More actions for ${item.type}`}
                                    triggerClassName="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[color:var(--app-border)] text-[color:var(--app-muted)] transition-colors hover:border-[color:var(--app-border-strong)] hover:text-[color:var(--app-text)]"
                                    items={[
                                      {
                                        id: 'ep-override',
                                        label: 'EP Escalation Override',
                                        icon: <ShieldAlert className="h-3.5 w-3.5" strokeWidth={1.75} />,
                                        onSelect: () => {
                                          setOverrideTarget(item)
                                          setOverrideReason('')
                                          setOverrideError(null)
                                        },
                                      },
                                    ]}
                                  />
                                ) : null}
                              </div>
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>

                <TablePagination
                  page={safePendingPage}
                  pageSize={pendingPageSize}
                  totalItems={filteredPending.length}
                  onPageChange={setPendingPage}
                  onPageSizeChange={size => {
                    setPendingPageSize(size)
                    setPendingPage(1)
                  }}
                  itemLabel="requests"
                />
              </>
            )}
          </div>
        ) : (
          <div className="space-y-4">
            {/* Decision History Toolbar */}
            <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
              <div className="flex flex-wrap items-center gap-2">
                {(
                  [
                    { id: 'all', label: 'All' },
                    { id: 'approved', label: 'Approved' },
                    { id: 'rejected', label: 'Rejected' },
                    { id: 'overridden', label: 'Overridden' },
                  ] as const
                ).map(pill => {
                  const active = historyDecisionFilter === pill.id
                  return (
                    <button
                      key={pill.id}
                      type="button"
                      onClick={() => {
                        setHistoryDecisionFilter(pill.id)
                        setHistoryPage(1)
                      }}
                      className={cn(
                        'inline-flex h-8 items-center rounded-lg border px-2.5 text-[12px] font-medium transition-colors',
                        active
                          ? 'border-[color:var(--app-accent-soft-border)] bg-[color:var(--app-accent-soft)] text-[color:var(--app-accent-soft-text)]'
                          : 'border-[color:var(--app-border)] text-[color:var(--app-muted)] hover:border-[color:var(--app-border-strong)] hover:text-[color:var(--app-text)]',
                      )}
                    >
                      {pill.label}
                    </button>
                  )
                })}
              </div>

              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <div className="relative w-full sm:w-64">
                  <Search
                    className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[color:var(--app-muted)]"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  <input
                    value={historySearch}
                    onChange={e => {
                      setHistorySearch(e.target.value)
                      setHistoryPage(1)
                    }}
                    placeholder="Search request, approver, notes..."
                    aria-label="Search approval history"
                    className={cn(FORM_INPUT_CLASS, 'pl-8')}
                  />
                </div>

                <div className="w-full sm:w-44">
                  <AppSelect
                    value={historyDeptFilter}
                    onChange={val => {
                      setHistoryDeptFilter(val)
                      setHistoryPage(1)
                    }}
                    ariaLabel="Filter history by department"
                    options={[
                      { value: 'all', label: 'All Departments' },
                      ...historyDepartments.map(dept => ({
                        value: dept,
                        label: dept.replace(/_/g, ' '),
                      })),
                    ]}
                  />
                </div>
              </div>
            </div>

            {filteredHistory.length === 0 ? (
              <div className="py-12">
                <EmptyState
                  icon="history"
                  title="No decision history matching filter"
                  description="Approved, rejected, and overridden requests will appear in this ledger."
                />
              </div>
            ) : (
              <>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[740px] border-collapse text-left">
                    <thead>
                      <tr className={CANVAS_THEAD_ROW}>
                        <th className={CANVAS_TH}>Request &amp; Ref</th>
                        <th className={CANVAS_TH}>Department</th>
                        <th className={cn(CANVAS_TH, 'text-right')}>Amount</th>
                        <th className={CANVAS_TH}>Decision</th>
                        <th className={CANVAS_TH}>Decided By &amp; Timestamp</th>
                        <th className={cn(CANVAS_TH, 'text-right')}>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {paginatedHistory.map((item, idx) => (
                        <tr
                          key={`${item.id ?? item.requestId}-${item.timestamp}-${idx}`}
                          onClick={() => setInspectTarget({ kind: 'history', history: item })}
                          className={cn(CANVAS_ROW, 'cursor-pointer')}
                        >
                          <td className="max-w-[250px] px-3 py-3 align-middle">
                            <p className="truncate text-[13.5px] font-medium text-[color:var(--app-text)]">
                              {item.requestId}
                            </p>
                            {item.auditNote ? (
                              <p className="mt-0.5 truncate text-[11.5px] text-[color:var(--app-muted)]">
                                {item.auditNote}
                              </p>
                            ) : null}
                          </td>
                          <td className="px-3 py-3 align-middle text-[13px] text-[color:var(--app-text-secondary)]">
                            {item.department || item.sourceModule || 'Production'}
                          </td>
                          <td className="px-3 py-3 text-right align-middle text-[13.5px] font-medium tabular-nums text-[color:var(--app-text)]">
                            {typeof item.amountINR === 'number'
                              ? formatCurrency(item.amountINR, currency)
                              : '—'}
                          </td>
                          <td className="px-3 py-3 align-middle">
                            {item.isEscalatedOverride ? (
                              <span className="inline-flex items-center gap-1 rounded-md border border-[color:var(--app-accent-soft-border)] bg-[color:var(--app-accent-soft)] px-2 py-0.5 text-[11px] font-semibold text-[color:var(--app-accent-soft-text)]">
                                Overridden
                              </span>
                            ) : item.action === 'rejected' ? (
                              <span className="inline-flex items-center rounded-md border border-red-500/30 bg-red-500/10 px-2 py-0.5 text-[11px] font-semibold text-red-600 dark:text-red-400">
                                Denied
                              </span>
                            ) : (
                              <span className="inline-flex items-center rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                                Approved
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-3 align-middle">
                            <p className="text-[13px] text-[color:var(--app-text)]">
                              {item.approvedBy}
                            </p>
                            <p className="text-[11.5px] text-[color:var(--app-muted)] tabular-nums">
                              {formatDate(item.timestamp)} · {formatTime(item.timestamp)}
                            </p>
                          </td>
                          <td
                            className="px-3 py-3 text-right align-middle"
                            onClick={e => e.stopPropagation()}
                          >
                            <button
                              type="button"
                              onClick={() => setInspectTarget({ kind: 'history', history: item })}
                              className="inline-flex h-8 items-center gap-1 rounded-lg border border-[color:var(--app-border)] px-2.5 text-[12px] font-medium text-[color:var(--app-text-secondary)] transition-colors hover:border-[color:var(--app-border-strong)] hover:text-[color:var(--app-text)]"
                            >
                              <Eye className="h-3.5 w-3.5" strokeWidth={1.75} />
                              <span>Inspect</span>
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <TablePagination
                  page={safeHistoryPage}
                  pageSize={historyPageSize}
                  totalItems={filteredHistory.length}
                  onPageChange={setHistoryPage}
                  onPageSizeChange={size => {
                    setHistoryPageSize(size)
                    setHistoryPage(1)
                  }}
                  itemLabel="decisions"
                />
              </>
            )}
          </div>
        )}
      </section>

      {/* Selective Bulk Approval Confirmation */}
      <AppModal
        open={bulkConfirmOpen}
        onClose={() => setBulkConfirmOpen(false)}
        title={`Approve ${actionableSelectedItems.length} Selected Request${actionableSelectedItems.length === 1 ? '' : 's'}`}
        subtitle={`Total financial sign-off: ${formatCurrency(selectedTotalValue, currency)}`}
        isSubmitting={activeAction === 'approve-selected'}
        footer={
          <>
            <button
              type="button"
              onClick={() => setBulkConfirmOpen(false)}
              disabled={activeAction === 'approve-selected'}
              className={FORM_BTN_SECONDARY}
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => void handleConfirmBulkApprove()}
              disabled={activeAction === 'approve-selected'}
              className={FORM_BTN_PRIMARY}
            >
              {activeAction === 'approve-selected' ? 'Approving...' : 'Confirm Approval'}
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <p className="text-[13px] text-[color:var(--app-text-secondary)]">
            Confirm immediate sign-off for the following actionable items:
          </p>
          <div className="divide-y divide-[color:var(--app-hairline)] border-y border-[color:var(--app-border)]">
            {actionableSelectedItems.slice(0, 6).map(item => (
              <div key={item.id} className="flex items-center justify-between gap-3 py-2 text-[13px]">
                <span className="truncate font-medium text-[color:var(--app-text)]">{item.type}</span>
                <span className="shrink-0 font-semibold tabular-nums text-[color:var(--app-text)]">
                  {formatCurrency(item.amountINR, currency)}
                </span>
              </div>
            ))}
            {actionableSelectedItems.length > 6 ? (
              <p className="py-2 text-xs text-[color:var(--app-muted)]">
                +{actionableSelectedItems.length - 6} more requests included
              </p>
            ) : null}
          </div>
        </div>
      </AppModal>

      {/* Deny Reason Modal */}
      <AppModal
        open={Boolean(denyTarget)}
        onClose={() => setDenyTarget(null)}
        title="Deny Request"
        subtitle={denyTarget ? `${denyTarget.type} · ${formatCurrency(denyTarget.amountINR, currency)}` : undefined}
        isSubmitting={Boolean(denyTarget && activeAction === `reject-${denyTarget.id}`)}
        footer={
          <>
            <button
              type="button"
              onClick={() => setDenyTarget(null)}
              disabled={Boolean(denyTarget && activeAction === `reject-${denyTarget.id}`)}
              className={FORM_BTN_SECONDARY}
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => void handleConfirmDeny()}
              disabled={Boolean(denyTarget && activeAction === `reject-${denyTarget.id}`)}
              className="btn-danger"
            >
              {denyTarget && activeAction === `reject-${denyTarget.id}` ? 'Denying...' : 'Deny Request'}
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <label className="block">
            <span className="mb-1.5 block text-xs font-medium text-[color:var(--app-text-secondary)]">
              Denial Reason <span className="text-red-500">*</span>
            </span>
            <textarea
              rows={3}
              value={denyReason}
              onChange={e => setDenyReason(e.target.value)}
              placeholder="Explain why this request is being returned or rejected..."
              className={cn(FORM_INPUT_CLASS, 'h-auto py-2')}
            />
          </label>
          {denyError ? <p className="text-xs text-red-500">{denyError}</p> : null}
        </div>
      </AppModal>

      {/* EP Escalation Override Modal */}
      <AppModal
        open={Boolean(overrideTarget)}
        onClose={() => setOverrideTarget(null)}
        title="EP Escalation Override"
        subtitle={
          overrideTarget
            ? `Bypass prior HOD hold for "${overrideTarget.type}" (${formatCurrency(overrideTarget.amountINR, currency)})`
            : undefined
        }
        isSubmitting={Boolean(overrideTarget && activeAction === `override-${overrideTarget.id}`)}
        footer={
          <>
            <button
              type="button"
              onClick={() => setOverrideTarget(null)}
              disabled={Boolean(overrideTarget && activeAction === `override-${overrideTarget.id}`)}
              className={FORM_BTN_SECONDARY}
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => void handleConfirmOverride()}
              disabled={Boolean(overrideTarget && activeAction === `override-${overrideTarget.id}`)}
              className={FORM_BTN_PRIMARY}
            >
              {overrideTarget && activeAction === `override-${overrideTarget.id}`
                ? 'Overriding...'
                : 'Override & Approve'}
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <div className="border-l-2 border-[color:var(--app-accent)] bg-[color:var(--app-surface-recessed)] px-3.5 py-2.5 text-[12.5px] text-[color:var(--app-text-secondary)]">
            This records an executive override in the audit trail so production is not blocked while a department head is unreachable.
          </div>
          <label className="block">
            <span className="mb-1.5 block text-xs font-medium text-[color:var(--app-text-secondary)]">
              Override Justification <span className="text-red-500">*</span>
            </span>
            <textarea
              rows={3}
              value={overrideReason}
              onChange={e => setOverrideReason(e.target.value)}
              placeholder="e.g., HOD offline on location; confirmed call-sheet requirement with unit lead."
              className={cn(FORM_INPUT_CLASS, 'h-auto py-2')}
            />
          </label>
          {overrideError ? <p className="text-xs text-red-500">{overrideError}</p> : null}
        </div>
      </AppModal>

      {/* Request Inspector Slide-Over Drawer */}
      <AppDrawer
        open={Boolean(inspectTarget)}
        onClose={() => setInspectTarget(null)}
        title={inspectPending?.type ?? inspectHistory?.requestId ?? 'Request Inspector'}
        subtitle={
          inspectPending
            ? `${inspectPending.department} · Requested by ${inspectPending.requestedBy}`
            : inspectHistory
              ? `${inspectHistory.department ?? 'Production'} · Decided by ${inspectHistory.approvedBy}`
              : undefined
        }
        footer={
          inspectPending ? (
            <ProducerOnly>
              {inspectPending.canAct !== false ? (
                <>
                  <button
                    type="button"
                    disabled={activeAction !== null}
                    onClick={() => {
                      setDenyTarget(inspectPending)
                      setDenyReason('')
                      setDenyError(null)
                    }}
                    className="btn-danger"
                  >
                    Deny with Reason
                  </button>
                  <button
                    type="button"
                    disabled={activeAction !== null}
                    onClick={() =>
                      void runApprovalAction(
                        () => approvalsService.approveItem(activeProjectId!, inspectPending.id),
                        {
                          successMessage: 'Approved successfully',
                          loadingKey: `approve-${inspectPending.id}`,
                          loadingMessage: 'Approving request...',
                          errorMessage: 'Approval failed.',
                        },
                      ).then(() => setInspectTarget(null))
                    }
                    className={FORM_BTN_PRIMARY}
                  >
                    {activeAction === `approve-${inspectPending.id}` ? 'Approving...' : 'Approve Request'}
                  </button>
                </>
              ) : (inspectPending.canOverride ?? isEpOrOwner) ? (
                <button
                  type="button"
                  disabled={activeAction !== null}
                  onClick={() => {
                    setOverrideTarget(inspectPending)
                    setOverrideReason('')
                    setOverrideError(null)
                  }}
                  className={FORM_BTN_PRIMARY}
                >
                  <ShieldAlert className="h-4 w-4" />
                  <span>EP Escalation Override</span>
                </button>
              ) : (
                <button type="button" onClick={() => setInspectTarget(null)} className={FORM_BTN_SECONDARY}>
                  Close
                </button>
              )}
            </ProducerOnly>
          ) : (
            <button type="button" onClick={() => setInspectTarget(null)} className={FORM_BTN_SECONDARY}>
              Close
            </button>
          )
        }
      >
        {inspectPending ? (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <div>
                <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-[color:var(--app-muted)]">
                  Requested Amount
                </p>
                <p className="mt-1 text-xl font-semibold tabular-nums text-[color:var(--app-text)]">
                  {formatCurrency(inspectPending.amountINR, currency)}
                </p>
              </div>
              <div>
                <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-[color:var(--app-muted)]">
                  Priority &amp; Stage
                </p>
                <p className="mt-1 text-[13.5px] font-medium text-[color:var(--app-text)]">
                  {formatPriorityLabel(inspectPending.priority)} · {inspectPending.stageLabel ?? 'Pending'}
                </p>
              </div>
            </div>

            <TaperedDivider />

            <div>
              <p className="mb-1.5 text-[11px] font-medium uppercase tracking-[0.14em] text-[color:var(--app-muted)]">
                Approval Stage Chain
              </p>
              <StageChainIndicator item={inspectPending} />
              <p className="mt-1 text-xs text-[color:var(--app-muted)]">
                Submitted {formatDate(inspectPending.timestamp)} · {formatTime(inspectPending.timestamp)}
              </p>
            </div>

            {inspectBudgetImpact && inspectBudgetImpact.allocated > 0 ? (
              <>
                <TaperedDivider />
                <div>
                  <p className="mb-1.5 text-[11px] font-medium uppercase tracking-[0.14em] text-[color:var(--app-muted)]">
                    Department Budget Impact
                  </p>
                  <div
                    className={cn(
                      'border-l-2 bg-[color:var(--app-surface-recessed)] px-3.5 py-2.5 text-[13px]',
                      inspectBudgetImpact.willExceed
                        ? 'border-red-500'
                        : 'border-[color:var(--app-accent)]',
                    )}
                  >
                    <p className="font-medium tabular-nums text-[color:var(--app-text)]">
                      {inspectPending.department} Remaining:{' '}
                      {formatCurrency(inspectBudgetImpact.currentRemaining, currency)} →{' '}
                      <span
                        className={
                          inspectBudgetImpact.willExceed
                            ? 'text-red-500'
                            : 'text-[color:var(--app-accent-soft-text)]'
                        }
                      >
                        {formatCurrency(inspectBudgetImpact.afterRemaining, currency)}
                      </span>{' '}
                      after approval
                    </p>
                    {inspectBudgetImpact.willExceed ? (
                      <p className="mt-1 flex items-center gap-1.5 text-xs text-red-500">
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                        Approving this exceeds the department allocation cap.
                      </p>
                    ) : null}
                  </div>
                </div>
              </>
            ) : null}

            {(inspectPending.receiptUrl || inspectPending.ocrStatus) ? (
              <>
                <TaperedDivider />
                <div>
                  <p className="mb-1.5 text-[11px] font-medium uppercase tracking-[0.14em] text-[color:var(--app-muted)]">
                    Receipt &amp; Verification
                  </p>
                  <div className="flex flex-wrap items-center justify-between gap-2 bg-[color:var(--app-surface-recessed)] px-3 py-2.5 text-[13px]">
                    <span className="inline-flex items-center gap-2 text-[color:var(--app-text)]">
                      <FileText className="h-4 w-4 text-[color:var(--app-muted)]" />
                      {inspectPending.ocrStatus === 'missing'
                        ? 'Receipt attachment missing'
                        : `OCR Check: ${inspectPending.ocrStatus ?? 'Verified'}`}
                    </span>
                    {inspectPending.receiptUrl ? (
                      <a
                        href={inspectPending.receiptUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="text-xs font-medium text-[color:var(--app-accent-soft-text)] hover:underline"
                      >
                        Open Attachment
                      </a>
                    ) : null}
                  </div>
                </div>
              </>
            ) : null}

            <TaperedDivider />

            <div>
              <p className="mb-1 text-[11px] font-medium uppercase tracking-[0.14em] text-[color:var(--app-muted)]">
                Notes &amp; Context
              </p>
              <p className="text-[13px] leading-relaxed text-[color:var(--app-text-secondary)]">
                {inspectPending.notes || inspectPending.description || 'No additional notes provided.'}
              </p>
            </div>
          </div>
        ) : inspectHistory ? (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <div>
                <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-[color:var(--app-muted)]">
                  Decision
                </p>
                <p className="mt-1 text-base font-semibold text-[color:var(--app-text)]">
                  {inspectHistory.isEscalatedOverride
                    ? 'EP Escalation Override'
                    : inspectHistory.action === 'rejected'
                      ? 'Denied'
                      : 'Approved'}
                </p>
              </div>
              <div>
                <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-[color:var(--app-muted)]">
                  Amount
                </p>
                <p className="mt-1 text-base font-semibold tabular-nums text-[color:var(--app-text)]">
                  {typeof inspectHistory.amountINR === 'number'
                    ? formatCurrency(inspectHistory.amountINR, currency)
                    : '—'}
                </p>
              </div>
            </div>
            <TaperedDivider />
            <div>
              <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-[color:var(--app-muted)]">
                Audit Trail
              </p>
              <p className="mt-1 text-[13px] text-[color:var(--app-text)]">
                {inspectHistory.approvedBy} ({inspectHistory.role}) · {formatDate(inspectHistory.timestamp)}{' '}
                {formatTime(inspectHistory.timestamp)}
              </p>
              <p className="mt-2 text-[13px] leading-relaxed text-[color:var(--app-text-secondary)]">
                {inspectHistory.overrideReason || inspectHistory.auditNote || 'No audit note recorded.'}
              </p>
            </div>
          </div>
        ) : null}
      </AppDrawer>
    </div>
  )
}
