import { useMemo, useState } from 'react'
import { ArrowRight, MapPin, Pencil, Plus, Search, Trash2, X } from 'lucide-react'
import { AppSelect } from '@/components/shared/AppSelect'
import { StatusBadge } from '@/components/shared/StatusBadge'
import { TablePagination } from '@/components/shared/TablePagination'
import { FORM_BTN_PRIMARY, FORM_INPUT_CLASS } from '@/components/shared/formClasses'
import { EmptyState } from '@/components/system/SystemStates'
import { usePagination } from '@/hooks/usePagination'
import { cn } from '@/utils'
import type { LocationRecord, LocationRiskLevel, LocationStatus } from '../types'
import {
  labelizeLocationText,
  locationStatusVariant,
  riskStatusVariant,
} from '../utils/exifGps'
import { LocationCardThumbnail } from './LocationPreviewMap'

type StatusFilterValue = 'all' | LocationStatus
type RiskFilterValue = 'all' | LocationRiskLevel

const STATUS_FILTER_PILLS: Array<{ value: StatusFilterValue; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'shoot_ready', label: 'Shoot Ready' },
  { value: 'permissions_pending', label: 'Permissions Pending' },
  { value: 'recce_complete', label: 'Recce' },
  { value: 'draft', label: 'Draft' },
  { value: 'completed', label: 'Completed' },
]

