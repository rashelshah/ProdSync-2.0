import { useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, Download, Plus } from 'lucide-react'
import { AppDrawer, ConfirmAppModal, FormField } from '@/components/shared/AppModal'
import { AppSelect } from '@/components/shared/AppSelect'
import { StatusBadge } from '@/components/shared/StatusBadge'
import { TaperedDivider } from '@/components/shared/TaperedDivider'
import { FORM_BTN_PRIMARY, FORM_BTN_SECONDARY, FORM_INPUT_CLASS } from '@/components/shared/formClasses'
import { EmptyState, ErrorState, LoadingState } from '@/components/system/SystemStates'
import { resolveErrorMessage } from '@/lib/toast'
import { money, recentMonths, today } from '@/modules/post/format'
import { postQueries } from '@/modules/post/queries'
import { usePostAction } from '@/modules/post/usePostAction'
import { PostFinanceKpiStrip } from '@/modules/post/components/FinanceTab'
import {
  CompactMoney,
  FilterPill,
  QuietChip,
  StudioTable,
  TargetDateText,
} from '@/modules/post/components/StudioPrimitives'
import { useTablePagination } from '@/modules/post/studioHelpers'
import { Tag } from '@/modules/post/components/Tag'
import { ChangedMeanwhile, DecisionForm, DocumentField, DocumentLink, Facts, FormModal, MoneyField, SearchInput, SectionLabel, SMALL_BUTTON } from '@/modules/post/components/parts'
import type { PostOverview } from '@/services/post.service'
import {
  postClaimsService,
  type Claim,
  type ClaimAction,
  type ClaimFields,
  type ClaimList,
  type ClaimStatus,
} from '@/services/postFinance.service'
import { cn } from '@/utils'

const STATUS: Record<ClaimStatus, { label: string; variant: 'pending' | 'requested' | 'approved' | 'rejected' }> = {
  submitted: { label: 'Submitted', variant: 'pending' },
  verified: { label: 'Checked', variant: 'requested' },
  locked: { label: 'Approved & Locked', variant: 'approved' },
  returned: { label: 'Sent back', variant: 'rejected' },
}

const DECISIONS: Record<ClaimAction, { label: string; noteLabel?: string; noteRequired?: boolean; hint?: string; done: string }> = {
  verify: { label: 'Mark checked', done: 'Checked.' },
  lock: { label: 'Approve & lock', done: 'Approved and locked. Synced to Project Budget.' },
  return: { label: 'Send back', noteLabel: 'What needs correction?', noteRequired: true, hint: 'Visible to submitter', done: 'Sent back.' },
  unlock: { label: 'Unlock', noteLabel: 'Why unlock?', noteRequired: true, done: 'Unlocked.' },
}

const worth = (c: Pick<Claim, 'kind' | 'amount' | 'hours'>) =>
  c.kind === 'shift' ? (c.hours !== null ? `${c.hours} h` : '-') : money(c.amount)

