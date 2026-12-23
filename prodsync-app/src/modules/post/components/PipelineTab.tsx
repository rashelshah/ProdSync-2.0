import { useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, ArrowUpRight, Plus } from 'lucide-react'
import { useState } from 'react'
import { AppDrawer, FormField } from '@/components/shared/AppModal'
import { AppSelect } from '@/components/shared/AppSelect'
import { AppTooltip } from '@/components/shared/AppTooltip'
import { DataTable } from '@/components/shared/DataTable'
import { SceneSelect } from '@/components/shared/SceneSelect'
import { FORM_BTN_PRIMARY, FORM_BTN_SECONDARY, FORM_INPUT_CLASS, FORM_TEXTAREA_CLASS } from '@/components/shared/formClasses'
import { StatusBadge } from '@/components/shared/StatusBadge'
import { TablePagination } from '@/components/shared/TablePagination'
import { EmptyState, ErrorState, LoadingState } from '@/components/system/SystemStates'
import { resolveErrorMessage, showError } from '@/lib/toast'
import { ActionButtons, ChangedMeanwhile, Facts, FileLocation, FormModal, Heading, LogLine, SearchInput, SectionLabel, VersionForm } from '@/modules/post/components/parts'
import { Tag } from '@/modules/post/components/Tag'
import { changedFields, parseCodes, showDate, today, when } from '@/modules/post/format'
import { narrowTasks, NO_FILTERS, PAGE, postQueries } from '@/modules/post/queries'
import { usePostAction } from '@/modules/post/usePostAction'
import type { PostOverview } from '@/services/post.service'
import { postPipelineService, type PipelineFilters, type PipelineOptions, type PipelinePage, type PostStage, type PostTask, type TaskEvent, type TaskFields, type TaskStatus } from '@/services/postWork.service'

/** With the colour of its tags. */
const STAGES: Array<[PostStage, string, string]> = [['editorial', 'Editorial', 'border-sky-500'], ['vfx', 'VFX', 'border-violet-500'], ['di', 'DI', 'border-orange-500'], ['sound', 'Sound & Music', 'border-teal-500']]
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

const isOverdue = (task: PostTask) => Boolean(task.dueDate && task.dueDate < today() && !['approved', 'omitted', 'on_hold'].includes(task.status))

