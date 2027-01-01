import { useCallback, useLayoutEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'
import { AlertTriangle, Fuel, MapPin, Navigation, Plus, Route } from 'lucide-react'
import { OpenKpiStrip, OperationalAlertBanner } from '@/components/shared/DepartmentCanvas'
import { EmptyState, ErrorState } from '@/components/system/SystemStates'
import { ModuleTabs, type ModuleTabItem } from '@/components/shared/ModuleTabs'
import { PageHeader } from '@/components/shared/PageHeader'
import { ScreenplayFilterBanner } from '@/components/shared/ScreenplayFilterBanner'
import { TaperedDivider } from '@/components/shared/TaperedDivider'
import { FORM_BTN_PRIMARY, FORM_BTN_SECONDARY } from '@/components/shared/formClasses'
import type { MapProviderMode } from '@/config/map.config'
import { useProjectUser } from '@/features/projects/useProjectUser'
import { useResolvedProjectContext } from '@/features/projects/useResolvedProjectContext'
import { getCurrentDeviceLocation } from '@/modules/transport/location-intelligence'
import { useTransportData } from '@/modules/transport/hooks/useTransportData'
import { useTransportLiveTracking } from '@/modules/transport/hooks/useTransportLiveTracking'
import { useTripBroadcastStore } from '@/modules/transport/hooks/useTripBroadcast'
import { filterByGps, filterTrips, type MapGpsFilter } from '@/modules/transport/live-tracking'
import type {
  CreateVehicleInput,
  EndTripInput,
  FuelLogInput,
  FuelLogUI,
  LocationPoint,
  ReviewFuelInput,
  StartTripInput,
  TripFilters,
  TripUI,
  UpdateVehicleInput,
  Vehicle,
} from '@/modules/transport/types'
import { transportService } from '@/services/transport.service'
import { isProductionManagerUser, isTransportCaptain } from '@/utils/permissionGuard'
import { resolveErrorMessage, showError, showSuccess } from '@/lib/toast'
import {
  FullscreenTransportMapModal,
  TransportTrackingMap,
  type LeafletFocusLocation,
} from './TransportTrackingMap'
import {
  AddEditVehicleModal,
  EndTripModal,
  LogFuelModal,
  OcrReceiptAuditModal,
  StartTripModal,
} from './TransportModals'
import { buildTransportKpiItems } from '@/modules/transport/utils/transportKpis'
import {
  DriverCockpitView,
  FuelAuditTab,
  LiveMapAndFleetTab,
  TransportAlertsTab,
  TripHistoryTab,
} from './TransportWorkspaceTabs'

type TransportTabId = 'live' | 'trips' | 'fuel' | 'alerts'

function parseTransportTab(raw: string | null): TransportTabId {
  if (raw === 'trips' || raw === 'fuel' || raw === 'alerts') return raw
  return 'live'
}

function hasCoords(loc: LocationPoint | null | undefined): loc is LocationPoint & { latitude: number; longitude: number } {
  return typeof loc?.latitude === 'number' && typeof loc?.longitude === 'number' && !(loc.latitude === 0 && loc.longitude === 0)
}

export function TransportView() {
  const queryClient = useQueryClient()
  const [searchParams, setSearchParams] = useSearchParams()
  const urlSceneId = searchParams.get('scene')
  const fromScreenplay = searchParams.get('from') === 'screenplay'
  const activeTab = searchParams.get('tab')
    ? parseTransportTab(searchParams.get('tab'))
    : urlSceneId
      ? 'trips'
      : 'live'
  const user = useProjectUser()
  const { activeProjectId, activeProject, isLoadingProjectContext } = useResolvedProjectContext()

  const [tripFilters, setTripFilters] = useState<TripFilters>({})
  const [mapFilter, setMapFilter] = useState<MapGpsFilter>('all')
  const [mapModeOverride, setMapModeOverride] = useState<MapProviderMode>('auto')
  const [fullscreenMapOpen, setFullscreenMapOpen] = useState(false)
  const [focusedVehicleId, setFocusedVehicleId] = useState<string | null>(null)
  const [fitAllSignal, setFitAllSignal] = useState(0)
  const [inlineMapSlot, setInlineMapSlot] = useState<HTMLDivElement | null>(null)
  const [fullscreenMapSlot, setFullscreenMapSlot] = useState<HTMLDivElement | null>(null)
  const [mapHostEl] = useState<HTMLDivElement | null>(() => {
    if (typeof document === 'undefined') return null
    const el = document.createElement('div')
    el.className = 'h-full w-full'
    return el
  })

  useLayoutEffect(() => {
    if (!mapHostEl) return
    const target = fullscreenMapOpen ? fullscreenMapSlot : inlineMapSlot
    if (target && mapHostEl.parentElement !== target) {
      target.appendChild(mapHostEl)
      window.dispatchEvent(new Event('resize'))
    }
  }, [fullscreenMapOpen, fullscreenMapSlot, inlineMapSlot, mapHostEl])

  const [vehicleModalOpen, setVehicleModalOpen] = useState(false)
  const [vehicleEditTarget, setVehicleEditTarget] = useState<Vehicle | null>(null)
  const [vehicleError, setVehicleError] = useState<string | null>(null)

  const [startTripModalOpen, setStartTripModalOpen] = useState(false)
  const [startTripVehicle, setStartTripVehicle] = useState<Vehicle | null>(null)
  const [startTripError, setStartTripError] = useState<string | null>(null)

  const [endTripTarget, setEndTripTarget] = useState<TripUI | null>(null)
  const [endTripError, setEndTripError] = useState<string | null>(null)

  const [fuelModalOpen, setFuelModalOpen] = useState(false)
  const [fuelInitialVehicle, setFuelInitialVehicle] = useState<Vehicle | null>(null)
  const [fuelInitialTrip, setFuelInitialTrip] = useState<TripUI | null>(null)
  const [fuelError, setFuelError] = useState<string | null>(null)

  const [auditTarget, setAuditTarget] = useState<FuelLogUI | null>(null)
  const [auditError, setAuditError] = useState<string | null>(null)
  const [refreshingPresence, setRefreshingPresence] = useState(false)

  const {
    isLoading,
    isError,
    kpis,
    trips,
    fuelLogs,
    vehicles,
    alerts,
    drivers,
    canManageTransport,
  } = useTransportData()

  const isDriver = user?.role === 'Driver' || user?.projectRoleTitle === 'Driver'
  const isProducer =
    user?.role === 'EP' ||
    user?.role === 'LineProducer' ||
    user?.projectRoleTitle === 'Executive Producer' ||
    user?.projectRoleTitle === 'Line Producer'
  const canViewTracking =
    isProducer || isProductionManagerUser(user) || isTransportCaptain(user) || isDriver
  const isDriverCockpitOnly = isDriver && !canManageTransport

  const activeTrips = useMemo(() => trips.filter((t) => t.status === 'active'), [trips])
  const filteredTrips = useMemo(
    () =>
      filterTrips(trips, tripFilters).filter(
        (t) => !urlSceneId || t.sceneId === urlSceneId || (t.sceneIds?.includes(urlSceneId) ?? false),
      ),
    [tripFilters, trips, urlSceneId],
  )
  const readyVehicles = useMemo(() => {
    const busy = new Set(activeTrips.map((t) => t.vehicleId))
    return vehicles.filter((v) => !busy.has(v.id) && v.status !== 'maintenance')
  }, [activeTrips, vehicles])
  const assignedDriverVehicle = useMemo(
    () => vehicles.find((v) => v.assignedDriverUserId === user?.id) ?? vehicles[0] ?? null,
    [user?.id, vehicles],
  )

  const {
    liveLocations,
    liveMeta,
    trackingLoading,
  } = useTransportLiveTracking({
    activeProjectId,
    canViewLiveTracking: canViewTracking && !isDriverCockpitOnly,
    isDriver,
    isOnTrip: activeTrips.some((t) => t.driverUserId === user?.id),
    assignedVehicleId: assignedDriverVehicle?.assignedDriverUserId === user?.id ? assignedDriverVehicle?.id : null,
    mapVisible: activeTab === 'live' || fullscreenMapOpen,
  })
  const mapLocations = useMemo(() => filterByGps(liveLocations, mapFilter), [liveLocations, mapFilter])
  const broadcastMessage = useTripBroadcastStore((state) => state.message)

  const releaseFocus = useCallback(() => setFocusedVehicleId(null), [])

  const setActiveTab = (tabId: TransportTabId) => {
    const next = new URLSearchParams(searchParams)
    next.set('tab', tabId)
    setSearchParams(next, { replace: true })
  }

  const refreshAll = async () => {
    if (!activeProjectId) return
    await Promise.allSettled([
      queryClient.invalidateQueries({ queryKey: ['trips', activeProjectId] }),
      queryClient.invalidateQueries({ queryKey: ['fuel-logs', activeProjectId] }),
      queryClient.invalidateQueries({ queryKey: ['vehicles', activeProjectId] }),
      queryClient.invalidateQueries({ queryKey: ['transport-alerts', activeProjectId] }),
      queryClient.invalidateQueries({ queryKey: ['transport-drivers', activeProjectId] }),
      queryClient.invalidateQueries({ queryKey: ['tracking-live', activeProjectId] }),
      queryClient.invalidateQueries({ queryKey: ['screenplay-scenes', activeProjectId] }),
    ])
  }

  const createVehicleMutation = useMutation({
    mutationFn: (input: CreateVehicleInput) => transportService.createVehicle(input),
    onSuccess: async () => {
      showSuccess('Vehicle registered in fleet.')
      setVehicleError(null)
      setVehicleModalOpen(false)
      setVehicleEditTarget(null)
      await refreshAll()
    },
    onError: (err) => setVehicleError(resolveErrorMessage(err, 'Could not save vehicle.')),
  })

  const updateVehicleMutation = useMutation({
    mutationFn: ({ id, input }: { id: string; input: UpdateVehicleInput }) =>
      transportService.updateVehicle(id, input),
    onSuccess: async () => {
      showSuccess('Vehicle updated.')
      setVehicleError(null)
      setVehicleModalOpen(false)
      setVehicleEditTarget(null)
      await refreshAll()
    },
    onError: (err) => setVehicleError(resolveErrorMessage(err, 'Could not update vehicle.')),
  })

  const startTripMutation = useMutation({
    mutationFn: (input: StartTripInput) => transportService.startTrip(input),
    onSuccess: async () => {
      showSuccess('Trip started — live tracking active.')
      setStartTripError(null)
      setStartTripModalOpen(false)
      await refreshAll()
    },
    onError: (err) => setStartTripError(resolveErrorMessage(err, 'Could not start trip.')),
  })

  const endTripMutation = useMutation({
    mutationFn: (input: EndTripInput) => transportService.endTrip(input),
    onSuccess: async () => {
      showSuccess('Trip completed and mileage logged.')
      setEndTripError(null)
      setEndTripTarget(null)
      await refreshAll()
    },
    onError: (err) => setEndTripError(resolveErrorMessage(err, 'Could not wrap trip.')),
  })

  const logFuelMutation = useMutation({
    mutationFn: (input: FuelLogInput) => transportService.logFuel(input),
    onSuccess: async () => {
      showSuccess('Fuel receipt logged for audit.')
      setFuelError(null)
      setFuelModalOpen(false)
      await refreshAll()
    },
    onError: (err) => setFuelError(resolveErrorMessage(err, 'Could not log fuel receipt.')),
  })

  const reviewFuelMutation = useMutation({
    mutationFn: ({ id, input }: { id: string; input: ReviewFuelInput }) =>
      transportService.reviewFuel(id, input),
    onSuccess: async () => {
      showSuccess('Fuel audit status updated.')
      setAuditError(null)
      setAuditTarget(null)
      await refreshAll()
    },
    onError: (err) => setAuditError(resolveErrorMessage(err, 'Could not submit audit review.')),
  })

  const resolveAlertMutation = useMutation({
    mutationFn: (id: string) => transportService.resolveAlert(activeProjectId!, id),
    onSuccess: async () => {
      showSuccess('Alert resolved.')
      await refreshAll()
    },
    onError: (err) => showError(resolveErrorMessage(err, 'Could not resolve the alert.')),
  })

  const handleManualPresencePing = async () => {
    if (!activeProjectId || !assignedDriverVehicle) return
    setRefreshingPresence(true)
    try {
      const point = await getCurrentDeviceLocation()
      await transportService.recordDriverPresence({
        projectId: activeProjectId,
        vehicleId: assignedDriverVehicle.id,
        latitude: point.latitude,
        longitude: point.longitude,
        denied: false,
      })
      showSuccess('Current GPS position shared.')
      await refreshAll()
    } catch (err) {
      showError(resolveErrorMessage(err, 'Could not capture device GPS location.'))
    } finally {
      setRefreshingPresence(false)
    }
  }

  const leafletFocusLocation = useMemo<LeafletFocusLocation | null>(() => {
    const completed = trips.find((t) => t.status === 'completed' && hasCoords(t.endLocation))
    if (completed && hasCoords(completed.endLocation)) {
      return {
        latitude: completed.endLocation.latitude,
        longitude: completed.endLocation.longitude,
        label: `${completed.vehicleName} · Last stop`,
        description: completed.destination ?? undefined,
      }
    }
    return null
  }, [trips])

  const pendingOcrCount = useMemo(
    () =>
      fuelLogs.filter(
        (l) =>
          !l.reviewedAt &&
          (!l.ocrStatus || l.ocrStatus === 'pending' || l.ocrStatus === 'mismatch' || l.ocrStatus === 'unreadable'),
      ).length,
    [fuelLogs],
  )

  const kpiItems = useMemo(
    () =>
      buildTransportKpiItems({
        vehicles,
        liveLocations,
        tripsToday: kpis.tripsToday,
        totalDistanceKm: kpis.totalDistanceKm,
        fuelCost: kpis.fuelCost,
        pendingOcrCount,
        alertsCount: alerts.length,
        inTransit: kpis.inTransit,
        idleVehicles: kpis.idleVehicles,
        maintenanceVehicles: kpis.maintenanceVehicles ?? 0,
      }),
    [alerts.length, kpis, liveLocations, pendingOcrCount, vehicles],
  )

  const tabs = useMemo<readonly ModuleTabItem<TransportTabId>[]>(
    () => [
      { id: 'live', label: 'Live Map & Fleet', icon: MapPin, badge: vehicles.length },
      { id: 'trips', label: 'Trip History', icon: Route, badge: trips.length },
      { id: 'fuel', label: 'Fuel & OCR Audit', icon: Fuel, badge: fuelLogs.length },
      { id: 'alerts', label: 'Transport Alerts', icon: AlertTriangle, badge: alerts.length },
    ],
    [alerts.length, fuelLogs.length, trips.length, vehicles.length],
  )

  if (isLoadingProjectContext || isLoading) {
    return (
      <div className="page-shell">
        <div className="h-14 animate-pulse rounded-xl bg-[color:var(--app-surface-recessed)]" />
        <div className="h-24 animate-pulse rounded-xl bg-[color:var(--app-surface-recessed)]" />
        <div className="h-96 animate-pulse rounded-xl bg-[color:var(--app-surface-recessed)]" />
      </div>
    )
  }

  if (!activeProjectId || !activeProject) {
    return (
      <div className="page-shell pb-24">
        <EmptyState
          icon="directions_car"
          title="No active project selected"
          description="Choose an active project to manage transport, GPS tracking, and fuel logs."
        />
      </div>
    )
  }

  if (isError) {
    return (
      <div className="page-shell pb-24">
        <ErrorState
          message="Could not load fleet and transport data."
          retry={() => {
            void refreshAll()
          }}
        />
      </div>
    )
  }

  const criticalAlertsCount = alerts.filter((a) => a.severity === 'critical').length
  const driverActiveTrip =
    activeTrips.find((t) => t.driverUserId === user?.id || t.vehicleId === assignedDriverVehicle?.id) ??
    null

  return (
    <div className="page-shell">
      <PageHeader
        eyebrow="Fleet Operations"
        title="Transport & Logistics"
        subtitle={
          isDriverCockpitOnly
            ? 'Share your unit location, run trips, and scan fuel receipts.'
            : 'Monitor live fleet telemetry, dispatch trips, and audit OCR fuel receipts.'
        }
        actions={
          !canManageTransport ? undefined : (
            <>
              <button
                type="button"
                onClick={() => {
                  setVehicleEditTarget(null)
                  setVehicleError(null)
                  setVehicleModalOpen(true)
                }}
                className={FORM_BTN_SECONDARY}
              >
                <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
                <span>Add Vehicle</span>
              </button>
              <button
                type="button"
                disabled={readyVehicles.length === 0}
                onClick={() => {
                  setStartTripVehicle(null)
                  setStartTripError(null)
                  setStartTripModalOpen(true)
                }}
                className={FORM_BTN_SECONDARY}
              >
                <Navigation className="h-3.5 w-3.5" strokeWidth={1.75} />
                <span>Start Trip</span>
              </button>
              <button
                type="button"
                disabled={vehicles.length === 0}
                onClick={() => {
                  setFuelInitialVehicle(null)
                  setFuelInitialTrip(null)
                  setFuelError(null)
                  setFuelModalOpen(true)
                }}
                className={FORM_BTN_PRIMARY}
              >
                <Fuel className="h-3.5 w-3.5" strokeWidth={1.75} />
                <span>Log Fuel</span>
              </button>
            </>
          )
        }
      />

      {isDriverCockpitOnly ? (
        <DriverCockpitView
          assignedVehicle={assignedDriverVehicle}
          activeTrip={driverActiveTrip}
          trips={trips}
          fuelLogs={fuelLogs}
          streamMessage={broadcastMessage}
          onRefreshPresence={() => {
            void handleManualPresencePing()
          }}
          isRefreshingPresence={refreshingPresence}
          onStartTrip={(v) => {
            setStartTripVehicle(v)
            setStartTripError(null)
            setStartTripModalOpen(true)
          }}
          onEndTrip={(t) => {
            setEndTripError(null)
            setEndTripTarget(t)
          }}
          onLogFuel={(v, trip) => {
            setFuelInitialVehicle(v)
            setFuelInitialTrip(trip ?? null)
            setFuelError(null)
            setFuelModalOpen(true)
          }}
        />
      ) : (
        <>
          <OpenKpiStrip items={kpiItems} />

          <ScreenplayFilterBanner
            projectId={activeProjectId}
            sceneId={urlSceneId}
            fromScreenplay={fromScreenplay}
            matchCount={filteredTrips.length}
            entityLabel="trips"
            onClearSceneFilter={() => {
              const next = new URLSearchParams(searchParams)
              next.delete('scene')
              next.delete('from')
              setSearchParams(next, { replace: true })
            }}
          />

          <OperationalAlertBanner
            count={alerts.length}
            summary={`${alerts.length} transport ${alerts.length === 1 ? 'alert' : 'alerts'}${criticalAlertsCount > 0 ? ` · ${criticalAlertsCount} critical` : ''}`}
            tone={criticalAlertsCount > 0 ? 'critical' : 'warning'}
            onViewAlerts={() => setActiveTab('alerts')}
          />

          <ModuleTabs
            tabs={tabs}
            activeTab={activeTab}
            onChange={setActiveTab}
            ariaLabel="Transport workspace tabs"
            idPrefix="transport-tab"
          />

          <section
            id={`transport-tab-panel-${activeTab}`}
            role="tabpanel"
            aria-labelledby={`transport-tab-${activeTab}`}
            className="pt-0.5"
          >
            {activeTab === 'live' ? (
              <LiveMapAndFleetTab
                canManage={canManageTransport}
                projectId={activeProjectId ?? undefined}
                vehicles={vehicles}
                liveLocations={liveLocations}
                liveMeta={liveMeta}
                trackingLoading={trackingLoading}
                activeTrips={activeTrips}
                leafletFocusLocation={leafletFocusLocation}
                mapModeOverride={mapModeOverride}
                focusedVehicleId={focusedVehicleId}
                mapFilter={mapFilter}
                onChangeMapFilter={setMapFilter}
                onFocusVehicle={setFocusedVehicleId}
                onFitAll={() => {
                  setFocusedVehicleId(null)
                  setFitAllSignal((c) => c + 1)
                }}
                onAttachMapSlot={setInlineMapSlot}
                onChangeMapMode={setMapModeOverride}
                onExpandMap={() => setFullscreenMapOpen(true)}
                onStartTrip={(v) => {
                  setStartTripVehicle(v)
                  setStartTripError(null)
                  setStartTripModalOpen(true)
                }}
                onEndTrip={(t) => {
                  setEndTripError(null)
                  setEndTripTarget(t)
                }}
                onLogFuel={(v, trip) => {
                  setFuelInitialVehicle(v)
                  setFuelInitialTrip(trip ?? null)
                  setFuelError(null)
                  setFuelModalOpen(true)
                }}
                onEditVehicle={(v) => {
                  setVehicleEditTarget(v)
                  setVehicleError(null)
                  setVehicleModalOpen(true)
                }}
                onAddVehicle={() => {
                  setVehicleEditTarget(null)
                  setVehicleError(null)
                  setVehicleModalOpen(true)
                }}
              />
            ) : null}

            {activeTab === 'trips' ? (
              <TripHistoryTab
                canManage={canManageTransport}
                trips={filteredTrips}
                fuelLogs={fuelLogs}
                filters={tripFilters}
                onChangeFilters={setTripFilters}
                onStartTrip={() => {
                  setStartTripVehicle(null)
                  setStartTripError(null)
                  setStartTripModalOpen(true)
                }}
                onEndTrip={(t) => {
                  setEndTripError(null)
                  setEndTripTarget(t)
                }}
              />
            ) : null}

            {activeTab === 'fuel' ? (
              <FuelAuditTab
                canManage={canManageTransport}
                fuelLogs={fuelLogs}
                onLogFuel={() => {
                  setFuelInitialVehicle(null)
                  setFuelInitialTrip(null)
                  setFuelError(null)
                  setFuelModalOpen(true)
                }}
                onInspectLog={(log) => {
                  setAuditError(null)
                  setAuditTarget(log)
                }}
              />
            ) : null}

            {activeTab === 'alerts' ? (
              <TransportAlertsTab
                alerts={alerts}
                fuelLogs={fuelLogs}
                onInspectFuelLog={(log) => {
                  setAuditError(null)
                  setAuditTarget(log)
                }}
                onResolve={(id) => resolveAlertMutation.mutate(id)}
                isResolving={resolveAlertMutation.isPending}
                onJumpToLiveMap={() => setActiveTab('live')}
                onJumpToTrips={() => setActiveTab('trips')}
              />
            ) : null}
          </section>
        </>
      )}

      <TaperedDivider className="mt-4" />

      {/* Single persistent live map instance shared between inline view and Expand Map */}
      {mapHostEl && !isDriverCockpitOnly && (activeTab === 'live' || fullscreenMapOpen)
        ? createPortal(
            <TransportTrackingMap
              projectId={activeProjectId ?? undefined}
              liveLocations={mapLocations}
              liveMeta={liveMeta}
              loading={trackingLoading}
              hasActiveTrips={liveLocations.some((location) => location.isActiveTrip)}
              leafletFocusLocation={leafletFocusLocation}
              mapModeOverride={mapModeOverride}
              isMapVisible={activeTab === 'live' || fullscreenMapOpen}
              focusedVehicleId={focusedVehicleId}
              fitAllSignal={fitAllSignal}
              heightClassName="h-full"
              onSelectVehicle={setFocusedVehicleId}
              onReleaseFocus={releaseFocus}
            />,
            mapHostEl,
          )
        : null}

      {/* Fullscreen Map Modal */}
      <FullscreenTransportMapModal
        open={fullscreenMapOpen}
        onClose={() => setFullscreenMapOpen(false)}
        projectId={activeProjectId ?? undefined}
        liveLocations={liveLocations}
        liveMeta={liveMeta}
        loading={trackingLoading}
        hasActiveTrips={activeTrips.length > 0}
        leafletFocusLocation={leafletFocusLocation}
        mapModeOverride={mapModeOverride}
        focusedVehicleId={focusedVehicleId}
        filter={mapFilter}
        onChangeFilter={setMapFilter}
        onFocusVehicle={setFocusedVehicleId}
        onFitAll={() => {
          setFocusedVehicleId(null)
          setFitAllSignal((c) => c + 1)
        }}
        onAttachMapSlot={setFullscreenMapSlot}
      />

      {/* Portalized Fleet & Trip Modals */}
      <AddEditVehicleModal
        open={vehicleModalOpen}
        projectId={activeProjectId}
        vehicle={vehicleEditTarget}
        drivers={drivers}
        isSubmitting={createVehicleMutation.isPending || updateVehicleMutation.isPending}
        serverError={vehicleError}
        onClose={() => {
          setVehicleModalOpen(false)
          setVehicleEditTarget(null)
          setVehicleError(null)
        }}
        onSubmit={(payload) => {
          if ('id' in payload) {
            updateVehicleMutation.mutate(payload)
          } else {
            createVehicleMutation.mutate(payload)
          }
        }}
      />

      <StartTripModal
        open={startTripModalOpen}
        projectId={activeProjectId}
        vehicles={readyVehicles}
        drivers={drivers}
        initialVehicle={startTripVehicle}
        isDriver={isDriverCockpitOnly}
        currentUserId={user?.id ?? ''}
        isSubmitting={startTripMutation.isPending}
        serverError={startTripError}
        onClose={() => {
          setStartTripModalOpen(false)
          setStartTripError(null)
        }}
        onSubmit={(input) => startTripMutation.mutate(input)}
      />

      <EndTripModal
        open={Boolean(endTripTarget)}
        projectId={activeProjectId}
        trip={endTripTarget}
        isSubmitting={endTripMutation.isPending}
        serverError={endTripError}
        onClose={() => {
          setEndTripTarget(null)
          setEndTripError(null)
        }}
        onSubmit={(input) => endTripMutation.mutate(input)}
      />

      <LogFuelModal
        open={fuelModalOpen}
        projectId={activeProjectId}
        vehicles={vehicles}
        trips={trips}
        fuelLogs={fuelLogs}
        initialVehicle={fuelInitialVehicle}
        initialTrip={fuelInitialTrip}
        isSubmitting={logFuelMutation.isPending}
        serverError={fuelError}
        onClose={() => {
          setFuelModalOpen(false)
          setFuelError(null)
        }}
        onSubmit={(input) => logFuelMutation.mutate(input)}
      />

      <OcrReceiptAuditModal
        projectId={activeProjectId}
        log={auditTarget}
        canReview={canManageTransport}
        isSubmitting={reviewFuelMutation.isPending}
        serverError={auditError}
        onClose={() => {
          setAuditTarget(null)
          setAuditError(null)
        }}
        onReview={(id, input) => reviewFuelMutation.mutate({ id, input })}
      />
    </div>
  )
}