export function ClaimsTab({ projectId, me }: { projectId: string; me: PostOverview['me'] }) {
  const { run, busy } = usePostAction(projectId)
  const [view, setView] = useState('open')
  const [mine, setMine] = useState('')
  const [search, setSearch] = useState('')
  const [openId, setOpenId] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)

  const listQ = useQuery(postQueries.claims(projectId, view))
  const financeQ = useQuery({ ...postQueries.finance(projectId), enabled: Boolean(me.areas.finance) })

  const claims = useMemo(() => listQ.data?.claims ?? [], [listQ.data?.claims])
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return claims.filter(c => {
      if (mine === 'mine' && !c.waitsForYou) return false
      if (mine && mine !== 'mine' && c.status !== mine) return false
      if (!q) return true
      return [c.description, c.kindTitle, c.submittedBy ?? '', c.vendorName ?? '', c.fromPlace ?? '', c.toPlace ?? '']
        .some(v => v.toLowerCase().includes(q))
    })
  }, [claims, mine, search])
  const pagination = useTablePagination(filtered, `post:finance:claims:${projectId}`, `${view}:${mine}:${search}`)

  if (listQ.isLoading) return <LoadingState message="Loading Daily Claims & Shifts..." />
  if (!listQ.data) return <ErrorState message={resolveErrorMessage(listQ.error)} retry={() => void listQ.refetch()} />

  const { summary, kinds, canExport } = listQ.data
  const waiting = claims.filter(c => c.waitsForYou).length

  const pendingGroup = pagination.pagedItems.filter(c => c.status !== 'locked')
  const historyGroup = pagination.pagedItems.filter(c => c.status === 'locked')

  return (
    <div className="space-y-6">
      {financeQ.data?.summary ? <PostFinanceKpiStrip projectId={projectId} data={financeQ.data} /> : null}

      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <SearchInput label="Search crew, category, note..." onSearch={setSearch} className="sm:w-64" />
          <div className="w-44">
            <AppSelect ariaLabel="Period" value={view} options={[{ value: 'open', label: 'Pending & Open' }, { value: 'all', label: 'All Entries' }, ...recentMonths()]} onChange={setView} />
          </div>
          {claims.length > 0 ? (
            <FilterPill active={mine === 'mine'} label="Waiting for You" count={waiting} onClick={() => setMine(mine === 'mine' ? '' : 'mine')} />
          ) : null}
          {claims.length > 0 ? (
            <div className="w-44">
              <AppSelect ariaLabel="Status" value={mine === 'mine' ? '' : mine} options={[{ value: '', label: 'All statuses' }, ...Object.entries(STATUS).map(([k, v]) => ({ value: k, label: v.label }))]} onChange={setMine} />
            </div>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canExport ? (
            <button type="button" className={SMALL_BUTTON} disabled={busy || claims.length === 0} onClick={() => run(() => postClaimsService.export(projectId, view))}>
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              Export CSV
            </button>
          ) : null}
          {kinds.length > 0 ? (
            <button type="button" className={FORM_BTN_PRIMARY} onClick={() => setAdding(true)}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              Add Claim / Shift
            </button>
          ) : null}
        </div>
      </div>

      {/* 4-Category Summary Strip */}
      {summary.length > 0 ? (
        <section>
          <TaperedDivider />
          <div className="grid grid-cols-2 sm:grid-cols-4">
            {summary.map((row, idx) => (
              <div key={row.kind} className="relative px-3.5 py-3">
                {idx < summary.length - 1 ? (
                  <TaperedDivider orientation="vertical" className="pointer-events-none absolute inset-y-2 right-0 hidden sm:block" />
                ) : null}
                <Tag kind={row.kind} label={row.title} />
                <div className="mt-1.5 text-[19px] font-semibold tabular-nums text-[color:var(--app-text)]">
                  {row.hours !== null ? `${row.hours} h` : <CompactMoney amount={row.amount} />}
                </div>
                <p className="mt-0.5 text-[11.5px] tabular-nums text-[color:var(--app-muted)]">
                  {row.count} {row.count === 1 ? 'entry' : 'entries'}
                  {row.hours === null && view !== 'open' ? ` · ${money(row.locked)} approved` : ''}
                </p>
              </div>
            ))}
          </div>
          <TaperedDivider />
        </section>
      ) : null}

      {/* Claims Table paired cleanly underneath */}
      {listQ.data.claims === null ? (
        <EmptyState icon="receipt" title="Executive totals only" description="Detailed daily receipts are visible to crew, department heads, Post admins, and auditors." />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon="receipt"
          title={claims.length > 0 ? 'Nothing matches filter' : 'No claims or shift logs in this period'}
          description="Submit food, conveyance, runner expenses, or daily shift hours."
        />
      ) : (
        <div className="space-y-6">
          {[
            { key: 'pending', label: 'Pending Review & Open', items: pendingGroup, border: 'border-amber-500/75' },
            { key: 'history', label: 'Approved & Locked History', items: historyGroup },
          ].map(group => {
            if (group.items.length === 0) return null
            return (
              <div key={group.key} className={cn('space-y-2', group.border && `border-l-2 pl-3 ${group.border}`)}>
                <h3 className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[color:var(--app-muted)]">
                  {group.label} · {group.items.length}
                </h3>
                <StudioTable
                  data={group.items}
                  getKey={c => c.id}
                  minWidthClass="min-w-[760px]"
                  onRowClick={c => setOpenId(c.id)}
                  columns={[
                    {
                      key: 'what',
                      label: 'Description & Type',
                      className: 'w-[36%]',
                      render: c => (
                        <div className="space-y-0.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-semibold text-[color:var(--app-text)]">{c.description}</span>
                            {c.waitsForYou ? (
                              <span className="rounded-full bg-[color:var(--app-accent-soft)] px-2 py-0.5 text-[10.5px] font-medium text-[color:var(--app-accent-soft-text)]">
                                Waiting
                              </span>
                            ) : null}
                          </div>
                          <p className="flex flex-wrap items-center gap-1.5 text-[12px] text-[color:var(--app-muted)]">
                            <Tag kind={c.kind} label={c.kindTitle} />
                            <span>{[me.tier !== 'crew' && c.submittedBy, c.vendorName].filter(Boolean).join(' · ')}</span>
                          </p>
                        </div>
                      ),
                    },
                    {
                      key: 'date',
                      label: 'Date',
                      render: c => <TargetDateText date={c.claimedOn} done />,
                    },
                    {
                      key: 'status',
                      label: 'Status',
                      render: c => <StatusBadge {...STATUS[c.status]} />,
                    },
                    {
                      key: 'receipt',
                      label: 'Receipt',
                      render: c => c.kind === 'shift' ? '-' : c.hasReceipt ? <QuietChip label="Attached" /> : <QuietChip label="No receipt" />,
                    },
                    {
                      key: 'amount',
                      label: 'Amount / Hrs',
                      align: 'right',
                      render: c => <span className="font-semibold text-[color:var(--app-text)]">{worth(c)}</span>,
                    },
                  ]}
                />
              </div>
            )
          })}
          <pagination.PaginationFooter itemLabel="entries" />
        </div>
      )}

      {openId ? (
        <ClaimDrawer
          key={openId}
          projectId={projectId}
          claimId={openId}
          kinds={kinds}
          onClose={() => setOpenId(null)}
        />
      ) : null}
      {adding ? <AddClaim projectId={projectId} kinds={kinds} onClose={() => setAdding(false)} /> : null}
    </div>
  )
}

