import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import {
  AlertTriangle,
  ArrowRightLeft,
  Camera,
  Check,
  CheckCircle2,
  Database,
  Film,
  HardDrive,
  Loader2,
  Plus,
  Trash2,
} from 'lucide-react'
import { useSearchParams } from 'react-router-dom'
import { AppDrawer, ConfirmAppModal, FormField } from '@/components/shared/AppModal'
import { AppSelect } from '@/components/shared/AppSelect'
import { AppTooltip } from '@/components/shared/AppTooltip'
import { ModuleTabs } from '@/components/shared/ModuleTabs'
import { SceneSelect } from '@/components/shared/SceneSelect'
import { StatusBadge } from '@/components/shared/StatusBadge'
import { TaperedDivider } from '@/components/shared/TaperedDivider'
import { FORM_BTN_PRIMARY, FORM_BTN_SECONDARY, FORM_INPUT_CLASS, FORM_TEXTAREA_CLASS } from '@/components/shared/formClasses'
import { EmptyState, ErrorState, LoadingState } from '@/components/system/SystemStates'
import { resolveErrorMessage } from '@/lib/toast'
import { changedFields, optionalNumber, storageLevel, today } from '@/modules/post/format'
import { postQueries, narrowRolls } from '@/modules/post/queries'
import { usePostAction } from '@/modules/post/usePostAction'
import {
  AnimatedProgressBar,
  ChecksumChip,
  CollapsibleSection,
  FilterPill,
  ItemCodeBadge,
  JargonTerm,
  QuietChip,
  RelativeTimestamp,
  StudioTable,
  TabPanelFade,
  TargetDateText,
} from '@/modules/post/components/StudioPrimitives'
import { STUDIO_JARGON, useTablePagination } from '@/modules/post/studioHelpers'
import { ActionButtons, Facts, FormModal, LogLine, SearchInput, SectionLabel, SMALL_BUTTON } from '@/modules/post/components/parts'
import type { PostOverview } from '@/services/post.service'
import {
  postMediaService,
  type AwaitingIngestScene,
  type PostDrive as DriveSummary,
  type PostMedia as MediaOverview,
  type PostRoll,
  type RollInput as RollFields,
  type PostStorage as StorageVolume,
} from '@/services/postWork.service'
import { cn } from '@/utils'

type MediaSection = 'drives' | 'rolls' | 'storage'
const ALGORITHMS = ['xxh64', 'xxh128', 'md5', 'sha1', 'sha256'] as const
const PROXY_LABELS: Record<PostRoll['proxyStatus'], { label: string; variant: 'idle' | 'pending' | 'approved' | 'rejected' }> = {
  not_started: { label: 'None', variant: 'idle' },
  in_progress: { label: 'Making', variant: 'pending' },
  done: { label: 'Ready', variant: 'approved' },
  failed: { label: 'Failed', variant: 'rejected' },
}

const driveNeedsAttention = (d: DriveSummary) =>
  d.custody?.kind === 'missing' || d.custody?.condition === 'damaged' || (Boolean(d.custody) && !d.custody?.confirmed)

function storageTierOf(name: string): 'Active SAN' | 'Nearline' | 'Archive' {
  const lower = name.toLowerCase()
  if (lower.includes('archive') || lower.includes('lto') || lower.includes('cold') || lower.includes('tape')) return 'Archive'
  if (lower.includes('nearline') || lower.includes('nas') || lower.includes('backup') || lower.includes('cache')) return 'Nearline'
  return 'Active SAN'
}

export function MediaTab({ projectId, me }: { projectId: string; me: PostOverview['me'] }) {
  const [searchParams, setSearchParams] = useSearchParams()
  const overview = useQuery(postQueries.media(projectId))
  const isVendor = me.tier === 'vendor'

  const rawSection = searchParams.get('section')
  const section: MediaSection = isVendor
    ? 'drives'
    : rawSection === 'rolls' || rawSection === 'storage' || rawSection === 'drives'
      ? rawSection
      : 'drives'

  const setSection = (next: MediaSection) => {
    setSearchParams(prev => {
      const copy = new URLSearchParams(prev)
      copy.set('section', next)
      return copy
    })
  }

  if (overview.isLoading) return <LoadingState message="Loading Footage & Drives..." />
  if (!overview.data) return <ErrorState message={resolveErrorMessage(overview.error)} retry={() => void overview.refetch()} />

  const data = overview.data
  const attentionCount = data.drives.filter(driveNeedsAttention).length
  const rollAlertCount = data.summary?.attention ?? 0

  return (
    <div className="space-y-6">
      {!isVendor ? (
        <ModuleTabs
          idPrefix="post-media-sub"
          ariaLabel="Footage and drives sections"
          activeTab={section}
          onChange={id => setSection(id as MediaSection)}
          tabs={[
            {
              id: 'drives',
              label: 'Shuttle Drives',
              icon: HardDrive,
              badge: attentionCount || undefined,
              tooltip: 'Track shuttle drives moving between set, vendors, and studio.',
            },
            {
              id: 'rolls',
              label: 'Camera Rolls',
              icon: Film,
              badge: rollAlertCount || undefined,
              tooltip: STUDIO_JARGON.DCR,
            },
            {
              id: 'storage',
              label: 'Studio Storage',
              icon: Database,
              tooltip: STUDIO_JARGON.SAN,
            },
          ]}
        />
      ) : null}

      <TabPanelFade tabKey={section}>
        {section === 'drives' ? (
          <DrivesSection projectId={projectId} data={data} isVendor={isVendor} />
        ) : section === 'rolls' ? (
          <RollsSection projectId={projectId} data={data} />
        ) : (
          <StorageSection projectId={projectId} data={data} />
        )}
      </TabPanelFade>
    </div>
  )
}

