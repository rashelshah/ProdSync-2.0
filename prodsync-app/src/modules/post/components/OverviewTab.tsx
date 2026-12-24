import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  FileWarning,
  HardDrive,
  ShieldAlert,
} from 'lucide-react'
import { AppDrawer, FormField } from '@/components/shared/AppModal'
import { AppTooltip } from '@/components/shared/AppTooltip'
import { EmptyState, ErrorState, LoadingState } from '@/components/system/SystemStates'
import { StatusBadge } from '@/components/shared/StatusBadge'
import { TaperedDivider } from '@/components/shared/TaperedDivider'
import { FORM_BTN_PRIMARY, FORM_BTN_SECONDARY, FORM_TEXTAREA_CLASS } from '@/components/shared/formClasses'
import { useTheme } from '@/components/theme/ThemeProvider'
import { resolveErrorMessage } from '@/lib/toast'
import { awaitsSignature, isClosed, storageLevel } from '@/modules/post/format'
import { postQueries } from '@/modules/post/queries'
import { usePostAction } from '@/modules/post/usePostAction'
import {
  AnimatedProgressBar,
  BoxlessDivider,
  CompactMoney,
  DebouncedSearchInput,
  JargonTerm,
  QuietChip,
  ReadinessRing,
  ScreenerChip,
  SegmentedHealthBar,
  TargetDateText,
} from '@/modules/post/components/StudioPrimitives'
import { formatTargetDate, isDateOverdue, useTablePagination } from '@/modules/post/studioHelpers'
import { ChangedMeanwhile, LogLine, SectionLabel, SMALL_BUTTON } from '@/modules/post/components/parts'
import type { PostOverview } from '@/services/post.service'
import type { PostModuleId } from '@/modules/post/tabs'
import { postDeliveryService, type Milestone, type SignsAs, type UnitProgress } from '@/services/postDelivery.service'
import type { PostStage } from '@/services/postWork.service'
import { cn } from '@/utils'
import { getPostFormatMeta, type ProductionFormat } from '@/utils/postFormats'

const STAGES: Array<{ key: PostStage; label: string; isJargon?: boolean }> = [
  { key: 'editorial', label: 'Editorial' },
  { key: 'vfx', label: 'VFX' },
  { key: 'di', label: 'Color (DI)', isJargon: true },
  { key: 'sound', label: 'Sound & Music' },
]

export interface NeedsActionItem {
  id: string
  group: 'signoff' | 'finance' | 'review' | 'changes'
  title: string
  subtitle: string
  badge?: string
  tone?: 'accent' | 'warning' | 'critical'
  onAct: () => void
  actionLabel: string
}