function ClaimInputs({ form, kinds, hasReceipt, file, setForm, setFile }: { form: ClaimFields; kinds: ClaimList['kinds']; hasReceipt?: boolean; file: File | null; setForm: (f: ClaimFields) => void; setFile: (f: File | null) => void }) {
  const shift = form.kind === 'shift'
  const trip = form.kind === 'conveyance' || form.kind === 'runner'
  const field = (key: keyof ClaimFields, label: string, props: { type?: string; max?: string; maxLength?: number; placeholder?: string; required?: boolean } = {}) =>
    <input aria-label={label} required className={FORM_INPUT_CLASS} value={form[key]} onChange={e => setForm({ ...form, [key]: e.target.value })} {...props} />
  return (
    <>
      <FormField label="Kind"><AppSelect ariaLabel="Kind" value={form.kind} options={kinds.map(k => ({ value: k.key, label: k.title }))} onChange={kind => setForm({ ...form, kind })} /></FormField>
      <FormField label="Date" required>{field('claimedOn', 'Date', { type: 'date', max: today() })}</FormField>
      <FormField label={shift ? 'Work description' : 'What it was for'} required className="sm:col-span-2">{field('description', 'Description', { maxLength: 500 })}</FormField>
      {trip ? <><FormField label="From" required>{field('fromPlace', 'From', { maxLength: 200 })}</FormField><FormField label="To" required>{field('toPlace', 'To', { maxLength: 200 })}</FormField></> : null}
      {shift ? <><FormField label="Started" required>{field('startsAt', 'Started', { type: 'time' })}</FormField><FormField label="Ended" required>{field('endsAt', 'Ended', { type: 'time' })}</FormField></> : (
        <>
          <MoneyField label="Amount" required value={form.amount} onChange={amount => setForm({ ...form, amount })} />
          <DocumentField label={hasReceipt ? 'New receipt' : 'Receipt'} onPick={setFile} />
          {!file && !hasReceipt ? <FormField label="Reason if no receipt" className="sm:col-span-2">{field('noReceiptReason', 'Reason', { maxLength: 500 })}</FormField> : null}
        </>
      )}
    </>
  )
}

