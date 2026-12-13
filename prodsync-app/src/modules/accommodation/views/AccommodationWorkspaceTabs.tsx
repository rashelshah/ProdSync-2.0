import { useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  Building2,
  CalendarClock,
  Car,
  Check,
  ChevronRight,
  Copy,
  Edit3,
  MoreVertical,
  Phone,
  Plus,
  Search,
  Trash2,
  Users,
  X,
} from 'lucide-react'
import { EmptyState } from '@/components/system/SystemStates'
import {
  CANVAS_ROW,
  CANVAS_SUBROW,
  CANVAS_TH,
  CANVAS_THEAD_ROW,
} from '@/components/shared/DepartmentCanvas'
import { StatusBadge } from '@/components/shared/StatusBadge'
import { TablePagination } from '@/components/shared/TablePagination'
import { TaperedDivider } from '@/components/shared/TaperedDivider'
import {
  FORM_BTN_PRIMARY,
  FORM_BTN_SECONDARY,
  FORM_INPUT_CLASS as FORM_INPUT,
} from '@/components/shared/formClasses'
import { usePagination } from '@/hooks/usePagination'
import type {
  AccommodationAlert,
  AccommodationHotel,
  BookingStatus,
  HotelAllocation,
  HotelReminder,
  TravelSyncItem,
} from '@/modules/accommodation/types'
import { cn, formatCurrency, formatDate, formatTime, timeAgo } from '@/utils'
import type { DispatchPickupTarget } from './AccommodationModals'

function todayIsoDate() {
  return new Date().toISOString().slice(0, 10)
}

function nightsBetween(checkInDate: string, checkOutDate: string) {
  const start = new Date(`${checkInDate}T00:00:00Z`).getTime()
  const end = new Date(`${checkOutDate}T00:00:00Z`).getTime()
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return 1
  return Math.max(1, Math.round((end - start) / 86_400_000))
}

function AllocationStatusBadge({ status }: { status: BookingStatus }) {
  if (status === 'checked_in') return <StatusBadge variant="active" label="Checked In" />
  if (status === 'checked_out') return <StatusBadge variant="completed" label="Checked Out" />
  if (status === 'cancelled') return <StatusBadge variant="idle" label="Cancelled" />
  return <StatusBadge variant="pending" label="Confirmed" />
}

/* -------------------------------------------------------------------------- */
/*  Tab 1: Room Allocations (5-Col Table, Single State CTA, ⋮ Menu, Paginated) */
/* -------------------------------------------------------------------------- */

