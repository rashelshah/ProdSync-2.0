import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query'
import { Download, Flag } from 'lucide-react'
import { useState } from 'react'
import { AppModal, FormField } from '@/components/shared/AppModal'
import { AppSelect } from '@/components/shared/AppSelect'
import { StatusBadge } from '@/components/shared/StatusBadge'
import { FORM_BTN_PRIMARY, FORM_BTN_SECONDARY, FORM_TEXTAREA_CLASS } from '@/components/shared/formClasses'
import { EmptyState, ErrorState, LoadingState } from '@/components/system/SystemStates'
import { resolveErrorMessage } from '@/lib/toast'
import { SMALL_BUTTON } from '@/modules/post/components/parts'
import { Tag } from '@/modules/post/components/Tag'
import { when } from '@/modules/post/format'
import { postQueries } from '@/modules/post/queries'
import { usePostAction } from '@/modules/post/usePostAction'
import { POST_AREA_LABELS, postService, type PostArea, type PostFlag, type PostOverview } from '@/services/post.service'

const words = (key: string) => key.replace(/[A-Z]/g, letter => ` ${letter.toLowerCase()}`).replace(/^./, letter => letter.toUpperCase())
const plain = (value: unknown) => (value === null || value === '' ? 'nothing' : String(value))

function describe(details: Record<string, unknown>) {
  return Object.entries(details).map(([key, value]) => {
    const change = value as { from?: unknown; to?: unknown } | null
    return change && typeof change === 'object' && 'to' in change
      ? `${words(key)}: ${plain(change.from)} → ${plain(change.to)}`
      : `${words(key)}: ${plain(value)}`
  }).join(' · ')
}

function NoteModal({ title, subtitle, label, action, busy, onClose, onSubmit, areas }: {
  title: string
  subtitle: string
  label: string
  action: string
  busy: boolean
  onClose: () => void
  onSubmit: (note: string, area: PostArea) => void
  areas?: PostArea[]
}) {
  const [note, setNote] = useState('')
  const [area, setArea] = useState<PostArea>(areas?.[0] ?? 'audit')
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
          <button type="button" className={FORM_BTN_PRIMARY} disabled={busy || note.trim().length < 3} onClick={() => onSubmit(note.trim(), area)}>{busy ? 'Saving...' : action}</button>
        </>
      }
    >
      <div className="space-y-4">
        {areas ? (
          <FormField label="About" required>
            <AppSelect ariaLabel="About" value={area} options={areas.map(value => ({ value, label: POST_AREA_LABELS[value] }))} onChange={value => setArea(value as PostArea)} />
          </FormField>
        ) : null}
        <FormField label={label} required>
          <textarea aria-label={label} maxLength={2000} className={FORM_TEXTAREA_CLASS} value={note} onChange={event => setNote(event.target.value)} />
        </FormField>
      </div>
    </AppModal>
  )
}

export function AuditTab({ projectId, overview }: { projectId: string; overview: PostOverview }) {
  const [area, setArea] = useState<PostArea | ''>('')
  const [flagging, setFlagging] = useState<{ id: string; label: string } | null>(null)
  const { run, busy } = usePostAction(projectId)
  const client = useQueryClient()
  const log = useInfiniteQuery({
    ...postQueries.audit(projectId, area),
    // While one area loads: its entries among those already here.
    placeholderData: () => {
      const all = client.getQueryData(postQueries.audit(projectId).queryKey)
      const pages = all?.pages.map(page => ({ nextOffset: null, entries: page.entries.filter(entry => entry.area === area) }))
      return pages?.some(page => page.entries.length > 0) ? { pages, pageParams: all!.pages.map(() => 0) } : undefined
    },
  })
  const can = (action: string) => overview.me.areas.audit?.includes(action)
  // Entries added while someone is paging push the list down, so one can come twice.
  const entries = [...new Map((log.data?.pages.flatMap(page => page.entries) ?? []).map(entry => [entry.id, entry])).values()]
  const areas = (Object.keys(POST_AREA_LABELS) as PostArea[]).filter(key => overview.me.areas[key])
    // The API gives QC only these two.
    .filter(key => overview.me.tier !== 'qc' || key === 'deliverables' || key === 'legal')

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-[15px] font-semibold text-[color:var(--app-text)]">Audit trail</h2>
          <p className="text-[12.5px] text-[color:var(--app-muted)]">
            {overview.me.tier === 'dept_head' ? 'Your department\'s entries. ' : overview.me.tier === 'qc' ? 'Quality control and compliance entries. ' : ''}
            Entries can't be edited or deleted by anyone.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <AppSelect
            ariaLabel="Area"
            className="w-60"
            value={area}
            options={[{ value: '', label: 'All areas' }, ...areas.map(value => ({ value, label: POST_AREA_LABELS[value] }))]}
            onChange={value => setArea(value as PostArea | '')}
          />
          {can('export') ? (
            <button type="button" className={FORM_BTN_SECONDARY} disabled={busy} onClick={() => run(() => postService.exportAudit(projectId, area), 'Audit trail downloaded.')}>
              <Download className="h-4 w-4" aria-hidden="true" />Export CSV
            </button>
          ) : null}
        </div>
      </div>

      {log.isLoading ? <LoadingState message="Loading the audit trail..." />
        : !log.data ? <ErrorState message={resolveErrorMessage(log.error)} retry={() => void log.refetch()} />
          : entries.length === 0 ? <EmptyState icon="history" title="Nothing recorded yet" description="Changes in Post Production show up here." />
            : (
              <div className="divide-y divide-[color:var(--app-hairline)]">
                {entries.map(entry => (
                  <div key={entry.id} className="flex items-start justify-between gap-3 px-2 py-3">
                    <div className="min-w-0 space-y-0.5">
                      <p className="break-words text-[13.5px] text-[color:var(--app-text)]"><strong className="font-semibold">{entry.actorName}</strong> {entry.action} <strong className="font-semibold">{entry.label}</strong></p>
                      {Object.keys(entry.details).length > 0 ? <p className="break-words text-[12.5px] text-[color:var(--app-text-secondary)]">{describe(entry.details)}</p> : null}
                      <p className="flex flex-wrap items-center gap-x-2 gap-y-1 pt-0.5 text-[12px] text-[color:var(--app-muted)]"><Tag kind={entry.area} label={entry.areaTitle} />{when(entry.createdAt)} · {entry.actorRole}</p>
                    </div>
                    {can('flag') ? (
                      <button type="button" className={SMALL_BUTTON} disabled={busy} onClick={() => setFlagging({ id: entry.id, label: `${entry.action} ${entry.label}` })}>
                        <Flag className="h-3.5 w-3.5" aria-hidden="true" />Flag
                      </button>
                    ) : null}
                  </div>
                ))}
              </div>
            )}

      {log.hasNextPage ? (
        <div className="text-center">
          <button type="button" className={FORM_BTN_SECONDARY} disabled={log.isFetchingNextPage} onClick={() => void log.fetchNextPage()}>{log.isFetchingNextPage ? 'Loading...' : 'Show older entries'}</button>
        </div>
      ) : null}

      {flagging ? (
        <NoteModal
          title="Flag a discrepancy"
          subtitle={`About: ${flagging.label}`}
          label="What looks wrong?"
          action="Raise flag"
          busy={busy}
          onClose={() => setFlagging(null)}
          onSubmit={note => run(() => postService.raiseFlag(projectId, { note, auditLogId: flagging.id }), 'Flag raised for the Post admins.', () => setFlagging(null))}
        />
      ) : null}
    </section>
  )
}

