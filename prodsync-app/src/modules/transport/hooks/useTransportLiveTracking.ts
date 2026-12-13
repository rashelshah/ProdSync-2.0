import { useEffect, useMemo, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useAuthStore } from '@/features/auth/auth.store'
import { transportService } from '@/services/transport.service'
import { getTransportSocket } from '../realtime'
import { extractTripTrackingPlan } from '../tracking-policy'
import type { LiveTrackingMeta, LiveVehicleLocation, TripUI } from '../types'

interface UseTransportLiveTrackingArgs {
  activeProjectId: string | null | undefined
  activeTrips: TripUI[]
  canViewLiveTracking: boolean
  trackingMode: 'stream' | 'leaflet' | 'none'
  isDriver: boolean
  assignedVehicleId?: string | null
  mapVisible?: boolean
}

type TrackingStreamState = {
  status: 'idle' | 'scheduled' | 'uploading' | 'paused' | 'error'
  message: string
}

const DEFAULT_STREAM_STATE: TrackingStreamState = {
  status: 'idle',
  message: 'Hybrid tracking activates when an active trip is detected on this device.',
}

function toRadians(value: number) {
  return (value * Math.PI) / 180
}

function distanceMeters(a: { latitude: number; longitude: number }, b: { latitude: number; longitude: number }) {
  const earthRadiusMeters = 6_371_000
  const latitudeDelta = toRadians(b.latitude - a.latitude)
  const longitudeDelta = toRadians(b.longitude - a.longitude)
  const latitudeA = toRadians(a.latitude)
  const latitudeB = toRadians(b.latitude)

  const haversine =
    Math.sin(latitudeDelta / 2) * Math.sin(latitudeDelta / 2) +
    Math.cos(latitudeA) * Math.cos(latitudeB) * Math.sin(longitudeDelta / 2) * Math.sin(longitudeDelta / 2)

  return earthRadiusMeters * 2 * Math.atan2(Math.sqrt(haversine), Math.sqrt(1 - haversine))
}

function hasCoordinates(location: { latitude?: number | null; longitude?: number | null } | null | undefined): location is { latitude: number; longitude: number } {
  return location != null && typeof location.latitude === 'number' && typeof location.longitude === 'number'
}

function upsertLiveLocation(current: LiveVehicleLocation[], next: LiveVehicleLocation) {
  const existingIndex = current.findIndex(item => item.vehicleId === next.vehicleId)
  if (existingIndex === -1) {
    return [next, ...current]
  }

  const updated = [...current]
  const existing = updated[existingIndex]
  updated[existingIndex] = {
    ...existing,
    ...next,
    routeCoordinates: (next.routeCoordinates?.length ?? 0) > 1 ? next.routeCoordinates : existing.routeCoordinates,
    routeProvider: next.routeProvider === 'mapbox' || !existing.routeProvider ? next.routeProvider : existing.routeProvider,
    plannedRouteCoordinates: (next.plannedRouteCoordinates?.length ?? 0) > 1 ? next.plannedRouteCoordinates : existing.plannedRouteCoordinates,
    plannedRouteProvider: next.plannedRouteProvider === 'mapbox' || !existing.plannedRouteProvider
      ? next.plannedRouteProvider
      : existing.plannedRouteProvider,
  }
  return updated
}