export function PipelineTab({ projectId, me }: { projectId: string; me: PostOverview['me'] }) {
  const isVendor = me.tier === 'vendor'
  const canHaveWork = ['admin', 'dept_head', 'crew'].includes(me.tier)
  const [filters, setFilters] = useState(NO_FILTERS)
  const [page, setPage] = useState(1)
  const [openId, setOpenId] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const client = useQueryClient()
  const list = useQuery({
    ...postQueries.pipeline(projectId, filters, page),
    placeholderData: previous => narrowTasks(client.getQueryData(postQueries.pipeline(projectId).queryKey), filters) ?? previous,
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
      <Heading title={isVendor ? 'Your shots' : 'All work'} note={isVendor ? 'Everything the production has given you.' : 'Every cut, shot and mix, from first assembly to approval.'}>
        {kinds.length > 0 ? <button type="button" className={FORM_BTN_PRIMARY} onClick={() => setAdding(true)}><Plus className="h-4 w-4" aria-hidden="true" />Add work</button> : null}
      </Heading>

      {stages.length > 0 ? (
        <div className="grid grid-cols-2 gap-x-6 gap-y-4 lg:grid-cols-4">
          {stages.map(([stage, label, color]) => {
            const { total: all, approved, inReview } = counts[stage]
            const active = filters.stage === stage
            return (
              <button key={stage} type="button" aria-pressed={active} onClick={() => filter({ stage: active ? '' : stage })} className={`flex flex-col justify-start space-y-1.5 border-t-[3px] px-1 py-2.5 text-left transition-colors hover:bg-[color:var(--app-surface-muted)] ${color} ${active ? 'bg-[color:var(--app-surface-muted)]' : ''}`}>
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
                key: 'code', label: 'Work', className: 'w-[28%]', render: task => (
                  <div className="min-w-0">
                    <button type="button" className="max-w-full truncate font-semibold text-[color:var(--app-text)] hover:underline" onClick={event => { event.stopPropagation(); setOpenId(task.id) }}>{task.code}</button>
                    <p className="mt-0.5 flex items-center gap-1.5 text-[12px] text-[color:var(--app-muted)]" title={task.title}><Tag kind={task.kind} label={task.kindTitle} /><span className="truncate">{task.title}</span></p>
                  </div>
                ),
              },
              {
                key: 'scene', label: 'Belongs to', className: 'w-[17%]', render: task => (
                  <div className="min-w-0 space-y-0.5">
                    {task.unitLabel || !task.sceneNumber ? <p className="truncate">{task.unitLabel ?? '-'}</p> : null}
                    {task.sceneNumber ? (
                      <p className="truncate text-[12px] text-[color:var(--app-muted)]">
                        Scene {task.sceneNumber}
                        {task.sceneGone ? ', cut from script' : task.scene?.status === 'reshoot' ? ' · Reshoot' : ''}
                      </p>
                    ) : null}
                    {task.ingestWarning ? (
                      <AppTooltip content={task.ingestWarningReason ?? 'Camera roll is not verified on SAN or proxy is pending.'}>
                        <span className="inline-flex items-center gap-1 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10.5px] font-medium text-amber-800 dark:text-amber-300">
                          <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                          <span>Ingest pending</span>
                        </span>
                      </AppTooltip>
                    ) : null}
                  </div>
                ),
              },
              ...(showsPeople ? [{ key: 'who', label: 'With', render: (task: PostTask) => <span className="block truncate">{task.vendorName ?? task.assigneeName ?? 'Nobody yet'}</span> }] : []),
              { key: 'status', label: 'Status', className: 'w-[19%]', render: task => <StatusBadge {...STATUS[task.status]} /> },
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
function WorkFields({ projectId, form, options, setForm }: { projectId: string; form: TaskFields; options: PipelineOptions; setForm: (form: TaskFields) => void }) {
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
      <FormField label="Scene" hint="From Direction & Screenplay">
        <SceneSelect
          projectId={projectId}
          value={form.sceneId ?? null}
          allowManualText={false}
          onChange={selection =>
            setForm({
              ...form,
              sceneId: selection.sceneId,
              sceneIds: selection.sceneId ? [selection.sceneId] : [],
            })
          }
          placeholder="Select scene..."
        />
      </FormField>
      <FormField label="Brief" hint="Vendors see this" className="sm:col-span-2"><textarea aria-label="Brief" maxLength={4000} className={FORM_TEXTAREA_CLASS} value={form.brief} onChange={event => setForm({ ...form, brief: event.target.value })} /></FormField>
    </>
  )
}

function AddWork({ projectId, kinds, stage, onClose }: { projectId: string; kinds: PipelinePage['kinds']; stage: string; onClose: () => void }) {
  const options = useOptions(projectId)
  const { run, busy } = usePostAction(projectId)
  const [kind, setKind] = useState((kinds.find(item => item.stage === stage) ?? kinds[0]).key)
  const [codes, setCodes] = useState('')
  const [form, setForm] = useState<TaskFields>({ title: '', brief: '', unitId: null, sceneId: null, sceneIds: [], dueDate: null, assigneeId: null, vendorId: null })
  const list = parseCodes(codes)
  const save = () => {
    if (list.length === 0) return showError('Enter at least one code.')
    run(() => postPipelineService.add(projectId, { ...form, kind, codes: list }), list.length === 1 ? `${list[0]} added.` : `${list.length} items added.`, onClose)
  }
  return (
    <FormModal title="Add work" subtitle="Several codes share the same details. You can change each one later." submitLabel={list.length > 1 ? `Add ${list.length} items` : 'Add'} busy={busy || !options.data} onSubmit={save} onClose={onClose}>
      <FormField label="Kind" required className="sm:col-span-2"><AppSelect ariaLabel="Kind" value={kind} options={kinds.map(item => ({ value: item.key, label: item.title }))} onChange={setKind} /></FormField>
      <FormField label="Codes" required hint="One per line" className="sm:col-span-2"><textarea aria-label="Codes" required placeholder={'VFX_010\nVFX_020'} className={`${FORM_TEXTAREA_CLASS} font-mono`} value={codes} onChange={event => setCodes(event.target.value)} /></FormField>
      {options.data ? <WorkFields projectId={projectId} form={form} options={options.data} setForm={setForm} /> : <p className="text-[13px] text-[color:var(--app-muted)] sm:col-span-2">{options.isError ? resolveErrorMessage(options.error) : 'Loading people and scenes...'}</p>}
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
      <WorkFields projectId={projectId} form={form} options={options.data} setForm={fields => setForm({ ...form, ...fields })} />
      <div className="flex gap-2.5 sm:col-span-2">
        <button type="submit" className={FORM_BTN_PRIMARY} disabled={busy}>{busy ? 'Saving...' : 'Save'}</button>
        <button type="button" className={FORM_BTN_SECONDARY} disabled={busy} onClick={onDone}>Cancel</button>
      </div>
    </form>
  )
}

type Action = 'version' | 'status' | 'note' | 'edit' | 'reshoot' | 'promote'

function TaskDrawer({ projectId, taskId, onClose }: { projectId: string; taskId: string; onClose: () => void }) {
  const detail = useQuery({ queryKey: ['post', projectId, 'task', taskId], queryFn: () => postPipelineService.detail(projectId, taskId) })
  const [action, setAction] = useState<Action | null>(null)
  const { run, busy } = usePostAction(projectId)
  const queryClient = useQueryClient()
  const done = () => setAction(null)
  if (!detail.data) {
    return <AppDrawer open onClose={onClose} title="Edit & Finishing">{detail.isError ? <ErrorState message={resolveErrorMessage(detail.error)} retry={() => void detail.refetch()} /> : <p className="text-[13px] text-[color:var(--app-muted)]">Loading...</p>}</AppDrawer>
  }

  const { task, sceneContext, canComment, canShare, events } = detail.data
  const closed = ['approved', 'on_hold', 'omitted'].includes(task.status)
  const actions: Array<[Action, string]> = [
    ...(task.canWork && !closed ? [['version', 'Submit version'] as [Action, string]] : []),
    ...(task.nextStatuses.length > 0 ? [['status', 'Change status'] as [Action, string]] : []),
    ...(task.canPromoteToDelivery ? [['promote', 'Promote to Delivery'] as [Action, string]] : []),
    ...(task.canFlagReshoot ? [['reshoot', 'Flag reshoot'] as [Action, string]] : []),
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
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge {...STATUS[task.status]} />
          {task.version ? <span className="text-[13px] text-[color:var(--app-muted)]">Version {task.version}</span> : null}
          {task.ingestWarning ? (
            <StatusBadge variant="warning" label={task.ingestWarningReason ?? 'Ingest pending'} />
          ) : null}
        </div>
        <Facts facts={facts} />
        {sceneContext ? (
          <section className="space-y-2 border-t border-[color:var(--app-hairline)] pt-4">
            <SectionLabel>Scene continuity</SectionLabel>
            <p className="text-[13px] font-medium text-[color:var(--app-text)]">
              SC {sceneContext.sceneNumber} · {sceneContext.slugline}
            </p>
            <div className="flex flex-wrap items-center gap-2 text-[12px] text-[color:var(--app-muted)]">
              {sceneContext.timeOfDay ? <span>{sceneContext.timeOfDay}</span> : null}
              <span>· {sceneContext.locationsCount} {sceneContext.locationsCount === 1 ? 'location' : 'locations'} linked</span>
              <span>· {sceneContext.wardrobeCount} wardrobe records</span>
              {sceneContext.status === 'reshoot' ? (
                <StatusBadge variant="flagged" label="Reshoot flagged in Screenplay & Locations" />
              ) : null}
            </div>
          </section>
        ) : null}
        {task.brief ? <section className="space-y-1.5"><SectionLabel>Brief</SectionLabel><p className="whitespace-pre-wrap break-words text-[13.5px] text-[color:var(--app-text-secondary)]">{task.brief}</p></section> : null}

        {actions.length > 0 ? (
          <div className="space-y-4 border-y border-[color:var(--app-border)] py-4">
            <ActionButtons actions={actions} active={action} onPick={setAction} />
            {action === 'version' ? <VersionForm submitLabel="Submit for review" busy={busy} onSubmit={version => run(() => postPipelineService.submitVersion(projectId, task.id, version), `${task.code} is in review.`, done)} /> : null}
            {action === 'status' ? <StatusForm projectId={projectId} task={task} vendorSees={canShare} onDone={done} /> : null}
            {action === 'promote' ? (
              <PromoteForm
                projectId={projectId}
                task={task}
                busy={busy}
                onDone={done}
                onPromote={name =>
                  run(
                    () => postPipelineService.promoteToDelivery(projectId, task.id, name ? { name } : undefined),
                    `${task.code} promoted to Delivery & QC.`,
                    done,
                  )
                }
              />
            ) : null}
            {action === 'reshoot' ? (
              <ReshootForm
                busy={busy}
                onSubmit={note =>
                  run(async () => {
                    const res = await postPipelineService.flagReshoot(projectId, task.id, note)
                    await Promise.all([
                      queryClient.invalidateQueries({ queryKey: ['screenplay-scenes', projectId] }),
                      queryClient.invalidateQueries({ queryKey: ['locations', projectId] }),
                    ])
                    return res
                  }, `Scene ${task.sceneNumber ?? ''} flagged for reshoot across Screenplay and Locations.`, done)
                }
              />
            ) : null}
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
      <FileLocation link={event.link} checksum={event.checksum} />
      {event.body ? <p className="whitespace-pre-wrap break-words text-[13px] text-[color:var(--app-text-secondary)]">{event.body}</p> : null}
    </LogLine>
  )
}

interface ActionProps { projectId: string; task: PostTask; onDone: () => void }

function StatusForm({ projectId, task, vendorSees, onDone }: ActionProps & { vendorSees: boolean }) {
  const { run, busy } = usePostAction(projectId)
  const [status, setStatus] = useState<TaskStatus>(task.status === 'in_review' && task.nextStatuses.includes('approved') ? 'approved' : task.nextStatuses[0])
  const [note, setNote] = useState('')
  // As it was when this form was opened, not as it may have become since.
  const [seen] = useState(task)
  const changed = seen.status !== task.status || seen.version !== task.version
  const required = status === 'changes_requested'
  if (changed) return <ChangedMeanwhile onDone={onDone} />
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

function ReshootForm({ busy, onSubmit }: { busy: boolean; onSubmit: (note: string) => void }) {
  const [note, setNote] = useState('')
  return (
    <form className="space-y-4" onSubmit={event => { event.preventDefault(); onSubmit(note) }}>
      <p className="text-[12.5px] text-[color:var(--app-text-secondary)]">
        Marks the linked script scene as needing a reshoot in Direction &amp; Screenplay and alerts Locations to hold the venue.
      </p>
      <FormField label="Why does this scene need a reshoot?" hint="Optional">
        <textarea aria-label="Reshoot reason" maxLength={1000} className={FORM_TEXTAREA_CLASS} value={note} onChange={event => setNote(event.target.value)} placeholder="Focus drift on wide take, pickup needed..." />
      </FormField>
      <button type="submit" className={FORM_BTN_PRIMARY} disabled={busy}>
        {busy ? 'Flagging...' : 'Flag scene for reshoot'}
      </button>
    </form>
  )
}

function PromoteForm({ task, busy, onPromote, onDone }: { projectId: string; task: PostTask; busy: boolean; onPromote: (name: string) => void; onDone: () => void }) {
  const [name, setName] = useState(`${task.code}${task.title ? ` · ${task.title}` : ''}`.slice(0, 160))
  return (
    <form className="space-y-4" onSubmit={event => { event.preventDefault(); onPromote(name.trim()) }}>
      <p className="text-[12.5px] text-[color:var(--app-text-secondary)]">
        Creates a Delivery &amp; QC item with this approved cut&apos;s latest file link ready to submit.
      </p>
      <FormField label="Deliverable name" required>
        <input aria-label="Deliverable name" required maxLength={160} className={FORM_INPUT_CLASS} value={name} onChange={event => setName(event.target.value)} />
      </FormField>
      <div className="flex gap-2">
        <button type="submit" className={FORM_BTN_PRIMARY} disabled={busy}>
          <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{busy ? 'Promoting...' : 'Promote to Delivery & QC'}</span>
        </button>
        <button type="button" className={FORM_BTN_SECONDARY} disabled={busy} onClick={onDone}>Cancel</button>
      </div>
    </form>
  )
}
