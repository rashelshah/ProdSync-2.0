import { useQuery } from '@tanstack/react-query'
import { Plus, Sparkles, X } from 'lucide-react'
import { useState } from 'react'
import { AppDrawer, ConfirmAppModal, FormField } from '@/components/shared/AppModal'
import { AppSelect } from '@/components/shared/AppSelect'
import { DataTable } from '@/components/shared/DataTable'
import { FORM_BTN_PRIMARY, FORM_BTN_SECONDARY, FORM_INPUT_CLASS, FORM_TEXTAREA_CLASS } from '@/components/shared/formClasses'
import { StatusBadge } from '@/components/shared/StatusBadge'
import { EmptyState, ErrorState, LoadingState } from '@/components/system/SystemStates'
import { resolveErrorMessage, showError } from '@/lib/toast'
import { ActionButtons, DecisionForm, Facts, FileLocation, FormModal, Heading, LogLine, SectionLabel, SMALL_BUTTON, VersionForm } from '@/modules/post/components/parts'
import { IssueTags, Tag } from '@/modules/post/components/Tag'
import { changedFields, showDate, today, USUAL_DELIVERABLES, when } from '@/modules/post/format'
import { postQueries } from '@/modules/post/queries'
import { usePostAction } from '@/modules/post/usePostAction'
import type { PostOverview } from '@/services/post.service'
import { postDeliveryService, type Deliverable, type DeliverableAction, type DeliverableEvent, type DeliverableList, type DeliverableStatus, type QcIssue, type QcIssueCategory, type Severity } from '@/services/postDelivery.service'
import { getPostFormatMeta, type ProductionFormat } from '@/utils/postFormats'

const ISSUE_CATEGORIES: QcIssueCategory[] = ['Video', 'Audio', 'Subtitles', 'Sync', 'S&P', 'Other']

const STATUS: Record<DeliverableStatus, { label: string; variant: 'idle' | 'info' | 'pending' | 'flagged' | 'approved' }> = {
  waiting: { label: 'No file yet', variant: 'idle' },
  uploaded: { label: 'Ready to submit', variant: 'info' },
  in_qc: { label: 'With QC', variant: 'pending' },
  changes: { label: 'Needs fixing', variant: 'flagged' },
  passed: { label: 'Passed QC', variant: 'approved' },
}
const SEVERITY: Record<Severity, { label: string; variant: 'critical' | 'warning' | 'idle' }> = {
  critical: { label: 'Critical', variant: 'critical' },
  major: { label: 'Major', variant: 'warning' },
  minor: { label: 'Minor', variant: 'idle' },
}
const EVENTS: Record<DeliverableEvent['kind'], string> = { version: 'added', submitted: 'submitted to QC', passed: 'passed QC', rejected: 'rejected by QC', reopened: 'reopened' }

const isOverdue = (item: Deliverable) => Boolean(item.dueDate && item.dueDate < today() && item.status !== 'passed')
const openIssues = (item: Deliverable) => (['critical', 'major', 'minor'] as const).flatMap(severity => (item.openIssues[severity] ? [`${item.openIssues[severity]} ${severity}`] : [])).join(', ')

