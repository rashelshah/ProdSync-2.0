import { useQuery } from '@tanstack/react-query'
import { Download, Pencil, Plus, Trash2, Upload } from 'lucide-react'
import { useRef, useState } from 'react'
import { AppDrawer, ConfirmAppModal, FormField } from '@/components/shared/AppModal'
import { AppSelect } from '@/components/shared/AppSelect'
import { DataTable } from '@/components/shared/DataTable'
import { FORM_BTN_PRIMARY, FORM_BTN_SECONDARY, FORM_INPUT_CLASS, FORM_TEXTAREA_CLASS } from '@/components/shared/formClasses'
import { StatusBadge } from '@/components/shared/StatusBadge'
import { EmptyState, ErrorState, LoadingState } from '@/components/system/SystemStates'
import { resolveErrorMessage, showError } from '@/lib/toast'
import { ActionButtons, DecisionForm, Facts, FormModal, Heading, SectionLabel, SMALL_BUTTON } from '@/modules/post/components/parts'
import { Tag } from '@/modules/post/components/Tag'
import { changedFields, fileSize, showDate, when } from '@/modules/post/format'
import { postQueries } from '@/modules/post/queries'
import { usePostAction } from '@/modules/post/usePostAction'
import { postService, type PostOverview } from '@/services/post.service'
import { postLegalService, type Clearance, type ClearanceAction, type ClearanceFields, type ClearanceList, type ClearanceStatus, type Cue, type CueFields, type CueSheet, type UnitOption } from '@/services/postDelivery.service'

const STATUS: Record<ClearanceStatus, { label: string; variant: 'idle' | 'pending' | 'approved' | 'flagged' }> = {
  needed: { label: 'Not cleared', variant: 'idle' },
  submitted: { label: 'With S&P', variant: 'pending' },
  cleared: { label: 'Cleared', variant: 'approved' },
  rejected: { label: 'Sent back', variant: 'flagged' },
}
const badge = (item: Clearance) => (item.status === 'cleared' && item.expired ? { label: 'Expired', variant: 'critical' as const } : STATUS[item.status])
const coverage = (item: Clearance) => (item.unitId ? item.unitLabel ?? 'A removed episode' : 'Whole project')
const FILTERS = [{ value: '', label: 'Any status' }, ...Object.entries(STATUS).map(([value, { label }]) => ({ value, label })), { value: 'expired', label: 'Expired' }]
const SECTIONS = [['clearances', 'Clearances'], ['cues', 'Music cue sheet']] as const

export function LegalTab({ projectId, me }: { projectId: string; me: PostOverview['me'] }) {
  const [section, setSection] = useState<(typeof SECTIONS)[number][0]>('clearances')
  const list = useQuery(postQueries.clearances(projectId))
  if (list.isLoading) return <LoadingState message="Loading clearances..." />
  if (!list.data) return <ErrorState message={resolveErrorMessage(list.error)} retry={() => void list.refetch()} />
  return (
    <div className="space-y-6">
      {me.tier !== 'vendor' ? <ActionButtons actions={SECTIONS.map(([value, label]) => [value, label])} active={section} onPick={value => { if (value) setSection(value) }} /> : null}
      {section === 'clearances' ? <Clearances projectId={projectId} me={me} data={list.data} /> : <Cues projectId={projectId} units={list.data.units} />}
    </div>
  )
}

