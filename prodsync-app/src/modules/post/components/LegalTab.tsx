import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { AlertTriangle, Download, FileText, Music, Plus, Scale } from 'lucide-react'
import { useSearchParams } from 'react-router-dom'
import { AppDrawer, ConfirmAppModal, FormField } from '@/components/shared/AppModal'
import { AppSelect } from '@/components/shared/AppSelect'
import { AppTooltip } from '@/components/shared/AppTooltip'
import { ModuleTabs } from '@/components/shared/ModuleTabs'
import { StatusBadge } from '@/components/shared/StatusBadge'
import { FORM_BTN_PRIMARY, FORM_BTN_SECONDARY, FORM_INPUT_CLASS, FORM_TEXTAREA_CLASS } from '@/components/shared/formClasses'
import { EmptyState, ErrorState, LoadingState } from '@/components/system/SystemStates'
import { resolveErrorMessage } from '@/lib/toast'
import { changedFields, fileSize } from '@/modules/post/format'
import { postQueries } from '@/modules/post/queries'
import { usePostAction } from '@/modules/post/usePostAction'
import {
  FilterPill,
  JargonTerm,
  QuietChip,
  RelativeTimestamp,
  StudioTable,
  TabPanelFade,
  TargetDateText,
} from '@/modules/post/components/StudioPrimitives'
import { STUDIO_JARGON, useTablePagination } from '@/modules/post/studioHelpers'
import { Tag } from '@/modules/post/components/Tag'
import { ActionButtons, DecisionForm, DocumentField, DocumentLink, Facts, FormModal, SearchInput, SectionLabel, SMALL_BUTTON } from '@/modules/post/components/parts'
import type { PostOverview } from '@/services/post.service'
import {
  postLegalService,
  type Clearance,
  type ClearanceAction,
  type ClearanceFields,
  type ClearanceList,
  type ClearanceStatus,
  type Cue,
  type CueFields,
} from '@/services/postDelivery.service'
import { cn } from '@/utils'

type LegalSection = 'clearances' | 'cues'

const STATUS_BADGE: Record<ClearanceStatus, { label: string; variant: 'warning' | 'requested' | 'approved' | 'rejected' }> = {
  needed: { label: 'Not cleared', variant: 'warning' },
  submitted: { label: 'With S&P', variant: 'requested' },
  cleared: { label: 'Cleared', variant: 'approved' },
  rejected: { label: 'Sent back', variant: 'rejected' },
}

const CUE_USAGES = [
  { value: 'background', label: 'Background' },
  { value: 'feature', label: 'Featured' },
  { value: 'theme', label: 'Title / Theme' },
  { value: 'source', label: 'Source / Diegetic' },
]

function daysUntil(dateStr: string | null): number | null {
  if (!dateStr) return null
  const plain = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateStr)
  if (!plain) return null
  const target = new Date(Number(plain[1]), Number(plain[2]) - 1, Number(plain[3])).getTime()
  const now = new Date()
  const todayMid = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  return Math.round((target - todayMid) / 86_400_000)
}

const clearanceNeedsAction = (c: Clearance) => {
  if (c.expired || c.status === 'needed' || c.status === 'rejected') return true
  const d = daysUntil(c.expiresOn)
  return d !== null && d >= 0 && d <= 30
}

export function LegalTab({ projectId, me }: { projectId: string; me: PostOverview['me'] }) {
  const [searchParams, setSearchParams] = useSearchParams()
  const isVendor = me.tier === 'vendor'
  const rawSection = searchParams.get('section')
  const section: LegalSection = !isVendor && rawSection === 'cues' ? 'cues' : 'clearances'

  const setSection = (next: LegalSection) => {
    setSearchParams(prev => {
      const copy = new URLSearchParams(prev)
      copy.set('section', next)
      return copy
    })
  }

  const listQ = useQuery(postQueries.clearances(projectId))
  if (listQ.isLoading) return <LoadingState message="Loading Rights & Music..." />
  if (!listQ.data) return <ErrorState message={resolveErrorMessage(listQ.error)} retry={() => void listQ.refetch()} />

  const actionCount = listQ.data.clearances.filter(clearanceNeedsAction).length

  return (
    <div className="space-y-6">
      {!isVendor ? (
        <ModuleTabs
          idPrefix="post-legal-sub"
          ariaLabel="Rights and music sections"
          activeTab={section}
          onChange={next => setSection(next as LegalSection)}
          tabs={[
            {
              id: 'clearances',
              label: 'Clearances',
              icon: Scale,
              badge: actionCount || undefined,
              tooltip: STUDIO_JARGON['S&P'],
            },
            {
              id: 'cues',
              label: 'Music Cue Sheet',
              icon: Music,
              tooltip: 'Music timecode usage synced with clearance expiry status.',
            },
          ]}
        />
      ) : null}

      <TabPanelFade tabKey={section}>
        {section === 'clearances' ? (
          <ClearancesSection projectId={projectId} me={me} data={listQ.data} />
        ) : (
          <CueSheetSection projectId={projectId} units={listQ.data.units} />
        )}
      </TabPanelFade>
    </div>
  )
}