function AddClaim({ projectId, kinds, onClose }: { projectId: string; kinds: ClaimList['kinds']; onClose: () => void }) {
  const { run, busy } = usePostAction(projectId)
  const [form, setForm] = useState<ClaimFields>({ kind: kinds[0].key, claimedOn: today(), description: '', amount: '', fromPlace: '', toPlace: '', startsAt: '', endsAt: '', noReceiptReason: '' })
  const [file, setFile] = useState<File | null>(null)
  return (
    <FormModal title="Add Claim or Shift" submitLabel="Submit" busy={busy} onSubmit={() => run(() => postClaimsService.add(projectId, form, file), 'Submitted.', onClose)} onClose={onClose}>
      <ClaimInputs form={form} kinds={kinds} file={file} setForm={setForm} setFile={setFile} />
    </FormModal>
  )
}

function ClaimDrawer({ projectId, claimId, kinds, onClose }: { projectId: string; claimId: string; kinds: ClaimList['kinds']; onClose: () => void }) {
  const { run, busy } = usePostAction(projectId)
  const client = useQueryClient()
  const detailQ = useQuery({ queryKey: ['post', projectId, 'claim', claimId], queryFn: () => postClaimsService.detail(projectId, claimId) })
  const [action, setAction] = useState<'edit' | ClaimAction | null>(null)
  const [removing, setRemoving] = useState(false)

  if (detailQ.isLoading || !detailQ.data) {
    return <AppDrawer open onClose={onClose} title="Claim"><LoadingState message="Loading entry..." /></AppDrawer>
  }

  const { claim, receipt, sameReceipt } = detailQ.data
  const actions: Array<[NonNullable<typeof action>, string]> = [
    ...(claim.canVerify ? [['verify', 'Mark checked'] as [NonNullable<typeof action>, string]] : []),
    ...(claim.canLock ? [['lock', 'Approve & lock'] as [NonNullable<typeof action>, string]] : []),
    ...(claim.canReturn ? [['return', 'Send back'] as [NonNullable<typeof action>, string]] : []),
    ...(claim.canUnlock ? [['unlock', 'Unlock'] as [NonNullable<typeof action>, string]] : []),
    ...(claim.canEdit ? [['edit', 'Edit & resubmit'] as [NonNullable<typeof action>, string]] : []),
  ]
  const decision = action && action !== 'edit' ? action : null

  const drawerFooter = (
    <div className="flex w-full flex-wrap items-center justify-between gap-2">
      <div className="flex flex-wrap items-center gap-2">
        {actions.map(([k, lbl]) => (
          <button
            key={k}
            type="button"
            onClick={() => setAction(action === k ? null : k)}
            className={cn(
              k === 'lock' ? FORM_BTN_PRIMARY : SMALL_BUTTON,
              action === k && k !== 'lock' && '!border-[color:var(--app-accent)] !text-[color:var(--app-accent)]',
            )}
          >
            {lbl}
          </button>
        ))}
        {claim.canRemove ? (
          <button type="button" className={`${SMALL_BUTTON} !text-rose-600 hover:!border-rose-500/40 hover:!bg-rose-500/10 dark:!text-rose-400`} onClick={() => setRemoving(true)}>
            Remove
          </button>
        ) : null}
      </div>
      <button type="button" className={FORM_BTN_SECONDARY} onClick={onClose}>
        Close
      </button>
    </div>
  )

  return (
    <AppDrawer
      open
      onClose={onClose}
      kicker={claim.kindTitle}
      title={claim.description}
      subtitle={`${claim.submittedBy} · ${worth(claim)}`}
      headerMeta={<StatusBadge {...STATUS[claim.status]} />}
      footer={drawerFooter}
    >
      <div className="space-y-6">
        <Facts
          facts={[
            ['Date', <TargetDateText date={claim.claimedOn} done />],
            ['Amount / Hours', <span className="font-semibold tabular-nums">{worth(claim)}</span>],
            ...(claim.fromPlace ? [['Route', `${claim.fromPlace} to ${claim.toPlace}`] as [string, string]] : []),
            ...(claim.startsAt ? [['Hours', `${claim.startsAt} to ${claim.endsAt}`] as [string, string]] : []),
          ]}
        />

        {receipt ? (
          <section className="space-y-1">
            <SectionLabel>Receipt</SectionLabel>
            <DocumentLink name={receipt.name} url={receipt.url} />
          </section>
        ) : claim.noReceiptReason ? (
          <section className="space-y-1">
            <SectionLabel>No receipt reason</SectionLabel>
            <p className="text-[13px] text-[color:var(--app-text-secondary)]">{claim.noReceiptReason}</p>
          </section>
        ) : null}

        {sameReceipt.length > 0 ? (
          <div className="flex items-start gap-2 border-l-2 border-amber-500 pl-3 text-[12.5px] text-amber-800 dark:text-amber-300">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>Matching receipt file found on {sameReceipt.length} other claim(s).</span>
          </div>
        ) : null}

        {action ? (
          <div className="space-y-3 border-t border-[color:var(--app-hairline)] pt-4">
            <div className="flex items-center justify-between gap-2">
              <SectionLabel>{actions.find(([k]) => k === action)?.[1] ?? 'Action'}</SectionLabel>
              <button type="button" className={SMALL_BUTTON} onClick={() => setAction(null)}>
                Cancel
              </button>
            </div>

            {decision ? (
              <DecisionForm
                key={decision}
                seen={`${claim.status} ${claim.version}`}
                {...DECISIONS[decision]}
                busy={busy}
                onDone={() => setAction(null)}
                onSubmit={note =>
                  run(async () => {
                    await postClaimsService.decide(projectId, claim, decision, note)
                    await Promise.all([client.invalidateQueries({ queryKey: ['budget'] }), client.invalidateQueries({ queryKey: ['reports'] })])
                  }, DECISIONS[decision].done, () => setAction(null))
                }
              />
            ) : null}

            {action === 'edit' ? (
              <CorrectClaimInline projectId={projectId} claim={claim} kinds={kinds} onDone={() => setAction(null)} />
            ) : null}
          </div>
        ) : null}
      </div>

      <ConfirmAppModal
        open={removing}
        title="Remove this entry?"
        message="This removes the entry from open claims while retaining the audit trail."
        confirmLabel="Remove"
        isSubmitting={busy}
        onClose={() => setRemoving(false)}
        onConfirm={() => run(() => postClaimsService.remove(projectId, claim.id), 'Removed.', onClose)}
      />
    </AppDrawer>
  )
}