function Clearances({ projectId, me, data }: { projectId: string; me: PostOverview['me']; data: ClearanceList }) {
  const isVendor = me.tier === 'vendor'
  const [filters, setFilters] = useState({ status: '', unitId: '' })
  const [openId, setOpenId] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const { clearances, units, kinds } = data
  const shown = clearances.filter(item =>
    (!filters.status || (filters.status === 'expired' ? item.expired : item.status === filters.status && !(item.status === 'cleared' && item.expired)))
    // One for the whole project belongs to every episode.
    && (!filters.unitId || !item.unitId || item.unitId === filters.unitId))
  const cleared = clearances.filter(item => item.status === 'cleared' && !item.expired).length

  return (
    <section className="space-y-5">
      <Heading title={isVendor ? 'Your licences' : 'Clearances'} note={clearances.length > 0 ? `${cleared} of ${clearances.length} cleared. Anything open holds back the final delivery.` : 'Proof that every song, clip, logo and font may be used.'}>
        {kinds.length > 0 ? <button type="button" className={FORM_BTN_PRIMARY} onClick={() => setAdding(true)}><Plus className="h-4 w-4" aria-hidden="true" />Add clearance</button> : null}
      </Heading>
      {clearances.length > 0 ? (
        <div className="flex flex-wrap gap-2">
          <div className="w-full sm:w-48"><AppSelect ariaLabel="Status" value={filters.status} options={FILTERS} onChange={status => setFilters({ ...filters, status })} /></div>
          {units.length > 1 ? <div className="w-full sm:w-56"><AppSelect ariaLabel="Episode or reel" value={filters.unitId} options={[{ value: '', label: 'All episodes and reels' }, ...units.map(unit => ({ value: unit.id, label: unit.label }))]} onChange={unitId => setFilters({ ...filters, unitId })} /></div> : null}
        </div>
      ) : null}

      {shown.length === 0 ? (
        <EmptyState icon="gavel" title={clearances.length > 0 ? 'Nothing matches' : isVendor ? 'Nothing assigned yet' : 'No clearances yet'} description={clearances.length > 0 ? 'Try another filter.' : isVendor ? 'Items appear here once the production asks you for a licence.' : kinds.length > 0 ? 'Add each song, clip, logo or font that needs a licence.' : 'The music and VFX heads and the Post admins add them.'} />
      ) : (
        <DataTable
          className="[&_table]:min-w-[820px]"
          data={shown}
          getKey={item => item.id}
          onRowClick={item => setOpenId(item.id)}
          columns={[
            {
              key: 'title', label: 'What', className: 'w-[34%]', render: item => (
                <div className="min-w-0">
                  <button type="button" className="max-w-full truncate font-semibold text-[color:var(--app-text)] hover:underline" onClick={event => { event.stopPropagation(); setOpenId(item.id) }}>{item.title}</button>
                  <p className="mt-0.5 flex items-center gap-1.5 text-[12px] text-[color:var(--app-muted)]"><Tag kind={item.kind} label={item.kindTitle} /><span className="truncate">{item.licensor ? `from ${item.licensor}` : ''}</span></p>
                </div>
              ),
            },
            { key: 'unit', label: 'For', render: item => <span className="block truncate" title={coverage(item)}>{coverage(item)}</span> },
            { key: 'status', label: 'Status', render: item => <StatusBadge {...badge(item)} /> },
            { key: 'files', label: 'Documents', className: 'w-[13%]', render: item => item.fileCount || '-' },
            { key: 'expires', label: 'Valid until', render: item => (item.expired ? <span className="font-medium text-red-600 dark:text-red-400">{showDate(item.expiresOn)}</span> : item.expiresOn ? showDate(item.expiresOn) : 'No end date') },
          ]}
        />
      )}
      {openId ? <ClearanceDrawer key={openId} projectId={projectId} clearanceId={openId} options={data} canFlag={Boolean(me.areas.legal?.includes('flag'))} onClose={() => setOpenId(null)} /> : null}
      {adding ? <AddClearance projectId={projectId} options={data} onClose={() => setAdding(false)} /> : null}
    </section>
  )
}

