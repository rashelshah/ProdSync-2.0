import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { AppDrawer, ConfirmAppModal, FormField } from '@/components/shared/AppModal'
import { AppSelect } from '@/components/shared/AppSelect'
import { DataTable } from '@/components/shared/DataTable'
import { SceneSelect } from '@/components/shared/SceneSelect'
import { FORM_BTN_PRIMARY, FORM_BTN_SECONDARY, FORM_INPUT_CLASS, FORM_TEXTAREA_CLASS } from '@/components/shared/formClasses'
import { StatusBadge } from '@/components/shared/StatusBadge'
import { TablePagination } from '@/components/shared/TablePagination'
import { EmptyState, ErrorState, LoadingState } from '@/components/system/SystemStates'
import { resolveErrorMessage, showError, showSuccess } from '@/lib/toast'
import { FormModal, Heading, LogLine, Row, SearchInput, SectionLabel, SMALL_BUTTON } from '@/modules/post/components/parts'
import { changedFields, optionalNumber, showDate, storageLevel, today, when } from '@/modules/post/format'
import { narrowRolls, PAGE, postQueries } from '@/modules/post/queries'
import { usePostAction } from '@/modules/post/usePostAction'
import type { PostOverview } from '@/services/post.service'
import {
  postMediaService, type AwaitingIngestScene, type ChecksumAlgorithm, type DriveCustody, type DriveMoveInput, type PostDrive, type PostMedia, type PostRoll, type PostStorage, type ProxyStatus, type RollCheck, type RollInput,
} from '@/services/postWork.service'

const ALGORITHMS = (['xxh64', 'xxh128', 'md5', 'sha1', 'sha256'] as const).map(value => ({ value, label: value.toUpperCase() }))
const PROXY: Record<ProxyStatus, { label: string; variant: 'idle' | 'info' | 'active' | 'critical' }> = {
  not_started: { label: 'Not started', variant: 'idle' },
  in_progress: { label: 'In progress', variant: 'info' },
  done: { label: 'Done', variant: 'active' },
  failed: { label: 'Failed', variant: 'critical' },
}
const PROXY_OPTIONS = (Object.keys(PROXY) as ProxyStatus[]).map(value => ({ value, label: PROXY[value].label }))
const BAR = { ok: 'bg-emerald-500', low: 'bg-amber-500', full: 'bg-red-500' }
const ICON_BUTTON = `${FORM_BTN_SECONDARY} !h-8 !px-2.5`
const FILTERS = [['', 'All', 'rolls'], ['attention', 'Needs attention', 'attention'], ['not_on_san', 'Not on SAN', 'notOnSan'], ['not_on_lto', 'Not on LTO', 'notOnLto'], ['no_proxy', 'No proxy', 'noProxy']] as const

type Dialog =
  | { type: 'drive'; drive?: PostDrive }
  | { type: 'move'; drive: PostDrive; kind: 'handover' | 'missing' }
  | { type: 'retire'; drive: PostDrive }
  | { type: 'history'; drive: PostDrive }
  | { type: 'roll'; roll?: PostRoll; seedScene?: AwaitingIngestScene }
  | { type: 'checks'; roll: PostRoll }
  | { type: 'remove-roll'; roll: PostRoll }
  | { type: 'storage'; storage?: PostStorage }
  | { type: 'remove-storage'; storage: PostStorage }