function CorrectClaimInline({ projectId, claim, kinds, onDone }: { projectId: string; claim: Claim; kinds: ClaimList['kinds']; onDone: () => void }) {
  const { run, busy } = usePostAction(projectId)
  const [opened] = useState(claim)
  const [form, setForm] = useState<ClaimFields>({
    kind: claim.kind, claimedOn: claim.claimedOn, description: claim.description, amount: claim.amount ? String(claim.amount) : '', fromPlace: claim.fromPlace, toPlace: claim.toPlace,
    startsAt: claim.startsAt ?? '', endsAt: claim.endsAt ?? '', noReceiptReason: claim.noReceiptReason,
  })
  const [file, setFile] = useState<File | null>(null)
  if (opened.version !== claim.version && !busy) return <ChangedMeanwhile onDone={onDone} />
  return (
    <form className="grid gap-3 pt-1 sm:grid-cols-2" onSubmit={e => { e.preventDefault(); run(() => postClaimsService.correct(projectId, opened, form, file), 'Resubmitted.', onDone) }}>
      <ClaimInputs form={form} kinds={kinds} hasReceipt={claim.hasReceipt} file={file} setForm={setForm} setFile={setFile} />
      <div className="sm:col-span-2"><button type="submit" className={FORM_BTN_PRIMARY} disabled={busy}>Resubmit</button></div>
    </form>
  )
}