function ClearancesSection({ projectId, me, data }: { projectId: string; me: PostOverview['me']; data: ClearanceList }) {
  const [searchParams] = useSearchParams()
  const [statusFilter, setStatusFilter] = useState('')
  const [unitId, setUnitId] = useState(searchParams.get('unitId') ?? '')
  const [search, setSearch] = useState('')
  const [openId, setOpenId] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)

  const isVendor = me.tier === 'vendor'

  const filtered = useMemo(
    () =>
      data.clearances.filter(c => {
        if (unitId && c.unitId && c.unitId !== unitId) return false
        if (statusFilter === 'action' && !clearanceNeedsAction(c)) return false
        if (statusFilter === 'submitted' && (c.status !== 'submitted' || c.expired)) return false
        if (statusFilter === 'cleared' && (c.status !== 'cleared' || c.expired)) return false
        if (search) {
          const term = search.toLowerCase()
          return [c.title, c.licensor, c.kindTitle, c.unitLabel ?? 'whole project'].some(v => v.toLowerCase().includes(term))
        }
        return true
      }),
    [data.clearances, search, statusFilter, unitId],
  )

  const pagination = useTablePagination(filtered, `post:legal:clearances:${projectId}`, `${statusFilter}:${unitId}:${search}`)

  const priorityGroups: Array<{ key: string; label: string; border?: string; items: Clearance[] }> = [
    {
      key: 'action',
      label: 'Action Needed',
      border: 'border-amber-500/75',
      items: pagination.pagedItems.filter(clearanceNeedsAction),
    },
    {
      key: 'sp',
      label: 'With S&P',
      items: pagination.pagedItems.filter(c => !clearanceNeedsAction(c) && c.status === 'submitted'),
    },
    {
      key: 'cleared',
      label: 'Cleared',
      items: pagination.pagedItems.filter(c => !clearanceNeedsAction(c) && c.status === 'cleared'),
    },
  ]

  return (
    <section className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <FilterPill active={statusFilter === ''} label="All" count={data.clearances.length} onClick={() => setStatusFilter('')} />
          <FilterPill active={statusFilter === 'action'} label="Action Needed" count={data.clearances.filter(clearanceNeedsAction).length} onClick={() => setStatusFilter('action')} />
          <FilterPill active={statusFilter === 'submitted'} label="With S&P" count={data.clearances.filter(c => c.status === 'submitted' && !c.expired).length} onClick={() => setStatusFilter('submitted')} tooltip={STUDIO_JARGON['S&P']} />
          <FilterPill active={statusFilter === 'cleared'} label="Cleared" count={data.clearances.filter(c => c.status === 'cleared' && !c.expired).length} onClick={() => setStatusFilter('cleared')} />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <SearchInput label="Search track, asset, holder..." onSearch={setSearch} className="sm:w-64" />
          {data.units.length > 1 ? (
            <div className="w-44">
              <AppSelect
                ariaLabel="Scope"
                value={unitId}
                options={[{ value: '', label: 'All scopes' }, ...data.units.map(u => ({ value: u.id, label: u.label }))]}
                onChange={setUnitId}
              />
            </div>
          ) : null}
          {data.kinds.length > 0 ? (
            <button
              type="button"
              className={`${FORM_BTN_PRIMARY} cursor-pointer transition-all duration-150 ease-out active:scale-[0.98]`}
              onClick={() => setAdding(true)}
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              Add Clearance
            </button>
          ) : null}
        </div>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          icon="gavel"
          title={data.clearances.length > 0 ? 'Nothing matches filters' : 'No clearances logged'}
          description={isVendor ? 'Licences requested from your studio appear here.' : 'Add music, archive clips, logos, and compliance clearances.'}
        />
      ) : (
        <div className="space-y-6">
          {priorityGroups.map(group => {
            if (group.items.length === 0) return null
            return (
              <div key={group.key} className={cn('space-y-2', group.border && `border-l-2 pl-3 ${group.border}`)}>
                <h3 className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.16em] text-[color:var(--app-muted)]">
                  {group.key === 'action' ? <AlertTriangle className="h-3.5 w-3.5 text-amber-500" /> : null}
                  <span>{group.key === 'sp' ? <JargonTerm term="S&P" label={group.label} /> : group.label} · {group.items.length}</span>
                </h3>
                <StudioTable
                  data={group.items}
                  getKey={c => c.id}
                  minWidthClass="min-w-[800px]"
                  onRowClick={c => setOpenId(c.id)}
                  columns={[
                    {
                      key: 'title',
                      label: 'Item & Rights Holder',
                      className: 'w-[34%]',
                      render: c => (
                        <div className="space-y-0.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-semibold text-[color:var(--app-text)]">{c.title}</span>
                            <Tag kind={c.kind} label={c.kindTitle} />
                          </div>
                          <p className="truncate text-[12px] text-[color:var(--app-muted)]">
                            {c.licensor || 'Rights holder unspecified'}
                          </p>
                        </div>
                      ),
                    },
                    {
                      key: 'scope',
                      label: 'Scope',
                      render: c => c.unitLabel ? <span className="font-medium text-[color:var(--app-text)]">{c.unitLabel}</span> : <QuietChip label="Whole Project" />,
                    },
                    {
                      key: 'status',
                      label: 'Status',
                      render: c => {
                        const d = daysUntil(c.expiresOn)
                        const expiringSoon = !c.expired && d !== null && d >= 0 && d <= 30
                        return (
                          <div className="flex flex-wrap items-center gap-1.5">
                            <StatusBadge {...(c.expired ? { variant: 'critical' as const, label: 'Expired' } : STATUS_BADGE[c.status])} />
                            {expiringSoon ? (
                              <span className="rounded-full bg-amber-500/12 px-2 py-0.5 text-[10.5px] font-medium tabular-nums text-amber-800 dark:text-amber-300">
                                {d === 0 ? 'Expires today' : `${d}d left`}
                              </span>
                            ) : null}
                          </div>
                        )
                      },
                    },
                    {
                      key: 'files',
                      label: 'Docs',
                      align: 'right',
                      className: 'w-28',
                      render: c => c.fileCount > 0 ? (
                        <span className="inline-flex items-center gap-1 font-medium text-[color:var(--app-text)]">
                          <FileText className="h-3.5 w-3.5 text-[color:var(--app-muted)]" />
                          {c.fileCount}
                        </span>
                      ) : <QuietChip label="Awaiting" />,
                    },
                    {
                      key: 'expires',
                      label: 'Valid Until',
                      align: 'right',
                      render: c => (
                        <TargetDateText
                          date={c.expiresOn}
                          suppressOverdue={c.expired}
                          emptyLabel="Perpetual"
                        />
                      ),
                    },
                  ]}
                />
              </div>
            )
          })}
          <pagination.PaginationFooter itemLabel="clearances" />
        </div>
      )}

      {openId ? (
        <ClearanceDrawer
          key={openId}
          projectId={projectId}
          clearanceId={openId}
          options={data}
          canFlag={Boolean(me.areas.legal?.includes('flag'))}
          onClose={() => setOpenId(null)}
        />
      ) : null}
      {adding ? <AddClearance projectId={projectId} options={data} onClose={() => setAdding(false)} /> : null}
    </section>
  )
}

