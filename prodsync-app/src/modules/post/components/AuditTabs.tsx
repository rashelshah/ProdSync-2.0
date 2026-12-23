import { useMemo, useState } from 'react'
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowRight, CheckCircle2, Download, Flag } from 'lucide-react'
import { AppModal, FormField } from '@/components/shared/AppModal'
import { AppSelect } from '@/components/shared/AppSelect'
import { StatusBadge } from '@/components/shared/StatusBadge'
import { TaperedDivider } from '@/components/shared/TaperedDivider'
import { FORM_BTN_PRIMARY, FORM_BTN_SECONDARY, FORM_TEXTAREA_CLASS } from '@/components/shared/formClasses'
import { EmptyState, ErrorState, LoadingState } from '@/components/system/SystemStates'
import { resolveErrorMessage } from '@/lib/toast'
import { postQueries } from '@/modules/post/queries'
import { usePostAction } from '@/modules/post/usePostAction'
import {
  RelativeTimestamp,
  RolePill,
} from '@/modules/post/components/StudioPrimitives'
import { formatTargetDate, useTablePagination } from '@/modules/post/studioHelpers'
import { Tag } from '@/modules/post/components/Tag'
import { SearchInput, SMALL_BUTTON } from '@/modules/post/components/parts'
import { POST_AREA_LABELS, postService, type PostArea, type PostAuditEntry, type PostFlag, type PostOverview } from '@/services/post.service'

const DETAIL_KEY = (key: string) => key.replace(/([A-Z])/g, ' $1').toLowerCase()

function auditDayGroup(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return 'Recent'
  const now = new Date()
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  const entryStart = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()
  const diffDays = Math.round((todayStart - entryStart) / 86_400_000)
  if (diffDays === 0) return 'Today'
  if (diffDays === 1) return 'Yesterday'
  return formatTargetDate(iso)
}

const formatDetailValue = (v: unknown) => (v == null || v === '' ? 'none' : String(v))

function AuditDetailPills({ details, inline = false }: { details: Record<string, unknown>; inline?: boolean }) {
  const hasTopDiff = 'from' in details && 'to' in details
  const entries = Object.entries(details)
    .filter(([key]) => !(hasTopDiff && (key === 'from' || key === 'to')))
    .sort(([a], [b]) => {
      if (a === 'from' && b === 'until') return -1
      if (a === 'until' && b === 'from') return 1
      return 0
    })

  if (!hasTopDiff && entries.length === 0) return null

  return (
    <div className={inline ? 'flex flex-wrap items-center gap-1.5' : 'flex flex-wrap items-center gap-1.5 pt-1'}>
      {hasTopDiff ? (
        <span className="inline-flex items-center gap-1 rounded-md border border-[color:var(--app-hairline)] bg-[color:var(--app-surface-recessed)] px-2 py-0.5 text-[11.5px] text-[color:var(--app-text-secondary)]">
          <span className="line-through opacity-75">{formatDetailValue(details.from)}</span>
          <ArrowRight className="h-3 w-3 text-[color:var(--app-muted)]" aria-hidden="true" />
          <span className="font-medium text-[color:var(--app-text)]">{formatDetailValue(details.to)}</span>
        </span>
      ) : null}
      {entries.map(([key, value]) => {
        if (value && typeof value === 'object' && ('from' in value || 'to' in value)) {
          const { from, to } = value as { from?: unknown; to?: unknown }
          return (
            <span
              key={key}
              className="inline-flex items-center gap-1 rounded-md border border-[color:var(--app-hairline)] bg-[color:var(--app-surface-recessed)] px-2 py-0.5 text-[11.5px] text-[color:var(--app-text-secondary)]"
            >
              <span className="capitalize text-[color:var(--app-muted)]">{DETAIL_KEY(key)}:</span>
              <span className="line-through opacity-75">{formatDetailValue(from)}</span>
              <ArrowRight className="h-3 w-3 text-[color:var(--app-muted)]" aria-hidden="true" />
              <span className="font-medium text-[color:var(--app-text)]">{formatDetailValue(to)}</span>
            </span>
          )
        }
        return (
          <span
            key={key}
            className="inline-flex items-center gap-1 rounded-md bg-[color:var(--app-surface-muted)] px-2 py-0.5 text-[11.5px] text-[color:var(--app-text-secondary)]"
          >
            <span className="capitalize text-[color:var(--app-muted)]">{DETAIL_KEY(key)}:</span>
            <span className="font-medium text-[color:var(--app-text)]">{String(value)}</span>
          </span>
        )
      })}
    </div>
  )
}

