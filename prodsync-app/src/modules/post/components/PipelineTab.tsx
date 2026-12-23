import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Plus } from 'lucide-react'
import { useState } from 'react'
import { AppDrawer, FormField } from '@/components/shared/AppModal'
import { AppSelect } from '@/components/shared/AppSelect'
import { DataTable } from '@/components/shared/DataTable'
import { FORM_BTN_PRIMARY, FORM_BTN_SECONDARY, FORM_INPUT_CLASS, FORM_TEXTAREA_CLASS } from '@/components/shared/formClasses'
import { StatusBadge } from '@/components/shared/StatusBadge'
import { TablePagination } from '@/components/shared/TablePagination'
import { EmptyState, ErrorState, LoadingState } from '@/components/system/SystemStates'
import { resolveErrorMessage, showError } from '@/lib/toast'
import { FormModal, Heading, LogLine, SearchInput, SectionLabel, SMALL_BUTTON } from '@/modules/post/components/parts'
import { changedFields, isWebLink, parseCodes, showDate, today, when } from '@/modules/post/format'
import { usePostAction } from '@/modules/post/usePostAction'
import type { PostOverview } from '@/services/post.service'
import { postPipelineService, type PipelineFilters, type PipelineOptions, type PipelinePage, type PostStage, type PostTask, type TaskEvent, type TaskFields, type TaskStatus } from '@/services/postWork.service'

const PAGE = 100
const STAGES: Array<[PostStage, string]> = [['editorial', 'Editorial'], ['vfx', 'VFX'], ['di', 'DI'], ['sound', 'Sound & Music']]
const STATUS: Record<TaskStatus, { label: string; variant: 'idle' | 'info' | 'pending' | 'flagged' | 'approved' | 'warning' }> = {
  not_started: { label: 'Not started', variant: 'idle' },
  in_progress: { label: 'In progress', variant: 'info' },
  in_review: { label: 'In review', variant: 'pending' },
  changes_requested: { label: 'Changes requested', variant: 'flagged' },
  approved: { label: 'Approved', variant: 'approved' },
  on_hold: { label: 'On hold', variant: 'warning' },
  omitted: { label: 'Omitted', variant: 'idle' },
}
const STATUS_OPTIONS = [{ value: '', label: 'Any status' }, ...(Object.keys(STATUS) as TaskStatus[]).map(value => ({ value, label: STATUS[value].label }))]
const NO_FILTERS: PipelineFilters = { stage: '', status: '', unitId: '', mine: '', search: '' }

const isOverdue = (task: PostTask) => Boolean(task.dueDate && task.dueDate < today() && !['approved', 'omitted', 'on_hold'].includes(task.status))

