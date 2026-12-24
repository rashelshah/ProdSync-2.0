import { useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  Layers,
  ListPlus,
  Loader2,
  PackageCheck,
  Plus,
  ShieldCheck,
} from 'lucide-react'
import { useSearchParams } from 'react-router-dom'
import { AppDrawer, ConfirmAppModal, FormField } from '@/components/shared/AppModal'
import { AppSelect } from '@/components/shared/AppSelect'
import { AppTooltip } from '@/components/shared/AppTooltip'
import { ModuleTabs } from '@/components/shared/ModuleTabs'
import { StatusBadge } from '@/components/shared/StatusBadge'
import { TaperedDivider } from '@/components/shared/TaperedDivider'
import { FORM_BTN_PRIMARY, FORM_BTN_SECONDARY, FORM_INPUT_CLASS, FORM_TEXTAREA_CLASS } from '@/components/shared/formClasses'
import { EmptyState, ErrorState, LoadingState } from '@/components/system/SystemStates'
import { resolveErrorMessage, showError, showSuccess } from '@/lib/toast'
import { changedFields } from '@/modules/post/format'
import { postQueries } from '@/modules/post/queries'
import { usePostAction } from '@/modules/post/usePostAction'
import {
  FilterPill,
  JargonTerm,
  QuietChip,
  RelativeTimestamp,
  StudioTable,
  TabPanelFade,
  TargetDateText,
  VersionPill,
} from '@/modules/post/components/StudioPrimitives'
import { autoFormatTimecode, useTablePagination } from '@/modules/post/studioHelpers'
import { Tag } from '@/modules/post/components/Tag'
import { ActionButtons, DecisionForm, Facts, FileLocation, FormModal, LogLine, SearchInput, SectionLabel, SMALL_BUTTON, VersionForm, WaitingDrawer } from '@/modules/post/components/parts'
import type { PostOverview } from '@/services/post.service'
import {
  postDeliveryService,
  type CrossDeliverableQcIssue,
  type Deliverable,
  type DeliverableAction,
  type DeliverableFields,
  type DeliverableList,
  type DeliverableStatus,
  type QcIssue,
  type QcIssueCategory,
  type Severity,
} from '@/services/postDelivery.service'
import { cn } from '@/utils'
import { getPostFormatMeta, type ProductionFormat } from '@/utils/postFormats'

type DeliverySection = 'deliverables' | 'issues' | 'readiness'

const STATUS_BADGE: Record<DeliverableStatus, { label: string; variant: 'idle' | 'pending' | 'requested' | 'rejected' | 'approved' }> = {
  waiting: { label: 'Waiting', variant: 'idle' },
  uploaded: { label: 'Uploaded', variant: 'pending' },
  in_qc: { label: 'In QC', variant: 'requested' },
  changes: { label: 'Changes', variant: 'rejected' },
  passed: { label: 'Passed QC', variant: 'approved' },
}

const SEVERITY_BADGE: Record<Severity, { label: string; variant: 'critical' | 'warning' | 'idle' }> = {
  critical: { label: 'Critical', variant: 'critical' },
  major: { label: 'Major', variant: 'warning' },
  minor: { label: 'Minor', variant: 'idle' },
}

const ISSUE_CATEGORIES: QcIssueCategory[] = ['Video', 'Audio', 'Subtitles', 'Sync', 'S&P', 'Other']
const EVENTS = { version: 'uploaded', submitted: 'sent to QC', passed: 'passed QC', rejected: 'rejected by QC', reopened: 'reopened' } as const

function specTagsOf(spec: string): string[] {
  return spec
    .split(/[·,|/]+/)
    .map(part => part.trim())
    .filter(Boolean)
}

export function DeliveryTab({
  projectId,
  me,
  productionFormat = 'ott_series',
}: {
  projectId: string
  me: PostOverview['me']
  productionFormat?: ProductionFormat
}) {
  const [searchParams, setSearchParams] = useSearchParams()
  const isVendor = me.tier === 'vendor'
  const rawSection = searchParams.get('section')
  const section: DeliverySection =
    rawSection === 'issues'
      ? 'issues'
      : !isVendor && rawSection === 'readiness'
        ? 'readiness'
        : 'deliverables'

  const setSection = (next: DeliverySection) => {
    setSearchParams(prev => {
      const copy = new URLSearchParams(prev)
      copy.set('section', next)
      return copy
    })
  }

  const listQ = useQuery(postQueries.deliverables(projectId))
  const issuesQ = useQuery(postQueries.deliverableIssues(projectId))

  const openIssueCount = (issuesQ.data?.issues ?? []).filter(i => !i.closed).length

  if (listQ.isLoading) return <LoadingState message="Loading Delivery & QC..." />
  if (!listQ.data) return <ErrorState message={resolveErrorMessage(listQ.error)} retry={() => void listQ.refetch()} />

  return (
    <div className="space-y-6">
      <ModuleTabs
        idPrefix="post-delivery-sub"
        ariaLabel="Delivery and QC sections"
        activeTab={section}
        onChange={next => setSection(next as DeliverySection)}
        tabs={[
          {
            id: 'deliverables',
            label: 'Deliverables',
            icon: PackageCheck,
            badge: listQ.data.deliverables.length || undefined,
            tooltip: 'Technical masters, stems, subtitles, and S&P submissions.',
          },
          {
            id: 'issues',
            label: 'QC Issues',
            icon: AlertCircle,
            badge: openIssueCount || undefined,
            tooltip: 'Logged timecode issues across all deliverables sorted by severity.',
          },
          ...(!isVendor
            ? [{
                id: 'readiness',
                label: 'Sign-Off Readiness',
                icon: ShieldCheck,
                tooltip: 'Verification matrix across all milestone lock gates.',
              }]
            : []),
        ]}
      />

      <TabPanelFade tabKey={section}>
        {section === 'deliverables' ? (
          <DeliverablesSection
            projectId={projectId}
            me={me}
            data={listQ.data}
            productionFormat={productionFormat}
          />
        ) : section === 'issues' ? (
          <QcIssuesSection
            projectId={projectId}
            list={listQ.data}
            isVendor={isVendor}
          />
        ) : (
          <ReadinessSection
            projectId={projectId}
            productionFormat={productionFormat}
          />
        )}
      </TabPanelFade>
    </div>
  )
}