function CueSheetSection({ projectId, units }: { projectId: string; units: ClearanceList['units'] }) {
  const { run, busy } = usePostAction(projectId)
  const [unitId, setUnitId] = useState(units[0]?.id ?? '')
  const [cueSearch, setCueSearch] = useState('')
  const [addingCue, setAddingCue] = useState(false)
  const [editingCue, setEditingCue] = useState<Cue | null>(null)
  const [removingCue, setRemovingCue] = useState<Cue | null>(null)

  const sheetQ = useQuery({ ...postQueries.cues(projectId, unitId), enabled: Boolean(unitId) })
  const activeUnitLabel = units.find(u => u.id === unitId)?.label ?? ''
  const sortedCues = useMemo(() => {
    const baseList = [...(sheetQ.data?.cues ?? [])].sort((a, b) => a.startsAt.localeCompare(b.startsAt))
    const term = cueSearch.trim().toLowerCase()
    if (!term) return baseList
    return baseList.filter(c =>
      [c.title, c.composer, c.publisher, c.startsAt, c.endsAt, c.clearanceTitle ?? '', activeUnitLabel].some(v =>
        v.toLowerCase().includes(term),
      ),
    )
  }, [activeUnitLabel, cueSearch, sheetQ.data?.cues])
  const pagination = useTablePagination(sortedCues, `post:legal:cues:${projectId}`, `${unitId}:${cueSearch}`)

  const statusDot = (cue: Cue) => {
    const status = cue.clearanceStatus ?? (cue.cleared === true ? 'cleared' : cue.cleared === false ? 'not_cleared' : null)
    const meta =
      status === 'cleared'
        ? { dot: 'bg-emerald-500', text: 'Cleared' }
        : status === 'with_sp'
          ? { dot: 'bg-blue-500', text: 'With S&P' }
          : status === 'expired'
            ? { dot: 'bg-rose-500', text: 'Expired' }
            : { dot: 'bg-amber-500', text: 'Not cleared' }
    return (
      <AppTooltip content={cue.clearanceTitle ? `${cue.clearanceTitle}: ${meta.text}` : meta.text}>
        <span className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[color:var(--app-text-secondary)]">
          <span className={cn('h-2 w-2 rounded-full', meta.dot)} />
          <span>{meta.text}</span>
        </span>
      </AppTooltip>
    )
  }

  return (
    <section className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {units.length > 0 ? (
            <div className="w-52">
              <AppSelect ariaLabel="Unit" value={unitId} options={units.map(u => ({ value: u.id, label: u.label }))} onChange={setUnitId} />
            </div>
          ) : null}
          <SearchInput label="Search track, composer, timecode..." onSearch={setCueSearch} className="sm:w-64" />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {unitId && sortedCues.length > 0 ? (
            <button
              type="button"
              className={SMALL_BUTTON}
              disabled={busy}
              onClick={() => {
                const u = units.find(item => item.id === unitId)
                if (u) run(() => postLegalService.exportCues(projectId, u), 'Cue sheet downloaded.')
              }}
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              Export CSV
            </button>
          ) : null}
          {sheetQ.data?.canEdit && unitId ? (
            <button type="button" className={FORM_BTN_PRIMARY} onClick={() => setAddingCue(true)}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              Add Cue
            </button>
          ) : null}
        </div>
      </div>

      {!unitId ? (
        <EmptyState icon="music_note" title="No units yet" description="Add units in Overview first before logging cue sheets." />
      ) : sheetQ.isLoading ? (
        <LoadingState message="Loading music cue sheet..." />
      ) : !sheetQ.data ? (
        <ErrorState message={resolveErrorMessage(sheetQ.error)} retry={() => void sheetQ.refetch()} />
      ) : sortedCues.length === 0 ? (
        <EmptyState icon="music_note" title="No music cues logged" description="Log cue start/end timecodes and link music licences." />
      ) : (
        <>
          <StudioTable
            data={pagination.pagedItems}
            getKey={c => c.id}
            minWidthClass="min-w-[820px]"
            onRowClick={sheetQ.data.canEdit ? c => setEditingCue(c) : undefined}
            columns={[
              {
                key: 'tc',
                label: 'Timecode & Dur',
                className: 'w-[22%]',
                render: c => (
                  <div className="font-mono text-[12px] tabular-nums">
                    <p className="font-semibold text-[color:var(--app-text)]">{c.startsAt} to {c.endsAt}</p>
                    <p className="text-[11px] text-[color:var(--app-muted)]">{c.duration}</p>
                  </div>
                ),
              },
              {
                key: 'title',
                label: 'Cue & Writers',
                className: 'w-[30%]',
                render: c => (
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-[color:var(--app-text)]">{c.title}</p>
                    <p className="truncate text-[12px] text-[color:var(--app-muted)]">
                      {[c.composer, c.publisher].filter(Boolean).join(' · ') || 'Composer not listed'}
                    </p>
                  </div>
                ),
              },
              {
                key: 'usage',
                label: 'Usage',
                render: c => <QuietChip label={c.usageTitle} />,
              },
              {
                key: 'license',
                label: 'Licence Status',
                render: c => statusDot(c),
              },
            ]}
          />
          <pagination.PaginationFooter itemLabel="cues" />
        </>
      )}

      {(addingCue || editingCue) && sheetQ.data ? (
        <CueFormModal
          projectId={projectId}
          unitId={unitId}
          cue={editingCue}
          clearances={sheetQ.data.clearances}
          onRemove={editingCue ? () => {
            const c = editingCue
            setEditingCue(null)
            setRemovingCue(c)
          } : undefined}
          onClose={() => {
            setAddingCue(false)
            setEditingCue(null)
          }}
        />
      ) : null}

      <ConfirmAppModal
        open={Boolean(removingCue)}
        title={`Remove ${removingCue?.title ?? ''}?`}
        message="This deletes the cue entry from this unit's cue sheet."
        confirmLabel="Remove"
        isSubmitting={busy}
        onClose={() => setRemovingCue(null)}
        onConfirm={() => removingCue && run(() => postLegalService.removeCue(projectId, removingCue.id), 'Cue removed.', () => setRemovingCue(null))}
      />
    </section>
  )
}

