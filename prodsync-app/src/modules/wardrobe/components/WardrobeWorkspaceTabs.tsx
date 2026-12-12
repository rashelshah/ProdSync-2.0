import { useMemo, useState } from 'react'
import {
  Camera,
  Check,
  Gem,
  History,
  Image as ImageIcon,
  Loader2,
  Lock,
  Plus,
  RefreshCw,
  Search,
  Shirt,
  Trash2,
  X,
} from 'lucide-react'
import {
  BoundedCanvasRegion,
  CANVAS_ROW,
  CANVAS_TH,
  CANVAS_THEAD_ROW,
} from '@/components/shared/DepartmentCanvas'
import { ImageLightboxModal, type LightboxItem } from '@/components/shared/ImageLightboxModal'
import { StatusBadge } from '@/components/shared/StatusBadge'
import { TaperedDivider } from '@/components/shared/TaperedDivider'
import type {
  WardrobeAccessoryItem,
  WardrobeAccessoryStatus,
  WardrobeAlert,
  WardrobeContinuityLog,
  WardrobeInventoryItem,
  WardrobeInventoryStatus,
  WardrobeLaundryBatch,
  WardrobeLaundryStatus,
} from '@/modules/wardrobe/types'
import { cn, formatDate, formatTime, timeAgo } from '@/utils'

export type WardrobeTabId = 'continuity' | 'inventory' | 'laundry' | 'accessories' | 'alerts'

export interface WardrobeActivityItem {
  id: string
  title: string
  subtitle: string
  timestamp: string
}

function inventoryBadge(status: WardrobeInventoryStatus) {
  if (status === 'on_set') return <StatusBadge variant="active" label="In Use" />
  if (status === 'in_laundry') return <StatusBadge variant="pending" label="In Laundry" />
  if (status === 'missing') return <StatusBadge variant="flagged" label="Missing" />
  return <StatusBadge variant="completed" label="Ready" />
}

function laundryBadge(status: WardrobeLaundryStatus) {
  if (status === 'returned') return <StatusBadge variant="completed" label="Returned" />
  if (status === 'delayed') return <StatusBadge variant="flagged" label="Delayed" />
  if (status === 'in_cleaning') return <StatusBadge variant="warning" label="In Cleaning" />
  return <StatusBadge variant="pending" label="Out / Sent" />
}

function accessoryBadge(status: WardrobeAccessoryStatus) {
  if (status === 'in_safe') return <StatusBadge variant="completed" label="In Safe" />
  if (status === 'missing') return <StatusBadge variant="flagged" label="Missing" />
  if (status === 'on_set') return <StatusBadge variant="active" label="Checked Out" />
  return <StatusBadge variant="pending" label="In Use" />
}

function ToolbarSearch({
  value,
  onChange,
  placeholder,
  className,
}: {
  value: string
  onChange: (next: string) => void
  placeholder: string
  className?: string
}) {
  return (
    <div className={cn('relative w-full sm:w-56', className)}>
      <Search
        className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400 dark:text-neutral-500"
        strokeWidth={1.75}
        aria-hidden="true"
      />
      <input
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && value) {
            e.preventDefault()
            onChange('')
          }
        }}
        placeholder={placeholder}
        className="h-9 w-full rounded-lg border border-zinc-200 bg-white pl-8 pr-8 text-[13px] text-zinc-900 placeholder:text-zinc-400 focus:border-orange-500 focus:outline-none dark:border-white/[0.09] dark:bg-white/[0.03] dark:text-neutral-100 dark:placeholder:text-neutral-500"
      />
      {value ? (
        <button
          type="button"
          onClick={() => onChange('')}
          aria-label="Clear search"
          className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-zinc-400 transition-colors hover:text-zinc-700 dark:text-neutral-500 dark:hover:text-neutral-200"
        >
          <X className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
        </button>
      ) : null}
    </div>
  )
}

function EmptyCanvasState({
  icon: Icon,
  title,
  description,
  actionLabel,
  onAction,
}: {
  icon: typeof Camera
  title: string
  description: string
  actionLabel?: string
  onAction?: () => void
}) {
  return (
    <div className="flex flex-col items-center justify-center px-4 py-14 text-center">
      <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-zinc-100 text-zinc-500 dark:bg-white/[0.04] dark:text-neutral-400">
        <Icon className="h-5 w-5" strokeWidth={1.6} aria-hidden="true" />
      </div>
      <p className="mt-3 text-[14px] font-medium text-zinc-900 dark:text-neutral-100">{title}</p>
      <p className="mt-1 max-w-md text-[12.5px] text-zinc-500 dark:text-neutral-400">{description}</p>
      {actionLabel && onAction ? (
        <button
          type="button"
          onClick={onAction}
          className="mt-4 inline-flex h-8 items-center gap-1.5 rounded-lg border border-zinc-200 px-3 text-[12.5px] font-medium text-zinc-700 transition-colors hover:bg-zinc-100 dark:border-white/[0.1] dark:text-neutral-200 dark:hover:bg-white/[0.05]"
        >
          <Plus className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
          {actionLabel}
        </button>
      ) : null}
    </div>
  )
}

