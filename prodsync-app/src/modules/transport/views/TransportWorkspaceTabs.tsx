import { Fragment, useEffect, useMemo, useState } from 'react'
import {
  AlertTriangle,
  Bus,
  Car,
  Check,
  ChevronRight,
  Clock,
  Edit3,
  Fuel,
  LocateFixed,
  Maximize2,
  Navigation,
  Plus,
  Radio,
  RefreshCw,
  Route,
  ScanText,
  Search,
  Truck,
  X,
} from 'lucide-react'
import {
  CANVAS_ROW,
  CANVAS_SUBROW,
  CANVAS_TH,
  CANVAS_THEAD_ROW,
} from '@/components/shared/DepartmentCanvas'
import { EmptyState } from '@/components/system/SystemStates'
import { ModuleTabs, type ModuleTabItem } from '@/components/shared/ModuleTabs'
import { StatusBadge } from '@/components/shared/StatusBadge'
import { TablePagination } from '@/components/shared/TablePagination'
import { TaperedDivider } from '@/components/shared/TaperedDivider'
import { FORM_BTN_PRIMARY, FORM_BTN_SECONDARY, FORM_INPUT_CLASS as FORM_INPUT } from '@/components/shared/formClasses'
import type { MapProviderMode } from '@/config/map.config'
import { usePagination } from '@/hooks/usePagination'
import type {
  FuelLogUI,
  FuelOcrStatus,
  LiveTrackingMeta,
  LiveVehicleLocation,
  TransportAlert,
  TripFilters,
  TripUI,
  Vehicle,
  VehicleGpsStatus,
} from '@/modules/transport/types'
import { cn, formatCurrency, formatDate, formatTime, timeAgo } from '@/utils'
import { filterByGps, type MapGpsFilter } from '../live-tracking'
import { TransportTrackingMap, type LeafletFocusLocation } from './TransportTrackingMap'

function VehicleTypeGlyph({ vehicleType, className }: { vehicleType?: string; className?: string }) {
  const kind = (vehicleType ?? 'car').toLowerCase()
  if (kind.includes('bus') || kind.includes('caravan') || kind.includes('vanity')) {
    return <Bus className={cn('h-4 w-4', className)} strokeWidth={1.75} />
  }
  if (kind.includes('utility') || kind.includes('truck') || kind.includes('camera') || kind.includes('van')) {
    return <Truck className={cn('h-4 w-4', className)} strokeWidth={1.75} />
  }
  return <Car className={cn('h-4 w-4', className)} strokeWidth={1.75} />
}

function GpsStatusPill({ status }: { status?: VehicleGpsStatus }) {
  if (status === 'live') {
    return <StatusBadge variant="active" label="GPS Live" />
  }
  if (status === 'static') {
    return (
      <span className="inline-flex items-center gap-1 rounded-md border border-blue-500/25 bg-blue-500/10 px-2 py-0.5 text-[11px] font-medium text-blue-600 dark:text-blue-400">
        On Set (Static)
      </span>
    )
  }
  if (status === 'stale') {
    return <StatusBadge variant="warning" label="GPS Stale" />
  }
  if (status === 'denied') {
    return <StatusBadge variant="flagged" label="GPS Denied" />
  }
  return <StatusBadge variant="idle" label="Offline" />
}

function TripStatusPill({ status }: { status: TripUI['status'] }) {
  if (status === 'active') return <StatusBadge variant="active" label="En Route" />
  if (status === 'completed') return <StatusBadge variant="completed" label="Completed" />
  if (status === 'flagged') return <StatusBadge variant="flagged" label="Flagged" />
  if (status === 'planned') return <StatusBadge variant="info" label="Planned" />
  return <StatusBadge variant="idle" label="Cancelled" />
}

function OcrStatusPill({ status }: { status?: FuelOcrStatus }) {
  if (status === 'verified') return <StatusBadge variant="active" label="OCR Verified" />
  if (status === 'overridden') {
    return (
      <StatusBadge variant="warning" label="Overridden" />
    )
  }
  if (status === 'mismatch') return <StatusBadge variant="flagged" label="Mismatch" />
  if (status === 'unreadable') return <StatusBadge variant="warning" label="Unreadable" />
  return <StatusBadge variant="pending" label="Pending Audit" />
}

function formatElapsed(startIso: string, nowMs: number) {
  const start = new Date(startIso).getTime()
  if (!Number.isFinite(start)) return '0m'
  const totalMins = Math.max(0, Math.floor((nowMs - start) / 60_000))
  const hours = Math.floor(totalMins / 60)
  const mins = totalMins % 60
  return hours > 0 ? `${hours}h ${String(mins).padStart(2, '0')}m` : `${mins}m`
}

/* -------------------------------------------------------------------------- */
/*  Role-Adaptive Mobile-First Driver Cockpit                                 */
/* -------------------------------------------------------------------------- */

