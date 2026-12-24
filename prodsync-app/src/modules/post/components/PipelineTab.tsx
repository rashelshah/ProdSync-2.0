import { useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  AlertTriangle,
  AudioWaveform,
  Film,
  Kanban,
  Layers,
  List,
  MapPin,
  PackageCheck,
  Palette,
  Plus,
  RotateCcw,
  Shirt,
  Sparkles,
  UserPlus,
} from 'lucide-react'
import { useSearchParams } from 'react-router-dom'
import { AppDrawer, FormField } from '@/components/shared/AppModal'
import { AppSelect } from '@/components/shared/AppSelect'
import { AppTooltip } from '@/components/shared/AppTooltip'
import { OpenKpiStrip } from '@/components/shared/DepartmentCanvas'
import { ModuleTabs } from '@/components/shared/ModuleTabs'
import { SceneSelect } from '@/components/shared/SceneSelect'
import { StatusBadge } from '@/components/shared/StatusBadge'
import { TaperedDivider } from '@/components/shared/TaperedDivider'
import { FORM_BTN_PRIMARY, FORM_BTN_SECONDARY, FORM_INPUT_CLASS, FORM_TEXTAREA_CLASS } from '@/components/shared/formClasses'
import { EmptyState, ErrorState, LoadingState } from '@/components/system/SystemStates'
import { useTheme } from '@/components/theme/ThemeProvider'
import { resolveErrorMessage, showError, showSuccess } from '@/lib/toast'
import { isClosed, changedFields, parseCodes } from '@/modules/post/format'
import { NO_FILTERS, narrowTasks, postQueries } from '@/modules/post/queries'
import { usePostAction } from '@/modules/post/usePostAction'
import {
  ButtonPopover,
  FilterPill,
  ItemCodeBadge,
  QuietChip,
  RelativeTimestamp,
  StudioTable,
  TabPanelFade,
  TargetDateText,
  VersionPill,
  ViewModeSwitch,
} from '@/modules/post/components/StudioPrimitives'
import { isDateOverdue, rowOpens, STUDIO_JARGON, useTablePagination } from '@/modules/post/studioHelpers'
import { ActionButtons, ChangedMeanwhile, Facts, FileLocation, FormModal, LogLine, SearchInput, SectionLabel, SMALL_BUTTON, VersionForm, WaitingDrawer } from '@/modules/post/components/parts'
import type { PostOverview } from '@/services/post.service'
import {
  postPipelineService,
  type PipelineOptions,
  type PostStage,
  type PostTask,
  type TaskFields,
  type TaskStatus,
} from '@/services/postWork.service'
import { cn } from '@/utils'

const STAGE_TABS: Array<{ id: PostStage; label: string; icon: typeof Film; tooltip?: string }> = [
  { id: 'editorial', label: 'Editorial', icon: Film, tooltip: 'Offline cut, assembly, and online conform.' },
  { id: 'vfx', label: 'VFX', icon: Sparkles, tooltip: 'Visual effects shots, comps, and cleanup.' },
  { id: 'di', label: 'Color (DI)', icon: Palette, tooltip: STUDIO_JARGON['Color (DI)'] },
  { id: 'sound', label: 'Sound & Music', icon: AudioWaveform, tooltip: 'Dialogue, ADR, foley, score, and final mix.' },
]

const STATUS_BADGE: Record<TaskStatus, { label: string; variant: 'idle' | 'active' | 'requested' | 'warning' | 'approved' | 'rejected' | 'completed' }> = {
  not_started: { label: 'Not started', variant: 'idle' },
  in_progress: { label: 'In progress', variant: 'requested' },
  in_review: { label: 'In review', variant: 'warning' },
  changes_requested: { label: 'Changes', variant: 'rejected' },
  approved: { label: 'Approved', variant: 'approved' },
  on_hold: { label: 'On hold', variant: 'idle' },
  omitted: { label: 'Omitted', variant: 'completed' },
}

/** Nobody is late with work that is approved, waiting on purpose or not in the film any more. */