export function MediaTab({ projectId, me }: { projectId: string; me: PostOverview['me'] }) {
  const media = useQuery(postQueries.media(projectId))
  const awaiting = useQuery({ ...postQueries.awaitingIngest(projectId), enabled: me.tier !== 'vendor' })
  const { run, busy } = usePostAction(projectId)
  const [dialog, setDialog] = useState<Dialog | null>(null)
  const close = () => setDialog(null)

  if (media.isLoading) return <LoadingState message="Loading drives and storage..." />
  if (!media.data) return <ErrorState message={resolveErrorMessage(media.error)} retry={() => void media.refetch()} />
  const { drives, storages, summary, can } = media.data

  if (me.tier === 'vendor') {
    return (
      <section className="space-y-4">
        <Heading title="Drives with you" note="The production logs every drive it hands to you or gets back." />
        {drives.length === 0 ? <EmptyState icon="inventory_2" title="No drives with you" description="A drive appears here while it is in your hands." /> : (
          <div className="divide-y divide-[color:var(--app-border)]">
            {drives.map(drive => <Row key={drive.id} title={drive.label} note={drive.custody ? `Since ${when(drive.custody.since)}${drive.custody.location ? `, ${drive.custody.location}` : ''}` : ''}>{drive.custody ? <CustodyBadges custody={drive.custody} /> : null}</Row>)}
          </div>
        )}
      </section>
    )
  }

  const move = (drive: PostDrive, input: Omit<DriveMoveInput, 'after'>, success: string) =>
    run(() => postMediaService.moveDrive(projectId, drive.id, { after: drive.custody?.number ?? 0, ...input }), success, close)

  return (
    <div className="space-y-10">
      {awaiting.data && awaiting.data.length > 0 ? (
        <section className="space-y-3 border-b border-[color:var(--app-hairline)] pb-6">
          <Heading
            title="Awaiting ingest"
            note={`${awaiting.data.length} wrapped ${awaiting.data.length === 1 ? 'scene from Direction & Screenplay has' : 'scenes from Direction & Screenplay have'} no camera roll logged yet.`}
          />
          <div className="divide-y divide-[color:var(--app-hairline)]">
            {awaiting.data.slice(0, 6).map(scene => (
              <Row
                key={scene.id}
                title={`SC ${scene.sceneNumber} · ${scene.slugline}`}
                note={`${Math.max(1, scene.pageEighths)}/8 pg${scene.wrappedAt ? ` · Wrapped ${when(scene.wrappedAt)}` : ''}`}
              >
                {can.write ? (
                  <button
                    type="button"
                    className={SMALL_BUTTON}
                    onClick={() => setDialog({ type: 'roll', seedScene: scene })}
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />Log roll
                  </button>
                ) : null}
              </Row>
            ))}
          </div>
          {awaiting.data.length > 6 ? (
            <p className="text-[12px] text-[color:var(--app-muted)]">
              Plus {awaiting.data.length - 6} more wrapped scenes waiting for camera reports.
            </p>
          ) : null}
        </section>
      ) : null}

      <section className="space-y-4">
        <Heading title="Drives" note="Who has each drive now. Open one to follow it from set to SAN.">
          {can.write ? <button type="button" className={FORM_BTN_PRIMARY} onClick={() => setDialog({ type: 'drive' })}><Plus className="h-4 w-4" aria-hidden="true" />Add drive</button> : null}
        </Heading>
        {drives.length === 0 ? <EmptyState icon="inventory_2" title="No drives yet" description={can.write ? 'Add a drive when it leaves set.' : 'The data team adds them.'} /> : (
          <div className="divide-y divide-[color:var(--app-border)]">
            {drives.map(drive => (
              <DriveLine key={drive.id} drive={drive} can={can} busy={busy} open={setDialog} confirm={() => move(drive, { kind: 'received' }, `${drive.label} received.`)} />
            ))}
          </div>
        )}
      </section>

      <section className="space-y-4">
        <Heading title="SAN storage" note="Space left on the studio's servers, as last read.">
          {can.manage ? <button type="button" className={FORM_BTN_SECONDARY} onClick={() => setDialog({ type: 'storage' })}><Plus className="h-4 w-4" aria-hidden="true" />Add volume</button> : null}
        </Heading>
        {storages.length === 0 ? <p className="px-2 text-[13px] text-[color:var(--app-muted)]">{can.manage ? 'Add a volume to log copies to it.' : 'No volumes added yet.'}</p> : (
          <div className="divide-y divide-[color:var(--app-border)]">
            {storages.map(storage => <StorageLine key={storage.id} storage={storage} can={can} open={setDialog} />)}
          </div>
        )}
      </section>

      <Rolls projectId={projectId} media={media.data} summary={summary} open={setDialog} />

      {dialog?.type === 'drive' ? <DriveForm projectId={projectId} drive={dialog.drive} onClose={close} /> : null}
      {dialog?.type === 'move' ? <MoveForm dialog={dialog} recipients={media.data.recipients} busy={busy} onClose={close} onMove={move} /> : null}
      {dialog?.type === 'history' ? <DriveHistory key={dialog.drive.id} projectId={projectId} drive={dialog.drive} onClose={close} /> : null}
      {dialog?.type === 'roll' ? <RollForm projectId={projectId} roll={dialog.roll} seedScene={dialog.seedScene} drives={drives} onClose={close} /> : null}
      {dialog?.type === 'checks' ? <RollChecks key={dialog.roll.id} projectId={projectId} roll={dialog.roll} media={media.data} onClose={close} /> : null}
      {dialog?.type === 'storage' ? <StorageForm projectId={projectId} storage={dialog.storage} canManage={can.manage} onClose={close} /> : null}
      <ConfirmAppModal
        open={dialog?.type === 'retire'} title={dialog?.type === 'retire' ? `Retire ${dialog.drive.label}?` : ''} confirmLabel="Retire" isSubmitting={busy} onClose={close}
        message="It can no longer be used for new rolls. Its history stays, and you can hand it out again later."
        onConfirm={() => dialog?.type === 'retire' && move(dialog.drive, { kind: 'retired' }, `${dialog.drive.label} retired.`)}
      />
      <ConfirmAppModal
        open={dialog?.type === 'remove-roll'} title={dialog?.type === 'remove-roll' ? `Remove roll ${dialog.roll.roll}?` : ''} confirmLabel="Remove" isSubmitting={busy} onClose={close}
        message="Use this for a roll logged by mistake. It leaves the camera reports; the audit trail keeps a record of it."
        onConfirm={() => dialog?.type === 'remove-roll' && run(() => postMediaService.removeRoll(projectId, dialog.roll.id), `Roll ${dialog.roll.roll} removed.`, close)}
      />
      <ConfirmAppModal
        open={dialog?.type === 'remove-storage'} title={dialog?.type === 'remove-storage' ? `Remove ${dialog.storage.name}?` : ''} confirmLabel="Remove" isSubmitting={busy} onClose={close}
        message="Rolls verified on it keep saying so. Nothing is deleted from the server itself."
        onConfirm={() => dialog?.type === 'remove-storage' && run(() => postMediaService.removeStorage(projectId, dialog.storage.id), `${dialog.storage.name} removed.`, close)}
      />
    </div>
  )
}