function DrivesSection({ projectId, data, isVendor }: { projectId: string; data: MediaOverview; isVendor: boolean }) {
  const { run, busy } = usePostAction(projectId)
  const [driveSearch, setDriveSearch] = useState('')
  const [driveModal, setDriveModal] = useState<'new' | DriveSummary | null>(null)
  const [openDrive, setOpenDrive] = useState<{ id: string; initialAction?: 'handover' } | null>(null)

  const matchingDrives = useMemo(() => {
    const term = driveSearch.trim().toLowerCase()
    if (!term) return data.drives
    return data.drives.filter(d =>
      [d.label, d.serial, d.custody?.holder ?? '', d.custody?.location ?? ''].some(v => v.toLowerCase().includes(term)),
    )
  }, [data.drives, driveSearch])

  const attentionDrives = useMemo(() => matchingDrives.filter(d => d.custody?.kind !== 'retired' && driveNeedsAttention(d)), [matchingDrives])
  const activeDrives = useMemo(() => matchingDrives.filter(d => d.custody?.kind !== 'retired' && !driveNeedsAttention(d)), [matchingDrives])
  const retiredDrives = useMemo(() => matchingDrives.filter(d => d.custody?.kind === 'retired'), [matchingDrives])

  const activePagination = useTablePagination(activeDrives, `post:media:drives:${projectId}`, driveSearch)

  const driveBadge = (d: DriveSummary): { label: string; variant: 'active' | 'pending' | 'flagged' | 'idle' } => {
    if (!d.custody) return { label: 'Unassigned', variant: 'idle' }
    if (d.custody.kind === 'retired') return { label: 'Retired', variant: 'idle' }
    if (d.custody.kind === 'missing' || d.custody.condition === 'damaged') {
      return { label: d.custody.kind === 'missing' ? 'Missing' : 'Damaged', variant: 'flagged' }
    }
    if (!d.custody.confirmed) return { label: 'In transit', variant: 'pending' }
    return { label: 'Confirmed', variant: 'active' }
  }

  const renderDriveTable = (rows: DriveSummary[]) => (
    <StudioTable
      data={rows}
      getKey={d => d.id}
      minWidthClass="min-w-[760px]"
      onRowClick={!isVendor ? d => setOpenDrive({ id: d.id }) : undefined}
      columns={[
        {
          key: 'label',
          label: 'Drive & Status',
          className: 'w-[28%]',
          render: d => (
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <ItemCodeBadge code={d.label} />
                <StatusBadge {...driveBadge(d)} />
              </div>
              <p className="text-[11.5px] tabular-nums text-[color:var(--app-muted)]">
                {[d.serial && `SN ${d.serial}`, d.capacityTb ? `${d.capacityTb} TB` : null].filter(Boolean).join(' · ') || 'No specs'}
              </p>
            </div>
          ),
        },
        {
          key: 'custody',
          label: 'Custodian & Location',
          className: 'w-[28%]',
          render: d =>
            d.custody ? (
              <div className="min-w-0">
                <p className="truncate font-medium text-[color:var(--app-text)]">
                  {d.custody.holder}
                  {d.custody.isYou ? <span className="ml-1.5 text-[11px] font-normal text-[color:var(--app-accent)]">(you)</span> : null}
                </p>
                <p className="truncate text-[12px] text-[color:var(--app-muted)]">
                  {d.custody.location || 'Location not logged'}
                </p>
              </div>
            ) : (
              <QuietChip label="Unassigned" />
            ),
        },
        {
          key: 'backup',
          label: (
            <span className="inline-flex items-center gap-1.5">
              <JargonTerm term="SAN" />
              <span>/</span>
              <JargonTerm term="LTO" />
            </span>
          ),
          render: d => {
            if (!d.rolls) return <QuietChip label="Vendor scope" />
            if (d.rolls.total === 0) return <QuietChip label="Empty" />
            const sanOk = d.rolls.notOnSan === 0
            const safe = d.rolls.safeToReuse
            return (
              <div className="flex flex-wrap items-center gap-1.5">
                <span
                  className={cn(
                    'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium',
                    sanOk
                      ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                      : 'bg-amber-500/12 text-amber-800 dark:text-amber-300',
                  )}
                >
                  {sanOk ? <Check className="h-3 w-3" /> : null}
                  SAN
                </span>
                <span
                  className={cn(
                    'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium',
                    safe
                      ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                      : 'bg-[color:var(--app-surface-muted)] text-[color:var(--app-muted)]',
                  )}
                >
                  {safe ? <Check className="h-3 w-3" /> : null}
                  LTO
                </span>
              </div>
            )
          },
        },
        {
          key: 'rolls',
          label: 'Rolls',
          align: 'right',
          className: 'w-20',
          render: d => (d.rolls ? <span className="font-semibold text-[color:var(--app-text)]">{d.rolls.total}</span> : '-'),
        },
        {
          key: 'actions',
          label: '',
          align: 'right',
          className: 'w-40',
          render: d => (
            <div className="inline-flex items-center justify-end gap-1.5" onClick={e => e.stopPropagation()}>
              {d.custody?.isYou && !d.custody.confirmed ? (
                <button
                  type="button"
                  className={SMALL_BUTTON}
                  disabled={busy}
                  onClick={() => run(() => postMediaService.moveDrive(projectId, d.id, { kind: 'received', after: d.custody!.number }), `${d.label} confirmed.`)}
                >
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
                  Confirm
                </button>
              ) : null}
              {!isVendor && data.can.write && d.custody?.kind !== 'retired' ? (
                <button
                  type="button"
                  className={cn(
                    SMALL_BUTTON,
                    'md:opacity-0 md:group-hover:opacity-100 md:focus-visible:opacity-100',
                  )}
                  disabled={busy}
                  onClick={() => setOpenDrive({ id: d.id, initialAction: 'handover' })}
                >
                  <ArrowRightLeft className="h-3.5 w-3.5" aria-hidden="true" />
                  Handover
                </button>
              ) : null}
            </div>
          ),
        },
      ]}
    />
  )

  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="text-[15px] font-semibold tracking-tight text-[color:var(--app-text)]">
            Shuttle Drives ({data.drives.length})
          </h2>
          {data.drives.length > 0 ? (
            <SearchInput label="Search drive, serial, holder, location..." onSearch={setDriveSearch} className="sm:w-72" />
          ) : null}
        </div>
        {data.can.write && !isVendor ? (
          <button
            type="button"
            className={`${FORM_BTN_PRIMARY} cursor-pointer transition-all duration-150 ease-out active:scale-[0.98]`}
            onClick={() => setDriveModal('new')}
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Add Drive
          </button>
        ) : null}
      </div>

      {matchingDrives.length === 0 ? (
        <EmptyState
          icon="hard_drive"
          title={data.drives.length > 0 ? 'No matching shuttle drives' : 'No shuttle drives logged'}
          description={data.drives.length > 0 ? 'Try another search term.' : isVendor ? 'Drives handed to your studio appear here.' : 'Add physical shuttle drives to trace custody from set to SAN and LTO.'}
        />
      ) : (
        <div className="space-y-6">
          {attentionDrives.length > 0 ? (
            <div className="space-y-2 border-l-2 border-amber-500/75 pl-3">
              <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-amber-700 dark:text-amber-300">
                <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Attention Needed · {attentionDrives.length}</span>
              </div>
              {renderDriveTable(attentionDrives)}
            </div>
          ) : null}

          {activeDrives.length > 0 ? (
            <div className="space-y-2">
              {attentionDrives.length > 0 ? (
                <h3 className="px-1 text-[11px] font-semibold uppercase tracking-[0.16em] text-[color:var(--app-muted)]">
                  Active In Circulation · {activeDrives.length}
                </h3>
              ) : null}
              {renderDriveTable(activePagination.pagedItems)}
              <activePagination.PaginationFooter itemLabel="drives" />
            </div>
          ) : null}

          {retiredDrives.length > 0 ? (
            <CollapsibleSection title="Retired Drives" count={retiredDrives.length} defaultOpen={false}>
              {renderDriveTable(retiredDrives)}
            </CollapsibleSection>
          ) : null}
        </div>
      )}

      {driveModal ? (
        <DriveFormModal
          projectId={projectId}
          drive={driveModal === 'new' ? null : driveModal}
          onClose={() => setDriveModal(null)}
        />
      ) : null}
      {openDrive ? (
        <DriveDrawer
          key={openDrive.id}
          projectId={projectId}
          driveId={openDrive.id}
          media={data}
          initialAction={openDrive.initialAction}
          onEdit={drive => {
            setOpenDrive(null)
            setDriveModal(drive)
          }}
          onClose={() => setOpenDrive(null)}
        />
      ) : null}
    </section>
  )
}