function CueFormModal({
  projectId,
  unitId,
  cue,
  clearances,
  onRemove,
  onClose,
}: {
  projectId: string
  unitId: string
  cue: Cue | null
  clearances: Array<{ id: string; title: string }>
  onRemove?: () => void
  onClose: () => void
}) {
  const { run, busy } = usePostAction(projectId)
  const [form, setForm] = useState<CueFields>({
    startsAt: cue?.startsAt ?? '',
    endsAt: cue?.endsAt ?? '',
    title: cue?.title ?? '',
    composer: cue?.composer ?? '',
    publisher: cue?.publisher ?? '',
    usage: cue?.usage ?? 'background',
    clearanceId: cue?.clearanceId ?? null,
  })
  return (
    <FormModal
      title={cue ? `Edit ${cue.title}` : 'Add Music Cue'}
      submitLabel={cue ? 'Save cue' : 'Add cue'}
      busy={busy}
      onClose={onClose}
      onSubmit={() => {
        if (cue) {
          run(() => postLegalService.updateCue(projectId, cue.id, form), 'Cue saved.', onClose)
        } else {
          run(() => postLegalService.addCue(projectId, unitId, form), 'Cue added.', onClose)
        }
      }}
    >
      <FormField label="Start (HH:MM:SS)" required>
        <input aria-label="Start" required placeholder="00:04:10" pattern="\d{2}:[0-5]\d:[0-5]\d" className={`${FORM_INPUT_CLASS} font-mono tabular-nums`} value={form.startsAt} onChange={e => setForm({ ...form, startsAt: e.target.value })} />
      </FormField>
      <FormField label="End (HH:MM:SS)" required>
        <input aria-label="End" required placeholder="00:05:45" pattern="\d{2}:[0-5]\d:[0-5]\d" className={`${FORM_INPUT_CLASS} font-mono tabular-nums`} value={form.endsAt} onChange={e => setForm({ ...form, endsAt: e.target.value })} />
      </FormField>
      <FormField label="Track title" required className="sm:col-span-2">
        <input aria-label="Track title" required maxLength={200} className={FORM_INPUT_CLASS} value={form.title} onChange={e => setForm({ ...form, title: e.target.value })} />
      </FormField>
      <FormField label="Usage"><AppSelect ariaLabel="Usage" value={form.usage} options={CUE_USAGES} onChange={usage => setForm({ ...form, usage })} /></FormField>
      <FormField label="Linked clearance">
        <AppSelect ariaLabel="Linked clearance" value={form.clearanceId ?? ''} options={[{ value: '', label: 'None' }, ...clearances.map(c => ({ value: c.id, label: c.title }))]} onChange={v => setForm({ ...form, clearanceId: v || null })} />
      </FormField>
      <FormField label="Composer"><input aria-label="Composer" maxLength={300} className={FORM_INPUT_CLASS} value={form.composer} onChange={e => setForm({ ...form, composer: e.target.value })} /></FormField>
      <FormField label="Publisher"><input aria-label="Publisher" maxLength={300} className={FORM_INPUT_CLASS} value={form.publisher} onChange={e => setForm({ ...form, publisher: e.target.value })} /></FormField>
      {onRemove ? (
        <div className="sm:col-span-2">
          <button type="button" className={`${SMALL_BUTTON} !text-rose-600 dark:!text-rose-400`} onClick={onRemove}>Remove cue</button>
        </div>
      ) : null}
    </FormModal>
  )
}

