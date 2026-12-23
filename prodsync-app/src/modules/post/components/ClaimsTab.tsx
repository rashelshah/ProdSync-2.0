import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Download, Plus } from 'lucide-react'
import { useState } from 'react'
import { AppDrawer, ConfirmAppModal, FormField } from '@/components/shared/AppModal'
import { AppSelect } from '@/components/shared/AppSelect'
import { DataTable } from '@/components/shared/DataTable'
import { FORM_BTN_PRIMARY, FORM_BTN_SECONDARY, FORM_INPUT_CLASS } from '@/components/shared/formClasses'
import { StatusBadge } from '@/components/shared/StatusBadge'
import { EmptyState, ErrorState, LoadingState } from '@/components/system/SystemStates'
import { resolveErrorMessage } from '@/lib/toast'
import { ActionButtons, ChangedMeanwhile, DecisionForm, DocumentField, DocumentLink, Facts, FormModal, Heading, MoneyField, SectionLabel, SMALL_BUTTON, Tiles, YourTurn } from '@/modules/post/components/parts'
import { Tag } from '@/modules/post/components/Tag'
import { money, recentMonths, showDate, today, when } from '@/modules/post/format'
import { postQueries } from '@/modules/post/queries'
import { usePostAction } from '@/modules/post/usePostAction'
import { postService, type PostOverview } from '@/services/post.service'
import { postClaimsService, type Claim, type ClaimAction, type ClaimFields, type ClaimList, type ClaimStatus } from '@/services/postFinance.service'

const STATUS: Record<ClaimStatus, { label: string; variant: 'requested' | 'pending' | 'approved' | 'flagged' }> = {
  submitted: { label: 'To be checked', variant: 'requested' },
  verified: { label: 'Checked', variant: 'pending' },
  locked: { label: 'Approved', variant: 'approved' },
  returned: { label: 'Sent back', variant: 'flagged' },
}
const worth = (item: Pick<Claim, 'kind' | 'hours' | 'amount'>) => (item.kind === 'shift' ? `${item.hours ?? 0} h` : money(item.amount))
const NOTES: Partial<Record<PostOverview['me']['tier'], string>> = {
  crew: 'Send in receipts and shift logs. Your department head checks them, then a Post admin approves them.',
  vendor: 'Send in your outdoor work. The production checks and approves it.',
  dept_head: 'Check what your department sends in. A Post admin then approves it.',
  admin: 'Approve what the department heads have checked. Approved claims are locked for accounting.',
  executive: 'Totals for the period.',
  auditor: 'Every receipt and shift log, with who checked and approved it.',
}