function DriveFormModal({ projectId, drive, onClose }: { projectId: string; drive: DriveSummary | null; onClose: () => void }) {
  const { run, busy } = usePostAction(projectId)
  const [form, setForm] = useState({
    label: drive?.label ?? '',
    serial: drive?.serial ?? '',
    capacityTb: drive?.capacityTb ? String(drive.capacityTb) : '',
    location: drive?.custody?.location ?? '',
  })
  return (
    <FormModal
      title={drive ? `Edit ${drive.label}` : 'Add Shuttle Drive'}
      submitLabel={drive ? 'Save' : 'Add Drive'}
      busy={busy}
      onClose={onClose}
      onSubmit={() => {
        const cap = optionalNumber(form.capacityTb)
        if (drive) {
          run(
            () => postMediaService.updateDrive(projectId, drive.id, { label: form.label, serial: form.serial, capacityTb: cap }),
            `${form.label} updated.`,
            onClose,
          )
        } else {
          run(
            () => postMediaService.addDrive(projectId, { label: form.label, serial: form.serial, capacityTb: cap, location: form.location }),
            `${form.label} added.`,
            onClose,
          )
        }
      }}
    >
      <FormField label="Drive label" required>
        <input aria-label="Drive label" required maxLength={80} placeholder="SHUTTLE-01" className={FORM_INPUT_CLASS} value={form.label} onChange={e => setForm({ ...form, label: e.target.value })} />
      </FormField>
      <FormField label="Serial number" hint="Optional">
        <input aria-label="Serial number" maxLength={120} className={`${FORM_INPUT_CLASS} font-mono`} value={form.serial} onChange={e => setForm({ ...form, serial: e.target.value })} />
      </FormField>
      <FormField label="Capacity (TB)" hint="Optional">
        <input aria-label="Capacity (TB)" type="number" step="0.01" min="0.01" className={FORM_INPUT_CLASS} value={form.capacityTb} onChange={e => setForm({ ...form, capacityTb: e.target.value })} />
      </FormField>
      {!drive ? (
        <FormField label="Starting location" hint="Optional">
          <input aria-label="Starting location" maxLength={160} placeholder="Set DIT cart" className={FORM_INPUT_CLASS} value={form.location} onChange={e => setForm({ ...form, location: e.target.value })} />
        </FormField>
      ) : null}
    </FormModal>
  )
}

