import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import {
  AlertTriangle,
  Check,
  CheckCheck,
  Clock,
  Loader2,
  Plus,
  Settings2,
  Sparkles,
  X,
} from 'lucide-react'
import { AppSelect } from '@/components/shared/AppSelect'
import { AppTooltip } from '@/components/shared/AppTooltip'
import {
  CANVAS_ROW,
  CANVAS_TH,
  CANVAS_THEAD_ROW,
  OpenKpiStrip,
  type OpenKpiItem,
} from '@/components/shared/DepartmentCanvas'
import { MultiSceneSelect } from '@/components/shared/SceneSelect'
import { StatusBadge } from '@/components/shared/StatusBadge'
import { TablePagination } from '@/components/shared/TablePagination'
import { usePersistedPageSize } from '@/hooks/usePersistedPageSize'
import { TaperedDivider } from '@/components/shared/TaperedDivider'
import {
  FORM_BTN_PRIMARY,
  FORM_BTN_SECONDARY,
  FORM_INPUT_CLASS,
} from '@/components/shared/formClasses'
import { useTheme } from '@/components/theme/ThemeProvider'
import { resolveErrorMessage, showError, showSuccess } from '@/lib/toast'
import { RateCardDrawer } from '@/modules/screenplay/components/RateCardDrawer'
import {
  countLabel,
  formatSceneShortCode,
  type AiBudgetDepartment,
  type AiBudgetJobProgress,
  type AiBudgetProposalRecord,
  type AiBudgetProposalStatus,
  type ScreenplayPermissions,
} from '@/modules/screenplay/types'
import { screenplayService } from '@/services/screenplay.service'
import { cn, formatCurrency } from '@/utils'
import type { ProjectCurrency } from '@/types'

const DEPARTMENTS: AiBudgetDepartment[] = [
  'Locations',
  'Cast & Extras',
  'Wardrobe',
  'Props & Art',
  'Transport',
  'Equipment & Grip',
  'VFX & Stunts',
]

type StatusFilter = 'pending_review' | 'approved' | 'rejected' | 'all'

interface AiBudgetProposalsTabProps {
  projectId: string | null
  permissions: ScreenplayPermissions
  activeJobId: string | null
  onActiveJobChange: (jobId: string | null) => void
  onOpenSceneReader: (sceneId: string) => void
}