export function RoomAllocationsTab({
  allocations,
  hotels,
  onAllocate,
  onEdit,
  onDelete,
  onExtend,
  onUpdateStatus,
  onDispatchVehicle,
  isUpdatingId,
}: {
  allocations: HotelAllocation[]
  hotels: AccommodationHotel[]
  onAllocate: () => void
  onEdit: (allocation: HotelAllocation) => void
  onDelete: (allocation: HotelAllocation) => void
  onExtend: (allocation: HotelAllocation) => void
  onUpdateStatus: (allocation: HotelAllocation, nextStatus: BookingStatus) => void
  onDispatchVehicle: (target: DispatchPickupTarget) => void
  isUpdatingId: string | null
}) {
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<'all' | BookingStatus>('all')
  const [expandedId, setExpandedId] = useState<string | null>(null)
  const [openMenuId, setOpenMenuId] = useState<string | null>(null)
  const [copiedRooming, setCopiedRooming] = useState(false)
  const menuContainerRef = useRef<HTMLDivElement | null>(null)

  const today = todayIsoDate()
  const hotelMap = useMemo(
    () => new Map(hotels.map((h) => [h.hotelName.toLowerCase(), h])),
    [hotels],
  )

  useEffect(() => {
    if (!openMenuId) return undefined
    const handlePointer = (event: MouseEvent) => {
      if (!menuContainerRef.current?.contains(event.target as Node)) {
        setOpenMenuId(null)
      }
    }
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpenMenuId(null)
    }
    document.addEventListener('mousedown', handlePointer)
    document.addEventListener('keydown', handleEscape)
    return () => {
      document.removeEventListener('mousedown', handlePointer)
      document.removeEventListener('keydown', handleEscape)
    }
  }, [openMenuId])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return allocations.filter((item) => {
      if (statusFilter !== 'all' && item.bookingStatus !== statusFilter) return false
      if (!q) return true
      return `${item.personName} ${item.hotelName} ${item.roomNumber} ${item.department ?? ''} ${item.roleTitle ?? ''}`
        .toLowerCase()
        .includes(q)
    })
  }, [allocations, search, statusFilter])

  const {
    page,
    pageSize,
    totalItems,
    paginatedItems,
    setPage,
    setPageSize,
  } = usePagination({
    items: filtered,
    defaultPageSize: 5,
    resetKey: `${search.trim().toLowerCase()}|${statusFilter}`,
  })

  const findRoommate = (allocation: HotelAllocation) => {
    if ((allocation.occupancyType ?? 'single') !== 'twin') return null
    return (
      allocations.find(
        (other) =>
          other.id !== allocation.id &&
          other.hotelName.toLowerCase() === allocation.hotelName.toLowerCase() &&
          other.roomNumber.toLowerCase() === allocation.roomNumber.toLowerCase() &&
          ['confirmed', 'checked_in'].includes(other.bookingStatus),
      ) ?? null
    )
  }

  const handleCopyRoomingList = async () => {
    const active = filtered.length > 0 ? filtered : allocations
    if (active.length === 0) return

    const grouped = new Map<string, HotelAllocation[]>()
    for (const row of active) {
      const list = grouped.get(row.hotelName) ?? []
      list.push(row)
      grouped.set(row.hotelName, list)
    }

    const lines: string[] = ['*PRODSYNC ROOMING LIST*', '']
    for (const [hotelName, items] of grouped.entries()) {
      lines.push(`*${hotelName}*`)
      const sorted = [...items].sort((a, b) => a.roomNumber.localeCompare(b.roomNumber))
      for (const a of sorted) {
        const occ = a.occupancyType && a.occupancyType !== 'single' ? ` [${a.occupancyType.toUpperCase()}]` : ''
        lines.push(
          `• Rm ${a.roomNumber}${occ} — ${a.personName}${a.roleTitle ? ` (${a.roleTitle})` : ''} · ${a.checkInDate} → ${a.checkOutDate} · ${a.bookingStatus.replace('_', ' ')}`,
        )
      }
      lines.push('')
    }

    try {
      await navigator.clipboard.writeText(lines.join('\n').trim())
      setCopiedRooming(true)
      setTimeout(() => setCopiedRooming(false), 2000)
    } catch {
      setCopiedRooming(false)
    }
  }

  const renderPrimaryStateCta = (row: HotelAllocation) => {
    const busy = isUpdatingId === row.id
    if (row.bookingStatus === 'confirmed') {
      return (
        <button
          type="button"
          disabled={busy}
          onClick={(e) => {
            e.stopPropagation()
            onUpdateStatus(row, 'checked_in')
          }}
          className="inline-flex h-7 items-center rounded-md border border-[color:var(--app-accent-border)] bg-[color:var(--app-accent-soft)] px-2.5 text-[11.5px] font-medium text-[color:var(--app-accent-soft-text)] transition-colors hover:brightness-110 disabled:opacity-50"
        >
          {busy ? 'Updating...' : 'Check In'}
        </button>
      )
    }
    if (row.bookingStatus === 'checked_in') {
      return (
        <button
          type="button"
          disabled={busy}
          onClick={(e) => {
            e.stopPropagation()
            onUpdateStatus(row, 'checked_out')
          }}
          className="inline-flex h-7 items-center rounded-md border border-[color:var(--app-border)] bg-[color:var(--app-surface)] px-2.5 text-[11.5px] font-medium text-[color:var(--app-text)] transition-colors hover:bg-[color:var(--app-surface-hover)] disabled:opacity-50"
        >
          {busy ? 'Updating...' : 'Check Out'}
        </button>
      )
    }
    if (row.bookingStatus === 'checked_out') {
      return (
        <span className="inline-flex h-7 items-center gap-1 px-2 text-[11.5px] font-medium text-[color:var(--app-muted)]">
          <Check className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
          Completed
        </span>
      )
    }
    return (
      <button
        type="button"
        disabled={busy}
        onClick={(e) => {
          e.stopPropagation()
          onUpdateStatus(row, 'confirmed')
        }}
        className="inline-flex h-7 items-center rounded-md border border-[color:var(--app-border)] px-2.5 text-[11.5px] font-medium text-[color:var(--app-muted)] transition-colors hover:text-[color:var(--app-text)]"
      >
        Restore
      </button>
    )
  }

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-full sm:w-64">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[color:var(--app-muted)]"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') setSearch('')
              }}
              placeholder="Search guest, hotel, room..."
              className={cn(FORM_INPUT, 'pl-8 pr-8')}
            />
            {search ? (
              <button
                type="button"
                onClick={() => setSearch('')}
                aria-label="Clear room search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[color:var(--app-muted)] hover:text-[color:var(--app-text)]"
              >
                <X className="h-3.5 w-3.5" strokeWidth={1.75} />
              </button>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-1">
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'confirmed', label: 'Confirmed' },
                { id: 'checked_in', label: 'Checked In' },
                { id: 'checked_out', label: 'Checked Out' },
              ] as const
            ).map((pill) => {
              const active = statusFilter === pill.id
              return (
                <button
                  key={pill.id}
                  type="button"
                  onClick={() => setStatusFilter(pill.id)}
                  className={cn(
                    'h-8 rounded-lg border px-2.5 text-[12px] font-medium transition-colors',
                    active
                      ? 'border-[color:var(--app-accent-border)] bg-[color:var(--app-accent-soft)] text-[color:var(--app-accent-soft-text)]'
                      : 'border-[color:var(--app-border)] bg-[color:var(--app-surface)] text-[color:var(--app-muted)] hover:text-[color:var(--app-text)]',
                  )}
                >
                  {pill.label}
                </button>
              )
            })}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={allocations.length === 0}
            onClick={() => void handleCopyRoomingList()}
            className={FORM_BTN_SECONDARY}
          >
            {copiedRooming ? (
              <Check className="h-3.5 w-3.5 text-emerald-500" strokeWidth={2} aria-hidden="true" />
            ) : (
              <Copy className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
            )}
            <span>{copiedRooming ? 'Copied Rooming List' : 'Copy Rooming List'}</span>
          </button>

          <button type="button" onClick={onAllocate} className={FORM_BTN_PRIMARY}>
            <Plus className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />
            <span>Allocate Room</span>
          </button>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="flex flex-col items-center gap-3">
          <EmptyState
            icon="hotel"
            title={allocations.length === 0 ? 'No room allocations yet' : 'No allocations match filters'}
            description={
              allocations.length === 0
                ? 'Assign cast, HODs, and crew members to partner hotels and rooms.'
                : 'Adjust your search term or status filter to view stays.'
            }
          />
          {allocations.length === 0 ? (
            <button type="button" onClick={onAllocate} className={FORM_BTN_PRIMARY}>
              <Plus className="h-3.5 w-3.5" strokeWidth={2} />
              <span>Allocate Room</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                setSearch('')
                setStatusFilter('all')
              }}
              className={FORM_BTN_SECONDARY}
            >
              Clear filters
            </button>
          )}
        </div>
      ) : (
        <>
          {/* Desktop 5-Column Boxless Table */}
          <div className="hidden md:block">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] border-collapse">
                <thead>
                  <tr className={CANVAS_THEAD_ROW}>
                    <th className={CANVAS_TH}>Guest &amp; Dept</th>
                    <th className={CANVAS_TH}>Hotel &amp; Room</th>
                    <th className={CANVAS_TH}>Stay Dates</th>
                    <th className={CANVAS_TH}>Status</th>
                    <th className={cn(CANVAS_TH, 'text-right')}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {paginatedItems.map((row) => {
                    const isExpanded = expandedId === row.id
                    const isOverdue =
                      row.checkOutDate < today &&
                      ['confirmed', 'checked_in'].includes(row.bookingStatus)
                    const roommate = findRoommate(row)
                    const directoryHotel = hotelMap.get(row.hotelName.toLowerCase())
                    const effectiveRate = row.nightlyRate ?? directoryHotel?.nightlyRate ?? 0
                    const stayNights = nightsBetween(row.checkInDate, row.checkOutDate)

                    return (
                      <RoomRowGroup
                        key={row.id}
                        row={row}
                        isExpanded={isExpanded}
                        isOverdue={isOverdue}
                        roommate={roommate}
                        directoryHotel={directoryHotel}
                        effectiveRate={effectiveRate}
                        stayNights={stayNights}
                        openMenuId={openMenuId}
                        menuContainerRef={menuContainerRef}
                        onToggleExpand={() =>
                          setExpandedId((curr) => (curr === row.id ? null : row.id))
                        }
                        onToggleMenu={() =>
                          setOpenMenuId((curr) => (curr === row.id ? null : row.id))
                        }
                        renderPrimaryStateCta={() => renderPrimaryStateCta(row)}
                        onEdit={() => {
                          setOpenMenuId(null)
                          onEdit(row)
                        }}
                        onExtend={() => {
                          setOpenMenuId(null)
                          onExtend(row)
                        }}
                        onDelete={() => {
                          setOpenMenuId(null)
                          onDelete(row)
                        }}
                        onDispatchVehicle={() => {
                          setOpenMenuId(null)
                          onDispatchVehicle({
                            allocationId: row.id,
                            personName: row.personName,
                            hotelName: row.hotelName,
                            pickupLocation: directoryHotel?.address || row.hotelName,
                          })
                        }}
                      />
                    )
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Mobile Stacked Hairline Rows */}
          <div className="divide-y divide-[color:var(--app-hairline)] border-y border-[color:var(--app-hairline)] md:hidden">
            {paginatedItems.map((row) => {
              const isExpanded = expandedId === row.id
              const isOverdue =
                row.checkOutDate < today && ['confirmed', 'checked_in'].includes(row.bookingStatus)
              const roommate = findRoommate(row)
              const directoryHotel = hotelMap.get(row.hotelName.toLowerCase())
              const effectiveRate = row.nightlyRate ?? directoryHotel?.nightlyRate ?? 0

              return (
                <div key={row.id} className="py-3.5">
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => setExpandedId((curr) => (curr === row.id ? null : row.id))}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault()
                        setExpandedId((curr) => (curr === row.id ? null : row.id))
                      }
                    }}
                    className="flex items-start justify-between gap-3"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="truncate text-[14px] font-medium text-[color:var(--app-text)]">
                          {row.personName}
                        </p>
                        <AllocationStatusBadge status={row.bookingStatus} />
                      </div>
                      <p className="mt-0.5 truncate text-[12px] text-[color:var(--app-muted)]">
                        {row.hotelName} · Room {row.roomNumber}
                        {row.occupancyType && row.occupancyType !== 'single'
                          ? ` (${row.occupancyType})`
                          : ''}
                      </p>
                      <p className="mt-1 text-[11.5px] tabular-nums text-[color:var(--app-muted)]">
                        {formatDate(row.checkInDate)} → {formatDate(row.checkOutDate)}
                        {isOverdue ? (
                          <span className="ml-1.5 font-medium text-red-500">· Overdue</span>
                        ) : null}
                      </p>
                    </div>
                    <ChevronRight
                      className={cn(
                        'mt-1 h-4 w-4 shrink-0 text-[color:var(--app-muted)] transition-transform',
                        isExpanded && 'rotate-90',
                      )}
                      strokeWidth={1.75}
                    />
                  </div>

                  <div className="mt-2.5 flex items-center justify-between gap-2">
                    {renderPrimaryStateCta(row)}
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onExtend(row)}
                        className="inline-flex h-7 items-center rounded-md border border-[color:var(--app-border)] px-2 text-[11.5px] font-medium text-[color:var(--app-text-secondary)]"
                      >
                        Extend
                      </button>
                      <button
                        type="button"
                        onClick={() => onEdit(row)}
                        className="inline-flex h-7 items-center rounded-md border border-[color:var(--app-border)] px-2 text-[11.5px] font-medium text-[color:var(--app-text-secondary)]"
                      >
                        Edit
                      </button>
                    </div>
                  </div>

                  {isExpanded ? (
                    <div className="mt-3 space-y-2 border-l-2 border-[color:var(--app-accent)] bg-[color:var(--app-surface-recessed)] p-3 text-[12px]">
                      <div className="flex flex-wrap gap-x-4 gap-y-1 text-[color:var(--app-text-secondary)]">
                        <span>Dept: {row.department ?? '—'}</span>
                        <span>Role: {row.roleTitle ?? '—'}</span>
                        {effectiveRate > 0 ? (
                          <span className="tabular-nums">
                            Rate: {formatCurrency(effectiveRate)}/n
                          </span>
                        ) : null}
                      </div>
                      {roommate ? (
                        <p className="text-emerald-600 dark:text-emerald-400">
                          Twin sharing with {roommate.personName}
                        </p>
                      ) : null}
                      {row.notes ? (
                        <p className="text-[color:var(--app-muted)]">Notes: {row.notes}</p>
                      ) : null}
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() =>
                            onDispatchVehicle({
                              allocationId: row.id,
                              personName: row.personName,
                              hotelName: row.hotelName,
                              pickupLocation: directoryHotel?.address || row.hotelName,
                            })
                          }
                          className="inline-flex h-7 items-center gap-1 rounded-md border border-[color:var(--app-border)] px-2 text-[11.5px] text-[color:var(--app-text)]"
                        >
                          <Car className="h-3 w-3" /> Dispatch Vehicle
                        </button>
                        <button
                          type="button"
                          onClick={() => onDelete(row)}
                          className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-[11.5px] text-red-500 hover:bg-red-500/10"
                        >
                          <Trash2 className="h-3 w-3" /> Delete
                        </button>
                      </div>
                    </div>
                  ) : null}
                </div>
              )
            })}
          </div>

          <TablePagination
            page={page}
            pageSize={pageSize}
            totalItems={totalItems}
            onPageChange={setPage}
            onPageSizeChange={setPageSize}
            itemLabel="allocations"
          />
        </>
      )}
    </div>
  )
}