function DeliverablesSection({
  projectId,
  me,
  data,
  productionFormat,
}: {
  projectId: string
  me: PostOverview['me']
  data: DeliverableList
  productionFormat: ProductionFormat
}) {
  const [searchParams] = useSearchParams()
  const { run, busy } = usePostAction(projectId)
  const [unitId, setUnitId] = useState(searchParams.get('unitId') ?? '')
  const [statusFilter, setStatusFilter] = useState('')
  const [search, setSearch] = useState('')
  const [groupByUnit, setGroupByUnit] = useState(false)
  const [openId, setOpenId] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [seeding, setSeeding] = useState(false)
  const [seedUnitId, setSeedUnitId] = useState(data.units[0]?.id ?? '')

  const isVendor = me.tier === 'vendor'
  const canSeed = Boolean((me.isOwner || me.tier === 'admin' || me.role === 'executive_producer') && data.units.length > 0)
  const canManage = Boolean(data.kinds?.length)
  const formatMeta = getPostFormatMeta(productionFormat)

  const filtered = useMemo(
    () =>
      data.deliverables.filter(d => {
        if (unitId && d.unitId !== unitId) return false
        if (statusFilter && d.status !== statusFilter) return false
        if (search) {
          const term = search.toLowerCase()
          return [d.name, d.spec, d.kindTitle, d.unitLabel ?? ''].some(v => v.toLowerCase().includes(term))
        }
        return true
      }),
    [data.deliverables, search, statusFilter, unitId],
  )

  const pagination = useTablePagination(filtered, `post:delivery:list:${projectId}`, `${unitId}:${statusFilter}:${search}`)
  const grouped = groupByUnit
    ? Object.entries(
        pagination.pagedItems.reduce<Record<string, Deliverable[]>>((acc, d) => {
          const key = d.unitLabel ?? formatMeta.unitSingular
          acc[key] = [...(acc[key] ?? []), d]
          return acc
        }, {}),
      )
    : [['', pagination.pagedItems] as const]

  return (
    <section className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <SearchInput label="Search deliverables or specs..." onSearch={setSearch} />
          {data.units.length > 1 ? (
            <div className="w-44">
              <AppSelect
                ariaLabel="Unit"
                value={unitId}
                options={[{ value: '', label: `All ${formatMeta.unitPlural.toLowerCase()}` }, ...data.units.map(u => ({ value: u.id, label: u.label }))]}
                onChange={setUnitId}
              />
            </div>
          ) : null}
          <div className="w-40">
            <AppSelect
              ariaLabel="Status"
              value={statusFilter}
              options={[
                { value: '', label: 'All statuses' },
                ...(Object.keys(STATUS_BADGE) as DeliverableStatus[]).map(k => ({ value: k, label: STATUS_BADGE[k].label })),
              ]}
              onChange={setStatusFilter}
            />
          </div>
          <FilterPill
            active={groupByUnit}
            label={groupByUnit ? `Grouped by ${formatMeta.unitSingular.toLowerCase()}` : 'Flat list'}
            onClick={() => setGroupByUnit(v => !v)}
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canSeed ? (
            <AppTooltip content={`Seed standard ${formatMeta.label} delivery checklist`}>
              <button type="button" className={SMALL_BUTTON} disabled={busy} onClick={() => setSeeding(true)}>
                <ListPlus className="h-3.5 w-3.5" aria-hidden="true" />
                Seed Checklist
              </button>
            </AppTooltip>
          ) : null}
          {canManage ? (
            <button
              type="button"
              className={`${FORM_BTN_PRIMARY} cursor-pointer transition-all duration-150 ease-out active:scale-[0.98]`}
              onClick={() => setAdding(true)}
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              Add Deliverable
            </button>
          ) : null}
        </div>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          icon="inventory_2"
          title={data.deliverables.length > 0 ? 'Nothing matches filters' : 'No deliverables added yet'}
          description={isVendor ? 'Deliverables assigned to your studio appear here.' : 'Add deliverables manually or seed the format checklist.'}
        />
      ) : (
        <div className="space-y-4">
          {grouped.map(([groupName, rows]) => (
            <div key={groupName || 'all'} className="space-y-1.5">
              {groupName ? (
                <div className="flex items-center gap-2 px-1 pt-2">
                  <Layers className="h-3.5 w-3.5 text-[color:var(--app-muted)]" />
                  <h3 className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[color:var(--app-muted)]">
                    {groupName} · {rows.length}
                  </h3>
                </div>
              ) : null}
              <StudioTable
                data={rows}
                getKey={d => d.id}
                minWidthClass="min-w-[820px]"
                onRowClick={d => setOpenId(d.id)}
                columns={[
                  {
                    key: 'name',
                    label: 'Deliverable & Specs',
                    className: 'w-[34%]',
                    render: d => {
                      const tags = specTagsOf(d.spec)
                      const isMe = d.kind === 'music_effects' || d.name.toLowerCase().includes('m&e')
                      return (
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-semibold text-[color:var(--app-text)]">
                              {isMe ? <JargonTerm term="M&E Track" label={d.name} /> : d.name}
                            </span>
                            <Tag kind={d.kind} label={d.kindTitle} />
                          </div>
                          {tags.length > 0 ? (
                            <div className="flex flex-wrap items-center gap-1">
                              {tags.map((t, i) => (
                                <span
                                  key={i}
                                  className="inline-flex items-center rounded bg-[color:var(--app-surface-muted)] px-1.5 py-0.5 font-mono text-[10.5px] text-[color:var(--app-text-secondary)]"
                                >
                                  {t.toUpperCase().includes('LKFS') ? <JargonTerm term="LKFS" label={t} /> : t}
                                </span>
                              ))}
                            </div>
                          ) : null}
                        </div>
                      )
                    },
                  },
                  {
                    key: 'unit',
                    label: formatMeta.unitSingular,
                    render: d => d.unitLabel ?? <QuietChip label="Unlinked" />,
                  },
                  ...(!isVendor
                    ? [{
                        key: 'vendor',
                        label: 'Vendor',
                        render: (d: Deliverable) => d.vendorName ? <span>{d.vendorName}</span> : <QuietChip label="In-house" />,
                      }]
                    : []),
                  {
                    key: 'status',
                    label: 'Status',
                    render: d => (
                      <div className="flex items-center gap-1.5">
                        <StatusBadge {...STATUS_BADGE[d.status]} />
                        {d.version > 0 ? <VersionPill version={d.version} /> : null}
                      </div>
                    ),
                  },
                  {
                    key: 'qc',
                    label: 'Open QC',
                    render: d => {
                      const { critical, major, minor } = d.openIssues
                      if (critical + major + minor === 0) return <QuietChip label="Clean" />
                      return (
                        <div className="flex flex-wrap items-center gap-1 tabular-nums text-[11px] font-semibold">
                          {critical > 0 ? <span className="rounded-full bg-rose-500/12 px-2 py-0.5 text-rose-600 dark:text-rose-300">{critical} Crit</span> : null}
                          {major > 0 ? <span className="rounded-full bg-amber-500/12 px-2 py-0.5 text-amber-700 dark:text-amber-300">{major} Maj</span> : null}
                          {minor > 0 ? <span className="rounded-full bg-[color:var(--app-surface-muted)] px-2 py-0.5 text-[color:var(--app-muted)]">{minor} Min</span> : null}
                        </div>
                      )
                    },
                  },
                  {
                    key: 'due',
                    label: 'Target',
                    align: 'right',
                    render: d => <TargetDateText date={d.dueDate} done={d.status === 'passed'} emptyLabel="No target" />,
                  },
                ]}
              />
            </div>
          ))}
          <pagination.PaginationFooter itemLabel="deliverables" />
        </div>
      )}

      {openId ? (
        <DeliverableDrawer
          key={openId}
          projectId={projectId}
          deliverableId={openId}
          options={data}
          isVendor={isVendor}
          onClose={() => setOpenId(null)}
        />
      ) : null}

      {adding && canManage ? (
        <AddDeliverablesModal projectId={projectId} options={data} formatMeta={formatMeta} onClose={() => setAdding(false)} />
      ) : null}

      {seeding ? (
        <FormModal
          title={`Seed ${formatMeta.label} Checklist`}
          subtitle="Adds standard missing deliverables without duplicating existing ones."
          submitLabel="Seed Checklist"
          busy={busy}
          onClose={() => setSeeding(false)}
          onSubmit={() =>
            seedUnitId &&
            run(
              async () => {
                const res = await postDeliveryService.seedPreset(projectId, seedUnitId)
                return res
              },
              'Format deliverables seeded.',
              () => setSeeding(false),
            )
          }
        >
          <FormField label={formatMeta.unitSingular} required className="sm:col-span-2">
            <AppSelect
              ariaLabel={formatMeta.unitSingular}
              value={seedUnitId}
              options={data.units.map(u => ({ value: u.id, label: u.label }))}
              onChange={setSeedUnitId}
            />
          </FormField>
        </FormModal>
      ) : null}
    </section>
  )
}