function AddClearance({ projectId, options, onClose }: { projectId: string; options: ClearanceList; onClose: () => void }) {
  const { run, busy } = usePostAction(projectId)
  const [form, setForm] = useState<ClearanceFields>({ unitId: null, kind: options.kinds[0]?.key ?? 'music', title: '', licensor: '', usage: '', expiresOn: null, vendorId: null })
  return (
    <FormModal title="Add Clearance" subtitle="Attach the licence document afterwards, then submit to S&P." submitLabel="Add" busy={busy} onSubmit={() => run(() => postLegalService.add(projectId, form), `${form.title} added.`, onClose)} onClose={onClose}>
      <ClearanceInputs form={form} options={options} setForm={setForm} />
    </FormModal>
  )
}

function ClearanceInputs({ form, options, setForm }: { form: ClearanceFields; options: ClearanceList; setForm: (f: ClearanceFields) => void }) {
  const vendors = [{ value: '', label: 'In-house / direct' }, ...options.vendors.map(v => ({ value: v.id, label: v.name }))]
  return (
    <>
      <FormField label="Item title" required className="sm:col-span-2"><input aria-label="Item title" required maxLength={200} placeholder="Song, clip, logo or font" className={FORM_INPUT_CLASS} value={form.title} onChange={e => setForm({ ...form, title: e.target.value })} /></FormField>
      <FormField label="Kind"><AppSelect ariaLabel="Kind" value={form.kind} options={options.kinds.map(k => ({ value: k.key, label: k.title }))} onChange={kind => setForm({ ...form, kind })} /></FormField>
      <FormField label="Scope"><AppSelect ariaLabel="Scope" value={form.unitId ?? ''} options={[{ value: '', label: 'Whole project' }, ...options.units.map(u => ({ value: u.id, label: u.label }))]} onChange={v => setForm({ ...form, unitId: v || null })} /></FormField>
      <FormField label="Rights holder" hint="Optional"><input aria-label="Rights holder" maxLength={200} className={FORM_INPUT_CLASS} value={form.licensor} onChange={e => setForm({ ...form, licensor: e.target.value })} /></FormField>
      <FormField label="Valid until" hint="Leave empty if perpetual"><input aria-label="Valid until" type="date" className={FORM_INPUT_CLASS} value={form.expiresOn ?? ''} onChange={e => setForm({ ...form, expiresOn: e.target.value || null })} /></FormField>
      <FormField label="Usage notes" hint="Optional" className="sm:col-span-2"><textarea aria-label="Usage notes" maxLength={2000} className={FORM_TEXTAREA_CLASS} value={form.usage} onChange={e => setForm({ ...form, usage: e.target.value })} /></FormField>
      <FormField label="Vendor" hint="Optional" className="sm:col-span-2"><AppSelect ariaLabel="Vendor" value={form.vendorId ?? ''} options={vendors} onChange={v => setForm({ ...form, vendorId: v || null })} /></FormField>
    </>
  )
}