export function DeliveryTab({ projectId, me, productionFormat }: { projectId: string; me: PostOverview['me']; productionFormat?: ProductionFormat }) {
  const isVendor = me.tier === 'vendor'
  const formatMeta = getPostFormatMeta(productionFormat)
  const [unitId, setUnitId] = useState('')
  const [status, setStatus] = useState('')
  const [openId, setOpenId] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const { run, busy } = usePostAction(projectId)
  const list = useQuery(postQueries.deliverables(projectId))

  if (list.isLoading) return <LoadingState message="Loading the delivery checklist..." />
  if (!list.data) return <ErrorState message={resolveErrorMessage(list.error)} retry={() => void list.refetch()} />
  const { units, kinds, vendors } = list.data
  const deliverables = list.data.deliverables.filter(item => !unitId || item.unitId === unitId)
  const showsVendors = deliverables.some(item => item.vendorName)
  const shown = deliverables.filter(item => !status || item.status === status)
  const passed = deliverables.filter(item => item.status === 'passed').length
  const seedTargetUnit = unitId || units[0]?.id || ''
  const canSeedPreset = Boolean(kinds && seedTargetUnit && (me.isOwner || me.tier === 'admin' || me.role === 'executive_producer'))

  return (
    <section className="space-y-5">
      <Heading title={isVendor ? 'Your deliverables' : 'Delivery checklist'} note={deliverables.length > 0 ? `${passed} of ${deliverables.length} passed QC.` : 'What the platform or distributor has to receive, and whether it passed QC.'}>
        <div className="flex flex-wrap gap-2">
          {canSeedPreset ? (
            <button
              type="button"
              className={FORM_BTN_SECONDARY}
              disabled={busy}
              onClick={() =>
                run(
                  () => postDeliveryService.seedPreset(projectId, seedTargetUnit),
                  `${formatMeta.label} starter deliverables synced.`,
                )
              }
            >
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Seed {formatMeta.label} pack</span>
            </button>
          ) : null}
          {kinds && units.length > 0 ? <button type="button" className={FORM_BTN_PRIMARY} onClick={() => setAdding(true)}><Plus className="h-4 w-4" aria-hidden="true" />Add deliverables</button> : null}
        </div>
      </Heading>
      {deliverables.length > 0 || unitId ? (
        <div className="flex flex-wrap gap-2">
          {units.length > 1 ? <div className="w-full sm:w-64"><AppSelect ariaLabel={formatMeta.unitSingular} value={unitId} options={[{ value: '', label: `All ${formatMeta.unitPlural.toLowerCase()}` }, ...units.map(unit => ({ value: unit.id, label: unit.label }))]} onChange={setUnitId} /></div> : null}
          <div className="w-full sm:w-48"><AppSelect ariaLabel="Status" value={status} options={[{ value: '', label: 'Any status' }, ...Object.entries(STATUS).map(([value, { label }]) => ({ value, label }))]} onChange={setStatus} /></div>
        </div>
      ) : null}

      {deliverables.length === 0 ? (
        <EmptyState icon="movie" title={isVendor ? 'Nothing assigned yet' : 'Nothing on the checklist yet'} description={isVendor ? 'Deliverables appear here once the production assigns them to you.' : units.length === 0 ? 'Add an episode or reel first.' : kinds ? 'Add what the platform asked for.' : 'A Post admin adds what the platform asked for.'} />
      ) : shown.length === 0 ? <EmptyState icon="movie" title="Nothing matches" description="Try another status." /> : (
        <DataTable
          className="[&_table]:min-w-[800px]"
          data={shown}
          getKey={item => item.id}
          onRowClick={item => setOpenId(item.id)}
          columns={[
            {
              key: 'name', label: 'Deliverable', className: 'w-[32%]', render: item => (
                <div className="min-w-0">
                  <button type="button" className="max-w-full truncate font-semibold text-[color:var(--app-text)] hover:underline" onClick={event => { event.stopPropagation(); setOpenId(item.id) }}>{item.name}</button>
                  <p className="mt-0.5 flex items-center gap-1.5 text-[12px] text-[color:var(--app-muted)]" title={item.spec}><Tag kind={item.kind} label={item.kindTitle} /><span className="truncate">{item.spec}</span></p>
                </div>
              ),
            },
            { key: 'unit', label: 'For', render: item => <span className="block truncate" title={item.unitLabel ?? undefined}>{item.unitLabel ?? 'A removed episode'}</span> },
            ...(showsVendors ? [{ key: 'vendor', label: 'With', render: (item: Deliverable) => <span className="block truncate">{item.vendorName ?? 'In-house'}</span> }] : []),
            { key: 'status', label: 'Status', className: 'w-[20%]', render: item => <div className="flex flex-wrap gap-1.5" title={openIssues(item) ? `${openIssues(item)} open` : undefined}><StatusBadge {...STATUS[item.status]} /><IssueTags issues={item.openIssues} /></div> },
            { key: 'version', label: 'Version', className: 'w-[10%]', render: item => (item.version ? `v${item.version}` : '-') },
            { key: 'due', label: 'Due', render: item => (isOverdue(item) ? <span className="font-medium text-red-600 dark:text-red-400">{showDate(item.dueDate)}, overdue</span> : item.dueDate ? showDate(item.dueDate) : '-') },
          ]}
        />
      )}

      {openId ? <DeliverableDrawer key={openId} projectId={projectId} itemId={openId} options={list.data} isVendor={isVendor} onClose={() => setOpenId(null)} /> : null}
      {adding && kinds ? <AddDeliverables projectId={projectId} units={units} kinds={kinds} vendors={vendors ?? []} unitId={unitId} onClose={() => setAdding(false)} /> : null}
    </section>
  )
}