export function OverviewTab({
  projectId,
  overview,
  view = 'dashboard',
  onNavigateView,
  onJump,
}: {
  projectId: string
  overview: PostOverview
  view?: 'dashboard' | 'actions'
  onNavigateView?: (next: 'dashboard' | 'actions' | 'units') => void
  onJump?: (moduleId: PostModuleId, query?: Record<string, string>) => void
}) {
  const [inspecting, setInspect] = useState<{ unit: UnitProgress; milestone: Milestone } | null>(null)
  const [copiedBanner, setCopiedBanner] = useState(false)
  const [actionSearch, setActionSearch] = useState('')

  const progress = useQuery(postQueries.progress(projectId))
  const hasMedia = Boolean(overview.me.areas.media)
  const hasPipeline = Boolean(overview.me.areas.pipeline)
  const hasFinance = Boolean(overview.me.areas.finance)
  const hasClaims = Boolean(overview.me.areas.overheads)
  const hasDeliverables = Boolean(overview.me.areas.deliverables)
  const hasLegal = Boolean(overview.me.areas.legal)
  const hasFlags = Boolean(overview.me.areas.setup?.includes('manage'))

  const media = useQuery({ ...postQueries.media(projectId), enabled: hasMedia })
  const pipeline = useQuery({ ...postQueries.pipeline(projectId), enabled: hasPipeline })
  const finance = useQuery({ ...postQueries.finance(projectId), enabled: hasFinance })
  const claims = useQuery({ ...postQueries.claims(projectId, 'open'), enabled: hasClaims })
  const deliverables = useQuery({ ...postQueries.deliverables(projectId), enabled: hasDeliverables })
  const deliverableIssues = useQuery({ ...postQueries.deliverableIssues(projectId), enabled: hasDeliverables })
  const clearances = useQuery({ ...postQueries.clearances(projectId), enabled: hasLegal })
  const flags = useQuery({ ...postQueries.flags(projectId), enabled: hasFlags })

  // As it is now, so the drawer notices when it changes while someone is deciding.
  const inspectedUnit = progress.data?.units.find(unit => unit.id === inspecting?.unit.id)
  const inspectedMilestone = inspectedUnit?.milestones.find(item => item.milestone === inspecting?.milestone.milestone)
  const inspect = inspectedUnit && inspectedMilestone ? { unit: inspectedUnit, milestone: inspectedMilestone } : null

  const actionItems = useMemo<NeedsActionItem[]>(() => {
    const items: NeedsActionItem[] = []
    if (progress.data) {
      for (const unit of progress.data.units) {
        for (const ms of unit.milestones) {
          if (awaitsSignature(ms, progress.data.signsAs)) {
            items.push({
              id: `signoff:${unit.id}:${ms.milestone}`,
              group: 'signoff',
              title: ms.title,
              subtitle: `${unit.label}${ms.targetDate ? ` · Target ${formatTargetDate(ms.targetDate)}` : ''}`,
              badge: ms.targetDate && isDateOverdue(ms.targetDate) ? 'Overdue' : 'Ready',
              tone: ms.targetDate && isDateOverdue(ms.targetDate) ? 'critical' : 'accent',
              onAct: () => setInspect({ unit, milestone: ms }),
              actionLabel: 'Review',
            })
          }
        }
      }
    }

    if (finance.data) {
      for (const order of finance.data.orders) {
        if (order.waitsForYou) {
          items.push({
            id: `order:${order.id}`,
            group: 'finance',
            title: order.poNumber ? `${order.poNumber} · ${order.title}` : order.title,
            subtitle: `${order.vendorName ?? 'Vendor'} · ${order.status === 'quoted' ? 'Quote ready to send' : 'Awaiting approval'}`,
            badge: order.needsProducer ? 'Above limit' : 'Approval',
            tone: 'accent',
            onAct: () => onJump?.('post-finance', { section: 'orders' }),
            actionLabel: 'Open PO',
          })
        }
      }
      for (const inv of finance.data.invoices) {
        if (inv.waitsForYou) {
          items.push({
            id: `inv:${inv.id}`,
            group: 'finance',
            title: `Invoice ${inv.number} · ${inv.orderTitle}`,
            subtitle: `${inv.vendorName ?? 'Vendor'} · ${inv.canPay ? 'Ready for payment' : inv.canApprove ? 'Pending approval' : 'Needs verification'}`,
            badge: inv.canPay ? 'Pay' : inv.canApprove ? 'Approve' : 'Verify',
            tone: 'accent',
            onAct: () => onJump?.('post-finance', { section: 'invoices' }),
            actionLabel: 'Review',
          })
        }
      }
    }

    if (claims.data?.claims) {
      for (const claim of claims.data.claims) {
        if (claim.waitsForYou) {
          items.push({
            id: `claim:${claim.id}`,
            group: 'finance',
            title: claim.description,
            subtitle: `${claim.kindTitle} · ${claim.submittedBy}`,
            badge: 'Verify claim',
            tone: 'accent',
            onAct: () => onJump?.('post-finance', { tab: 'claims' }),
            actionLabel: 'Review',
          })
        }
      }
    }

    if (deliverableIssues.data?.issues) {
      for (const issue of deliverableIssues.data.issues) {
        if (!issue.closed && issue.severity !== 'minor') {
          items.push({
            id: `qc:${issue.id}`,
            group: 'review',
            title: `${issue.deliverableName} · ${issue.timecode}`,
            subtitle: `${issue.unitLabel ?? ''} · ${issue.note}`.replace(/^\s*·\s*/, ''),
            badge: issue.severity === 'critical' ? 'Critical QC' : 'Major QC',
            tone: issue.severity === 'critical' ? 'critical' : 'warning',
            onAct: () => onJump?.('post-delivery', { section: 'issues' }),
            actionLabel: 'Inspect',
          })
        }
      }
    }

    if (deliverables.data) {
      for (const d of deliverables.data.deliverables) {
        if (d.status === 'in_qc' && d.canJudge) {
          items.push({
            id: `deliv:${d.id}`,
            group: 'review',
            title: d.name,
            subtitle: `${d.unitLabel ?? ''} · v${d.version} awaiting QC decision`,
            badge: 'In QC',
            tone: 'accent',
            onAct: () => onJump?.('post-delivery', { section: 'deliverables' }),
            actionLabel: 'Judge',
          })
        } else if (d.status === 'changes' && d.canUpload) {
          items.push({
            id: `deliv-chg:${d.id}`,
            group: 'changes',
            title: d.name,
            subtitle: `${d.unitLabel ?? ''} · Changes requested on v${d.version}`,
            badge: 'Fix needed',
            tone: 'warning',
            onAct: () => onJump?.('post-delivery', { section: 'deliverables' }),
            actionLabel: 'Upload fix',
          })
        }
      }
    }

    if (clearances.data) {
      for (const c of clearances.data.clearances) {
        if (c.expired || c.status === 'rejected' || c.canJudge) {
          const isChanges = c.status === 'rejected' || c.expired
          items.push({
            id: `clr:${c.id}`,
            group: isChanges ? 'changes' : 'review',
            title: c.title,
            subtitle: `${c.unitLabel ?? 'Whole project'} · ${c.expired ? 'Licence expired' : c.status === 'rejected' ? 'Sent back by S&P' : 'With S&P'}`,
            badge: c.expired ? 'Expired' : c.status === 'rejected' ? 'Returned' : 'S&P Review',
            tone: c.expired ? 'critical' : isChanges ? 'warning' : 'accent',
            onAct: () => onJump?.('post-legal', { section: 'clearances' }),
            actionLabel: 'Open',
          })
        }
      }
    }

    if (pipeline.data) {
      for (const task of pipeline.data.tasks) {
        if (task.status === 'in_review' && task.canManage) {
          items.push({
            id: `task-rev:${task.id}`,
            group: 'review',
            title: `${task.code}${task.title ? ` · ${task.title}` : ''}`,
            subtitle: `${task.kindTitle} · v${task.version} awaiting review`,
            badge: 'In review',
            tone: 'accent',
            onAct: () => onJump?.('post-pipeline', { stage: task.stage ?? 'editorial' }),
            actionLabel: 'Review',
          })
        } else if (task.status === 'changes_requested' && task.canWork) {
          items.push({
            id: `task-chg:${task.id}`,
            group: 'changes',
            title: `${task.code}${task.title ? ` · ${task.title}` : ''}`,
            subtitle: `${task.kindTitle} · Changes requested`,
            badge: 'Changes',
            tone: 'warning',
            onAct: () => onJump?.('post-pipeline', { stage: task.stage ?? 'editorial' }),
            actionLabel: 'Update',
          })
        }
      }
    }

    return items
  }, [claims.data, clearances.data, deliverableIssues.data, deliverables.data, finance.data, onJump, pipeline.data, progress.data])

  const units = progress.data?.units ?? []
  const pagination = useTablePagination(units, `post:overview:units:${projectId}`, progress.data?.productionFormat)

  if (progress.isLoading) return <LoadingState message="Loading Post Overview..." />
  if (!progress.data) return <ErrorState message={resolveErrorMessage(progress.error)} retry={() => void progress.refetch()} />

  const formatMeta = getPostFormatMeta((progress.data.productionFormat ?? overview.productionFormat) as ProductionFormat)
  const { signsAs, unplaced } = progress.data

  const totalMilestones = units.length * 3
  const signedMilestones = units.reduce(
    (sum, u) => sum + u.milestones.filter(m => m.status === 'signed').length,
    0,
  )
  const lockedUnitsCount = units.filter(
    u => u.milestones.find(m => m.milestone === 'final_delivery')?.status === 'signed',
  ).length
  const readinessPct = totalMilestones > 0 ? Math.round((signedMilestones / totalMilestones) * 100) : 0

  const overdueItemsCount =
    units.reduce(
      (sum, u) =>
        sum + u.milestones.filter(m => m.status !== 'signed' && isDateOverdue(m.targetDate)).length,
      0,
    ) +
    (pipeline.data?.tasks.filter(
      t => isDateOverdue(t.dueDate, isClosed(t)),
    ).length ?? 0)
  const openCriticalMajorQc =
    deliverableIssues.data?.issues.filter(i => !i.closed && i.severity !== 'minor').length ?? 0
  const expiredClearances = clearances.data?.clearances.filter(c => c.expired).length ?? 0
  const openFlagsCount = flags.data?.filter(f => f.status === 'open').length ?? overview.openFlags ?? 0
  const activeBlockersCount = overdueItemsCount + openCriticalMajorQc + expiredClearances + openFlagsCount

  const activeDrives = media.data?.drives.filter(d => d.custody?.kind !== 'retired') ?? []
  const problemDrives = activeDrives.filter(
    d => d.custody?.kind === 'missing' || d.custody?.condition === 'damaged' || !d.custody?.confirmed,
  ).length
  const maxStoragePct = Math.max(
    0,
    ...(media.data?.storages ?? []).map(s => storageLevel(s.usedTb, s.capacityTb).percent),
  )
  const roundedSanPct = Math.round(maxStoragePct)
  const ingestTone: 'emerald' | 'amber' | 'rose' =
    problemDrives > 0 || maxStoragePct >= 95 ? 'rose' : maxStoragePct >= 85 || (media.data?.summary?.attention ?? 0) > 0 ? 'amber' : 'emerald'

  const finSummary = hasFinance ? finance.data?.summary ?? null : null
  const spendTotal = finSummary ? finSummary.paid + finSummary.toPay + finSummary.overheads : 0
  const budgetTotal = finSummary?.budget ?? null
  const spendPct = budgetTotal && budgetTotal > 0 ? Math.round((spendTotal / budgetTotal) * 100) : 0

  const nextUpcomingTarget = units
    .flatMap(u => u.milestones.filter(m => m.status !== 'signed' && m.targetDate).map(m => ({ label: u.label, title: m.title, date: m.targetDate! })))
    .sort((a, b) => a.date.localeCompare(b.date))[0] ?? null

  const deptStats = STAGES.map(stage => {
    const tasks = (pipeline.data?.tasks ?? []).filter(t => t.stage === stage.key && t.status !== 'omitted')
    const approved = tasks.filter(t => t.status === 'approved').length
    const review = tasks.filter(t => t.status === 'in_review').length
    const changes = tasks.filter(t => t.status === 'changes_requested').length
    const total = tasks.length
    const remaining = Math.max(0, total - approved - review - changes)
    return { ...stage, total, approved, review, changes, remaining }
  })

  if (view === 'actions') {
    const groups: Array<{ key: NeedsActionItem['group']; label: string }> = [
      { key: 'signoff', label: 'Pending Sign-Offs' },
      { key: 'finance', label: 'Finance Approvals' },
      { key: 'review', label: 'QC & Reviews' },
      { key: 'changes', label: 'Changes Requested' },
    ]
    const filteredActions = actionSearch
      ? actionItems.filter(item => {
          const t = actionSearch.toLowerCase()
          return [item.title, item.subtitle, item.badge ?? ''].some(v => v.toLowerCase().includes(t))
        })
      : actionItems

    return (
      <div className="space-y-6">
        {actionItems.length > 0 ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <DebouncedSearchInput
              placeholder="Search item, episode, vendor..."
              onSearch={setActionSearch}
              className="sm:w-72"
            />
          </div>
        ) : null}

        {filteredActions.length === 0 ? (
          <EmptyState
            icon="checklist"
            title={actionItems.length > 0 ? 'No matching actions' : 'All caught up'}
            description={actionItems.length > 0 ? 'Try another search term.' : 'No sign-offs, finance approvals, or reviews are waiting on you right now.'}
          />
        ) : (
          groups.map(group => {
            const groupItems = filteredActions.filter(item => item.group === group.key)
            if (groupItems.length === 0) return null
            return (
              <section key={group.key} className="space-y-2">
                <div className="flex items-center justify-between px-1">
                  <h2 className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[color:var(--app-muted)]">
                    {group.label} · {groupItems.length}
                  </h2>
                </div>
                <TaperedDivider />
                <div className="divide-y divide-[color:var(--app-hairline)]">
                  {groupItems.map(item => (
                    <div
                      key={item.id}
                      onClick={item.onAct}
                      className="flex cursor-pointer flex-wrap items-center justify-between gap-3 rounded-lg px-2.5 py-3.5 transition-colors duration-150 ease-out hover:bg-[color:var(--app-surface-hover)]/75"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="truncate text-[13.5px] font-semibold text-[color:var(--app-text)]">
                            {item.title}
                          </span>
                          {item.badge ? (
                            <span
                              className={cn(
                                'inline-flex items-center rounded-full px-2 py-0.5 text-[10.5px] font-medium',
                                item.tone === 'critical'
                                  ? 'bg-rose-500/12 text-rose-600 dark:text-rose-300'
                                  : item.tone === 'warning'
                                    ? 'bg-amber-500/12 text-amber-700 dark:text-amber-300'
                                    : 'bg-[color:var(--app-accent-soft)] text-[color:var(--app-accent-soft-text)]',
                              )}
                            >
                              {item.badge}
                            </span>
                          ) : null}
                        </div>
                        <p className="mt-0.5 truncate text-[12.5px] text-[color:var(--app-muted)]">
                          {item.subtitle}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={event => {
                          event.stopPropagation()
                          item.onAct()
                        }}
                        className={SMALL_BUTTON}
                      >
                        {item.actionLabel}
                        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  ))}
                </div>
              </section>
            )
          })
        )}

        {inspect ? (
          <MilestoneDrawer
            projectId={projectId}
            signsAs={signsAs}
            unit={inspect.unit}
            milestone={inspect.milestone}
            onClose={() => setInspect(null)}
          />
        ) : null}
      </div>
    )
  }

  return (
    <div className="space-y-8">
      {/* Zone 1 · Executive Readiness KPI Strip */}
      <section className="w-full">
        <TaperedDivider />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4">
          {/* Readiness Ring */}
          <div className="relative flex items-center gap-3.5 px-4 py-4">
            <TaperedDivider orientation="vertical" className="pointer-events-none absolute inset-y-2 right-0 hidden lg:block" />
            <ReadinessRing percent={readinessPct} size={40} strokeWidth={3.5} />
            <div className="min-w-0">
              <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-[color:var(--app-muted)]">
                Overall Readiness
              </p>
              <p className="mt-0.5 text-[22px] font-semibold leading-tight tabular-nums tracking-tight text-[color:var(--app-text)]">
                {readinessPct}%
              </p>
              <p className="mt-0.5 text-[12px] tabular-nums text-[color:var(--app-muted)]">
                {lockedUnitsCount} of {units.length} locked
              </p>
            </div>
          </div>

          {/* Active Blockers */}
          <button
            type="button"
            onClick={() => onNavigateView?.('actions')}
            className="group relative flex cursor-pointer items-center gap-3.5 px-4 py-4 text-left transition-colors duration-150 ease-out hover:bg-[color:var(--app-surface-hover)]/65"
          >
            <TaperedDivider orientation="vertical" className="pointer-events-none absolute inset-y-2 right-0 hidden lg:block" />
            <div
              className={cn(
                'flex h-10 w-10 shrink-0 items-center justify-center rounded-full border',
                activeBlockersCount > 0
                  ? 'border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-300'
                  : 'border-emerald-500/25 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400',
              )}
            >
              <ShieldAlert className="h-4.5 w-4.5" strokeWidth={1.8} aria-hidden="true" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-[color:var(--app-muted)]">
                Active Blockers
              </p>
              <div className="mt-0.5 flex items-baseline gap-2">
                <p className="text-[22px] font-semibold leading-tight tabular-nums tracking-tight text-[color:var(--app-text)]">
                  {activeBlockersCount}
                </p>
                {actionItems.length > 0 ? (
                  <span className="text-[11.5px] font-medium text-[color:var(--app-accent)] group-hover:underline">
                    View queue
                  </span>
                ) : null}
              </div>
              <p className="mt-0.5 truncate text-[12px] tabular-nums text-[color:var(--app-muted)]">
                {activeBlockersCount === 0
                  ? 'All systems clear'
                  : `${openCriticalMajorQc} QC · ${overdueItemsCount} overdue · ${expiredClearances} expired`}
              </p>
            </div>
          </button>

          {/* Ingest Health */}
          <button
            type="button"
            disabled={!hasMedia}
            onClick={() => hasMedia && onJump?.('post-media')}
            className={cn(
              'relative flex items-center gap-3.5 px-4 py-4 text-left transition-colors duration-150 ease-out',
              hasMedia ? 'cursor-pointer hover:bg-[color:var(--app-surface-hover)]/65' : 'cursor-default',
            )}
          >
            <TaperedDivider orientation="vertical" className="pointer-events-none absolute inset-y-2 right-0 hidden lg:block" />
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[color:var(--app-border)] bg-[color:var(--app-surface-muted)]/60 text-[color:var(--app-text-secondary)]">
              <HardDrive className="h-4.5 w-4.5" strokeWidth={1.8} aria-hidden="true" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-[color:var(--app-muted)]">
                  Ingest Health
                </p>
                {hasMedia ? (
                  <span
                    className={cn(
                      'h-2 w-2 rounded-full',
                      ingestTone === 'rose'
                        ? 'bg-rose-500'
                        : ingestTone === 'amber'
                          ? 'bg-amber-500'
                          : 'bg-emerald-500',
                    )}
                    aria-hidden="true"
                  />
                ) : null}
              </div>
              <p className="mt-0.5 text-[22px] font-semibold leading-tight tabular-nums tracking-tight text-[color:var(--app-text)]">
                {hasMedia ? `${activeDrives.length} drives` : `${units.length} ${formatMeta.unitPlural.toLowerCase()}`}
              </p>
              <p className="mt-0.5 truncate text-[12px] tabular-nums text-[color:var(--app-muted)]">
                {hasMedia
                  ? problemDrives > 0
                    ? `${problemDrives} drive alert · ${roundedSanPct}% SAN`
                    : `${media.data?.summary?.rolls ?? 0} rolls · ${roundedSanPct > 0 ? `${roundedSanPct}% SAN` : 'SAN clear'}`
                  : 'Deliverables tracked'}
              </p>
            </div>
          </button>

          {/* Post Spend vs Budget (or Next Target when financial figures are hidden) */}
          {finSummary ? (
            <button
              type="button"
              onClick={() => onJump?.('post-finance')}
              className="flex cursor-pointer flex-col justify-center gap-1.5 px-4 py-4 text-left transition-colors duration-150 ease-out hover:bg-[color:var(--app-surface-hover)]/65"
            >
              <div className="flex items-center justify-between gap-2">
                <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-[color:var(--app-muted)]">
                  Post Spend
                </p>
                {budgetTotal ? (
                  <span className="text-[11px] font-medium tabular-nums text-[color:var(--app-muted)]">
                    {spendPct}%
                  </span>
                ) : null}
              </div>
              <div className="flex items-baseline gap-1.5 text-[20px] font-semibold leading-tight tabular-nums tracking-tight text-[color:var(--app-text)]">
                <CompactMoney amount={spendTotal} />
                {budgetTotal ? (
                  <span className="text-[13px] font-normal text-[color:var(--app-muted)]">
                    / <CompactMoney amount={budgetTotal} />
                  </span>
                ) : null}
              </div>
              {budgetTotal ? (
                <AnimatedProgressBar
                  percent={spendPct}
                  tone={spendPct > 100 ? 'rose' : spendPct >= 85 ? 'amber' : 'accent'}
                />
              ) : (
                <p className="text-[12px] text-[color:var(--app-muted)]">Set budget cap in Post Finance</p>
              )}
            </button>
          ) : (
            <div className="flex flex-col justify-center gap-1 px-4 py-4">
              <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-[color:var(--app-muted)]">
                Next Milestone
              </p>
              {nextUpcomingTarget ? (
                <>
                  <p className="truncate text-[17px] font-semibold tabular-nums text-[color:var(--app-text)]">
                    <TargetDateText date={nextUpcomingTarget.date} />
                  </p>
                  <p className="truncate text-[12px] text-[color:var(--app-muted)]">
                    {nextUpcomingTarget.label} · {nextUpcomingTarget.title}
                  </p>
                </>
              ) : (
                <>
                  <p className="text-[17px] font-semibold text-[color:var(--app-text)]">On track</p>
                  <p className="text-[12px] text-[color:var(--app-muted)]">No upcoming target dates set</p>
                </>
              )}
            </div>
          )}
        </div>
        <TaperedDivider />
      </section>

      {/* Zone 2 · 4-Department Health Matrix */}
      {hasPipeline ? (
        <section className="space-y-2.5">
          <div className="flex items-center justify-between px-1">
            <h2 className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[color:var(--app-muted)]">
              Department Health
            </h2>
            <div className="hidden items-center gap-3 text-[11px] text-[color:var(--app-muted)] sm:flex">
              <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-emerald-500" />Approved</span>
              <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-amber-400" />In review</span>
              <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-rose-500" />Changes</span>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4">
            {deptStats.map((dept, index) => (
              <button
                key={dept.key}
                type="button"
                onClick={() => onJump?.('post-pipeline', { stage: dept.key })}
                className="relative flex cursor-pointer flex-col gap-2 rounded-lg px-3.5 py-3 text-left transition-colors duration-150 ease-out hover:bg-[color:var(--app-surface-hover)]/75"
              >
                {index < deptStats.length - 1 ? (
                  <TaperedDivider orientation="vertical" className="pointer-events-none absolute inset-y-2 right-0 hidden lg:block" />
                ) : null}
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-[13.5px] font-semibold text-[color:var(--app-text)]">
                    {dept.isJargon ? <JargonTerm term="Color (DI)" /> : dept.label}
                  </span>
                  <span className="text-[12px] font-medium tabular-nums text-[color:var(--app-text-secondary)]">
                    {dept.approved}/{dept.total}
                  </span>
                </div>
                <SegmentedHealthBar
                  total={dept.total}
                  segments={[
                    { id: 'app', label: 'Approved', count: dept.approved, tone: 'approved' },
                    { id: 'rev', label: 'Review', count: dept.review, tone: 'review' },
                    { id: 'chg', label: 'Changes', count: dept.changes, tone: 'changes' },
                    { id: 'rem', label: 'Remaining', count: dept.remaining, tone: 'remaining' },
                  ]}
                />
                <p className="text-[11.5px] tabular-nums text-[color:var(--app-muted)]">
                  {dept.total === 0
                    ? 'No work scheduled'
                    : dept.review === 0 && dept.changes === 0
                      ? dept.approved === dept.total
                        ? 'All approved'
                        : `${dept.remaining} remaining`
                      : `${dept.review} review · ${dept.changes} changes`}
                </p>
              </button>
            ))}
          </div>
          <BoxlessDivider />
        </section>
      ) : null}

      {/* Inline Unassigned Work Notice */}
      {unplaced > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-3 border-l-2 border-amber-500/70 px-3.5 py-2">
          <div className="flex items-center gap-2 text-[13px] text-[color:var(--app-text-secondary)]">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-500" aria-hidden="true" />
            <span className="tabular-nums">
              {unplaced} {unplaced === 1 ? 'Edit & Finishing item' : 'Edit & Finishing items'} unassigned to {formatMeta.unitSingular.toLowerCase()}
            </span>
          </div>
          <button
            type="button"
            onClick={() => onJump?.('post-pipeline')}
            className="inline-flex cursor-pointer items-center gap-1 text-[12.5px] font-medium text-[color:var(--app-accent)] transition-colors hover:underline"
          >
            <span>Assign</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      ) : null}

      {/* Zone 3 · Per-Unit Visual Milestone Stepper Rails */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 px-1">
          <h2 className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[color:var(--app-muted)]">
            {formatMeta.unitPlural} Milestone Progress
          </h2>
          {copiedBanner ? (
            <span className="text-[11.5px] font-medium text-emerald-600 dark:text-emerald-400">
              Screener link copied
            </span>
          ) : null}
        </div>

        {units.length === 0 ? (
          <div className="space-y-3 text-center">
            <EmptyState
              icon="movie"
              title={`No ${formatMeta.unitPlural.toLowerCase()} yet`}
              description={`Add ${formatMeta.unitPlural.toLowerCase()} in the structure tab to track milestone lock gates.`}
            />
            {overview.me.areas.setup?.includes('manage') ? (
              <button type="button" className={FORM_BTN_PRIMARY} onClick={() => onNavigateView?.('units')}>
                Open {formatMeta.unitPlural}
              </button>
            ) : null}
          </div>
        ) : (
          <div className="divide-y divide-[color:var(--app-hairline)]">
            {pagination.pagedItems.map(unit => (
              <UnitMilestoneRail
                key={unit.id}
                unit={unit}
                signsAs={signsAs}
                onInspect={milestone => setInspect({ unit, milestone })}
                onJump={(path, query) => onJump?.(path, query)}
                onCopied={() => {
                  setCopiedBanner(true)
                  window.setTimeout(() => setCopiedBanner(false), 1800)
                }}
              />
            ))}
          </div>
        )}

        <pagination.PaginationFooter itemLabel={formatMeta.unitPlural.toLowerCase()} />
      </section>

      {inspect ? (
        <MilestoneDrawer
          projectId={projectId}
          signsAs={signsAs}
          unit={inspect.unit}
          milestone={inspect.milestone}
          onClose={() => setInspect(null)}
        />
      ) : null}
    </div>
  )
}