function QcIssuesSection({ projectId, list, isVendor }: { projectId: string; list: DeliverableList; isVendor: boolean }) {
  const issuesQ = useQuery(postQueries.deliverableIssues(projectId))
  const queryClient = useQueryClient()
  const [filterStatus, setFilterStatus] = useState<'open' | 'closed' | 'all'>('open')
  const [categoryFilter, setCategoryFilter] = useState<string>('')
  const [issueSearch, setIssueSearch] = useState('')
  const [openDeliverableId, setOpenDeliverableId] = useState<string | null>(null)
  const [closingId, setClosingId] = useState<string | null>(null)

  const all = useMemo(() => issuesQ.data?.issues ?? [], [issuesQ.data?.issues])
  const filtered = useMemo(
    () =>
      all.filter(issue => {
        if (filterStatus === 'open' && issue.closed) return false
        if (filterStatus === 'closed' && !issue.closed) return false
        if (categoryFilter && issue.category !== categoryFilter) return false
        if (issueSearch) {
          const term = issueSearch.toLowerCase()
          return [issue.deliverableName, issue.timecode, issue.note, issue.loggedBy, issue.unitLabel ?? ''].some(v =>
            v.toLowerCase().includes(term),
          )
        }
        return true
      }),
    [all, categoryFilter, filterStatus, issueSearch],
  )
  const pagination = useTablePagination(filtered, `post:delivery:issues:${projectId}`, `${filterStatus}:${categoryFilter}:${issueSearch}`)

  const quickCloseOptimistic = async (issue: CrossDeliverableQcIssue) => {
    const queryKey = postQueries.deliverableIssues(projectId).queryKey
    const prev = queryClient.getQueryData(queryKey)
    setClosingId(issue.id)
    queryClient.setQueryData(queryKey, (curr: typeof issuesQ.data) =>
      curr
        ? {
            ...curr,
            issues: curr.issues.map(row =>
              row.id === issue.id
                ? { ...row, closed: { by: 'You', at: new Date().toISOString(), version: row.deliverableVersion, note: 'Resolved from QC Issues queue' } }
                : row,
            ),
          }
        : curr,
    )
    try {
      await postDeliveryService.closeIssue(projectId, issue.deliverableId, issue.id, 'Resolved')
      showSuccess(`Issue at ${issue.timecode} resolved.`)
      void queryClient.invalidateQueries({ queryKey: ['post', projectId] })
    } catch (err) {
      queryClient.setQueryData(queryKey, prev)
      showError(resolveErrorMessage(err, 'Could not close QC issue.'))
    } finally {
      setClosingId(null)
    }
  }

  if (issuesQ.isLoading) return <LoadingState message="Loading QC issues..." />
  if (!issuesQ.data) return <ErrorState message={resolveErrorMessage(issuesQ.error)} retry={() => void issuesQ.refetch()} />

  const severities: Array<{ key: Severity; label: string; border: string }> = [
    { key: 'critical', label: 'Critical Blockers', border: 'border-rose-500/75' },
    { key: 'major', label: 'Major Issues', border: 'border-amber-500/75' },
    { key: 'minor', label: 'Minor Notes', border: 'border-[color:var(--app-border-strong)]' },
  ]

  return (
    <section className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <FilterPill active={filterStatus === 'open'} label="Open" count={all.filter(i => !i.closed).length} onClick={() => setFilterStatus('open')} />
          <FilterPill active={filterStatus === 'closed'} label="Resolved" count={all.filter(i => Boolean(i.closed)).length} onClick={() => setFilterStatus('closed')} />
          <FilterPill active={filterStatus === 'all'} label="All" count={all.length} onClick={() => setFilterStatus('all')} />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <SearchInput label="Search deliverable, timecode, note, reporter..." onSearch={setIssueSearch} className="sm:w-72" />
          <div className="w-40">
            <AppSelect
              ariaLabel="Category"
              value={categoryFilter}
              options={[{ value: '', label: 'All categories' }, ...ISSUE_CATEGORIES.map(c => ({ value: c, label: c }))]}
              onChange={setCategoryFilter}
            />
          </div>
        </div>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          icon="verified"
          title={filterStatus === 'open' ? 'No open QC issues' : 'No QC issues match'}
          description="Open deliverables in QC to log timecode notes and technical errors."
        />
      ) : (
        <div className="space-y-6">
          {severities.map(sev => {
            const rows = pagination.pagedItems.filter(i => i.severity === sev.key)
            if (rows.length === 0) return null
            return (
              <div key={sev.key} className={cn('space-y-2 border-l-2 pl-3', sev.border)}>
                <h3 className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[color:var(--app-muted)]">
                  {sev.label} · {rows.length}
                </h3>
                <TaperedDivider />
                <div className="divide-y divide-[color:var(--app-hairline)]">
                  {rows.map(issue => (
                    <div
                      key={issue.id}
                      onClick={() => setOpenDeliverableId(issue.deliverableId)}
                      className="flex cursor-pointer flex-wrap items-start justify-between gap-3 rounded-lg px-2 py-3 transition-colors duration-150 hover:bg-[color:var(--app-surface-hover)]/75"
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="rounded bg-[color:var(--app-surface-recessed)] px-1.5 py-0.5 font-mono text-[12px] font-semibold tabular-nums text-[color:var(--app-text)]">
                            {issue.timecode}
                          </span>
                          <StatusBadge {...(issue.closed ? { variant: 'completed', label: 'Resolved' } : SEVERITY_BADGE[issue.severity])} />
                          {issue.category ? <StatusBadge variant="idle" label={issue.category} /> : null}
                          <span className="text-[12.5px] font-medium text-[color:var(--app-text)]">
                            {issue.deliverableName}
                          </span>
                          {issue.unitLabel ? <span className="text-[12px] text-[color:var(--app-muted)]">· {issue.unitLabel}</span> : null}
                        </div>
                        <p className={cn('text-[13px] text-[color:var(--app-text-secondary)]', issue.closed && 'line-through opacity-75')}>
                          {issue.note}
                        </p>
                        <p className="text-[11.5px] text-[color:var(--app-muted)]">
                          v{issue.version} · {issue.loggedBy} · <RelativeTimestamp value={issue.createdAt} />
                          {issue.closed ? ` · Resolved by ${issue.closed.by}` : ''}
                        </p>
                      </div>
                      {!issue.closed && issue.canJudge ? (
                        <button
                          type="button"
                          disabled={closingId === issue.id}
                          onClick={e => {
                            e.stopPropagation()
                            void quickCloseOptimistic(issue)
                          }}
                          className={SMALL_BUTTON}
                        >
                          {closingId === issue.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5 text-emerald-500" />}
                          Resolve
                        </button>
                      ) : null}
                    </div>
                  ))}
                </div>
              </div>
            )
          })}
          <pagination.PaginationFooter itemLabel="QC issues" />
        </div>
      )}

      {openDeliverableId ? (
        <DeliverableDrawer
          key={openDeliverableId}
          projectId={projectId}
          deliverableId={openDeliverableId}
          options={list}
          isVendor={isVendor}
          onClose={() => setOpenDeliverableId(null)}
        />
      ) : null}
    </section>
  )
}

