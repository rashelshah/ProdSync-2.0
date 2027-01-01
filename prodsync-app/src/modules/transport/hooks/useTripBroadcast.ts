import { useEffect } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { create } from 'zustand'
import { useAuthStore } from '@/features/auth/auth.store'
import { useProjectUser } from '@/features/projects/useProjectUser'
import { useResolvedProjectContext } from '@/features/projects/useResolvedProjectContext'
import { transportService } from '@/services/transport.service'
import { shouldSendFix, toGpsFix, type GpsFix } from '../live-tracking'
import { getTransportSocket } from '../realtime'
import type { LiveVehicleLocation } from '../types'

const DEFAULT_INTERVAL_MS = 10_000
const REPLY_TIMEOUT_MS = 10_000
const GPS_LOST_AFTER_MS = 20_000

type UpdateReply = { ok: boolean; error?: string; data?: LiveVehicleLocation }

/** What sharing the trip is doing right now, in words for the driver. */
export const useTripBroadcastStore = create<{ message: string }>()(() => ({ message: '' }))
const report = (message: string) => useTripBroadcastStore.setState({ message })

/**
 * Shares this device's GPS while the signed-in person is driving an active trip.
 * Mounted once for the whole app, so opening another page does not stop the trip being tracked.
 */
export function useTripBroadcast() {
  const queryClient = useQueryClient()
  const { activeProjectId } = useResolvedProjectContext()
  const userId = useAuthStore(state => state.user?.id)
  const canDrive = useProjectUser()?.modules.includes('transport') ?? false

  const { data: trip } = useQuery({
    queryKey: ['trips', activeProjectId, 'driving', userId],
    queryFn: async () => (await transportService.getTrips(activeProjectId!, { status: 'active', driverId: userId }))[0] ?? null,
    enabled: Boolean(activeProjectId && userId && canDrive),
    staleTime: 15_000,
  })
  const tripId = trip?.id
  const vehicleId = trip?.vehicleId

  // A captain can start or end the trip from another device.
  useEffect(() => {
    if (!activeProjectId || !canDrive) return
    const refresh = () => { void queryClient.invalidateQueries({ queryKey: ['trips', activeProjectId] }) }
    let detach: (() => void) | undefined
    let cancelled = false
    void getTransportSocket().then(socket => {
      if (cancelled || !socket) return
      const events = ['trip_started', 'trip_ended', 'connect']
      events.forEach(event => socket.on(event, refresh))
      detach = () => events.forEach(event => socket.off(event, refresh))
    })
    return () => {
      cancelled = true
      detach?.()
    }
  }, [activeProjectId, canDrive, queryClient])

  useEffect(() => {
    if (!activeProjectId || !tripId || !vehicleId) return
    if (!navigator.geolocation) {
      report('This device cannot share its location.')
      return
    }

    let cancelled = false
    let sending = false
    let latest: GpsFix | null = null
    let lastSent: GpsFix | null = null
    let attemptedAt = 0
    let intervalMs = DEFAULT_INTERVAL_MS
    report('Waiting for a GPS fix.')

    const send = async (fix: GpsFix): Promise<UpdateReply> => {
      const socket = await getTransportSocket()
      if (!socket) return { ok: false, error: 'Not connected' }
      try {
        // On a timeout socket.io drops the message, so an old position is never delivered late.
        return await socket.timeout(REPLY_TIMEOUT_MS).emitWithAck('vehicle_location_update', {
          projectId: activeProjectId,
          tripId,
          vehicleId,
          latitude: fix.latitude,
          longitude: fix.longitude,
          speedKph: fix.speedKph,
          heading: fix.heading,
          accuracyMeters: fix.accuracyMeters,
        }) as UpdateReply
      } catch {
        return { ok: false, error: 'No connection' }
      }
    }

    const maybeSend = async () => {
      const now = Date.now()
      if (cancelled || sending || !latest || !shouldSendFix(latest, lastSent, { now, attemptedAt, intervalMs })) return

      const fix = latest
      sending = true
      attemptedAt = now
      const reply = await send(fix)
      sending = false
      if (cancelled) return

      if (reply.ok) {
        lastSent = fix
        intervalMs = reply.data?.updateIntervalMs ?? DEFAULT_INTERVAL_MS
        report('Sharing your live location.')
      } else {
        report(`Live location is not reaching the team (${reply.error ?? 'unknown error'}). Trying again.`)
        // The trip may have been ended from another device.
        void queryClient.invalidateQueries({ queryKey: ['trips', activeProjectId, 'driving'] })
      }
    }

    const watchId = navigator.geolocation.watchPosition(
      position => {
        latest = toGpsFix(position, lastSent)
        void maybeSend()
      },
      error => {
        if (error.code === error.PERMISSION_DENIED) {
          report('Location access is blocked. Allow it in your browser settings so the team can follow this trip.')
        } else if (!latest || Date.now() - latest.capturedAt > GPS_LOST_AFTER_MS) {
          report('GPS signal lost. Trying again.')
        }
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 20_000 },
    )
    const timer = window.setInterval(() => { void maybeSend() }, 1_000)

    // Keeps the screen on: browsers stop GPS once a phone locks.
    let wakeLock: WakeLockSentinel | null = null
    const keepAwake = () => {
      if (document.visibilityState !== 'visible') return
      navigator.wakeLock?.request('screen').then(lock => {
        if (cancelled) void lock.release()
        else wakeLock = lock
      }).catch(() => undefined)
    }
    keepAwake()
    document.addEventListener('visibilitychange', keepAwake)

    return () => {
      cancelled = true
      navigator.geolocation.clearWatch(watchId)
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', keepAwake)
      void wakeLock?.release()
      report('')
    }
  }, [activeProjectId, queryClient, tripId, vehicleId])
}