export function LocationsPlayCardGrid({
  locations,
  canManage,
  onSelectLocation,
  onCreateLocation,
  onEditLocation,
  onDeleteLocation,
}: {
  locations: LocationRecord[]
  canManage: boolean
  onSelectLocation: (locationId: string) => void
  onCreateLocation: () => void
  onEditLocation: (location: LocationRecord) => void
  onDeleteLocation: (location: LocationRecord) => void
}) {
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<StatusFilterValue>('all')
  const [riskFilter, setRiskFilter] = useState<RiskFilterValue>('all')

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return locations.filter((item) => {
      if (statusFilter !== 'all' && item.status !== statusFilter) return false
      if (riskFilter !== 'all' && item.riskLevel !== riskFilter) return false
      if (!q) return true
      return `${item.name} ${item.address} ${item.locationType}`
        .toLowerCase()
        .includes(q)
    })
  }, [locations, riskFilter, search, statusFilter])

  const {
    page,
    pageSize,
    totalItems,
    paginatedItems,
    setPage,
    setPageSize,
  } = usePagination({
    items: filtered,
    defaultPageSize: 8,
    resetKey: `${search.trim().toLowerCase()}|${statusFilter}|${riskFilter}`,
  })

  if (locations.length === 0) {
    return (
      <div className="py-12">
        <EmptyState
          icon="map"
          title="No production locations yet"
          description="Scout your first location using GPS capture, geotagged photos, or address search."
        />
        {canManage ? (
          <div className="mt-4 flex justify-center">
            <button type="button" onClick={onCreateLocation} className={FORM_BTN_PRIMARY}>
              <Plus className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
              <span>Add Location</span>
            </button>
          </div>
        ) : null}
      </div>
    )
  }

  return (
    <div className="space-y-5">
      {/* Inline Index Filter Strip */}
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
              placeholder="Search location, city, address..."
              aria-label="Search locations"
              className={cn(FORM_INPUT_CLASS, 'pl-8 pr-8')}
            />
            {search ? (
              <button
                type="button"
                onClick={() => setSearch('')}
                aria-label="Clear location search"
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-[color:var(--app-muted)] hover:text-[color:var(--app-text)]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            ) : null}
          </div>

          <AppSelect
            size="sm"
            value={riskFilter}
            onChange={(value) => setRiskFilter(value as RiskFilterValue)}
            ariaLabel="Filter by risk level"
            className="w-36"
            options={[
              { value: 'all', label: 'All Risks' },
              { value: 'low', label: 'Low Risk' },
              { value: 'medium', label: 'Medium Risk' },
              { value: 'high', label: 'High Risk' },
            ]}
          />
        </div>

        <div className="no-scrollbar flex items-center gap-1 overflow-x-auto rounded-lg border border-[color:var(--app-border)] bg-[color:var(--app-surface)] p-0.5">
          {STATUS_FILTER_PILLS.map((pill) => {
            const active = statusFilter === pill.value
            return (
              <button
                key={pill.value}
                type="button"
                onClick={() => setStatusFilter(pill.value)}
                className={cn(
                  'h-7 shrink-0 rounded-md px-2.5 text-[11.5px] font-medium transition-colors',
                  active
                    ? 'bg-[color:var(--app-accent-soft)] text-[color:var(--app-accent-soft-text)]'
                    : 'text-[color:var(--app-muted)] hover:text-[color:var(--app-text)]',
                )}
              >
                {pill.label}
              </button>
            )
          })}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="py-12 text-center">
          <p className="text-sm font-medium text-[color:var(--app-text)]">
            No locations match your current filters
          </p>
          <button
            type="button"
            onClick={() => {
              setSearch('')
              setStatusFilter('all')
              setRiskFilter('all')
            }}
            className="mt-2.5 inline-flex h-8 items-center rounded-lg border border-[color:var(--app-border)] px-3 text-xs font-medium text-[color:var(--app-text)] hover:bg-[color:var(--app-surface-muted)]"
          >
            Reset Filters
          </button>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {paginatedItems.map((location) => {
              const readinessScore = location.readiness?.readinessScore ?? 0
              const readinessPct = Math.round((readinessScore / 4) * 100)
              const approvedPermits = location.metrics.approvedPermissionCount
              const totalPermits = location.metrics.permissionCount

              return (
                <article
                  key={location.id}
                  onClick={() => onSelectLocation(location.id)}
                  className="group flex cursor-pointer flex-col overflow-hidden rounded-xl border border-[color:var(--app-border)] bg-[color:var(--app-surface-strong)] transition-colors hover:border-[color:var(--app-border-strong)]"
                >
                  {/* 16:10 Play-Card Frame + Max 2 Overlay Badges */}
                  <div className="relative aspect-[16/10] w-full overflow-hidden border-b border-[color:var(--app-hairline)] bg-[color:var(--app-surface)]">
                    <LocationCardThumbnail
                      name={location.name}
                      coverPhotoUrl={location.coverPhotoUrl}
                      latitude={location.latitude}
                      longitude={location.longitude}
                      locationType={location.locationType}
                    />
                    <div className="pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between gap-2 p-2.5">
                      <StatusBadge
                        variant={locationStatusVariant(location.status)}
                        label={labelizeLocationText(location.status)}
                      />
                      <StatusBadge
                        variant={riskStatusVariant(location.riskLevel)}
                        label={`${labelizeLocationText(location.riskLevel)}`}
                      />
                    </div>
                  </div>

                  {/* Compact Metadata Body */}
                  <div className="flex flex-1 flex-col justify-between p-3.5">
                    <div className="min-w-0">
                      <h3
                        title={location.name}
                        className="truncate text-[14px] font-semibold tracking-tight text-[color:var(--app-text)] group-hover:text-[color:var(--app-accent-soft-text)]"
                      >
                        {location.name}
                      </h3>
                      <p className="mt-1 flex items-center gap-1 truncate text-[12px] text-[color:var(--app-muted)]">
                        <MapPin className="h-3 w-3 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                        <span className="truncate">
                          {location.address || labelizeLocationText(location.locationType)}
                        </span>
                      </p>
                    </div>

                    <div className="mt-3 grid grid-cols-3 divide-x divide-[color:var(--app-hairline)] border-y border-[color:var(--app-hairline)] py-2 text-[11px] tabular-nums">
                      <div className="pr-2">
                        <span className="block text-[color:var(--app-muted)]">Readiness</span>
                        <span className="font-semibold text-[color:var(--app-text)]">{readinessPct}%</span>
                      </div>
                      <div className="px-2">
                        <span className="block text-[color:var(--app-muted)]">Permits</span>
                        <span className="font-semibold text-[color:var(--app-text)]">
                          {approvedPermits}/{totalPermits}
                        </span>
                      </div>
                      <div className="pl-2 text-right">
                        <span className="block text-[color:var(--app-muted)]">Photos</span>
                        <span className="font-semibold text-[color:var(--app-text)]">
                          {location.metrics.mediaCount}
                        </span>
                      </div>
                    </div>

                    {/* Action Row */}
                    <div
                      className="mt-2.5 flex items-center justify-between gap-2"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        onClick={() => onSelectLocation(location.id)}
                        className="inline-flex h-7 items-center gap-1 text-[12px] font-medium text-[color:var(--app-text)] transition-colors hover:text-[color:var(--app-accent-soft-text)]"
                      >
                        <span>Details</span>
                        <ArrowRight className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
                      </button>

                      {canManage ? (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => onEditLocation(location)}
                            aria-label={`Edit ${location.name}`}
                            className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-[color:var(--app-border)] text-[color:var(--app-muted)] transition-colors hover:bg-[color:var(--app-surface-muted)] hover:text-[color:var(--app-text)]"
                          >
                            <Pencil className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteLocation(location)}
                            aria-label={`Delete ${location.name}`}
                            className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-[color:var(--app-border)] text-[color:var(--app-muted)] transition-colors hover:border-red-500/40 hover:bg-[color:var(--app-danger-soft)] hover:text-red-500 dark:hover:text-red-400"
                          >
                            <Trash2 className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
                          </button>
                        </div>
                      ) : null}
                    </div>
                  </div>
                </article>
              )
            })}
          </div>

          {locations.length > 8 ? (
            <TablePagination
              page={page}
              pageSize={pageSize}
              totalItems={totalItems}
              onPageChange={setPage}
              onPageSizeChange={(next) => {
                setPageSize(next)
                setPage(1)
              }}
              pageSizeOptions={[8, 12, 24]}
              itemLabel="locations"
            />
          ) : null}
        </>
      )}
    </div>
  )
}