function ReadinessSection({ projectId, productionFormat }: { projectId: string; productionFormat: ProductionFormat }) {
  const progressQ = useQuery(postQueries.progress(projectId))
  const formatMeta = getPostFormatMeta(productionFormat)
  const units = progressQ.data?.units ?? []
  const pagination = useTablePagination(units, `post:delivery:readiness:${projectId}`)

  if (progressQ.isLoading) return <LoadingState message="Loading readiness matrix..." />
  if (!progressQ.data) return <ErrorState message={resolveErrorMessage(progressQ.error)} retry={() => void progressQ.refetch()} />

  const gateCell = (ms: { status: string; blockers: string[]; targetDate: string | null } | undefined) => {
    if (!ms) return <QuietChip label="N/A" />
    if (ms.status === 'signed') {
      return (
        <span className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-emerald-600 dark:text-emerald-400">
          <CheckCircle2 className="h-4 w-4" />
          Signed
        </span>
      )
    }
    if (ms.status === 'ready') {
      return <StatusBadge variant="requested" label="Ready to sign" />
    }
    if (ms.status === 'declined') {
      return <StatusBadge variant="rejected" label="Changes" />
    }
    return (
      <div className="space-y-0.5">
        <span className="inline-flex items-center gap-1 text-[12px] text-amber-700 dark:text-amber-300">
          <AlertTriangle className="h-3.5 w-3.5" />
          Blocked
        </span>
        {ms.blockers[0] ? <p className="truncate text-[11px] text-[color:var(--app-muted)]">{ms.blockers[0]}</p> : null}
      </div>
    )
  }

  return (
    <section className="space-y-4">
      <div className="px-1">
        <h2 className="text-[15px] font-semibold tracking-tight text-[color:var(--app-text)]">
          Sign-Off Gate Matrix
        </h2>
      </div>
      {units.length === 0 ? (
        <EmptyState icon="fact_check" title={`No ${formatMeta.unitPlural.toLowerCase()} yet`} description="Add units in Overview to track gate readiness." />
      ) : (
        <>
          <StudioTable
            data={pagination.pagedItems}
            getKey={u => u.id}
            minWidthClass="min-w-[760px]"
            columns={[
              {
                key: 'unit',
                label: formatMeta.unitSingular,
                className: 'w-[25%]',
                render: u => <span className="font-semibold text-[color:var(--app-text)]">{u.label}</span>,
              },
              {
                key: 'gate1',
                label: <JargonTerm term="Picture Lock" label={formatMeta.milestones.picture_lock} />,
                render: u => gateCell(u.milestones.find(m => m.milestone === 'picture_lock')),
              },
              {
                key: 'gate2',
                label: formatMeta.milestones.finishing,
                render: u => gateCell(u.milestones.find(m => m.milestone === 'finishing')),
              },
              {
                key: 'gate3',
                label: formatMeta.milestones.final_delivery,
                render: u => gateCell(u.milestones.find(m => m.milestone === 'final_delivery')),
              },
            ]}
          />
          <pagination.PaginationFooter itemLabel={formatMeta.unitPlural.toLowerCase()} />
        </>
      )}
    </section>
  )
}

