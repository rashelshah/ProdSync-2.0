import { useMemo, useState } from 'react'
import {
  AlertTriangle,
  ArrowRight,
  Check,
  ClipboardList,
  GitPullRequest,
  Pencil,
  Plus,
  QrCode,
  Search,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react'
import {
  BoundedCanvasRegion,
  CANVAS_ROW,
  CANVAS_TH,
  CANVAS_THEAD_ROW,
} from '@/components/shared/DepartmentCanvas'
import { StatusBadge } from '@/components/shared/StatusBadge'
import { TaperedDivider } from '@/components/shared/TaperedDivider'
import type {
  CameraAlert,
  CameraAssetLog,
  CameraIssueType,
  CameraRequest,
  CameraRequestStatus,
  CameraWishlistCategory,
  CameraWishlistItem,
  DamageReport,
} from '@/modules/camera/types'
import type { ProjectCurrency } from '@/types'
import { cn, formatCurrency, formatDate, formatTime, timeAgo } from '@/utils'

export type CameraTabId = 'wishlist' | 'requests' | 'logs' | 'damage_alerts'

function formatDateTime(value: string) {
  return `${formatDate(value)} · ${formatTime(value)}`
}

function issueLabel(issueType: CameraIssueType) {
  if (issueType === 'received_damaged') return 'Received Damaged'
  return issueType.charAt(0).toUpperCase() + issueType.slice(1)
}

function categoryLabel(category: CameraWishlistCategory) {
  if (category === 'lighting') return 'Lighting'
  if (category === 'grip') return 'Grip'
  return 'Camera'
}

function requestStatusBadge(status: CameraRequestStatus) {
  if (status === 'approved') return <StatusBadge variant="approved" label="Approved" />
  if (status === 'rejected') return <StatusBadge variant="rejected" label="Rejected" />
  if (status === 'pending_producer') {
    return <StatusBadge variant="pending" label="Pending Producer" />
  }
  return <StatusBadge variant="pending" label="Pending DOP" />
}

function ToolbarSearch({
  value,
  onChange,
  placeholder,
}: {
  value: string
  onChange: (next: string) => void
  placeholder: string
}) {
  return (
    <div className="relative w-full sm:w-64">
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
  icon: typeof ClipboardList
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
      <p className="mt-1 max-w-md text-[12.5px] text-zinc-500 dark:text-neutral-400">
        {description}
      </p>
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

export function CameraWishlistTab({
  wishlist,
  currency,
  canManageWishlist,
  onAddItem,
  onEditItem,
  onDeleteItem,
}: {
  wishlist: CameraWishlistItem[]
  currency: ProjectCurrency
  canManageWishlist: boolean
  onAddItem: () => void
  onEditItem: (item: CameraWishlistItem) => void
  onDeleteItem: (item: CameraWishlistItem) => void
}) {
  const [searchQuery, setSearchQuery] = useState('')
  const [categoryFilter, setCategoryFilter] = useState<'all' | CameraWishlistCategory>('all')

  const filteredItems = useMemo(() => {
    const query = searchQuery.trim().toLowerCase()
    return wishlist.filter((item) => {
      if (categoryFilter !== 'all' && item.category !== categoryFilter) return false
      if (!query) return true
      return (
        item.itemName.toLowerCase().includes(query) ||
        item.category.toLowerCase().includes(query) ||
        (item.vendorName ?? '').toLowerCase().includes(query) ||
        (item.createdByName ?? '').toLowerCase().includes(query)
      )
    })
  }, [categoryFilter, searchQuery, wishlist])

  const summary = useMemo(() => {
    return filteredItems.reduce(
      (acc, item) => ({
        qty: acc.qty + Number(item.quantity ?? 0),
        estimatedTotal:
          acc.estimatedTotal + Number(item.estimatedRate ?? 0) * Number(item.quantity ?? 1),
      }),
      { qty: 0, estimatedTotal: 0 },
    )
  }, [filteredItems])

  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2.5">
          <ToolbarSearch
            value={searchQuery}
            onChange={setSearchQuery}
            placeholder="Search item, category, vendor..."
          />
          <div className="flex flex-wrap items-center gap-1 rounded-lg border border-zinc-200 p-0.5 dark:border-white/[0.08] dark:bg-white/[0.02]">
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'camera', label: 'Camera' },
                { id: 'lighting', label: 'Lighting' },
                { id: 'grip', label: 'Grip' },
              ] as const
            ).map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setCategoryFilter(cat.id)}
                className={cn(
                  'h-7 rounded-md px-2.5 text-[12px] font-medium transition-colors',
                  categoryFilter === cat.id
                    ? 'bg-orange-500 text-black'
                    : 'text-zinc-500 hover:text-zinc-900 dark:text-neutral-400 dark:hover:text-neutral-100',
                )}
              >
                {cat.label}
              </button>
            ))}
          </div>
        </div>

        {canManageWishlist ? (
          <button
            type="button"
            onClick={onAddItem}
            className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-zinc-200 px-3 text-[13px] font-medium text-zinc-700 transition-colors hover:bg-zinc-100 dark:border-white/[0.1] dark:text-neutral-200 dark:hover:bg-white/[0.05]"
          >
            <Plus className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
            Add Item
          </button>
        ) : null}
      </div>

      {wishlist.length === 0 ? (
        <EmptyCanvasState
          icon={ClipboardList}
          title="No wishlist items yet"
          description="Add planned camera, lighting, or grip requirements to plan equipment packages."
          actionLabel={canManageWishlist ? 'Add Item' : undefined}
          onAction={canManageWishlist ? onAddItem : undefined}
        />
      ) : filteredItems.length === 0 ? (
        <div className="py-12 text-center">
          <p className="text-[13.5px] font-medium text-zinc-700 dark:text-neutral-200">
            No wishlist items match your filter.
          </p>
          <button
            type="button"
            onClick={() => {
              setSearchQuery('')
              setCategoryFilter('all')
            }}
            className="mt-2.5 text-[12.5px] font-medium text-orange-500 hover:text-orange-400"
          >
            Clear filters
          </button>
        </div>
      ) : (
        <>
          <BoundedCanvasRegion>
            <table className="w-full min-w-[740px] border-collapse text-left">
              <thead>
                <tr className={CANVAS_THEAD_ROW}>
                  <th className={CANVAS_TH}>Item &amp; Added By</th>
                  <th className={CANVAS_TH}>Category</th>
                  <th className={CANVAS_TH}>Vendor</th>
                  <th className={cn(CANVAS_TH, 'text-right')}>Qty</th>
                  <th className={cn(CANVAS_TH, 'text-right')}>Estimated</th>
                  <th className={cn(CANVAS_TH, 'text-right')}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredItems.map((item) => {
                  const lineTotal =
                    item.estimatedRate != null
                      ? Number(item.estimatedRate) * Number(item.quantity ?? 1)
                      : null
                  return (
                    <tr key={item.id} className={CANVAS_ROW}>
                      <td className="px-3 py-3.5 align-middle">
                        <p className="text-[13.5px] font-medium text-zinc-900 dark:text-neutral-100">
                          {item.itemName}
                        </p>
                        <p className="mt-0.5 text-[12px] text-zinc-500 dark:text-neutral-400">
                          Added by {item.createdByName ?? 'ProdSync User'} ·{' '}
                          {formatDateTime(item.createdAt)}
                        </p>
                      </td>
                      <td className="px-3 py-3.5 align-middle">
                        <span className="inline-flex rounded-md border border-zinc-200 bg-zinc-50 px-2 py-0.5 text-[11.5px] font-medium text-zinc-700 dark:border-white/[0.08] dark:bg-white/[0.03] dark:text-neutral-300">
                          {categoryLabel(item.category)}
                        </span>
                      </td>
                      <td className="px-3 py-3.5 align-middle text-[13px] text-zinc-600 dark:text-neutral-300">
                        {item.vendorName?.trim() || 'Vendor TBD'}
                      </td>
                      <td className="px-3 py-3.5 text-right align-middle text-[13px] font-medium tabular-nums text-zinc-900 dark:text-neutral-100">
                        {item.quantity}
                      </td>
                      <td className="px-3 py-3.5 text-right align-middle">
                        {item.estimatedRate != null ? (
                          <div className="inline-flex flex-col items-end tabular-nums">
                            <span className="text-[13.5px] font-semibold text-zinc-900 dark:text-neutral-100">
                              {formatCurrency(lineTotal ?? item.estimatedRate, currency)}
                            </span>
                            {item.quantity > 1 ? (
                              <span className="mt-0.5 text-[11px] text-zinc-500 dark:text-neutral-400">
                                {formatCurrency(item.estimatedRate, currency)} each
                              </span>
                            ) : null}
                          </div>
                        ) : (
                          <span className="text-[12.5px] text-zinc-500 dark:text-neutral-400">
                            N/A
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-3.5 text-right align-middle">
                        {canManageWishlist ? (
                          <div className="inline-flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => onEditItem(item)}
                              className="inline-flex h-8 items-center gap-1 rounded-lg border border-zinc-200 px-2.5 text-[12px] font-medium text-zinc-700 transition-colors hover:bg-zinc-100 dark:border-white/[0.1] dark:text-neutral-200 dark:hover:bg-white/[0.05]"
                            >
                              <Pencil className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => onDeleteItem(item)}
                              className="inline-flex h-8 items-center gap-1 rounded-lg border border-transparent px-2.5 text-[12px] font-medium text-zinc-400 transition-colors hover:border-red-500/30 hover:bg-red-500/10 hover:text-red-400"
                            >
                              <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                              Remove
                            </button>
                          </div>
                        ) : (
                          <span className="text-[12px] text-zinc-500 dark:text-neutral-500">—</span>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </BoundedCanvasRegion>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-zinc-200/80 px-3 pt-3 text-[12.5px] tabular-nums dark:border-white/[0.08]">
            <span className="text-zinc-500 dark:text-neutral-400">
              Showing {filteredItems.length} {filteredItems.length === 1 ? 'item' : 'items'}
              {filteredItems.length !== wishlist.length ? ` of ${wishlist.length}` : ''}
            </span>
            <div className="flex flex-wrap items-center gap-5">
              <span className="text-zinc-600 dark:text-neutral-300">
                Total Qty:{' '}
                <strong className="font-semibold text-zinc-900 dark:text-neutral-100">
                  {summary.qty}
                </strong>
              </span>
              <span className="text-zinc-600 dark:text-neutral-300">
                Total Estimated:{' '}
                <strong className="font-semibold text-zinc-900 dark:text-neutral-100">
                  {formatCurrency(summary.estimatedTotal, currency)}
                </strong>
              </span>
            </div>
          </div>
        </>
      )}
    </div>
  )
}

export function CameraRequestsTab({
  requests,
  canCreateCameraRequests,
  canApproveRequest,
  nextApprovalStatus,
  onRequestGear,
  onOpenApproval,
}: {
  requests: CameraRequest[]
  canCreateCameraRequests: boolean
  canApproveRequest: (request: CameraRequest) => boolean
  nextApprovalStatus: (request: CameraRequest) => CameraRequestStatus | null
  onRequestGear: () => void
  onOpenApproval: (request: CameraRequest, nextStatus: CameraRequestStatus) => void
}) {
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'approved' | 'rejected'>('all')

  const filteredRequests = useMemo(() => {
    return requests.filter((req) => {
      if (statusFilter === 'pending') {
        return req.status === 'pending_dop' || req.status === 'pending_producer'
      }
      if (statusFilter === 'approved') return req.status === 'approved'
      if (statusFilter === 'rejected') return req.status === 'rejected'
      return true
    })
  }, [requests, statusFilter])

  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-1 rounded-lg border border-zinc-200 p-0.5 dark:border-white/[0.08] dark:bg-white/[0.02]">
          {(
            [
              { id: 'all', label: 'All' },
              { id: 'pending', label: 'Pending' },
              { id: 'approved', label: 'Approved' },
              { id: 'rejected', label: 'Rejected' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setStatusFilter(item.id)}
              className={cn(
                'h-7 rounded-md px-2.5 text-[12px] font-medium transition-colors',
                statusFilter === item.id
                  ? 'bg-orange-500 text-black'
                  : 'text-zinc-500 hover:text-zinc-900 dark:text-neutral-400 dark:hover:text-neutral-100',
              )}
            >
              {item.label}
            </button>
          ))}
        </div>

        {canCreateCameraRequests ? (
          <button
            type="button"
            onClick={onRequestGear}
            className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-zinc-200 px-3 text-[13px] font-medium text-zinc-700 transition-colors hover:bg-zinc-100 dark:border-white/[0.1] dark:text-neutral-200 dark:hover:bg-white/[0.05]"
          >
            <Plus className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
            Request Gear
          </button>
        ) : null}
      </div>

      {requests.length === 0 ? (
        <EmptyCanvasState
          icon={GitPullRequest}
          title="No gear requests yet"
          description="Submitted on-set gear requests will move through DOP and Producer approvals here."
          actionLabel={canCreateCameraRequests ? 'Request Gear' : undefined}
          onAction={canCreateCameraRequests ? onRequestGear : undefined}
        />
      ) : filteredRequests.length === 0 ? (
        <div className="py-12 text-center">
          <p className="text-[13.5px] font-medium text-zinc-700 dark:text-neutral-200">
            No requests match the selected status.
          </p>
          <button
            type="button"
            onClick={() => setStatusFilter('all')}
            className="mt-2.5 text-[12.5px] font-medium text-orange-500 hover:text-orange-400"
          >
            Show all requests
          </button>
        </div>
      ) : (
        <BoundedCanvasRegion>
          <TaperedDivider className="opacity-60" />
          <div className="divide-y divide-zinc-200/70 dark:divide-white/[0.06]">
            {filteredRequests.map((request) => {
              const nextStatus = nextApprovalStatus(request)
              const primaryLabel =
                request.status === 'pending_dop' ? 'Send to Producer' : 'Approve'
              const canReview = canApproveRequest(request)

              return (
                <div
                  key={request.id}
                  className="flex flex-col justify-between gap-3 px-3 py-4 transition-colors hover:bg-zinc-50/80 dark:hover:bg-white/[0.03] sm:flex-row sm:items-center"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-[13.5px] font-medium text-zinc-900 dark:text-neutral-100">
                        {request.itemName}
                      </p>
                      {requestStatusBadge(request.status)}
                      <span className="rounded-md border border-zinc-200 bg-zinc-50 px-1.5 py-0.5 text-[11px] font-medium tabular-nums text-zinc-600 dark:border-white/[0.08] dark:bg-white/[0.03] dark:text-neutral-300">
                        Qty {request.quantity}
                      </span>
                    </div>
                    <p className="mt-1 text-[12px] text-zinc-500 dark:text-neutral-400">
                      Requested by {request.requestedByName ?? 'ProdSync User'} ·{' '}
                      {timeAgo(request.createdAt)}
                    </p>
                    {request.notes ? (
                      <p className="mt-1.5 text-[12.5px] text-zinc-600 dark:text-neutral-300">
                        {request.notes}
                      </p>
                    ) : null}
                  </div>

                  {canReview ? (
                    <div className="flex shrink-0 items-center gap-2">
                      {nextStatus ? (
                        <button
                          type="button"
                          onClick={() => onOpenApproval(request, nextStatus)}
                          className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-orange-500 px-3 text-[12.5px] font-medium text-black transition-colors hover:bg-orange-400"
                        >
                          {request.status === 'pending_producer' ? (
                            <Check className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />
                          ) : null}
                          {primaryLabel}
                        </button>
                      ) : null}
                      <button
                        type="button"
                        onClick={() => onOpenApproval(request, 'rejected')}
                        className="inline-flex h-8 items-center rounded-lg border border-zinc-200 px-3 text-[12.5px] font-medium text-zinc-600 transition-colors hover:border-red-500/30 hover:bg-red-500/10 hover:text-red-400 dark:border-white/[0.1] dark:text-neutral-300 dark:hover:border-red-500/30 dark:hover:bg-red-500/10 dark:hover:text-red-400"
                      >
                        Reject
                      </button>
                    </div>
                  ) : null}
                </div>
              )
            })}
          </div>
        </BoundedCanvasRegion>
      )}
    </div>
  )
}

export function CameraLogsTab({
  logs,
  canCreateMovementLogs,
  onOpenScan,
}: {
  logs: CameraAssetLog[]
  canCreateMovementLogs: boolean
  onOpenScan: () => void
}) {
  const [searchQuery, setSearchQuery] = useState('')
  const [movementFilter, setMovementFilter] = useState<'all' | 'checked_in' | 'checked_out'>('all')

  const filteredLogs = useMemo(() => {
    const query = searchQuery.trim().toLowerCase()
    return logs.filter((log) => {
      if (movementFilter !== 'all' && log.status !== movementFilter) return false
      if (!query) return true
      return (
        log.assetName.toLowerCase().includes(query) ||
        (log.scannedByName ?? '').toLowerCase().includes(query) ||
        (log.notes ?? '').toLowerCase().includes(query)
      )
    })
  }, [logs, movementFilter, searchQuery])

  return (
    <div className="space-y-3">
      {logs.length > 0 ? (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-2.5">
            <ToolbarSearch
              value={searchQuery}
              onChange={setSearchQuery}
              placeholder="Search asset, crew, or notes..."
            />
            <div className="flex flex-wrap items-center gap-1 rounded-lg border border-zinc-200 p-0.5 dark:border-white/[0.08] dark:bg-white/[0.02]">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'checked_in', label: 'Checked In' },
                  { id: 'checked_out', label: 'Checked Out' },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setMovementFilter(item.id)}
                  className={cn(
                    'h-7 rounded-md px-2.5 text-[12px] font-medium transition-colors',
                    movementFilter === item.id
                      ? 'bg-orange-500 text-black'
                      : 'text-zinc-500 hover:text-zinc-900 dark:text-neutral-400 dark:hover:text-neutral-100',
                  )}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          {canCreateMovementLogs ? (
            <button
              type="button"
              onClick={onOpenScan}
              className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-zinc-200 px-3 text-[13px] font-medium text-zinc-700 transition-colors hover:bg-zinc-100 dark:border-white/[0.1] dark:text-neutral-200 dark:hover:bg-white/[0.05]"
            >
              <QrCode className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
              Scan QR
            </button>
          ) : null}
        </div>
      ) : null}

      {logs.length === 0 ? (
        <EmptyCanvasState
          icon={QrCode}
          title="No QR scans recorded yet."
          description="Check-in and check-out scans will build a live chronological movement log."
          actionLabel={canCreateMovementLogs ? 'Scan QR' : undefined}
          onAction={canCreateMovementLogs ? onOpenScan : undefined}
        />
      ) : filteredLogs.length === 0 ? (
        <div className="py-12 text-center">
          <p className="text-[13.5px] font-medium text-zinc-700 dark:text-neutral-200">
            No QR scans match your filter.
          </p>
          <button
            type="button"
            onClick={() => {
              setSearchQuery('')
              setMovementFilter('all')
            }}
            className="mt-2.5 text-[12.5px] font-medium text-orange-500 hover:text-orange-400"
          >
            Clear filters
          </button>
        </div>
      ) : (
        <BoundedCanvasRegion>
          <table className="w-full min-w-[700px] border-collapse text-left">
            <thead>
              <tr className={CANVAS_THEAD_ROW}>
                <th className={CANVAS_TH}>Asset</th>
                <th className={CANVAS_TH}>Movement</th>
                <th className={CANVAS_TH}>Scanned By</th>
                <th className={CANVAS_TH}>Timestamp</th>
                <th className={CANVAS_TH}>Notes</th>
              </tr>
            </thead>
            <tbody>
              {filteredLogs.map((log) => (
                <tr key={log.id} className={CANVAS_ROW}>
                  <td className="px-3 py-3.5 align-middle">
                    <p className="text-[13.5px] font-medium text-zinc-900 dark:text-neutral-100">
                      {log.assetName}
                    </p>
                    {log.assetId ? (
                      <p className="mt-0.5 font-mono text-[11px] text-zinc-500 dark:text-neutral-400">
                        {log.assetId}
                      </p>
                    ) : null}
                  </td>
                  <td className="px-3 py-3.5 align-middle">
                    <StatusBadge
                      variant={log.status === 'checked_in' ? 'active' : 'completed'}
                      label={log.status === 'checked_in' ? 'Checked In' : 'Checked Out'}
                    />
                  </td>
                  <td className="px-3 py-3.5 align-middle text-[13px] text-zinc-700 dark:text-neutral-300">
                    {log.scannedByName ?? 'ProdSync User'}
                  </td>
                  <td className="px-3 py-3.5 align-middle text-[12.5px] tabular-nums text-zinc-500 dark:text-neutral-400">
                    {log.status === 'checked_in'
                      ? formatDateTime(log.checkInTime ?? log.createdAt)
                      : formatDateTime(log.checkOutTime ?? log.createdAt)}
                  </td>
                  <td className="px-3 py-3.5 align-middle text-[12.5px] text-zinc-600 dark:text-neutral-300">
                    {log.notes?.trim() || '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </BoundedCanvasRegion>
      )}
    </div>
  )
}

export function CameraDamageAlertsTab({
  damageReports,
  alerts,
  canCreateDamageReports,
  onReportIssue,
  onReviewRequest,
  onInspectLogs,
}: {
  damageReports: DamageReport[]
  alerts: CameraAlert[]
  canCreateDamageReports: boolean
  onReportIssue: () => void
  onReviewRequest: () => void
  onInspectLogs: () => void
}) {
  return (
    <div className="space-y-6">
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-[15px] font-semibold text-zinc-900 dark:text-neutral-100">
              Damage &amp; Loss Reports
            </h2>
            <p className="text-[12.5px] text-zinc-500 dark:text-neutral-400">
              {damageReports.length === 0
                ? 'Log damaged, lost, or faulted equipment incidents immediately.'
                : `${damageReports.length} logged ${damageReports.length === 1 ? 'incident' : 'incidents'} against camera assets.`}
            </p>
          </div>
          {canCreateDamageReports ? (
            <button
              type="button"
              onClick={onReportIssue}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-red-500/30 bg-red-500/10 px-3 text-[13px] font-medium text-red-500 transition-colors hover:bg-red-500/15 dark:text-red-400"
            >
              <Plus className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
              Report Issue
            </button>
          ) : null}
        </div>

        {damageReports.length === 0 ? (
          <div className="flex items-center justify-between gap-3 border-y border-zinc-200/70 py-5 px-3 dark:border-white/[0.06]">
            <div className="flex items-center gap-3">
              <ShieldAlert
                className="h-4 w-4 text-zinc-400 dark:text-neutral-500"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span className="text-[13px] text-zinc-500 dark:text-neutral-400">
                No damage or loss reports logged for this project.
              </span>
            </div>
          </div>
        ) : (
          <BoundedCanvasRegion maxHeightClassName="max-h-[340px]">
            <table className="w-full min-w-[660px] border-collapse text-left">
              <thead>
                <tr className={CANVAS_THEAD_ROW}>
                  <th className={CANVAS_TH}>Asset</th>
                  <th className={CANVAS_TH}>Severity / Issue</th>
                  <th className={CANVAS_TH}>Reported By</th>
                  <th className={CANVAS_TH}>Notes</th>
                </tr>
              </thead>
              <tbody>
                {damageReports.map((report) => (
                  <tr key={report.id} className={CANVAS_ROW}>
                    <td className="px-3 py-3.5 align-middle">
                      <p className="text-[13.5px] font-medium text-zinc-900 dark:text-neutral-100">
                        {report.assetName}
                      </p>
                      {report.assetId ? (
                        <p className="mt-0.5 font-mono text-[11px] text-zinc-500 dark:text-neutral-400">
                          {report.assetId}
                        </p>
                      ) : null}
                    </td>
                    <td className="px-3 py-3.5 align-middle">
                      <StatusBadge
                        variant={report.issueType === 'lost' ? 'rejected' : 'warning'}
                        label={issueLabel(report.issueType)}
                      />
                    </td>
                    <td className="px-3 py-3.5 align-middle">
                      <p className="text-[13px] text-zinc-700 dark:text-neutral-300">
                        {report.reportedByName ?? 'ProdSync User'}
                      </p>
                      <p className="mt-0.5 text-[11.5px] tabular-nums text-zinc-500 dark:text-neutral-400">
                        {formatDateTime(report.createdAt)}
                      </p>
                    </td>
                    <td className="px-3 py-3.5 align-middle">
                      <p className="text-[12.5px] text-zinc-600 dark:text-neutral-300">
                        {report.notes?.trim() || 'No notes attached'}
                      </p>
                      {report.imageUrl ? (
                        <a
                          href={report.imageUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="mt-1 inline-block text-[11.5px] font-medium text-orange-500 hover:text-orange-400"
                        >
                          View Image ↗
                        </a>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </BoundedCanvasRegion>
        )}
      </section>

      <TaperedDivider />

      <section className="space-y-3">
        <div>
          <h2 className="text-[15px] font-semibold text-zinc-900 dark:text-neutral-100">
            Operational Alerts
          </h2>
          <p className="text-[12.5px] text-zinc-500 dark:text-neutral-400">
            Pending approvals, open movement check-outs, and gear alerts.
          </p>
        </div>

        {alerts.length === 0 ? (
          <div className="flex items-center gap-3 border-y border-zinc-200/70 py-5 px-3 dark:border-white/[0.06]">
            <AlertTriangle
              className="h-4 w-4 text-zinc-400 dark:text-neutral-500"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <span className="text-[13px] text-zinc-500 dark:text-neutral-400">
              No active operational alerts.
            </span>
          </div>
        ) : (
          <BoundedCanvasRegion maxHeightClassName="max-h-[340px]">
            <TaperedDivider className="opacity-60" />
            <div className="divide-y divide-zinc-200/70 dark:divide-white/[0.06]">
              {alerts.map((alert, index) => {
                const msg = alert.message.toLowerCase()
                const isLogAlert = msg.includes('checked out') || msg.includes('scan')

                return (
                  <div
                    key={`${alert.timestamp}-${index}`}
                    className="flex flex-col justify-between gap-3 px-3 py-3.5 transition-colors hover:bg-zinc-50/80 dark:hover:bg-white/[0.03] sm:flex-row sm:items-center"
                  >
                    <div className="flex min-w-0 items-start gap-3">
                      <span
                        aria-hidden="true"
                        className={cn(
                          'mt-1.5 h-2 w-2 shrink-0 rounded-full',
                          alert.type === 'critical' ? 'bg-red-500' : 'bg-amber-500',
                        )}
                      />
                      <div className="min-w-0">
                        <p className="text-[13.5px] font-medium text-zinc-900 dark:text-neutral-100">
                          {alert.message}
                        </p>
                        <p className="mt-0.5 text-[12px] text-zinc-500 dark:text-neutral-400">
                          {alert.type === 'critical' ? 'Critical' : 'Warning'} ·{' '}
                          {formatDateTime(alert.timestamp)}
                        </p>
                      </div>
                    </div>

                    <div className="shrink-0 pl-5 sm:pl-0">
                      <button
                        type="button"
                        onClick={isLogAlert ? onInspectLogs : onReviewRequest}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-zinc-200 px-3 text-[12px] font-medium text-orange-600 transition-colors hover:bg-orange-500/10 dark:border-white/[0.1] dark:text-orange-400"
                      >
                        <span>{isLogAlert ? 'Inspect Logs' : 'Review Request'}</span>
                        <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                )
              })}
            </div>
          </BoundedCanvasRegion>
        )}
      </section>
    </div>
  )
}