export function ClaimsTab({ projectId, me }: { projectId: string; me: PostOverview['me'] }) {
  const [view, setView] = useState('open')
  const [mine, setMine] = useState('')
  const [openId, setOpenId] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const { run, busy } = usePostAction(projectId)
  const list = useQuery(postQueries.claims(projectId, view))
  if (list.isLoading) return <LoadingState message="Loading claims..." />
  if (!list.data) return <ErrorState message={resolveErrorMessage(list.error)} retry={() => void list.refetch()} />

  const { claims, summary, kinds, canExport } = list.data
  const shown = (claims ?? []).filter(item => !mine || (mine === 'mine' ? item.waitsForYou : item.status === mine))
  const waiting = (claims ?? []).filter(item => item.waitsForYou).length

  return (
    <section className="space-y-6">
      <Heading title={me.tier === 'crew' || me.tier === 'vendor' ? 'Your claims and shifts' : 'Daily claims and shifts'} note={NOTES[me.tier] ?? ''}>
        <div className="flex flex-wrap gap-2.5">
          {canExport ? <button type="button" className={FORM_BTN_SECONDARY} disabled={busy || !claims?.length} onClick={() => run(() => postClaimsService.export(projectId, view))}><Download className="h-4 w-4" aria-hidden="true" />Export CSV</button> : null}
          {kinds.length > 0 ? <button type="button" className={FORM_BTN_PRIMARY} onClick={() => setAdding(true)}><Plus className="h-4 w-4" aria-hidden="true" />Add</button> : null}
        </div>
      </Heading>

      <div className="flex flex-wrap items-center gap-2">
        <div className="w-full sm:w-52"><AppSelect ariaLabel="Period" value={view} options={[{ value: 'open', label: 'Not yet approved' }, { value: 'all', label: 'Everything' }, ...recentMonths()]} onChange={setView} /></div>
        {claims?.length ? <div className="w-full sm:w-52"><AppSelect ariaLabel="Status" value={mine} options={[{ value: '', label: 'Any status' }, { value: 'mine', label: waiting > 0 ? `Waiting for you (${waiting})` : 'Waiting for you' }, ...Object.entries(STATUS).map(([value, { label }]) => ({ value, label }))]} onChange={setMine} /></div> : null}
      </div>

      {summary.length > 0 ? (
        <Tiles tiles={summary.map(row => [<Tag kind={row.kind} label={row.title} />, row.hours !== null ? `${row.hours} h` : money(row.amount), row.hours !== null || view === 'open' ? `${row.count} ${row.count === 1 ? 'entry' : 'entries'}` : `${money(row.locked)} approved`])} />
      ) : null}

      {claims === null ? (summary.length === 0 ? <EmptyState icon="receipt" title="Nothing in this period" description="Choose another month." /> : null)
        : shown.length === 0 ? (
          <EmptyState icon="receipt" title={claims.length > 0 ? 'Nothing matches' : view === 'open' ? 'Nothing waiting' : view === 'all' ? 'Nothing here yet' : 'Nothing in this month'} description={claims.length > 0 ? 'Try another filter.' : view === 'open' ? 'Approved claims are listed under their month.' : view === 'all' ? 'Claims and shifts appear here once they are sent in.' : 'Choose another month.'} />
        ) : (
          <DataTable
            className="[&_table]:min-w-[760px]"
            data={shown}
            getKey={item => item.id}
            onRowClick={item => setOpenId(item.id)}
            columns={[
              {
                key: 'what', label: 'What for', className: 'w-[36%]', render: item => (
                  <div className="min-w-0">
                    <button type="button" className="max-w-full truncate font-semibold text-[color:var(--app-text)] hover:underline" onClick={event => { event.stopPropagation(); setOpenId(item.id) }}>{item.description}</button>
                    <p className="mt-0.5 flex items-center gap-1.5 text-[12px] text-[color:var(--app-muted)]"><Tag kind={item.kind} label={item.kindTitle} /><span className="truncate">{[me.tier !== 'crew' && item.submittedBy, item.vendorName].filter(Boolean).join(', ')}</span></p>
                  </div>
                ),
              },
              { key: 'date', label: 'Date', render: item => showDate(item.claimedOn) },
              { key: 'amount', label: 'Amount', render: item => <span className="tabular-nums">{worth(item)}</span> },
              { key: 'status', label: 'Status', render: item => <div><StatusBadge {...STATUS[item.status]} />{item.waitsForYou ? <YourTurn /> : null}</div> },
              { key: 'receipt', label: 'Receipt', render: item => (item.kind === 'shift' ? '-' : item.hasReceipt ? 'Yes' : 'None') },
            ]}
          />
        )}
      {openId ? <ClaimDrawer key={openId} projectId={projectId} claimId={openId} kinds={kinds} canFlag={Boolean(me.areas.overheads?.includes('flag'))} onClose={() => setOpenId(null)} /> : null}
      {adding ? <AddClaim projectId={projectId} kinds={kinds} onClose={() => setAdding(false)} /> : null}
    </section>
  )
}