export function AiBudgetProposalsTab({
  projectId,
  permissions,
  activeJobId,
  onActiveJobChange,
  onOpenSceneReader,
}: AiBudgetProposalsTabProps) {
  const { reducedMotion } = useTheme()
  const queryClient = useQueryClient()

  const summaryQuery = useQuery({
    queryKey: ['screenplay-ai-budget', projectId ?? 'none'],
    queryFn: () => screenplayService.listAiBudgetProposals(projectId!),
    enabled: Boolean(projectId),
    staleTime: 20_000,
  })

  const [statusFilter, setStatusFilter] = useState<StatusFilter>('pending_review')
  const [deptFilter, setDeptFilter] = useState<string>('')
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = usePersistedPageSize('screenplay-ai-budget-page-size', 10)
  const [rateCardOpen, setRateCardOpen] = useState(false)
  const [runningTrigger, setRunningTrigger] = useState(false)
  const [bulkBusy, setBulkBusy] = useState(false)
  const [rowEdits, setRowEdits] = useState<Record<string, { qty: string; price: string }>>({})
  const savingEdits = useRef(new Map<object, Promise<boolean>>())
  const [showAddForm, setShowAddForm] = useState(false)

  // Manual proposal form state
  const [manualDept, setManualDept] = useState<AiBudgetDepartment>('Locations')
  const [manualName, setManualName] = useState('')
  const [manualQty, setManualQty] = useState('1')
  const [manualUnit, setManualUnit] = useState('per day')
  const [manualPrice, setManualPrice] = useState('10000')
  const [manualSceneIds, setManualSceneIds] = useState<string[]>([])
  const [manualReasoning, setManualReasoning] = useState('')
  const [manualSubmitting, setManualSubmitting] = useState(false)

  // Live job progress state
  const [jobProgress, setJobProgress] = useState<AiBudgetJobProgress | null>(null)
  const effectiveJobId = activeJobId ?? summaryQuery.data?.quota.activeJobId ?? null

  useEffect(() => {
    if (!projectId || !effectiveJobId) {
      setJobProgress(null)
      return undefined
    }

    let cancelled = false
    let timer: number | null = null

    const poll = async () => {
      try {
        const res = await screenplayService.getAiBudgetJob(projectId, effectiveJobId)
        if (cancelled) return
        setJobProgress(res.job)
        if (res.job.status === 'running') {
          timer = window.setTimeout(() => void poll(), 1500)
        } else {
          onActiveJobChange(null)
          await Promise.all([
            queryClient.invalidateQueries({ queryKey: ['screenplay-ai-budget', projectId] }),
            queryClient.invalidateQueries({ queryKey: ['screenplay-scenes', projectId] }),
          ])
          if (res.job.status === 'completed') {
            showSuccess(
              `AI breakdown complete: ${countLabel(res.job.newProposalsCount, 'proposal', 'proposals')} updated from ${countLabel(res.job.processedScenes, 'scene', 'scenes')}.`,
            )
          } else if (res.job.status === 'failed') {
            showError(res.job.error || 'AI budget breakdown did not complete.')
          }
        }
      } catch {
        if (!cancelled) {
          onActiveJobChange(null)
        }
      }
    }

    void poll()
    return () => {
      cancelled = true
      if (timer != null) window.clearTimeout(timer)
    }
  }, [effectiveJobId, onActiveJobChange, projectId, queryClient])

  const data = summaryQuery.data
  const proposals = useMemo(() => data?.proposals ?? [], [data?.proposals])
  const quota = data?.quota
  const budgetSummary = data?.budgetSummary
  const currency: ProjectCurrency = budgetSummary?.currency ?? 'INR'

  const filteredProposals = useMemo(() => {
    return proposals.filter(item => {
      if (statusFilter !== 'all' && item.status !== statusFilter) return false
      if (deptFilter && item.department !== deptFilter) return false
      return true
    })
  }, [deptFilter, proposals, statusFilter])

  const totalPages = Math.max(1, Math.ceil(filteredProposals.length / pageSize))
  const safePage = Math.min(Math.max(1, page), totalPages)
  const paginatedProposals = useMemo(() => {
    const start = (safePage - 1) * pageSize
    return filteredProposals.slice(start, start + pageSize)
  }, [filteredProposals, pageSize, safePage])

  const selectableOnPage = useMemo(
    () => paginatedProposals.filter(p => p.status === 'pending_review'),
    [paginatedProposals],
  )
  const allOnPageSelected =
    selectableOnPage.length > 0 && selectableOnPage.every(p => selectedIds.has(p.id))

  const handleRunAiBreakdown = async () => {
    if (!projectId || runningTrigger) return
    setRunningTrigger(true)
    try {
      const res = await screenplayService.runAiBudget(projectId)
      if (res.alreadyUpToDate) {
        showSuccess(res.message)
      } else if (res.job) {
        setJobProgress(res.job)
        onActiveJobChange(res.job.jobId)
      }
      await queryClient.invalidateQueries({ queryKey: ['screenplay-ai-budget', projectId] })
    } catch (error) {
      showError(resolveErrorMessage(error, 'Could not start AI budget analysis.'))
    } finally {
      setRunningTrigger(false)
    }
  }

  const saveInlineEdit = async (proposal: AiBudgetProposalRecord, isQuiet = false): Promise<boolean> => {
    if (!projectId || !permissions.canManageBudgetProposals) return false
    const edit = rowEdits[proposal.id]
    if (!edit) return true

    // An emptied box is not a zero: it goes back to the saved value.
    const nextQty = Number(edit.qty) > 0 ? Number(edit.qty) : proposal.quantity
    const nextPrice = edit.price.trim() && Number(edit.price) >= 0 ? Number(edit.price) : proposal.unitPrice

    if (nextQty === proposal.quantity && nextPrice === proposal.unitPrice) {
      setRowEdits(prev => {
        const copy = { ...prev }
        delete copy[proposal.id]
        return copy
      })
      return true
    }

    try {
      await screenplayService.updateProposal(projectId, proposal.id, {
        quantity: nextQty,
        unitPrice: nextPrice,
      })
      await queryClient.invalidateQueries({ queryKey: ['screenplay-ai-budget', projectId] })
      setRowEdits(prev => {
        // Anything typed while this was saving still needs its own save.
        if (prev[proposal.id] !== edit) return prev
        const copy = { ...prev }
        delete copy[proposal.id]
        return copy
      })
      if (!isQuiet) showSuccess(`Updated "${proposal.itemName}".`)
      return true
    } catch (error) {
      showError(resolveErrorMessage(error, 'Could not update proposal item.'))
      return false
    }
  }

  /**
   * Returns false when the typed values could not be saved.
   * Leaving the box and clicking Approve happen at once, so both share one save.
   */
  const commitInlineEdit = (proposal: AiBudgetProposalRecord, isQuiet = false): Promise<boolean> => {
    const edit = rowEdits[proposal.id]
    if (!edit) return Promise.resolve(true)
    const running = savingEdits.current.get(edit)
    if (running) return running
    const save = saveInlineEdit(proposal, isQuiet).finally(() => savingEdits.current.delete(edit))
    savingEdits.current.set(edit, save)
    return save
  }

  const handleApprove = async (ids: string[]) => {
    if (!projectId || ids.length === 0 || bulkBusy) return
    setBulkBusy(true)
    try {
      // Save what was just typed first, so the budget never gets the old number.
      const edited = proposals.filter(item => ids.includes(item.id) && rowEdits[item.id])
      const saved = await Promise.all(edited.map(item => commitInlineEdit(item, true)))
      if (saved.includes(false)) return
      const res = await screenplayService.approveProposals(projectId, ids)
      setSelectedIds(new Set())
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['screenplay-ai-budget', projectId] }),
        queryClient.invalidateQueries({ queryKey: ['screenplay-scenes', projectId] }),
        queryClient.invalidateQueries({ queryKey: ['project-planning', projectId] }),
        queryClient.invalidateQueries({ queryKey: ['projects'] }),
      ])
      showSuccess(`${res.approvedCount} verified ${res.approvedCount === 1 ? 'item' : 'items'} added to live Budget.`)
    } catch (error) {
      showError(resolveErrorMessage(error, 'Could not approve proposals into live budget.'))
    } finally {
      setBulkBusy(false)
    }
  }

  const handleReject = async (ids: string[]) => {
    if (!projectId || ids.length === 0 || bulkBusy) return
    setBulkBusy(true)
    try {
      const res = await screenplayService.rejectProposals(projectId, ids)
      setSelectedIds(new Set())
      await queryClient.invalidateQueries({ queryKey: ['screenplay-ai-budget', projectId] })
      showSuccess(`${res.rejectedCount} proposal${res.rejectedCount === 1 ? '' : 's'} rejected.`)
    } catch (error) {
      showError(resolveErrorMessage(error, 'Could not reject proposals.'))
    } finally {
      setBulkBusy(false)
    }
  }

  const handleCreateManual = async (event: FormEvent) => {
    event.preventDefault()
    if (!projectId || !manualName.trim() || manualSubmitting) return
    setManualSubmitting(true)
    try {
      await screenplayService.createManualProposal(projectId, {
        department: manualDept,
        itemName: manualName.trim(),
        quantity: Math.max(0.01, Number(manualQty) || 1),
        unitLabel: manualUnit.trim() || 'per unit',
        unitPrice: Math.max(0, Number(manualPrice) || 0),
        sceneIds: manualSceneIds,
        aiReasoning: manualReasoning.trim() || null,
      })
      setManualName('')
      setManualQty('1')
      setManualReasoning('')
      setManualSceneIds([])
      setShowAddForm(false)
      await queryClient.invalidateQueries({ queryKey: ['screenplay-ai-budget', projectId] })
      showSuccess('Manual proposal added for review.')
    } catch (error) {
      showError(resolveErrorMessage(error, 'Could not add manual proposal.'))
    } finally {
      setManualSubmitting(false)
    }
  }

  if (summaryQuery.isLoading) {
    return (
      <div className="space-y-6 py-4 animate-pulse">
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          {[0, 1, 2].map(idx => (
            <div key={idx} className="h-20 rounded bg-[color:var(--app-surface-muted)]" />
          ))}
        </div>
        <TaperedDivider />
        <div className="divide-y divide-[color:var(--app-hairline)]">
          {[0, 1, 2, 3].map(idx => (
            <div key={idx} className="h-14 py-3" />
          ))}
        </div>
      </div>
    )
  }

  const cap = budgetSummary?.budgetCap ?? 0
  const currentLive = budgetSummary?.currentLiveBudget ?? 0
  const pendingAdd = budgetSummary?.pendingAdditionsTotal ?? 0
  const projected = budgetSummary?.projectedTotal ?? 0
  const overBy = budgetSummary?.overBudgetBy ?? 0
  const projectedPercent = cap > 0 ? Math.min(100, Math.round((projected / cap) * 100)) : 0

  const kpiItems: OpenKpiItem[] = [
    {
      id: 'live-budget',
      label: 'Current Live Budget',
      value: formatCurrency(currentLive, currency, 0),
      subtext: cap > 0 ? `of ${formatCurrency(cap, currency, 0)} project cap` : 'Approved planning total',
    },
    {
      id: 'pending-additions',
      label: 'Pending AI Additions',
      value: formatCurrency(pendingAdd, currency, 0),
      subtext: `${proposals.filter(p => p.status === 'pending_review').length} items awaiting verification`,
      tone: pendingAdd > 0 ? 'warning' : 'default',
    },
    {
      id: 'projected-total',
      label: 'Projected Total vs. Cap',
      value: formatCurrency(projected, currency, 0),
      subtext:
        overBy > 0
          ? `Exceeds budget cap by ${formatCurrency(overBy, currency, 0)}`
          : cap > 0
            ? `${projectedPercent}% of budget cap`
            : 'No project budget cap set yet',
      tone: overBy > 0 ? 'critical' : 'default',
      progress: cap > 0 ? { percent: projectedPercent, isExceeded: overBy > 0 } : undefined,
    },
  ]

  const isDeltaOnly =
    Boolean(budgetSummary) &&
    budgetSummary!.deltaScenesPendingCount > 0 &&
    budgetSummary!.deltaScenesPendingCount < budgetSummary!.totalActiveScenesCount

  const cooldownMins = quota?.cooldownRemainingSeconds
    ? Math.ceil(quota.cooldownRemainingSeconds / 60)
    : 0

  return (
    <div className="space-y-8">
      {/* Header Controls + KPI Strip */}
      <section className="space-y-5">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <p className="text-[11px] font-medium uppercase tracking-[0.16em] text-[color:var(--app-muted)]">
              Script-to-Budget Intelligence
            </p>
            <h2 className="text-[15px] font-semibold text-[color:var(--app-text)]">
              AI Resource Estimation &amp; Verification Queue
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {quota ? (
              <AppTooltip content="Full-script AI breakdown allows up to 3 runs per 24 hours with a 3-minute cooldown.">
                <span className="inline-flex items-center gap-1.5 px-2 py-1 text-[11.5px] font-medium text-[color:var(--app-muted)]">
                  <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>
                    {quota.cooldownRemainingSeconds > 0
                      ? `Cooldown: ${cooldownMins}m`
                      : `${quota.fullRunsRemaining} of ${quota.fullRunsLimit} full runs left today`}
                  </span>
                </span>
              </AppTooltip>
            ) : null}

            <AppTooltip content="Set the unit prices the AI budget estimator uses for this project.">
              <button
                type="button"
                onClick={() => setRateCardOpen(true)}
                className={cn(
                  FORM_BTN_SECONDARY,
                  'cursor-pointer transition-all duration-150 ease-out',
                  !reducedMotion && 'active:scale-[0.98]',
                )}
              >
                <Settings2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Rate Card</span>
              </button>
            </AppTooltip>

            {permissions.canManageBudgetProposals ? (
              <AppTooltip content="Add a manual budget proposal row without consuming AI quota.">
                <button
                  type="button"
                  onClick={() => setShowAddForm(prev => !prev)}
                  className={cn(
                    FORM_BTN_SECONDARY,
                    'cursor-pointer transition-all duration-150 ease-out',
                    !reducedMotion && 'active:scale-[0.98]',
                  )}
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Add Proposal</span>
                </button>
              </AppTooltip>
            ) : null}

            {permissions.canTriggerAiBudget ? (
              <AppTooltip content="Scans only new or updated scenes to save AI quota and prevent duplicate items.">
                <button
                  type="button"
                  disabled={
                    runningTrigger ||
                    Boolean(effectiveJobId) ||
                    (quota ? quota.fullRunsRemaining <= 0 || quota.cooldownRemainingSeconds > 0 : false)
                  }
                  onClick={() => void handleRunAiBreakdown()}
                  className={cn(
                    FORM_BTN_PRIMARY,
                    'cursor-pointer transition-all duration-150 ease-out disabled:cursor-not-allowed',
                    !reducedMotion && 'active:scale-[0.98]',
                  )}
                >
                  {runningTrigger || effectiveJobId ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  <span>
                    {effectiveJobId ? 'Analyzing...' : 'Run AI Breakdown'}
                  </span>
                  {isDeltaOnly ? (
                    <span className="ml-1 rounded bg-white/20 px-1.5 py-0.5 text-[10px] font-semibold">
                      Delta Sync ({budgetSummary?.deltaScenesPendingCount})
                    </span>
                  ) : null}
                </button>
              </AppTooltip>
            ) : null}
          </div>
        </div>

        <OpenKpiStrip items={kpiItems} />

        {overBy > 0 ? (
          <div className="flex items-center gap-2.5 border-l-2 border-l-red-500 bg-red-500/[0.06] px-4 py-2.5 text-[12.5px] font-medium text-red-700 dark:text-red-300">
            <AlertTriangle className="h-4 w-4 shrink-0 text-red-500" aria-hidden="true" />
            <span>
              Approving all pending items would exceed the project budget cap by{' '}
              {formatCurrency(overBy, currency, 0)}. Adjust quantities or unit prices inline before approving.
            </span>
          </div>
        ) : null}

        {quota && quota.fullRunsRemaining <= 0 ? (
          <div className="flex items-center gap-2.5 border-l-2 border-l-amber-500 bg-amber-500/[0.06] px-4 py-2.5 text-[12.5px] text-[color:var(--app-text)]">
            <Clock className="h-4 w-4 shrink-0 text-amber-500" aria-hidden="true" />
            <span>
              Daily full-script AI limit reached ({quota.fullRunsUsed}/{quota.fullRunsLimit}). You can still edit items manually or run single-scene retries ({quota.singleRetriesRemaining}/{quota.singleRetriesLimit} remaining).
            </span>
          </div>
        ) : null}

        {jobProgress && jobProgress.status === 'running' ? (
          <div className="space-y-2 border-l-2 border-l-[color:var(--app-accent)] bg-[color:var(--app-accent-soft)]/50 px-4 py-3">
            <div className="flex items-center justify-between gap-2 text-[12.5px] font-medium text-[color:var(--app-text)]">
              <span className="inline-flex items-center gap-2">
                <Loader2 className="h-4 w-4 animate-spin text-[color:var(--app-accent)]" aria-hidden="true" />
                <span>
                  Analyzing scenes {jobProgress.processedScenes} of {jobProgress.totalScenes} with Gemini...
                </span>
              </span>
              <span className="tabular-nums text-[11.5px] text-[color:var(--app-muted)]">
                {jobProgress.totalScenes > 0
                  ? Math.round((jobProgress.processedScenes / jobProgress.totalScenes) * 100)
                  : 0}
                %
              </span>
            </div>
            <div className="h-[3px] w-full overflow-hidden rounded-full bg-[color:var(--app-hairline)]">
              <div
                className={cn(
                  'h-full rounded-full bg-[color:var(--app-accent)]',
                  !reducedMotion && 'transition-[width] duration-300 ease-out',
                )}
                style={{
                  width: `${
                    jobProgress.totalScenes > 0
                      ? Math.round((jobProgress.processedScenes / jobProgress.totalScenes) * 100)
                      : 10
                  }%`,
                }}
              />
            </div>
          </div>
        ) : null}
      </section>

      {/* Optional Manual Proposal Form */}
      {showAddForm && permissions.canManageBudgetProposals ? (
        <section className="space-y-4">
          <form
            onSubmit={handleCreateManual}
            className="space-y-3 border-l-2 border-l-[color:var(--app-accent)] bg-[color:var(--app-surface-recessed)]/50 px-4 py-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-[13.5px] font-semibold text-[color:var(--app-text)]">
                Add Manual Budget Proposal
              </h3>
              <button
                type="button"
                onClick={() => setShowAddForm(false)}
                className="cursor-pointer text-[12px] text-[color:var(--app-muted)] hover:text-[color:var(--app-text)]"
              >
                Cancel
              </button>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
              <AppSelect
                value={manualDept}
                onChange={val => setManualDept(val as AiBudgetDepartment)}
                options={DEPARTMENTS.map(d => ({ value: d, label: d }))}
                searchable={false}
                ariaLabel="Proposal department"
              />
              <input
                type="text"
                required
                value={manualName}
                onChange={e => setManualName(e.target.value)}
                placeholder="Resource / item name..."
                className={cn(FORM_INPUT_CLASS, 'lg:col-span-2')}
              />
              <input
                type="number"
                min="0.01"
                step="0.5"
                value={manualQty}
                onChange={e => setManualQty(e.target.value)}
                placeholder="Qty"
                className={cn(FORM_INPUT_CLASS, 'tabular-nums')}
              />
              <input
                type="number"
                min="0"
                step="100"
                value={manualPrice}
                onChange={e => setManualPrice(e.target.value)}
                placeholder="Unit Price"
                className={cn(FORM_INPUT_CLASS, 'tabular-nums')}
              />
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <input
                type="text"
                value={manualUnit}
                onChange={e => setManualUnit(e.target.value)}
                placeholder="Unit (e.g. per day)"
                className={FORM_INPUT_CLASS}
              />
              <input
                type="text"
                value={manualReasoning}
                onChange={e => setManualReasoning(e.target.value)}
                placeholder="Brief justification / note"
                className={cn(FORM_INPUT_CLASS, 'sm:col-span-2')}
              />
            </div>
            <MultiSceneSelect
              projectId={projectId}
              values={manualSceneIds}
              onChange={sel => setManualSceneIds(sel.sceneIds)}
              placeholder="Link relevant scenes (optional)..."
            />
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={manualSubmitting || !manualName.trim()}
                className={cn(FORM_BTN_PRIMARY, 'cursor-pointer disabled:cursor-not-allowed')}
              >
                {manualSubmitting ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>Add to Review Queue</span>
              </button>
            </div>
          </form>
          <TaperedDivider />
        </section>
      ) : null}

      {/* Filter Bar & Verification Table */}
      <section className="space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'pending_review', label: 'Pending Review' },
                { id: 'approved', label: 'Approved' },
                { id: 'rejected', label: 'Rejected' },
                { id: 'all', label: 'All' },
              ] as const
            ).map(tab => (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setStatusFilter(tab.id)
                  setPage(1)
                  setSelectedIds(new Set())
                }}
                className={cn(
                  'cursor-pointer rounded-md px-3 py-1.5 text-[12px] font-medium transition-all duration-150 ease-out',
                  !reducedMotion && 'active:scale-[0.98]',
                  statusFilter === tab.id
                    ? 'bg-[color:var(--app-accent-soft)] text-[color:var(--app-accent-soft-text)]'
                    : 'text-[color:var(--app-muted)] hover:bg-[color:var(--app-surface-hover)] hover:text-[color:var(--app-text)]',
                )}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="w-44">
              <AppSelect
                value={deptFilter}
                onChange={val => {
                  setDeptFilter(val)
                  setPage(1)
                  // Rows that are out of sight must not be approved with the rest.
                  setSelectedIds(new Set())
                }}
                options={[
                  { value: '', label: 'All Departments' },
                  ...DEPARTMENTS.map(d => ({ value: d, label: d })),
                ]}
                searchable={false}
                size="sm"
                ariaLabel="Filter proposals by department"
              />
            </div>

            {permissions.canManageBudgetProposals && selectedIds.size > 0 ? (
              <>
                <button
                  type="button"
                  disabled={bulkBusy}
                  onClick={() => void handleApprove(Array.from(selectedIds))}
                  className={cn(
                    FORM_BTN_PRIMARY,
                    'h-8 cursor-pointer px-3 text-[12px] transition-all duration-150 ease-out disabled:cursor-not-allowed',
                    !reducedMotion && 'active:scale-[0.98]',
                  )}
                >
                  {bulkBusy ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <CheckCheck className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  <span>Approve Selected ({selectedIds.size})</span>
                </button>
                <button
                  type="button"
                  disabled={bulkBusy}
                  onClick={() => void handleReject(Array.from(selectedIds))}
                  className={cn(
                    FORM_BTN_SECONDARY,
                    'h-8 cursor-pointer px-2.5 text-[12px] transition-all duration-150 ease-out disabled:cursor-not-allowed',
                    !reducedMotion && 'active:scale-[0.98]',
                  )}
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Reject</span>
                </button>
              </>
            ) : null}
          </div>
        </div>

        <TaperedDivider />

        {filteredProposals.length === 0 ? (
          <div className="py-12 text-center">
            <p className="text-[13.5px] font-medium text-[color:var(--app-text)]">
              {proposals.length === 0
                ? 'No AI budget proposals generated yet.'
                : 'No proposals match this filter.'}
            </p>
            <p className="mt-1 text-[12.5px] text-[color:var(--app-muted)]">
              {proposals.length === 0 && permissions.canTriggerAiBudget
                ? 'Click Run AI Breakdown above to analyze script scenes against your project Rate Card.'
                : 'Switch filter tabs or adjust the department selector to review items.'}
            </p>
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left">
                <thead>
                  <tr className={CANVAS_THEAD_ROW}>
                    {permissions.canManageBudgetProposals ? (
                      <th className={cn(CANVAS_TH, 'w-9')}>
                        <input
                          type="checkbox"
                          checked={allOnPageSelected}
                          disabled={selectableOnPage.length === 0}
                          onChange={() => {
                            if (allOnPageSelected) {
                              setSelectedIds(prev => {
                                const next = new Set(prev)
                                selectableOnPage.forEach(p => next.delete(p.id))
                                return next
                              })
                            } else {
                              setSelectedIds(prev => {
                                const next = new Set(prev)
                                selectableOnPage.forEach(p => next.add(p.id))
                                return next
                              })
                            }
                          }}
                          aria-label="Select all pending rows on this page"
                          className="h-3.5 w-3.5 cursor-pointer rounded border-[color:var(--app-border-strong)] accent-[color:var(--app-accent)]"
                        />
                      </th>
                    ) : null}
                    <th className={CANVAS_TH}>Resource &amp; Reasoning</th>
                    <th className={CANVAS_TH}>Department</th>
                    <th className={CANVAS_TH}>Scenes</th>
                    <th className={cn(CANVAS_TH, 'w-24')}>Qty</th>
                    <th className={cn(CANVAS_TH, 'w-32')}>Avg Unit Price</th>
                    <th className={cn(CANVAS_TH, 'text-right')}>Total</th>
                    <th className={cn(CANVAS_TH, 'text-right')}>Verification</th>
                  </tr>
                </thead>
                <tbody>
                  {paginatedProposals.map(proposal => {
                    const edit = rowEdits[proposal.id]
                    const displayQty = edit ? edit.qty : String(proposal.quantity)
                    const displayPrice = edit ? edit.price : String(proposal.unitPrice)
                    const liveRowTotal =
                      (Number(displayQty) || 0) * (Number(displayPrice) || 0)
                    const isEditable =
                      Boolean(permissions.canManageBudgetProposals) &&
                      proposal.status === 'pending_review'

                    const statusBadgeVariant: Record<AiBudgetProposalStatus, 'pending' | 'active' | 'idle'> = {
                      pending_review: 'pending',
                      approved: 'active',
                      rejected: 'idle',
                    }

                    return (
                      <tr key={proposal.id} className={CANVAS_ROW}>
                        {permissions.canManageBudgetProposals ? (
                          <td className="px-3 py-3.5 align-top">
                            <input
                              type="checkbox"
                              disabled={proposal.status !== 'pending_review'}
                              checked={selectedIds.has(proposal.id)}
                              onChange={() => {
                                setSelectedIds(prev => {
                                  const next = new Set(prev)
                                  if (next.has(proposal.id)) next.delete(proposal.id)
                                  else next.add(proposal.id)
                                  return next
                                })
                              }}
                              aria-label={`Select ${proposal.itemName}`}
                              className="mt-1 h-3.5 w-3.5 cursor-pointer rounded border-[color:var(--app-border-strong)] accent-[color:var(--app-accent)] disabled:cursor-not-allowed disabled:opacity-40"
                            />
                          </td>
                        ) : null}

                        <td className="px-3 py-3.5 align-top max-w-sm">
                          <p className="text-[13px] font-semibold text-[color:var(--app-text)]">
                            {proposal.itemName}
                          </p>
                          {proposal.aiReasoning ? (
                            <p className="mt-0.5 text-[11.5px] leading-snug text-[color:var(--app-muted)]">
                              {proposal.aiReasoning}
                            </p>
                          ) : null}
                        </td>

                        <td className="px-3 py-3.5 align-top whitespace-nowrap">
                          <span className="rounded bg-[color:var(--app-surface-muted)]/80 px-2 py-0.5 text-[11px] font-medium text-[color:var(--app-text-secondary)]">
                            {proposal.department}
                          </span>
                        </td>

                        <td className="px-3 py-3.5 align-top">
                          {proposal.scenes.length > 0 ? (
                            <div className="flex flex-wrap gap-1">
                              {proposal.scenes.slice(0, 4).map(sc => (
                                <button
                                  key={sc.id}
                                  type="button"
                                  onClick={() => onOpenSceneReader(sc.id)}
                                  className="cursor-pointer rounded bg-[color:var(--app-surface-muted)]/75 px-1.5 py-0.5 text-[11px] font-medium text-[color:var(--app-text)] transition-colors duration-150 hover:text-[color:var(--app-accent)]"
                                >
                                  {formatSceneShortCode(sc.sceneNumber)}
                                  {proposal.scenes.length > 1 && proposal.sceneQuantities[sc.id] ? (
                                    <span className="font-normal text-[color:var(--app-muted)]"> · {proposal.sceneQuantities[sc.id]}</span>
                                  ) : null}
                                </button>
                              ))}
                              {proposal.scenes.length > 4 ? (
                                <span className="text-[11px] text-[color:var(--app-muted)]">
                                  +{proposal.scenes.length - 4}
                                </span>
                              ) : null}
                            </div>
                          ) : (
                            <span className="text-[11.5px] text-[color:var(--app-muted)]">General</span>
                          )}
                        </td>

                        <td className="px-3 py-3.5 align-top">
                          {isEditable ? (
                            <div className="space-y-0.5">
                              <input
                                type="number"
                                min="0.01"
                                step="0.5"
                                value={displayQty}
                                onChange={e =>
                                  setRowEdits(prev => ({
                                    ...prev,
                                    [proposal.id]: {
                                      qty: e.target.value,
                                      price: prev[proposal.id]?.price ?? String(proposal.unitPrice),
                                    },
                                  }))
                                }
                                onBlur={() => void commitInlineEdit(proposal)}
                                aria-label={`Quantity for ${proposal.itemName}`}
                                className={cn(FORM_INPUT_CLASS, 'h-7 w-20 px-2 text-[12px] tabular-nums')}
                              />
                              <p className="text-[10.5px] text-[color:var(--app-muted)]">
                                {proposal.unitLabel}
                              </p>
                            </div>
                          ) : (
                            <span className="text-[12.5px] tabular-nums text-[color:var(--app-text)]">
                              {proposal.quantity} {proposal.unitLabel}
                            </span>
                          )}
                        </td>

                        <td className="px-3 py-3.5 align-top">
                          {isEditable ? (
                            <input
                              type="number"
                              min="0"
                              step="50"
                              value={displayPrice}
                              onChange={e =>
                                setRowEdits(prev => ({
                                  ...prev,
                                  [proposal.id]: {
                                    qty: prev[proposal.id]?.qty ?? String(proposal.quantity),
                                    price: e.target.value,
                                  },
                                }))
                              }
                              onBlur={() => void commitInlineEdit(proposal)}
                              aria-label={`Unit price for ${proposal.itemName}`}
                              className={cn(FORM_INPUT_CLASS, 'h-7 w-28 px-2 text-right text-[12px] tabular-nums')}
                            />
                          ) : (
                            <span className="text-[12.5px] tabular-nums text-[color:var(--app-text)]">
                              {formatCurrency(proposal.unitPrice, currency, 0)}
                            </span>
                          )}
                        </td>

                        <td className="px-3 py-3.5 align-top text-right font-semibold text-[12.5px] tabular-nums text-[color:var(--app-text)] whitespace-nowrap">
                          {formatCurrency(liveRowTotal, currency, 0)}
                          {isEditable && Number(displayPrice) === 0 ? (
                            <p className="mt-0.5 text-[10.5px] font-medium text-amber-700 dark:text-amber-300">Add a price</p>
                          ) : null}
                        </td>

                        <td className="px-3 py-3.5 align-top text-right whitespace-nowrap">
                          {proposal.status === 'pending_review' && permissions.canManageBudgetProposals ? (
                            <div className="inline-flex items-center gap-1.5">
                              <AppTooltip content="Approve and sync directly into the live project budget.">
                                <button
                                  type="button"
                                  disabled={bulkBusy}
                                  onClick={() => void handleApprove([proposal.id])}
                                  aria-label={`Approve ${proposal.itemName}`}
                                  className={cn(
                                    'inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg border border-emerald-500/35 bg-emerald-500/[0.08] text-emerald-700 transition-all duration-150 ease-out hover:bg-emerald-500/15 disabled:cursor-not-allowed disabled:opacity-50 dark:text-emerald-300',
                                    !reducedMotion && 'active:scale-[0.98]',
                                  )}
                                >
                                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                                </button>
                              </AppTooltip>
                              <AppTooltip content="Reject this proposed item.">
                                <button
                                  type="button"
                                  disabled={bulkBusy}
                                  onClick={() => void handleReject([proposal.id])}
                                  aria-label={`Reject ${proposal.itemName}`}
                                  className={cn(
                                    'inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg border border-red-500/25 text-red-600 transition-all duration-150 ease-out hover:border-red-500/45 hover:bg-red-500/10 disabled:cursor-not-allowed disabled:opacity-50 dark:text-red-400',
                                    !reducedMotion && 'active:scale-[0.98]',
                                  )}
                                >
                                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                                </button>
                              </AppTooltip>
                            </div>
                          ) : (
                            <StatusBadge
                              variant={statusBadgeVariant[proposal.status]}
                              label={
                                proposal.status === 'pending_review'
                                  ? 'Pending Review'
                                  : proposal.status === 'approved'
                                    ? 'Synced to Budget'
                                    : 'Rejected'
                              }
                            />
                          )}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>

            <TablePagination
              page={safePage}
              pageSize={pageSize}
              totalItems={filteredProposals.length}
              pageSizeOptions={[5, 10, 15]}
              itemLabel="proposals"
              onPageChange={setPage}
              onPageSizeChange={size => {
                setPageSize(size)
                setPage(1)
              }}
            />
          </>
        )}
      </section>

      <RateCardDrawer
        open={rateCardOpen}
        projectId={projectId}
        canEdit={Boolean(permissions.canManageBudgetProposals)}
        onClose={() => setRateCardOpen(false)}
      />
    </div>
  )
}