const vendorOptions = (vendors: Array<{ id: string; name: string }>, current?: string | null) => [
  { value: '', label: 'In-house' }, ...vendors.map(vendor => ({ value: vendor.id, label: vendor.name })),
  // Someone since removed still has to be shown as the current choice.
  ...(current && !vendors.some(vendor => vendor.id === current) ? [{ value: current, label: 'Former vendor' }] : []),
]
const BLANK = { kind: 'picture_master', name: '', spec: '' }

function AddDeliverables({ projectId, units, kinds, vendors, unitId, onClose }: { projectId: string; units: DeliverableList['units']; kinds: NonNullable<DeliverableList['kinds']>; vendors: NonNullable<DeliverableList['vendors']>; unitId: string; onClose: () => void }) {
  const { run, busy } = usePostAction(projectId)
  const [picked, setPicked] = useState(unitId ? [unitId] : units.map(unit => unit.id))
  const [rows, setRows] = useState([BLANK])
  const [dueDate, setDueDate] = useState<string | null>(null)
  const [vendorId, setVendorId] = useState('')
  const change = (index: number, field: Partial<typeof BLANK>) => setRows(rows.map((row, at) => (at === index ? { ...row, ...field } : row)))
  const total = rows.length * picked.length
  const save = () => {
    if (picked.length === 0) return showError('Choose at least one episode or reel.')
    run(() => postDeliveryService.add(projectId, { unitIds: picked, items: rows, dueDate, vendorId: vendorId || null }), total === 1 ? `${rows[0].name} added.` : `${total} deliverables added.`, onClose)
  }
  return (
    <FormModal title="Add deliverables" subtitle="The same list is added to every episode or reel you tick." submitLabel={total > 1 ? `Add ${total} deliverables` : 'Add'} busy={busy} onSubmit={save} onClose={onClose}>
      <fieldset className="sm:col-span-2">
        <legend className="mb-1.5 text-xs font-medium text-[color:var(--app-text-secondary)]">For</legend>
        <div className="flex max-h-32 flex-wrap gap-x-5 gap-y-1.5 overflow-y-auto">
          {units.map(unit => <label key={unit.id} className="flex items-center gap-2 text-[13px] text-[color:var(--app-text)]"><input type="checkbox" checked={picked.includes(unit.id)} onChange={event => setPicked(event.target.checked ? [...picked, unit.id] : picked.filter(key => key !== unit.id))} />{unit.label}</label>)}
        </div>
      </fieldset>
      <div className="space-y-4 sm:col-span-2">
        {rows.map((row, index) => (
          <div key={index} className="space-y-2 border-t border-[color:var(--app-border)] pt-3">
            <div className="flex items-start gap-2">
              <div className="grid flex-1 gap-2 sm:grid-cols-2">
                <input aria-label={`Name ${index + 1}`} required maxLength={160} placeholder="Name" className={FORM_INPUT_CLASS} value={row.name} onChange={event => change(index, { name: event.target.value })} />
                <AppSelect ariaLabel={`Kind ${index + 1}`} value={row.kind} options={kinds.map(kind => ({ value: kind.key, label: kind.title }))} onChange={kind => change(index, { kind })} />
              </div>
              {rows.length > 1 ? <button type="button" aria-label={`Leave out ${row.name || `line ${index + 1}`}`} className={`${FORM_BTN_SECONDARY} !px-2.5`} onClick={() => setRows(rows.filter((_, at) => at !== index))}><X className="h-3.5 w-3.5" /></button> : null}
            </div>
            <input aria-label={`Spec ${index + 1}`} maxLength={4000} placeholder="Spec, such as resolution, loudness or aspect ratio" className={FORM_INPUT_CLASS} value={row.spec} onChange={event => change(index, { spec: event.target.value })} />
          </div>
        ))}
        <div className="flex flex-wrap gap-2">
          <button type="button" className={SMALL_BUTTON} onClick={() => setRows([...rows, BLANK])}><Plus className="h-3.5 w-3.5" aria-hidden="true" />Another line</button>
          <button type="button" className={SMALL_BUTTON} onClick={() => setRows([...rows.filter(row => row.name.trim()), ...USUAL_DELIVERABLES.filter(item => !rows.some(row => row.name.trim().toLowerCase() === item.name.toLowerCase())).map(item => ({ ...item, spec: '' }))])}>Fill in the usual list</button>
        </div>
      </div>
      <FormField label="Due" hint="Optional"><input aria-label="Due" type="date" className={FORM_INPUT_CLASS} value={dueDate ?? ''} onChange={event => setDueDate(event.target.value || null)} /></FormField>
      <FormField label="Who makes it?"><AppSelect ariaLabel="Who makes it?" value={vendorId} options={vendorOptions(vendors)} onChange={setVendorId} /></FormField>
    </FormModal>
  )
}

