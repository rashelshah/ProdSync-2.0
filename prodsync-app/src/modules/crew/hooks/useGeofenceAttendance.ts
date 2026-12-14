import { useCallback, useEffect, useState } from 'react'
import { crewService } from '@/services/crew.service'
import { showError, showSuccess } from '@/lib/toast'
import type { CrewProjectLocation, CrewShiftSnapshot } from '@/types'
import {
  calculateHaversineMeters,
  loadCrewShiftRules,
  loadOfflinePunchQueue,
  saveAttendanceProof,
  saveOfflinePunchQueue,
  type OfflinePunchItem,
  type ShiftAnomalyType,
} from '../utils/crewAttendanceAdapter'

export type GeofenceStatusState =
  | 'unconfigured'
  | 'checking'
  | 'inside'
  | 'outside'
  | 'weak_gps'
  | 'gps_error'
  | 'offline'

export interface GeofenceReading {
  lat: number
  lng: number
  accuracy: number | null
  distanceMeters: number | null
  insideRadius: boolean | null
  capturedAt: string
}

interface UseGeofenceAttendanceOptions {
  projectId: string | null
  userId: string | null
  projectLocation: CrewProjectLocation | null
  myShift: CrewShiftSnapshot | null
  serverNow?: string | null
  onSynced?: () => Promise<void> | void
}

function getBrowserPosition(): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      reject(new Error('Location services are unavailable on this device.'))
      return
    }
    navigator.geolocation.getCurrentPosition(resolve, reject, {
      enableHighAccuracy: true,
      timeout: 12_000,
      maximumAge: 10_000,
    })
  })
}

function formatGpsError(error: unknown): string {
  if (error && typeof error === 'object' && 'code' in error) {
    const code = (error as GeolocationPositionError).code
    if (code === 1) return 'Location permission denied. Enable GPS access and retry.'
    if (code === 2) return 'GPS signal unavailable. Step outdoors and try again.'
    if (code === 3) return 'Location check timed out. Retry near an open sky.'
  }
  return error instanceof Error ? error.message : 'Unable to determine GPS position.'
}

function isNetworkFailure(error: unknown): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true
  if (error instanceof TypeError) return true
  if (error instanceof Error && /failed to fetch|network|offline|load failed/i.test(error.message)) {
    return true
  }
  return false
}