export function PipelineTab({ projectId, me }: { projectId: string; me: PostOverview['me'] }) {
  const isVendor = me.tier === 'vendor'
  const canHaveWork = ['admin', 'dept_head', 'crew'].includes(me.tier)
  const [filters, setFilters] = useState(NO_FILTERS)
  const [page, setPage] = useState(1)
  const [openId, setOpenId] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const list = useQuery({
    queryKey: ['post', projectId, 'pipeline', filters, page],
    queryFn: () => postPipelineService.list(projectId, filters, (page - 1) * PAGE),
    placeholderData: keepPreviousData,
  })
  const filter = (change: Partial<PipelineFilters>) => { setFilters(current => ({ ...current, ...change })); setPage(1) }

  if (list.isLoading) return <LoadingState message="Loading the pipeline..." />
  if (!list.data) return <ErrorState message={resolveErrorMessage(list.error)} retry={() => void list.refetch()} />
  const { tasks, total, counts, kinds, units } = list.data
  // The last item of the last page can go away while someone is on it.
  if (page > 1 && tasks.length === 0 && !list.isPlaceholderData) setPage(1)
  const stages = STAGES.filter(([stage]) => !isVendor || counts[stage].total > 0)
  const filtered = Object.values(filters).some(Boolean)
  const showsPeople = tasks.some(task => task.vendorName !== undefined)

  return (
    <section className="space-y-5">
      <Heading title={isVendor ? 'Your shots' : 'Pipeline'} note={isVendor ? 'Everything the production has given you.' : 'Every cut, shot and mix, from first assembly to approval.'}>
        {kinds.length > 0 ? <button type="button" className={FORM_BTN_PRIMARY} onClick={() => setAdding(true)}><Plus className="h-4 w-4" aria-hidden="true" />Add work</button> : null}
      </Heading>

      {stages.length > 0 ? (
        <div className="grid grid-cols-2 gap-x-6 gap-y-4 lg:grid-cols-4">
          {stages.map(([stage, label]) => {
            const { total: all, approved, inReview } = counts[stage]
            const active = filters.stage === stage
            return (
              <button key={stage} type="button" aria-pressed={active} onClick={() => filter({ stage: active ? '' : stage })} className={`flex flex-col justify-start space-y-1.5 border-t-2 px-1 py-2.5 text-left transition-colors hover:bg-[color:var(--app-surface-muted)] ${active ? 'border-[color:var(--app-accent)]' : 'border-[color:var(--app-border)]'}`}>
                <span className="block text-[13px] font-semibold text-[color:var(--app-text)]">{label}</span>
                <span className="block h-1.5 overflow-hidden rounded-full bg-[color:var(--app-surface-muted)]"><span className="block h-full rounded-full bg-emerald-500" style={{ width: `${all ? (approved / all) * 100 : 0}%` }} /></span>
                <span className="block text-[12px] tabular-nums text-[color:var(--app-muted)]">{all === 0 ? 'Nothing yet' : `${approved} of ${all} approved${inReview ? `, ${inReview} in review` : ''}`}</span>
              </button>
            )
          })}
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        <SearchInput label="Search code, title, scene" onSearch={search => filter({ search })} />
        <div className="w-full sm:w-48"><AppSelect ariaLabel="Status" value={filters.status} options={STATUS_OPTIONS} onChange={status => filter({ status })} /></div>
        {units.length > 1 ? <div className="w-full sm:w-48"><AppSelect ariaLabel="Episode or reel" value={filters.unitId} options={[{ value: '', label: 'All episodes and reels' }, ...units.map(unit => ({ value: unit.id, label: unit.label }))]} onChange={unitId => filter({ unitId })} /></div> : null}
        {canHaveWork ? <button type="button" aria-pressed={Boolean(filters.mine)} className={`${FORM_BTN_SECONDARY} ${filters.mine ? '!border-[color:var(--app-accent)] !text-[color:var(--app-accent)]' : ''}`} onClick={() => filter({ mine: filters.mine ? '' : '1' })}>Given to me</button> : null}
      </div>

      {tasks.length === 0 ? (
        <EmptyState icon="movie" title={filtered ? 'Nothing matches' : isVendor ? 'Nothing assigned yet' : 'Nothing in the pipeline yet'} description={filtered ? 'Try another search or filter.' : isVendor ? 'Shots appear here as soon as the production assigns them to you.' : kinds.length > 0 ? 'Add a cut, a list of shots or a mix.' : 'Department heads add the work.'} />
      ) : (
        <>
          <DataTable
            className="[&_table]:min-w-[900px]"
            data={tasks}
            getKey={task => task.id}
            onRowClick={task => setOpenId(task.id)}
            columns={[
              {
                key: 'code', label: 'Work', className: 'w-[23%]', render: task => (
                  <div className="min-w-0">
                    <button type="button" className="max-w-full truncate font-semibold text-[color:var(--app-text)] hover:underline" onClick={event => { event.stopPropagation(); setOpenId(task.id) }}>{task.code}</button>
                    <p className="truncate text-[12px] text-[color:var(--app-muted)]" title={task.title}>{task.kindTitle}{task.title ? `: ${task.title}` : ''}</p>
                  </div>
                ),
              },
              {
                key: 'scene', label: 'Belongs to', className: 'w-[17%]', render: task => (
                  <div className="min-w-0">
                    {task.unitLabel || !task.sceneNumber ? <p className="truncate">{task.unitLabel ?? '-'}</p> : null}
                    {task.sceneNumber ? <p className="truncate text-[12px] text-[color:var(--app-muted)]">Scene {task.sceneNumber}{task.sceneGone ? ', cut from script' : ''}</p> : null}
                  </div>
                ),
              },
              ...(showsPeople ? [{ key: 'who', label: 'With', render: (task: PostTask) => <span className="block truncate">{task.vendorName ?? task.assigneeName ?? 'Nobody yet'}</span> }] : []),
              { key: 'status', label: 'Status', className: 'w-[21%]', render: task => <StatusBadge {...STATUS[task.status]} /> },
              { key: 'version', label: 'Version', className: 'w-[10%]', render: task => (task.version ? `v${task.version}` : '-') },
              { key: 'due', label: 'Due', render: task => (isOverdue(task) ? <span className="font-medium text-red-600 dark:text-red-400">{showDate(task.dueDate)}, overdue</span> : task.dueDate ? showDate(task.dueDate) : '-') },
            ]}
          />
          {total > PAGE ? <TablePagination page={page} pageSize={PAGE} totalItems={total} onPageChange={setPage} itemLabel="items" /> : null}
        </>
      )}

      {openId ? <TaskDrawer key={openId} projectId={projectId} taskId={openId} onClose={() => setOpenId(null)} /> : null}
      {adding ? <AddWork projectId={projectId} kinds={kinds} stage={filters.stage} onClose={() => setAdding(false)} /> : null}
    </section>
  )
}

const useOptions = (projectId: string) => useQuery({ queryKey: ['post', projectId, 'pipeline-options'], queryFn: () => postPipelineService.options(projectId) })

/** Fields shared by adding and editing. One list for who does the work, because it is either a person or a vendor. */
function WorkFields({ form, options, setForm }: { form: TaskFields; options: PipelineOptions; setForm: (form: TaskFields) => void }) {
  const owner = form.vendorId ? `vendor:${form.vendorId}` : form.assigneeId ? `person:${form.assigneeId}` : ''
  const owners = [
    { value: '', label: 'Nobody yet' },
    ...options.people.map(person => ({ value: `person:${person.id}`, label: person.name, description: person.title })),
    ...options.vendors.map(vendor => ({ value: `vendor:${vendor.id}`, label: vendor.name, description: 'Vendor' })),
  ]
  // Someone since removed, or outside this head's reach, still has to be shown as the current choice.
  if (!owners.some(option => option.value === owner)) owners.push({ value: owner, label: 'Current holder' })
  return (
    <>
      <FormField label="Title" hint="Optional" className="sm:col-span-2"><input aria-label="Title" maxLength={200} className={FORM_INPUT_CLASS} value={form.title} onChange={event => setForm({ ...form, title: event.target.value })} /></FormField>
      <FormField label="Who does it?"><AppSelect ariaLabel="Who does it?" value={owner} options={owners} onChange={value => { const [type, id] = value.split(':'); setForm({ ...form, vendorId: type === 'vendor' ? id : null, assigneeId: type === 'person' ? id : null }) }} /></FormField>
      <FormField label="Due" hint="Optional"><input aria-label="Due" type="date" className={FORM_INPUT_CLASS} value={form.dueDate ?? ''} onChange={event => setForm({ ...form, dueDate: event.target.value || null })} /></FormField>
      <FormField label="Episode or reel" hint="Optional"><AppSelect ariaLabel="Episode or reel" value={form.unitId ?? ''} options={[{ value: '', label: 'None' }, ...options.units.map(unit => ({ value: unit.id, label: unit.label }))]} onChange={value => setForm({ ...form, unitId: value || null })} /></FormField>
      <FormField label="Scene" hint="From the script"><AppSelect ariaLabel="Scene" value={form.sceneId ?? ''} options={[{ value: '', label: 'None' }, ...options.scenes.map(scene => ({ value: scene.id, label: `Scene ${scene.number}`, description: scene.slugline }))]} onChange={value => setForm({ ...form, sceneId: value || null })} /></FormField>
      <FormField label="Brief" hint="Vendors see this" className="sm:col-span-2"><textarea aria-label="Brief" maxLength={4000} className={FORM_TEXTAREA_CLASS} value={form.brief} onChange={event => setForm({ ...form, brief: event.target.value })} /></FormField>
    </>
  )
}

function AddWork({ projectId, kinds, stage, onClose }: { projectId: string; kinds: PipelinePage['kinds']; stage: string; onClose: () => void }) {
  const options = useOptions(projectId)
  const { run, busy } = usePostAction(projectId)
  const [kind, setKind] = useState((kinds.find(item => item.stage === stage) ?? kinds[0]).key)
  const [codes, setCodes] = useState('')
  const [form, setForm] = useState<TaskFields>({ title: '', brief: '', unitId: null, sceneId: null, dueDate: null, assigneeId: null, vendorId: null })
  const list = parseCodes(codes)
  const save = () => {
    if (list.length === 0) return showError('Enter at least one code.')
    run(() => postPipelineService.add(projectId, { ...form, kind, codes: list }), list.length === 1 ? `${list[0]} added.` : `${list.length} items added.`, onClose)
  }
  return (
    <FormModal title="Add work" subtitle="Several codes share the same details. You can change each one later." submitLabel={list.length > 1 ? `Add ${list.length} items` : 'Add'} busy={busy || !options.data} onSubmit={save} onClose={onClose}>
      <FormField label="Kind" required className="sm:col-span-2"><AppSelect ariaLabel="Kind" value={kind} options={kinds.map(item => ({ value: item.key, label: item.title }))} onChange={setKind} /></FormField>
      <FormField label="Codes" required hint="One per line" className="sm:col-span-2"><textarea aria-label="Codes" required placeholder={'VFX_010\nVFX_020'} className={`${FORM_TEXTAREA_CLASS} font-mono`} value={codes} onChange={event => setCodes(event.target.value)} /></FormField>
      {options.data ? <WorkFields form={form} options={options.data} setForm={setForm} /> : <p className="text-[13px] text-[color:var(--app-muted)] sm:col-span-2">{options.isError ? resolveErrorMessage(options.error) : 'Loading people and scenes...'}</p>}
    </FormModal>
  )
}

function EditWork({ projectId, task, onDone }: { projectId: string; task: PostTask; onDone: () => void }) {
  const options = useOptions(projectId)
  const { run, busy } = usePostAction(projectId)
  const [original] = useState({
    code: task.code, title: task.title, brief: task.brief, unitId: task.unitId, sceneId: task.sceneId ?? null, dueDate: task.dueDate, assigneeId: task.assigneeId ?? null, vendorId: task.vendorId ?? null,
  })
  const [form, setForm] = useState(original)
  if (!options.data) return options.isError ? <ErrorState message={resolveErrorMessage(options.error)} retry={() => void options.refetch()} /> : <p className="text-[13px] text-[color:var(--app-muted)]">Loading...</p>
  return (
    <form className="grid gap-4 sm:grid-cols-2" onSubmit={event => { event.preventDefault(); run(() => postPipelineService.update(projectId, task.id, changedFields(original, form)), `${form.code} saved.`, onDone) }}>
      <FormField label="Code" required className="sm:col-span-2"><input aria-label="Code" required maxLength={60} className={`${FORM_INPUT_CLASS} font-mono`} value={form.code} onChange={event => setForm({ ...form, code: event.target.value })} /></FormField>
      <WorkFields form={form} options={options.data} setForm={fields => setForm({ ...form, ...fields })} />
      <div className="flex gap-2.5 sm:col-span-2">
        <button type="submit" className={FORM_BTN_PRIMARY} disabled={busy}>{busy ? 'Saving...' : 'Save'}</button>
        <button type="button" className={FORM_BTN_SECONDARY} disabled={busy} onClick={onDone}>Cancel</button>
      </div>
    </form>
  )
}

type Action = 'version' | 'status' | 'note' | 'edit'

function TaskDrawer({ projectId, taskId, onClose }: { projectId: string; taskId: string; onClose: () => void }) {
  const detail = useQuery({ queryKey: ['post', projectId, 'task', taskId], queryFn: () => postPipelineService.detail(projectId, taskId) })
  const [action, setAction] = useState<Action | null>(null)
  const done = () => setAction(null)
  if (!detail.data) {
    return <AppDrawer open onClose={onClose} title="Pipeline">{detail.isError ? <ErrorState message={resolveErrorMessage(detail.error)} retry={() => void detail.refetch()} /> : <p className="text-[13px] text-[color:var(--app-muted)]">Loading...</p>}</AppDrawer>
  }

  const { task, canComment, canShare, events } = detail.data
  const closed = ['approved', 'on_hold', 'omitted'].includes(task.status)
  const actions: Array<[Action, string]> = [
    ...(task.canWork && !closed ? [['version', 'Submit version'] as [Action, string]] : []),
    ...(task.nextStatuses.length > 0 ? [['status', 'Change status'] as [Action, string]] : []),
    ...(canComment ? [['note', 'Add note'] as [Action, string]] : []),
    ...(task.canManage ? [['edit', 'Edit'] as [Action, string]] : []),
  ]
  const facts: Array<[string, string]> = [
    ['Episode or reel', task.unitLabel ?? 'None'],
    ['Scene', !task.sceneNumber ? 'None' : `${task.sceneNumber}${task.sceneGone ? ' (not in the current script)' : task.scene ? `, ${task.scene.slugline}${task.scene.omitted ? ' (omitted in the script)' : ''}` : ''}`],
    ['Due', `${showDate(task.dueDate)}${isOverdue(task) ? ' (overdue)' : ''}`],
    ...(task.vendorName !== undefined ? [['With', task.vendorName ?? task.assigneeName ?? 'Nobody yet'] as [string, string]] : []),
  ]

  return (
    <AppDrawer open onClose={onClose} kicker={task.kindTitle} title={task.code} subtitle={task.title || undefined}>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center gap-2"><StatusBadge {...STATUS[task.status]} />{task.version ? <span className="text-[13px] text-[color:var(--app-muted)]">Version {task.version}</span> : null}</div>
        <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
          {facts.map(([label, value]) => <div key={label}><dt className="text-[12px] text-[color:var(--app-muted)]">{label}</dt><dd className="text-[13.5px] text-[color:var(--app-text)]">{value}</dd></div>)}
        </dl>
        {task.brief ? <section className="space-y-1.5"><SectionLabel>Brief</SectionLabel><p className="whitespace-pre-wrap break-words text-[13.5px] text-[color:var(--app-text-secondary)]">{task.brief}</p></section> : null}

        {actions.length > 0 ? (
          <div className="space-y-4 border-y border-[color:var(--app-border)] py-4">
            <div className="flex flex-wrap gap-2">
              {actions.map(([value, label]) => <button key={value} type="button" aria-pressed={action === value} className={`${SMALL_BUTTON} ${action === value ? '!border-[color:var(--app-accent)] !text-[color:var(--app-accent)]' : ''}`} onClick={() => setAction(action === value ? null : value)}>{label}</button>)}
            </div>
            {action === 'version' ? <VersionForm projectId={projectId} task={task} onDone={done} /> : null}
            {action === 'status' ? <StatusForm projectId={projectId} task={task} vendorSees={canShare} onDone={done} /> : null}
            {action === 'note' ? <NoteForm projectId={projectId} task={task} canShare={canShare} onDone={done} /> : null}
            {action === 'edit' ? <EditWork projectId={projectId} task={task} onDone={done} /> : null}
          </div>
        ) : null}

        <section className="space-y-2">
          <SectionLabel>History</SectionLabel>
          {events.length === 0 ? <p className="text-[13px] text-[color:var(--app-muted)]">Nothing has happened yet.</p> : <ol className="space-y-3">{events.map(event => <EventLine key={event.id} event={event} />)}</ol>}
        </section>
      </div>
    </AppDrawer>
  )
}

function EventLine({ event }: { event: TaskEvent }) {
  return (
    <LogLine
      title={<>
        {event.kind === 'version' ? `Version ${event.version} submitted` : event.kind === 'note' ? 'Note' : 'Moved to'}
        {event.kind === 'status' && event.to ? <StatusBadge {...STATUS[event.to]} /> : null}
        {event.internal ? <StatusBadge variant="idle" label="Production only" /> : null}
      </>}
      note={`${event.author.name}${event.author.role ? `, ${event.author.role}` : ''}. ${when(event.createdAt)}`}
    >
      {event.link ? (isWebLink(event.link)
        ? <a href={event.link} target="_blank" rel="noopener noreferrer" className="block break-all text-[13px] text-[color:var(--app-accent)] hover:underline">{event.link}</a>
        : <p className="break-all font-mono text-[12px] text-[color:var(--app-text-secondary)]">{event.link}</p>) : null}
      {event.checksum ? <p className="break-all font-mono text-[12px] text-[color:var(--app-muted)]">Checksum {event.checksum}</p> : null}
      {event.body ? <p className="whitespace-pre-wrap break-words text-[13px] text-[color:var(--app-text-secondary)]">{event.body}</p> : null}
    </LogLine>
  )
}

interface ActionProps { projectId: string; task: PostTask; onDone: () => void }

function VersionForm({ projectId, task, onDone }: ActionProps) {
  const { run, busy } = usePostAction(projectId)
  const [form, setForm] = useState({ link: '', checksum: '', note: '' })
  return (
    <form className="space-y-4" onSubmit={event => { event.preventDefault(); run(() => postPipelineService.submitVersion(projectId, task.id, form), `${task.code} is in review.`, onDone) }}>
      <FormField label="Link or file location" required hint="The file stays where it is"><input aria-label="Link or file location" required maxLength={2000} placeholder="https://" className={FORM_INPUT_CLASS} value={form.link} onChange={event => setForm({ ...form, link: event.target.value })} /></FormField>
      <FormField label="Checksum" hint="Optional"><input aria-label="Checksum" maxLength={128} className={`${FORM_INPUT_CLASS} font-mono`} value={form.checksum} onChange={event => setForm({ ...form, checksum: event.target.value })} /></FormField>
      <FormField label="Note" hint="Optional"><textarea aria-label="Note" maxLength={4000} className={FORM_TEXTAREA_CLASS} value={form.note} onChange={event => setForm({ ...form, note: event.target.value })} /></FormField>
      <button type="submit" className={FORM_BTN_PRIMARY} disabled={busy}>{busy ? 'Submitting...' : 'Submit for review'}</button>
    </form>
  )
}

function StatusForm({ projectId, task, vendorSees, onDone }: ActionProps & { vendorSees: boolean }) {
  const { run, busy } = usePostAction(projectId)
  const [status, setStatus] = useState<TaskStatus>(task.status === 'in_review' && task.nextStatuses.includes('approved') ? 'approved' : task.nextStatuses[0])
  const [note, setNote] = useState('')
  // As it was when this form was opened, not as it may have become since.
  const [seen] = useState(task)
  const changed = seen.status !== task.status || seen.version !== task.version
  const required = status === 'changes_requested'
  if (changed) {
    return (
      <div className="space-y-3">
        <p role="alert" className="text-[13px] text-[color:var(--app-text)]">This changed while you had it open. Look at the latest version in the history, then decide.</p>
        <button type="button" className={FORM_BTN_SECONDARY} onClick={onDone}>OK</button>
      </div>
    )
  }
  return (
    <form className="space-y-4" onSubmit={event => { event.preventDefault(); run(() => postPipelineService.setStatus(projectId, seen, status, note), `${task.code}: ${STATUS[status].label.toLowerCase()}.`, onDone) }}>
      <FormField label="New status"><AppSelect ariaLabel="New status" value={status} options={task.nextStatuses.map(value => ({ value, label: STATUS[value].label }))} onChange={value => setStatus(value as TaskStatus)} /></FormField>
      <FormField label={required ? 'What needs to change?' : 'Note'} required={required} hint={vendorSees ? 'The vendor sees this' : required ? undefined : 'Optional'}><textarea aria-label={required ? 'What needs to change?' : 'Note'} required={required} maxLength={4000} className={FORM_TEXTAREA_CLASS} value={note} onChange={event => setNote(event.target.value)} /></FormField>
      <button type="submit" className={FORM_BTN_PRIMARY} disabled={busy}>{busy ? 'Saving...' : 'Save status'}</button>
    </form>
  )
}

function NoteForm({ projectId, task, canShare, onDone }: ActionProps & { canShare: boolean }) {
  const { run, busy } = usePostAction(projectId)
  const [body, setBody] = useState('')
  const [shared, setShared] = useState(false)
  return (
    <form className="space-y-4" onSubmit={event => { event.preventDefault(); run(() => postPipelineService.addNote(projectId, task.id, body, shared), 'Note added.', onDone) }}>
      <FormField label="Note" required><textarea aria-label="Note" required maxLength={4000} className={FORM_TEXTAREA_CLASS} value={body} onChange={event => setBody(event.target.value)} /></FormField>
      {canShare ? <label className="flex items-center gap-2 text-[13px] text-[color:var(--app-text)]"><input type="checkbox" checked={shared} onChange={event => setShared(event.target.checked)} />Let the vendor read this note</label> : null}
      <button type="submit" className={FORM_BTN_PRIMARY} disabled={busy}>{busy ? 'Saving...' : 'Add note'}</button>
    </form>
  )
}