function EditDeliverable({ projectId, item, options, onDone }: { projectId: string; item: Deliverable; options: DeliverableList; onDone: () => void }) {
  const { run, busy } = usePostAction(projectId)
  const [original] = useState({ unitId: item.unitId, kind: item.kind, name: item.name, spec: item.spec, dueDate: item.dueDate, vendorId: item.vendorId ?? null })
  const [form, setForm] = useState(original)
  const locked = item.canReopen
  return (
    <form className="grid gap-4 sm:grid-cols-2" onSubmit={event => { event.preventDefault(); run(() => postDeliveryService.update(projectId, item.id, changedFields(original, form)), `${form.name} saved.`, onDone) }}>
      {locked ? <p className="text-[13px] text-[color:var(--app-muted)] sm:col-span-2">QC has judged it by these details, so only the due date can change. Reopen it to change the rest.</p> : (
        <>
          <FormField label="Name" required className="sm:col-span-2"><input aria-label="Name" required maxLength={160} className={FORM_INPUT_CLASS} value={form.name} onChange={event => setForm({ ...form, name: event.target.value })} /></FormField>
          <FormField label="Kind"><AppSelect ariaLabel="Kind" value={form.kind} options={(options.kinds ?? []).map(kind => ({ value: kind.key, label: kind.title }))} onChange={kind => setForm({ ...form, kind })} /></FormField>
          <FormField label="Episode or reel"><AppSelect ariaLabel="Episode or reel" value={form.unitId} options={options.units.map(unit => ({ value: unit.id, label: unit.label }))} onChange={unitId => setForm({ ...form, unitId })} /></FormField>
          <FormField label="Spec" hint="Vendors see this" className="sm:col-span-2"><textarea aria-label="Spec" maxLength={4000} className={FORM_TEXTAREA_CLASS} value={form.spec} onChange={event => setForm({ ...form, spec: event.target.value })} /></FormField>
          <FormField label="Who makes it?"><AppSelect ariaLabel="Who makes it?" value={form.vendorId ?? ''} options={vendorOptions(options.vendors ?? [], original.vendorId)} onChange={value => setForm({ ...form, vendorId: value || null })} /></FormField>
        </>
      )}
      <FormField label="Due" hint="Optional"><input aria-label="Due" type="date" className={FORM_INPUT_CLASS} value={form.dueDate ?? ''} onChange={event => setForm({ ...form, dueDate: event.target.value || null })} /></FormField>
      <div className="flex gap-2.5 sm:col-span-2">
        <button type="submit" className={FORM_BTN_PRIMARY} disabled={busy}>{busy ? 'Saving...' : 'Save'}</button>
        <button type="button" className={FORM_BTN_SECONDARY} disabled={busy} onClick={onDone}>Cancel</button>
      </div>
    </form>
  )
}