function ClearanceInputs({ form, options, setForm }: { form: ClearanceFields; options: ClearanceList; setForm: (form: ClearanceFields) => void }) {
  const vendors = [{ value: '', label: 'Nobody outside' }, ...options.vendors.map(vendor => ({ value: vendor.id, label: vendor.name }))]
  if (form.vendorId && !vendors.some(vendor => vendor.value === form.vendorId)) vendors.push({ value: form.vendorId, label: 'Former vendor' })
  return (
    <>
      <FormField label="What is it?" required className="sm:col-span-2"><input aria-label="What is it?" required maxLength={200} placeholder="Song, clip, logo or font" className={FORM_INPUT_CLASS} value={form.title} onChange={event => setForm({ ...form, title: event.target.value })} /></FormField>
      <FormField label="Kind"><AppSelect ariaLabel="Kind" value={form.kind} options={options.kinds.map(kind => ({ value: kind.key, label: kind.title }))} onChange={kind => setForm({ ...form, kind })} /></FormField>
      <FormField label="Episode or reel"><AppSelect ariaLabel="Episode or reel" value={form.unitId ?? ''} options={[{ value: '', label: 'Whole project' }, ...options.units.map(unit => ({ value: unit.id, label: unit.label }))]} onChange={value => setForm({ ...form, unitId: value || null })} /></FormField>
      <FormField label="Rights holder" hint="Optional"><input aria-label="Rights holder" maxLength={200} className={FORM_INPUT_CLASS} value={form.licensor} onChange={event => setForm({ ...form, licensor: event.target.value })} /></FormField>
      <FormField label="Valid until" hint="Leave empty if it has no end"><input aria-label="Valid until" type="date" className={FORM_INPUT_CLASS} value={form.expiresOn ?? ''} onChange={event => setForm({ ...form, expiresOn: event.target.value || null })} /></FormField>
      <FormField label="Where and how it is used" hint="Optional" className="sm:col-span-2"><textarea aria-label="Where and how it is used" maxLength={2000} placeholder="Scene, territory, media" className={FORM_TEXTAREA_CLASS} value={form.usage} onChange={event => setForm({ ...form, usage: event.target.value })} /></FormField>
      <FormField label="Vendor who sends the licence" hint="They see all of the above" className="sm:col-span-2"><AppSelect ariaLabel="Vendor who sends the licence" value={form.vendorId ?? ''} options={vendors} onChange={value => setForm({ ...form, vendorId: value || null })} /></FormField>
    </>
  )
}

function AddClearance({ projectId, options, onClose }: { projectId: string; options: ClearanceList; onClose: () => void }) {
  const { run, busy } = usePostAction(projectId)
  const [form, setForm] = useState<ClearanceFields>({ unitId: null, kind: options.kinds[0].key, title: '', licensor: '', usage: '', expiresOn: null, vendorId: null })
  return (
    <FormModal title="Add clearance" subtitle="Add the licence itself afterwards, then submit it to S&P." submitLabel="Add" busy={busy} onSubmit={() => run(() => postLegalService.add(projectId, form), `${form.title} added.`, onClose)} onClose={onClose}>
      <ClearanceInputs form={form} options={options} setForm={setForm} />
    </FormModal>
  )
}

function EditClearance({ projectId, item, options, onDone }: { projectId: string; item: Clearance; options: ClearanceList; onDone: () => void }) {
  const { run, busy } = usePostAction(projectId)
  const [original] = useState<ClearanceFields>({ unitId: item.unitId, kind: item.kind, title: item.title, licensor: item.licensor, usage: item.usage, expiresOn: item.expiresOn, vendorId: item.vendorId ?? null })
  const [form, setForm] = useState(original)
  return (
    <form className="grid gap-4 sm:grid-cols-2" onSubmit={event => { event.preventDefault(); run(() => postLegalService.update(projectId, item.id, changedFields(original, form)), `${form.title} saved.`, onDone) }}>
      <ClearanceInputs form={form} options={options} setForm={setForm} />
      <div className="flex gap-2.5 sm:col-span-2">
        <button type="submit" className={FORM_BTN_PRIMARY} disabled={busy}>{busy ? 'Saving...' : 'Save'}</button>
        <button type="button" className={FORM_BTN_SECONDARY} disabled={busy} onClick={onDone}>Cancel</button>
      </div>
    </form>
  )
}

/** Links to documents expire, so an open drawer fetches new ones before they do. */
const LINKS_LAST = 15 * 60_000