export function FlagsTab({ projectId, overview }: { projectId: string; overview: PostOverview }) {
  const flags = useQuery(postQueries.flags(projectId))
  const { run, busy } = usePostAction(projectId)
  const [resolving, setResolving] = useState<PostFlag | null>(null)
  const [raising, setRaising] = useState(false)
  const flaggable = (Object.keys(POST_AREA_LABELS) as PostArea[]).filter(area => overview.me.areas[area]?.includes('flag'))
  const canResolve = overview.me.areas.setup?.includes('manage')

  if (flags.isLoading) return <LoadingState message="Loading flags..." />
  if (!flags.data) return <ErrorState message={resolveErrorMessage(flags.error)} retry={() => void flags.refetch()} />

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-[15px] font-semibold text-[color:var(--app-text)]">Discrepancy flags</h2>
          <p className="text-[12.5px] text-[color:var(--app-muted)]">Auditors raise them. A Post admin looks into each one and says how it was resolved.</p>
        </div>
        {flaggable.length > 0 ? <button type="button" className={FORM_BTN_PRIMARY} onClick={() => setRaising(true)}><Flag className="h-4 w-4" aria-hidden="true" />Raise a flag</button> : null}
      </div>

      {flags.data.length === 0 ? <EmptyState icon="flag" title="No flags" description="Nothing has been questioned so far." /> : (
        <div className="divide-y divide-[color:var(--app-hairline)]">
          {[...flags.data].sort((a, b) => a.status.localeCompare(b.status)).map(flag => (
            <div key={flag.id} className="flex flex-wrap items-start justify-between gap-3 px-2 py-3">
              <div className="min-w-0 flex-1 space-y-1">
                <p className="break-words text-[13.5px] text-[color:var(--app-text)]">{flag.note}</p>
                {flag.resolutionNote ? <p className="break-words text-[12.5px] text-[color:var(--app-text-secondary)]">Resolved by {flag.resolvedBy}: {flag.resolutionNote}</p> : null}
                <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-[color:var(--app-muted)]"><Tag kind={flag.area} label={flag.areaTitle} />{flag.raisedBy} · {when(flag.createdAt)}</p>
              </div>
              <div className="flex items-center gap-2">
                <StatusBadge variant={flag.status === 'open' ? 'flagged' : 'completed'} label={flag.status} />
                {canResolve && flag.status === 'open' ? <button type="button" className={SMALL_BUTTON} onClick={() => setResolving(flag)}>Resolve</button> : null}
              </div>
            </div>
          ))}
        </div>
      )}

      {raising ? (
        <NoteModal
          title="Raise a flag"
          subtitle="To question one particular entry, use Flag next to it in the audit trail."
          label="What looks wrong?"
          action="Raise flag"
          areas={flaggable}
          busy={busy}
          onClose={() => setRaising(false)}
          onSubmit={(note, area) => run(() => postService.raiseFlag(projectId, { note, area }), 'Flag raised for the Post admins.', () => setRaising(false))}
        />
      ) : null}
      {resolving ? (
        <NoteModal
          title="Resolve flag"
          subtitle={resolving.note}
          label="How was it resolved?"
          action="Mark resolved"
          busy={busy}
          onClose={() => setResolving(null)}
          onSubmit={note => run(() => postService.resolveFlag(projectId, resolving.id, note), 'Flag resolved.', () => setResolving(null))}
        />
      ) : null}
    </section>
  )
}