type Action = 'version' | 'issue' | 'edit' | DeliverableAction
const DECISIONS: Record<DeliverableAction, { label: string; noteLabel?: string; noteRequired?: boolean; done: string }> = {
  submit: { label: 'Submit to QC', done: 'is with QC.' },
  pass: { label: 'Pass', done: 'passed QC.' },
  reject: { label: 'Reject', noteLabel: 'What is wrong?', done: 'sent back.' },
  reopen: { label: 'Reopen', noteLabel: 'Why is it being reopened?', noteRequired: true, done: 'reopened.' },
}

function DeliverableDrawer({ projectId, itemId, options, isVendor, onClose }: { projectId: string; itemId: string; options: DeliverableList; isVendor: boolean; onClose: () => void }) {
  const detail = useQuery({ queryKey: ['post', projectId, 'deliverable', itemId], queryFn: () => postDeliveryService.detail(projectId, itemId) })
  const [action, setAction] = useState<Action | null>(null)
  const [removing, setRemoving] = useState(false)
  const { run, busy } = usePostAction(projectId)
  const done = () => setAction(null)
  if (!detail.data) {
    return <AppDrawer open onClose={onClose} title="Deliverable">{detail.isError ? <ErrorState message={resolveErrorMessage(detail.error)} retry={() => void detail.refetch()} /> : <p className="text-[13px] text-[color:var(--app-muted)]">Loading...</p>}</AppDrawer>
  }

  const { deliverable: item, events, issues } = detail.data
  const open = issues.filter(issue => !issue.closed)
  const holdsBack = open.some(issue => issue.severity !== 'minor')
  const actions: Array<[Action, string]> = [
    ...(item.canUpload ? [['version', 'Add version'] as [Action, string]] : []),
    ...(item.canSubmit ? [['submit', 'Submit to QC'] as [Action, string]] : []),
    ...(item.canJudge ? [['issue', 'Log issue'], ...(holdsBack ? [] : [['pass', 'Pass']]), ['reject', 'Reject']] as Array<[Action, string]> : []),
    ...(item.canReopen ? [['reopen', 'Reopen'] as [Action, string]] : []),
    ...(item.canManage ? [['edit', 'Edit'] as [Action, string]] : []),
  ]
  const decision = action && action in DECISIONS ? action as DeliverableAction : null

  return (
    <AppDrawer open onClose={onClose} kicker={item.kindTitle} title={item.name} subtitle={item.unitLabel ?? undefined} isSubmitting={busy}>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center gap-2"><StatusBadge {...STATUS[item.status]} />{item.version ? <span className="text-[13px] text-[color:var(--app-muted)]">Version {item.version}</span> : null}</div>
        <Facts facts={[['Due', `${showDate(item.dueDate)}${isOverdue(item) ? ' (overdue)' : ''}`], ...(item.vendorName !== undefined ? [['With', item.vendorName ?? 'In-house'] as [string, string]] : [])]} />
        {item.spec ? <section className="space-y-1.5"><SectionLabel>Spec</SectionLabel><p className="whitespace-pre-wrap break-words text-[13.5px] text-[color:var(--app-text-secondary)]">{item.spec}</p></section> : null}
        {item.ownWork ? <p className="text-[13px] text-[color:var(--app-text-secondary)]">You added or submitted this version, so someone else has to check it.</p> : null}

        {actions.length > 0 ? (
          <div className="space-y-4 border-y border-[color:var(--app-border)] py-4">
            <ActionButtons actions={actions} active={action} onPick={setAction} />
            {item.canJudge && holdsBack ? <p className="text-[12.5px] text-[color:var(--app-muted)]">It can pass once every Critical and Major issue is closed.</p> : null}
            {action === 'version' ? <VersionForm submitLabel="Add version" busy={busy} onSubmit={version => run(() => postDeliveryService.addVersion(projectId, item.id, version), 'Version added. The head of department submits it to QC.', done)} /> : null}
            {action === 'issue' ? <IssueForm projectId={projectId} item={item} vendorSees={Boolean(item.vendorId)} /> : null}
            {action === 'edit' ? <EditDeliverable projectId={projectId} item={item} options={options} onDone={done} /> : null}
            {decision ? (
              <DecisionForm
                key={decision}
                seen={`${item.status} ${item.version}`}
                {...DECISIONS[decision]}
                noteRequired={DECISIONS[decision].noteRequired || (decision === 'reject' && open.length === 0)}
                hint={item.vendorId ? 'The vendor sees this' : undefined}
                busy={busy}
                onDone={done}
                onSubmit={note => run(() => postDeliveryService.decide(projectId, item, decision, note), `${item.name} ${DECISIONS[decision].done}`, done)}
              />
            ) : null}
            {action === 'edit' ? <button type="button" className={`${SMALL_BUTTON} !text-red-600 dark:!text-red-400`} onClick={() => setRemoving(true)}>Remove from the checklist</button> : null}
          </div>
        ) : null}

        <section className="space-y-2">
          <SectionLabel>QC issues</SectionLabel>
          {issues.length === 0 ? <p className="text-[13px] text-[color:var(--app-muted)]">{isVendor ? 'Nothing to fix.' : 'None logged.'}</p> : <ol className="space-y-3">{[...open, ...issues.filter(issue => issue.closed)].map(issue => <IssueLine key={issue.id} projectId={projectId} item={item} issue={issue} />)}</ol>}
        </section>
        <section className="space-y-2">
          <SectionLabel>History</SectionLabel>
          {events.length === 0 ? <p className="text-[13px] text-[color:var(--app-muted)]">Nothing has happened yet.</p> : (
            <ol className="space-y-3">
              {events.map(event => (
                <LogLine key={event.id} title={`Version ${event.version} ${EVENTS[event.kind]}`} note={`${event.author.name}${event.author.role ? `, ${event.author.role}` : ''}. ${when(event.createdAt)}`}>
                  <FileLocation link={event.link} checksum={event.checksum} />
                  {event.body ? <p className="whitespace-pre-wrap break-words text-[13px] text-[color:var(--app-text-secondary)]">{event.body}</p> : null}
                </LogLine>
              ))}
            </ol>
          )}
        </section>
      </div>
      <ConfirmAppModal
        open={removing}
        title={`Remove ${item.name}?`}
        message="It leaves the checklist, so a final delivery that was signed off has to be signed again. The audit trail keeps a record."
        confirmLabel="Remove"
        isSubmitting={busy}
        onClose={() => setRemoving(false)}
        onConfirm={() => run(() => postDeliveryService.remove(projectId, item.id), `${item.name} removed.`, onClose)}
      />
    </AppDrawer>
  )
}

