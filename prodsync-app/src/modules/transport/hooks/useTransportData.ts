import { useEffect } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { invalidateProjectData } from '@/context/project-sync'
import { useProjectUser } from '@/features/projects/useProjectUser'
import { transportService } from '@/services/transport.service'
import { mapTransportKpis, transformFuelLog, transformTripForUI } from '@/services/adapters/transport.adapter'
import { useResolvedProjectContext } from '@/features/projects/useResolvedProjectContext'
import { getTransportSocket } from '../realtime'
import type { TransportAlert } from '../types'

export function useTransportData() {
  const queryClient = useQueryClient()
  const { activeProjectId, isLoadingProjectContext, isErrorProjectContext } = useResolvedProjectContext()
  const user = useProjectUser()
  const canViewAlerts = user?.role === 'EP' || user?.role === 'LineProducer' || user?.projectRoleTitle === 'Transport Captain'
  const canManageTransport = user?.role === 'EP' || user?.role === 'LineProducer' || user?.projectRoleTitle === 'Transport Captain'

  const tripsQ = useQuery({
    queryKey: ['trips', activeProjectId],
    queryFn: () => transportService.getTrips(activeProjectId!),
    staleTime: 15_000,
    enabled: Boolean(activeProjectId),
  })
  const fuelQ = useQuery({
    queryKey: ['fuel-logs', activeProjectId],
    queryFn: () => transportService.getFuelLogs(activeProjectId!),
    staleTime: 30_000,
    enabled: Boolean(activeProjectId),
  })
  const vehiclesQ = useQuery({
    queryKey: ['vehicles', activeProjectId],
    queryFn: () => transportService.getVehicles(activeProjectId!),
    staleTime: 60_000,
    enabled: Boolean(activeProjectId),
  })
  const alertsQ = useQuery({
    queryKey: ['transport-alerts', activeProjectId],
    queryFn: () => transportService.getAlerts(activeProjectId!),
    staleTime: 15_000,
    enabled: Boolean(activeProjectId && canViewAlerts),
  })
  const driversQ = useQuery({
    queryKey: ['transport-drivers', activeProjectId],
    queryFn: () => transportService.getAssignableDrivers(activeProjectId!),
    staleTime: 60_000,
    enabled: Boolean(activeProjectId && canManageTransport),
  })

  const trips = tripsQ.data ?? []
  const fuelLogs = fuelQ.data ?? []
  const vehicles = vehiclesQ.data ?? []
  const alerts = alertsQ.data ?? []
  const drivers = driversQ.data ?? []
  const isCoreLoading = isLoadingProjectContext || tripsQ.isLoading || vehiclesQ.isLoading
  // Only when there is nothing to show. One failed refresh must not take End Trip away from a driver on the road.
  const isCoreError = (isErrorProjectContext && !activeProjectId) || tripsQ.isLoadingError || vehiclesQ.isLoadingError
  const isAlertsLoading = canViewAlerts ? alertsQ.isLoading : false
  const isDriversLoading = canManageTransport ? driversQ.isLoading : false

  useEffect(() => {
    if (!activeProjectId) {
      return
    }

    let cancelled = false
    const handleTransportUpdate = (payload: { projectId: string }) => {
      if (payload.projectId !== activeProjectId) {
        return
      }

      void invalidateProjectData(queryClient, {
        projectId: activeProjectId,
        userId: user?.id,
      })
    }

    void getTransportSocket().then(socket => {
      if (cancelled || !socket) {
        return
      }

      socket.on('trip_started', handleTransportUpdate)
      socket.on('trip_ended', handleTransportUpdate)
      socket.on('fuel_logged', handleTransportUpdate)
      socket.on('alert_created', handleTransportUpdate)
    })

    return () => {
      cancelled = true
      void getTransportSocket().then(socket => {
        socket?.off('trip_started', handleTransportUpdate)
        socket?.off('trip_ended', handleTransportUpdate)
        socket?.off('fuel_logged', handleTransportUpdate)
        socket?.off('alert_created', handleTransportUpdate)
      })
    }
  }, [activeProjectId, queryClient, user?.id])

  const kpis = mapTransportKpis(trips, fuelLogs, vehicles)
  const tripsUI = trips.map(transformTripForUI)
  const fuelLogsUI = fuelLogs.map(transformFuelLog)

  return {
    activeProjectId,
    isLoading: isCoreLoading,
    isError: isCoreError,
    isTripsLoading: tripsQ.isLoading,
    isFuelLoading: fuelQ.isLoading,
    isVehiclesLoading: vehiclesQ.isLoading,
    isAlertsLoading,
    isDriversLoading,
    fuelFailed: fuelQ.isError,
    alertsFailed: alertsQ.isError,
    driversFailed: driversQ.isError,
    kpis,
    trips: tripsUI,
    fuelLogs: fuelLogsUI,
    vehicles,
    drivers,
    alerts: alerts as TransportAlert[],
    canViewAlerts,
    canManageTransport,
    rawAlerts: fuelLogsUI.filter(f => f.efficiencyRating !== 'good'),
  }
}