type Action = 'edit' | 'flag' | ClearanceAction
const DECISIONS: Record<ClearanceAction, { label: string; noteLabel?: string; noteRequired?: boolean; done: string }> = {
  submit: { label: 'Submit to S&P', done: 'is with S&P.' },
  approve: { label: 'Approve', done: 'is cleared.' },
  reject: { label: 'Send back', noteLabel: 'What is wrong?', noteRequired: true, done: 'sent back.' },
  reopen: { label: 'Reopen', noteLabel: 'Why is it being reopened?', noteRequired: true, done: 'reopened.' },
}

function ClearanceDrawer({ projectId, clearanceId, options, canFlag, onClose }: { projectId: string; clearanceId: string; options: ClearanceList; canFlag: boolean; onClose: () => void }) {
  const detail = useQuery({ queryKey: ['post', projectId, 'clearance', clearanceId], queryFn: () => postLegalService.detail(projectId, clearanceId), refetchInterval: LINKS_LAST })
  const [action, setAction] = useState<Action | null>(null)
  const [removing, setRemoving] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const { run, busy } = usePostAction(projectId)
  const done = () => setAction(null)
  if (!detail.data) {
    return <AppDrawer open onClose={onClose} title="Clearance">{detail.isError ? <ErrorState message={resolveErrorMessage(detail.error)} retry={() => void detail.refetch()} /> : <p className="text-[13px] text-[color:var(--app-muted)]">Loading...</p>}</AppDrawer>
  }

  const { clearance: item, files, opensFiles } = detail.data
  const canEdit = item.canManage && !item.canReopen
  const actions: Array<[Action, string]> = [
    ...(item.canSubmit && (files.length > 0 || item.kind === 'compliance') ? [['submit', 'Submit to S&P'] as [Action, string]] : []),
    ...(item.canJudge ? [['approve', 'Approve'], ['reject', 'Send back']] as Array<[Action, string]> : []),
    ...(item.canReopen ? [['reopen', 'Reopen'] as [Action, string]] : []),
    ...(canEdit ? [['edit', 'Edit'] as [Action, string]] : []),
    ...(canFlag ? [['flag', 'Flag a discrepancy'] as [Action, string]] : []),
  ]
  const decision = action && action in DECISIONS ? action as ClearanceAction : null
  const addFile = (file: File | undefined) => {
    if (input.current) input.current.value = ''
    if (!file) return
    if (file.size > 15 * 1024 * 1024) return showError('Files can be at most 15 MB.')
    run(() => postLegalService.addFile(projectId, item.id, file), `${file.name} added.`)
  }

  return (
    <AppDrawer open onClose={onClose} kicker={item.kindTitle} title={item.title} subtitle={coverage(item)} isSubmitting={busy}>
      <div className="space-y-6">
        <StatusBadge {...badge(item)} />
        {item.decision?.note ? <p className="whitespace-pre-wrap break-words border-l-2 border-[color:var(--app-border-strong)] pl-3 text-[13px] text-[color:var(--app-text)]">{item.decision.note}</p> : null}
        <Facts facts={[
          ['Rights holder', item.licensor || 'Not entered'],
          ['Valid until', item.expiresOn ? `${showDate(item.expiresOn)}${item.expired ? ' (expired)' : ''}` : 'No end date'],
          ...(item.vendorName ? [['Licence from', item.vendorName] as [string, string]] : []),
          ...(item.decision ? [['Last decision', `${item.decision.by ? `${item.decision.by}, ` : ''}${when(item.decision.at)}`] as [string, string]] : []),
        ]} />
        {item.usage ? <section className="space-y-1.5"><SectionLabel>Use</SectionLabel><p className="whitespace-pre-wrap break-words text-[13.5px] text-[color:var(--app-text-secondary)]">{item.usage}</p></section> : null}

        <section className="space-y-2">
          <SectionLabel>Documents</SectionLabel>
          {!opensFiles ? <p className="text-[13px] text-[color:var(--app-muted)]">{item.fileCount === 0 ? 'None added yet.' : 'Only the people who handle this licence can open its documents.'}</p>
            : files.length === 0 ? <p className="text-[13px] text-[color:var(--app-muted)]">{item.canAddFiles ? 'Add the licence or release before submitting.' : 'None added yet.'}</p> : (
              <ul className="divide-y divide-[color:var(--app-hairline)]">
                {files.map(file => (
                  <li key={file.id} className="flex items-center justify-between gap-3 py-2">
                    <div className="min-w-0">
                      {file.url ? <a href={file.url} target="_blank" rel="noopener noreferrer" className="block truncate text-[13.5px] text-[color:var(--app-accent)] underline underline-offset-2">{file.name}</a> : <p className="truncate text-[13.5px] text-[color:var(--app-text)]">{file.name}</p>}
                      <p className="text-[12px] text-[color:var(--app-muted)]">{fileSize(file.size)}, {file.uploadedBy}, {when(file.createdAt)}</p>
                    </div>
                    {file.canRemove ? <button type="button" aria-label={`Remove ${file.name}`} disabled={busy} className={`${SMALL_BUTTON} !px-2.5`} onClick={() => run(() => postLegalService.removeFile(projectId, item.id, file.id), `${file.name} removed.`)}><Trash2 className="h-3.5 w-3.5" /></button> : null}
                  </li>
                ))}
              </ul>
            )}
          {item.canAddFiles ? (
            <>
              <input ref={input} type="file" aria-label="Add a document" className="sr-only" tabIndex={-1} accept="application/pdf,image/jpeg,image/png,image/webp,image/heic" onChange={event => addFile(event.target.files?.[0])} />
              <button type="button" className={SMALL_BUTTON} disabled={busy} onClick={() => input.current?.click()}><Upload className="h-3.5 w-3.5" aria-hidden="true" />{busy ? 'Working...' : 'Add a document'}</button>
              <p className="text-[12px] text-[color:var(--app-muted)]">PDF or photo, up to 15 MB. Kept private.</p>
            </>
          ) : null}
        </section>

        {item.ownWork ? <p className="text-[13px] text-[color:var(--app-text-secondary)]">You submitted this or added its documents, so someone else has to approve it.</p> : null}
        {actions.length > 0 ? (
          <div className="space-y-4 border-y border-[color:var(--app-border)] py-4">
            <ActionButtons actions={actions} active={action} onPick={setAction} />
            {action === 'edit' && canEdit ? <><EditClearance projectId={projectId} item={item} options={options} onDone={done} /><button type="button" className={`${SMALL_BUTTON} !text-red-600 dark:!text-red-400`} onClick={() => setRemoving(true)}>Remove this clearance</button></> : null}
            {action === 'flag' ? <DecisionForm seen="flag" label="Raise flag" noteLabel="What looks wrong?" noteRequired noteMax={1998 - item.title.length} busy={busy} onDone={done} onSubmit={note => run(() => postService.raiseFlag(projectId, { area: 'legal', note: `${item.title}: ${note}` }), 'Flag raised for the Post admins.', done)} /> : null}
            {decision ? (
              <DecisionForm
                key={decision}
                seen={`${item.status} ${item.version}`}
                {...DECISIONS[decision]}
                hint={item.vendorId ? 'The vendor sees this' : undefined}
                busy={busy}
                onDone={done}
                onSubmit={note => run(() => postLegalService.decide(projectId, item, decision, note), `${item.title} ${DECISIONS[decision].done}`, done)}
              />
            ) : null}
          </div>
        ) : null}
      </div>
      <ConfirmAppModal
        open={removing}
        title={`Remove ${item.title}?`}
        message="It leaves the list. The audit trail keeps a record of it."
        confirmLabel="Remove"
        isSubmitting={busy}
        onClose={() => setRemoving(false)}
        onConfirm={() => run(() => postLegalService.remove(projectId, item.id), `${item.title} removed.`, onClose)}
      />
    </AppDrawer>
  )
}