export function useGeofenceAttendance({
  projectId,
  userId,
  projectLocation,
  myShift,
  serverNow,
  onSynced,
}: UseGeofenceAttendanceOptions) {
  const [status, setStatus] = useState<GeofenceStatusState>(
    projectLocation ? 'checking' : 'unconfigured',
  )
  const [statusMessage, setStatusMessage] = useState<string>(
    projectLocation ? 'Checking GPS signal...' : 'Set base location not configured yet.',
  )
  const [reading, setReading] = useState<GeofenceReading | null>(null)
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine,
  )
  const [isPunching, setIsPunching] = useState(false)
  const [isSyncingQueue, setIsSyncingQueue] = useState(false)
  const [offlineQueue, setOfflineQueue] = useState<OfflinePunchItem[]>(() =>
    loadOfflinePunchQueue(projectId, userId),
  )

  useEffect(() => {
    setOfflineQueue(loadOfflinePunchQueue(projectId, userId))
  }, [projectId, userId])

  const rules = loadCrewShiftRules(projectId)

  const evaluateReading = useCallback(
    (pos: GeolocationPosition): { ok: boolean; reading: GeofenceReading; message: string; state: GeofenceStatusState } => {
      const lat = pos.coords.latitude
      const lng = pos.coords.longitude
      const accuracy = Number.isFinite(pos.coords.accuracy) ? Math.round(pos.coords.accuracy) : null
      const threshold = rules.gpsAccuracyThresholdMeters || 75

      if (!projectLocation) {
        const nextReading: GeofenceReading = {
          lat,
          lng,
          accuracy,
          distanceMeters: null,
          insideRadius: null,
          capturedAt: new Date().toISOString(),
        }
        return {
          ok: false,
          reading: nextReading,
          message: 'Project geofence has not been configured yet.',
          state: 'unconfigured',
        }
      }

      const distanceMeters = calculateHaversineMeters(
        lat,
        lng,
        projectLocation.latitude,
        projectLocation.longitude,
      )
      const insideRadius = distanceMeters <= projectLocation.radiusMeters

      const nextReading: GeofenceReading = {
        lat,
        lng,
        accuracy,
        distanceMeters,
        insideRadius,
        capturedAt: new Date().toISOString(),
      }

      if (accuracy !== null && accuracy > threshold) {
        return {
          ok: false,
          reading: nextReading,
          message: `Weak GPS accuracy (±${accuracy}m > ${threshold}m limit). Step outdoors and retry.`,
          state: 'weak_gps',
        }
      }

      if (!isOnline) {
        return {
          ok: true,
          reading: nextReading,
          message: `Offline mode · ${distanceMeters}m from ${projectLocation.name}`,
          state: 'offline',
        }
      }

      if (!insideRadius) {
        return {
          ok: false,
          reading: nextReading,
          message: `Outside Zone · ${distanceMeters}m away (limit ${projectLocation.radiusMeters}m)`,
          state: 'outside',
        }
      }

      return {
        ok: true,
        reading: nextReading,
        message: `Inside ${projectLocation.name} · ${distanceMeters}m away`,
        state: 'inside',
      }
    },
    [isOnline, projectLocation, rules.gpsAccuracyThresholdMeters],
  )

  const refreshGpsStatus = useCallback(async (): Promise<{
    ok: boolean
    reading: GeofenceReading | null
    message: string
    state: GeofenceStatusState
  }> => {
    if (!projectLocation) {
      setStatus('unconfigured')
      setStatusMessage('Set location is not configured yet.')
      return { ok: false, reading: null, message: 'Set location is not configured yet.', state: 'unconfigured' }
    }

    setStatus('checking')
    setStatusMessage('Checking GPS...')

    try {
      const position = await getBrowserPosition()
      const evaluated = evaluateReading(position)
      setReading(evaluated.reading)
      setStatus(evaluated.state)
      setStatusMessage(evaluated.message)
      return evaluated
    } catch (error) {
      const msg = formatGpsError(error)
      setStatus(isOnline ? 'gps_error' : 'offline')
      setStatusMessage(msg)
      return { ok: false, reading: null, message: msg, state: isOnline ? 'gps_error' : 'offline' }
    }
  }, [evaluateReading, isOnline, projectLocation])

  useEffect(() => {
    void refreshGpsStatus()
  }, [refreshGpsStatus])

  const syncOfflineQueue = useCallback(async () => {
    if (!projectId || !userId || typeof navigator === 'undefined' || !navigator.onLine) return
    const pending = loadOfflinePunchQueue(projectId, userId)
    if (pending.length === 0) return

    setIsSyncingQueue(true)
    const remaining: OfflinePunchItem[] = []
    let syncedCount = 0

    for (const item of pending) {
      try {
        if (item.action === 'check_in') {
          const result = await crewService.checkIn(
            projectId,
            {
              lat: item.lat,
              lng: item.lng,
              accuracy: item.accuracy,
              timestamp: item.timestamp,
            },
            { idempotencyKey: `crew-checkin-${item.id}` },
          )
          const attendanceId = (result as { attendance?: { attendance_id?: string } } | null)?.attendance?.attendance_id ?? item.id
          saveAttendanceProof(projectId, {
            attendanceId,
            userId,
            projectId,
            dateKey: item.timestamp.slice(0, 10),
            distanceMeters: item.distanceMeters,
            accuracyMeters: item.accuracy,
            insideRadius: true,
            selfieDataUrl: item.selfieDataUrl,
            pinVerified: item.pinVerified,
            clockSkewSeconds: null,
            offlineQueuedAt: item.createdAt,
            syncedAt: new Date().toISOString(),
            anomalies: ['Pending Sync'],
          })
        } else {
          await crewService.checkOut(
            projectId,
            {
              lat: item.lat,
              lng: item.lng,
              accuracy: item.accuracy,
              timestamp: item.timestamp,
            },
            { idempotencyKey: `crew-checkout-${item.id}` },
          )
        }
        syncedCount += 1
      } catch (error) {
        if (isNetworkFailure(error)) {
          remaining.push({ ...item, lastError: 'Network unavailable' })
        }
      }
    }

    saveOfflinePunchQueue(projectId, userId, remaining)
    setOfflineQueue(remaining)
    setIsSyncingQueue(false)

    if (syncedCount > 0) {
      showSuccess(`Synced ${syncedCount} offline punch${syncedCount > 1 ? 'es' : ''}. Flagged for EP verification.`)
      await onSynced?.()
    }
  }, [onSynced, projectId, userId])

  useEffect(() => {
    if (typeof window === 'undefined') return undefined

    const handleOnline = () => {
      setIsOnline(true)
      void syncOfflineQueue()
      void refreshGpsStatus()
    }
    const handleOffline = () => {
      setIsOnline(false)
      setStatus('offline')
      setStatusMessage('Offline Mode — punches queue safely for auto-sync.')
    }

    window.addEventListener('online', handleOnline)
    window.addEventListener('offline', handleOffline)
    return () => {
      window.removeEventListener('online', handleOnline)
      window.removeEventListener('offline', handleOffline)
    }
  }, [refreshGpsStatus, syncOfflineQueue])

  const executePunch = useCallback(
    async (options: {
      action: 'check_in' | 'check_out'
      selfieDataUrl?: string | null
      pinVerified?: boolean
    }) => {
      if (!projectId || !userId || isPunching) return false
      setIsPunching(true)

      try {
        const gpsCheck = await refreshGpsStatus()
        if (!gpsCheck.reading) {
          showError(gpsCheck.message)
          return false
        }

        const currentRules = loadCrewShiftRules(projectId)
        const threshold = currentRules.gpsAccuracyThresholdMeters || 75

        if (gpsCheck.reading.accuracy !== null && gpsCheck.reading.accuracy > threshold) {
          showError(
            `Weak GPS accuracy (±${gpsCheck.reading.accuracy}m). Step outdoors for ≤${threshold}m accuracy and retry.`,
          )
          return false
        }

        const previousShiftLoc = myShift?.checkInLocation ?? null
        const previousJumpMeters =
          previousShiftLoc && options.action === 'check_out'
            ? calculateHaversineMeters(
                previousShiftLoc.lat,
                previousShiftLoc.lng,
                gpsCheck.reading.lat,
                gpsCheck.reading.lng,
              )
            : null

        const clientNowMs = Date.now()
        const serverNowMs = serverNow ? new Date(serverNow).getTime() : clientNowMs
        const clockSkewSeconds = Number.isFinite(serverNowMs)
          ? Math.round((clientNowMs - serverNowMs) / 1000)
          : 0

        const anomalies: ShiftAnomalyType[] = []
        if (gpsCheck.reading.insideRadius === false) {
          anomalies.push('Outside Radius')
        }
        if (Math.abs(clockSkewSeconds) > 120) {
          anomalies.push('Clock Mismatch')
        }
        if (
          previousJumpMeters !== null &&
          previousJumpMeters > 500 &&
          myShift?.workingSeconds !== undefined &&
          myShift.workingSeconds < 60
        ) {
          anomalies.push('GPS Jump')
        }

        const payload = {
          lat: gpsCheck.reading.lat,
          lng: gpsCheck.reading.lng,
          accuracy: gpsCheck.reading.accuracy,
          timestamp: new Date().toISOString(),
        }

        if (!isOnline) {
          const queued: OfflinePunchItem = {
            id: `offline-${Date.now()}`,
            projectId,
            userId,
            action: options.action,
            ...payload,
            distanceMeters: gpsCheck.reading.distanceMeters,
            selfieDataUrl: options.selfieDataUrl ?? null,
            pinVerified: Boolean(options.pinVerified),
            createdAt: new Date().toISOString(),
          }
          const nextQueue = [...loadOfflinePunchQueue(projectId, userId), queued]
          saveOfflinePunchQueue(projectId, userId, nextQueue)
          setOfflineQueue(nextQueue)
          showSuccess('Saved offline punch. It will auto-sync when signal returns.')
          return true
        }

        try {
          if (options.action === 'check_in') {
            const response = await crewService.checkIn(projectId, payload)
            const attendanceId =
              (response as { attendance?: { attendance_id?: string } } | null)?.attendance?.attendance_id ??
              `att-${Date.now()}`
            saveAttendanceProof(projectId, {
              attendanceId,
              userId,
              projectId,
              dateKey: payload.timestamp.slice(0, 10),
              distanceMeters: gpsCheck.reading.distanceMeters,
              accuracyMeters: gpsCheck.reading.accuracy,
              insideRadius: gpsCheck.reading.insideRadius,
              selfieDataUrl: options.selfieDataUrl ?? null,
              pinVerified: Boolean(options.pinVerified),
              clockSkewSeconds,
              offlineQueuedAt: null,
              syncedAt: null,
              anomalies,
            })
            showSuccess('Checked in to set.')
          } else {
            await crewService.checkOut(projectId, payload)
            if (myShift?.attendanceId) {
              saveAttendanceProof(projectId, {
                attendanceId: myShift.attendanceId,
                userId,
                projectId,
                dateKey: payload.timestamp.slice(0, 10),
                distanceMeters: gpsCheck.reading.distanceMeters,
                accuracyMeters: gpsCheck.reading.accuracy,
                insideRadius: gpsCheck.reading.insideRadius,
                selfieDataUrl: options.selfieDataUrl ?? null,
                pinVerified: Boolean(options.pinVerified),
                clockSkewSeconds,
                offlineQueuedAt: null,
                syncedAt: null,
                anomalies,
              })
            }
            showSuccess('Checked out (wrap logged).')
          }

          await onSynced?.()
          return true
        } catch (error) {
          if (isNetworkFailure(error)) {
            const queued: OfflinePunchItem = {
              id: `offline-${Date.now()}`,
              projectId,
              userId,
              action: options.action,
              ...payload,
              distanceMeters: gpsCheck.reading.distanceMeters,
              selfieDataUrl: options.selfieDataUrl ?? null,
              pinVerified: Boolean(options.pinVerified),
              createdAt: new Date().toISOString(),
            }
            const nextQueue = [...loadOfflinePunchQueue(projectId, userId), queued]
            saveOfflinePunchQueue(projectId, userId, nextQueue)
            setOfflineQueue(nextQueue)
            showSuccess('Connection lost — saved punch in offline queue for auto-sync.')
            return true
          }

          showError(error instanceof Error ? error.message : 'Unable to complete shift punch.')
          return false
        }
      } finally {
        setIsPunching(false)
      }
    },
    [isOnline, isPunching, myShift, onSynced, projectId, refreshGpsStatus, serverNow, userId],
  )

  return {
    status,
    statusMessage,
    reading,
    isOnline,
    isPunching,
    isSyncingQueue,
    offlineQueue,
    refreshGpsStatus,
    syncOfflineQueue,
    executePunch,
  }
}