function DriveDrawer({
  projectId,
  driveId,
  media,
  initialAction,
  onEdit,
  onClose,
}: {
  projectId: string
  driveId: string
  media: MediaOverview
  initialAction?: 'handover'
  onEdit: (drive: DriveSummary) => void
  onClose: () => void
}) {
  const detail = useQuery({ queryKey: ['post', projectId, 'drive', driveId], queryFn: () => postMediaService.drive(projectId, driveId) })
  const { run, busy } = usePostAction(projectId)
  const [action, setAction] = useState<'handover' | 'missing' | 'retired' | null>(initialAction ?? null)
  const [recipient, setRecipient] = useState('member:' + (media.recipients?.members[0]?.id ?? ''))
  const [otherName, setOtherName] = useState('')
  const [location, setLocation] = useState('')
  const [condition, setCondition] = useState<'good' | 'damaged'>('good')
  const [note, setNote] = useState('')

  const drive = media.drives.find(d => d.id === driveId)
  const moves = detail.data?.moves ?? []
  const latest = moves[0]
  const rolls = detail.data?.rolls ?? []

  // Visual 5-node Chain-of-Custody Stepper
  const sanReady = rolls.length > 0 && rolls.every(r => r.san.state === 'verified')
  const ltoReady = rolls.length > 0 && rolls.every(r => r.lto.state === 'verified')
  const locLower = (latest?.location ?? '').toLowerCase()
  const custodyStep = ltoReady
    ? 5
    : sanReady
      ? 4
      : locLower.includes('studio') || locLower.includes('edit') || locLower.includes('san') || latest?.confirmed
        ? 3
        : latest?.kind === 'handover'
          ? 2
          : 1
  const STEPS = ['On Set', 'Transit', 'Studio', 'SAN Verified', 'LTO Archived']

  const recipientOptions = [
    ...(media.recipients?.members.map(m => ({ value: `member:${m.id}`, label: m.name, description: m.title })) ?? []),
    ...(media.recipients?.vendors.map(v => ({ value: `vendor:${v.id}`, label: v.name, description: 'Vendor' })) ?? []),
    { value: 'other', label: 'Someone outside ProdSync', description: 'Enter name' },
  ]

  const submitMove = () => {
    if (!latest) return
    if (action === 'handover') {
      const [kind, id] = recipient.split(':')
      const to =
        recipient === 'other'
          ? ({ type: 'other', name: otherName.trim() } as const)
          : kind === 'vendor'
            ? ({ type: 'vendor', id } as const)
            : ({ type: 'member', id } as const)
      run(
        () => postMediaService.moveDrive(projectId, driveId, { kind: 'handover', after: latest.number, to, location, condition, note }),
        'Drive handed over.',
        () => setAction(null),
      )
    } else if (action) {
      run(
        () => postMediaService.moveDrive(projectId, driveId, { kind: action, after: latest.number, location, note }),
        action === 'missing' ? 'Reported missing.' : 'Drive retired.',
        () => setAction(null),
      )
    }
  }

  return (
    <AppDrawer
      open
      onClose={onClose}
      kicker="Shuttle Drive"
      title={drive?.label ?? detail.data?.label ?? 'Drive'}
      subtitle={[drive?.serial && `SN ${drive.serial}`, drive?.capacityTb && `${drive.capacityTb} TB`].filter(Boolean).join(' · ') || undefined}
      headerMeta={drive?.custody ? (
        <>
          <StatusBadge
            variant={drive.custody.kind === 'retired' ? 'idle' : drive.custody.kind === 'missing' || drive.custody.condition === 'damaged' ? 'flagged' : !drive.custody.confirmed ? 'pending' : 'active'}
            label={drive.custody.kind === 'retired' ? 'Retired' : drive.custody.kind === 'missing' ? 'Missing' : drive.custody.condition === 'damaged' ? 'Damaged' : !drive.custody.confirmed ? 'In transit' : 'Confirmed'}
          />
          {drive.custody.location ? <QuietChip label={drive.custody.location} /> : null}
        </>
      ) : undefined}
      footer={media.can.write && drive && !action ? (
        <div className="flex w-full flex-wrap items-center justify-end gap-2">
          {drive.custody?.kind !== 'retired' ? (
            <>
              <button type="button" className={SMALL_BUTTON} onClick={() => setAction('missing')}>Report missing</button>
              {media.can.manage ? <button type="button" className={SMALL_BUTTON} onClick={() => setAction('retired')}>Retire</button> : null}
              <button type="button" className={FORM_BTN_PRIMARY} onClick={() => setAction('handover')}>
                <ArrowRightLeft className="h-3.5 w-3.5" aria-hidden="true" />
                Handover
              </button>
            </>
          ) : media.can.manage ? (
            <button type="button" className={SMALL_BUTTON} onClick={() => onEdit(drive)}>Edit details</button>
          ) : null}
        </div>
      ) : undefined}
    >
      {detail.isLoading ? <LoadingState message="Loading drive history..." /> : !detail.data ? <ErrorState message={resolveErrorMessage(detail.error)} /> : (
        <div className="space-y-6">
          {/* Chain-of-Custody Stepper */}
          <section className="space-y-2.5">
            <SectionLabel>Chain of Custody</SectionLabel>
            <div className="grid grid-cols-5 gap-1 pt-1">
              {STEPS.map((stepLabel, idx) => {
                const done = idx + 1 <= custodyStep
                const current = idx + 1 === custodyStep
                return (
                  <div key={stepLabel} className="space-y-1.5 text-center">
                    <div className="flex items-center">
                      <div className={cn('h-[2px] flex-1', idx === 0 ? 'bg-transparent' : done ? 'bg-emerald-500' : 'bg-[color:var(--app-hairline)]')} />
                      <div
                        className={cn(
                          'flex h-5 w-5 shrink-0 items-center justify-center rounded-full border text-[10px] font-semibold',
                          done
                            ? 'border-emerald-500/40 bg-emerald-500 text-white'
                            : current
                              ? 'border-[color:var(--app-accent)] text-[color:var(--app-accent)]'
                              : 'border-[color:var(--app-border)] text-[color:var(--app-muted)]',
                        )}
                      >
                        {done ? <Check className="h-3 w-3" /> : idx + 1}
                      </div>
                      <div className={cn('h-[2px] flex-1', idx === STEPS.length - 1 ? 'bg-transparent' : idx + 1 < custodyStep ? 'bg-emerald-500' : 'bg-[color:var(--app-hairline)]')} />
                    </div>
                    <p className={cn('text-[10.5px] leading-tight', done ? 'font-medium text-[color:var(--app-text)]' : 'text-[color:var(--app-muted)]')}>
                      {stepLabel}
                    </p>
                  </div>
                )
              })}
            </div>
          </section>

          {media.can.write && drive ? (
            <div className="space-y-3 border-t border-[color:var(--app-hairline)] pt-4">
              <div className="flex flex-wrap gap-2">
                {drive.custody?.kind !== 'retired' ? (
                  <>
                    <button type="button" className={SMALL_BUTTON} onClick={() => setAction(action === 'handover' ? null : 'handover')}>Handover</button>
                    <button type="button" className={SMALL_BUTTON} onClick={() => setAction(action === 'missing' ? null : 'missing')}>Report missing</button>
                  </>
                ) : null}
                {media.can.manage && drive.custody?.kind !== 'retired' ? (
                  <button type="button" className={SMALL_BUTTON} onClick={() => setAction(action === 'retired' ? null : 'retired')}>Retire</button>
                ) : null}
                {media.can.manage ? (
                  <button type="button" className={SMALL_BUTTON} onClick={() => onEdit(drive)}>Edit details</button>
                ) : null}
              </div>

              {action === 'handover' ? (
                <form className="grid gap-3 pt-2" onSubmit={e => { e.preventDefault(); submitMove() }}>
                  <FormField label="Hand over to" required>
                    <AppSelect ariaLabel="Hand over to" value={recipient} options={recipientOptions} onChange={setRecipient} />
                  </FormField>
                  {recipient === 'other' ? (
                    <FormField label="Recipient name" required>
                      <input aria-label="Recipient name" required minLength={2} className={FORM_INPUT_CLASS} value={otherName} onChange={e => setOtherName(e.target.value)} />
                    </FormField>
                  ) : null}
                  <FormField label="Destination / Location" hint="Optional">
                    <input aria-label="Destination / Location" maxLength={160} placeholder="Studio Edit Bay 2" className={FORM_INPUT_CLASS} value={location} onChange={e => setLocation(e.target.value)} />
                  </FormField>
                  <FormField label="Physical condition">
                    <AppSelect ariaLabel="Physical condition" value={condition} options={[{ value: 'good', label: 'Good' }, { value: 'damaged', label: 'Damaged' }]} onChange={v => setCondition(v as 'good' | 'damaged')} />
                  </FormField>
                  <FormField label="Note" hint="Optional">
                    <textarea aria-label="Note" maxLength={1000} className={FORM_TEXTAREA_CLASS} value={note} onChange={e => setNote(e.target.value)} />
                  </FormField>
                  <button type="submit" className={FORM_BTN_PRIMARY} disabled={busy}>{busy ? 'Saving...' : 'Record handover'}</button>
                </form>
              ) : action ? (
                <form className="grid gap-3 pt-2" onSubmit={e => { e.preventDefault(); submitMove() }}>
                  <FormField label={action === 'missing' ? 'Where was it last seen?' : 'Retirement note'} required={action === 'missing'}>
                    <textarea aria-label="Note" required={action === 'missing'} maxLength={1000} className={FORM_TEXTAREA_CLASS} value={note} onChange={e => setNote(e.target.value)} />
                  </FormField>
                  <button type="submit" className={FORM_BTN_PRIMARY} disabled={busy}>{busy ? 'Saving...' : action === 'missing' ? 'Log missing' : 'Retire drive'}</button>
                </form>
              ) : null}
            </div>
          ) : null}

          <section className="space-y-2 border-t border-[color:var(--app-hairline)] pt-4">
            <SectionLabel>Custody History ({moves.length})</SectionLabel>
            <ol>
              {moves.map(m => (
                <LogLine
                  key={m.number}
                  tone={m.kind === 'missing' || m.condition === 'damaged' ? 'rose' : m.confirmed ? 'emerald' : 'amber'}
                  title={<span>#{m.number} · {m.kind} to {m.holder}</span>}
                  note={<>{m.loggedBy} · <RelativeTimestamp value={m.since} />{m.location ? ` · ${m.location}` : ''}</>}
                >
                  {m.note ? <p className="text-[12.5px] text-[color:var(--app-text-secondary)]">{m.note}</p> : null}
                </LogLine>
              ))}
            </ol>
          </section>
        </div>
      )}
    </AppDrawer>
  )
}

function RollsSection({ projectId, data }: { projectId: string; data: MediaOverview }) {
  const [filterState, setFilterState] = useState('')
  const [search, setSearch] = useState('')
  const [addingScene, setAddingScene] = useState<AwaitingIngestScene | null | 'blank'>(null)
  const [openRoll, setOpenRoll] = useState<PostRoll | null>(null)

  const allRollsQ = useQuery(postQueries.rolls(projectId, '', '', 1))
  const canFilterLocally = Boolean(allRollsQ.data && allRollsQ.data.total <= allRollsQ.data.rolls.length)
  const localFiltered = useMemo(
    () => (canFilterLocally ? narrowRolls(allRollsQ.data, filterState, search) : undefined),
    [allRollsQ.data, canFilterLocally, filterState, search],
  )
  const rollsQ = useQuery({
    ...postQueries.rolls(projectId, filterState, search, 1),
    enabled: Boolean(allRollsQ.data && !canFilterLocally),
  })
  const awaitingQ = useQuery(postQueries.awaitingIngest(projectId))
  const activeData = canFilterLocally ? localFiltered : rollsQ.data
  const rolls = activeData?.rolls ?? []
  const pagination = useTablePagination(rolls, `post:media:rolls:${projectId}`, `${filterState}:${search}`)

  const awaiting = awaitingQ.data ?? []

  return (
    <section className="space-y-6">
      {awaiting.length > 0 ? (
        <CollapsibleSection title="Awaiting Ingest from Set" count={awaiting.length} defaultOpen>
          <div className="divide-y divide-[color:var(--app-hairline)] border-l-2 border-[color:var(--app-accent)] pl-3">
            {awaiting.slice(0, 8).map(scene => (
              <div key={scene.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <ItemCodeBadge code={`SC ${scene.sceneNumber}`} />
                    <span className="truncate text-[13px] font-medium text-[color:var(--app-text)]">{scene.slugline}</span>
                  </div>
                  <p className="mt-0.5 text-[11.5px] text-[color:var(--app-muted)]">
                    Wrapped {scene.wrappedAt ? <RelativeTimestamp value={scene.wrappedAt} /> : 'recently'} · No camera roll logged
                  </p>
                </div>
                {data.can.write ? (
                  <button
                    type="button"
                    className={SMALL_BUTTON}
                    onClick={() => setAddingScene(scene)}
                  >
                    <Camera className="h-3.5 w-3.5" aria-hidden="true" />
                    Log Roll
                  </button>
                ) : null}
              </div>
            ))}
          </div>
          <TaperedDivider />
        </CollapsibleSection>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <FilterPill active={filterState === ''} label="All" count={data.summary?.rolls} onClick={() => setFilterState('')} />
          <FilterPill active={filterState === 'attention'} label="Needs Attention" count={data.summary?.attention} onClick={() => setFilterState('attention')} tooltip="Checksum mismatch or failed proxy" />
          <FilterPill active={filterState === 'not_on_san'} label="Not on SAN" count={data.summary?.notOnSan} onClick={() => setFilterState('not_on_san')} tooltip={STUDIO_JARGON.SAN} />
          <FilterPill active={filterState === 'not_on_lto'} label="Not on LTO" count={data.summary?.notOnLto} onClick={() => setFilterState('not_on_lto')} tooltip={STUDIO_JARGON.LTO} />
          <FilterPill active={filterState === 'no_proxy'} label="No Proxy" count={data.summary?.noProxy} onClick={() => setFilterState('no_proxy')} tooltip={STUDIO_JARGON.Proxy} />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <SearchInput
            label="Search roll, camera, scene..."
            minChars={canFilterLocally ? 0 : 2}
            onSearch={setSearch}
          />
          {data.can.write ? (
            <button
              type="button"
              className={`${FORM_BTN_PRIMARY} cursor-pointer transition-all duration-150 ease-out active:scale-[0.98]`}
              onClick={() => setAddingScene('blank')}
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              Log Roll
            </button>
          ) : null}
        </div>
      </div>

      {allRollsQ.isLoading || (!canFilterLocally && rollsQ.isLoading) ? <LoadingState message="Loading camera rolls..." /> : rolls.length === 0 ? (
        <EmptyState icon="movie" title="No camera rolls found" description="Log daily camera cards from set to verify SAN, LTO, and Proxy backups." />
      ) : (
        <>
          <StudioTable
            data={pagination.pagedItems}
            getKey={r => r.id}
            minWidthClass="min-w-[800px]"
            onRowClick={r => setOpenRoll(r)}
            columns={[
              {
                key: 'roll',
                label: 'Roll & Camera',
                className: 'w-[24%]',
                render: r => {
                  const camText = r.camera
                    ? (r.camera.toLowerCase().includes('cam') ? r.camera : `Cam ${r.camera}`)
                    : ''
                  return (
                    <div className="space-y-0.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <ItemCodeBadge code={r.roll} />
                        {camText ? (
                          <span className="text-[12px] text-[color:var(--app-muted)]">
                            · {camText}
                          </span>
                        ) : null}
                      </div>
                      <p className="text-[12px] tabular-nums text-[color:var(--app-muted)]">
                        <TargetDateText date={r.shootDate} done />
                      </p>
                    </div>
                  )
                },
              },
              {
                key: 'scenes',
                label: 'Scenes',
                className: 'w-[24%]',
                render: r => r.scenes ? <span className="font-medium text-[color:var(--app-text)]">{r.scenes}</span> : <QuietChip label="Unlinked" />,
              },
              {
                key: 'size',
                label: 'Size & Clips',
                align: 'right',
                className: 'w-[16%]',
                render: r => (
                  <div>
                    <p className="font-medium text-[color:var(--app-text)]">{r.sizeGb !== null ? `${r.sizeGb} GB` : '-'}</p>
                    <p className="text-[11.5px] text-[color:var(--app-muted)]">{r.clipCount !== null ? `${r.clipCount} clips` : ''}</p>
                  </div>
                ),
              },
              {
                key: 'san',
                label: <JargonTerm term="SAN" />,
                align: 'center',
                className: 'w-[11%]',
                render: r => <CheckDot state={r.san.state} label={r.san.where || 'SAN copy'} />,
              },
              {
                key: 'lto',
                label: <JargonTerm term="LTO" />,
                align: 'center',
                className: 'w-[11%]',
                render: r => <CheckDot state={r.lto.state} label={r.lto.where || 'LTO archive'} />,
              },
              {
                key: 'proxy',
                label: <JargonTerm term="Proxy" />,
                align: 'center',
                className: 'w-[14%]',
                render: r => <StatusBadge {...PROXY_LABELS[r.proxyStatus]} />,
              },
            ]}
          />
          <pagination.PaginationFooter itemLabel="camera rolls" />
        </>
      )}

      {addingScene ? (
        <RollFormModal
          projectId={projectId}
          drives={data.drives}
          preselectScene={addingScene === 'blank' ? null : addingScene}
          onClose={() => setAddingScene(null)}
        />
      ) : null}

      {openRoll ? (
        <RollDrawer
          key={openRoll.id}
          projectId={projectId}
          roll={openRoll}
          media={data}
          onClose={() => setOpenRoll(null)}
        />
      ) : null}
    </section>
  )
}

function CheckDot({ state, label }: { state: 'verified' | 'mismatch' | 'none'; label: string }) {
  return (
    <AppTooltip content={`${label}: ${state}`}>
      <span
        className={cn(
          'inline-flex h-5 w-5 items-center justify-center rounded-full',
          state === 'verified'
            ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
            : state === 'mismatch'
              ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
              : 'bg-[color:var(--app-surface-muted)] text-[color:var(--app-muted)]',
        )}
      >
        {state === 'verified' ? <Check className="h-3 w-3" /> : state === 'mismatch' ? '!' : '·'}
      </span>
    </AppTooltip>
  )
}

function RollFormModal({
  projectId,
  drives,
  preselectScene,
  onClose,
}: {
  projectId: string
  drives: DriveSummary[]
  preselectScene: AwaitingIngestScene | null
  onClose: () => void
}) {
  const { run, busy } = usePostAction(projectId)
  const [form, setForm] = useState<RollFields>({
    roll: '',
    shootDate: today(),
    camera: '',
    scenes: preselectScene ? `SC ${preselectScene.sceneNumber}` : '',
    clipCount: null,
    sizeGb: null,
    notes: '',
    driveId: null,
    sceneId: preselectScene?.id ?? null,
    sceneIds: preselectScene ? [preselectScene.id] : [],
  })

  return (
    <FormModal
      title="Log Camera Roll"
      submitLabel="Log Roll"
      busy={busy}
      onClose={onClose}
      onSubmit={() => run(() => postMediaService.addRoll(projectId, form), `${form.roll} logged.`, onClose)}
    >
      <FormField label="Roll / Card name" required>
        <input aria-label="Roll / Card name" required maxLength={40} placeholder="A001" className={`${FORM_INPUT_CLASS} font-mono`} value={form.roll} onChange={e => setForm({ ...form, roll: e.target.value })} />
      </FormField>
      <FormField label="Shoot date" required>
        <input aria-label="Shoot date" type="date" required className={FORM_INPUT_CLASS} value={form.shootDate} onChange={e => setForm({ ...form, shootDate: e.target.value })} />
      </FormField>
      <FormField label="Camera" hint="Optional">
        <input aria-label="Camera" maxLength={40} placeholder="A Cam · Alexa 35" className={FORM_INPUT_CLASS} value={form.camera} onChange={e => setForm({ ...form, camera: e.target.value })} />
      </FormField>
      <FormField label="Shuttle drive" hint="Optional">
        <AppSelect
          ariaLabel="Shuttle drive"
          value={form.driveId ?? ''}
          options={[{ value: '', label: 'None' }, ...drives.filter(d => d.custody?.kind !== 'retired').map(d => ({ value: d.id, label: d.label }))]}
          onChange={v => setForm({ ...form, driveId: v || null })}
        />
      </FormField>
      <FormField label="Linked scene" hint="Optional" className="sm:col-span-2">
        <SceneSelect
          projectId={projectId}
          value={form.sceneId ?? null}
          sceneLabel={form.scenes}
          onChange={sel => setForm({
            ...form,
            sceneId: sel.sceneId,
            sceneIds: sel.sceneId ? [sel.sceneId] : [],
            scenes: sel.sceneNumber ? `SC ${sel.sceneNumber}` : sel.sceneLabel,
          })}
        />
      </FormField>
      <FormField label="Size (GB)" hint="Optional">
        <input aria-label="Size (GB)" type="number" step="0.01" min="0" className={FORM_INPUT_CLASS} value={form.sizeGb ?? ''} onChange={e => setForm({ ...form, sizeGb: optionalNumber(e.target.value) })} />
      </FormField>
      <FormField label="Clip count" hint="Optional">
        <input aria-label="Clip count" type="number" min="0" className={FORM_INPUT_CLASS} value={form.clipCount ?? ''} onChange={e => setForm({ ...form, clipCount: optionalNumber(e.target.value) })} />
      </FormField>
      <FormField label="Notes" hint="Optional" className="sm:col-span-2">
        <textarea aria-label="Notes" maxLength={2000} className={FORM_TEXTAREA_CLASS} value={form.notes} onChange={e => setForm({ ...form, notes: e.target.value })} />
      </FormField>
    </FormModal>
  )
}

function RollDrawer({
  projectId,
  roll,
  media,
  onClose,
}: {
  projectId: string
  roll: PostRoll
  media: MediaOverview
  onClose: () => void
}) {
  const { run, busy } = usePostAction(projectId)
  const checksQ = useQuery({ queryKey: ['post', projectId, 'roll-checks', roll.id], queryFn: () => postMediaService.checks(projectId, roll.id) })
  const [action, setAction] = useState<'check' | 'edit' | null>(null)
  const [removing, setRemoving] = useState(false)
  const [checkForm, setCheckForm] = useState<{ target: 'set' | 'san' | 'lto'; algorithm: typeof ALGORITHMS[number]; checksum: string; storageId: string; tape: string }>({
    target: roll.setChecksum ? 'san' : 'set',
    algorithm: roll.setChecksum?.algorithm ?? 'xxh64',
    checksum: '',
    storageId: media.storages[0]?.id ?? '',
    tape: '',
  })

  const [editOriginal] = useState<RollFields>({
    roll: roll.roll,
    shootDate: roll.shootDate,
    camera: roll.camera,
    scenes: roll.scenes,
    clipCount: roll.clipCount,
    sizeGb: roll.sizeGb,
    notes: roll.notes,
    driveId: roll.driveId,
    sceneId: roll.sceneId ?? null,
    sceneIds: roll.sceneIds ?? [],
  })
  const [editForm, setEditForm] = useState(editOriginal)

  const actions: Array<['check' | 'edit', string]> = media.can.write
    ? [['check', 'Verify checksum'], ['edit', 'Edit roll']]
    : []

  return (
    <AppDrawer
      open
      onClose={onClose}
      kicker="Camera Roll"
      title={roll.roll}
      subtitle={`${roll.camera ? `${roll.camera.toLowerCase().includes('cam') ? roll.camera : `Cam ${roll.camera}`} · ` : ''}${roll.scenes || 'Unlinked'}`}
      headerMeta={<StatusBadge {...PROXY_LABELS[roll.proxyStatus]} />}
      footer={media.can.write && !action ? (
        <div className="flex w-full flex-wrap items-center justify-end gap-2">
          <button type="button" className={SMALL_BUTTON} onClick={() => setAction('edit')}>Edit roll</button>
          <button type="button" className={FORM_BTN_PRIMARY} onClick={() => setAction('check')}>Verify checksum</button>
        </div>
      ) : undefined}
    >
      <div className="space-y-6">
        <Facts
          facts={[
            ['Shoot date', <TargetDateText date={roll.shootDate} done />],
            ['SAN copy', <CheckDot state={roll.san.state} label="SAN" />],
            ['LTO archive', <CheckDot state={roll.lto.state} label="LTO" />],
            ['Proxy', <StatusBadge {...PROXY_LABELS[roll.proxyStatus]} />],
          ]}
        />

        {media.can.write ? (
          <div className="space-y-3 border-t border-[color:var(--app-hairline)] pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <ActionButtons actions={actions} active={action} onPick={setAction} />
              <div className="w-36">
                <AppSelect
                  ariaLabel="Proxy status"
                  value={roll.proxyStatus}
                  options={(Object.keys(PROXY_LABELS) as PostRoll['proxyStatus'][]).map(key => ({ value: key, label: `Proxy: ${PROXY_LABELS[key].label}` }))}
                  onChange={next => run(() => postMediaService.updateRoll(projectId, roll.id, { proxyStatus: next as PostRoll['proxyStatus'] }), 'Proxy status updated.')}
                />
              </div>
            </div>

            {action === 'check' ? (
              <form
                className="grid gap-3 pt-2"
                onSubmit={e => {
                  e.preventDefault()
                  run(
                    () => postMediaService.addCheck(projectId, roll.id, {
                      target: checkForm.target,
                      algorithm: checkForm.algorithm,
                      checksum: checkForm.checksum,
                      ...(checkForm.target === 'san' && checkForm.storageId ? { storageId: checkForm.storageId } : {}),
                      ...(checkForm.target === 'lto' ? { tape: checkForm.tape } : {}),
                    }),
                    'Checksum verified.',
                    () => setAction(null),
                  )
                }}
              >
                <FormField label="Copy target">
                  <AppSelect
                    ariaLabel="Copy target"
                    value={checkForm.target}
                    options={[{ value: 'set', label: 'Set (Camera original)' }, { value: 'san', label: 'SAN Copy' }, { value: 'lto', label: 'LTO Archive' }]}
                    onChange={t => setCheckForm({ ...checkForm, target: t as 'set' | 'san' | 'lto' })}
                  />
                </FormField>
                <FormField label="Algorithm">
                  <AppSelect
                    ariaLabel="Algorithm"
                    value={checkForm.algorithm}
                    options={ALGORITHMS.map(a => ({ value: a, label: a.toUpperCase() }))}
                    onChange={a => setCheckForm({ ...checkForm, algorithm: a as typeof ALGORITHMS[number] })}
                  />
                </FormField>
                <FormField label="Checksum hex" required>
                  <input aria-label="Checksum hex" required className={`${FORM_INPUT_CLASS} font-mono`} value={checkForm.checksum} onChange={e => setCheckForm({ ...checkForm, checksum: e.target.value })} />
                </FormField>
                {checkForm.target === 'san' && media.storages.length > 0 ? (
                  <FormField label="Studio volume">
                    <AppSelect
                      ariaLabel="Studio volume"
                      value={checkForm.storageId}
                      options={media.storages.map(s => ({ value: s.id, label: s.name }))}
                      onChange={v => setCheckForm({ ...checkForm, storageId: v })}
                    />
                  </FormField>
                ) : null}
                {checkForm.target === 'lto' ? (
                  <FormField label="Tape label">
                    <input aria-label="Tape label" maxLength={80} placeholder="LTO-A-04" className={FORM_INPUT_CLASS} value={checkForm.tape} onChange={e => setCheckForm({ ...checkForm, tape: e.target.value })} />
                  </FormField>
                ) : null}
                <button type="submit" className={FORM_BTN_PRIMARY} disabled={busy}>{busy ? 'Saving...' : 'Save checksum'}</button>
              </form>
            ) : null}

            {action === 'edit' ? (
              <form
                className="grid gap-3 pt-2"
                onSubmit={e => {
                  e.preventDefault()
                  run(() => postMediaService.updateRoll(projectId, roll.id, changedFields(editOriginal, editForm)), 'Roll saved.', () => setAction(null))
                }}
              >
                <FormField label="Linked scene">
                  <SceneSelect
                    projectId={projectId}
                    value={editForm.sceneId ?? null}
                    sceneLabel={editForm.scenes}
                    onChange={sel => setEditForm({
                      ...editForm,
                      sceneId: sel.sceneId,
                      sceneIds: sel.sceneId ? [sel.sceneId] : [],
                      scenes: sel.sceneNumber ? `SC ${sel.sceneNumber}` : sel.sceneLabel,
                    })}
                  />
                </FormField>
                <FormField label="Camera"><input aria-label="Camera" className={FORM_INPUT_CLASS} value={editForm.camera} onChange={e => setEditForm({ ...editForm, camera: e.target.value })} /></FormField>
                <FormField label="Notes"><textarea aria-label="Notes" className={FORM_TEXTAREA_CLASS} value={editForm.notes} onChange={e => setEditForm({ ...editForm, notes: e.target.value })} /></FormField>
                <div className="flex flex-wrap gap-2">
                  <button type="submit" className={FORM_BTN_PRIMARY} disabled={busy}>{busy ? 'Saving...' : 'Save changes'}</button>
                  {media.can.manage ? (
                    <button type="button" className={`${SMALL_BUTTON} !text-rose-600 dark:!text-rose-400`} onClick={() => setRemoving(true)}>Remove roll</button>
                  ) : null}
                </div>
              </form>
            ) : null}
          </div>
        ) : null}

        <section className="space-y-2 border-t border-[color:var(--app-hairline)] pt-4">
          <SectionLabel>Checksums</SectionLabel>
          {checksQ.isLoading ? <p className="text-[12.5px] text-[color:var(--app-muted)]">Loading checksums...</p> : (
            <ol>
              {(checksQ.data ?? []).map((chk, idx) => (
                <LogLine
                  key={idx}
                  tone={chk.matched === true ? 'emerald' : chk.matched === false ? 'rose' : 'default'}
                  title={<span>{chk.target.toUpperCase()}{chk.where ? ` · ${chk.where}` : ''}</span>}
                  note={<>{chk.loggedBy} · <RelativeTimestamp value={chk.createdAt} /></>}
                >
                  <ChecksumChip algorithm={chk.algorithm} checksum={chk.checksum} />
                </LogLine>
              ))}
            </ol>
          )}
        </section>
      </div>

      <ConfirmAppModal
        open={removing}
        title={`Remove roll ${roll.roll}?`}
        message="This hides the roll from active reports while keeping the audit entry."
        confirmLabel="Remove"
        isSubmitting={busy}
        onClose={() => setRemoving(false)}
        onConfirm={() => run(() => postMediaService.removeRoll(projectId, roll.id), `${roll.roll} removed.`, onClose)}
      />
    </AppDrawer>
  )
}

function StorageSection({ projectId, data }: { projectId: string; data: MediaOverview }) {
  const { run, busy } = usePostAction(projectId)
  const [editing, setEditing] = useState<'new' | StorageVolume | null>(null)
  const [removing, setRemoving] = useState<StorageVolume | null>(null)

  const tiers: Array<'Active SAN' | 'Nearline' | 'Archive'> = ['Active SAN', 'Nearline', 'Archive']

  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <h2 className="text-[15px] font-semibold tracking-tight text-[color:var(--app-text)]">
            <JargonTerm term="Studio Storage" iconOnly />
          </h2>
        </div>
        {data.can.manage ? (
          <button
            type="button"
            className={`${FORM_BTN_PRIMARY} cursor-pointer transition-all duration-150 ease-out active:scale-[0.98]`}
            onClick={() => setEditing('new')}
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Add Volume
          </button>
        ) : null}
      </div>

      {data.storages.length === 0 ? (
        <EmptyState icon="database" title="No storage volumes added" description="Track studio SAN, Nearline, and LTO volumes here." />
      ) : (
        <div className="space-y-6">
          {tiers.map(tier => {
            const vols = data.storages.filter(s => storageTierOf(s.name) === tier)
            if (vols.length === 0) return null
            return (
              <div key={tier} className="space-y-2">
                <h3 className="px-1 text-[11px] font-semibold uppercase tracking-[0.16em] text-[color:var(--app-muted)]">
                  {tier} · {vols.length}
                </h3>
                <TaperedDivider />
                <div className="divide-y divide-[color:var(--app-hairline)]">
                  {vols.map(vol => {
                    const { percent, tone } = storageLevel(vol.usedTb, vol.capacityTb)
                    const barTone = tone === 'full' ? 'rose' : tone === 'low' ? 'amber' : 'emerald'
                    return (
                      <div key={vol.id} className="grid items-center gap-4 px-2 py-3.5 sm:grid-cols-12">
                        <div className="min-w-0 sm:col-span-4">
                          <div className="flex items-center gap-2">
                            <span className="truncate text-[13.5px] font-semibold text-[color:var(--app-text)]">{vol.name}</span>
                            <StatusBadge variant={tone === 'full' ? 'over' : tone === 'low' ? 'warning' : 'active'} label={`${Math.round(percent)}%`} />
                          </div>
                          <p className="mt-0.5 text-[12px] text-[color:var(--app-muted)]">
                            {vol.readBy} · <RelativeTimestamp value={vol.readAt} />
                          </p>
                        </div>
                        <div className="space-y-1.5 sm:col-span-5">
                          <AnimatedProgressBar percent={percent} tone={barTone} heightClass="h-2" />
                          <div className="flex justify-between text-[11.5px] tabular-nums text-[color:var(--app-muted)]">
                            <span>{vol.usedTb} TB used</span>
                            <span>{vol.capacityTb} TB total</span>
                          </div>
                        </div>
                        <div className="flex justify-end gap-1.5 sm:col-span-3">
                          {data.can.write ? (
                            <button type="button" className={SMALL_BUTTON} onClick={() => setEditing(vol)}>
                              Update reading
                            </button>
                          ) : null}
                          {data.can.manage ? (
                            <button
                              type="button"
                              aria-label={`Remove ${vol.name}`}
                              className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-md text-[color:var(--app-muted)] transition-colors hover:bg-rose-500/10 hover:text-rose-600 dark:hover:text-rose-400"
                              onClick={() => setRemoving(vol)}
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          ) : null}
                        </div>
                      </div>
                    )
                  })}
                </div>
              </div>
            )
          })}
        </div>
      )}

      {editing ? (
        <FormModal
          title={editing === 'new' ? 'Add Storage Volume' : `Update ${editing.name}`}
          submitLabel={editing === 'new' ? 'Add Volume' : 'Update'}
          busy={busy}
          onClose={() => setEditing(null)}
          onSubmit={() => {
            // Read directly from form state below via StorageModal helper
          }}
        >
          <StorageModalFields
            initial={editing === 'new' ? null : editing}
            onSubmit={values => {
              if (editing === 'new') {
                run(() => postMediaService.addStorage(projectId, values), `${values.name} added.`, () => setEditing(null))
              } else {
                run(() => postMediaService.updateStorage(projectId, editing.id, values), `${values.name} updated.`, () => setEditing(null))
              }
            }}
            busy={busy}
            onCancel={() => setEditing(null)}
          />
        </FormModal>
      ) : null}

      <ConfirmAppModal
        open={Boolean(removing)}
        title={`Remove ${removing?.name ?? ''}?`}
        message="This removes the volume from active monitoring."
        confirmLabel="Remove"
        isSubmitting={busy}
        onClose={() => setRemoving(null)}
        onConfirm={() => removing && run(() => postMediaService.removeStorage(projectId, removing.id), `${removing.name} removed.`, () => setRemoving(null))}
      />
    </section>
  )
}

function StorageModalFields({
  initial,
  onSubmit,
  busy,
  onCancel,
}: {
  initial: StorageVolume | null
  onSubmit: (v: { name: string; capacityTb: number; usedTb: number }) => void
  busy: boolean
  onCancel: () => void
}) {
  const [name, setName] = useState(initial?.name ?? '')
  const [capacityTb, setCapacityTb] = useState(initial ? String(initial.capacityTb) : '')
  const [usedTb, setUsedTb] = useState(initial ? String(initial.usedTb) : '0')
  return (
    <div className="contents">
      <FormField label="Volume name" required className="sm:col-span-2">
        <input aria-label="Volume name" required maxLength={80} placeholder="Active SAN 01" className={FORM_INPUT_CLASS} value={name} onChange={e => setName(e.target.value)} />
      </FormField>
      <FormField label="Total capacity (TB)" required>
        <input aria-label="Total capacity (TB)" required type="number" step="0.01" min="0.01" className={FORM_INPUT_CLASS} value={capacityTb} onChange={e => setCapacityTb(e.target.value)} />
      </FormField>
      <FormField label="Used (TB)" required>
        <input aria-label="Used (TB)" required type="number" step="0.01" min="0" className={FORM_INPUT_CLASS} value={usedTb} onChange={e => setUsedTb(e.target.value)} />
      </FormField>
      <div className="flex gap-2 sm:col-span-2">
        <button
          type="button"
          className={FORM_BTN_PRIMARY}
          disabled={busy || !name.trim() || !capacityTb}
          onClick={() => onSubmit({ name: name.trim(), capacityTb: Number(capacityTb), usedTb: Number(usedTb) || 0 })}
        >
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
          {initial ? 'Save reading' : 'Add volume'}
        </button>
        <button type="button" className={FORM_BTN_SECONDARY} onClick={onCancel}>Cancel</button>
      </div>
    </div>
  )
}