function CustodyBadges({ custody }: { custody: DriveCustody }) {
  return (
    <>
      {custody.kind === 'missing' ? <StatusBadge variant="critical" label="Missing" /> : null}
      {custody.kind === 'retired' ? <StatusBadge variant="idle" label="Retired" /> : null}
      {custody.kind === 'handover' && !custody.confirmed ? <StatusBadge variant="pending" label="Not confirmed" /> : null}
      {custody.condition === 'damaged' ? <StatusBadge variant="critical" label="Damaged" /> : null}
    </>
  )
}

function DriveLine({ drive, can, busy, open, confirm }: { drive: PostDrive; can: PostMedia['can']; busy: boolean; open: (dialog: Dialog) => void; confirm: () => void }) {
  const { custody, rolls } = drive
  const retired = custody?.kind === 'retired'
  const waiting = custody?.kind === 'handover' && !custody.confirmed
  const where = !custody ? 'Nobody logged yet'
    : `${custody.kind === 'missing' ? 'Last with' : retired ? 'Retired, last with' : 'With'} ${custody.isYou ? 'you' : custody.holder}${custody.location ? `, ${custody.location}` : ''}, since ${when(custody.since)}`
  const carries = !rolls?.total ? 'No rolls'
    : `${rolls.total} ${rolls.total === 1 ? 'roll' : 'rolls'}, ${rolls.notOnSan > 0 ? `${rolls.notOnSan} not verified on SAN` : rolls.safeToReuse ? 'all safe on SAN and LTO' : 'all on SAN, LTO still to do'}`
  return (
    <Row
      title={<><button type="button" className="hover:underline" onClick={() => open({ type: 'history', drive })}>{drive.label}</button>{custody ? <CustodyBadges custody={custody} /> : null}</>}
      note={<><p>{where}</p><p>{carries}</p></>}
    >
      {can.write && waiting && (custody.isYou || can.manage) ? <button type="button" className={`${FORM_BTN_PRIMARY} !h-8 text-[12px]`} disabled={busy} onClick={confirm}>Confirm receipt</button> : null}
      {can.write && (!retired || can.manage) ? <button type="button" className={SMALL_BUTTON} onClick={() => open({ type: 'move', drive, kind: 'handover' })}>{custody?.kind === 'missing' ? 'Found it' : 'Hand over'}</button> : null}
      {can.write && custody && !retired && custody.kind !== 'missing' ? <button type="button" className={SMALL_BUTTON} onClick={() => open({ type: 'move', drive, kind: 'missing' })}>Report missing</button> : null}
      {can.manage && !retired ? <button type="button" className={SMALL_BUTTON} onClick={() => open({ type: 'retire', drive })}>Retire</button> : null}
      {can.manage ? <button type="button" aria-label={`Edit ${drive.label}`} className={ICON_BUTTON} onClick={() => open({ type: 'drive', drive })}><Pencil className="h-3.5 w-3.5" /></button> : null}
    </Row>
  )
}

function StorageLine({ storage, can, open }: { storage: PostStorage; can: PostMedia['can']; open: (dialog: Dialog) => void }) {
  const { percent, tone } = storageLevel(storage.usedTb, storage.capacityTb)
  const free = Math.round((storage.capacityTb - storage.usedTb) * 100) / 100
  return (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-3 px-2 py-3">
      <div className="min-w-0 flex-1 basis-64 space-y-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-[13.5px] font-semibold text-[color:var(--app-text)]">{storage.name}</p>
          {tone !== 'ok' ? <StatusBadge variant={tone === 'full' ? 'critical' : 'warning'} label={tone === 'full' ? 'Almost full' : 'Running low'} /> : null}
        </div>
        <div role="meter" aria-label={`${storage.name} used`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(percent)} className="h-2 overflow-hidden rounded-full bg-[color:var(--app-surface-muted)]">
          <div className={`h-full rounded-full ${BAR[tone]}`} style={{ width: `${percent}%` }} />
        </div>
        <p className="text-[12px] text-[color:var(--app-muted)]">{free} TB free of {storage.capacityTb} TB. Read by {storage.readBy}, {when(storage.readAt)}</p>
      </div>
      {can.write ? (
        <div className="flex shrink-0 gap-2">
          <button type="button" className={SMALL_BUTTON} onClick={() => open({ type: 'storage', storage })}>{can.manage ? 'Update' : 'Log reading'}</button>
          {can.manage ? <button type="button" aria-label={`Remove ${storage.name}`} className={ICON_BUTTON} onClick={() => open({ type: 'remove-storage', storage })}><Trash2 className="h-3.5 w-3.5" /></button> : null}
        </div>
      ) : null}
    </div>
  )
}

const COPY = { verified: { label: 'Verified', variant: 'verified' }, mismatch: { label: 'Mismatch', variant: 'mismatch' }, none: { label: 'Not logged', variant: 'idle' } } as const

function CopyBadge({ copy }: { copy: PostRoll['san'] }) {
  return (
    <div className="space-y-1">
      <StatusBadge {...COPY[copy.state]} />
      {copy.where ? <p className="truncate text-[12px] text-[color:var(--app-muted)]" title={copy.where}>{copy.where}</p> : null}
    </div>
  )
}