/** Stays open after saving: QC usually logs several in a row. */
function IssueForm({ projectId, item, vendorSees }: { projectId: string; item: Deliverable; vendorSees: boolean }) {
  const { run, busy } = usePostAction(projectId)
  const [form, setForm] = useState<{ timecode: string; severity: Severity; category: QcIssueCategory | ''; note: string }>({ timecode: '', severity: 'major', category: '', note: '' })
  return (
    <form className="grid gap-4 sm:grid-cols-2" onSubmit={event => { event.preventDefault(); run(() => postDeliveryService.logIssue(projectId, item, { timecode: form.timecode, severity: form.severity, category: form.category || null, note: form.note }), 'Issue logged.', () => setForm({ ...form, timecode: '', note: '' })) }}>
      <FormField label="Timecode" required hint="Frames are optional"><input aria-label="Timecode" required maxLength={11} pattern="\d{2}:[0-5]\d:[0-5]\d([:;]\d{2})?" title="HH:MM:SS, or HH:MM:SS:FF with frames" placeholder="00:14:22" className={`${FORM_INPUT_CLASS} font-mono`} value={form.timecode} onChange={event => setForm({ ...form, timecode: event.target.value })} /></FormField>
      <FormField label="Severity"><AppSelect ariaLabel="Severity" value={form.severity} options={(Object.keys(SEVERITY) as Severity[]).map(value => ({ value, label: SEVERITY[value].label, description: value === 'minor' ? 'Does not hold back a pass' : 'Has to be closed before it can pass' }))} onChange={value => setForm({ ...form, severity: value as Severity })} /></FormField>
      <FormField label="Category" hint="Optional" className="sm:col-span-2">
        <AppSelect
          ariaLabel="Category"
          value={form.category}
          options={[{ value: '', label: 'General' }, ...ISSUE_CATEGORIES.map(c => ({ value: c, label: c }))]}
          onChange={value => setForm({ ...form, category: value as QcIssueCategory | '' })}
        />
      </FormField>
      <FormField label="What is wrong?" required hint={vendorSees ? 'The vendor sees this' : undefined} className="sm:col-span-2"><textarea aria-label="What is wrong?" required maxLength={2000} placeholder="Dead pixel, audio pop..." className={FORM_TEXTAREA_CLASS} value={form.note} onChange={event => setForm({ ...form, note: event.target.value })} /></FormField>
      <div className="sm:col-span-2"><button type="submit" className={FORM_BTN_PRIMARY} disabled={busy}>{busy ? 'Saving...' : 'Log issue'}</button></div>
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
          <span className="font-mono">{issue.timecode}</span>
          <StatusBadge {...(issue.closed ? { variant: 'completed' as const, label: `Closed ${issue.severity}` } : SEVERITY[issue.severity])} />
          {issue.category ? <StatusBadge variant="idle" label={issue.category} /> : null}
        </>
      }
      note={issue.closed ? `Closed by ${issue.closed.by} on version ${issue.closed.version}${issue.closed.note ? `: ${issue.closed.note}` : ''}` : `Version ${issue.version}, ${issue.loggedBy}. ${when(issue.createdAt)}`}
    >
      <p className="whitespace-pre-wrap break-words text-[13px] text-[color:var(--app-text-secondary)]">{issue.note}</p>
      {item.canJudge && !issue.closed ? (closing ? (
        <form className="flex flex-wrap gap-2 py-1" onSubmit={event => { event.preventDefault(); run(() => postDeliveryService.closeIssue(projectId, item.id, issue.id, note), 'Issue closed.') }}>
          <input aria-label="How was it settled?" maxLength={2000} placeholder="How was it settled? (optional)" className={`${FORM_INPUT_CLASS} sm:!w-64`} value={note} onChange={event => setNote(event.target.value)} />
          <button type="submit" className={FORM_BTN_PRIMARY} disabled={busy}>Close issue</button>
          <button type="button" className={FORM_BTN_SECONDARY} disabled={busy} onClick={() => setClosing(false)}>Cancel</button>
        </form>
      ) : <button type="button" className={SMALL_BUTTON} aria-label={`Close issue at ${issue.timecode}`} onClick={() => setClosing(true)}>Close</button>) : null}
    </LogLine>
  )
}
