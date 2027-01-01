import { useEffect, useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { transportService } from '@/services/transport.service'
import { mergeLiveLocations, type StreamedLocation } from '../live-tracking'
import { getTransportSocket, joinRoom } from '../realtime'
import type { LiveVehicleLocation } from '../types'

interface UseTransportLiveTrackingArgs {
  activeProjectId: string | null | undefined
  canViewLiveTracking: boolean
  isDriver: boolean
  /** The signed-in driver is on a trip, which useTripBroadcast shares already. */
  isOnTrip: boolean
  assignedVehicleId?: string | null
  mapVisible?: boolean
}

/** Where every vehicle is: the server's answer, kept current by live updates over the socket. */
export function useTransportLiveTracking({
  activeProjectId,
  canViewLiveTracking,
  isDriver,
  isOnTrip,
  assignedVehicleId,
  mapVisible = true,
}: UseTransportLiveTrackingArgs) {
  const queryClient = useQueryClient()
  const [streamed, setStreamed] = useState<Record<string, StreamedLocation>>({})
  const [, setClock] = useState(0)

  const liveLocationsQuery = useQuery({
    queryKey: ['tracking-live', activeProjectId],
    queryFn: () => transportService.getLiveTrackingState(activeProjectId!),
    enabled: Boolean(activeProjectId && canViewLiveTracking && mapVisible),
    // The socket carries movement. This catches vehicles that went quiet, and off-trip pings.
    refetchInterval: 60_000,
    refetchIntervalInBackground: false,
    staleTime: 15_000,
  })
  const { data: snapshot, dataUpdatedAt } = liveLocationsQuery

  const liveLocations = useMemo(
    () => canViewLiveTracking && activeProjectId
      ? mergeLiveLocations(
        snapshot?.data ?? [],
        dataUpdatedAt,
        Object.values(streamed).filter(({ location }) => location.projectId === activeProjectId),
      )
      : [],
    [activeProjectId, canViewLiveTracking, dataUpdatedAt, snapshot, streamed],
  )

  useEffect(() => {
    if (!activeProjectId || !canViewLiveTracking) {
      return
    }

    let cancelled = false
    let detach: (() => void) | null = null

    const handleLocationUpdate = ({ projectId, data }: { projectId: string; data: LiveVehicleLocation }) => {
      if (projectId !== activeProjectId) return
      setStreamed(current => ({ ...current, [data.vehicleId]: { location: data, receivedAt: Date.now() } }))
    }
    // A trip started or ended, or updates may have been missed while disconnected.
    const refresh = () => {
      void queryClient.invalidateQueries({ queryKey: ['tracking-live', activeProjectId] })
      void queryClient.invalidateQueries({ queryKey: ['trips', activeProjectId] })
    }

    void getTransportSocket().then(socket => {
      if (cancelled || !socket) return

      const leave = joinRoom(socket, 'tracking', activeProjectId)
      socket.on('vehicle_location_update', handleLocationUpdate)
      socket.on('tracking_changed', refresh)
      socket.on('connect', refresh)
      detach = () => {
        socket.off('vehicle_location_update', handleLocationUpdate)
        socket.off('tracking_changed', refresh)
        socket.off('connect', refresh)
        leave()
      }
    })

    return () => {
      cancelled = true
      detach?.()
    }
  }, [activeProjectId, canViewLiveTracking, queryClient])

  // Without new updates nothing else redraws, and "5s ago" would stay on screen for a vehicle that lost signal.
  useEffect(() => {
    if (!canViewLiveTracking || !mapVisible) return
    const timer = window.setInterval(() => setClock(tick => tick + 1), 10_000)
    return () => window.clearInterval(timer)
  }, [canViewLiveTracking, mapVisible])

  // Lightweight passive driver presence ping when off-trip and tab is visible (0 Mapbox cost)
  useEffect(() => {
    if (!activeProjectId || !isDriver || !assignedVehicleId || isOnTrip) {
      return
    }
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      return
    }

    let cancelled = false
    const sendPassivePing = () => {
      if (cancelled || document.visibilityState === 'hidden') return
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          if (cancelled) return
          const { latitude, longitude, heading, speed, accuracy } = pos.coords
          if (latitude === 0 && longitude === 0) return
          void transportService.recordDriverPresence({
            projectId: activeProjectId,
            vehicleId: assignedVehicleId,
            latitude,
            longitude,
            heading: heading != null && Number.isFinite(heading) ? Number(heading.toFixed(2)) : null,
            speedKph: speed != null && Number.isFinite(speed) ? Number((speed * 3.6).toFixed(2)) : null,
            accuracyMeters: accuracy != null && Number.isFinite(accuracy) ? Number(accuracy.toFixed(2)) : null,
            denied: false,
          }).catch(() => undefined)
        },
        (err) => {
          if (cancelled) return
          if (err.code === err.PERMISSION_DENIED) {
            void transportService.recordDriverPresence({
              projectId: activeProjectId,
              vehicleId: assignedVehicleId,
              denied: true,
            }).catch(() => undefined)
          }
        },
        { enableHighAccuracy: false, maximumAge: 30_000, timeout: 15_000 },
      )
    }

    sendPassivePing()
    const timerId = window.setInterval(sendPassivePing, 60_000)
    const onVisibility = () => {
      if (document.visibilityState === 'visible') sendPassivePing()
    }
    document.addEventListener('visibilitychange', onVisibility)

    return () => {
      cancelled = true
      window.clearInterval(timerId)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [activeProjectId, assignedVehicleId, isDriver, isOnTrip])

  return {
    liveLocations,
    liveMeta: canViewLiveTracking ? snapshot?.meta ?? null : null,
    trackingLoading: liveLocationsQuery.isLoading,
  }
}