export function PipelineTab({ projectId, me }: { projectId: string; me: PostOverview['me'] }) {
  const [searchParams, setSearchParams] = useSearchParams()
  const { run, busy } = usePostAction(projectId)
  const queryClient = useQueryClient()

  const allQ = useQuery(postQueries.pipeline(projectId))
  const counts = allQ.data?.counts
  // Without one asked for, the first department that has work.
  const activeStage = (STAGE_TABS.find(tab => tab.id === searchParams.get('stage')) ?? STAGE_TABS.find(tab => counts?.[tab.id].total) ?? STAGE_TABS[0]).id
  const stages = STAGE_TABS.filter(tab => me.tier !== 'vendor' || tab.id === activeStage || counts?.[tab.id].total)

  const [statusFilter, setStatusFilter] = useState<TaskStatus | ''>('')
  const [unitFilter, setUnitFilter] = useState<string>(searchParams.get('unitId') ?? '')
  const [mineOnly, setMineOnly] = useState<boolean>(false)
  const [search, setSearch] = useState('')
  const [viewMode, setViewMode] = useState<'table' | 'board'>('table')
  const [groupByUnit, setGroupByUnit] = useState<boolean>(false)
  const [adding, setAdding] = useState(false)
  const [openId, setOpenId] = useState<string | null>(null)

  const mineQ = useQuery({ ...postQueries.pipeline(projectId, '1'), enabled: mineOnly })
  const listQ = mineOnly ? mineQ : allQ
  const canManageAny = Boolean(me.areas.pipeline?.includes('manage'))
  const optionsQ = useQuery({ queryKey: ['post', projectId, 'pipeline-options'], queryFn: () => postPipelineService.options(projectId), enabled: canManageAny })

  const stageTasks = useMemo(() => narrowTasks(allQ.data, { ...NO_FILTERS, stage: activeStage })?.tasks ?? [], [activeStage, allQ.data])
  const tasks = useMemo(
    () => narrowTasks(listQ.data, { ...NO_FILTERS, stage: activeStage, status: statusFilter, unitId: unitFilter, search })?.tasks ?? [],
    [activeStage, listQ.data, search, statusFilter, unitFilter],
  )
  const pagination = useTablePagination(tasks, `post:pipeline:${projectId}`, `${activeStage}:${statusFilter}:${unitFilter}:${mineOnly}:${search}`)

  const setStage = (next: PostStage) => {
    setSearchParams(prev => {
      const copy = new URLSearchParams(prev)
      copy.set('stage', next)
      return copy
    })
  }

  const approvedCount = stageTasks.filter(t => t.status === 'approved').length
  const reviewCount = stageTasks.filter(t => t.status === 'in_review').length
  const changesCount = stageTasks.filter(t => t.status === 'changes_requested').length
  const overdueCount = stageTasks.filter(t => isDateOverdue(t.dueDate, isClosed(t))).length

  const assignOptimistic = async (task: PostTask, target: { assigneeId?: string | null; vendorId?: string | null; label: string }) => {
    const { queryKey } = postQueries.pipeline(projectId)
    await queryClient.cancelQueries({ queryKey })
    const prev = queryClient.getQueryData(queryKey)
    queryClient.setQueryData(queryKey, curr =>
      curr
        ? {
            ...curr,
            tasks: curr.tasks.map(row =>
              row.id === task.id
                ? {
                    ...row,
                    assigneeId: target.assigneeId ?? null,
                    assigneeName: target.assigneeId ? target.label : null,
                    vendorId: target.vendorId ?? null,
                    vendorName: target.vendorId ? target.label : null,
                  }
                : row,
            ),
          }
        : curr,
    )
    try {
      await postPipelineService.update(projectId, task.id, {
        assigneeId: target.assigneeId ?? null,
        vendorId: target.vendorId ?? null,
      })
      showSuccess(`${task.code} assigned to ${target.label}.`)
      void queryClient.invalidateQueries({ queryKey: ['post', projectId] })
    } catch (err) {
      queryClient.setQueryData(queryKey, prev)
      showError(resolveErrorMessage(err, 'Could not assign work.'))
    }
  }

  const metaSource = allQ.data
  if (!metaSource) return allQ.isError ? <ErrorState message={resolveErrorMessage(allQ.error)} retry={() => void allQ.refetch()} /> : <LoadingState message="Loading Edit & Finishing..." />
  const canAdd = metaSource.kinds.some(k => k.stage === activeStage)

  const groupedRows = groupByUnit
    ? Object.entries(
        pagination.pagedItems.reduce<Record<string, PostTask[]>>((acc, task) => {
          const key = task.unitLabel ?? 'Unassigned to unit'
          acc[key] = [...(acc[key] ?? []), task]
          return acc
        }, {}),
      )
    : [['', pagination.pagedItems] as const]

  return (
    <div className="space-y-6">
      <ModuleTabs
        idPrefix="post-pipeline-sub"
        ariaLabel="Edit and finishing departments"
        activeTab={activeStage}
        onChange={next => setStage(next as PostStage)}
        tabs={stages.map(tab => ({
          ...tab,
          badge: counts?.[tab.id]?.total || undefined,
        }))}
      />

      <TabPanelFade tabKey={activeStage}>
        <div className="space-y-5">
          <OpenKpiStrip
            items={[
              {
                id: 'approved',
                label: 'Approved',
                value: String(approvedCount),
                subtext: `${stageTasks.filter(t => t.status !== 'omitted').length} active total`,
                tone: 'success',
              },
              {
                id: 'review',
                label: 'In Review',
                value: String(reviewCount),
                subtext: 'Awaiting sign-off',
                tone: reviewCount > 0 ? 'warning' : 'default',
              },
              {
                id: 'changes',
                label: 'Changes Requested',
                value: String(changesCount),
                subtext: changesCount > 0 ? 'Revisions in queue' : 'All clear',
                tone: changesCount > 0 ? 'critical' : 'default',
              },
              {
                id: 'overdue',
                label: 'Overdue',
                value: String(overdueCount),
                subtext: overdueCount > 0 ? 'Past target date' : 'On schedule',
                tone: overdueCount > 0 ? 'critical' : 'default',
              },
            ]}
          />

          {/* Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <SearchInput label="Search code, title, scene..." onSearch={setSearch} />
              <div className="w-36">
                <AppSelect
                  ariaLabel="Status"
                  value={statusFilter}
                  options={[
                    { value: '', label: 'All statuses' },
                    ...(Object.keys(STATUS_BADGE) as TaskStatus[]).map(key => ({ value: key, label: STATUS_BADGE[key].label })),
                  ]}
                  onChange={v => setStatusFilter(v as TaskStatus | '')}
                />
              </div>
              {metaSource.units.length > 0 ? (
                <div className="w-40">
                  <AppSelect
                    ariaLabel="Unit"
                    value={unitFilter}
                    options={[{ value: '', label: 'All units' }, ...metaSource.units.map(u => ({ value: u.id, label: u.label }))]}
                    onChange={setUnitFilter}
                  />
                </div>
              ) : null}
              <FilterPill active={mineOnly} label="Mine" onClick={() => setMineOnly(v => !v)} tooltip="Assigned to me" />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {viewMode === 'table' ? (
                <FilterPill
                  active={groupByUnit}
                  label={groupByUnit ? 'Group: Episode' : 'Group: None'}
                  onClick={() => setGroupByUnit(v => !v)}
                  tooltip="Toggle grouping by Episode, Reel, or Cut"
                />
              ) : null}
              <ViewModeSwitch
                value={viewMode}
                onChange={setViewMode}
                options={[
                  { id: 'table', label: 'Table', icon: <List className="h-3.5 w-3.5" />, tooltip: 'Compact row table' },
                  { id: 'board', label: 'Board', icon: <Kanban className="h-3.5 w-3.5" />, tooltip: 'Kanban status board' },
                ]}
              />
              {canAdd ? (
                <button
                  type="button"
                  className={`${FORM_BTN_PRIMARY} cursor-pointer transition-all duration-150 ease-out active:scale-[0.98]`}
                  onClick={() => setAdding(true)}
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  Add Work
                </button>
              ) : null}
            </div>
          </div>

          {!listQ.data ? (
            listQ.isError ? <ErrorState message={resolveErrorMessage(listQ.error)} retry={() => void listQ.refetch()} /> : <LoadingState message="Loading your work..." />
          ) : tasks.length === 0 && stageTasks.length > 0 ? (
            <EmptyState icon="search_off" title="Nothing matches" description="No work in this department fits these filters." />
          ) : tasks.length === 0 ? (
            <EmptyState
              icon="movie_edit"
              title="No work items in this department"
              description={canAdd ? 'Add shots, reels, or cues to start tracking versions and reviews.' : 'Work assigned to you in this department appears here.'}
            />
          ) : viewMode === 'board' ? (
            <PipelineKanbanBoard
              tasks={tasks}
              options={optionsQ.data}
              onOpen={id => setOpenId(id)}
              onQuickAssign={assignOptimistic}
            />
          ) : (
            <div className="space-y-4">
              {groupedRows.map(([groupLabel, rows]) => (
                <div key={groupLabel || 'all'} className="space-y-1.5">
                  {groupLabel ? (
                    <div className="flex items-center gap-2 px-1 pt-2">
                      <Layers className="h-3.5 w-3.5 text-[color:var(--app-muted)]" aria-hidden="true" />
                      <h3 className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[color:var(--app-muted)]">
                        {groupLabel} · {rows.length}
                      </h3>
                    </div>
                  ) : null}
                  <StudioTable
                    data={rows}
                    getKey={t => t.id}
                    minWidthClass="min-w-[820px]"
                    onRowClick={t => setOpenId(t.id)}
                    columns={[
                      {
                        key: 'code',
                        label: 'Work Item',
                        className: 'w-[30%]',
                        render: t => (
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <ItemCodeBadge code={t.code} />
                              {t.ingestWarning ? (
                                <AppTooltip content={t.ingestWarningReason ?? 'Proxy or SAN ingest pending'}>
                                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-600 dark:text-amber-300">
                                    <span className="h-2 w-2 rounded-full bg-amber-500" />
                                    Proxy pending
                                  </span>
                                </AppTooltip>
                              ) : null}
                              {t.sceneNumber ? (
                                <span className="rounded bg-[color:var(--app-surface-muted)] px-1.5 py-0.5 font-mono text-[10.5px] font-medium text-[color:var(--app-text-secondary)]">
                                  SC {t.sceneNumber}{t.sceneGone ? ', cut from script' : t.scene?.omitted ? ', omitted' : ''}
                                </span>
                              ) : null}
                            </div>
                            <p className="truncate font-medium text-[color:var(--app-text)]">
                              {t.title || t.kindTitle}
                            </p>
                          </div>
                        ),
                      },
                      {
                        key: 'unit',
                        label: 'Unit',
                        render: t => t.unitLabel ? <span className="text-[color:var(--app-text)]">{t.unitLabel}</span> : <QuietChip label="Unassigned" />,
                      },
                      {
                        key: 'owner',
                        label: 'Assigned To',
                        render: t => {
                          const assigned = t.assigneeName || t.vendorName
                          if (assigned) {
                            return <span className="font-medium text-[color:var(--app-text)]">{assigned}</span>
                          }
                          if (t.canManage && optionsQ.data) {
                            return (
                              <div onClick={e => e.stopPropagation()}>
                                <QuickAssignPopover
                                  task={t}
                                  options={optionsQ.data}
                                  onAssign={target => void assignOptimistic(t, target)}
                                />
                              </div>
                            )
                          }
                          return <QuietChip label="Unassigned" />
                        },
                      },
                      {
                        key: 'status',
                        label: 'Status',
                        render: t => (
                          <div className="flex items-center gap-1.5">
                            <StatusBadge {...STATUS_BADGE[t.status]} />
                            {t.version > 0 ? <VersionPill version={t.version} /> : null}
                          </div>
                        ),
                      },
                      {
                        key: 'due',
                        label: 'Target',
                        align: 'right',
                        render: t => <TargetDateText date={t.dueDate} done={isClosed(t)} emptyLabel="No target" />,
                      },
                    ]}
                  />
                </div>
              ))}
              <pagination.PaginationFooter itemLabel="items" />
            </div>
          )}
        </div>
      </TabPanelFade>

      {adding && metaSource && optionsQ.data ? (
        <AddTaskModal
          projectId={projectId}
          stage={activeStage}
          kinds={metaSource.kinds.filter(k => k.stage === activeStage)}
          options={optionsQ.data}
          onClose={() => setAdding(false)}
          busy={busy}
          run={run}
        />
      ) : null}

      {openId ? (
        <TaskDrawer
          key={openId}
          projectId={projectId}
          taskId={openId}
          options={optionsQ.data}
          onClose={() => setOpenId(null)}
        />
      ) : null}
    </div>
  )
}

function QuickAssignPopover({
  task,
  options,
  onAssign,
}: {
  task: PostTask
  options: PipelineOptions
  onAssign: (target: { assigneeId?: string | null; vendorId?: string | null; label: string }) => void
}) {
  const [open, setOpen] = useState(false)
  const { reducedMotion } = useTheme()
  return (
    <ButtonPopover
      open={open}
      onOpenChange={setOpen}
      trigger={
        <AppTooltip content="Click to quick-assign owner">
          <button
            type="button"
            onClick={() => setOpen(v => !v)}
            className={cn(
              'inline-flex cursor-pointer items-center gap-1 rounded-md border border-dashed border-[color:var(--app-border-strong)] bg-[color:var(--app-surface-muted)]/60 px-2 py-0.5 text-[11px] font-medium text-[color:var(--app-muted)] transition-colors duration-150 hover:border-[color:var(--app-accent-border)] hover:bg-[color:var(--app-accent-soft)] hover:text-[color:var(--app-accent-soft-text)]',
              !reducedMotion && 'active:scale-[0.98]',
            )}
          >
            <UserPlus className="h-3 w-3" aria-hidden="true" />
            <span>Unassigned</span>
          </button>
        </AppTooltip>
      }
      className="max-h-72 w-60 overflow-y-auto settings-scrollbar"
    >
      <div className="px-2 py-1 text-[10.5px] font-semibold uppercase tracking-[0.14em] text-[color:var(--app-muted)]">
        Assign {task.code}
      </div>
      {options.people.map(person => (
        <button
          key={person.id}
          type="button"
          onClick={() => {
            setOpen(false)
            onAssign({ assigneeId: person.id, vendorId: null, label: person.name })
          }}
          className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-[12.5px] text-[color:var(--app-text)] transition-colors hover:bg-[color:var(--app-surface-hover)]"
        >
          <span className="truncate font-medium">{person.name}</span>
          <span className="truncate text-[11px] text-[color:var(--app-muted)]">{person.title}</span>
        </button>
      ))}
      {options.vendors.length > 0 ? (
        <>
          <div className="my-1 border-t border-[color:var(--app-hairline)]" />
          <div className="px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-[color:var(--app-muted)]">
            Vendors
          </div>
          {options.vendors.map(vendor => (
            <button
              key={vendor.id}
              type="button"
              onClick={() => {
                setOpen(false)
                onAssign({ assigneeId: null, vendorId: vendor.id, label: vendor.name })
              }}
              className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-[12.5px] text-[color:var(--app-text)] transition-colors hover:bg-[color:var(--app-surface-hover)]"
            >
              <span className="truncate font-medium">{vendor.name}</span>
              <span className="text-[11px] text-[color:var(--app-muted)]">Vendor</span>
            </button>
          ))}
        </>
      ) : null}
    </ButtonPopover>
  )
}

function PipelineKanbanBoard({
  tasks,
  options,
  onOpen,
  onQuickAssign,
}: {
  tasks: PostTask[]
  options?: PipelineOptions
  onOpen: (id: string) => void
  onQuickAssign: (task: PostTask, target: { assigneeId?: string | null; vendorId?: string | null; label: string }) => void
}) {
  const columns: Array<{ id: string; title: string; statuses: TaskStatus[] }> = [
    { id: 'active', title: 'To Do & Active', statuses: ['not_started', 'in_progress', 'on_hold'] },
    { id: 'review', title: 'In Review', statuses: ['in_review'] },
    { id: 'changes', title: 'Changes Requested', statuses: ['changes_requested'] },
    { id: 'approved', title: 'Approved', statuses: ['approved'] },
    ...(tasks.some(t => t.status === 'omitted') ? [{ id: 'omitted', title: 'Omitted', statuses: ['omitted' as const] }] : []),
  ]

  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
      {columns.map((col, idx) => {
        const items = tasks.filter(t => col.statuses.includes(t.status))
        return (
          <div key={col.id} className="relative space-y-2.5 px-1">
            {idx < columns.length - 1 ? (
              <TaperedDivider orientation="vertical" className="pointer-events-none absolute inset-y-0 -right-2 hidden lg:block" />
            ) : null}
            <div className="flex items-center justify-between px-1">
              <h3 className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[color:var(--app-muted)]">
                {col.title}
              </h3>
              <span className="rounded-full bg-[color:var(--app-surface-muted)] px-2 py-0.5 text-[11px] font-semibold tabular-nums text-[color:var(--app-text-secondary)]">
                {items.length}
              </span>
            </div>
            <TaperedDivider />
            <div className="divide-y divide-[color:var(--app-hairline)]">
              {items.map(t => (
                <div
                  key={t.id}
                  {...rowOpens(() => onOpen(t.id))}
                  className="cursor-pointer space-y-2 rounded-lg px-2 py-3 transition-colors duration-150 hover:bg-[color:var(--app-surface-hover)]/75"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <ItemCodeBadge code={t.code} />
                      {t.ingestWarning ? (
                        <AppTooltip content={t.ingestWarningReason ?? 'Proxy pending'}>
                          <span className="h-2 w-2 rounded-full bg-amber-500" />
                        </AppTooltip>
                      ) : null}
                    </div>
                    {t.version > 0 ? <VersionPill version={t.version} /> : null}
                  </div>
                  <p className="line-clamp-2 text-[13px] font-medium text-[color:var(--app-text)]">
                    {t.title || t.kindTitle}
                  </p>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-[color:var(--app-muted)]">
                    {t.assigneeName || t.vendorName ? (
                      <span className="truncate">{t.assigneeName ?? t.vendorName}</span>
                    ) : t.canManage && options ? (
                      <div onClick={e => e.stopPropagation()}>
                        <QuickAssignPopover task={t} options={options} onAssign={target => void onQuickAssign(t, target)} />
                      </div>
                    ) : (
                      <QuietChip label="Unassigned" />
                    )}
                    <TargetDateText date={t.dueDate} done={isClosed(t)} emptyLabel="No target" />
                  </div>
                </div>
              ))}
              {items.length === 0 ? (
                <p className="px-2 py-6 text-center text-[12px] text-[color:var(--app-muted)]">Empty</p>
              ) : null}
            </div>
          </div>
        )
      })}
    </div>
  )
}

function AddTaskModal({
  projectId,
  kinds,
  options,
  onClose,
  busy,
  run,
}: {
  projectId: string
  stage: PostStage
  kinds: Array<{ key: string; title: string; stage: PostStage }>
  options: PipelineOptions
  onClose: () => void
  busy: boolean
  run: (action: () => Promise<unknown>, success?: string, onDone?: () => void) => void
}) {
  const [kind, setKind] = useState(kinds[0]?.key ?? '')
  const [codesText, setCodesText] = useState('')
  const [title, setTitle] = useState('')
  const [brief, setBrief] = useState('')
  const [unitId, setUnitId] = useState('')
  const [sceneId, setSceneId] = useState<string | null>(null)
  const [dueDate, setDueDate] = useState('')
  const [owner, setOwner] = useState('')

  const [ownerType, ownerId] = owner.split(':')
  return (
    <FormModal
      title="Add Work Item"
      subtitle="Enter one code, or separate several with commas or new lines."
      submitLabel="Add"
      busy={busy}
      onClose={onClose}
      onSubmit={() => {
        const codes = parseCodes(codesText)
        if (codes.length === 0) return showError('Enter at least one code.')
        run(
          () => postPipelineService.add(projectId, {
            kind,
            codes,
            title,
            brief,
            unitId: unitId || null,
            sceneId,
            sceneIds: sceneId ? [sceneId] : [],
            dueDate: dueDate || null,
            assigneeId: ownerType === 'member' ? ownerId : null,
            vendorId: ownerType === 'vendor' ? ownerId : null,
          }),
          `${codes.length} work ${codes.length === 1 ? 'item' : 'items'} added.`,
          onClose,
        )
      }}
    >
      <FormField label="Kind" required>
        <AppSelect ariaLabel="Kind" value={kind} options={kinds.map(k => ({ value: k.key, label: k.title }))} onChange={setKind} />
      </FormField>
      <FormField label="Unit" hint="Optional">
        <AppSelect ariaLabel="Unit" value={unitId} options={[{ value: '', label: 'Unassigned' }, ...options.units.map(u => ({ value: u.id, label: u.label }))]} onChange={setUnitId} />
      </FormField>
      <FormField label="Codes" required className="sm:col-span-2">
        <input aria-label="Codes" required placeholder="VFX-010, VFX-011" className={`${FORM_INPUT_CLASS} font-mono`} value={codesText} onChange={e => setCodesText(e.target.value)} />
      </FormField>
      <FormField label="Title" hint="Optional">
        <input aria-label="Title" maxLength={200} className={FORM_INPUT_CLASS} value={title} onChange={e => setTitle(e.target.value)} />
      </FormField>
      <FormField label="Target date" hint="Optional">
        <input aria-label="Target date" type="date" className={FORM_INPUT_CLASS} value={dueDate} onChange={e => setDueDate(e.target.value)} />
      </FormField>
      <FormField label="Linked script scene" hint="Optional" className="sm:col-span-2">
        <SceneSelect projectId={projectId} value={sceneId} onChange={sel => setSceneId(sel.sceneId)} allowManualText={false} />
      </FormField>
      <FormField label="Assign to" hint="Optional" className="sm:col-span-2">
        <AppSelect
          ariaLabel="Assign to"
          value={owner}
          options={[
            { value: '', label: 'Unassigned' },
            ...options.people.map(p => ({ value: `member:${p.id}`, label: p.name, description: p.title })),
            ...options.vendors.map(v => ({ value: `vendor:${v.id}`, label: v.name, description: 'Vendor' })),
          ]}
          onChange={setOwner}
        />
      </FormField>
      <FormField label="Brief" hint="Optional" className="sm:col-span-2">
        <textarea aria-label="Brief" maxLength={4000} className={FORM_TEXTAREA_CLASS} value={brief} onChange={e => setBrief(e.target.value)} />
      </FormField>
    </FormModal>
  )
}

function TaskDrawer({
  projectId,
  taskId,
  options,
  onClose,
}: {
  projectId: string
  taskId: string
  options?: PipelineOptions
  onClose: () => void
}) {
  const { run, busy } = usePostAction(projectId)
  const detailQ = useQuery({ queryKey: ['post', projectId, 'task', taskId], queryFn: () => postPipelineService.detail(projectId, taskId) })
  const [action, setAction] = useState<'version' | 'status' | 'edit' | 'reshoot' | 'promote' | null>(null)
  const [noteBody, setNoteBody] = useState('')
  const [shareNote, setShareNote] = useState(false)
  const [reshootNote, setReshootNote] = useState('')

  if (!detailQ.data) return <WaitingDrawer title="Work Item" query={detailQ} onClose={onClose} />

  const { task, sceneContext, events, canComment, canShare } = detailQ.data
  const actions: Array<[NonNullable<typeof action>, string]> = [
    ...(task.canWork && !isClosed(task) ? [['version', 'Submit version'] as [NonNullable<typeof action>, string]] : []),
    ...(task.nextStatuses.length > 0 ? [['status', 'Change status'] as [NonNullable<typeof action>, string]] : []),
    ...(task.canPromoteToDelivery ? [['promote', 'Send to Delivery'] as [NonNullable<typeof action>, string]] : []),
    ...(task.canFlagReshoot ? [['reshoot', 'Flag reshoot'] as [NonNullable<typeof action>, string]] : []),
    ...(task.canManage && options ? [['edit', 'Edit details'] as [NonNullable<typeof action>, string]] : []),
  ]

  return (
    <AppDrawer
      open
      onClose={onClose}
      kicker={task.kindTitle}
      title={`${task.code}${task.title ? ` · ${task.title}` : ''}`}
      subtitle={task.unitLabel ?? 'Unassigned to unit'}
      headerMeta={
        <>
          <StatusBadge {...STATUS_BADGE[task.status]} />
          <VersionPill version={task.version} />
          {task.ingestWarning ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/12 px-2.5 py-0.5 text-[11px] font-medium text-amber-800 dark:text-amber-200">
              <AlertTriangle className="h-3 w-3" aria-hidden="true" />
              {task.ingestWarningReason ?? 'Proxy pending'}
            </span>
          ) : null}
        </>
      }
      footer={actions.length > 0 && !action ? (
        <div className="flex w-full flex-wrap items-center justify-end gap-2">
          {task.nextStatuses.length > 0 ? (
            <button
              type="button"
              className={SMALL_BUTTON}
              onClick={() => setAction('status')}
            >
              Change status
            </button>
          ) : null}
          {task.canPromoteToDelivery ? (
            <button type="button" className={SMALL_BUTTON} onClick={() => setAction('promote')}>
              Send to Delivery
            </button>
          ) : null}
          {task.canWork && !isClosed(task) ? (
            <button type="button" className={FORM_BTN_PRIMARY} onClick={() => setAction('version')}>
              Submit version
            </button>
          ) : null}
        </div>
      ) : undefined}
    >
      <div className="space-y-6">

        {/* Scene Continuity Context */}
        {sceneContext ? (
          <div className="space-y-2 border-l-2 border-[color:var(--app-accent)] pl-3">
            <div className="flex flex-wrap items-center gap-2">
              <ItemCodeBadge code={`SC ${sceneContext.sceneNumber}`} />
              <span className="text-[12.5px] font-medium text-[color:var(--app-text)]">{sceneContext.slugline}</span>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-[11.5px] text-[color:var(--app-muted)]">
              <span className="inline-flex items-center gap-1"><MapPin className="h-3 w-3" />{sceneContext.locationsCount} Locations</span>
              <span>·</span>
              <span className="inline-flex items-center gap-1"><Shirt className="h-3 w-3" />{sceneContext.wardrobeCount} Wardrobe</span>
            </div>
          </div>
        ) : null}

        <Facts
          facts={[
            ...(task.sceneNumber ? [['Scene', `${task.sceneNumber}${task.sceneGone ? ' (not in the current script)' : task.scene ? `, ${task.scene.slugline}${task.scene.omitted ? ' (omitted in the script)' : ''}` : ''}`] as [string, string]] : []),
            ['Assigned to', task.assigneeName || task.vendorName || <QuietChip label="Unassigned" />],
            ['Target date', <TargetDateText date={task.dueDate} done={isClosed(task)} />],
          ]}
        />

        {task.brief ? (
          <section className="space-y-1">
            <SectionLabel>Brief</SectionLabel>
            <p className="whitespace-pre-wrap text-[13px] text-[color:var(--app-text-secondary)]">{task.brief}</p>
          </section>
        ) : null}

        {actions.length > 0 ? (
          <div className="space-y-3 border-t border-[color:var(--app-hairline)] pt-4">
            <ActionButtons actions={actions} active={action} onPick={setAction} />

            {action === 'version' ? (
              <VersionForm
                submitLabel="Submit for review"
                busy={busy}
                onSubmit={ver => run(() => postPipelineService.submitVersion(projectId, task.id, ver), `${task.code} v${task.version + 1} submitted.`, () => setAction(null))}
              />
            ) : null}

            {action === 'status' ? <StatusForm projectId={projectId} task={task} vendorSees={canShare} busy={busy} run={run} onDone={() => setAction(null)} /> : null}

            {action === 'promote' ? (
              <div className="space-y-2.5 pt-1">
                <p className="text-[12.5px] text-[color:var(--app-text-secondary)]">
                  Promote approved version v{task.version} directly into Delivery & QC.
                </p>
                <button
                  type="button"
                  className={FORM_BTN_PRIMARY}
                  disabled={busy}
                  onClick={() => run(() => postPipelineService.promoteToDelivery(projectId, task.id), `${task.code} sent to Delivery & QC.`, () => setAction(null))}
                >
                  <PackageCheck className="h-4 w-4" aria-hidden="true" />
                  Confirm promotion
                </button>
              </div>
            ) : null}

            {action === 'reshoot' ? (
              <form
                className="space-y-3 pt-1"
                onSubmit={e => {
                  e.preventDefault()
                  run(() => postPipelineService.flagReshoot(projectId, task.id, reshootNote), 'Scene flagged for reshoot in Direction & Screenplay.', () => {
                    setReshootNote('')
                    setAction(null)
                  })
                }}
              >
                <FormField label="Reshoot note" hint="Visible in Direction & Screenplay and Locations">
                  <textarea aria-label="Reshoot note" className={FORM_TEXTAREA_CLASS} value={reshootNote} onChange={e => setReshootNote(e.target.value)} />
                </FormField>
                <button type="submit" className={FORM_BTN_PRIMARY} disabled={busy}>
                  <RotateCcw className="h-4 w-4" aria-hidden="true" />
                  Flag Scene for Reshoot
                </button>
              </form>
            ) : null}

            {action === 'edit' && options ? (
              <EditTaskInline
                projectId={projectId}
                task={task}
                options={options}
                busy={busy}
                run={run}
                onDone={() => setAction(null)}
              />
            ) : null}
          </div>
        ) : null}

        {canComment ? (
          <form
            className="space-y-2 border-t border-[color:var(--app-hairline)] pt-4"
            onSubmit={e => {
              e.preventDefault()
              if (!noteBody.trim()) return
              run(() => postPipelineService.addNote(projectId, task.id, noteBody.trim(), shareNote), 'Note added.', () => setNoteBody(''))
            }}
          >
            <SectionLabel>Add note</SectionLabel>
            <textarea aria-label="Add note" maxLength={4000} placeholder="Write direction or QC note..." className={FORM_TEXTAREA_CLASS} value={noteBody} onChange={e => setNoteBody(e.target.value)} />
            <div className="flex flex-wrap items-center justify-between gap-2">
              {canShare ? (
                <label className="inline-flex cursor-pointer items-center gap-2 text-[12px] text-[color:var(--app-muted)]">
                  <input type="checkbox" checked={shareNote} onChange={e => setShareNote(e.target.checked)} />
                  Share with vendor
                </label>
              ) : <span />}
              <button type="submit" className={SMALL_BUTTON} disabled={busy || !noteBody.trim()}>Post note</button>
            </div>
          </form>
        ) : null}

        <section className="space-y-2 border-t border-[color:var(--app-hairline)] pt-4">
          <SectionLabel>Activity</SectionLabel>
          <ol>
            {events.map(ev => (
              <LogLine
                key={ev.id}
                tone={ev.to === 'approved' ? 'emerald' : ev.to === 'changes_requested' ? 'rose' : ev.kind === 'version' ? 'accent' : 'default'}
                title={<span>{ev.kind === 'version' ? `Version v${ev.version}` : ev.kind === 'status' ? `${ev.from} -> ${ev.to}` : 'Note'}{ev.internal ? ' (Internal)' : ''}</span>}
                note={<>{ev.author.name} · <RelativeTimestamp value={ev.createdAt} /></>}
              >
                <FileLocation link={ev.link} checksum={ev.checksum} />
                {ev.body ? <p className="whitespace-pre-wrap text-[12.5px] text-[color:var(--app-text-secondary)]">{ev.body}</p> : null}
              </LogLine>
            ))}
          </ol>
        </section>
      </div>
    </AppDrawer>
  )
}