function NoteModal({
  title,
  subtitle,
  label,
  action,
  areas,
  busy,
  onClose,
  onSubmit,
}: {
  title: string
  subtitle?: string
  label: string
  action: string
  areas?: PostArea[]
  busy: boolean
  onClose: () => void
  onSubmit: (note: string, area?: PostArea) => void
}) {
  const [note, setNote] = useState('')
  const [area, setArea] = useState(areas?.[0])
  return (
    <AppModal
      open
      onClose={onClose}
      title={title}
      subtitle={subtitle}
      isSubmitting={busy}
      footer={
        <>
          <button type="button" className={FORM_BTN_SECONDARY} disabled={busy} onClick={onClose}>Cancel</button>
          <button type="button" className={FORM_BTN_PRIMARY} disabled={busy || note.trim().length < 3} onClick={() => onSubmit(note.trim(), area)}>
            {busy ? 'Saving...' : action}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        {areas ? (
          <FormField label="Area" required>
            <AppSelect ariaLabel="Area" value={area ?? ''} options={areas.map(v => ({ value: v, label: POST_AREA_LABELS[v] }))} onChange={v => setArea(v as PostArea)} />
          </FormField>
        ) : null}
        <FormField label={label} required>
          <textarea aria-label={label} maxLength={2000} className={FORM_TEXTAREA_CLASS} value={note} onChange={e => setNote(e.target.value)} />
        </FormField>
      </div>
    </AppModal>
  )
}

export function AuditTab({ projectId, overview }: { projectId: string; overview: PostOverview }) {
  const [area, setArea] = useState<PostArea | ''>('')
  const [search, setSearch] = useState('')
  const [flagging, setFlagging] = useState<{ id: string; label: string } | null>(null)
  const { run, busy } = usePostAction(projectId)
  const client = useQueryClient()
  const log = useInfiniteQuery({
    ...postQueries.audit(projectId, area),
    placeholderData: () => {
      const all = client.getQueryData(postQueries.audit(projectId).queryKey)
      const pages = all?.pages.map(page => ({ nextOffset: null, entries: page.entries.filter(entry => entry.area === area) }))
      return pages?.some(page => page.entries.length > 0) ? { pages, pageParams: all!.pages.map(() => 0) } : undefined
    },
  })

  const can = (action: string) => overview.me.areas.audit?.includes(action)
  const entries = useMemo(
    () => [...new Map((log.data?.pages.flatMap(p => p.entries) ?? []).map(e => [e.id, e])).values()],
    [log.data?.pages],
  )
  const filteredEntries = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return entries
    return entries.filter(e =>
      [e.actorName, e.actorRole, e.action, e.label, e.areaTitle, JSON.stringify(e.details)].some(v =>
        v.toLowerCase().includes(q),
      ),
    )
  }, [entries, search])
  const pagination = useTablePagination(filteredEntries, `post:team:audit:${projectId}`, `${area}:${search}`)

  const areas = (Object.keys(POST_AREA_LABELS) as PostArea[])
    .filter(key => overview.me.areas[key])
    .filter(key => overview.me.tier !== 'qc' || key === 'deliverables' || key === 'legal')

  const dayGroups = useMemo(() => {
    const map = new Map<string, PostAuditEntry[]>()
    for (const entry of pagination.pagedItems) {
      const label = auditDayGroup(entry.createdAt)
      map.set(label, [...(map.get(label) ?? []), entry])
    }
    return [...map.entries()]
  }, [pagination.pagedItems])

  return (
    <section className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-[15px] font-semibold tracking-tight text-[color:var(--app-text)]">Audit Log</h2>
          <span className="rounded-full bg-[color:var(--app-surface-muted)] px-2 py-0.5 text-[11px] font-medium tabular-nums text-[color:var(--app-muted)]">
            {filteredEntries.length === entries.length ? `${entries.length} loaded` : `${filteredEntries.length} of ${entries.length}`}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <SearchInput label="Search actor, item, action, change..." onSearch={setSearch} className="sm:w-72" />
          <div className="w-52">
            <AppSelect
              ariaLabel="Area"
              value={area}
              options={[{ value: '', label: 'All areas' }, ...areas.map(value => ({ value: value, label: POST_AREA_LABELS[value] }))]}
              onChange={value => setArea(value as PostArea | '')}
            />
          </div>
          {can('export') ? (
            <button type="button" className={SMALL_BUTTON} disabled={busy} onClick={() => run(() => postService.exportAudit(projectId, area), 'Audit trail downloaded.')}>
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              Export CSV
            </button>
          ) : null}
        </div>
      </div>

      {log.isLoading ? (
        <LoadingState message="Loading audit log..." />
      ) : !log.data ? (
        <ErrorState message={resolveErrorMessage(log.error)} retry={() => void log.refetch()} />
      ) : filteredEntries.length === 0 ? (
        <EmptyState
          icon="history"
          title={entries.length > 0 ? 'No matching audit entries' : 'Nothing logged yet'}
          description={entries.length > 0 ? 'Try another keyword or clear filters, or load older entries if available.' : 'Changes in Post Production record here permanently.'}
        />
      ) : (
        <div className="space-y-6">
          {dayGroups.map(([dayLabel, groupEntries]) => (
            <div key={dayLabel} className="space-y-2">
              <h3 className="px-1 text-[11px] font-semibold uppercase tracking-[0.16em] text-[color:var(--app-muted)]">
                {dayLabel} · {groupEntries.length}
              </h3>
              <TaperedDivider />
              <div className="divide-y divide-[color:var(--app-hairline)]">
                {groupEntries.map(entry => (
                  <div key={entry.id} className="group space-y-1.5 rounded-lg px-2.5 py-2.5 transition-colors duration-150 hover:bg-[color:var(--app-surface-hover)]/65">
                    <div className="flex items-start justify-between gap-3">
                      <p className="min-w-0 flex-1 break-words text-[13.5px] text-[color:var(--app-text)]">
                        <strong className="font-semibold">{entry.actorName}</strong> {entry.action} <strong className="font-semibold">{entry.label}</strong>
                      </p>
                      <div className="flex shrink-0 items-center gap-2">
                        <RelativeTimestamp value={entry.createdAt} className="text-[11.5px] tabular-nums text-[color:var(--app-muted)]" />
                        {can('flag') ? (
                          <button type="button" className={`${SMALL_BUTTON} !px-2 !py-0.5 opacity-80 group-hover:opacity-100`} disabled={busy} onClick={() => setFlagging({ id: entry.id, label: `${entry.action} ${entry.label}` })}>
                            <Flag className="h-3 w-3" aria-hidden="true" />
                            <span>Flag</span>
                          </button>
                        ) : null}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 text-[12px] text-[color:var(--app-muted)]">
                      <Tag kind={entry.area} label={entry.areaTitle} />
                      <RolePill title={entry.actorRole} />
                      <AuditDetailPills details={entry.details} inline />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}

          <pagination.PaginationFooter itemLabel="entries" />

          {log.hasNextPage ? (
            <div className="text-center">
              <button type="button" className={FORM_BTN_SECONDARY} disabled={log.isFetchingNextPage} onClick={() => void log.fetchNextPage()}>
                {log.isFetchingNextPage ? 'Loading...' : 'Load older entries'}
              </button>
            </div>
          ) : null}
        </div>
      )}

      {flagging ? (
        <NoteModal
          title="Flag a Discrepancy"
          subtitle={`About: ${flagging.label}`}
          label="What looks wrong?"
          action="Raise flag"
          busy={busy}
          onClose={() => setFlagging(null)}
          onSubmit={note => run(() => postService.raiseFlag(projectId, { note, auditLogId: flagging.id }), 'Flag raised.', () => setFlagging(null))}
        />
      ) : null}
    </section>
  )
}

export function FlagsTab({ projectId, overview }: { projectId: string; overview: PostOverview }) {
  const flagsQ = useQuery(postQueries.flags(projectId))
  const { run, busy } = usePostAction(projectId)
  const [resolving, setResolving] = useState<PostFlag | null>(null)
  const [raising, setRaising] = useState(false)

  const flaggable = (Object.keys(POST_AREA_LABELS) as PostArea[]).filter(area => overview.me.areas[area]?.includes('flag'))
  const canResolve = overview.me.areas.setup?.includes('manage')

  const allFlags = flagsQ.data ?? []
  const pagination = useTablePagination(allFlags, `post:team:flags:${projectId}`)
  const openGroup = pagination.pagedItems.filter(f => f.status === 'open')
  const resolvedGroup = pagination.pagedItems.filter(f => f.status !== 'open')

  if (flagsQ.isLoading) return <LoadingState message="Loading flags..." />
  if (!flagsQ.data) return <ErrorState message={resolveErrorMessage(flagsQ.error)} retry={() => void flagsQ.refetch()} />

  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-[15px] font-semibold tracking-tight text-[color:var(--app-text)]">
          Discrepancy Flags ({allFlags.length})
        </h2>
        {flaggable.length > 0 ? (
          <button type="button" className={FORM_BTN_PRIMARY} onClick={() => setRaising(true)}>
            <Flag className="h-4 w-4" aria-hidden="true" />
            Raise Flag
          </button>
        ) : null}
      </div>

      {allFlags.length === 0 ? (
        <EmptyState icon="flag" title="No flags raised" description="Audit discrepancies raised for resolution appear here." />
      ) : (
        <div className="space-y-6">
          {openGroup.length > 0 ? (
            <div className="space-y-2 border-l-2 border-rose-500/75 pl-3">
              <h3 className="text-[11px] font-semibold uppercase tracking-[0.16em] text-rose-600 dark:text-rose-400">
                Open Flags · {openGroup.length}
              </h3>
              <TaperedDivider />
              <div className="divide-y divide-[color:var(--app-hairline)]">
                {openGroup.map(flag => (
                  <div key={flag.id} className="flex flex-wrap items-start justify-between gap-3 px-2 py-3.5">
                    <div className="min-w-0 flex-1 space-y-1">
                      <p className="break-words text-[13.5px] font-medium text-[color:var(--app-text)]">{flag.note}</p>
                      <div className="flex flex-wrap items-center gap-2 text-[12px] text-[color:var(--app-muted)]">
                        <Tag kind={flag.area} label={flag.areaTitle} />
                        <span>{flag.raisedBy}</span>
                        <span>·</span>
                        <RelativeTimestamp value={flag.createdAt} />
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <StatusBadge variant="flagged" label="Open" />
                      {canResolve ? (
                        <button type="button" className={SMALL_BUTTON} onClick={() => setResolving(flag)}>
                          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
                          Resolve
                        </button>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          {resolvedGroup.length > 0 ? (
            <div className="space-y-2">
              <h3 className="px-1 text-[11px] font-semibold uppercase tracking-[0.16em] text-[color:var(--app-muted)]">
                Resolved · {resolvedGroup.length}
              </h3>
              <TaperedDivider />
              <div className="divide-y divide-[color:var(--app-hairline)]">
                {resolvedGroup.map(flag => (
                  <div key={flag.id} className="flex flex-wrap items-start justify-between gap-3 px-2 py-3 opacity-80">
                    <div className="min-w-0 flex-1 space-y-1">
                      <p className="break-words text-[13px] text-[color:var(--app-text)]">{flag.note}</p>
                      {flag.resolutionNote ? (
                        <p className="break-words text-[12px] text-emerald-700 dark:text-emerald-300">
                          Resolved by {flag.resolvedBy}: {flag.resolutionNote}
                        </p>
                      ) : null}
                      <div className="flex flex-wrap items-center gap-2 text-[11.5px] text-[color:var(--app-muted)]">
                        <Tag kind={flag.area} label={flag.areaTitle} />
                        <span>{flag.raisedBy}</span>
                        <span>·</span>
                        <RelativeTimestamp value={flag.createdAt} />
                      </div>
                    </div>
                    <StatusBadge variant="completed" label="Resolved" />
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          <pagination.PaginationFooter itemLabel="flags" />
        </div>
      )}

      {raising ? (
        <NoteModal
          title="Raise a Flag"
          subtitle="Flag a specific entry from Audit Log or raise a general discrepancy here."
          label="What looks wrong?"
          action="Raise flag"
          areas={flaggable}
          busy={busy}
          onClose={() => setRaising(false)}
          onSubmit={(note, area) => run(() => postService.raiseFlag(projectId, { note, area }), 'Flag raised.', () => setRaising(false))}
        />
      ) : null}
      {resolving ? (
        <NoteModal
          title="Resolve Flag"
          subtitle={resolving.note}
          label="Resolution summary"
          action="Mark resolved"
          busy={busy}
          onClose={() => setResolving(null)}
          onSubmit={note => run(() => postService.resolveFlag(projectId, resolving.id, note), 'Flag resolved.', () => setResolving(null))}
        />
      ) : null}
    </section>
  )
}
