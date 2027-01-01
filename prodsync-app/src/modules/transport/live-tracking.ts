import type { LiveVehicleLocation, TripFilters } from './types'

type Point = { latitude: number; longitude: number }

export interface GpsFix extends Point {
  speedKph: number | null
  heading: number | null
  accuracyMeters: number | null
  capturedAt: number
}

export interface StreamedLocation {
  location: LiveVehicleLocation
  receivedAt: number
}

export type MapGpsFilter = 'all' | 'live' | 'static' | 'stale'

const MIN_MOVE_METERS = 20
const HEARTBEAT_MS = 30_000
const ROUGH_ACCURACY_METERS = 100
const MAX_ACCURACY_METERS = 5_000
const MAX_SPEED_KPH = 300

const rad = (degrees: number) => (degrees * Math.PI) / 180

export function distanceMeters(a: Point, b: Point) {
  const h =
    Math.sin(rad(b.latitude - a.latitude) / 2) ** 2 +
    Math.cos(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.sin(rad(b.longitude - a.longitude) / 2) ** 2
  return 12_742_000 * Math.asin(Math.min(1, Math.sqrt(h)))
}

function bearing(a: Point, b: Point) {
  const y = Math.sin(rad(b.longitude - a.longitude)) * Math.cos(rad(b.latitude))
  const x =
    Math.cos(rad(a.latitude)) * Math.sin(rad(b.latitude)) -
    Math.sin(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.cos(rad(b.longitude - a.longitude))
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360
}

/** Turns a browser position into a fix, working out speed and heading from movement on devices that do not report them. */
export function toGpsFix(position: Pick<GeolocationPosition, 'coords' | 'timestamp'>, last: GpsFix | null): GpsFix {
  const { latitude, longitude, speed, heading, accuracy } = position.coords
  const moved = last ? distanceMeters(last, { latitude, longitude }) : 0
  const hours = last ? (position.timestamp - last.capturedAt) / 3_600_000 : 0
  const drifting = moved < MIN_MOVE_METERS
  const derivedSpeed = hours > 0 ? (drifting ? 0 : moved / 1000 / hours) : null
  const speedKph = speed != null && Number.isFinite(speed) ? speed * 3.6 : derivedSpeed
  const direction = heading != null && Number.isFinite(heading)
    ? heading
    : last && !drifting ? bearing(last, { latitude, longitude }) : last?.heading ?? null

  return {
    latitude,
    longitude,
    speedKph: speedKph == null ? null : Number(Math.min(MAX_SPEED_KPH, Math.max(0, speedKph)).toFixed(2)),
    heading: direction == null ? null : Number(direction.toFixed(2)),
    accuracyMeters: Number(accuracy.toFixed(2)),
    capturedAt: position.timestamp,
  }
}

/** Whether a fix is worth sending: on schedule, and either the vehicle moved or it is time to show it is still there. */
export function shouldSendFix(
  fix: GpsFix,
  lastSent: GpsFix | null,
  timing: { now: number; attemptedAt: number; intervalMs: number },
) {
  if ((fix.accuracyMeters ?? 0) > MAX_ACCURACY_METERS) return false
  if (timing.now - timing.attemptedAt < timing.intervalMs) return false
  if (!lastSent) return true
  if (fix.capturedAt <= lastSent.capturedAt) return false
  if (fix.capturedAt - lastSent.capturedAt >= HEARTBEAT_MS) return true
  // A rough cell-tower fix would throw the marker across town for a moment.
  return (fix.accuracyMeters ?? 0) <= ROUGH_ACCURACY_METERS && distanceMeters(fix, lastSent) >= MIN_MOVE_METERS
}

/** The server's last answer with every newer live update on top. */
export function mergeLiveLocations(snapshot: LiveVehicleLocation[], snapshotAt: number, streamed: StreamedLocation[]) {
  const merged = new Map(snapshot.map(location => [location.vehicleId, location]))
  for (const { location, receivedAt } of streamed) {
    const known = merged.get(location.vehicleId)
    if (known && known.tripId === location.tripId) {
      if (Date.parse(location.capturedAt) > Date.parse(known.capturedAt)) merged.set(location.vehicleId, { ...known, ...location })
    } else if (receivedAt > snapshotAt) {
      // A trip the server had not told us about yet. Older ones have ended since.
      merged.set(location.vehicleId, location)
    }
  }
  return [...merged.values()]
}

export function filterByGps(locations: LiveVehicleLocation[], filter: MapGpsFilter) {
  if (filter === 'all') return locations
  return locations.filter(location => {
    const stale = location.gpsStatus === 'stale' || location.movingStatus === 'stale'
    if (filter === 'stale') return stale
    return !stale && Boolean(location.isActiveTrip) === (filter === 'live')
  })
}

/** How long a marker takes to reach a new position: the time the vehicle itself took, so it keeps moving between updates. */
export function glideDurationMs(previousCapturedAt: string, capturedAt: string) {
  const gap = Date.parse(capturedAt) - Date.parse(previousCapturedAt)
  return gap > HEARTBEAT_MS + 5_000 ? 900 : Math.min(10_000, Math.max(900, gap || 0))
}

/** A day as the person filtering sees it. In UTC, a 5 am call time in India belongs to the day before. */
export function localDate(at: string | number | Date = Date.now()) {
  const date = new Date(at)
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

export function filterTrips<T extends { status: string; startTime: string }>(trips: T[], { status, dateFrom, dateTo }: TripFilters) {
  return trips.filter((trip) => {
    const day = localDate(trip.startTime)
    return (!status || trip.status === status) && (!dateFrom || day >= dateFrom) && (!dateTo || day <= dateTo)
  })
}