function StatusForm({ projectId, task, vendorSees, busy, run, onDone }: {
  projectId: string
  task: PostTask
  vendorSees: boolean
  busy: boolean
  run: (action: () => Promise<unknown>, success?: string, onDone?: () => void) => void
  onDone: () => void
}) {
  // What was on screen when the form opened: nobody decides on a version that came in since.
  const [seen] = useState(task)
  const [status, setStatus] = useState(seen.nextStatuses[0])
  const [note, setNote] = useState('')
  if (!busy && (seen.status !== task.status || seen.version !== task.version)) return <ChangedMeanwhile onDone={onDone} />
  const required = status === 'changes_requested'
  const label = required ? 'What needs to change?' : 'Note'
  return (
    <form className="space-y-3 pt-1" onSubmit={e => { e.preventDefault(); run(() => postPipelineService.setStatus(projectId, seen, status, note), 'Status updated.', onDone) }}>
      <FormField label="Next status">
        <AppSelect ariaLabel="Next status" value={status} options={seen.nextStatuses.map(s => ({ value: s, label: STATUS_BADGE[s].label }))} onChange={s => setStatus(s as TaskStatus)} />
      </FormField>
      <FormField label={label} required={required} hint={vendorSees ? 'The vendor sees this' : required ? undefined : 'Optional'}>
        <textarea aria-label={label} required={required} maxLength={4000} className={FORM_TEXTAREA_CLASS} value={note} onChange={e => setNote(e.target.value)} />
      </FormField>
      <button type="submit" className={FORM_BTN_PRIMARY} disabled={busy}>{busy ? 'Updating...' : 'Update status'}</button>
    </form>
  )
}