export function useTransportLiveTracking({
  activeProjectId,
  activeTrips,
  canViewLiveTracking,
  trackingMode,
  isDriver,
  assignedVehicleId,
  mapVisible = true,
}: UseTransportLiveTrackingArgs) {
  const user = useAuthStore(state => state.user)
  const [socketState, setSocketState] = useState<{
    projectId: string
    locations: LiveVehicleLocation[]
  }>({ projectId: '', locations: [] })
  const [streamState, setStreamState] = useState<TrackingStreamState>(DEFAULT_STREAM_STATE)
  const lastCheckpointRef = useRef<{
    latitude: number
    longitude: number
    capturedAt: number
    updateIntervalMs: number | null
    expectedNextUpdateAt: number | null
  } | null>(null)
  const latestPositionRef = useRef<{
    latitude: number
    longitude: number
    speedKph: number | null
    heading: number | null
    accuracyMeters: number | null
    capturedAt: number
  } | null>(null)
  const uploadInFlightRef = useRef(false)
  const previousFixRef = useRef<{ latitude: number; longitude: number } | null>(null)

  const usesRealtimeTracking = trackingMode === 'stream'
  const usesLeafletPolling = trackingMode === 'leaflet'

  const liveLocationsQuery = useQuery({
    queryKey: ['tracking-live', activeProjectId],
    queryFn: () => transportService.getLiveTrackingState(activeProjectId!),
    enabled: Boolean(activeProjectId && canViewLiveTracking && mapVisible),
    refetchInterval: !canViewLiveTracking || !mapVisible
      ? false
      : usesLeafletPolling
        ? activeTrips.length > 0
          ? 5 * 60_000
          : false
        : activeTrips.length > 0
          ? 60_000
          : false,
    refetchIntervalInBackground: false,
    staleTime: usesLeafletPolling ? 4 * 60_000 : 15_000,
  })

  const liveLocations = useMemo(() => {
    if (!canViewLiveTracking || !activeProjectId) return []
    const base = liveLocationsQuery.data?.data ?? []
    if (socketState.projectId !== activeProjectId || socketState.locations.length === 0) {
      return base
    }
    return socketState.locations.reduce(
      (acc, next) => upsertLiveLocation(acc, next),
      base,
    )
  }, [activeProjectId, canViewLiveTracking, liveLocationsQuery.data?.data, socketState])

  const liveMeta = useMemo<LiveTrackingMeta | null>(
    () => (canViewLiveTracking ? (liveLocationsQuery.data?.meta ?? null) : null),
    [canViewLiveTracking, liveLocationsQuery.data?.meta],
  )

  const activeTripForDriver = useMemo(
    () => activeTrips.find(trip => trip.driverUserId === user?.id) ?? null,
    [activeTrips, user?.id],
  )
  const activeDriverLiveLocation = useMemo(
    () => activeTripForDriver ? liveLocations.find(location => location.tripId === activeTripForDriver.id) ?? null : null,
    [activeTripForDriver, liveLocations],
  )
  const trackingPlan = useMemo(
    () => extractTripTrackingPlan(activeTripForDriver),
    [activeTripForDriver],
  )

  useEffect(() => {
    if (!activeProjectId || !canViewLiveTracking || !usesRealtimeTracking) {
      return
    }

    let cancelled = false
    let detach: (() => void) | null = null

    void getTransportSocket().then(socket => {
      if (cancelled || !socket) {
        return
      }

      const handleLocationUpdate = (payload: { projectId: string; data: LiveVehicleLocation }) => {
        if (payload.projectId !== activeProjectId) {
          return
        }

        setSocketState(current => {
          const base = current.projectId === activeProjectId ? current.locations : []
          return {
            projectId: activeProjectId,
            locations: upsertLiveLocation(base, payload.data),
          }
        })
      }

      socket.emit('tracking:subscribe', activeProjectId)
      socket.on('vehicle_location_update', handleLocationUpdate)
      detach = () => {
        socket.off('vehicle_location_update', handleLocationUpdate)
        socket.emit('tracking:unsubscribe', activeProjectId)
      }
    })

    return () => {
      cancelled = true
      detach?.()
    }
  }, [activeProjectId, canViewLiveTracking, usesRealtimeTracking])

  useEffect(() => {
    if (!activeDriverLiveLocation) {
      lastCheckpointRef.current = null
      return
    }

    lastCheckpointRef.current = {
      latitude: activeDriverLiveLocation.latitude,
      longitude: activeDriverLiveLocation.longitude,
      capturedAt: new Date(activeDriverLiveLocation.capturedAt).getTime(),
      updateIntervalMs: activeDriverLiveLocation.updateIntervalMs ?? null,
      expectedNextUpdateAt: activeDriverLiveLocation.expectedNextUpdateAt
        ? new Date(activeDriverLiveLocation.expectedNextUpdateAt).getTime()
        : null,
    }
  }, [activeDriverLiveLocation])

  useEffect(() => {
    if (!activeProjectId || !isDriver || !activeTripForDriver) {
      latestPositionRef.current = null
      lastCheckpointRef.current = null
      uploadInFlightRef.current = false
      return
    }

    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      return
    }

    let cancelled = false
    let watchId: number | null = null
    let intervalId: number | null = null

    const resolveHeading = (position: GeolocationPosition) => {
      if (position.coords.heading != null && Number.isFinite(position.coords.heading)) {
        return Number(position.coords.heading.toFixed(2))
      }

      const previous = previousFixRef.current
      if (!previous) {
        return null
      }

      const latitudeA = toRadians(previous.latitude)
      const latitudeB = toRadians(position.coords.latitude)
      const longitudeDelta = toRadians(position.coords.longitude - previous.longitude)
      const y = Math.sin(longitudeDelta) * Math.cos(latitudeB)
      const x =
        Math.cos(latitudeA) * Math.sin(latitudeB) -
        Math.sin(latitudeA) * Math.cos(latitudeB) * Math.cos(longitudeDelta)

      if (x === 0 && y === 0) {
        return null
      }

      return Number(((((Math.atan2(y, x) * 180) / Math.PI) + 360) % 360).toFixed(2))
    }

    const maybeSendCheckpoint = () => {
      if (cancelled || uploadInFlightRef.current) {
        return
      }

      const latestPosition = latestPositionRef.current
      if (!latestPosition) {
        setStreamState({
          status: 'scheduled',
          message: 'Waiting for the current device location before sending the next checkpoint.',
        })
        return
      }

      const checkpointState = lastCheckpointRef.current
      const fallbackIntervalMs = trackingPlan?.hybridPolicy?.checkpointIntervalMs ?? null
      const nextDueAt = checkpointState?.expectedNextUpdateAt
        ?? (checkpointState && checkpointState.updateIntervalMs != null
          ? checkpointState.capturedAt + checkpointState.updateIntervalMs
          : fallbackIntervalMs != null
            ? new Date(activeTripForDriver.startTime).getTime() + fallbackIntervalMs
            : null)

      const destinationLocation = trackingPlan?.destinationLocation ?? null
      const nearDestinationRadiusKm = trackingPlan?.hybridPolicy?.nearDestinationRadiusKm ?? 6
      if (
        trackingPlan?.hybridPolicy?.stopIntermediateUpdatesNearDestination &&
        hasCoordinates(destinationLocation) &&
        distanceMeters(latestPosition, destinationLocation) <= nearDestinationRadiusKm * 1000
      ) {
        setStreamState({
          status: 'paused',
          message: 'Near destination. Intermediate updates are paused and only the final stop will be recorded.',
        })
        return
      }

      if (nextDueAt == null) {
        setStreamState({
          status: 'scheduled',
          message: 'Checkpoint tracking is active. The backend will decide when the next update is due.',
        })
        return
      }

      if (Date.now() < nextDueAt) {
        setStreamState({
          status: 'scheduled',
          message: `Next checkpoint scheduled for ${new Date(nextDueAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}.`,
        })
        return
      }

      uploadInFlightRef.current = true
      setStreamState({
        status: 'uploading',
        message: 'Sending the next scheduled checkpoint for your trip.',
      })

      void getTransportSocket().then(socket => {
        if (!socket || cancelled) {
          uploadInFlightRef.current = false
          if (!cancelled) {
            setStreamState({
              status: 'error',
              message: 'The tracking connection is unavailable right now.',
            })
          }
          return
        }

        socket.emit('vehicle_location_update', {
          projectId: activeProjectId,
          tripId: activeTripForDriver.id,
          vehicleId: activeTripForDriver.vehicleId,
          latitude: latestPosition.latitude,
          longitude: latestPosition.longitude,
          speedKph: latestPosition.speedKph,
          heading: latestPosition.heading,
          accuracyMeters: latestPosition.accuracyMeters,
          capturedAt: new Date(latestPosition.capturedAt).toISOString(),
        }, (response: { ok: boolean; error?: string; data?: LiveVehicleLocation }) => {
          uploadInFlightRef.current = false
          if (cancelled) {
            return
          }

          if (response?.ok && response.data) {
            const nextData = response.data
            setSocketState(current => {
              const base = current.projectId === activeProjectId ? current.locations : []
              return {
                projectId: activeProjectId,
                locations: upsertLiveLocation(base, nextData),
              }
            })
            lastCheckpointRef.current = {
              latitude: response.data.latitude,
              longitude: response.data.longitude,
              capturedAt: new Date(response.data.capturedAt).getTime(),
              updateIntervalMs: response.data.updateIntervalMs ?? null,
              expectedNextUpdateAt: response.data.expectedNextUpdateAt
                ? new Date(response.data.expectedNextUpdateAt).getTime()
                : null,
            }
            setStreamState({
              status: 'scheduled',
              message: response.data.expectedNextUpdateAt
                ? `Checkpoint sent. Next update after ${new Date(response.data.expectedNextUpdateAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}.`
                : 'Checkpoint sent. The trip is now in final-stop mode near the destination.',
            })
            return
          }

          setStreamState({
            status: 'error',
            message: response?.error ?? 'The scheduled checkpoint could not be uploaded right now.',
          })
        })
      })
    }

    const pushLocation = (position: GeolocationPosition) => {
      const heading = resolveHeading(position)
      previousFixRef.current = {
        latitude: position.coords.latitude,
        longitude: position.coords.longitude,
      }
      latestPositionRef.current = {
        latitude: position.coords.latitude,
        longitude: position.coords.longitude,
        speedKph: position.coords.speed != null ? Number((position.coords.speed * 3.6).toFixed(2)) : null,
        heading,
        accuracyMeters: position.coords.accuracy != null ? Number(position.coords.accuracy.toFixed(2)) : null,
        capturedAt: typeof position.timestamp === 'number' ? position.timestamp : Date.now(),
      }
      maybeSendCheckpoint()
    }

    const handleError = (error: GeolocationPositionError) => {
      if (cancelled) {
        return
      }

      setStreamState({
        status: 'error',
        message: error.message || 'Location permission is required for trip checkpoint tracking.',
      })
    }

    watchId = navigator.geolocation.watchPosition(pushLocation, handleError, {
      enableHighAccuracy: true,
      maximumAge: 5_000,
      timeout: 20_000,
    })
    intervalId = window.setInterval(maybeSendCheckpoint, 5_000)

    return () => {
      cancelled = true
      uploadInFlightRef.current = false
      if (watchId != null) {
        navigator.geolocation.clearWatch(watchId)
      }
      if (intervalId != null) {
        window.clearInterval(intervalId)
      }
    }
  }, [activeProjectId, activeTripForDriver, isDriver, trackingPlan])

  // Lightweight passive driver presence ping when off-trip and tab is visible (0 Mapbox cost)
  useEffect(() => {
    if (!activeProjectId || !isDriver || !assignedVehicleId || activeTripForDriver) {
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
  }, [activeProjectId, activeTripForDriver, assignedVehicleId, isDriver])

  // Screen Wake Lock during active trip tracking so mobile screen stays alive
  useEffect(() => {
    if (!isDriver || !activeTripForDriver) return
    const nav = navigator as Navigator & {
      wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> }
    }
    if (!nav.wakeLock) return

    let wakeSentinel: { release: () => Promise<void> } | null = null
    let released = false

    const acquire = () => {
      if (document.visibilityState !== 'visible') return
      void nav.wakeLock?.request('screen').then((sentinel) => {
        if (released) {
          void sentinel.release().catch(() => undefined)
          return
        }
        wakeSentinel = sentinel
      }).catch(() => undefined)
    }

    acquire()
    const onVisibility = () => {
      if (document.visibilityState === 'visible') acquire()
    }
    document.addEventListener('visibilitychange', onVisibility)

    return () => {
      released = true
      document.removeEventListener('visibilitychange', onVisibility)
      if (wakeSentinel) {
        void wakeSentinel.release().catch(() => undefined)
      }
    }
  }, [activeTripForDriver, isDriver])

  const geolocationSupported =
    typeof navigator !== 'undefined' && Boolean(navigator.geolocation)

  const effectiveStreamState: TrackingStreamState =
    !activeProjectId || !isDriver || !activeTripForDriver
      ? DEFAULT_STREAM_STATE
      : !geolocationSupported
        ? {
            status: 'error',
            message: 'This device does not support trip checkpoint tracking.',
          }
        : streamState

  return {
    liveLocations,
    liveMeta,
    trackingLoading: liveLocationsQuery.isLoading,
    streamState: effectiveStreamState,
    liveLocationsFailed: liveLocationsQuery.isError,
    refetchLiveLocations: liveLocationsQuery.refetch,
  }
}
