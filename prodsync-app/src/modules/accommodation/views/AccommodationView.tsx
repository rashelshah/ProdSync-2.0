import { useMemo, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'
import { AlertTriangle, BedDouble, Building2, Car, Plus } from 'lucide-react'
import { OpenKpiStrip, OperationalAlertBanner, type OpenKpiItem } from '@/components/shared/DepartmentCanvas'
import { EmptyState, ErrorState } from '@/components/system/SystemStates'
import { ModuleTabs, type ModuleTabItem } from '@/components/shared/ModuleTabs'
import { PageHeader } from '@/components/shared/PageHeader'
import { TaperedDivider } from '@/components/shared/TaperedDivider'
import { FORM_BTN_PRIMARY, FORM_BTN_SECONDARY } from '@/components/shared/formClasses'
import { useResolvedProjectContext } from '@/features/projects/useResolvedProjectContext'
import { useAccommodationData } from '@/modules/accommodation/hooks/useAccommodationData'
import type {
  AccommodationHotel,
  BookingStatus,
  CreateAccommodationHotelInput,
  CreateHotelAllocationInput,
  DispatchVehicleInput,
  HotelAllocation,
  UpdateAccommodationHotelInput,
  UpdateHotelAllocationInput,
} from '@/modules/accommodation/types'
import { accommodationService } from '@/services/accommodation.service'
import { resolveErrorMessage, showError, showSuccess } from '@/lib/toast'
import {
  AllocateRoomModal,
  DeleteAllocationConfirmModal,
  DispatchVehicleModal,
  ExtendStayModal,
  HotelDirectoryModal,
  type DispatchPickupTarget,
} from './AccommodationModals'
import {
  HotelDirectoryTab,
  PickupsAndRemindersTab,
  RoomAllocationsTab,
  StayAlertsTab,
} from './AccommodationWorkspaceTabs'

type AccommodationTabId = 'allocations' | 'hotels' | 'pickups' | 'alerts'

function parseTabParam(raw: string | null): AccommodationTabId {
  if (raw === 'hotels' || raw === 'pickups' || raw === 'alerts') return raw
  return 'allocations'
}

export function AccommodationView() {
  const queryClient = useQueryClient()
  const [searchParams, setSearchParams] = useSearchParams()
  const activeTab = parseTabParam(searchParams.get('tab'))
  const { activeProjectId, isLoadingProjectContext } = useResolvedProjectContext()
  const { hotels, allocations, reminders, travelSync, alerts, isLoading, isError, refetch } =
    useAccommodationData(activeProjectId)

  const [hotelModalOpen, setHotelModalOpen] = useState(false)
  const [hotelEditTarget, setHotelEditTarget] = useState<AccommodationHotel | null>(null)
  const [hotelServerError, setHotelServerError] = useState<string | null>(null)

  const [allocationModalOpen, setAllocationModalOpen] = useState(false)
  const [allocationEditTarget, setAllocationEditTarget] = useState<HotelAllocation | null>(null)
  const [allocationServerError, setAllocationServerError] = useState<string | null>(null)

  const [extendTarget, setExtendTarget] = useState<HotelAllocation | null>(null)
  const [extendServerError, setExtendServerError] = useState<string | null>(null)

  const [dispatchTarget, setDispatchTarget] = useState<DispatchPickupTarget | null>(null)
  const [dispatchServerError, setDispatchServerError] = useState<string | null>(null)

  const [deleteTarget, setDeleteTarget] = useState<HotelAllocation | null>(null)
  const [deleteError, setDeleteError] = useState<string | null>(null)

  const [updatingStatusId, setUpdatingStatusId] = useState<string | null>(null)

  const setActiveTab = (tabId: AccommodationTabId) => {
    const next = new URLSearchParams(searchParams)
    next.set('tab', tabId)
    setSearchParams(next, { replace: true })
  }

  const refreshAll = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['accommodation-hotels', activeProjectId] }),
      queryClient.invalidateQueries({ queryKey: ['accommodation-allocations', activeProjectId] }),
      queryClient.invalidateQueries({ queryKey: ['accommodation-reminders', activeProjectId] }),
      queryClient.invalidateQueries({ queryKey: ['accommodation-travel-sync', activeProjectId] }),
      queryClient.invalidateQueries({ queryKey: ['accommodation-alerts', activeProjectId] }),
      queryClient.invalidateQueries({ queryKey: ['transport-trips', activeProjectId] }),
    ])
  }

  const createHotelMutation = useMutation({
    mutationFn: (input: CreateAccommodationHotelInput) => accommodationService.createHotel(input),
    onSuccess: async () => {
      showSuccess('Hotel added to directory.')
      setHotelServerError(null)
      setHotelModalOpen(false)
      setHotelEditTarget(null)
      await refreshAll()
    },
    onError: (err) => setHotelServerError(resolveErrorMessage(err, 'Could not add hotel.')),
  })

  const updateHotelMutation = useMutation({
    mutationFn: ({ id, input }: { id: string; input: UpdateAccommodationHotelInput }) =>
      accommodationService.updateHotel(id, input),
    onSuccess: async () => {
      showSuccess('Hotel updated.')
      setHotelServerError(null)
      setHotelModalOpen(false)
      setHotelEditTarget(null)
      await refreshAll()
    },
    onError: (err) => setHotelServerError(resolveErrorMessage(err, 'Could not update hotel.')),
  })

  const createAllocationMutation = useMutation({
    mutationFn: (input: CreateHotelAllocationInput) => accommodationService.createAllocation(input),
    onSuccess: async () => {
      showSuccess('Room allocated.')
      setAllocationServerError(null)
      setAllocationModalOpen(false)
      setAllocationEditTarget(null)
      await refreshAll()
    },
    onError: (err) =>
      setAllocationServerError(resolveErrorMessage(err, 'Could not create allocation.')),
  })

  const updateAllocationMutation = useMutation({
    mutationFn: ({ id, input }: { id: string; input: UpdateHotelAllocationInput }) =>
      accommodationService.updateAllocation(id, input),
    onSuccess: async () => {
      showSuccess('Allocation updated.')
      setAllocationServerError(null)
      setExtendServerError(null)
      setAllocationModalOpen(false)
      setAllocationEditTarget(null)
      setExtendTarget(null)
      await refreshAll()
    },
    onError: (err) => {
      const msg = resolveErrorMessage(err, 'Could not update allocation.')
      setAllocationServerError(msg)
      setExtendServerError(msg)
    },
  })

  const statusMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: BookingStatus }) =>
      accommodationService.updateAllocationStatus(id, {
        projectId: activeProjectId!,
        bookingStatus: status,
      }),
    onSuccess: async (_data, vars) => {
      const label =
        vars.status === 'checked_in'
          ? 'Checked in.'
          : vars.status === 'checked_out'
            ? 'Checked out.'
            : 'Status updated.'
      showSuccess(label)
      setUpdatingStatusId(null)
      await refreshAll()
    },
    onError: (err) => {
      setUpdatingStatusId(null)
      showError(resolveErrorMessage(err, 'Could not update stay status.'))
    },
  })

  const dispatchMutation = useMutation({
    mutationFn: ({ allocationId, input }: { allocationId: string; input: DispatchVehicleInput }) =>
      accommodationService.dispatchVehicle(allocationId, input),
    onSuccess: async (res) => {
      showSuccess(`Dispatched ${res.vehicle.name} for pickup.`)
      setDispatchServerError(null)
      setDispatchTarget(null)
      await refreshAll()
    },
    onError: (err) =>
      setDispatchServerError(resolveErrorMessage(err, 'Could not dispatch vehicle.')),
  })

  const deleteMutation = useMutation({
    mutationFn: (id: string) => accommodationService.deleteAllocation(activeProjectId!, id),
    onSuccess: async () => {
      showSuccess('Allocation removed.')
      setDeleteError(null)
      setDeleteTarget(null)
      await refreshAll()
    },
    onError: (err) => setDeleteError(resolveErrorMessage(err, 'Could not delete allocation.')),
  })

  const kpis = useMemo<OpenKpiItem[]>(() => {
    const activeStays = allocations.filter((a) =>
      ['confirmed', 'checked_in'].includes(a.bookingStatus),
    )
    const checkedInCount = activeStays.filter((a) => a.bookingStatus === 'checked_in').length
    const cityCount = new Set(hotels.map((h) => h.city.trim().toLowerCase()).filter(Boolean)).size
    const pendingPickups = travelSync.filter((t) => !t.assigned_vehicle && !t.linked_trip_id).length
    const criticalCount = alerts.filter((a) => a.type === 'critical').length

    return [
      {
        id: 'stays',
        label: 'Active Stays',
        value: String(activeStays.length),
        subtext: `${checkedInCount} checked in · ${allocations.length} total`,
      },
      {
        id: 'hotels',
        label: 'Partner Hotels',
        value: String(hotels.length),
        subtext: `${cityCount} ${cityCount === 1 ? 'city' : 'cities'} covered`,
      },
      {
        id: 'pickups',
        label: 'Pending Pickups',
        value: String(pendingPickups),
        subtext: `${travelSync.length} active routes synced`,
        tone: pendingPickups > 0 ? 'warning' : 'default',
      },
      {
        id: 'alerts',
        label: 'Stay Alerts',
        value: String(alerts.length),
        subtext: criticalCount > 0 ? `${criticalCount} critical warnings` : 'All clear',
        tone: criticalCount > 0 ? 'critical' : alerts.length > 0 ? 'warning' : 'default',
      },
    ]
  }, [alerts, allocations, hotels, travelSync])

  const tabs = useMemo<readonly ModuleTabItem<AccommodationTabId>[]>(
    () => [
      { id: 'allocations', label: 'Room Allocations', icon: BedDouble, badge: allocations.length },
      { id: 'hotels', label: 'Hotel Directory', icon: Building2, badge: hotels.length },
      {
        id: 'pickups',
        label: 'Pickups & Reminders',
        icon: Car,
        badge: travelSync.length + reminders.filter((r) => r.status === 'pending').length,
      },
      { id: 'alerts', label: 'Stay Alerts', icon: AlertTriangle, badge: alerts.length },
    ],
    [alerts.length, allocations.length, hotels.length, reminders, travelSync.length],
  )

  const crewSuggestions = useMemo(
    () => Array.from(new Set(allocations.map((a) => a.personName).filter(Boolean))),
    [allocations],
  )

  if (isLoadingProjectContext || isLoading) {
    return (
      <div className="page-shell space-y-5 pb-24">
        <div className="h-14 animate-pulse rounded-xl bg-[color:var(--app-surface-recessed)]" />
        <div className="h-24 animate-pulse rounded-xl bg-[color:var(--app-surface-recessed)]" />
        <div className="h-64 animate-pulse rounded-xl bg-[color:var(--app-surface-recessed)]" />
      </div>
    )
  }

  if (!activeProjectId) {
    return (
      <div className="page-shell pb-24">
        <EmptyState
          icon="hotel"
          title="No active project selected"
          description="Select a project to manage accommodation and travel pickups."
        />
      </div>
    )
  }

  if (isError) {
    return (
      <div className="page-shell pb-24">
        <ErrorState
          message="Unable to load accommodation data."
          retry={() => {
            void refetch()
          }}
        />
      </div>
    )
  }

  const criticalCount = alerts.filter((a) => a.type === 'critical').length
  const alertSummary =
    alerts.length > 0
      ? `${alerts.length} active stay ${alerts.length === 1 ? 'alert' : 'alerts'}${criticalCount > 0 ? ` · ${criticalCount} critical` : ''}`
      : ''

  return (
    <div className="page-shell space-y-5 pb-24">
      <PageHeader
        eyebrow="Crew Logistics"
        title="Accommodation & Travel"
        subtitle="Manage partner hotels, room allocations, twin sharing, and pickups."
        actions={
          <>
            <button
              type="button"
              onClick={() => {
                setHotelEditTarget(null)
                setHotelServerError(null)
                setHotelModalOpen(true)
              }}
              className={FORM_BTN_SECONDARY}
            >
              <Plus className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
              <span>Add Hotel</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setAllocationEditTarget(null)
                setAllocationServerError(null)
                setAllocationModalOpen(true)
              }}
              className={FORM_BTN_PRIMARY}
            >
              <Plus className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />
              <span>Allocate Room</span>
            </button>
          </>
        }
      />

      <OpenKpiStrip items={kpis} />

      <OperationalAlertBanner
        count={alerts.length}
        summary={alertSummary}
        tone={criticalCount > 0 ? 'critical' : 'warning'}
        onViewAlerts={() => setActiveTab('alerts')}
      />

      <ModuleTabs
        tabs={tabs}
        activeTab={activeTab}
        onChange={setActiveTab}
        ariaLabel="Accommodation sections"
        idPrefix="accommodation-tab"
      />

      <section
        id={`accommodation-tab-panel-${activeTab}`}
        role="tabpanel"
        aria-labelledby={`accommodation-tab-${activeTab}`}
        className="pt-1"
      >
        {activeTab === 'allocations' ? (
          <RoomAllocationsTab
            allocations={allocations}
            hotels={hotels}
            onAllocate={() => {
              setAllocationEditTarget(null)
              setAllocationServerError(null)
              setAllocationModalOpen(true)
            }}
            onEdit={(alloc) => {
              setAllocationEditTarget(alloc)
              setAllocationServerError(null)
              setAllocationModalOpen(true)
            }}
            onDelete={(alloc) => {
              setDeleteError(null)
              setDeleteTarget(alloc)
            }}
            onExtend={(alloc) => {
              setExtendServerError(null)
              setExtendTarget(alloc)
            }}
            onUpdateStatus={(alloc, status) => {
              setUpdatingStatusId(alloc.id)
              statusMutation.mutate({ id: alloc.id, status })
            }}
            onDispatchVehicle={(target) => {
              setDispatchServerError(null)
              setDispatchTarget(target)
            }}
            isUpdatingId={updatingStatusId}
          />
        ) : null}

        {activeTab === 'hotels' ? (
          <HotelDirectoryTab
            hotels={hotels}
            allocations={allocations}
            onAddHotel={() => {
              setHotelEditTarget(null)
              setHotelServerError(null)
              setHotelModalOpen(true)
            }}
            onEditHotel={(hotel) => {
              setHotelEditTarget(hotel)
              setHotelServerError(null)
              setHotelModalOpen(true)
            }}
          />
        ) : null}

        {activeTab === 'pickups' ? (
          <PickupsAndRemindersTab
            allocations={allocations}
            reminders={reminders}
            travelSync={travelSync}
            onDispatchVehicle={(target) => {
              setDispatchServerError(null)
              setDispatchTarget(target)
            }}
            onUpdateStatus={(alloc, status) => {
              setUpdatingStatusId(alloc.id)
              statusMutation.mutate({ id: alloc.id, status })
            }}
            isUpdatingId={updatingStatusId}
          />
        ) : null}

        {activeTab === 'alerts' ? (
          <StayAlertsTab
            alerts={alerts}
            allocations={allocations}
            onEditAllocation={(alloc) => {
              setAllocationEditTarget(alloc)
              setAllocationServerError(null)
              setAllocationModalOpen(true)
            }}
            onUpdateStatus={(alloc, status) => {
              setUpdatingStatusId(alloc.id)
              statusMutation.mutate({ id: alloc.id, status })
            }}
            onAddHotel={() => {
              setHotelEditTarget(null)
              setHotelServerError(null)
              setHotelModalOpen(true)
            }}
          />
        ) : null}
      </section>

      <TaperedDivider className="mt-4" />

      {/* Portalized Modals */}
      <HotelDirectoryModal
        open={hotelModalOpen}
        projectId={activeProjectId}
        hotel={hotelEditTarget}
        isSubmitting={createHotelMutation.isPending || updateHotelMutation.isPending}
        serverError={hotelServerError}
        onClose={() => {
          setHotelModalOpen(false)
          setHotelEditTarget(null)
          setHotelServerError(null)
        }}
        onSubmit={(payload) => {
          if ('id' in payload) {
            updateHotelMutation.mutate(payload)
          } else {
            createHotelMutation.mutate(payload)
          }
        }}
      />

      <AllocateRoomModal
        open={allocationModalOpen}
        projectId={activeProjectId}
        allocation={allocationEditTarget}
        hotels={hotels}
        allocations={allocations}
        crewSuggestions={crewSuggestions}
        isSubmitting={createAllocationMutation.isPending || updateAllocationMutation.isPending}
        serverError={allocationServerError}
        onClose={() => {
          setAllocationModalOpen(false)
          setAllocationEditTarget(null)
          setAllocationServerError(null)
        }}
        onSubmit={(payload) => {
          if ('id' in payload) {
            updateAllocationMutation.mutate(payload)
          } else {
            createAllocationMutation.mutate(payload)
          }
        }}
      />

      <ExtendStayModal
        open={Boolean(extendTarget)}
        projectId={activeProjectId}
        allocation={extendTarget}
        isSubmitting={updateAllocationMutation.isPending}
        serverError={extendServerError}
        onClose={() => {
          setExtendTarget(null)
          setExtendServerError(null)
        }}
        onSubmit={(payload) => updateAllocationMutation.mutate(payload)}
      />

      <DispatchVehicleModal
        open={Boolean(dispatchTarget)}
        projectId={activeProjectId}
        target={dispatchTarget}
        isSubmitting={dispatchMutation.isPending}
        serverError={dispatchServerError}
        onClose={() => {
          setDispatchTarget(null)
          setDispatchServerError(null)
        }}
        onSubmit={(allocationId, input) => dispatchMutation.mutate({ allocationId, input })}
      />

      <DeleteAllocationConfirmModal
        allocation={deleteTarget}
        isSubmitting={deleteMutation.isPending}
        errorMessage={deleteError}
        onClose={() => {
          setDeleteTarget(null)
          setDeleteError(null)
        }}
        onConfirm={() => {
          if (deleteTarget) deleteMutation.mutate(deleteTarget.id)
        }}
      />
    </div>
  )
}