function AddDeliverablesModal({
  projectId,
  options,
  formatMeta,
  onClose,
}: {
  projectId: string
  options: DeliverableList
  formatMeta: ReturnType<typeof getPostFormatMeta>
  onClose: () => void
}) {
  const { run, busy } = usePostAction(projectId)
  const [unitId, setUnitId] = useState(options.units[0]?.id ?? '')
  const [kind, setKind] = useState(options.kinds?.[0]?.key ?? 'picture_master')
  const [name, setName] = useState('')
  const [spec, setSpec] = useState('')
  const [dueDate, setDueDate] = useState('')
  const [vendorId, setVendorId] = useState('')

  return (
    <FormModal
      title="Add Deliverable"
      subtitle={`Create a delivery checklist item for a ${formatMeta.unitSingular.toLowerCase()}.`}
      submitLabel="Add"
      busy={busy}
      onClose={onClose}
      onSubmit={() =>
        run(
          () => postDeliveryService.add(projectId, {
            unitIds: [unitId],
            items: [{ kind, name, spec }],
            dueDate: dueDate || null,
            vendorId: vendorId || null,
          }),
          `${name} added.`,
          onClose,
        )
      }
    >
      <FormField label={formatMeta.unitSingular} required>
        <AppSelect ariaLabel={formatMeta.unitSingular} value={unitId} options={options.units.map(u => ({ value: u.id, label: u.label }))} onChange={setUnitId} />
      </FormField>
      <FormField label="Kind" required>
        <AppSelect ariaLabel="Kind" value={kind} options={(options.kinds ?? []).map(k => ({ value: k.key, label: k.title }))} onChange={setKind} />
      </FormField>
      <FormField label="Name" required className="sm:col-span-2">
        <input aria-label="Name" required maxLength={160} placeholder="4K ProRes 422 HQ Master" className={FORM_INPUT_CLASS} value={name} onChange={e => setName(e.target.value)} />
      </FormField>
      <FormField label="Technical specs" hint="Separate with · or commas" className="sm:col-span-2">
        <input aria-label="Technical specs" maxLength={4000} placeholder="-27 LKFS · 5.1 · Rec.709" className={FORM_INPUT_CLASS} value={spec} onChange={e => setSpec(e.target.value)} />
      </FormField>
      <FormField label="Target date" hint="Optional">
        <input aria-label="Target date" type="date" className={FORM_INPUT_CLASS} value={dueDate} onChange={e => setDueDate(e.target.value)} />
      </FormField>
      <FormField label="Assign vendor" hint="Optional">
        <AppSelect ariaLabel="Assign vendor" value={vendorId} options={[{ value: '', label: 'In-house' }, ...(options.vendors ?? []).map(v => ({ value: v.id, label: v.name }))]} onChange={setVendorId} />
      </FormField>
    </FormModal>
  )
}