function EditTaskInline({
  projectId,
  task,
  options,
  busy,
  run,
  onDone,
}: {
  projectId: string
  task: PostTask
  options: PipelineOptions
  busy: boolean
  run: (action: () => Promise<unknown>, success?: string, onDone?: () => void) => void
  onDone: () => void
}) {
  const [original] = useState<Partial<TaskFields & { code: string }>>({
    code: task.code,
    title: task.title,
    brief: task.brief,
    unitId: task.unitId,
    sceneId: task.sceneId ?? null,
    dueDate: task.dueDate,
    assigneeId: task.assigneeId ?? null,
    vendorId: task.vendorId ?? null,
  })
  const [form, setForm] = useState(original)
  const ownerOf = (fields: typeof form) => (fields.assigneeId ? `member:${fields.assigneeId}` : fields.vendorId ? `vendor:${fields.vendorId}` : '')
  const owners = [
    { value: '', label: 'Unassigned' },
    ...options.people.map(p => ({ value: `member:${p.id}`, label: p.name, description: p.title })),
    ...options.vendors.map(v => ({ value: `vendor:${v.id}`, label: v.name, description: 'Vendor' })),
  ]
  // Someone who left, or whom this person may not assign, stays as they are.
  if (!owners.some(owner => owner.value === ownerOf(original))) owners.push({ value: ownerOf(original), label: task.assigneeName ?? task.vendorName ?? 'Current holder' })

  return (
    <form
      className="grid gap-3 pt-1"
      onSubmit={e => {
        e.preventDefault()
        run(() => postPipelineService.update(projectId, task.id, changedFields(original, form)), `${task.code} saved.`, onDone)
      }}
    >
      <FormField label="Code" required><input aria-label="Code" required maxLength={60} className={`${FORM_INPUT_CLASS} font-mono`} value={form.code ?? ''} onChange={e => setForm({ ...form, code: e.target.value })} /></FormField>
      <FormField label="Title"><input aria-label="Title" maxLength={200} className={FORM_INPUT_CLASS} value={form.title ?? ''} onChange={e => setForm({ ...form, title: e.target.value })} /></FormField>
      <FormField label="Unit">
        <AppSelect ariaLabel="Unit" value={form.unitId ?? ''} options={[{ value: '', label: 'Unassigned' }, ...options.units.map(u => ({ value: u.id, label: u.label }))]} onChange={v => setForm({ ...form, unitId: v || null })} />
      </FormField>
      <FormField label="Linked scene">
        <SceneSelect projectId={projectId} value={form.sceneId ?? null} onChange={sel => setForm({ ...form, sceneId: sel.sceneId })} allowManualText={false} />
      </FormField>
      <FormField label="Assign to">
        <AppSelect
          ariaLabel="Assign to"
          value={ownerOf(form)}
          options={owners}
          onChange={v => {
            const [type, id] = v.split(':')
            setForm({ ...form, assigneeId: type === 'member' ? id : null, vendorId: type === 'vendor' ? id : null })
          }}
        />
      </FormField>
      <FormField label="Brief"><textarea aria-label="Brief" maxLength={4000} className={FORM_TEXTAREA_CLASS} value={form.brief ?? ''} onChange={e => setForm({ ...form, brief: e.target.value })} /></FormField>
      <FormField label="Target date"><input aria-label="Target date" type="date" className={FORM_INPUT_CLASS} value={form.dueDate ?? ''} onChange={e => setForm({ ...form, dueDate: e.target.value || null })} /></FormField>
      <div className="flex gap-2">
        <button type="submit" className={FORM_BTN_PRIMARY} disabled={busy}>Save</button>
        <button type="button" className={FORM_BTN_SECONDARY} onClick={onDone}>Cancel</button>
      </div>
    </form>
  )
}