function Rolls({ projectId, media, summary, open }: { projectId: string; media: PostMedia; summary: PostMedia['summary']; open: (dialog: Dialog) => void }) {
  const { can, drives } = media
  const { run, busy } = usePostAction(projectId)
  const [state, setState] = useState('')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const client = useQueryClient()
  const rolls = useQuery({
    ...postQueries.rolls(projectId, state, search, page),
    placeholderData: previous => narrowRolls(client.getQueryData(postQueries.rolls(projectId).queryKey), state, search) ?? previous,
  })
  // The last roll of the last page can go away while someone is on it.
  if (page > 1 && rolls.data?.rolls.length === 0 && !rolls.isPlaceholderData) setPage(1)
  const labels = new Map(drives.map(drive => [drive.id, drive.label]))

  return (
    <section className="space-y-4">
      <Heading title="Camera reports" note="Every card or roll shot, and whether its copies match what was recorded on set.">
        {can.write ? <button type="button" className={FORM_BTN_PRIMARY} onClick={() => open({ type: 'roll' })}><Plus className="h-4 w-4" aria-hidden="true" />Log roll</button> : null}
      </Heading>
      <div className="flex flex-wrap items-center gap-2">
        <SearchInput label="Search rolls, cameras, scenes" onSearch={value => { setSearch(value); setPage(1) }} />
        {FILTERS.map(([value, label, count]) => (
          <button key={value} type="button" aria-pressed={state === value} className={`${SMALL_BUTTON} ${state === value ? '!border-[color:var(--app-accent)] !text-[color:var(--app-accent)]' : ''}`} onClick={() => { setState(value); setPage(1) }}>
            {label} <span className="tabular-nums opacity-70">{summary?.[count] ?? 0}</span>
          </button>
        ))}
      </div>

      {rolls.isError && !rolls.data ? <ErrorState message={resolveErrorMessage(rolls.error)} retry={() => void rolls.refetch()} />
        : !rolls.data ? <p className="px-2 text-[13px] text-[color:var(--app-muted)]">Loading camera reports...</p>
          : rolls.data.rolls.length === 0 ? <EmptyState icon="movie" title={summary?.rolls ? 'No rolls match' : 'No camera reports yet'} description={summary?.rolls ? 'Try another search or filter.' : can.write ? 'Log each card or roll as it comes off the camera.' : 'The data team logs them.'} />
            : (
              <>
                <DataTable
                  className="[&_table]:min-w-[900px]"
                  data={rolls.data.rolls}
                  getKey={roll => roll.id}
                  columns={[
                    {
                      key: 'roll', label: 'Roll', className: 'w-[19%]', render: roll => (
                        <div className="min-w-0">
                          <button type="button" className="font-semibold text-[color:var(--app-text)] hover:underline" onClick={() => open({ type: 'checks', roll })}>{roll.roll}</button>
                          <p className="truncate text-[12px] text-[color:var(--app-muted)]">{[showDate(roll.shootDate), roll.camera && `Cam ${roll.camera}`].filter(Boolean).join(', ')}</p>
                        </div>
                      ),
                    },
                    { key: 'scenes', label: 'Scenes', render: roll => <span className="block truncate" title={roll.scenes}>{roll.scenes || '-'}</span> },
                    { key: 'drive', label: 'Drive', render: roll => (roll.driveId ? labels.get(roll.driveId) ?? '-' : '-') },
                    { key: 'san', label: 'SAN', render: roll => <CopyBadge copy={roll.san} /> },
                    { key: 'lto', label: 'LTO', render: roll => <CopyBadge copy={roll.lto} /> },
                    {
                      key: 'proxy', label: 'Proxy', render: roll => (can.write
                        ? <AppSelect size="sm" ariaLabel={`Proxy status of ${roll.roll}`} disabled={busy} value={roll.proxyStatus} options={PROXY_OPTIONS} onChange={value => run(() => postMediaService.updateRoll(projectId, roll.id, { proxyStatus: value as ProxyStatus }), `Proxy of ${roll.roll}: ${PROXY[value as ProxyStatus].label.toLowerCase()}.`)} />
                        : <StatusBadge {...PROXY[roll.proxyStatus]} />),
                    },
                    ...(can.write ? [{
                      key: 'actions', label: '', align: 'right' as const, render: (roll: PostRoll) => (
                        <div className="flex justify-end gap-1.5">
                          <button type="button" className={SMALL_BUTTON} onClick={() => open({ type: 'checks', roll })}>Checksums</button>
                          <button type="button" aria-label={`Edit ${roll.roll}`} className={ICON_BUTTON} onClick={() => open({ type: 'roll', roll })}><Pencil className="h-3.5 w-3.5" /></button>
                          {can.manage ? <button type="button" aria-label={`Remove ${roll.roll}`} className={ICON_BUTTON} onClick={() => open({ type: 'remove-roll', roll })}><Trash2 className="h-3.5 w-3.5" /></button> : null}
                        </div>
                      ),
                    }] : []),
                  ]}
                />
                {rolls.data.total > PAGE ? <TablePagination page={page} pageSize={PAGE} totalItems={rolls.data.total} onPageChange={setPage} itemLabel="rolls" /> : null}
              </>
            )}
    </section>
  )
}