export function DriverCockpitView({
  assignedVehicle,
  activeTrip,
  trips,
  fuelLogs,
  streamMessage,
  onRefreshPresence,
  isRefreshingPresence,
  onStartTrip,
  onEndTrip,
  onLogFuel,
}: {
  assignedVehicle: Vehicle | null
  activeTrip: TripUI | null
  trips: TripUI[]
  fuelLogs: FuelLogUI[]
  streamMessage: string
  onRefreshPresence: () => void
  isRefreshingPresence: boolean
  onStartTrip: (vehicle: Vehicle) => void
  onEndTrip: (trip: TripUI) => void
  onLogFuel: (vehicle: Vehicle, trip?: TripUI | null) => void
}) {
  const [driverTab, setDriverTab] = useState<'trips' | 'fuel'>('trips')
  const [nowMs, setNowMs] = useState(() => Date.now())

  useEffect(() => {
    if (!activeTrip) return
    const timer = window.setInterval(() => setNowMs(Date.now()), 30_000)
    return () => window.clearInterval(timer)
  }, [activeTrip])

  const tripsPagination = usePagination({ items: trips, defaultPageSize: 5, resetKey: 'driver-trips' })
  const fuelPagination = usePagination({ items: fuelLogs, defaultPageSize: 5, resetKey: 'driver-fuel' })

  const driverTabs: readonly ModuleTabItem<'trips' | 'fuel'>[] = [
    { id: 'trips', label: 'My Trips & Pickups', icon: Route, badge: trips.length },
    { id: 'fuel', label: 'My Fuel Logs', icon: Fuel, badge: fuelLogs.length },
  ]

  return (
    <div className="space-y-5">
      {/* Assigned Vehicle & 1-Tap Trip / GPS Zone */}
      <TaperedDivider />
      <div className="flex flex-col gap-4 py-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-medium uppercase tracking-[0.14em] text-[color:var(--app-muted)]">
              Assigned Vehicle
            </span>
            <GpsStatusPill status={assignedVehicle?.gpsStatus ?? (activeTrip ? 'live' : 'offline')} />
            {activeTrip ? (
              <span className="inline-flex items-center gap-1 rounded-md border border-[color:var(--app-accent-border)] bg-[color:var(--app-accent-soft)] px-2 py-0.5 text-[11px] font-medium text-[color:var(--app-accent-soft-text)]">
                <Clock className="h-3 w-3" />
                On Trip · {formatElapsed(activeTrip.startTime, nowMs)}
              </span>
            ) : null}
          </div>

          <div className="flex items-center gap-2">
            <VehicleTypeGlyph
              vehicleType={assignedVehicle?.vehicleType}
              className="shrink-0 text-[color:var(--app-accent)]"
            />
            <h2 className="truncate text-[18px] font-semibold text-[color:var(--app-text)]">
              {assignedVehicle ? assignedVehicle.name : 'No vehicle assigned yet'}
            </h2>
          </div>

          <p className="text-[12.5px] text-[color:var(--app-muted)]">
            {assignedVehicle
              ? `${assignedVehicle.registrationNumber ?? 'Plate pending'} · ${(assignedVehicle.vehicleType ?? 'car').replace(/_/g, ' ')} · Odometer ${(assignedVehicle.lastOdometer ?? 0).toLocaleString()} km`
              : 'Ask the Transport Captain to assign your unit before starting a trip.'}
          </p>
          {activeTrip ? (
            <p className="text-[12px] text-[color:var(--app-text-secondary)]">
              Route: {activeTrip.origin ?? 'Start Base'} → {activeTrip.destination ?? 'In progress'} ·{' '}
              <span className="text-[color:var(--app-muted)]">{streamMessage}</span>
            </p>
          ) : null}
        </div>

        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          {assignedVehicle ? (
            <button
              type="button"
              disabled={isRefreshingPresence}
              onClick={onRefreshPresence}
              className={FORM_BTN_SECONDARY}
            >
              <RefreshCw
                className={cn('h-3.5 w-3.5', isRefreshingPresence && 'animate-spin')}
                strokeWidth={1.75}
              />
              <span>Ping Location</span>
            </button>
          ) : null}

          {assignedVehicle ? (
            <button
              type="button"
              onClick={() => onLogFuel(assignedVehicle, activeTrip)}
              className={FORM_BTN_SECONDARY}
            >
              <Fuel className="h-3.5 w-3.5" strokeWidth={1.75} />
              <span>Log Fuel</span>
            </button>
          ) : null}

          {activeTrip ? (
            <button
              type="button"
              onClick={() => onEndTrip(activeTrip)}
              className={FORM_BTN_PRIMARY}
            >
              <Check className="h-3.5 w-3.5" strokeWidth={2} />
              <span>End Trip</span>
            </button>
          ) : assignedVehicle ? (
            <button
              type="button"
              onClick={() => onStartTrip(assignedVehicle)}
              className={FORM_BTN_PRIMARY}
            >
              <Navigation className="h-3.5 w-3.5" strokeWidth={2} />
              <span>Start Trip</span>
            </button>
          ) : null}
        </div>
      </div>
      <TaperedDivider />

      <ModuleTabs
        tabs={driverTabs}
        activeTab={driverTab}
        onChange={setDriverTab}
        ariaLabel="Driver workspace"
        idPrefix="driver-transport"
      />

      {driverTab === 'trips' ? (
        trips.length === 0 ? (
          <EmptyState
            icon="route"
            title="No trips logged yet"
            description="Assigned pickups and your completed trip history appear here."
          />
        ) : (
          <div className="space-y-3">
            <div className="divide-y divide-[color:var(--app-hairline)] border-y border-[color:var(--app-hairline)]">
              {tripsPagination.paginatedItems.map((trip) => (
                <div key={trip.id} className="flex flex-col gap-2 py-3.5 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[13.5px] font-medium text-[color:var(--app-text)]">
                        {trip.origin ?? 'Pickup'} → {trip.destination ?? 'Drop pending'}
                      </span>
                      <TripStatusPill status={trip.status} />
                    </div>
                    <p className="mt-0.5 text-[12px] tabular-nums text-[color:var(--app-muted)]">
                      {formatDate(trip.startTime)} · {formatTime(trip.startTime)} ·{' '}
                      {trip.distanceKm > 0 ? `${trip.distanceKm} km` : trip.purpose ?? 'Shuttle'}
                    </p>
                  </div>
                  {trip.status === 'active' ? (
                    <button
                      type="button"
                      onClick={() => onEndTrip(trip)}
                      className={cn(FORM_BTN_PRIMARY, 'h-8 px-3 text-[12px]')}
                    >
                      Wrap Trip
                    </button>
                  ) : null}
                </div>
              ))}
            </div>
            <TablePagination
              page={tripsPagination.page}
              pageSize={tripsPagination.pageSize}
              totalItems={tripsPagination.totalItems}
              onPageChange={tripsPagination.setPage}
              onPageSizeChange={tripsPagination.setPageSize}
              itemLabel="trips"
            />
          </div>
        )
      ) : fuelLogs.length === 0 ? (
        <EmptyState
          icon="local_gas_station"
          title="No fuel receipts submitted"
          description="Use Log Fuel to upload pump receipts and auto-scan amounts."
        />
      ) : (
        <div className="space-y-3">
          <div className="divide-y divide-[color:var(--app-hairline)] border-y border-[color:var(--app-hairline)]">
            {fuelPagination.paginatedItems.map((log) => (
              <div key={log.id} className="flex flex-col gap-2 py-3.5 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[13.5px] font-medium tabular-nums text-[color:var(--app-text)]">
                      {log.liters} L · {log.cost != null ? formatCurrency(log.cost) : 'Cost pending'}
                    </span>
                    <OcrStatusPill status={log.ocrStatus} />
                  </div>
                  <p className="mt-0.5 text-[12px] tabular-nums text-[color:var(--app-muted)]">
                    {formatDate(log.logDate)}
                    {log.odometerReading ?? log.odometerKm
                      ? ` · Odometer ${(log.odometerReading ?? log.odometerKm)?.toLocaleString()} km`
                      : ''}
                    {log.calculatedMileage ? ` · ${log.calculatedMileage} km/L` : ''}
                  </p>
                </div>
              </div>
            ))}
          </div>
          <TablePagination
            page={fuelPagination.page}
            pageSize={fuelPagination.pageSize}
            totalItems={fuelPagination.totalItems}
            onPageChange={fuelPagination.setPage}
            onPageSizeChange={fuelPagination.setPageSize}
            itemLabel="fuel logs"
          />
        </div>
      )}
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/*  Tab 1: Live Map + Fleet Presence + Paginated Roster Table                 */
/* -------------------------------------------------------------------------- */

export function LiveMapAndFleetTab({
  projectId,
  canManage = true,
  vehicles,
  liveLocations,
  liveMeta,
  trackingLoading,
  activeTrips,
  leafletFocusLocation,
  mapModeOverride,
  focusedVehicleId: controlledFocusedVehicleId,
  mapFilter: controlledMapFilter,
  onChangeMapFilter,
  onFocusVehicle,
  onFitAll,
  onAttachMapSlot,
  onChangeMapMode,
  onExpandMap,
  onStartTrip,
  onEndTrip,
  onLogFuel,
  onEditVehicle,
  onAddVehicle,
}: {
  projectId?: string
  /** Others can look, and the server would refuse them anything else. */
  canManage?: boolean
  vehicles: Vehicle[]
  liveLocations: LiveVehicleLocation[]
  liveMeta: LiveTrackingMeta | null
  trackingLoading: boolean
  activeTrips: TripUI[]
  leafletFocusLocation: LeafletFocusLocation | null
  mapModeOverride: MapProviderMode
  focusedVehicleId?: string | null
  mapFilter?: MapGpsFilter
  onChangeMapFilter?: (filter: MapGpsFilter) => void
  onFocusVehicle?: (id: string | null) => void
  onFitAll?: () => void
  onAttachMapSlot?: (slot: HTMLDivElement | null) => void
  onChangeMapMode: (mode: MapProviderMode) => void
  onExpandMap: () => void
  onStartTrip: (vehicle: Vehicle) => void
  onEndTrip: (trip: TripUI) => void
  onLogFuel: (vehicle: Vehicle, trip?: TripUI | null) => void
  onEditVehicle: (vehicle: Vehicle) => void
  onAddVehicle: () => void
}) {
  const [localMapFilter, setLocalMapFilter] = useState<MapGpsFilter>('all')
  const mapFilter = controlledMapFilter ?? localMapFilter
  const setMapFilter = onChangeMapFilter ?? setLocalMapFilter
  const [localFocusedVehicleId, setLocalFocusedVehicleId] = useState<string | null>(null)
  const [fitAllSignal, setFitAllSignal] = useState(0)
  const focusedVehicleId = controlledFocusedVehicleId !== undefined ? controlledFocusedVehicleId : localFocusedVehicleId
  const setFocusedVehicleId = onFocusVehicle ?? setLocalFocusedVehicleId
  const [presenceSearch, setPresenceSearch] = useState('')
  const [rosterSearch, setRosterSearch] = useState('')
  const [rosterStatus, setRosterStatus] = useState<'all' | 'transit' | 'idle' | 'maintenance'>('all')

  const activeTripByVehicle = useMemo(() => {
    const map = new Map<string, TripUI>()
    activeTrips.forEach((t) => map.set(t.vehicleId, t))
    return map
  }, [activeTrips])

  const liveByVehicle = useMemo(() => {
    const map = new Map<string, LiveVehicleLocation>()
    liveLocations.forEach((loc) => map.set(loc.vehicleId, loc))
    return map
  }, [liveLocations])

  const mapLocations = useMemo(() => filterByGps(liveLocations, mapFilter), [liveLocations, mapFilter])

  const filteredPresenceVehicles = useMemo(() => {
    const q = presenceSearch.trim().toLowerCase()
    const list = q
      ? vehicles.filter((v) =>
          `${v.name} ${v.registrationNumber ?? ''} ${v.assignedDriverName ?? ''} ${v.vehicleType}`
            .toLowerCase()
            .includes(q),
        )
      : vehicles

    return [...list].sort((a, b) => {
      const aLive = liveByVehicle.has(a.id) ? 1 : 0
      const bLive = liveByVehicle.has(b.id) ? 1 : 0
      if (aLive !== bLive) return bLive - aLive
      return a.name.localeCompare(b.name)
    })
  }, [liveByVehicle, presenceSearch, vehicles])

  const filteredRoster = useMemo(() => {
    const q = rosterSearch.trim().toLowerCase()
    return vehicles.filter((v) => {
      const onTrip = activeTripByVehicle.has(v.id)
      const effectiveStatus = onTrip ? 'transit' : v.status
      if (rosterStatus !== 'all' && effectiveStatus !== rosterStatus) return false
      if (!q) return true
      return `${v.name} ${v.registrationNumber ?? ''} ${v.assignedDriverName ?? ''} ${v.vehicleType} ${v.baseLocation ?? ''}`
        .toLowerCase()
        .includes(q)
    })
  }, [activeTripByVehicle, rosterSearch, rosterStatus, vehicles])

  const rosterPagination = usePagination({
    items: filteredRoster,
    defaultPageSize: 5,
    resetKey: `${rosterSearch.trim().toLowerCase()}|${rosterStatus}`,
  })

  return (
    <div className="space-y-6">
      {/* Top Row: Squarish Map (8 cols) + Right Fleet Presence Panel (4 cols) */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className="min-w-0 space-y-2.5 lg:col-span-8">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="inline-flex h-7 items-center gap-1.5 rounded-md border border-[color:var(--app-border)] bg-[color:var(--app-surface)] px-2.5 text-[11px] font-medium text-[color:var(--app-text-secondary)]">
                <Radio
                  className={cn(
                    'h-3 w-3',
                    activeTrips.length > 0 ? 'text-[color:var(--app-accent)]' : 'text-[color:var(--app-muted)]',
                  )}
                />
                {activeTrips.length > 0 && liveMeta?.provider === 'mapbox' && mapModeOverride !== 'osm'
                  ? 'Mapbox GL Active'
                  : 'OpenStreetMap'}
              </span>

              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'live', label: 'En Route' },
                  { id: 'static', label: 'Static' },
                  { id: 'stale', label: 'Stale' },
                ] as const
              ).map((chip) => (
                <button
                  key={chip.id}
                  type="button"
                  onClick={() => {
                    setMapFilter(chip.id)
                    setFocusedVehicleId(null)
                  }}
                  className={cn(
                    'h-7 rounded-md border px-2.5 text-[11.5px] font-medium transition-colors',
                    mapFilter === chip.id
                      ? 'border-[color:var(--app-accent-border)] bg-[color:var(--app-accent-soft)] text-[color:var(--app-accent-soft-text)]'
                      : 'border-[color:var(--app-border)] bg-[color:var(--app-surface)] text-[color:var(--app-muted)] hover:text-[color:var(--app-text)]',
                  )}
                >
                  {chip.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setFocusedVehicleId(null)
                  setFitAllSignal((c) => c + 1)
                  onFitAll?.()
                }}
                className={cn(FORM_BTN_SECONDARY, 'h-7 px-2.5 text-[11.5px]')}
              >
                <LocateFixed className="h-3.5 w-3.5" />
                <span>Fit All</span>
              </button>

              {liveMeta?.mapEnabled ? (
                <button
                  type="button"
                  onClick={() =>
                    onChangeMapMode(mapModeOverride === 'osm' ? 'auto' : 'osm')
                  }
                  className={cn(FORM_BTN_SECONDARY, 'h-7 px-2.5 text-[11.5px]')}
                >
                  {mapModeOverride === 'osm' ? 'Auto GL' : 'Force OSM'}
                </button>
              ) : null}

              <button
                type="button"
                onClick={onExpandMap}
                className={cn(FORM_BTN_SECONDARY, 'h-7 px-2.5 text-[11.5px]')}
              >
                <Maximize2 className="h-3.5 w-3.5" />
                <span>Expand Map</span>
              </button>
            </div>
          </div>

          {onAttachMapSlot ? (
            <div ref={onAttachMapSlot} className="h-[380px] w-full sm:h-[420px]" />
          ) : (
            <TransportTrackingMap
              projectId={projectId}
              liveLocations={mapLocations}
              liveMeta={liveMeta}
              loading={trackingLoading}
              hasActiveTrips={activeTrips.length > 0}
              leafletFocusLocation={leafletFocusLocation}
              mapModeOverride={mapModeOverride}
              focusedVehicleId={focusedVehicleId}
              fitAllSignal={fitAllSignal}
              heightClassName="h-[380px] sm:h-[420px]"
              onSelectVehicle={(id) => setFocusedVehicleId(id)}
            />
          )}
        </div>

        {/* Right 4-Col Fleet Presence & Telemetry Panel */}
        <aside className="flex min-w-0 flex-col lg:col-span-4 lg:border-l lg:border-[color:var(--app-hairline)] lg:pl-5">
          <div className="mb-2.5 flex items-center justify-between gap-2">
            <div>
              <h3 className="text-[14px] font-semibold text-[color:var(--app-text)]">
                Fleet Telemetry
              </h3>
              <p className="text-[11.5px] text-[color:var(--app-muted)]">
                Click any pinned vehicle to center the map.
              </p>
            </div>
            <span className="rounded-md bg-[color:var(--app-surface-recessed)] px-2 py-0.5 text-[11px] font-medium tabular-nums text-[color:var(--app-muted)]">
              {liveLocations.length}/{vehicles.length}
            </span>
          </div>

          <div className="relative mb-2.5">
            <Search
              className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[color:var(--app-muted)]"
              strokeWidth={1.75}
            />
            <input
              type="text"
              value={presenceSearch}
              onChange={(e) => setPresenceSearch(e.target.value)}
              placeholder="Filter fleet or driver..."
              className={cn(FORM_INPUT, 'h-8 pl-8 text-[12.5px]')}
            />
          </div>

          <div className="h-[330px] divide-y divide-[color:var(--app-hairline)] overflow-y-auto border-y border-[color:var(--app-hairline)] settings-scrollbar sm:h-[368px]">
            {filteredPresenceVehicles.length === 0 ? (
              <div className="py-10 text-center text-[12.5px] text-[color:var(--app-muted)]">
                No matching vehicles found.
              </div>
            ) : (
              filteredPresenceVehicles.map((vehicle) => {
                const live = liveByVehicle.get(vehicle.id)
                const isSelected = focusedVehicleId === vehicle.id
                const gpsStatus = live?.gpsStatus ?? vehicle.gpsStatus ?? 'offline'

                return (
                  <button
                    key={vehicle.id}
                    type="button"
                    disabled={!live}
                    onClick={() => {
                      if (live) setFocusedVehicleId(vehicle.id)
                    }}
                    className={cn(
                      'flex w-full items-start justify-between gap-2 px-2 py-3 text-left transition-colors',
                      live ? 'cursor-pointer hover:bg-[color:var(--app-surface-hover)]' : 'cursor-default opacity-75',
                      isSelected && 'bg-[color:var(--app-accent-soft)]',
                    )}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <VehicleTypeGlyph
                          vehicleType={vehicle.vehicleType}
                          className="h-3.5 w-3.5 shrink-0 text-[color:var(--app-accent)]"
                        />
                        <span className="truncate text-[13px] font-medium text-[color:var(--app-text)]">
                          {vehicle.name}
                        </span>
                      </div>
                      <p className="mt-0.5 truncate text-[11.5px] text-[color:var(--app-muted)]">
                        {vehicle.assignedDriverName ?? 'Unassigned'}
                        {vehicle.registrationNumber ? ` · ${vehicle.registrationNumber}` : ''}
                      </p>
                      <p className="mt-1 text-[11px] tabular-nums text-[color:var(--app-muted)]">
                        {live
                          ? `${live.speedKph ? `${Math.round(live.speedKph)} km/h` : 'Stationary'} · ${timeAgo(live.capturedAt)}${live.isActiveTrip && live.distanceRemainingKm != null ? ` · ${live.distanceRemainingKm} km left` : ''}`
                          : vehicle.lastPingAt
                            ? `Last ping ${timeAgo(vehicle.lastPingAt)}`
                            : 'Awaiting GPS ping'}
                      </p>
                    </div>
                    <GpsStatusPill status={gpsStatus} />
                  </button>
                )
              })
            )}
          </div>
        </aside>
      </div>

      <TaperedDivider />

      {/* Bottom Zone: Paginated 6-Column Fleet Roster */}
      <div className="space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-full sm:w-64">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[color:var(--app-muted)]"
                strokeWidth={1.75}
              />
              <input
                type="text"
                value={rosterSearch}
                onChange={(e) => setRosterSearch(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') setRosterSearch('')
                }}
                placeholder="Search vehicle, plate, driver..."
                className={cn(FORM_INPUT, 'pl-8 pr-8')}
              />
              {rosterSearch ? (
                <button
                  type="button"
                  onClick={() => setRosterSearch('')}
                  aria-label="Clear vehicle search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[color:var(--app-muted)]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center gap-1">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'transit', label: 'In Transit' },
                  { id: 'idle', label: 'Idle' },
                  { id: 'maintenance', label: 'Maintenance' },
                ] as const
              ).map((pill) => (
                <button
                  key={pill.id}
                  type="button"
                  onClick={() => setRosterStatus(pill.id)}
                  className={cn(
                    'h-8 rounded-lg border px-2.5 text-[12px] font-medium transition-colors',
                    rosterStatus === pill.id
                      ? 'border-[color:var(--app-accent-border)] bg-[color:var(--app-accent-soft)] text-[color:var(--app-accent-soft-text)]'
                      : 'border-[color:var(--app-border)] bg-[color:var(--app-surface)] text-[color:var(--app-muted)] hover:text-[color:var(--app-text)]',
                  )}
                >
                  {pill.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {filteredRoster.length === 0 ? (
          <div className="flex flex-col items-center gap-3">
            <EmptyState
              icon="directions_car"
              title={vehicles.length === 0 ? 'No vehicles registered' : 'No matching vehicles'}
              description="Add unit vehicles, camera vans, or artist cars to begin live tracking."
            />
            {vehicles.length === 0 && canManage ? (
              <button type="button" onClick={onAddVehicle} className={FORM_BTN_PRIMARY}>
                <Plus className="h-3.5 w-3.5" strokeWidth={2} />
                <span>Add Vehicle</span>
              </button>
            ) : null}
          </div>
        ) : (
          <>
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full min-w-[760px] border-collapse">
                <thead>
                  <tr className={CANVAS_THEAD_ROW}>
                    <th className={CANVAS_TH}>Vehicle &amp; Type</th>
                    <th className={CANVAS_TH}>Driver</th>
                    <th className={CANVAS_TH}>Status</th>
                    <th className={CANVAS_TH}>GPS Presence</th>
                    <th className={cn(CANVAS_TH, 'text-right')}>Odometer &amp; Base</th>
                    {canManage ? <th className={cn(CANVAS_TH, 'text-right')}>Actions</th> : null}
                  </tr>
                </thead>
                <tbody>
                  {rosterPagination.paginatedItems.map((vehicle) => {
                    const activeTrip = activeTripByVehicle.get(vehicle.id)
                    const live = liveByVehicle.get(vehicle.id)
                    const gpsStatus = live?.gpsStatus ?? vehicle.gpsStatus ?? 'offline'

                    return (
                      <tr key={vehicle.id} className={CANVAS_ROW}>
                        <td className="px-3 py-3.5 align-middle">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <VehicleTypeGlyph
                              vehicleType={vehicle.vehicleType}
                              className="shrink-0 text-[color:var(--app-accent)]"
                            />
                            <div className="min-w-0">
                              <p className="truncate text-[13.5px] font-medium text-[color:var(--app-text)]">
                                {vehicle.name}
                              </p>
                              <p className="mt-0.5 truncate text-[12px] capitalize text-[color:var(--app-muted)]">
                                {vehicle.vehicleType.replace(/_/g, ' ')}
                                {vehicle.registrationNumber ? ` · ${vehicle.registrationNumber}` : ''}
                              </p>
                            </div>
                          </div>
                        </td>

                        <td className="px-3 py-3.5 align-middle text-[13px] text-[color:var(--app-text-secondary)]">
                          {vehicle.assignedDriverName ?? 'Unassigned'}
                        </td>

                        <td className="px-3 py-3.5 align-middle">
                          <StatusBadge
                            variant={activeTrip ? 'active' : vehicle.status === 'maintenance' ? 'warning' : vehicle.status === 'exception' ? 'flagged' : 'pending'}
                            label={activeTrip ? 'In Transit' : vehicle.status}
                          />
                        </td>

                        <td className="px-3 py-3.5 align-middle">
                          <GpsStatusPill status={gpsStatus} />
                        </td>

                        <td className="px-3 py-3.5 align-middle text-right">
                          <p className="text-[13px] tabular-nums text-[color:var(--app-text)]">
                            {(vehicle.lastOdometer ?? 0).toLocaleString()} km
                          </p>
                          <p className="mt-0.5 truncate text-[11.5px] text-[color:var(--app-muted)]">
                            {vehicle.baseLocation ?? 'Base pending'}
                          </p>
                        </td>

                        {canManage ? <td className="px-3 py-3.5 align-middle text-right">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            {activeTrip ? (
                              <button
                                type="button"
                                onClick={() => onEndTrip(activeTrip)}
                                className="inline-flex h-7 items-center rounded-md border border-[color:var(--app-accent-border)] bg-[color:var(--app-accent-soft)] px-2.5 text-[11.5px] font-medium text-[color:var(--app-accent-soft-text)]"
                              >
                                End Trip
                              </button>
                            ) : (
                              <button
                                type="button"
                                disabled={vehicle.status === 'maintenance'}
                                onClick={() => onStartTrip(vehicle)}
                                className="inline-flex h-7 items-center rounded-md border border-[color:var(--app-border)] px-2.5 text-[11.5px] font-medium text-[color:var(--app-text)] hover:bg-[color:var(--app-surface-hover)] disabled:opacity-40"
                              >
                                Start Trip
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => onLogFuel(vehicle, activeTrip ?? null)}
                              title="Log fuel"
                              className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-[color:var(--app-border)] text-[color:var(--app-muted)] hover:text-[color:var(--app-text)]"
                            >
                              <Fuel className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onEditVehicle(vehicle)}
                              title="Edit vehicle"
                              className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-[color:var(--app-border)] text-[color:var(--app-muted)] hover:text-[color:var(--app-text)]"
                            >
                              <Edit3 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </td> : null}
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Roster List */}
            <div className="divide-y divide-[color:var(--app-hairline)] border-y border-[color:var(--app-hairline)] md:hidden">
              {rosterPagination.paginatedItems.map((vehicle) => {
                const activeTrip = activeTripByVehicle.get(vehicle.id)
                const live = liveByVehicle.get(vehicle.id)
                return (
                  <div key={vehicle.id} className="space-y-2 py-3.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-[14px] font-medium text-[color:var(--app-text)]">
                          {vehicle.name}
                        </p>
                        <p className="mt-0.5 text-[12px] text-[color:var(--app-muted)]">
                          {vehicle.assignedDriverName ?? 'Unassigned'} · {vehicle.registrationNumber ?? vehicle.vehicleType}
                        </p>
                      </div>
                      <GpsStatusPill status={live?.gpsStatus ?? vehicle.gpsStatus ?? 'offline'} />
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[12px] tabular-nums text-[color:var(--app-muted)]">
                        Odo {(vehicle.lastOdometer ?? 0).toLocaleString()} km
                      </span>
                      {canManage ? <div className="flex items-center gap-1.5">
                        {activeTrip ? (
                          <button
                            type="button"
                            onClick={() => onEndTrip(activeTrip)}
                            className="inline-flex h-7 items-center rounded-md border border-[color:var(--app-accent-border)] bg-[color:var(--app-accent-soft)] px-2.5 text-[11.5px] font-medium text-[color:var(--app-accent-soft-text)]"
                          >
                            End Trip
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={vehicle.status === 'maintenance'}
                            onClick={() => onStartTrip(vehicle)}
                            className="inline-flex h-7 items-center rounded-md border border-[color:var(--app-border)] px-2.5 text-[11.5px] font-medium text-[color:var(--app-text)] disabled:opacity-40"
                          >
                            Start Trip
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onLogFuel(vehicle, activeTrip ?? null)}
                          className="inline-flex h-7 items-center rounded-md border border-[color:var(--app-border)] px-2 text-[11.5px] text-[color:var(--app-muted)]"
                        >
                          Fuel
                        </button>
                        <button
                          type="button"
                          onClick={() => onEditVehicle(vehicle)}
                          className="inline-flex h-7 items-center rounded-md border border-[color:var(--app-border)] px-2 text-[11.5px] text-[color:var(--app-muted)]"
                        >
                          Edit
                        </button>
                      </div> : null}
                    </div>
                  </div>
                )
              })}
            </div>

            <TablePagination
              page={rosterPagination.page}
              pageSize={rosterPagination.pageSize}
              totalItems={rosterPagination.totalItems}
              onPageChange={rosterPagination.setPage}
              onPageSizeChange={rosterPagination.setPageSize}
              itemLabel="vehicles"
            />
          </>
        )}
      </div>
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/*  Tab 2: Paginated Trip History (Click-to-Expand Tier-3 Subrow)             */
/* -------------------------------------------------------------------------- */

export function TripHistoryTab({
  canManage,
  trips,
  fuelLogs,
  filters,
  onChangeFilters,
  onStartTrip,
  onEndTrip,
}: {
  canManage: boolean
  trips: TripUI[]
  fuelLogs: FuelLogUI[]
  filters: TripFilters
  onChangeFilters: (next: TripFilters) => void
  onStartTrip: () => void
  onEndTrip: (trip: TripUI) => void
}) {
  const [search, setSearch] = useState('')
  const [expandedTripId, setExpandedTripId] = useState<string | null>(null)

  const fuelByTrip = useMemo(() => {
    const map = new Map<string, { liters: number; cost: number }>()
    fuelLogs.forEach((f) => {
      if (!f.tripId) return
      const curr = map.get(f.tripId) ?? { liters: 0, cost: 0 }
      curr.liters += f.liters
      curr.cost += f.cost ?? 0
      map.set(f.tripId, curr)
    })
    return map
  }, [fuelLogs])

  const filteredTrips = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return trips
    return trips.filter((t) =>
      `${t.vehicleName} ${t.driverName ?? ''} ${t.origin ?? ''} ${t.destination ?? ''} ${t.purpose ?? ''}`
        .toLowerCase()
        .includes(q),
    )
  }, [search, trips])

  const { page, pageSize, totalItems, paginatedItems, setPage, setPageSize } = usePagination({
    items: filteredTrips,
    defaultPageSize: 5,
    resetKey: `${search.trim().toLowerCase()}|${filters.status ?? ''}|${filters.dateFrom ?? ''}|${filters.dateTo ?? ''}`,
  })

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[color:var(--app-muted)]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search vehicle, driver, route..."
              className={cn(FORM_INPUT, 'pl-8')}
            />
          </div>

          <div className="flex flex-wrap items-center gap-1">
            {(['', 'active', 'completed', 'flagged'] as const).map((status) => (
              <button
                key={status || 'all'}
                type="button"
                onClick={() => onChangeFilters({ ...filters, status })}
                className={cn(
                  'h-8 rounded-lg border px-2.5 text-[12px] font-medium transition-colors',
                  (filters.status ?? '') === status
                    ? 'border-[color:var(--app-accent-border)] bg-[color:var(--app-accent-soft)] text-[color:var(--app-accent-soft-text)]'
                    : 'border-[color:var(--app-border)] bg-[color:var(--app-surface)] text-[color:var(--app-muted)] hover:text-[color:var(--app-text)]',
                )}
              >
                {status === '' ? 'All' : status === 'active' ? 'En Route' : status.charAt(0).toUpperCase() + status.slice(1)}
              </button>
            ))}
          </div>

          <input
            type="date"
            aria-label="Filter from date"
            value={filters.dateFrom ?? ''}
            onChange={(e) => onChangeFilters({ ...filters, dateFrom: e.target.value || undefined })}
            className={cn(FORM_INPUT, 'w-36')}
          />
          <input
            type="date"
            aria-label="Filter to date"
            value={filters.dateTo ?? ''}
            onChange={(e) => onChangeFilters({ ...filters, dateTo: e.target.value || undefined })}
            className={cn(FORM_INPUT, 'w-36')}
          />
        </div>

        {canManage ? <button type="button" onClick={onStartTrip} className={FORM_BTN_PRIMARY}>
          <Navigation className="h-3.5 w-3.5" strokeWidth={1.75} />
          <span>Start Trip</span>
        </button> : null}
      </div>

      {filteredTrips.length === 0 ? (
        <EmptyState
          icon="route"
          title="No trips found"
          description="Dispatch a vehicle trip or widen your date/status filters."
        />
      ) : (
        <>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[780px] border-collapse">
              <thead>
                <tr className={CANVAS_THEAD_ROW}>
                  <th className={CANVAS_TH}>Vehicle &amp; Started</th>
                  <th className={CANVAS_TH}>Driver</th>
                  <th className={CANVAS_TH}>Route</th>
                  <th className={cn(CANVAS_TH, 'text-right')}>Distance &amp; Time</th>
                  <th className={CANVAS_TH}>Status</th>
                  <th className={cn(CANVAS_TH, 'text-right')}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {paginatedItems.map((trip) => {
                  const isExpanded = expandedTripId === trip.id
                  const tripFuel = fuelByTrip.get(trip.id)
                  const accomMeta = trip.metadata?.source === 'accommodation_dispatch' ? trip.metadata : null

                  return (
                    <Fragment key={trip.id}>
                      <tr
                        onClick={() => setExpandedTripId((curr) => (curr === trip.id ? null : trip.id))}
                        className={cn(CANVAS_ROW, 'cursor-pointer')}
                      >
                        <td className="px-3 py-3.5 align-middle">
                          <div className="flex items-center gap-2">
                            <ChevronRight
                              className={cn(
                                'h-3.5 w-3.5 shrink-0 text-[color:var(--app-muted)] transition-transform',
                                isExpanded && 'rotate-90',
                              )}
                            />
                            <div className="min-w-0">
                              <p className="truncate text-[13.5px] font-medium text-[color:var(--app-text)]">
                                {trip.vehicleName}
                              </p>
                              <p className="mt-0.5 text-[11.5px] tabular-nums text-[color:var(--app-muted)]">
                                {formatDate(trip.startTime)} · {formatTime(trip.startTime)}
                              </p>
                            </div>
                          </div>
                        </td>

                        <td className="px-3 py-3.5 align-middle text-[13px] text-[color:var(--app-text-secondary)]">
                          {trip.driverName ?? 'Assigned driver'}
                        </td>

                        <td className="px-3 py-3.5 align-middle">
                          <p className="max-w-[260px] truncate text-[13px] text-[color:var(--app-text)]">
                            {trip.origin ?? trip.startLocation?.address ?? 'Start'} →{' '}
                            {trip.status === 'active'
                              ? 'In Transit'
                              : trip.destination ?? trip.endLocation?.address ?? 'Pending'}
                          </p>
                          {trip.purpose ? (
                            <p className="mt-0.5 truncate text-[11.5px] text-[color:var(--app-muted)]">
                              {trip.purpose}
                            </p>
                          ) : null}
                        </td>

                        <td className="px-3 py-3.5 align-middle text-right">
                          <p className="text-[13px] font-medium tabular-nums text-[color:var(--app-text)]">
                            {trip.distanceKm > 0 ? `${trip.distanceKm} km` : '—'}
                          </p>
                          <p className="mt-0.5 text-[11.5px] tabular-nums text-[color:var(--app-muted)]">
                            {trip.durationLabel}
                          </p>
                        </td>

                        <td className="px-3 py-3.5 align-middle">
                          <TripStatusPill status={trip.status} />
                        </td>

                        <td
                          className="px-3 py-3.5 align-middle text-right"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {trip.status === 'active' && canManage ? (
                            <button
                              type="button"
                              onClick={() => onEndTrip(trip)}
                              className="inline-flex h-7 items-center rounded-md border border-[color:var(--app-accent-border)] bg-[color:var(--app-accent-soft)] px-2.5 text-[11.5px] font-medium text-[color:var(--app-accent-soft-text)]"
                            >
                              End Trip
                            </button>
                          ) : (
                            <span className="text-[11.5px] text-[color:var(--app-muted)]">
                              {trip.efficiencyFlag}
                            </span>
                          )}
                        </td>
                      </tr>

                      {isExpanded ? (
                        <tr className={CANVAS_SUBROW}>
                          <td colSpan={6} className="px-5 py-3.5">
                            <div className="grid grid-cols-2 gap-4 text-[12px] sm:grid-cols-4">
                              <div>
                                <span className="text-[10.5px] uppercase tracking-wider text-[color:var(--app-muted)]">
                                  Odometer Window
                                </span>
                                <p className="mt-0.5 tabular-nums text-[color:var(--app-text)]">
                                  {trip.startOdometerKm != null ? `${trip.startOdometerKm} km` : '—'} →{' '}
                                  {trip.endOdometerKm != null ? `${trip.endOdometerKm} km` : 'Active'}
                                </p>
                              </div>
                              <div>
                                <span className="text-[10.5px] uppercase tracking-wider text-[color:var(--app-muted)]">
                                  Fuel Logged
                                </span>
                                <p className="mt-0.5 tabular-nums text-[color:var(--app-text-secondary)]">
                                  {tripFuel
                                    ? `${tripFuel.liters.toFixed(1)} L · ${formatCurrency(tripFuel.cost)}`
                                    : 'None linked'}
                                </p>
                              </div>
                              <div>
                                <span className="text-[10.5px] uppercase tracking-wider text-[color:var(--app-muted)]">
                                  Boundary / Abnormality
                                </span>
                                <p className="mt-0.5 text-[color:var(--app-text-secondary)]">
                                  {trip.outstationFlag ? 'Outstation' : 'Within geofence'} · Score{' '}
                                  {trip.abnormalityScore}
                                </p>
                              </div>
                              <div>
                                <span className="text-[10.5px] uppercase tracking-wider text-[color:var(--app-muted)]">
                                  Linked Pickup
                                </span>
                                <p className="mt-0.5 text-[color:var(--app-text-secondary)]">
                                  {accomMeta
                                    ? `${String(accomMeta.hotelName ?? '')} (${String(accomMeta.person_name ?? '')})`
                                    : 'Standard dispatch'}
                                </p>
                              </div>
                            </div>
                          </td>
                        </tr>
                      ) : null}
                    </Fragment>
                  )
                })}
              </tbody>
            </table>
          </div>

          <TablePagination
            page={page}
            pageSize={pageSize}
            totalItems={totalItems}
            onPageChange={setPage}
            onPageSizeChange={setPageSize}
            itemLabel="trips"
          />
        </>
      )}
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/*  Tab 3: Paginated Fuel & OCR Audit Ledger                                  */
/* -------------------------------------------------------------------------- */

export function FuelAuditTab({
  canManage = true,
  fuelLogs,
  onLogFuel,
  onInspectLog,
}: {
  canManage?: boolean
  fuelLogs: FuelLogUI[]
  onLogFuel: () => void
  onInspectLog: (log: FuelLogUI) => void
}) {
  const [search, setSearch] = useState('')
  const [ocrFilter, setOcrFilter] = useState<'all' | FuelOcrStatus>('all')

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return fuelLogs.filter((log) => {
      if (ocrFilter !== 'all' && (log.ocrStatus ?? 'pending') !== ocrFilter) return false
      if (!q) return true
      return `${log.vehicleName} ${log.loggedByName ?? ''} ${log.notes ?? ''} ${(log.anomalyFlags ?? []).join(' ')}`
        .toLowerCase()
        .includes(q)
    })
  }, [fuelLogs, ocrFilter, search])

  const { page, pageSize, totalItems, paginatedItems, setPage, setPageSize } = usePagination({
    items: filtered,
    defaultPageSize: 5,
    resetKey: `${search.trim().toLowerCase()}|${ocrFilter}`,
  })

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[color:var(--app-muted)]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search vehicle, driver, anomalies..."
              className={cn(FORM_INPUT, 'pl-8')}
            />
          </div>

          <div className="flex flex-wrap items-center gap-1">
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'pending', label: 'Pending' },
                { id: 'verified', label: 'Verified' },
                { id: 'mismatch', label: 'Mismatch' },
                { id: 'unreadable', label: 'Unreadable' },
                { id: 'overridden', label: 'Overridden' },
              ] as const
            ).map((chip) => (
              <button
                key={chip.id}
                type="button"
                onClick={() => setOcrFilter(chip.id)}
                className={cn(
                  'h-8 rounded-lg border px-2.5 text-[12px] font-medium transition-colors',
                  ocrFilter === chip.id
                    ? 'border-[color:var(--app-accent-border)] bg-[color:var(--app-accent-soft)] text-[color:var(--app-accent-soft-text)]'
                    : 'border-[color:var(--app-border)] bg-[color:var(--app-surface)] text-[color:var(--app-muted)] hover:text-[color:var(--app-text)]',
                )}
              >
                {chip.label}
              </button>
            ))}
          </div>
        </div>

        {canManage ? <button type="button" onClick={onLogFuel} className={FORM_BTN_PRIMARY}>
          <Fuel className="h-3.5 w-3.5" strokeWidth={1.75} />
          <span>Log Fuel</span>
        </button> : null}
      </div>

      {filtered.length === 0 ? (
        <div className="flex flex-col items-center gap-3">
          <EmptyState
            icon="local_gas_station"
            title="No fuel audit logs"
            description="Uploaded receipts, OCR discrepancies, and mileage validations appear here."
          />
          {canManage ? <button type="button" onClick={onLogFuel} className={FORM_BTN_PRIMARY}>
            <Fuel className="h-3.5 w-3.5" />
            <span>Log Fuel</span>
          </button> : null}
        </div>
      ) : (
        <>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[780px] border-collapse">
              <thead>
                <tr className={CANVAS_THEAD_ROW}>
                  <th className={CANVAS_TH}>Vehicle &amp; Date</th>
                  <th className={CANVAS_TH}>Logged By</th>
                  <th className={cn(CANVAS_TH, 'text-right')}>Volume &amp; Cost</th>
                  <th className={cn(CANVAS_TH, 'text-right')}>Odometer &amp; km/L</th>
                  <th className={CANVAS_TH}>OCR &amp; Fraud Audit</th>
                  <th className={cn(CANVAS_TH, 'text-right')}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {paginatedItems.map((log) => (
                  <tr
                    key={log.id}
                    onClick={() => onInspectLog(log)}
                    className={cn(CANVAS_ROW, 'cursor-pointer')}
                  >
                    <td className="px-3 py-3.5 align-middle">
                      <p className="text-[13.5px] font-medium text-[color:var(--app-text)]">
                        {log.vehicleName}
                      </p>
                      <p className="mt-0.5 text-[11.5px] tabular-nums text-[color:var(--app-muted)]">
                        {formatDate(log.logDate)} · {log.fuelType ?? 'diesel'}
                      </p>
                    </td>

                    <td className="px-3 py-3.5 align-middle text-[13px] text-[color:var(--app-text-secondary)]">
                      {log.loggedByName ?? 'Driver'}
                    </td>

                    <td className="px-3 py-3.5 align-middle text-right">
                      <p className="text-[13.5px] font-medium tabular-nums text-[color:var(--app-text)]">
                        {log.cost != null ? formatCurrency(log.cost) : '—'}
                      </p>
                      <p className="mt-0.5 text-[11.5px] tabular-nums text-[color:var(--app-muted)]">
                        {log.liters} L
                      </p>
                    </td>

                    <td className="px-3 py-3.5 align-middle text-right">
                      <p className="text-[13px] tabular-nums text-[color:var(--app-text)]">
                        {log.odometerReading ?? log.odometerKm
                          ? `${(log.odometerReading ?? log.odometerKm)?.toLocaleString()} km`
                          : '—'}
                      </p>
                      <p className="mt-0.5 text-[11.5px] tabular-nums text-[color:var(--app-muted)]">
                        {log.calculatedMileage || log.actualMileage
                          ? `${log.calculatedMileage ?? log.actualMileage} km/L`
                          : 'Baseline pending'}
                      </p>
                    </td>

                    <td className="px-3 py-3.5 align-middle">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <OcrStatusPill status={log.ocrStatus} />
                        {log.anomalyFlags?.includes('DUPLICATE_RECEIPT') ? (
                          <StatusBadge variant="flagged" label="Duplicate Receipt" />
                        ) : null}
                        {log.anomalyFlags?.includes('IMPOSSIBLE_MILEAGE') ? (
                          <StatusBadge variant="warning" label="Abnormal km/L" />
                        ) : null}
                      </div>
                    </td>

                    <td
                      className="px-3 py-3.5 align-middle text-right"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        onClick={() => onInspectLog(log)}
                        className="inline-flex h-7 items-center gap-1.5 rounded-md border border-[color:var(--app-border)] px-2.5 text-[11.5px] font-medium text-[color:var(--app-text)] hover:bg-[color:var(--app-surface-hover)]"
                      >
                        <ScanText className="h-3.5 w-3.5 text-[color:var(--app-accent)]" />
                        <span>Inspect Receipt</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <TablePagination
            page={page}
            pageSize={pageSize}
            totalItems={totalItems}
            onPageChange={setPage}
            onPageSizeChange={setPageSize}
            itemLabel="fuel logs"
          />
        </>
      )}
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/*  Tab 4: Squarish Transport Alerts Grid                                     */
/* -------------------------------------------------------------------------- */

export function TransportAlertsTab({
  alerts,
  fuelLogs,
  onInspectFuelLog,
  onResolve,
  isResolving,
  onJumpToLiveMap,
  onJumpToTrips,
}: {
  alerts: TransportAlert[]
  fuelLogs: FuelLogUI[]
  onInspectFuelLog: (log: FuelLogUI) => void
  onResolve: (alertId: string) => void
  isResolving: boolean
  onJumpToLiveMap: () => void
  onJumpToTrips: () => void
}) {
  const [severityFilter, setSeverityFilter] = useState<'all' | 'critical' | 'warning'>('all')
  const fuelMap = useMemo(() => new Map(fuelLogs.map((l) => [l.id, l])), [fuelLogs])

  const filtered = useMemo(() => {
    if (severityFilter === 'all') return alerts
    return alerts.filter((a) => a.severity === severityFilter)
  }, [alerts, severityFilter])

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-1.5">
        {(['all', 'critical', 'warning'] as const).map((level) => (
          <button
            key={level}
            type="button"
            onClick={() => setSeverityFilter(level)}
            className={cn(
              'h-8 rounded-lg border px-2.5 text-[12px] font-medium capitalize transition-colors',
              severityFilter === level
                ? 'border-[color:var(--app-accent-border)] bg-[color:var(--app-accent-soft)] text-[color:var(--app-accent-soft-text)]'
                : 'border-[color:var(--app-border)] bg-[color:var(--app-surface)] text-[color:var(--app-muted)] hover:text-[color:var(--app-text)]',
            )}
          >
            {level}
          </button>
        ))}
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          icon="check_circle"
          title="No transport anomalies"
          description="Duplicate receipts, odometer rollbacks, and geofence departures trigger here automatically."
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {filtered.map((alert) => {
            const linkedFuel = alert.fuelLogId ? fuelMap.get(alert.fuelLogId) : undefined
            const isCritical = alert.severity === 'critical'

            return (
              <div
                key={alert.id}
                className={cn(
                  'flex flex-col justify-between gap-3 border-l-2 bg-[color:var(--app-surface-recessed)] px-4 py-3.5',
                  isCritical ? 'border-red-500' : 'border-warn-fill/80',
                )}
              >
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <AlertTriangle
                      className={cn('h-4 w-4 shrink-0', isCritical ? 'text-red-500' : 'text-warn')}
                      strokeWidth={1.75}
                    />
                    <StatusBadge
                      variant={isCritical ? 'flagged' : 'warning'}
                      label={alert.alertType.replace(/_/g, ' ')}
                    />
                    <span className="text-[11px] tabular-nums text-[color:var(--app-muted)]">
                      {timeAgo(alert.triggeredAt)}
                    </span>
                  </div>
                  <p className="mt-2 text-[13.5px] font-medium text-[color:var(--app-text)]">
                    {alert.title}
                  </p>
                  <p className="mt-1 text-[12.5px] leading-relaxed text-[color:var(--app-muted)]">
                    {alert.message}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {linkedFuel ? (
                    <button
                      type="button"
                      onClick={() => onInspectFuelLog(linkedFuel)}
                      className="inline-flex h-7 items-center gap-1 rounded-md border border-[color:var(--app-accent-border)] bg-[color:var(--app-accent-soft)] px-2.5 text-[11.5px] font-medium text-[color:var(--app-accent-soft-text)]"
                    >
                      <ScanText className="h-3.5 w-3.5" />
                      <span>Inspect Receipt</span>
                    </button>
                  ) : alert.tripId ? (
                    <button
                      type="button"
                      onClick={onJumpToTrips}
                      className="inline-flex h-7 items-center rounded-md border border-[color:var(--app-border)] px-2.5 text-[11.5px] font-medium text-[color:var(--app-text)]"
                    >
                      View Trip
                    </button>
                  ) : null}

                  <button
                    type="button"
                    onClick={onJumpToLiveMap}
                    className="inline-flex h-7 items-center rounded-md border border-[color:var(--app-border)] px-2.5 text-[11.5px] font-medium text-[color:var(--app-text-secondary)] hover:text-[color:var(--app-text)]"
                  >
                    Open Live Map
                  </button>

                  <button
                    type="button"
                    disabled={isResolving}
                    onClick={() => onResolve(alert.id)}
                    className="inline-flex h-7 items-center gap-1 rounded-md border border-[color:var(--app-border)] px-2.5 text-[11.5px] font-medium text-[color:var(--app-text-secondary)] hover:text-[color:var(--app-text)] disabled:opacity-40"
                  >
                    <Check className="h-3.5 w-3.5" />
                    <span>Resolve</span>
                  </button>
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