function ClaimInputs({ form, kinds, hasReceipt, file, setForm, setFile }: { form: ClaimFields; kinds: ClaimList['kinds']; hasReceipt?: boolean; file: File | null; setForm: (form: ClaimFields) => void; setFile: (file: File | null) => void }) {
  const shift = form.kind === 'shift'
  const trip = form.kind === 'conveyance' || form.kind === 'runner'
  const field = (key: keyof ClaimFields, label: string, props: { type?: string; max?: string; maxLength?: number; placeholder?: string; required?: boolean } = {}) =>
    <input aria-label={label} required className={FORM_INPUT_CLASS} value={form[key]} onChange={event => setForm({ ...form, [key]: event.target.value })} {...props} />
  return (
    <>
      <FormField label="Kind"><AppSelect ariaLabel="Kind" value={form.kind} options={kinds.map(kind => ({ value: kind.key, label: kind.title }))} onChange={kind => setForm({ ...form, kind })} /></FormField>
      <FormField label="Date" required>{field('claimedOn', 'Date', { type: 'date', max: today() })}</FormField>
      <FormField label={shift ? 'What you worked on' : 'What it was for'} required className="sm:col-span-2">{field('description', shift ? 'What you worked on' : 'What it was for', { maxLength: 500, placeholder: shift ? 'Conform of episode 2' : trip ? 'Drive A12 to the lab' : form.kind === 'outdoor' ? 'Edit setup on location' : 'Dinner for the night shift' })}</FormField>
      {trip ? <><FormField label="From" required>{field('fromPlace', 'From', { maxLength: 200 })}</FormField><FormField label="To" required>{field('toPlace', 'To', { maxLength: 200 })}</FormField></> : null}
      {shift ? <><FormField label="Started" required>{field('startsAt', 'Started', { type: 'time' })}</FormField><FormField label="Ended" required hint="After midnight is fine">{field('endsAt', 'Ended', { type: 'time' })}</FormField></> : (
        <>
          <MoneyField label="Amount" required value={form.amount} onChange={amount => setForm({ ...form, amount })} />
          <DocumentField label={hasReceipt ? 'New receipt' : 'Receipt'} hint={hasReceipt ? 'Only if the old one was wrong' : undefined} onPick={setFile} />
          {!file && !hasReceipt ? <FormField label="If there is no receipt, why?" className="sm:col-span-2">{field('noReceiptReason', 'If there is no receipt, why?', { maxLength: 500, placeholder: 'Auto rickshaw, no bill given' })}</FormField> : null}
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
    <FormModal title="Add a claim or shift" submitLabel="Send in" busy={busy} onSubmit={() => run(() => postClaimsService.add(projectId, form, file), 'Sent in.', onClose)} onClose={onClose}>
      <ClaimInputs form={form} kinds={kinds} file={file} setForm={setForm} setFile={setFile} />
    </FormModal>
  )
}

function CorrectClaim({ projectId, claim, kinds, onDone }: { projectId: string; claim: Claim; kinds: ClaimList['kinds']; onDone: () => void }) {
  const { run, busy } = usePostAction(projectId)
  const [opened] = useState(claim)
  const [form, setForm] = useState<ClaimFields>({
    kind: claim.kind, claimedOn: claim.claimedOn, description: claim.description, amount: claim.amount ? String(claim.amount) : '', fromPlace: claim.fromPlace, toPlace: claim.toPlace,
    startsAt: claim.startsAt ?? '', endsAt: claim.endsAt ?? '', noReceiptReason: claim.noReceiptReason,
  })
  const [file, setFile] = useState<File | null>(null)
  if (opened.version !== claim.version && !busy) return <ChangedMeanwhile onDone={onDone} />
  return (
    <form className="grid gap-4 sm:grid-cols-2" onSubmit={event => { event.preventDefault(); run(() => postClaimsService.correct(projectId, opened, form, file), 'Sent in again.', onDone) }}>
      <ClaimInputs form={form} kinds={kinds} hasReceipt={claim.hasReceipt} file={file} setForm={setForm} setFile={setFile} />
      <div className="sm:col-span-2"><button type="submit" className={FORM_BTN_PRIMARY} disabled={busy}>{busy ? 'Saving...' : 'Send in again'}</button></div>
    </form>
  )
}

/** Links to receipts expire, so an open drawer fetches new ones before they do. */
const LINKS_LAST = 15 * 60_000

type Action = 'edit' | 'flag' | ClaimAction
const DECISIONS: Record<ClaimAction, { label: string; noteLabel?: string; noteRequired?: boolean; hint?: string; done: string }> = {
  verify: { label: 'It is right', done: 'Checked.' },
  lock: { label: 'Approve and lock', done: 'Approved and locked.' },
  return: { label: 'Send back', noteLabel: 'What is wrong?', noteRequired: true, hint: 'They see this', done: 'Sent back.' },
  unlock: { label: 'Unlock', noteLabel: 'Why is it being unlocked?', noteRequired: true, hint: 'They see this, and have to send it in again', done: 'Unlocked and sent back.' },
}

function ClaimDrawer({ projectId, claimId, kinds, canFlag, onClose }: { projectId: string; claimId: string; kinds: ClaimList['kinds']; canFlag: boolean; onClose: () => void }) {
  const detail = useQuery({ queryKey: ['post', projectId, 'claim', claimId], queryFn: () => postClaimsService.detail(projectId, claimId), refetchInterval: LINKS_LAST })
  const [action, setAction] = useState<Action | null>(null)
  const [removing, setRemoving] = useState(false)
  const { run, busy } = usePostAction(projectId)
  const queryClient = useQueryClient()
  const done = () => setAction(null)
  if (!detail.data) return <AppDrawer open onClose={onClose} title="Claim">{detail.isError ? <ErrorState message={resolveErrorMessage(detail.error)} retry={() => void detail.refetch()} /> : <p className="text-[13px] text-[color:var(--app-muted)]">Loading...</p>}</AppDrawer>

  const { claim, receipt, sameReceipt } = detail.data
  const actions = ([
    ['verify', 'Mark as checked', claim.canVerify],
    ['lock', 'Approve', claim.canLock],
    ['return', 'Send back', claim.canReturn],
    ['unlock', 'Unlock', claim.canUnlock],
    ['edit', 'Correct it', claim.canEdit],
    ['flag', 'Flag a discrepancy', canFlag],
  ] as Array<[Action, string, boolean]>).flatMap(([value, label, allowed]) => (allowed ? [[value, label] as [Action, string]] : []))
  const active = actions.some(([value]) => value === action) ? action : null
  const decision = active && active in DECISIONS ? active as ClaimAction : null
  const removeButton = <button type="button" className={`${SMALL_BUTTON} !text-red-600 dark:!text-red-400`} onClick={() => setRemoving(true)}>Remove it</button>

  return (
    <AppDrawer open onClose={onClose} kicker={claim.kindTitle} title={claim.description} subtitle={showDate(claim.claimedOn)} isSubmitting={busy}>
      <div className="space-y-6">
        <StatusBadge {...STATUS[claim.status]} />
        {claim.note ? <p className="whitespace-pre-wrap break-words border-l-2 border-[color:var(--app-border-strong)] pl-3 text-[13px] text-[color:var(--app-text)]">{claim.note}</p> : null}
        <Facts facts={([
          [claim.kind === 'shift' ? 'Hours' : 'Amount', claim.kind === 'shift' ? `${claim.hours ?? 0} h, ${claim.startsAt} to ${claim.endsAt}` : money(claim.amount)],
          ['Sent in by', [claim.submittedBy, claim.vendorName].filter(Boolean).join(', ')],
          ['From', claim.fromPlace], ['To', claim.toPlace], ['Checked by', claim.verifiedBy],
          ['Approved', claim.lockedAt && `${claim.lockedBy ? `${claim.lockedBy}, ` : ''}${when(claim.lockedAt)}`],
        ] as Array<[string, string | null | undefined]>).filter((fact): fact is [string, string] => Boolean(fact[1]))} />
        {claim.kind !== 'shift' ? (
          <section className="space-y-1.5">
            <SectionLabel>Receipt</SectionLabel>
            {receipt ? <DocumentLink {...receipt} /> : <p className="break-words text-[13px] text-[color:var(--app-text-secondary)]">None: {claim.noReceiptReason}</p>}
            {sameReceipt.length > 0 ? <p role="alert" className="text-[13px] font-medium text-red-600 dark:text-red-400">The same file is on {sameReceipt.length === 1 ? 'another claim' : `${sameReceipt.length} other claims`}: {sameReceipt.map(other => `${other.submittedBy}, ${showDate(other.claimedOn)}`).join('; ')}.</p> : null}
          </section>
        ) : null}

        {claim.status === 'submitted' && claim.canReturn && !claim.canVerify && !claim.canLock ? <p className="text-[13px] text-[color:var(--app-text-secondary)]">The department head checks this first. Then you can approve it.</p> : null}
        {actions.length > 0 || claim.canRemove ? (
          <div className="space-y-4 border-y border-[color:var(--app-border)] py-4">
            <ActionButtons actions={actions} active={active} onPick={setAction} />
            {active === 'edit' ? <><CorrectClaim projectId={projectId} claim={claim} kinds={kinds} onDone={done} />{removeButton}</> : null}
            {!claim.canEdit && claim.canRemove ? removeButton : null}
            {active === 'flag' ? <DecisionForm seen="flag" label="Raise flag" noteLabel="What looks wrong?" noteRequired noteMax={1400} busy={busy} onDone={done} onSubmit={note => run(() => postService.raiseFlag(projectId, { area: 'overheads', note: `${claim.description} (${claim.submittedBy}, ${showDate(claim.claimedOn)}): ${note}` }), 'Flag raised for the Post admins.', done)} /> : null}
            {decision ? (DECISIONS[decision].noteRequired
              ? <DecisionForm
                  key={decision}
                  seen={`${claim.status} ${claim.version}`}
                  {...DECISIONS[decision]}
                  noteMax={2000}
                  busy={busy}
                  onDone={done}
                  onSubmit={note =>
                    run(async () => {
                      await postClaimsService.decide(projectId, claim, decision, note)
                      if (decision === 'unlock') {
                        await Promise.all([
                          queryClient.invalidateQueries({ queryKey: ['project-planning', projectId] }),
                          queryClient.invalidateQueries({ queryKey: ['reports-summary', projectId] }),
                          queryClient.invalidateQueries({ queryKey: ['projects'] }),
                        ])
                      }
                    }, DECISIONS[decision].done, done)
                  }
                />
              : <button
                  type="button"
                  className={FORM_BTN_PRIMARY}
                  disabled={busy}
                  onClick={() =>
                    run(async () => {
                      await postClaimsService.decide(projectId, claim, decision, '')
                      if (decision === 'lock') {
                        await Promise.all([
                          queryClient.invalidateQueries({ queryKey: ['project-planning', projectId] }),
                          queryClient.invalidateQueries({ queryKey: ['reports-summary', projectId] }),
                          queryClient.invalidateQueries({ queryKey: ['projects'] }),
                        ])
                      }
                    }, DECISIONS[decision].done, done)
                  }
                >
                  {busy ? 'Saving...' : DECISIONS[decision].label}
                </button>) : null}
          </div>
        ) : null}
      </div>
      <ConfirmAppModal open={removing} title="Remove this?" message="It leaves the list. The audit trail keeps a record of it." confirmLabel="Remove" isSubmitting={busy} onClose={() => setRemoving(false)} onConfirm={() => run(() => postClaimsService.remove(projectId, claim.id), 'Removed.', onClose)} />
    </AppDrawer>
  )
}