function ClearanceDrawer({
  projectId,
  clearanceId,
  options,
  canFlag,
  onClose,
}: {
  projectId: string
  clearanceId: string
  options: ClearanceList
  canFlag: boolean
  onClose: () => void
}) {
  const { run, busy } = usePostAction(projectId)
  const detailQ = useQuery({ queryKey: ['post', projectId, 'clearance', clearanceId], queryFn: () => postLegalService.detail(projectId, clearanceId), refetchInterval: 15 * 60_000 })
  const [action, setAction] = useState<'edit' | 'upload' | ClearanceAction | null>(null)
  const [removing, setRemoving] = useState(false)

  if (detailQ.isLoading || !detailQ.data) {
    return <AppDrawer open onClose={onClose} title="Clearance"><LoadingState message="Loading clearance..." /></AppDrawer>
  }

  const { clearance: item, files, opensFiles } = detailQ.data
  const actions: Array<[NonNullable<typeof action>, string]> = [
    ...(item.canAddFiles ? [['upload', 'Attach file'] as [NonNullable<typeof action>, string]] : []),
    ...(item.canSubmit ? [['submit', 'Submit to S&P'] as [NonNullable<typeof action>, string]] : []),
    ...(item.canJudge ? [['approve', 'Clear'] as [NonNullable<typeof action>, string], ['reject', 'Send back'] as [NonNullable<typeof action>, string]] : []),
    ...(item.canReopen ? [['reopen', 'Reopen'] as [NonNullable<typeof action>, string]] : []),
    ...(item.canManage ? [['edit', 'Edit details'] as [NonNullable<typeof action>, string]] : []),
  ]
  const decision = action === 'submit' || action === 'approve' || action === 'reject' || action === 'reopen' ? action : null
  const DECISIONS: Record<ClearanceAction, { label: string; noteLabel?: string; noteRequired?: boolean; done: string }> = {
    submit: { label: 'Submit to S&P', done: 'is with S&P.' },
    approve: { label: 'Mark cleared', done: 'is cleared.' },
    reject: { label: 'Send back', noteLabel: 'What is missing?', noteRequired: true, done: 'sent back.' },
    reopen: { label: 'Reopen', noteLabel: 'Why reopen?', noteRequired: true, done: 'reopened.' },
  }

  return (
    <AppDrawer
      open
      onClose={onClose}
      kicker={item.kindTitle}
      title={item.title}
      subtitle={item.unitLabel ?? 'Whole project'}
      headerMeta={<StatusBadge {...(item.expired ? { variant: 'critical', label: 'Expired' } : STATUS_BADGE[item.status])} />}
      footer={actions.length > 0 && !action ? (
        <div className="flex w-full flex-wrap items-center justify-end gap-2">
          {item.canAddFiles ? <button type="button" className={SMALL_BUTTON} onClick={() => setAction('upload')}>Attach file</button> : null}
          {item.canSubmit ? <button type="button" className={FORM_BTN_PRIMARY} onClick={() => setAction('submit')}>Submit to S&P</button> : null}
          {item.canJudge ? (
            <>
              <button type="button" className={SMALL_BUTTON} onClick={() => setAction('reject')}>Send back</button>
              <button type="button" className={FORM_BTN_PRIMARY} onClick={() => setAction('approve')}>Clear</button>
            </>
          ) : null}
        </div>
      ) : undefined}
    >
      <div className="space-y-6">
        <Facts
          facts={[
            ['Rights holder', item.licensor || <QuietChip label="Unspecified" />],
            ['Valid until', <TargetDateText date={item.expiresOn} suppressOverdue={item.expired} emptyLabel="Perpetual" />],
          ]}
        />

        {item.usage ? (
          <section className="space-y-1">
            <SectionLabel>Usage</SectionLabel>
            <p className="whitespace-pre-wrap text-[13px] text-[color:var(--app-text-secondary)]">{item.usage}</p>
          </section>
        ) : null}

        {item.decision ? (
          <section className="space-y-1 border-t border-[color:var(--app-hairline)] pt-4">
            <SectionLabel>S&P Decision</SectionLabel>
            <p className="text-[12.5px] text-[color:var(--app-text-secondary)]">
              {item.decision.by ?? 'Reviewer'} · <RelativeTimestamp value={item.decision.at} />
            </p>
            {item.decision.note ? <p className="text-[13px] text-[color:var(--app-text)]">{item.decision.note}</p> : null}
          </section>
        ) : null}

        {actions.length > 0 ? (
          <div className="space-y-3 border-t border-[color:var(--app-hairline)] pt-4">
            <ActionButtons actions={actions} active={action} onPick={setAction} />
            {action === 'upload' ? (
              <div className="pt-1">
                <DocumentField
                  label="Licence PDF or photo"
                  onPick={file => {
                    if (file) run(() => postLegalService.addFile(projectId, item.id, file), `${file.name} uploaded.`, () => setAction(null))
                  }}
                />
              </div>
            ) : null}
            {decision ? (
              <DecisionForm
                key={decision}
                seen={`${item.status} ${item.version}`}
                {...DECISIONS[decision]}
                busy={busy}
                onDone={() => setAction(null)}
                onSubmit={note => run(() => postLegalService.decide(projectId, item, decision, note), `${item.title} ${DECISIONS[decision].done}`, () => setAction(null))}
              />
            ) : null}
            {action === 'edit' ? (
              <EditClearanceInline projectId={projectId} item={item} options={options} onDone={() => setAction(null)} onRemove={() => setRemoving(true)} />
            ) : null}
          </div>
        ) : null}

        <section className="space-y-2 border-t border-[color:var(--app-hairline)] pt-4">
          <SectionLabel>Licence Documents ({files.length})</SectionLabel>
          {files.length === 0 ? (
            <p className="text-[13px] text-[color:var(--app-muted)]">No documents uploaded yet.</p>
          ) : (
            <ul className="divide-y divide-[color:var(--app-hairline)]">
              {files.map(f => (
                <li key={f.id} className="flex items-center justify-between gap-2 py-2.5">
                  <div className="min-w-0">
                    <DocumentLink name={f.name} url={opensFiles ? f.url : null} />
                    <p className="text-[11.5px] tabular-nums text-[color:var(--app-muted)]">
                      {fileSize(f.size)} · {f.uploadedBy} · <RelativeTimestamp value={f.createdAt} />
                    </p>
                  </div>
                  {f.canRemove ? (
                    <button
                      type="button"
                      className={SMALL_BUTTON}
                      disabled={busy}
                      onClick={() => run(() => postLegalService.removeFile(projectId, item.id, f.id), 'File removed.')}
                    >
                      Remove
                    </button>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </section>

        {canFlag ? (
          <p className="text-[11.5px] text-[color:var(--app-muted)]">
            To flag an audit entry, open Crew & Vendors · Audit Log.
          </p>
        ) : null}
      </div>

      <ConfirmAppModal
        open={removing}
        title={`Remove ${item.title}?`}
        message="Removing a cleared licence unlinks it from final delivery checks."
        confirmLabel="Remove"
        isSubmitting={busy}
        onClose={() => setRemoving(false)}
        onConfirm={() => run(() => postLegalService.remove(projectId, item.id), `${item.title} removed.`, onClose)}
      />
    </AppDrawer>
  )
}

function EditClearanceInline({
  projectId,
  item,
  options,
  onDone,
  onRemove,
}: {
  projectId: string
  item: Clearance
  options: ClearanceList
  onDone: () => void
  onRemove: () => void
}) {
  const { run, busy } = usePostAction(projectId)
  const [original] = useState<ClearanceFields>({ unitId: item.unitId, kind: item.kind, title: item.title, licensor: item.licensor, usage: item.usage, expiresOn: item.expiresOn, vendorId: item.vendorId ?? null })
  const [form, setForm] = useState(original)
  return (
    <form className="grid gap-3 pt-1 sm:grid-cols-2" onSubmit={e => { e.preventDefault(); run(() => postLegalService.update(projectId, item.id, changedFields(original, form)), `${form.title} saved.`, onDone) }}>
      <ClearanceInputs form={form} options={options} setForm={setForm} />
      <div className="flex flex-wrap gap-2 sm:col-span-2">
        <button type="submit" className={FORM_BTN_PRIMARY} disabled={busy}>Save</button>
        <button type="button" className={FORM_BTN_SECONDARY} onClick={onDone}>Cancel</button>
        <button type="button" className={`${SMALL_BUTTON} !text-rose-600 dark:!text-rose-400`} onClick={onRemove}>Remove</button>
      </div>
    </form>
  )
}