function RoomRowGroup({
  row,
  isExpanded,
  isOverdue,
  roommate,
  directoryHotel,
  effectiveRate,
  stayNights,
  openMenuId,
  menuContainerRef,
  onToggleExpand,
  onToggleMenu,
  renderPrimaryStateCta,
  onEdit,
  onExtend,
  onDelete,
  onDispatchVehicle,
}: {
  row: HotelAllocation
  isExpanded: boolean
  isOverdue: boolean
  roommate: HotelAllocation | null
  directoryHotel: AccommodationHotel | undefined
  effectiveRate: number
  stayNights: number
  openMenuId: string | null
  menuContainerRef: React.RefObject<HTMLDivElement | null>
  onToggleExpand: () => void
  onToggleMenu: () => void
  renderPrimaryStateCta: () => React.ReactNode
  onEdit: () => void
  onExtend: () => void
  onDelete: () => void
  onDispatchVehicle: () => void
}) {
  const menuOpen = openMenuId === row.id

  return (
    <>
      <tr onClick={onToggleExpand} className={cn(CANVAS_ROW, 'cursor-pointer')}>
        <td className="px-3 py-3.5 align-middle">
          <div className="flex items-center gap-2 min-w-0">
            <ChevronRight
              className={cn(
                'h-3.5 w-3.5 shrink-0 text-[color:var(--app-muted)] transition-transform',
                isExpanded && 'rotate-90',
              )}
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <p className="truncate text-[13.5px] font-medium text-[color:var(--app-text)]">
                  {row.personName}
                </p>
                {row.occupancyType && row.occupancyType !== 'single' ? (
                  <span className="inline-flex items-center rounded border border-[color:var(--app-border)] px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-[color:var(--app-muted)]">
                    {row.occupancyType}
                  </span>
                ) : null}
              </div>
              <p className="mt-0.5 truncate text-[12px] text-[color:var(--app-muted)]">
                {[row.roleTitle, row.department].filter(Boolean).join(' · ') || 'Crew Member'}
              </p>
            </div>
          </div>
        </td>

        <td className="px-3 py-3.5 align-middle">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <p className="truncate text-[13px] font-medium text-[color:var(--app-text)]">
                {row.hotelName}
              </p>
              {!directoryHotel && !row.hotelId ? (
                <span
                  title="Hotel not linked to directory"
                  className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500"
                />
              ) : null}
            </div>
            <p className="mt-0.5 truncate text-[12px] tabular-nums text-[color:var(--app-muted)]">
              Room {row.roomNumber}
              {effectiveRate > 0 ? ` · ${formatCurrency(effectiveRate)}/night` : ''}
              {roommate ? ` · w/ ${roommate.personName}` : ''}
            </p>
          </div>
        </td>

        <td className="px-3 py-3.5 align-middle">
          <p className="text-[13px] tabular-nums text-[color:var(--app-text)]">
            {formatDate(row.checkInDate)} → {formatDate(row.checkOutDate)}
          </p>
          <p
            className={cn(
              'mt-0.5 text-[11.5px] tabular-nums',
              isOverdue ? 'font-medium text-red-500 dark:text-red-400' : 'text-[color:var(--app-muted)]',
            )}
          >
            {isOverdue
              ? 'Overdue checkout · Extra day risk'
              : `${stayNights} ${stayNights === 1 ? 'night' : 'nights'}`}
          </p>
        </td>

        <td className="px-3 py-3.5 align-middle">
          <AllocationStatusBadge status={row.bookingStatus} />
        </td>

        <td
          className="px-3 py-3.5 align-middle text-right"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="inline-flex items-center justify-end gap-1.5">
            {renderPrimaryStateCta()}

            <div className="relative" ref={menuOpen ? menuContainerRef : undefined}>
              <button
                type="button"
                onClick={onToggleMenu}
                aria-label={`More actions for ${row.personName}`}
                aria-expanded={menuOpen}
                className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-[color:var(--app-border)] text-[color:var(--app-muted)] transition-colors hover:bg-[color:var(--app-surface-hover)] hover:text-[color:var(--app-text)]"
              >
                <MoreVertical className="h-3.5 w-3.5" strokeWidth={1.75} />
              </button>

              {menuOpen ? (
                <div className="absolute right-0 top-[calc(100%+4px)] z-30 w-44 rounded-xl border border-[color:var(--app-border)] bg-[color:var(--app-surface-strong)] p-1 shadow-xl">
                  <button
                    type="button"
                    onClick={onExtend}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[12px] font-medium text-[color:var(--app-text)] transition-colors hover:bg-[color:var(--app-surface-hover)]"
                  >
                    <CalendarClock className="h-3.5 w-3.5 text-[color:var(--app-muted)]" />
                    <span>Extend Stay</span>
                  </button>
                  <button
                    type="button"
                    onClick={onDispatchVehicle}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[12px] font-medium text-[color:var(--app-text)] transition-colors hover:bg-[color:var(--app-surface-hover)]"
                  >
                    <Car className="h-3.5 w-3.5 text-[color:var(--app-muted)]" />
                    <span>Dispatch Vehicle</span>
                  </button>
                  <button
                    type="button"
                    onClick={onEdit}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[12px] font-medium text-[color:var(--app-text)] transition-colors hover:bg-[color:var(--app-surface-hover)]"
                  >
                    <Edit3 className="h-3.5 w-3.5 text-[color:var(--app-muted)]" />
                    <span>Edit Details</span>
                  </button>
                  <div className="my-1 border-t border-[color:var(--app-hairline)]" />
                  <button
                    type="button"
                    onClick={onDelete}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[12px] font-medium text-red-500 transition-colors hover:bg-red-500/10"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Delete Stay</span>
                  </button>
                </div>
              ) : null}
            </div>
          </div>
        </td>
      </tr>

      {isExpanded ? (
        <tr className={CANVAS_SUBROW}>
          <td colSpan={5} className="px-5 py-3.5">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="grid grid-cols-2 gap-x-8 gap-y-2 text-[12px] sm:grid-cols-4">
                <div>
                  <span className="text-[10.5px] uppercase tracking-wider text-[color:var(--app-muted)]">
                    Est. Stay Cost
                  </span>
                  <p className="mt-0.5 font-medium tabular-nums text-[color:var(--app-text)]">
                    {effectiveRate > 0 ? formatCurrency(stayNights * effectiveRate) : 'Tariff pending'}
                  </p>
                </div>
                <div>
                  <span className="text-[10.5px] uppercase tracking-wider text-[color:var(--app-muted)]">
                    Check-In / Out Log
                  </span>
                  <p className="mt-0.5 tabular-nums text-[color:var(--app-text-secondary)]">
                    {row.checkedOutAt
                      ? `Out ${formatTime(row.checkedOutAt)}`
                      : row.checkedInAt
                        ? `In ${formatTime(row.checkedInAt)}`
                        : 'Pending arrival'}
                  </p>
                </div>
                <div>
                  <span className="text-[10.5px] uppercase tracking-wider text-[color:var(--app-muted)]">
                    Roommates
                  </span>
                  <p className="mt-0.5 text-[color:var(--app-text-secondary)]">
                    {roommate ? roommate.personName : row.occupancyType === 'twin' ? 'Open twin slot' : 'Private room'}
                  </p>
                </div>
                <div>
                  <span className="text-[10.5px] uppercase tracking-wider text-[color:var(--app-muted)]">
                    Pickup Dispatch
                  </span>
                  <p className="mt-0.5 text-[color:var(--app-text-secondary)]">
                    {row.linkedTripId ? 'Trip Linked' : 'Not dispatched'}
                  </p>
                </div>
              </div>

              {row.notes ? (
                <p className="max-w-md text-[12px] text-[color:var(--app-text-secondary)]">
                  <span className="text-[color:var(--app-muted)]">Notes: </span>
                  {row.notes}
                </p>
              ) : null}
            </div>
          </td>
        </tr>
      ) : null}
    </>
  )
}