function DeliverableDrawer({
  projectId,
  deliverableId,
  options,
  isVendor,
  onClose,
}: {
  projectId: string
  deliverableId: string
  options: DeliverableList
  isVendor: boolean
  onClose: () => void
}) {
  const { run, busy } = usePostAction(projectId)
  const detailQ = useQuery({ queryKey: ['post', projectId, 'deliverable', deliverableId], queryFn: () => postDeliveryService.detail(projectId, deliverableId) })
  const [action, setAction] = useState<'version' | 'issue' | 'edit' | DeliverableAction | null>(null)
  const [removing, setRemoving] = useState(false)

  if (!detailQ.data) return <WaitingDrawer title="Deliverable" query={detailQ} onClose={onClose} />

  const { deliverable: item, events, issues } = detailQ.data
  const openIssues = issues.filter(i => !i.closed)
  const actions: Array<[NonNullable<typeof action>, string]> = [
    ...(item.canUpload ? [['version', item.version > 0 ? 'Upload new version' : 'Upload version'] as [NonNullable<typeof action>, string]] : []),
    ...(item.canSubmit ? [['submit', 'Submit to QC'] as [NonNullable<typeof action>, string]] : []),
    ...(item.canJudge ? [['pass', 'Pass QC'] as [NonNullable<typeof action>, string], ['reject', 'Reject'] as [NonNullable<typeof action>, string], ['issue', 'Log QC issue'] as [NonNullable<typeof action>, string]] : []),
    ...(item.canReopen ? [['reopen', 'Reopen'] as [NonNullable<typeof action>, string]] : []),
    ...(item.canManage ? [['edit', 'Edit details'] as [NonNullable<typeof action>, string]] : []),
  ]

  const decision = action === 'submit' || action === 'pass' || action === 'reject' || action === 'reopen' ? action : null
  const DECISIONS: Record<DeliverableAction, { label: string; noteLabel?: string; noteRequired?: boolean; done: string }> = {
    submit: { label: 'Submit to QC', done: 'submitted to QC.' },
    pass: { label: 'Pass QC', done: 'passed QC.' },
    reject: { label: 'Reject to vendor', noteLabel: 'What failed QC?', noteRequired: openIssues.length === 0, done: 'sent back.' },
    reopen: { label: 'Reopen deliverable', noteLabel: 'Why reopen?', noteRequired: true, done: 'reopened.' },
  }

  return (
    <AppDrawer
      open
      onClose={onClose}
      kicker={item.unitLabel ?? item.kindTitle}
      title={item.name}
      subtitle={item.spec || undefined}
      headerMeta={
        <>
          <StatusBadge {...STATUS_BADGE[item.status]} />
          <VersionPill version={item.version} />
        </>
      }
      footer={actions.length > 0 && !action ? (
        <div className="flex w-full flex-wrap items-center justify-end gap-2">
          {item.canUpload ? (
            <button type="button" className={SMALL_BUTTON} onClick={() => setAction('version')}>
              {item.version > 0 ? 'Upload version' : 'Upload first'}
            </button>
          ) : null}
          {item.canSubmit ? (
            <button type="button" className={FORM_BTN_PRIMARY} onClick={() => setAction('submit')}>Submit to QC</button>
          ) : null}
          {item.canJudge ? (
            <>
              <button type="button" className={SMALL_BUTTON} onClick={() => setAction('issue')}>Log QC issue</button>
              <button type="button" className={SMALL_BUTTON} onClick={() => setAction('reject')}>Reject</button>
              <button type="button" className={FORM_BTN_PRIMARY} onClick={() => setAction('pass')}>Pass QC</button>
            </>
          ) : null}
        </div>
      ) : undefined}
    >
      <div className="space-y-6">

        <Facts
          facts={[
            ['Target date', <TargetDateText date={item.dueDate} done={item.status === 'passed'} emptyLabel="No target" />],
            ...(!isVendor ? [['Assigned vendor', item.vendorName ?? <QuietChip label="In-house" />] as [string, React.ReactNode]] : []),
          ]}
        />

        {actions.length > 0 ? (
          <div className="space-y-3 border-t border-[color:var(--app-hairline)] pt-4">
            <ActionButtons actions={actions} active={action} onPick={setAction} />
            {action === 'version' ? (
              <VersionForm
                submitLabel="Save version"
                busy={busy}
                onSubmit={ver => run(() => postDeliveryService.addVersion(projectId, item.id, ver), `${item.name} v${item.version + 1} saved.`, () => setAction(null))}
              />
            ) : null}
            {action === 'issue' ? (
              <IssueForm projectId={projectId} item={item} vendorSees={Boolean(item.vendorId)} />
            ) : null}
            {decision ? (
              <DecisionForm
                key={decision}
                seen={`${item.status} ${item.version}`}
                {...DECISIONS[decision]}
                hint={item.vendorId ? 'The vendor sees this' : undefined}
                busy={busy}
                onDone={() => setAction(null)}
                onSubmit={note => run(() => postDeliveryService.decide(projectId, item, decision, note), `${item.name} ${DECISIONS[decision].done}`, () => setAction(null))}
              />
            ) : null}
            {action === 'edit' ? (
              <EditDeliverableInline projectId={projectId} item={item} options={options} onDone={() => setAction(null)} onRemove={() => setRemoving(true)} />
            ) : null}
          </div>
        ) : null}

        <section className="space-y-2 border-t border-[color:var(--app-hairline)] pt-4">
          <SectionLabel>QC Issues ({issues.length})</SectionLabel>
          {issues.length === 0 ? (
            <p className="text-[13px] text-[color:var(--app-muted)]">No issues logged.</p>
          ) : (
            <ol>
              {[...openIssues, ...issues.filter(i => i.closed)].map(iss => (
                <IssueLine key={iss.id} projectId={projectId} item={item} issue={iss} />
              ))}
            </ol>
          )}
        </section>

        <section className="space-y-2 border-t border-[color:var(--app-hairline)] pt-4">
          <SectionLabel>History</SectionLabel>
          <ol>
            {events.map(ev => (
              <LogLine
                key={ev.id}
                tone={ev.kind === 'passed' ? 'emerald' : ev.kind === 'rejected' ? 'rose' : ev.kind === 'version' ? 'accent' : 'default'}
                title={<span>v{ev.version} · {EVENTS[ev.kind]}</span>}
                note={<>{ev.author.name} · <RelativeTimestamp value={ev.createdAt} /></>}
              >
                <FileLocation link={ev.link} checksum={ev.checksum} />
                {ev.body ? <p className="whitespace-pre-wrap text-[12.5px] text-[color:var(--app-text-secondary)]">{ev.body}</p> : null}
              </LogLine>
            ))}
          </ol>
        </section>
      </div>

      <ConfirmAppModal
        open={removing}
        title={`Remove ${item.name}?`}
        message="Removing a signed-off deliverable invalidates its milestone signature."
        confirmLabel="Remove"
        isSubmitting={busy}
        onClose={() => setRemoving(false)}
        onConfirm={() => run(() => postDeliveryService.remove(projectId, item.id), `${item.name} removed.`, onClose)}
      />
    </AppDrawer>
  )
}