function UnitMilestoneRail({
  unit,
  signsAs,
  onInspect,
  onJump,
  onCopied,
}: {
  unit: UnitProgress
  signsAs: SignsAs
  onInspect: (milestone: Milestone) => void
  onJump: (moduleId: PostModuleId, query?: Record<string, string>) => void
  onCopied: () => void
}) {
  const { reducedMotion } = useTheme()
  const signedCount = unit.milestones.filter(m => m.status === 'signed').length

  const pillBtn = (
    done: number,
    total: number,
    label: string,
    target: PostModuleId,
    query: Record<string, string>,
    tooltip: string,
  ) => {
    const complete = total > 0 && done >= total
    const hasOpen = total > 0 && done < total
    return (
      <AppTooltip content={tooltip}>
        <button
          type="button"
          onClick={() => onJump(target, query)}
          className={cn(
            'inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11.5px] font-medium tabular-nums transition-all duration-150 ease-out',
            !reducedMotion && 'active:scale-[0.98]',
            complete
              ? 'border-emerald-500/25 bg-emerald-500/8 text-emerald-700 hover:bg-emerald-500/14 dark:text-emerald-300'
              : hasOpen
                ? 'border-amber-500/30 bg-amber-500/8 text-amber-800 hover:bg-amber-500/15 dark:text-amber-200'
                : 'border-[color:var(--app-border)] bg-transparent text-[color:var(--app-muted)] hover:border-[color:var(--app-border-strong)] hover:text-[color:var(--app-text)]',
          )}
        >
          <span>{label}</span>
          <span className="font-semibold">
            {done}/{total}
          </span>
        </button>
      </AppTooltip>
    )
  }

  return (
    <article className="space-y-4 py-5 first:pt-2">
      {/* Unit Title + Overall Gate Indicator */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-1">
        <div className="flex items-center gap-2.5">
          <h3 className="text-[15.5px] font-semibold tracking-tight text-[color:var(--app-text)]">
            {unit.label}
          </h3>
          <span className="inline-flex items-center rounded-full border border-[color:var(--app-border)] bg-[color:var(--app-surface-muted)] px-2 py-0.5 text-[11px] font-medium tabular-nums text-[color:var(--app-text-secondary)]">
            {signedCount}/3 signed
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {pillBtn(
            unit.pipeline.done,
            unit.pipeline.total,
            'Edit & Finishing',
            'post-pipeline',
            { unitId: unit.id },
            'Open filtered Edit & Finishing tasks',
          )}
          {pillBtn(
            unit.deliverables.done,
            unit.deliverables.total,
            'QC Passed',
            'post-delivery',
            { unitId: unit.id },
            'Open Delivery & QC checklist',
          )}
          {pillBtn(
            unit.clearances.done,
            unit.clearances.total,
            'Clearances',
            'post-legal',
            { unitId: unit.id },
            'Open Rights & Music clearances',
          )}
        </div>
      </div>

      {/* 3-Node Connected Horizontal Milestone Rail */}
      <div className="grid grid-cols-1 gap-5 px-1 md:grid-cols-3 md:gap-0">
        {unit.milestones.map((ms, index) => {
          const actionable = awaitsSignature(ms, signsAs)
          const signed = ms.status === 'signed'
          const declined = ms.status === 'declined'
          const staleAfterSign = ms.decision && !ms.decision.current
          const statusText = signed
            ? 'Signed off'
            : actionable
              ? 'Ready to sign'
              : declined
                ? 'Declined'
                : staleAfterSign
                  ? 'Needs re-sign'
                  : ms.blockers[0] ?? 'Waiting on prerequisites'

          return (
            <div key={ms.milestone} className="group flex flex-col">
              {/* Row 1 (Above the rail): Title + Review pill */}
              <div className="flex min-h-[26px] items-center justify-between gap-2 md:pr-4">
                <button
                  type="button"
                  onClick={() => onInspect(ms)}
                  className="cursor-pointer truncate text-left text-[13.5px] font-semibold text-[color:var(--app-text)] hover:underline"
                >
                  {ms.milestone === 'picture_lock' ? (
                    <JargonTerm term="Picture Lock" label={ms.title} />
                  ) : ms.title}
                </button>
                {actionable ? (
                  <button
                    type="button"
                    onClick={() => onInspect(ms)}
                    className={cn(
                      'inline-flex h-6 shrink-0 cursor-pointer items-center gap-1 rounded-full bg-zinc-900 px-2.5 text-[11px] font-semibold text-white transition-all duration-150 ease-out hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-white',
                      !reducedMotion && 'active:scale-[0.98]',
                    )}
                  >
                    Review
                  </button>
                ) : null}
              </div>

              {/* Row 2 (The Rail): 24px circular node + strictly Node-to-Node connector line */}
              <div className="flex items-center py-2">
                <button
                  type="button"
                  onClick={() => onInspect(ms)}
                  aria-label={`Inspect ${ms.title} for ${unit.label}`}
                  className={cn(
                    'flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-full transition-transform duration-150',
                    !reducedMotion && 'group-hover:scale-105',
                    signed
                      ? 'bg-emerald-500 text-white'
                      : actionable
                        ? 'border-2 border-zinc-900 bg-transparent text-zinc-900 dark:border-zinc-100 dark:text-zinc-100'
                        : declined || staleAfterSign
                          ? 'border border-amber-500/50 bg-amber-500/15 text-amber-600 dark:text-amber-300'
                          : 'border border-[color:var(--app-border-strong)] bg-transparent text-[color:var(--app-muted)]',
                  )}
                >
                  {signed ? (
                    <Check className="h-3.5 w-3.5" strokeWidth={2.4} aria-hidden="true" />
                  ) : actionable ? (
                    <span className="h-2 w-2 rounded-full bg-zinc-900 dark:bg-zinc-100" />
                  ) : declined || staleAfterSign ? (
                    <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <span className="text-[10px] font-semibold tabular-nums">{index + 1}</span>
                  )}
                </button>
                {index < unit.milestones.length - 1 ? (
                  <div
                    aria-hidden="true"
                    className={cn(
                      'mx-2 hidden h-[2px] flex-1 rounded-full transition-colors duration-300 ease-out md:block',
                      signed ? 'bg-emerald-500' : 'bg-[color:var(--app-border)]',
                    )}
                  />
                ) : null}
              </div>

              {/* Row 3 (Below the rail): Status + Target date */}
              <div className="space-y-0.5 md:pr-4">
                <p
                  title={statusText}
                  className={cn(
                    'truncate text-[12px]',
                    signed
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : actionable
                        ? 'font-medium text-[color:var(--app-text)]'
                        : declined || staleAfterSign
                          ? 'text-amber-600 dark:text-amber-300'
                          : 'text-[color:var(--app-muted)]',
                  )}
                >
                  {statusText}
                </p>
                <div className="text-[11.5px] text-[color:var(--app-muted)]">
                  <TargetDateText date={ms.targetDate} done={signed} emptyLabel="No target" />
                </div>
              </div>
            </div>
          )
        })}
      </div>

      {/* Screener Play Chips */}
      {unit.screeners.length > 0 ? (
        <div className="flex flex-wrap items-center gap-2 px-1 pt-1">
          <span className="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-[color:var(--app-muted)]">
            Latest cuts
          </span>
          {unit.screeners.map(screener => (
            <ScreenerChip
              key={`${screener.code}-${screener.version}`}
              code={screener.code}
              version={screener.version}
              at={screener.at}
              link={screener.link}
              approved={screener.approved}
              onCopied={onCopied}
            />
          ))}
        </div>
      ) : null}
    </article>
  )
}

function MilestoneDrawer({
  projectId,
  signsAs,
  unit,
  milestone,
  onClose,
}: {
  projectId: string
  signsAs: SignsAs
  unit: UnitProgress
  milestone: Milestone
  onClose: () => void
}) {
  const { run, busy } = usePostAction(projectId)
  const [openedState] = useState(milestone.state)
  const [note, setNote] = useState('')
  const [declining, setDeclining] = useState(false)
  const canSign = awaitsSignature(milestone, signsAs)

  const submitDecision = (decision: 'approved' | 'declined') => {
    run(
      () => postDeliveryService.sign(projectId, unit.id, { milestone: milestone.milestone, state: openedState }, decision, note),
      decision === 'approved' ? `${milestone.title} signed off.` : `${milestone.title} sent back.`,
      onClose,
    )
  }

  return (
    <AppDrawer
      open
      onClose={onClose}
      kicker={unit.label}
      title={milestone.title}
      subtitle={milestone.targetDate ? `Target ${formatTargetDate(milestone.targetDate)}` : 'No target date set'}
      headerMeta={
        <>
          <StatusBadge
            variant={
              milestone.status === 'signed'
                ? 'approved'
                : milestone.status === 'ready'
                  ? 'requested'
                  : milestone.status === 'declined'
                    ? 'rejected'
                    : 'idle'
            }
            label={milestone.status.replace('_', ' ')}
          />
          {milestone.network ? (
            <StatusBadge
              variant={milestone.network.decision === 'approved' && milestone.network.current ? 'approved' : 'warning'}
              label={`Network: ${milestone.network.decision}`}
            />
          ) : null}
        </>
      }
      footer={
        openedState === milestone.state && canSign ? (
          !declining ? (
            <>
              <button
                type="button"
                className={FORM_BTN_SECONDARY}
                disabled={busy}
                onClick={() => setDeclining(true)}
              >
                Request changes
              </button>
              <button
                type="button"
                className={FORM_BTN_PRIMARY}
                disabled={busy}
                onClick={() => submitDecision('approved')}
              >
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                {busy ? 'Signing...' : 'Sign off'}
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                className={FORM_BTN_SECONDARY}
                disabled={busy}
                onClick={() => setDeclining(false)}
              >
                Back
              </button>
              <button
                type="button"
                className={FORM_BTN_PRIMARY}
                disabled={busy || !note.trim()}
                onClick={() => submitDecision('declined')}
              >
                {busy ? 'Saving...' : 'Send changes note'}
              </button>
            </>
          )
        ) : undefined
      }
    >
      <div className="space-y-6">
        {milestone.blockers.length > 0 ? (
          <section className="space-y-2">
            <SectionLabel>Open blockers</SectionLabel>
            <ul className="space-y-1.5 text-[13px] text-[color:var(--app-text-secondary)]">
              {milestone.blockers.map((blocker, idx) => (
                <li key={idx} className="flex items-start gap-2">
                  <FileWarning className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-500" aria-hidden="true" />
                  <span>{blocker}</span>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {openedState !== milestone.state && !busy ? (
          <ChangedMeanwhile onDone={onClose} />
        ) : canSign ? (
          <section className="space-y-3 border-t border-[color:var(--app-hairline)] pt-4">
            <SectionLabel>{signsAs === 'network' ? 'Network sign-off' : 'Executive sign-off'}</SectionLabel>
            <FormField label={declining ? 'What needs to change?' : 'Sign-off note'} required={declining} hint={declining ? undefined : 'Optional'}>
              <textarea
                aria-label={declining ? 'What needs to change?' : 'Sign-off note'}
                maxLength={4000}
                className={FORM_TEXTAREA_CLASS}
                value={note}
                onChange={e => setNote(e.target.value)}
              />
            </FormField>
          </section>
        ) : null}

        {(milestone.decision || milestone.network) ? (
          <section className="space-y-2 border-t border-[color:var(--app-hairline)] pt-4">
            <SectionLabel>Sign-off record</SectionLabel>
            <ol className="space-y-3">
              {milestone.decision ? (
                <LogLine
                  title={<><span>{milestone.decision.decision === 'approved' ? 'Signed off' : 'Declined'} by {milestone.decision.by}</span>{!milestone.decision.current ? <QuietChip label="Superseded" /> : null}</>}
                  note={`${milestone.decision.role} · ${formatTargetDate(milestone.decision.at)}`}
                >
                  {milestone.decision.note ? <p className="text-[13px] text-[color:var(--app-text-secondary)]">{milestone.decision.note}</p> : null}
                </LogLine>
              ) : null}
              {milestone.network ? (
                <LogLine
                  title={<><span>Network {milestone.network.decision} by {milestone.network.by}</span>{!milestone.network.current ? <QuietChip label="Superseded" /> : null}</>}
                  note={`${milestone.network.role} · ${formatTargetDate(milestone.network.at)}`}
                >
                  {milestone.network.note ? <p className="text-[13px] text-[color:var(--app-text-secondary)]">{milestone.network.note}</p> : null}
                </LogLine>
              ) : null}
            </ol>
          </section>
        ) : null}
      </div>
    </AppDrawer>
  )
}

/** Shared live count for Needs Action tab badge (reads already-prefetched Post queries). */
// eslint-disable-next-line react-refresh/only-export-components
export function useNeedsActionCount(projectId: string, overview: PostOverview, enabled: boolean): number {
  const progress = useQuery({ ...postQueries.progress(projectId), enabled })
  const deliverables = useQuery({ ...postQueries.deliverables(projectId), enabled: enabled && Boolean(overview.me.areas.deliverables) })
  const issues = useQuery({ ...postQueries.deliverableIssues(projectId), enabled: enabled && Boolean(overview.me.areas.deliverables) })
  const clearances = useQuery({ ...postQueries.clearances(projectId), enabled: enabled && Boolean(overview.me.areas.legal) })
  const pipeline = useQuery({ ...postQueries.pipeline(projectId), enabled: enabled && Boolean(overview.me.areas.pipeline) })
  const finance = useQuery({ ...postQueries.finance(projectId), enabled: enabled && Boolean(overview.me.areas.finance) })
  const claims = useQuery({ ...postQueries.claims(projectId, 'open'), enabled: enabled && Boolean(overview.me.areas.overheads) })

  return useMemo(() => {
    if (!enabled) return 0
    let count = 0
    if (progress.data) {
      for (const u of progress.data.units) {
        for (const m of u.milestones) {
          if (awaitsSignature(m, progress.data.signsAs)) count += 1
        }
      }
    }
    if (finance.data) {
      count += finance.data.orders.filter(o => o.waitsForYou).length
      count += finance.data.invoices.filter(i => i.waitsForYou).length
    }
    if (claims.data?.claims) {
      count += claims.data.claims.filter(c => c.waitsForYou).length
    }
    if (issues.data?.issues) {
      count += issues.data.issues.filter(i => !i.closed && i.severity !== 'minor').length
    }
    if (deliverables.data) {
      count += deliverables.data.deliverables.filter(
        d => (d.status === 'in_qc' && d.canJudge) || (d.status === 'changes' && d.canUpload),
      ).length
    }
    if (clearances.data) {
      count += clearances.data.clearances.filter(c => c.expired || c.status === 'rejected' || c.canJudge).length
    }
    if (pipeline.data) {
      count += pipeline.data.tasks.filter(
        t => (t.status === 'in_review' && t.canManage) || (t.status === 'changes_requested' && t.canWork),
      ).length
    }
    return count
  }, [claims.data, clearances.data, deliverables.data, enabled, finance.data, issues.data, pipeline.data, progress.data])
}