// ─── Cue sheet ───────────────────────────────────────────────────────────────

const USAGES = [
  { value: 'background_instrumental', label: 'Background instrumental' },
  { value: 'background_vocal', label: 'Background vocal' },
  { value: 'visual_instrumental', label: 'Visual instrumental' },
  { value: 'visual_vocal', label: 'Visual vocal' },
  { value: 'theme', label: 'Theme or title music' },
]

function Cues({ projectId, units }: { projectId: string; units: UnitOption[] }) {
  const [unitId, setUnitId] = useState(units[0]?.id ?? '')
  const [form, setForm] = useState<Cue | 'new' | null>(null)
  const [removing, setRemoving] = useState<Cue | null>(null)
  const { run, busy } = usePostAction(projectId)
  // Falls back when the chosen episode is removed by someone else.
  const unit = units.find(item => item.id === unitId) ?? units[0]
  const sheet = useQuery({ ...postQueries.cues(projectId, unit?.id ?? ''), enabled: Boolean(unit) })
  if (!unit) return <EmptyState icon="music_note" title="No episodes or reels yet" description="Each episode or reel has its own cue sheet." />

  return (
    <section className="space-y-5">
      <Heading title="Music cue sheet" note="Every piece of music, so its composers get their royalties.">
        <div className="flex flex-wrap gap-2">
          <button type="button" className={FORM_BTN_SECONDARY} disabled={busy || !sheet.data?.cues.length} onClick={() => run(() => postLegalService.exportCues(projectId, unit), 'Cue sheet downloaded.')}><Download className="h-4 w-4" aria-hidden="true" />Export CSV</button>
          {sheet.data?.canEdit ? <button type="button" className={FORM_BTN_PRIMARY} onClick={() => setForm('new')}><Plus className="h-4 w-4" aria-hidden="true" />Add cue</button> : null}
        </div>
      </Heading>
      {units.length > 1 ? <div className="w-full sm:w-64"><AppSelect ariaLabel="Episode or reel" value={unit.id} options={units.map(item => ({ value: item.id, label: item.label }))} onChange={setUnitId} /></div> : null}
      {sheet.isLoading ? <LoadingState message="Loading the cue sheet..." /> : !sheet.data ? <ErrorState message={resolveErrorMessage(sheet.error)} retry={() => void sheet.refetch()} />
        : sheet.data.cues.length === 0 ? <EmptyState icon="music_note" title="No music logged yet" description={sheet.data.canEdit ? 'Add each cue with its times and composer.' : 'The Music Supervisor fills this in.'} /> : (
          <DataTable
            className="[&_table]:min-w-[900px]"
            data={sheet.data.cues}
            getKey={cue => cue.id}
            columns={[
              { key: 'time', label: 'Time', className: 'w-[17%]', render: cue => <div className="font-mono text-[12.5px]"><p className="text-[color:var(--app-text)]">{cue.startsAt}</p><p className="text-[color:var(--app-muted)]">{cue.endsAt}</p></div> },
              { key: 'duration', label: 'Length', className: 'w-[12%]', render: cue => <span className="font-mono text-[12.5px]">{cue.duration}</span> },
              { key: 'title', label: 'Music', render: cue => <div className="min-w-0"><p className="truncate font-semibold text-[color:var(--app-text)]" title={cue.title}>{cue.title}</p><p className="truncate text-[12px] text-[color:var(--app-muted)]">{cue.usageTitle}</p></div> },
              { key: 'composer', label: 'Composer and publisher', render: cue => <div className="min-w-0"><p className="truncate" title={cue.composer}>{cue.composer || 'No composer entered'}</p><p className="truncate text-[12px] text-[color:var(--app-muted)]" title={cue.publisher}>{cue.publisher || 'No publisher entered'}</p></div> },
              {
                key: 'cleared',
                label: 'Licence',
                className: 'w-[15%]',
                render: cue => {
                  const status = cue.clearanceStatus
                  if (status === 'cleared') return <StatusBadge variant="approved" label="Cleared" />
                  if (status === 'with_sp') return <StatusBadge variant="pending" label="With S&P" />
                  if (status === 'expired') return <StatusBadge variant="critical" label="Expired" />
                  if (cue.clearanceId) return <StatusBadge variant="flagged" label="Not cleared" />
                  return <StatusBadge variant="warning" label="Not linked" />
                },
              },
              ...(sheet.data.canEdit ? [{
                key: 'actions', label: '', align: 'right' as const, className: 'w-[12%]', render: (cue: Cue) => (
                  <div className="flex justify-end gap-1.5">
                    <button type="button" aria-label={`Edit ${cue.title}`} className={`${SMALL_BUTTON} !px-2.5`} onClick={() => setForm(cue)}><Pencil className="h-3.5 w-3.5" /></button>
                    <button type="button" aria-label={`Remove ${cue.title}`} className={`${SMALL_BUTTON} !px-2.5`} onClick={() => setRemoving(cue)}><Trash2 className="h-3.5 w-3.5" /></button>
                  </div>
                ),
              }] : []),
            ]}
          />
        )}
      {form && sheet.data ? <CueForm projectId={projectId} unit={unit} cue={form === 'new' ? null : form} music={sheet.data.clearances} onClose={() => setForm(null)} /> : null}
      <ConfirmAppModal
        open={Boolean(removing)}
        title={`Remove ${removing?.title ?? ''}?`}
        message="It leaves the cue sheet. The audit trail keeps a record of it."
        confirmLabel="Remove"
        isSubmitting={busy}
        onClose={() => setRemoving(null)}
        onConfirm={() => removing && run(() => postLegalService.removeCue(projectId, removing.id), `${removing.title} removed.`, () => setRemoving(null))}
      />
    </section>
  )
}