export function WardrobeContinuityTab({
  logs,
  inventory,
  sceneFilter,
  characterFilter,
  onSceneFilterChange,
  onCharacterFilterChange,
  canManage,
  canDeleteLogs,
  onOpenUploadModal,
  onDeleteLog,
}: {
  logs: WardrobeContinuityLog[]
  inventory: WardrobeInventoryItem[]
  sceneFilter: string
  characterFilter: string
  onSceneFilterChange: (val: string) => void
  onCharacterFilterChange: (val: string) => void
  canManage: boolean
  canDeleteLogs: boolean
  onOpenUploadModal: () => void
  onDeleteLog: (log: WardrobeContinuityLog) => void
}) {
  const [searchQuery, setSearchQuery] = useState('')
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null)

  const costumeByCharacter = useMemo(() => {
    const map = new Map<string, string>()
    for (const item of inventory) {
      if (item.characterName && !map.has(item.characterName.toLowerCase())) {
        map.set(item.characterName.toLowerCase(), item.costumeName)
      }
    }
    return map
  }, [inventory])

  const filteredLogs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    if (!q) return logs
    return logs.filter(
      (log) =>
        log.sceneNumber.toLowerCase().includes(q) ||
        log.characterName.toLowerCase().includes(q) ||
        (log.actorName ?? '').toLowerCase().includes(q) ||
        (log.notes ?? '').toLowerCase().includes(q),
    )
  }, [logs, searchQuery])

  const lightboxItems: LightboxItem[] = useMemo(
    () =>
      filteredLogs.map((log) => {
        const matchedCostume = costumeByCharacter.get(log.characterName.toLowerCase())
        return {
          id: log.id,
          imageUrl: log.imageUrl,
          title: log.characterName,
          subtitle: log.actorName ?? undefined,
          badges: [
            `Scene ${log.sceneNumber}`,
            ...(matchedCostume ? [matchedCostume] : []),
          ],
          notes: log.notes,
          timestamp: `${formatDate(log.createdAt)} · ${formatTime(log.createdAt)}`,
        }
      }),
    [costumeByCharacter, filteredLogs],
  )

  return (
    <div className="space-y-4">
      <ImageLightboxModal
        items={lightboxItems}
        activeIndex={lightboxIndex}
        onClose={() => setLightboxIndex(null)}
        onChangeIndex={setLightboxIndex}
      />

      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-2.5">
          <ToolbarSearch
            value={searchQuery}
            onChange={setSearchQuery}
            placeholder="Search notes, actor, scene..."
          />
          <input
            type="text"
            value={sceneFilter}
            onChange={(e) => onSceneFilterChange(e.target.value)}
            placeholder="Filter by scene"
            className="h-9 w-full rounded-lg border border-zinc-200 bg-white px-3 text-[13px] text-zinc-900 placeholder:text-zinc-400 focus:border-orange-500 focus:outline-none dark:border-white/[0.09] dark:bg-white/[0.03] dark:text-neutral-100 dark:placeholder:text-neutral-500 sm:w-40"
          />
          <input
            type="text"
            value={characterFilter}
            onChange={(e) => onCharacterFilterChange(e.target.value)}
            placeholder="Filter by character"
            className="h-9 w-full rounded-lg border border-zinc-200 bg-white px-3 text-[13px] text-zinc-900 placeholder:text-zinc-400 focus:border-orange-500 focus:outline-none dark:border-white/[0.09] dark:bg-white/[0.03] dark:text-neutral-100 dark:placeholder:text-neutral-500 sm:w-44"
          />
        </div>

        {canManage ? (
          <button
            type="button"
            onClick={onOpenUploadModal}
            className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-orange-500 px-3.5 text-[13px] font-medium text-black transition-colors hover:bg-orange-400"
          >
            <Plus className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />
            Upload Continuity
          </button>
        ) : null}
      </div>

      {logs.length === 0 ? (
        <EmptyCanvasState
          icon={Camera}
          title="No continuity logs yet"
          description="Upload scene stills to keep wardrobe, hair, and makeup continuity synced across shoot days."
          actionLabel={canManage ? 'Upload Continuity' : undefined}
          onAction={canManage ? onOpenUploadModal : undefined}
        />
      ) : filteredLogs.length === 0 ? (
        <div className="py-12 text-center">
          <p className="text-[13.5px] font-medium text-zinc-700 dark:text-neutral-200">
            No continuity photos match your search.
          </p>
          <button
            type="button"
            onClick={() => {
              setSearchQuery('')
              onSceneFilterChange('')
              onCharacterFilterChange('')
            }}
            className="mt-2.5 text-[12.5px] font-medium text-orange-500 hover:text-orange-400"
          >
            Clear filters
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {filteredLogs.map((log, index) => {
            const matchedCostume = costumeByCharacter.get(log.characterName.toLowerCase())
            return (
              <div
                key={log.id}
                className="group relative overflow-hidden rounded-xl border border-zinc-200/80 bg-zinc-100 dark:border-white/[0.08] dark:bg-zinc-900"
              >
                <button
                  type="button"
                  onClick={() => setLightboxIndex(index)}
                  className="block w-full text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
                >
                  <div className="relative aspect-[4/5] w-full overflow-hidden bg-zinc-200 dark:bg-zinc-950">
                    {log.imageUrl ? (
                      <img
                        src={log.imageUrl}
                        alt={`${log.characterName} continuity reference`}
                        className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                      />
                    ) : (
                      <div className="flex h-full items-center justify-center text-zinc-400 dark:text-neutral-600">
                        <ImageIcon className="h-10 w-10" strokeWidth={1.5} aria-hidden="true" />
                      </div>
                    )}

                    <div className="pointer-events-none absolute inset-x-0 top-0 flex items-center justify-between gap-2 p-2.5">
                      <span className="rounded-md bg-black/70 px-2 py-0.5 text-[11px] font-medium text-white backdrop-blur-sm">
                        Scene {log.sceneNumber}
                      </span>
                    </div>

                    <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 via-black/55 to-transparent p-3.5 text-white transition-opacity duration-200 sm:opacity-90 sm:group-hover:opacity-100">
                      <p className="truncate text-[13.5px] font-semibold text-white">
                        {log.characterName}
                      </p>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11.5px] text-neutral-300">
                        {matchedCostume ? (
                          <span className="rounded bg-white/15 px-1.5 py-0.5 text-[10.5px] text-white">
                            {matchedCostume}
                          </span>
                        ) : null}
                        {log.actorName ? <span className="truncate">{log.actorName}</span> : null}
                      </div>
                      <p className="mt-1.5 text-[11px] tabular-nums text-neutral-400">
                        {formatDate(log.createdAt)} · {formatTime(log.createdAt)}
                      </p>
                    </div>
                  </div>
                </button>

                {canDeleteLogs ? (
                  <button
                    type="button"
                    onClick={() => onDeleteLog(log)}
                    aria-label={`Remove continuity log for ${log.characterName}`}
                    className="absolute right-2.5 top-2.5 z-10 inline-flex h-7 w-7 items-center justify-center rounded-md bg-black/65 text-neutral-200 backdrop-blur-sm transition-colors hover:bg-red-500 hover:text-white"
                  >
                    <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                  </button>
                ) : null}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

export function WardrobeInventoryTab({
  inventory,
  canManage,
  onAddCostume,
  onEditItem,
}: {
  inventory: WardrobeInventoryItem[]
  canManage: boolean
  onAddCostume: () => void
  onEditItem: (item: WardrobeInventoryItem) => void
}) {
  const [searchQuery, setSearchQuery] = useState('')
  const [filter, setFilter] = useState<'all' | 'on_set' | 'in_storage' | 'in_laundry' | 'missing_scene'>('all')

  const sceneAssignedCount = useMemo(
    () => inventory.filter((item) => Boolean(item.lastUsedScene?.trim())).length,
    [inventory],
  )

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    return inventory.filter((item) => {
      if (filter === 'on_set' && item.status !== 'on_set') return false
      if (filter === 'in_storage' && item.status !== 'in_storage') return false
      if (filter === 'in_laundry' && item.status !== 'in_laundry') return false
      if (filter === 'missing_scene' && Boolean(item.lastUsedScene?.trim())) return false

      if (!q) return true
      return (
        item.costumeName.toLowerCase().includes(q) ||
        (item.characterName ?? '').toLowerCase().includes(q) ||
        (item.actorName ?? '').toLowerCase().includes(q) ||
        (item.lastUsedScene ?? '').toLowerCase().includes(q) ||
        (item.assetCode ?? '').toLowerCase().includes(q)
      )
    })
  }, [filter, inventory, searchQuery])

  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-2.5">
          <ToolbarSearch
            value={searchQuery}
            onChange={setSearchQuery}
            placeholder="Search costume, character, scene..."
          />
          <div className="flex flex-wrap items-center gap-1 rounded-lg border border-zinc-200 p-0.5 dark:border-white/[0.08] dark:bg-white/[0.02]">
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'on_set', label: 'In Use' },
                { id: 'in_storage', label: 'Ready' },
                { id: 'in_laundry', label: 'In Laundry' },
                { id: 'missing_scene', label: 'Missing Scene' },
              ] as const
            ).map((pill) => (
              <button
                key={pill.id}
                type="button"
                onClick={() => setFilter(pill.id)}
                className={cn(
                  'h-7 rounded-md px-2.5 text-[12px] font-medium transition-colors',
                  filter === pill.id
                    ? 'bg-orange-500 text-black'
                    : 'text-zinc-500 hover:text-zinc-900 dark:text-neutral-400 dark:hover:text-neutral-100',
                )}
              >
                {pill.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <span className="text-[12px] tabular-nums text-zinc-500 dark:text-neutral-400">
            Scene readiness:{' '}
            <strong className="font-medium text-zinc-800 dark:text-neutral-200">
              {sceneAssignedCount}/{inventory.length}
            </strong>{' '}
            assigned
          </span>
          {canManage ? (
            <button
              type="button"
              onClick={onAddCostume}
              className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-zinc-200 px-3 text-[13px] font-medium text-zinc-700 transition-colors hover:bg-zinc-100 dark:border-white/[0.1] dark:text-neutral-200 dark:hover:bg-white/[0.05]"
            >
              <Plus className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
              Add Costume
            </button>
          ) : null}
        </div>
      </div>

      {inventory.length === 0 ? (
        <EmptyCanvasState
          icon={Shirt}
          title="No costumes tracked yet"
          description="Add a last used scene to wardrobe inventory to track scene readiness across shoot days."
          actionLabel={canManage ? 'Add Costume' : undefined}
          onAction={canManage ? onAddCostume : undefined}
        />
      ) : filteredItems.length === 0 ? (
        <div className="py-12 text-center">
          <p className="text-[13.5px] font-medium text-zinc-700 dark:text-neutral-200">
            No costumes match your filter.
          </p>
          <button
            type="button"
            onClick={() => {
              setSearchQuery('')
              setFilter('all')
            }}
            className="mt-2.5 text-[12.5px] font-medium text-orange-500 hover:text-orange-400"
          >
            Clear filters
          </button>
        </div>
      ) : (
        <BoundedCanvasRegion>
          <table className="w-full min-w-[740px] border-collapse text-left">
            <thead>
              <tr className={CANVAS_THEAD_ROW}>
                <th className={CANVAS_TH}>Costume &amp; Character</th>
                <th className={CANVAS_TH}>Last Used Scene</th>
                <th className={CANVAS_TH}>Status</th>
                <th className={CANVAS_TH}>Readiness</th>
                <th className={cn(CANVAS_TH, 'text-right')}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {filteredItems.map((item) => {
                const hasScene = Boolean(item.lastUsedScene?.trim())
                const isSceneBlocked = item.status === 'missing' || item.status === 'in_laundry'
                return (
                  <tr key={item.id} className={CANVAS_ROW}>
                    <td className="px-3 py-3.5 align-middle">
                      <p className="text-[13.5px] font-medium text-zinc-900 dark:text-neutral-100">
                        {item.costumeName}
                        {item.assetCode ? (
                          <span className="ml-2 font-mono text-[11px] font-normal text-zinc-500 dark:text-neutral-400">
                            {item.assetCode}
                          </span>
                        ) : null}
                      </p>
                      <p className="mt-0.5 text-[12px] text-zinc-500 dark:text-neutral-400">
                        {item.characterName ?? 'Unassigned character'}
                        {item.actorName ? ` · ${item.actorName}` : ''}
                      </p>
                    </td>
                    <td className="px-3 py-3.5 align-middle text-[13px]">
                      {hasScene ? (
                        <span className="text-zinc-800 dark:text-neutral-200">
                          {item.lastUsedScene}
                        </span>
                      ) : (
                        <span className="text-amber-600 dark:text-amber-400">Scene unassigned</span>
                      )}
                    </td>
                    <td className="px-3 py-3.5 align-middle">{inventoryBadge(item.status)}</td>
                    <td className="px-3 py-3.5 align-middle">
                      <span
                        className={cn(
                          'inline-flex items-center gap-1.5 text-[12.5px] font-medium',
                          item.status === 'missing'
                            ? 'text-red-500 dark:text-red-400'
                            : isSceneBlocked || !hasScene
                              ? 'text-amber-600 dark:text-amber-400'
                              : 'text-emerald-600 dark:text-emerald-400',
                        )}
                      >
                        <span
                          className={cn(
                            'h-1.5 w-1.5 rounded-full',
                            item.status === 'missing'
                              ? 'bg-red-500'
                              : isSceneBlocked || !hasScene
                                ? 'bg-amber-500'
                                : 'bg-emerald-500',
                          )}
                          aria-hidden="true"
                        />
                        {item.status === 'missing'
                          ? 'Needs attention'
                          : item.status === 'in_laundry'
                            ? 'At laundry'
                            : !hasScene
                              ? 'Needs scene check'
                              : 'Shoot-ready'}
                      </span>
                    </td>
                    <td className="px-3 py-3.5 text-right align-middle">
                      {canManage ? (
                        <button
                          type="button"
                          onClick={() => onEditItem(item)}
                          className="inline-flex h-8 items-center rounded-lg border border-zinc-200 px-3 text-[12px] font-medium text-zinc-700 transition-colors hover:bg-zinc-100 dark:border-white/[0.1] dark:text-neutral-200 dark:hover:bg-white/[0.05]"
                        >
                          Update Status
                        </button>
                      ) : (
                        <span className="text-[12px] text-zinc-400 dark:text-neutral-500">—</span>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </BoundedCanvasRegion>
      )}
    </div>
  )
}

export function WardrobeLaundryTab({
  laundry,
  canManage,
  updatingBatchId,
  onNewBatch,
  onEditBatch,
  onMarkReturned,
}: {
  laundry: WardrobeLaundryBatch[]
  canManage: boolean
  updatingBatchId: string | null
  onNewBatch: () => void
  onEditBatch: (batch: WardrobeLaundryBatch) => void
  onMarkReturned: (batch: WardrobeLaundryBatch) => void
}) {
  const [filter, setFilter] = useState<'all' | 'out' | 'delayed' | 'returned'>('all')
  const today = new Date().toISOString().slice(0, 10)

  const filteredBatches = useMemo(() => {
    return laundry.filter((batch) => {
      if (filter === 'out') return batch.status === 'sent' || batch.status === 'in_cleaning'
      if (filter === 'delayed') return batch.status === 'delayed'
      if (filter === 'returned') return batch.status === 'returned'
      return true
    })
  }, [filter, laundry])

  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-1 rounded-lg border border-zinc-200 p-0.5 dark:border-white/[0.08] dark:bg-white/[0.02]">
          {(
            [
              { id: 'all', label: 'All' },
              { id: 'out', label: 'Out' },
              { id: 'delayed', label: 'Delayed' },
              { id: 'returned', label: 'Returned' },
            ] as const
          ).map((pill) => (
            <button
              key={pill.id}
              type="button"
              onClick={() => setFilter(pill.id)}
              className={cn(
                'h-7 rounded-md px-2.5 text-[12px] font-medium transition-colors',
                filter === pill.id
                  ? 'bg-orange-500 text-black'
                  : 'text-zinc-500 hover:text-zinc-900 dark:text-neutral-400 dark:hover:text-neutral-100',
              )}
            >
              {pill.label}
            </button>
          ))}
        </div>

        {canManage ? (
          <button
            type="button"
            onClick={onNewBatch}
            className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-zinc-200 px-3 text-[13px] font-medium text-zinc-700 transition-colors hover:bg-zinc-100 dark:border-white/[0.1] dark:text-neutral-200 dark:hover:bg-white/[0.05]"
          >
            <Plus className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
            New Laundry Batch
          </button>
        ) : null}
      </div>

      {laundry.length === 0 ? (
        <EmptyCanvasState
          icon={RefreshCw}
          title="No laundry batches yet"
          description="Create a batch when costumes are dispatched to monitor turnaround and return risk."
          actionLabel={canManage ? 'New Laundry Batch' : undefined}
          onAction={canManage ? onNewBatch : undefined}
        />
      ) : filteredBatches.length === 0 ? (
        <div className="py-12 text-center">
          <p className="text-[13.5px] font-medium text-zinc-700 dark:text-neutral-200">
            No batches match the selected filter.
          </p>
          <button
            type="button"
            onClick={() => setFilter('all')}
            className="mt-2.5 text-[12.5px] font-medium text-orange-500 hover:text-orange-400"
          >
            Show all batches
          </button>
        </div>
      ) : (
        <BoundedCanvasRegion>
          <table className="w-full min-w-[740px] border-collapse text-left">
            <thead>
              <tr className={CANVAS_THEAD_ROW}>
                <th className={CANVAS_TH}>Batch &amp; Vendor</th>
                <th className={CANVAS_TH}>Items</th>
                <th className={CANVAS_TH}>Sent Date</th>
                <th className={CANVAS_TH}>Expected Return</th>
                <th className={CANVAS_TH}>Status</th>
                <th className={cn(CANVAS_TH, 'text-right')}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {filteredBatches.map((batch) => {
                const isOverdue =
                  batch.status !== 'returned' &&
                  Boolean(batch.expectedReturnDate) &&
                  batch.expectedReturnDate! < today
                const isBusy = updatingBatchId === batch.batchId

                return (
                  <tr key={batch.id} className={CANVAS_ROW}>
                    <td className="px-3 py-3.5 align-middle">
                      <p className="font-mono text-[13px] font-medium text-zinc-900 dark:text-neutral-100">
                        {batch.batchId}
                      </p>
                      <p className="mt-0.5 text-[12px] text-zinc-500 dark:text-neutral-400">
                        {batch.vendorName ?? 'Vendor not specified'}
                      </p>
                    </td>
                    <td className="max-w-xs px-3 py-3.5 align-middle">
                      <p className="truncate text-[13px] text-zinc-700 dark:text-neutral-300" title={batch.items.join(', ')}>
                        {batch.items.join(', ')}
                      </p>
                      <p className="mt-0.5 text-[11.5px] tabular-nums text-zinc-500 dark:text-neutral-400">
                        {batch.items.length} {batch.items.length === 1 ? 'item' : 'items'}
                      </p>
                    </td>
                    <td className="px-3 py-3.5 align-middle text-[12.5px] tabular-nums text-zinc-600 dark:text-neutral-300">
                      {batch.sentDate ? formatDate(batch.sentDate) : '—'}
                    </td>
                    <td className="px-3 py-3.5 align-middle text-[12.5px] tabular-nums">
                      <span
                        className={cn(
                          batch.status === 'delayed' || isOverdue
                            ? 'font-medium text-red-500 dark:text-red-400'
                            : 'text-zinc-600 dark:text-neutral-300',
                        )}
                      >
                        {batch.expectedReturnDate ? formatDate(batch.expectedReturnDate) : 'Pending'}
                      </span>
                    </td>
                    <td className="px-3 py-3.5 align-middle">{laundryBadge(batch.status)}</td>
                    <td className="px-3 py-3.5 text-right align-middle">
                      {canManage ? (
                        <div className="inline-flex items-center justify-end gap-1.5">
                          {batch.status !== 'returned' ? (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => onMarkReturned(batch)}
                              className="inline-flex h-8 items-center gap-1 rounded-lg bg-orange-500 px-2.5 text-[12px] font-medium text-black transition-colors hover:bg-orange-400 disabled:opacity-55"
                            >
                              {isBusy ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                              ) : (
                                <Check className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />
                              )}
                              <span>Mark Returned</span>
                            </button>
                          ) : null}
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => onEditBatch(batch)}
                            className="inline-flex h-8 items-center rounded-lg border border-zinc-200 px-3 text-[12px] font-medium text-zinc-700 transition-colors hover:bg-zinc-100 dark:border-white/[0.1] dark:text-neutral-200 dark:hover:bg-white/[0.05] disabled:opacity-55"
                          >
                            Edit
                          </button>
                        </div>
                      ) : (
                        <span className="text-[12px] text-zinc-400 dark:text-neutral-500">—</span>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </BoundedCanvasRegion>
      )}
    </div>
  )
}

export function WardrobeAccessoriesTab({
  accessories,
  canManage,
  togglingAccessoryId,
  onLogAccessory,
  onToggleCustody,
  onEditAccessory,
}: {
  accessories: WardrobeAccessoryItem[]
  canManage: boolean
  togglingAccessoryId: string | null
  onLogAccessory: () => void
  onToggleCustody: (item: WardrobeAccessoryItem, nextStatus: WardrobeAccessoryStatus) => void
  onEditAccessory: (item: WardrobeAccessoryItem) => void
}) {
  const [searchQuery, setSearchQuery] = useState('')
  const [custodyFilter, setCustodyFilter] = useState<'all' | 'checked_out' | 'in_safe'>('all')

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    return accessories.filter((item) => {
      if (custodyFilter === 'in_safe' && item.status !== 'in_safe') return false
      if (custodyFilter === 'checked_out' && item.status !== 'on_set' && item.status !== 'in_use') {
        return false
      }
      if (!q) return true
      return (
        item.itemName.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q) ||
        (item.assignedCharacter ?? '').toLowerCase().includes(q)
      )
    })
  }, [accessories, custodyFilter, searchQuery])

  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2.5">
          <ToolbarSearch
            value={searchQuery}
            onChange={setSearchQuery}
            placeholder="Search accessory or character..."
          />
          <div className="flex flex-wrap items-center gap-1 rounded-lg border border-zinc-200 p-0.5 dark:border-white/[0.08] dark:bg-white/[0.02]">
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'checked_out', label: 'Checked Out' },
                { id: 'in_safe', label: 'In Safe' },
              ] as const
            ).map((pill) => (
              <button
                key={pill.id}
                type="button"
                onClick={() => setCustodyFilter(pill.id)}
                className={cn(
                  'h-7 rounded-md px-2.5 text-[12px] font-medium transition-colors',
                  custodyFilter === pill.id
                    ? 'bg-orange-500 text-black'
                    : 'text-zinc-500 hover:text-zinc-900 dark:text-neutral-400 dark:hover:text-neutral-100',
                )}
              >
                {pill.label}
              </button>
            ))}
          </div>
        </div>

        {canManage ? (
          <button
            type="button"
            onClick={onLogAccessory}
            className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-zinc-200 px-3 text-[13px] font-medium text-zinc-700 transition-colors hover:bg-zinc-100 dark:border-white/[0.1] dark:text-neutral-200 dark:hover:bg-white/[0.05]"
          >
            <Plus className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
            Log Accessory
          </button>
        ) : null}
      </div>

      {accessories.length === 0 ? (
        <EmptyCanvasState
          icon={Gem}
          title="No high-value accessories logged"
          description="Track jewellery and hero watches with 1-click safe check-in and set check-out."
          actionLabel={canManage ? 'Log Accessory' : undefined}
          onAction={canManage ? onLogAccessory : undefined}
        />
      ) : filteredItems.length === 0 ? (
        <div className="py-12 text-center">
          <p className="text-[13.5px] font-medium text-zinc-700 dark:text-neutral-200">
            No accessories match your filter.
          </p>
          <button
            type="button"
            onClick={() => {
              setSearchQuery('')
              setCustodyFilter('all')
            }}
            className="mt-2.5 text-[12.5px] font-medium text-orange-500 hover:text-orange-400"
          >
            Clear filters
          </button>
        </div>
      ) : (
        <BoundedCanvasRegion>
          <table className="w-full min-w-[740px] border-collapse text-left">
            <thead>
              <tr className={CANVAS_THEAD_ROW}>
                <th className={CANVAS_TH}>Accessory &amp; Character</th>
                <th className={CANVAS_TH}>Category</th>
                <th className={CANVAS_TH}>Custody Status</th>
                <th className={CANVAS_TH}>Last Handled</th>
                <th className={cn(CANVAS_TH, 'text-right')}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {filteredItems.map((item) => {
                const isSafe = item.status === 'in_safe'
                const nextStatus: WardrobeAccessoryStatus = isSafe ? 'on_set' : 'in_safe'
                const isToggling = togglingAccessoryId === item.id

                return (
                  <tr key={item.id} className={CANVAS_ROW}>
                    <td className="px-3 py-3.5 align-middle">
                      <p className="text-[13.5px] font-medium text-zinc-900 dark:text-neutral-100">
                        {item.itemName}
                      </p>
                      <p className="mt-0.5 text-[12px] text-zinc-500 dark:text-neutral-400">
                        {item.assignedCharacter?.trim() || 'No character assigned'}
                      </p>
                    </td>
                    <td className="px-3 py-3.5 align-middle text-[13px] capitalize text-zinc-700 dark:text-neutral-300">
                      {item.category}
                    </td>
                    <td className="px-3 py-3.5 align-middle">{accessoryBadge(item.status)}</td>
                    <td className="px-3 py-3.5 align-middle text-[12.5px] tabular-nums text-zinc-500 dark:text-neutral-400">
                      {item.lastCheckinTime
                        ? `${formatDate(item.lastCheckinTime)} · ${formatTime(item.lastCheckinTime)}`
                        : `Logged ${formatDate(item.createdAt)}`}
                    </td>
                    <td className="px-3 py-3.5 text-right align-middle">
                      {canManage ? (
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            disabled={isToggling}
                            onClick={() => onToggleCustody(item, nextStatus)}
                            className={cn(
                              'inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[12px] font-medium transition-colors disabled:opacity-55',
                              isSafe
                                ? 'border border-orange-500/30 bg-orange-500/12 text-orange-600 hover:bg-orange-500/20 dark:text-orange-300'
                                : 'bg-orange-500 text-black hover:bg-orange-400',
                            )}
                          >
                            {isToggling ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                            ) : (
                              <Lock className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                            )}
                            <span>{isSafe ? 'Check Out to Set' : 'Check Into Safe'}</span>
                          </button>
                          <button
                            type="button"
                            disabled={isToggling}
                            onClick={() => onEditAccessory(item)}
                            className="inline-flex h-8 items-center rounded-lg border border-zinc-200 px-2.5 text-[12px] font-medium text-zinc-700 transition-colors hover:bg-zinc-100 dark:border-white/[0.1] dark:text-neutral-200 dark:hover:bg-white/[0.05] disabled:opacity-55"
                          >
                            Edit
                          </button>
                        </div>
                      ) : (
                        <span className="text-[12px] text-zinc-400 dark:text-neutral-500">—</span>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </BoundedCanvasRegion>
      )}
    </div>
  )
}

export function WardrobeAlertsActivityTab({
  alerts,
  recentActivity,
}: {
  alerts: WardrobeAlert[]
  recentActivity: WardrobeActivityItem[]
}) {
  if (alerts.length === 0 && recentActivity.length === 0) {
    return (
      <EmptyCanvasState
        icon={History}
        title="No alerts or recent activity"
        description="Continuity uploads, laundry returns, safe check-ins, and urgent exceptions will appear here."
      />
    )
  }

  return (
    <BoundedCanvasRegion maxHeightClassName="max-h-[540px]">
      {alerts.length > 0 ? (
        <div className="mb-4">
          <p className="px-3 pb-2 text-[11px] font-medium uppercase tracking-[0.14em] text-zinc-500 dark:text-neutral-400">
            Active Alerts ({alerts.length})
          </p>
          <div className="divide-y divide-zinc-200/70 dark:divide-white/[0.06]">
            {alerts.map((alert, index) => (
              <div
                key={`${alert.timestamp}-${index}`}
                className="flex items-start gap-3 px-3 py-3.5 transition-colors hover:bg-zinc-50/80 dark:hover:bg-white/[0.03]"
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    'mt-1.5 h-2 w-2 shrink-0 rounded-full',
                    alert.type === 'critical' ? 'bg-red-500' : 'bg-amber-500',
                  )}
                />
                <div className="min-w-0 flex-1">
                  <p className="text-[13.5px] font-medium text-zinc-900 dark:text-neutral-100">
                    {alert.message}
                  </p>
                  <p className="mt-0.5 text-[12px] text-zinc-500 dark:text-neutral-400">
                    {alert.type === 'critical' ? 'Critical' : 'Warning'} · {timeAgo(alert.timestamp)}
                  </p>
                </div>
              </div>
            ))}
          </div>
          {recentActivity.length > 0 ? <TaperedDivider className="mt-3" /> : null}
        </div>
      ) : null}

      {recentActivity.length > 0 ? (
        <div>
          <p className="px-3 pb-2 text-[11px] font-medium uppercase tracking-[0.14em] text-zinc-500 dark:text-neutral-400">
            Recent Activity ({recentActivity.length})
          </p>
          <div className="divide-y divide-zinc-200/70 dark:divide-white/[0.06]">
            {recentActivity.map((item) => (
              <div
                key={item.id}
                className="flex items-start gap-3 px-3 py-3.5 transition-colors hover:bg-zinc-50/80 dark:hover:bg-white/[0.03]"
              >
                <span
                  aria-hidden="true"
                  className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-orange-500/80"
                />
                <div className="min-w-0 flex-1">
                  <p className="text-[13.5px] font-medium text-zinc-900 dark:text-neutral-100">
                    {item.title}
                  </p>
                  <p className="mt-0.5 text-[12px] text-zinc-500 dark:text-neutral-400">
                    {item.subtitle} · {timeAgo(item.timestamp)}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </BoundedCanvasRegion>
  )
}