function DriveForm({ projectId, drive, onClose }: { projectId: string; drive?: PostDrive; onClose: () => void }) {
  const { run, busy } = usePostAction(projectId)
  const [form, setForm] = useState({ label: drive?.label ?? '', serial: drive?.serial ?? '', capacityTb: String(drive?.capacityTb ?? ''), location: '' })
  const save = () => {
    const { location, ...rest } = form
    const input = { ...rest, capacityTb: optionalNumber(form.capacityTb) }
    run(() => (drive ? postMediaService.updateDrive(projectId, drive.id, changedFields({ label: drive.label, serial: drive.serial, capacityTb: drive.capacityTb }, input)) : postMediaService.addDrive(projectId, { ...input, location })), `${form.label} saved.`, onClose)
  }
  return (
    <FormModal title={drive ? `Edit ${drive.label}` : 'Add drive'} subtitle={drive ? undefined : 'It is logged as being with you until you hand it over.'} busy={busy} onSubmit={save} onClose={onClose}>
      <FormField label="Label on the drive" required className="sm:col-span-2"><input aria-label="Label on the drive" required maxLength={80} placeholder="SHUTTLE-01" className={FORM_INPUT_CLASS} value={form.label} onChange={event => setForm({ ...form, label: event.target.value })} /></FormField>
      <FormField label="Serial number" hint="Optional"><input aria-label="Serial number" maxLength={120} className={FORM_INPUT_CLASS} value={form.serial} onChange={event => setForm({ ...form, serial: event.target.value })} /></FormField>
      <FormField label="Capacity (TB)" hint="Optional"><input aria-label="Capacity (TB)" type="number" min={0.01} step="any" className={FORM_INPUT_CLASS} value={form.capacityTb} onChange={event => setForm({ ...form, capacityTb: event.target.value })} /></FormField>
      {drive ? null : <FormField label="Where is it?" hint="Optional" className="sm:col-span-2"><input aria-label="Where is it?" maxLength={160} placeholder="Set, camera truck" className={FORM_INPUT_CLASS} value={form.location} onChange={event => setForm({ ...form, location: event.target.value })} /></FormField>}
    </FormModal>
  )
}

function MoveForm({ dialog, recipients, busy, onClose, onMove }: {
  dialog: Extract<Dialog, { type: 'move' }>
  recipients: PostMedia['recipients']
  busy: boolean
  onClose: () => void
  onMove: (drive: PostDrive, input: Omit<DriveMoveInput, 'after'>, success: string) => void
}) {
  const { drive, kind } = dialog
  const [to, setTo] = useState('')
  const [form, setForm] = useState<{ name: string; location: string; condition: 'good' | 'damaged'; note: string }>({ name: '', location: '', condition: drive.custody?.condition ?? 'good', note: '' })
  const missing = kind === 'missing'
  const options = [
    ...(recipients?.members ?? []).map(member => ({ value: `member:${member.id}`, label: member.name, description: member.title })),
    ...(recipients?.vendors ?? []).map(vendor => ({ value: `vendor:${vendor.id}`, label: vendor.name, description: 'Vendor' })),
    { value: 'other', label: 'Someone else', description: 'A courier, a vault, anyone without a login' },
  ]
  const submit = () => {
    if (missing) return onMove(drive, { kind, note: form.note }, `${drive.label} reported missing.`)
    if (!to) return showError('Choose who receives the drive.')
    const [type, id] = to.split(':')
    onMove(drive, {
      kind, location: form.location, condition: form.condition, note: form.note,
      to: type === 'other' ? { type, name: form.name } : { type: type as 'member' | 'vendor', id },
    }, `${drive.label} handed over.`)
  }
  return (
    <FormModal title={missing ? `Report ${drive.label} missing` : `Hand over ${drive.label}`} subtitle={missing ? 'It is marked as missing until someone logs where it turned up.' : 'Someone on the post team confirms receipt. Lines in this log cannot be changed later.'} submitLabel={missing ? 'Report missing' : 'Hand over'} busy={busy} onSubmit={submit} onClose={onClose}>
      {missing ? null : (
        <>
          <FormField label="Who receives it?" required className="sm:col-span-2"><AppSelect ariaLabel="Who receives it?" searchable value={to} options={options} onChange={setTo} placeholder="Choose a person or vendor" /></FormField>
          {to === 'other' ? <FormField label="Their name" required className="sm:col-span-2"><input aria-label="Their name" required minLength={2} maxLength={120} className={FORM_INPUT_CLASS} value={form.name} onChange={event => setForm({ ...form, name: event.target.value })} /></FormField> : null}
          <FormField label="Where to?" hint="Optional"><input aria-label="Where to?" maxLength={160} placeholder="Edit studio" className={FORM_INPUT_CLASS} value={form.location} onChange={event => setForm({ ...form, location: event.target.value })} /></FormField>
          <FormField label="Condition"><AppSelect ariaLabel="Condition" value={form.condition} options={[{ value: 'good', label: 'Good' }, { value: 'damaged', label: 'Damaged' }]} onChange={value => setForm({ ...form, condition: value as 'good' | 'damaged' })} /></FormField>
        </>
      )}
      <FormField label={missing ? 'What happened, and where was it last seen?' : 'Note'} required={missing} hint={missing ? undefined : 'Optional'} className="sm:col-span-2"><textarea aria-label={missing ? 'What happened, and where was it last seen?' : 'Note'} required={missing} maxLength={1000} className={FORM_TEXTAREA_CLASS} value={form.note} onChange={event => setForm({ ...form, note: event.target.value })} /></FormField>
    </FormModal>
  )
}