function CueForm({ projectId, unit, cue, music, onClose }: { projectId: string; unit: UnitOption; cue: Cue | null; music: CueSheet['clearances']; onClose: () => void }) {
  const { run, busy } = usePostAction(projectId)
  const [original] = useState<CueFields>({ startsAt: cue?.startsAt ?? '', endsAt: cue?.endsAt ?? '', title: cue?.title ?? '', composer: cue?.composer ?? '', publisher: cue?.publisher ?? '', usage: cue?.usage ?? USAGES[0].value, clearanceId: cue?.clearanceId ?? null })
  const [form, setForm] = useState(original)
  const time = (key: 'startsAt' | 'endsAt', label: string) => (
    <FormField label={label} required hint="HH:MM:SS"><input aria-label={label} required maxLength={8} pattern="\d{2}:[0-5]\d:[0-5]\d" title="HH:MM:SS" placeholder="00:01:30" className={`${FORM_INPUT_CLASS} font-mono`} value={form[key]} onChange={event => setForm({ ...form, [key]: event.target.value })} /></FormField>
  )
  return (
    <FormModal title={cue ? `Edit ${cue.title}` : 'Add cue'} subtitle={unit.label} busy={busy} onClose={onClose} onSubmit={() => run(() => (cue ? postLegalService.updateCue(projectId, cue.id, changedFields(original, form)) : postLegalService.addCue(projectId, unit.id, form)), `${form.title} saved.`, onClose)}>
      {time('startsAt', 'Starts')}
      {time('endsAt', 'Ends')}
      <FormField label="Title" required className="sm:col-span-2"><input aria-label="Title" required maxLength={200} className={FORM_INPUT_CLASS} value={form.title} onChange={event => setForm({ ...form, title: event.target.value })} /></FormField>
      <FormField label="Composer" hint="All of them"><input aria-label="Composer" maxLength={300} className={FORM_INPUT_CLASS} value={form.composer} onChange={event => setForm({ ...form, composer: event.target.value })} /></FormField>
      <FormField label="Publisher"><input aria-label="Publisher" maxLength={300} className={FORM_INPUT_CLASS} value={form.publisher} onChange={event => setForm({ ...form, publisher: event.target.value })} /></FormField>
      <FormField label="How it is used"><AppSelect ariaLabel="How it is used" value={form.usage} options={USAGES} onChange={usage => setForm({ ...form, usage })} /></FormField>
      <FormField label="Licence" hint="From Clearances"><AppSelect ariaLabel="Licence" value={form.clearanceId ?? ''} options={[{ value: '', label: 'Not linked' }, ...music.map(item => ({ value: item.id, label: item.title }))]} onChange={value => setForm({ ...form, clearanceId: value || null })} /></FormField>
    </FormModal>
  )
}