/* -------------------------------------------------------------------------- */
/*  Tab 2: Hotel Directory (Squarish Grid Cards, 6/Page, 1-Click Copy Phone)  */
/* -------------------------------------------------------------------------- */

export function HotelDirectoryTab({
  hotels,
  allocations,
  onAddHotel,
  onEditHotel,
}: {
  hotels: AccommodationHotel[]
  allocations: HotelAllocation[]
  onAddHotel: () => void
  onEditHotel: (hotel: AccommodationHotel) => void
}) {
  const [search, setSearch] = useState('')
  const [copiedId, setCopiedId] = useState<string | null>(null)

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return hotels
    return hotels.filter((h) =>
      `${h.hotelName} ${h.city} ${h.address} ${h.contactPerson ?? ''} ${h.contactNumber ?? ''}`
        .toLowerCase()
        .includes(q),
    )
  }, [hotels, search])

  const { page, pageSize, totalItems, paginatedItems, setPage, setPageSize } = usePagination({
    items: filtered,
    defaultPageSize: 6,
    resetKey: search.trim().toLowerCase(),
  })

  const activeOccupancyByHotel = useMemo(() => {
    const map = new Map<string, number>()
    for (const a of allocations) {
      if (!['confirmed', 'checked_in'].includes(a.bookingStatus)) continue
      const key = a.hotelName.toLowerCase()
      map.set(key, (map.get(key) ?? 0) + 1)
    }
    return map
  }, [allocations])

  const handleCopyPhone = async (hotel: AccommodationHotel) => {
    const phone = hotel.phone ?? hotel.contactNumber
    if (!phone) return
    try {
      await navigator.clipboard.writeText(phone)
      setCopiedId(hotel.id)
      setTimeout(() => setCopiedId((curr) => (curr === hotel.id ? null : curr)), 1800)
    } catch {
      setCopiedId(null)
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative w-full sm:w-72">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[color:var(--app-muted)]"
            strokeWidth={1.75}
            aria-hidden="true"
          />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setSearch('')
            }}
            placeholder="Search hotel, city, contact..."
            className={cn(FORM_INPUT, 'pl-8 pr-8')}
          />
          {search ? (
            <button
              type="button"
              onClick={() => setSearch('')}
              aria-label="Clear hotel search"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[color:var(--app-muted)] hover:text-[color:var(--app-text)]"
            >
              <X className="h-3.5 w-3.5" strokeWidth={1.75} />
            </button>
          ) : null}
        </div>

        <button type="button" onClick={onAddHotel} className={FORM_BTN_PRIMARY}>
          <Plus className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />
          <span>Add Hotel</span>
        </button>
      </div>

      {filtered.length === 0 ? (
        <div className="flex flex-col items-center gap-3">
          <EmptyState
            icon="domain"
            title={hotels.length === 0 ? 'No partner hotels added' : 'No matching hotels'}
            description="Add production hotels so pickup addresses and nightly rates sync automatically."
          />
          {hotels.length === 0 ? (
            <button type="button" onClick={onAddHotel} className={FORM_BTN_PRIMARY}>
              <Plus className="h-3.5 w-3.5" strokeWidth={2} />
              <span>Add Hotel</span>
            </button>
          ) : null}
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {paginatedItems.map((hotel) => {
              const activeCount = activeOccupancyByHotel.get(hotel.hotelName.toLowerCase()) ?? 0
              const phone = hotel.phone ?? hotel.contactNumber
              const isCopied = copiedId === hotel.id

              return (
                <div
                  key={hotel.id}
                  className="flex flex-col justify-between rounded-xl border border-[color:var(--app-border)] bg-[color:var(--app-surface)] p-4 transition-colors hover:bg-[color:var(--app-surface-hover)]"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <Building2
                            className="h-4 w-4 shrink-0 text-[color:var(--app-accent)]"
                            strokeWidth={1.75}
                            aria-hidden="true"
                          />
                          <h3 className="truncate text-[14.5px] font-semibold text-[color:var(--app-text)]">
                            {hotel.hotelName}
                          </h3>
                        </div>
                        <p className="mt-1 truncate text-[12px] text-[color:var(--app-muted)]">
                          {[hotel.city, hotel.address].filter(Boolean).join(' · ') || 'Address pending'}
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={() => onEditHotel(hotel)}
                        className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md border border-[color:var(--app-border)] px-2 text-[11.5px] font-medium text-[color:var(--app-text-secondary)] transition-colors hover:bg-[color:var(--app-surface-hover)] hover:text-[color:var(--app-text)]"
                      >
                        <Edit3 className="h-3 w-3" strokeWidth={1.75} />
                        <span>Edit</span>
                      </button>
                    </div>
                  </div>

                  <div className="mt-4 space-y-3 border-t border-[color:var(--app-hairline)] pt-3">
                    <div className="flex items-center justify-between text-[12px]">
                      <span className="text-[color:var(--app-muted)]">
                        {hotel.nightlyRate && hotel.nightlyRate > 0 ? (
                          <span className="font-medium tabular-nums text-[color:var(--app-text)]">
                            {formatCurrency(hotel.nightlyRate)} / night
                          </span>
                        ) : (
                          'Tariff unset'
                        )}
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-md bg-[color:var(--app-surface-recessed)] px-2 py-0.5 text-[11px] font-medium tabular-nums text-[color:var(--app-text-secondary)]">
                        <Users className="h-3 w-3 text-[color:var(--app-muted)]" />
                        {activeCount} {activeCount === 1 ? 'stay' : 'stays'}
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-2 text-[12px]">
                      <span className="truncate text-[color:var(--app-text-secondary)]">
                        {hotel.contactPerson ?? 'Front Desk'}
                        {phone ? ` · ${phone}` : ''}
                      </span>
                      {phone ? (
                        <button
                          type="button"
                          onClick={() => void handleCopyPhone(hotel)}
                          className="inline-flex h-6 shrink-0 items-center gap-1 rounded-md border border-[color:var(--app-border)] px-2 text-[11px] font-medium text-[color:var(--app-text-secondary)] hover:text-[color:var(--app-text)]"
                        >
                          {isCopied ? (
                            <>
                              <Check className="h-3 w-3 text-emerald-500" />
                              <span>Copied</span>
                            </>
                          ) : (
                            <>
                              <Phone className="h-3 w-3" />
                              <span>Copy</span>
                            </>
                          )}
                        </button>
                      ) : null}
                    </div>
                  </div>
                </div>
              )
            })}
          </div>

          <TablePagination
            page={page}
            pageSize={pageSize}
            pageSizeOptions={[6, 12, 24]}
            totalItems={totalItems}
            onPageChange={setPage}
            onPageSizeChange={setPageSize}
            itemLabel="hotels"
          />
        </>
      )}
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/*  Tab 3: Pickups & Reminders (50/50 Balanced Split w/ Dispatch + Check-In)  */
/* -------------------------------------------------------------------------- */