function DriveHistory({ projectId, drive, onClose }: { projectId: string; drive: PostDrive; onClose: () => void }) {
  const history = useQuery({ queryKey: ['post', projectId, 'drive', drive.id], queryFn: () => postMediaService.drive(projectId, drive.id) })
  const line = (move: NonNullable<typeof history.data>['moves'][number]) =>
    move.kind === 'missing' ? `Reported missing, last with ${move.holder}`
      : move.kind === 'retired' ? 'Retired'
        : move.kind === 'received' ? `${move.holder} confirmed receipt`
          : move.from ? `${move.from} to ${move.holder}` : `With ${move.holder}`
  return (
    <AppDrawer open onClose={onClose} kicker="Drive" title={drive.label} subtitle={[drive.serial, drive.capacityTb && `${drive.capacityTb} TB`].filter(Boolean).join(', ') || undefined}>
      {history.isError ? <ErrorState message={resolveErrorMessage(history.error)} retry={() => void history.refetch()} /> : !history.data ? <p className="text-[13px] text-[color:var(--app-muted)]">Loading...</p> : (
        <div className="space-y-6">
          <section className="space-y-2">
            <SectionLabel>On this drive</SectionLabel>
            {history.data.rolls.length === 0 ? <p className="text-[13px] text-[color:var(--app-muted)]">No rolls logged on it.</p> : (
              <div className="divide-y divide-[color:var(--app-border)]">
                {history.data.rolls.map(roll => (
                  <Row key={roll.id} title={roll.roll} note={`${showDate(roll.shootDate)}${roll.scenes ? `, scenes ${roll.scenes}` : ''}`}>
                    <StatusBadge variant={COPY[roll.san.state].variant} label={`SAN: ${COPY[roll.san.state].label}`} />
                    <StatusBadge variant={COPY[roll.lto.state].variant} label={`LTO: ${COPY[roll.lto.state].label}`} />
                  </Row>
                ))}
              </div>
            )}
          </section>
          <section className="space-y-2">
            <SectionLabel>Who had it</SectionLabel>
            <ol className="space-y-3">
              {history.data.moves.map((move, index) => (
                <LogLine key={move.number} title={<>{line(move)}{/* Only the newest line can still be waiting for a confirmation. */}<CustodyBadges custody={index === 0 ? move : { ...move, confirmed: true }} /></>} note={`${when(move.since)}${move.location ? `, ${move.location}` : ''}. Logged by ${move.loggedBy}`}>
                  {move.note ? <p className="whitespace-pre-wrap text-[13px] text-[color:var(--app-text-secondary)]">{move.note}</p> : null}
                </LogLine>
              ))}
            </ol>
          </section>
        </div>
      )}
    </AppDrawer>
  )
}