function EditDeliverableInline({
  projectId,
  item,
  options,
  onDone,
  onRemove,
}: {
  projectId: string
  item: Deliverable
  options: DeliverableList
  onDone: () => void
  onRemove: () => void
}) {
  const { run, busy } = usePostAction(projectId)
  const [original] = useState<Partial<DeliverableFields>>({
    unitId: item.unitId,
    kind: item.kind,
    name: item.name,
    spec: item.spec,
    dueDate: item.dueDate,
    vendorId: item.vendorId ?? null,
  })
  const [form, setForm] = useState(original)
  return (
    <form
      className="grid gap-3 pt-1"
      onSubmit={e => {
        e.preventDefault()
        run(() => postDeliveryService.update(projectId, item.id, changedFields(original, form)), `${item.name} saved.`, onDone)
      }}
    >
      <FormField label="Name"><input aria-label="Name" className={FORM_INPUT_CLASS} value={form.name ?? ''} onChange={e => setForm({ ...form, name: e.target.value })} /></FormField>
      <FormField label="Specs"><input aria-label="Specs" className={FORM_INPUT_CLASS} value={form.spec ?? ''} onChange={e => setForm({ ...form, spec: e.target.value })} /></FormField>
      <FormField label="Target date"><input aria-label="Target date" type="date" className={FORM_INPUT_CLASS} value={form.dueDate ?? ''} onChange={e => setForm({ ...form, dueDate: e.target.value || null })} /></FormField>
      {options.vendors ? (
        <FormField label="Vendor">
          <AppSelect ariaLabel="Vendor" value={form.vendorId ?? ''} options={[{ value: '', label: 'In-house' }, ...options.vendors.map(v => ({ value: v.id, label: v.name }))]} onChange={v => setForm({ ...form, vendorId: v || null })} />
        </FormField>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <button type="submit" className={FORM_BTN_PRIMARY} disabled={busy}>Save</button>
        <button type="button" className={FORM_BTN_SECONDARY} onClick={onDone}>Cancel</button>
        <button type="button" className={`${SMALL_BUTTON} !text-rose-600 dark:!text-rose-400`} onClick={onRemove}>Remove</button>
      </div>
    </form>
  )
}

function IssueForm({ projectId, item, vendorSees }: { projectId: string; item: Deliverable; vendorSees: boolean }) {
  const { run, busy } = usePostAction(projectId)
  const [form, setForm] = useState<{ timecode: string; severity: Severity; category: QcIssueCategory; note: string }>({
    timecode: '',
    severity: 'major',
    category: 'Video',
    note: '',
  })

  return (
    <form
      className="space-y-3 pt-1"
      onSubmit={e => {
        e.preventDefault()
        run(
          () => postDeliveryService.logIssue(projectId, item, form),
          'QC issue logged.',
          () => setForm({ ...form, timecode: '', note: '' }),
        )
      }}
    >
      <FormField label="Timecode" required hint="Type digits cleanly: 00:14:22:08">
        <input
          aria-label="Timecode"
          required
          maxLength={11}
          pattern="\d{2}:[0-5]\d:[0-5]\d([:;]\d{2})?"
          title="HH:MM:SS or HH:MM:SS:FF"
          placeholder="00:14:22:08"
          className={`${FORM_INPUT_CLASS} font-mono tabular-nums`}
          value={form.timecode}
          onChange={e => setForm({ ...form, timecode: autoFormatTimecode(e.target.value) })}
        />
      </FormField>
      <FormField label="Severity">
        <div className="flex flex-wrap gap-1.5">
          {(['critical', 'major', 'minor'] as Severity[]).map(sev => (
            <FilterPill
              key={sev}
              active={form.severity === sev}
              label={SEVERITY_BADGE[sev].label}
              onClick={() => setForm({ ...form, severity: sev })}
            />
          ))}
        </div>
      </FormField>
      <FormField label="Category">
        <div className="flex flex-wrap gap-1.5">
          {ISSUE_CATEGORIES.map(cat => (
            <FilterPill
              key={cat}
              active={form.category === cat}
              label={cat}
              onClick={() => setForm({ ...form, category: cat })}
            />
          ))}
        </div>
      </FormField>
      <FormField label="What is wrong?" required hint={vendorSees ? 'Visible to vendor' : undefined}>
        <textarea aria-label="What is wrong?" required maxLength={2000} placeholder="Dead pixel, luminance flash, lip-sync offset..." className={FORM_TEXTAREA_CLASS} value={form.note} onChange={e => setForm({ ...form, note: e.target.value })} />
      </FormField>
      <button type="submit" className={FORM_BTN_PRIMARY} disabled={busy}>{busy ? 'Saving...' : 'Log QC issue'}</button>
    </form>
  )
}

function IssueLine({ projectId, item, issue }: { projectId: string; item: Deliverable; issue: QcIssue }) {
  const { run, busy } = usePostAction(projectId)
  const [closing, setClosing] = useState(false)
  const [note, setNote] = useState('')
  return (
    <LogLine
      title={
        <>
          <span className="font-mono tabular-nums">{issue.timecode}</span>
          <StatusBadge {...(issue.closed ? { variant: 'completed', label: `Closed ${issue.severity}` } : SEVERITY_BADGE[issue.severity])} />
          {issue.category ? <StatusBadge variant="idle" label={issue.category} /> : null}
        </>
      }
      note={
        issue.closed
          ? <>Closed by {issue.closed.by} on v{issue.closed.version}{issue.closed.note ? `: ${issue.closed.note}` : ''}</>
          : <>v{issue.version} · {issue.loggedBy} · <RelativeTimestamp value={issue.createdAt} /></>
      }
    >
      <p className="whitespace-pre-wrap text-[13px] text-[color:var(--app-text-secondary)]">{issue.note}</p>
      {item.canJudge && !issue.closed ? (
        closing ? (
          <form
            className="flex flex-wrap gap-2 py-1"
            onSubmit={e => {
              e.preventDefault()
              run(() => postDeliveryService.closeIssue(projectId, item.id, issue.id, note), 'Issue closed.')
            }}
          >
            <input aria-label="Resolution note" maxLength={2000} placeholder="Resolution note (optional)" className={`${FORM_INPUT_CLASS} sm:!w-64`} value={note} onChange={e => setNote(e.target.value)} />
            <button type="submit" className={FORM_BTN_PRIMARY} disabled={busy}>Close issue</button>
            <button type="button" className={FORM_BTN_SECONDARY} disabled={busy} onClick={() => setClosing(false)}>Cancel</button>
          </form>
        ) : (
          <button type="button" className={SMALL_BUTTON} onClick={() => setClosing(true)}>Resolve</button>
        )
      ) : null}
    </LogLine>
  )
}