export function PickupsAndRemindersTab({
  allocations,
  reminders,
  travelSync,
  onDispatchVehicle,
  onUpdateStatus,
  isUpdatingId,
}: {
  allocations: HotelAllocation[]
  reminders: HotelReminder[]
  travelSync: TravelSyncItem[]
  onDispatchVehicle: (target: DispatchPickupTarget) => void
  onUpdateStatus: (allocation: HotelAllocation, nextStatus: BookingStatus) => void
  isUpdatingId: string | null
}) {
  const [reminderFilter, setReminderFilter] = useState<'all' | 'pending' | 'overdue'>('all')
  const [nowMs, setNowMs] = useState(() => Date.now())

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 60_000)
    return () => window.clearInterval(timer)
  }, [])

  const allocationById = useMemo(
    () => new Map(allocations.map((a) => [a.id, a])),
    [allocations],
  )
  const allocationByPersonHotel = useMemo(
    () =>
      new Map(
        allocations.map((a) => [
          `${a.personName.toLowerCase()}::${a.hotelName.toLowerCase()}`,
          a,
        ]),
      ),
    [allocations],
  )

  const actionReminders = useMemo(() => {
    return reminders
      .map((rem) => {
        const alloc = allocationById.get(rem.allocationId)
        if (!alloc) return null
        const dueMs = new Date(rem.reminderTime).getTime()
        const isOverdue =
          rem.status === 'pending' &&
          Number.isFinite(dueMs) &&
          dueMs < nowMs &&
          ['confirmed', 'checked_in'].includes(alloc.bookingStatus)
        return { rem, alloc, isOverdue }
      })
      .filter((entry): entry is { rem: HotelReminder; alloc: HotelAllocation; isOverdue: boolean } =>
        Boolean(entry),
      )
      .filter((entry) => {
        if (reminderFilter === 'pending') return entry.rem.status === 'pending'
        if (reminderFilter === 'overdue') return entry.isOverdue
        return true
      })
  }, [allocationById, nowMs, reminderFilter, reminders])

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      {/* Left 6 Cols: Travel Pickups */}
      <div className="min-w-0 lg:col-span-6">
        <div className="mb-3 flex items-center justify-between gap-2">
          <div>
            <h3 className="text-[14px] font-semibold text-[color:var(--app-text)]">
              Hotel &amp; Set Pickups
            </h3>
            <p className="text-[12px] text-[color:var(--app-muted)]">
              Dispatch fleet pickups directly to synced guest accommodations.
            </p>
          </div>
          <span className="rounded-md bg-[color:var(--app-surface-recessed)] px-2 py-0.5 text-[11px] font-medium tabular-nums text-[color:var(--app-muted)]">
            {travelSync.length}
          </span>
        </div>

        <TaperedDivider />

        {travelSync.length === 0 ? (
          <div className="py-10 text-center text-[13px] text-[color:var(--app-muted)]">
            No active guest pickups queued. Confirm or check in a room stay to generate pickup routes.
          </div>
        ) : (
          <div className="max-h-[460px] divide-y divide-[color:var(--app-hairline)] overflow-y-auto settings-scrollbar">
            {travelSync.map((item) => {
              const alloc =
                (item.allocation_id ? allocationById.get(item.allocation_id) : undefined) ??
                allocationByPersonHotel.get(
                  `${item.person_name.toLowerCase()}::${item.hotel_name.toLowerCase()}`,
                )
              const hasVehicle = Boolean(item.assigned_vehicle || alloc?.linkedTripId)

              return (
                <div
                  key={`${item.allocation_id ?? item.person_name}-${item.hotel_name}`}
                  className="flex flex-col gap-2.5 py-3.5 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="truncate text-[13.5px] font-medium text-[color:var(--app-text)]">
                        {item.person_name}
                      </p>
                      <StatusBadge
                        variant={hasVehicle ? 'active' : 'warning'}
                        label={item.assigned_vehicle ?? (alloc?.linkedTripId ? 'Dispatched' : 'Vehicle Pending')}
                      />
                    </div>
                    <p className="mt-1 truncate text-[12px] text-[color:var(--app-muted)]">
                      Pickup: {item.pickup_location || item.hotel_name} →{' '}
                      {item.drop_location || 'Set Location'}
                    </p>
                    <p className="mt-0.5 text-[11.5px] tabular-nums text-[color:var(--app-muted)]">
                      Call time: {item.call_time ?? 'Pending call sheet'}
                    </p>
                  </div>

                  {alloc ? (
                    <button
                      type="button"
                      onClick={() =>
                        onDispatchVehicle({
                          allocationId: alloc.id,
                          personName: item.person_name,
                          hotelName: item.hotel_name,
                          pickupLocation: item.pickup_location,
                          dropLocation: item.drop_location,
                          callTime: item.call_time,
                        })
                      }
                      className={cn(
                        'inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-[12px] font-medium transition-colors',
                        hasVehicle
                          ? 'border border-[color:var(--app-border)] text-[color:var(--app-text-secondary)] hover:bg-[color:var(--app-surface-hover)]'
                          : 'border border-[color:var(--app-accent-border)] bg-[color:var(--app-accent-soft)] text-[color:var(--app-accent-soft-text)] hover:brightness-110',
                      )}
                    >
                      <Car className="h-3.5 w-3.5" strokeWidth={1.75} />
                      <span>{hasVehicle ? 'Reassign' : 'Dispatch Vehicle'}</span>
                    </button>
                  ) : null}
                </div>
              )
            })}
          </div>
        )}
      </div>

      {/* Right 6 Cols: Actionable Stay Reminders */}
      <div className="relative min-w-0 lg:col-span-6 lg:border-l lg:border-[color:var(--app-hairline)] lg:pl-6">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-[14px] font-semibold text-[color:var(--app-text)]">
              Check-In &amp; Check-Out Queue
            </h3>
            <p className="text-[12px] text-[color:var(--app-muted)]">
              Confirm arrivals and departures directly from scheduled reminders.
            </p>
          </div>
          <div className="flex items-center gap-1">
            {(['all', 'pending', 'overdue'] as const).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setReminderFilter(f)}
                className={cn(
                  'h-7 rounded-md border px-2 text-[11px] font-medium capitalize transition-colors',
                  reminderFilter === f
                    ? 'border-[color:var(--app-accent-border)] bg-[color:var(--app-accent-soft)] text-[color:var(--app-accent-soft-text)]'
                    : 'border-[color:var(--app-border)] text-[color:var(--app-muted)] hover:text-[color:var(--app-text)]',
                )}
              >
                {f}
              </button>
            ))}
          </div>
        </div>

        <TaperedDivider />

        {actionReminders.length === 0 ? (
          <div className="py-10 text-center text-[13px] text-[color:var(--app-muted)]">
            No scheduled reminders match this filter.
          </div>
        ) : (
          <div className="max-h-[460px] divide-y divide-[color:var(--app-hairline)] overflow-y-auto settings-scrollbar">
            {actionReminders.map(({ rem, alloc, isOverdue }) => {
              const busy = isUpdatingId === alloc.id
              const isCheckin = rem.reminderType === 'checkin'
              const canAct =
                (isCheckin && alloc.bookingStatus === 'confirmed') ||
                (!isCheckin && ['confirmed', 'checked_in'].includes(alloc.bookingStatus))

              return (
                <div
                  key={rem.id}
                  className="flex flex-col gap-2 py-3.5 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="truncate text-[13.5px] font-medium text-[color:var(--app-text)]">
                        {alloc.personName} · {isCheckin ? 'Check-In Due' : 'Check-Out Due'}
                      </p>
                      <StatusBadge
                        variant={isOverdue ? 'flagged' : rem.status === 'sent' ? 'active' : 'pending'}
                        label={isOverdue ? 'Overdue' : rem.status === 'sent' ? 'Done' : 'Upcoming'}
                      />
                    </div>
                    <p className="mt-0.5 truncate text-[12px] text-[color:var(--app-muted)]">
                      {alloc.hotelName} · Room {alloc.roomNumber} · {formatDate(rem.reminderTime)} ·{' '}
                      {formatTime(rem.reminderTime)}
                    </p>
                  </div>

                  {canAct ? (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        onUpdateStatus(alloc, isCheckin ? 'checked_in' : 'checked_out')
                      }
                      className="inline-flex h-7 shrink-0 items-center rounded-md border border-[color:var(--app-border)] bg-[color:var(--app-surface)] px-2.5 text-[11.5px] font-medium text-[color:var(--app-text)] transition-colors hover:bg-[color:var(--app-surface-hover)] disabled:opacity-50"
                    >
                      {isCheckin ? 'Check In' : 'Confirm Checkout'}
                    </button>
                  ) : null}
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/*  Tab 4: Deduplicated Stay Alerts Grid                                      */
/* -------------------------------------------------------------------------- */

export function StayAlertsTab({
  alerts,
  allocations,
  onEditAllocation,
  onUpdateStatus,
  onAddHotel,
}: {
  alerts: AccommodationAlert[]
  allocations: HotelAllocation[]
  onEditAllocation: (allocation: HotelAllocation) => void
  onUpdateStatus: (allocation: HotelAllocation, nextStatus: BookingStatus) => void
  onAddHotel: () => void
}) {
  const allocationById = useMemo(
    () => new Map(allocations.map((a) => [a.id, a])),
    [allocations],
  )

  if (alerts.length === 0) {
    return (
      <EmptyState
        icon="check_circle"
        title="All accommodation signals are clear"
        description="Overlaps, missing hotel links, and overdue checkouts appear here automatically when detected."
      />
    )
  }

  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
      {alerts.map((alert, idx) => {
        const linked = alert.allocationId ? allocationById.get(alert.allocationId) : undefined
        const isCritical = alert.type === 'critical'

        return (
          <div
            key={alert.dedupKey ?? alert.id ?? `${alert.timestamp}-${idx}`}
            className={cn(
              'flex flex-col justify-between gap-3 border-l-2 bg-[color:var(--app-surface-recessed)] px-4 py-3.5',
              isCritical ? 'border-red-500' : 'border-amber-500/80',
            )}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <AlertTriangle
                    className={cn(
                      'h-4 w-4 shrink-0',
                      isCritical ? 'text-red-500' : 'text-amber-500',
                    )}
                    strokeWidth={1.75}
                  />
                  <StatusBadge
                    variant={isCritical ? 'flagged' : 'warning'}
                    label={isCritical ? 'Critical' : 'Warning'}
                  />
                  <span className="text-[11px] tabular-nums text-[color:var(--app-muted)]">
                    {timeAgo(alert.timestamp)}
                  </span>
                </div>
                <p className="mt-2 text-[13px] leading-relaxed text-[color:var(--app-text)]">
                  {alert.message}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {alert.alertType === 'missing_hotel' ? (
                <button
                  type="button"
                  onClick={onAddHotel}
                  className="inline-flex h-7 items-center rounded-md border border-[color:var(--app-border)] px-2.5 text-[11.5px] font-medium text-[color:var(--app-text)] hover:bg-[color:var(--app-surface-hover)]"
                >
                  Add to Directory
                </button>
              ) : null}

              {linked && alert.alertType === 'checkout_overdue' ? (
                <button
                  type="button"
                  onClick={() => onUpdateStatus(linked, 'checked_out')}
                  className="inline-flex h-7 items-center rounded-md border border-[color:var(--app-accent-border)] bg-[color:var(--app-accent-soft)] px-2.5 text-[11.5px] font-medium text-[color:var(--app-accent-soft-text)]"
                >
                  Check Out Guest
                </button>
              ) : null}

              {linked ? (
                <button
                  type="button"
                  onClick={() => onEditAllocation(linked)}
                  className="inline-flex h-7 items-center rounded-md border border-[color:var(--app-border)] px-2.5 text-[11.5px] font-medium text-[color:var(--app-text-secondary)] hover:text-[color:var(--app-text)]"
                >
                  Inspect Stay
                </button>
              ) : null}
            </div>
          </div>
        )
      })}
    </div>
  )
}