function RollForm({ projectId, roll, seedScene, drives, onClose }: { projectId: string; roll?: PostRoll; seedScene?: AwaitingIngestScene; drives: PostDrive[]; onClose: () => void }) {
  const { run, busy } = usePostAction(projectId)
  const queryClient = useQueryClient()
  const [original] = useState<RollInput>(() => ({
    roll: roll?.roll ?? '',
    shootDate: roll?.shootDate ?? today(),
    camera: roll?.camera ?? '',
    scenes: roll?.scenes ?? (seedScene ? seedScene.sceneNumber : ''),
    sceneId: roll?.sceneId ?? seedScene?.id ?? null,
    sceneIds: roll?.sceneIds ?? (seedScene ? [seedScene.id] : []),
    clipCount: roll?.clipCount ?? null,
    sizeGb: roll?.sizeGb ?? null,
    notes: roll?.notes ?? '',
    driveId: roll?.driveId ?? null,
  }))
  const [form, setForm] = useState(original)
  const [check, setCheck] = useState<{ algorithm: ChecksumAlgorithm; checksum: string }>({ algorithm: 'xxh64', checksum: '' })
  const usable = drives.filter(drive => drive.custody?.kind !== 'retired' || drive.id === form.driveId)
  const save = () => run(
    async () => {
      if (roll) {
        await postMediaService.updateRoll(projectId, roll.id, changedFields(original, form))
      } else {
        await postMediaService.addRoll(projectId, { ...form, ...(check.checksum.trim() && { check }) })
      }
      await queryClient.invalidateQueries({ queryKey: ['screenplay-scenes', projectId] })
    },
    `Roll ${form.roll} saved.`,
    onClose,
  )
  return (
    <FormModal title={roll ? `Edit roll ${roll.roll}` : 'Log roll'} busy={busy} onSubmit={save} onClose={onClose}>
      <FormField label="Card or roll" required><input aria-label="Card or roll" required maxLength={60} placeholder="A001" className={FORM_INPUT_CLASS} value={form.roll} onChange={event => setForm({ ...form, roll: event.target.value })} /></FormField>
      <FormField label="Shoot date" required><input aria-label="Shoot date" type="date" required className={FORM_INPUT_CLASS} value={form.shootDate} onChange={event => setForm({ ...form, shootDate: event.target.value })} /></FormField>
      <FormField label="Camera" hint="Optional"><input aria-label="Camera" maxLength={60} placeholder="A" className={FORM_INPUT_CLASS} value={form.camera} onChange={event => setForm({ ...form, camera: event.target.value })} /></FormField>
      <FormField label="Linked scene" hint="From Direction & Screenplay">
        <SceneSelect
          projectId={projectId}
          value={form.sceneId ?? null}
          sceneLabel={form.scenes}
          onChange={selection =>
            setForm({
              ...form,
              sceneId: selection.sceneId,
              sceneIds: selection.sceneId ? [selection.sceneId] : [],
              scenes: selection.sceneNumber || selection.sceneLabel || form.scenes,
            })
          }
          placeholder="Select wrapped scene..."
        />
      </FormField>
      <FormField label="Scenes covered" hint="Comma-separated if multiple" className="sm:col-span-2"><input aria-label="Scenes covered" maxLength={200} placeholder="12, 14A" className={FORM_INPUT_CLASS} value={form.scenes} onChange={event => setForm({ ...form, scenes: event.target.value })} /></FormField>
      <FormField label="Clips" hint="Optional"><input aria-label="Clips" type="number" min={0} step={1} className={FORM_INPUT_CLASS} value={form.clipCount ?? ''} onChange={event => setForm({ ...form, clipCount: optionalNumber(event.target.value) })} /></FormField>
      <FormField label="Size (GB)" hint="Optional"><input aria-label="Size (GB)" type="number" min={0} step="any" className={FORM_INPUT_CLASS} value={form.sizeGb ?? ''} onChange={event => setForm({ ...form, sizeGb: optionalNumber(event.target.value) })} /></FormField>
      <FormField label="Drive" hint="Optional" className="sm:col-span-2"><AppSelect ariaLabel="Drive" value={form.driveId ?? ''} options={[{ value: '', label: 'Not on a drive yet' }, ...usable.map(drive => ({ value: drive.id, label: drive.label }))]} onChange={value => setForm({ ...form, driveId: value || null })} /></FormField>
      {roll ? null : (
        <>
          <FormField label="Checksum kind"><AppSelect ariaLabel="Checksum kind" value={check.algorithm} options={ALGORITHMS} onChange={value => setCheck({ ...check, algorithm: value as ChecksumAlgorithm })} /></FormField>
          <FormField label="Checksum from set" hint="Can be added later"><input aria-label="Checksum from set" maxLength={128} className={`${FORM_INPUT_CLASS} font-mono`} value={check.checksum} onChange={event => setCheck({ ...check, checksum: event.target.value })} /></FormField>
        </>
      )}
      <FormField label="Notes" hint="Optional" className="sm:col-span-2"><textarea aria-label="Notes" maxLength={2000} className={FORM_TEXTAREA_CLASS} value={form.notes} onChange={event => setForm({ ...form, notes: event.target.value })} /></FormField>
    </FormModal>
  )
}

const TARGETS: Record<RollCheck['target'], string> = { set: 'From set', san: 'SAN copy', lto: 'LTO tape' }

function RollChecks({ projectId, roll, media, onClose }: { projectId: string; roll: PostRoll; media: PostMedia; onClose: () => void }) {
  const { can, storages } = media
  const { run, busy } = usePostAction(projectId)
  const checks = useQuery({ queryKey: ['post', projectId, 'checks', roll.id], queryFn: () => postMediaService.checks(projectId, roll.id) })
  const set = checks.data?.find(check => check.target === 'set')
  const [picked, setPicked] = useState<RollCheck['target'] | null>(null)
  const [form, setForm] = useState<{ algorithm: ChecksumAlgorithm; checksum: string; storageId: string; tape: string }>({ algorithm: 'xxh64', checksum: '', storageId: storages[0]?.id ?? '', tape: '' })
  const target = set ? picked ?? 'san' : 'set'
  const targets = !set ? ['set' as const] : [...(can.manage ? ['set' as const] : []), 'san' as const, 'lto' as const]
  const algorithm = set && target !== 'set' ? set.algorithm : form.algorithm

  const save = () => run(async () => {
    const { matched } = await postMediaService.addCheck(projectId, roll.id, {
      target, algorithm, checksum: form.checksum, ...(target === 'san' && { storageId: form.storageId || undefined }), ...(target === 'lto' && { tape: form.tape }),
    })
    if (matched === false) showError(`${roll.roll} does not match the checksum from set. Copy it again before the drive is reused.`)
    else showSuccess(matched ? `${roll.roll} matches. The ${target === 'san' ? 'SAN' : 'LTO'} copy is verified.` : 'Checksum from set logged.')
  }, undefined, () => setForm({ ...form, checksum: '' }))

  return (
    <AppDrawer open onClose={onClose} kicker="Checksums" title={`Roll ${roll.roll}`} subtitle={[showDate(roll.shootDate), roll.scenes && `scenes ${roll.scenes}`, roll.clipCount !== null && `${roll.clipCount} clips`, roll.sizeGb !== null && `${roll.sizeGb} GB`].filter(Boolean).join(', ')} isSubmitting={busy}>
      <div className="space-y-6">
        {roll.notes ? <p className="whitespace-pre-wrap text-[13px] text-[color:var(--app-text-secondary)]">{roll.notes}</p> : null}
        {checks.isError ? <ErrorState message={resolveErrorMessage(checks.error)} retry={() => void checks.refetch()} /> : !checks.data ? <p className="text-[13px] text-[color:var(--app-muted)]">Loading...</p> : (
          <>
            {can.write ? (
              <form className="space-y-4" onSubmit={event => { event.preventDefault(); save() }}>
                <SectionLabel>{set ? 'Check a copy' : 'Start with the checksum from set'}</SectionLabel>
                <div className="grid gap-4 sm:grid-cols-2">
                  <FormField label="What did you check?"><AppSelect ariaLabel="What did you check?" value={target} options={targets.map(value => ({ value, label: value === 'set' && set ? 'Correct the one from set' : TARGETS[value] }))} onChange={value => setPicked(value as RollCheck['target'])} /></FormField>
                  {target === 'san' ? <FormField label="Volume" required><AppSelect ariaLabel="Volume" value={form.storageId} options={storages.map(storage => ({ value: storage.id, label: storage.name }))} placeholder="No volumes added yet" onChange={storageId => setForm({ ...form, storageId })} /></FormField> : null}
                  {target === 'lto' ? <FormField label="Tape label" required><input aria-label="Tape label" required maxLength={80} className={FORM_INPUT_CLASS} value={form.tape} onChange={event => setForm({ ...form, tape: event.target.value })} /></FormField> : null}
                  {target === 'set' ? <FormField label="Checksum kind"><AppSelect ariaLabel="Checksum kind" value={form.algorithm} options={ALGORITHMS} onChange={value => setForm({ ...form, algorithm: value as ChecksumAlgorithm })} /></FormField> : null}
                </div>
                <FormField label={`${algorithm.toUpperCase()} checksum`} required hint={target === 'set' ? undefined : 'Compared for you'}><input aria-label="Checksum" required maxLength={128} className={`${FORM_INPUT_CLASS} font-mono`} value={form.checksum} onChange={event => setForm({ ...form, checksum: event.target.value })} /></FormField>
                <button type="submit" className={FORM_BTN_PRIMARY} disabled={busy}>{busy ? 'Saving...' : target === 'set' ? 'Log checksum' : 'Compare and log'}</button>
              </form>
            ) : null}
            <section className="space-y-2">
              <SectionLabel>History</SectionLabel>
              {checks.data.length === 0 ? <p className="text-[13px] text-[color:var(--app-muted)]">No checksums logged yet.</p> : (
                <ol className="space-y-3">
                  {checks.data.map((check, index) => (
                    <LogLine key={index} title={<>{TARGETS[check.target]}{check.where ? `: ${check.where}` : ''}{check.matched === null ? null : <StatusBadge {...COPY[check.matched ? 'verified' : 'mismatch']} />}</>} note={`${when(check.createdAt)}. Logged by ${check.loggedBy}`}>
                      <p className="break-all font-mono text-[12px] text-[color:var(--app-text-secondary)]">{check.algorithm.toUpperCase()} {check.checksum}</p>
                    </LogLine>
                  ))}
                </ol>
              )}
            </section>
          </>
        )}
      </div>
    </AppDrawer>
  )
}

function StorageForm({ projectId, storage, canManage, onClose }: { projectId: string; storage?: PostStorage; canManage: boolean; onClose: () => void }) {
  const { run, busy } = usePostAction(projectId)
  const [form, setForm] = useState({ name: storage?.name ?? '', capacityTb: String(storage?.capacityTb ?? ''), usedTb: String(storage?.usedTb ?? '') })
  const save = () => {
    const usedTb = Number(form.usedTb)
    const input = { name: form.name, capacityTb: Number(form.capacityTb), usedTb }
    // Renaming is not a reading, but saving an unchanged form is: the number was checked and is still right.
    const changes = storage ? changedFields({ name: storage.name, capacityTb: storage.capacityTb, usedTb: storage.usedTb }, input) : {}
    run(() => (!storage ? postMediaService.addStorage(projectId, input)
      : postMediaService.updateStorage(projectId, storage.id, Object.keys(changes).length > 0 ? changes : { usedTb })), `${form.name} saved.`, onClose)
  }
  return (
    <FormModal title={storage ? `Update ${storage.name}` : 'Add SAN volume'} busy={busy} onSubmit={save} onClose={onClose}>
      {canManage ? (
        <>
          <FormField label="Name" required className="sm:col-span-2"><input aria-label="Name" required maxLength={80} placeholder="SAN 1" className={FORM_INPUT_CLASS} value={form.name} onChange={event => setForm({ ...form, name: event.target.value })} /></FormField>
          <FormField label="Capacity (TB)" required><input aria-label="Capacity (TB)" type="number" required min={0.01} step="any" className={FORM_INPUT_CLASS} value={form.capacityTb} onChange={event => setForm({ ...form, capacityTb: event.target.value })} /></FormField>
        </>
      ) : null}
      <FormField label="Used now (TB)" required><input aria-label="Used now (TB)" type="number" required min={0} max={form.capacityTb || undefined} step="any" className={FORM_INPUT_CLASS} value={form.usedTb} onChange={event => setForm({ ...form, usedTb: event.target.value })} /></FormField>
    </FormModal>
  )
}
