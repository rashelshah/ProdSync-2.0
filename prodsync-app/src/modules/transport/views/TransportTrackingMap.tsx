import { Fragment, memo, useEffect, useMemo, useRef, useState } from 'react'
import L, { type LatLngExpression } from 'leaflet'
import type mapboxgl from 'mapbox-gl'
import type { FeatureCollection, LineString, Point } from 'geojson'
import { CircleMarker, MapContainer, Marker, Polyline, Popup, TileLayer, useMap } from 'react-leaflet'
import { Car, ChevronRight, LocateFixed, Maximize2, Navigation, PanelRightClose, PanelRightOpen, Radio } from 'lucide-react'
import 'leaflet/dist/leaflet.css'
import 'mapbox-gl/dist/mapbox-gl.css'
import { AppModal } from '@/components/shared/AppModal'
import { FORM_BTN_SECONDARY } from '@/components/shared/formClasses'
import { useTheme } from '@/components/theme/ThemeProvider'
import { MAP_CONFIG, type MapProviderMode } from '@/config/map.config'
import { apiFetch, readApiJson } from '@/lib/api'
import { cn, timeAgo } from '@/utils'
import { filterByGps, glideDurationMs, type MapGpsFilter } from '../live-tracking'
import type { LiveTrackingMeta, LiveVehicleLocation } from '../types'

export type LeafletFocusLocation = {
  latitude: number
  longitude: number
  label: string
  description?: string
}

type TransportTrackingMapProps = {
  projectId?: string
  liveLocations: LiveVehicleLocation[]
  liveMeta: LiveTrackingMeta | null
  loading: boolean
  hasActiveTrips: boolean
  leafletFocusLocation?: LeafletFocusLocation | null
  mapModeOverride?: MapProviderMode
  isMapVisible?: boolean
  focusedVehicleId?: string | null
  fitAllSignal?: number
  heightClassName?: string
  onSelectVehicle?: (vehicleId: string) => void
  /** The person dragged the map away from the selected vehicle. */
  onReleaseFocus?: () => void
}

type MarkerHandle = {
  marker: mapboxgl.Marker
  popup: mapboxgl.Popup
  element: HTMLDivElement
  html: string
  stop: () => void
  capturedAt: string
}

const ROUTE_SOURCE_ID = 'transport-live-routes'
const DEFAULT_LEAFLET_CENTER: LatLngExpression = [13.0827, 80.2707]

function isValidCoord(lat: unknown, lng: unknown): boolean {
  return (
    typeof lat === 'number' &&
    typeof lng === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180 &&
    !(lat === 0 && lng === 0)
  )
}

function formatStatus(value: LiveVehicleLocation['movingStatus'], gpsStatus?: LiveVehicleLocation['gpsStatus']) {
  if (gpsStatus === 'static') return 'On Set (Static)'
  if (gpsStatus === 'stale' || value === 'stale') return 'GPS Stale'
  switch (value) {
    case 'approaching_destination':
      return 'Approaching'
    case 'arrived':
      return 'Arrived'
    case 'idle':
      return 'Static'
    default:
      return 'En Route'
  }
}

function escapeHtml(value: string | null | undefined) {
  return (value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function resolveStatusAccent(location: LiveVehicleLocation): { ring: string; fill: string; badge: string } {
  const gps = location.gpsStatus
  if (gps === 'stale' || location.movingStatus === 'stale') {
    return { ring: '#71717A', fill: '#52525B', badge: '#A1A1AA' }
  }
  if (gps === 'static' || (!location.isActiveTrip && location.movingStatus === 'idle')) {
    return { ring: '#3B82F6', fill: '#2563EB', badge: '#60A5FA' }
  }
  return { ring: 'var(--app-accent)', fill: '#17110D', badge: '#17110D' }
}

function getVehicleGlyphSvg(vehicleType?: string): string {
  const kind = (vehicleType ?? 'car').toLowerCase()
  if (kind.includes('caravan') || kind.includes('vanity') || kind.includes('bus')) {
    return `<rect x="11" y="13" width="16" height="10" rx="2" fill="white"/><circle cx="15" cy="24" r="1.8" fill="white"/><circle cx="23" cy="24" r="1.8" fill="white"/>`
  }
  if (kind.includes('camera') || kind.includes('utility') || kind.includes('truck') || kind.includes('van')) {
    return `<path d="M10 14h10v8H10zM20 16h5l2 3v3h-7v-6z" fill="white"/><circle cx="14" cy="24" r="1.8" fill="white"/><circle cx="23" cy="24" r="1.8" fill="white"/>`
  }
  // Default car / artist car sedan glyph
  return `<path d="M12 18.5l1.8-3.8A1.5 1.5 0 0 1 15.1 14h7.8c.6 0 1.1.3 1.3.8L26 18.5V22h-1.8a1.5 1.5 0 0 1-3 0h-6.4a1.5 1.5 0 0 1-3 0H10v-3.5z" fill="white"/>`
}

function buildMarkerSvg(location: LiveVehicleLocation): string {
  const { ring, fill } = resolveStatusAccent(location)
  const heading = typeof location.heading === 'number' && Number.isFinite(location.heading) ? location.heading : null
  const isMoving = Boolean(location.isActiveTrip && (location.speedKph ?? 0) > 2 && heading != null)
  const glyph = getVehicleGlyphSvg(location.vehicleType)

  return `
    <div style="width:40px;height:40px;display:grid;place-items:center;position:relative;">
      ${isMoving ? `<div style="position:absolute;inset:0;transform:rotate(${heading}deg);"><svg width="40" height="40" viewBox="0 0 40 40" fill="none"><path d="M20 1L24 7H16L20 1Z" fill="${ring}"/></svg></div>` : ''}
      <svg width="38" height="38" viewBox="0 0 38 38" fill="none" xmlns="http://www.w3.org/2000/svg">
        <circle cx="19" cy="19" r="17" fill="${ring}" opacity="0.22" />
        <circle cx="19" cy="19" r="13" fill="${fill}" stroke="#ffffff" stroke-width="2" />
        ${glyph}
      </svg>
    </div>
  `
}

function buildPopupHtml(location: LiveVehicleLocation) {
  const { badge } = resolveStatusAccent(location)
  const freshness = timeAgo(location.capturedAt)
  const speedText = location.speedKph ? `${Math.round(location.speedKph)} km/h` : 'Stationary'
  const phoneLink = location.driverPhone
    ? `<a href="tel:${escapeHtml(location.driverPhone)}" style="color:#17110D;font-weight:600;text-decoration:underline;font-size:11px;margin-left:6px;">Call</a>`
    : ''

  return `
    <div style="min-width:210px;font-family:ui-sans-serif,system-ui,sans-serif;padding:2px;">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
        <span style="font-size:12.5px;font-weight:700;color:#111827;">${escapeHtml(location.vehicleName)}</span>
        <span style="font-size:10px;font-weight:700;text-transform:uppercase;color:${badge};">${escapeHtml(formatStatus(location.movingStatus, location.gpsStatus))}</span>
      </div>
      ${location.registrationNumber ? `<div style="font-size:11px;color:#6b7280;margin-top:2px;">${escapeHtml(location.registrationNumber)} · ${escapeHtml((location.vehicleType ?? 'car').replace(/_/g, ' '))}</div>` : ''}
      <div style="margin-top:8px;padding-top:8px;border-top:1px solid #e5e7eb;font-size:12px;color:#374151;">
        <div><strong>Driver:</strong> ${escapeHtml(location.driverName ?? 'Unassigned')}${phoneLink}</div>
        <div style="margin-top:3px;"><strong>Telemetry:</strong> ${escapeHtml(speedText)} · ${escapeHtml(freshness)}</div>
        ${location.isActiveTrip && location.distanceRemainingKm != null ? `<div style="margin-top:3px;"><strong>To destination:</strong> ${location.distanceRemainingKm} km</div>` : ''}
        ${location.destination ? `<div style="margin-top:3px;"><strong>Route:</strong> ${escapeHtml(location.destination)}</div>` : ''}
      </div>
    </div>
  `
}

function buildMarkerElement(location: LiveVehicleLocation) {
  const element = document.createElement('div')
  element.style.width = '40px'
  element.style.height = '40px'
  element.style.cursor = 'pointer'
  element.innerHTML = buildMarkerSvg(location)
  return element
}

function buildVehicleIcon(html: string) {
  return L.divIcon({
    className: 'transport-custom-marker',
    html,
    iconSize: [40, 40],
    iconAnchor: [20, 20],
    popupAnchor: [0, -20],
  })
}

function buildFocusIcon() {
  return L.divIcon({
    className: 'transport-custom-marker',
    html: `
      <div style="width:32px;height:32px;display:grid;place-items:center;">
        <svg width="32" height="32" viewBox="0 0 32 32" fill="none">
          <circle cx="16" cy="16" r="14" fill="#14B8A6" opacity="0.25"/>
          <circle cx="16" cy="16" r="8" fill="#0F766E" stroke="white" stroke-width="2"/>
          <circle cx="16" cy="16" r="2.5" fill="white"/>
        </svg>
      </div>
    `,
    iconSize: [32, 32],
    iconAnchor: [16, 16],
    popupAnchor: [0, -16],
  })
}

function getDisplayRouteCoordinates(location: LiveVehicleLocation) {
  if ((location.plannedRouteCoordinates?.length ?? 0) > 1) {
    return location.plannedRouteCoordinates ?? []
  }

  if ((location.routeCoordinates?.length ?? 0) > 1) {
    return location.routeCoordinates ?? []
  }

  if (
    typeof location.previousLatitude === 'number' &&
    typeof location.previousLongitude === 'number' &&
    isValidCoord(location.previousLatitude, location.previousLongitude)
  ) {
    return [
      [location.previousLongitude, location.previousLatitude],
      [location.longitude, location.latitude],
    ] as Array<[number, number]>
  }

  return [[location.longitude, location.latitude]] as Array<[number, number]>
}

function buildRouteCollection(liveLocations: LiveVehicleLocation[]): FeatureCollection<LineString | Point> {
  return {
    type: 'FeatureCollection',
    features: [...liveLocations
      .map((location) => ({
        location,
        routeCoordinates: getDisplayRouteCoordinates(location),
      }))
      .filter((entry) => entry.routeCoordinates.length > 1)
      .map((entry) => ({
        type: 'Feature' as const,
        properties: {
          vehicleId: entry.location.vehicleId,
        },
        geometry: {
          type: 'LineString' as const,
          coordinates: entry.routeCoordinates,
        },
      })),
    // Destination pins.
    ...liveLocations
      .filter((location) => (location.plannedRouteCoordinates?.length ?? 0) > 1)
      .map((location) => ({
        type: 'Feature' as const,
        properties: { vehicleId: location.vehicleId },
        geometry: { type: 'Point' as const, coordinates: location.plannedRouteCoordinates!.slice(-1)[0] },
      }))],
  }
}

function toLeafletRoute(routeCoordinates: Array<[number, number]> | undefined) {
  return (routeCoordinates ?? [])
    .filter((point) => Array.isArray(point) && point.length === 2 && isValidCoord(point[1], point[0]))
    .map(([longitude, latitude]) => [latitude, longitude] as LatLngExpression)
}

type LngLat = [number, number]

/** Drives a marker to its new position instead of jumping there. Returns a function that stops it. */
function glide(from: LngLat, to: LngLat, durationMs: number, place: (point: LngLat) => void) {
  let frame = 0
  const startedAt = performance.now()
  const step = (now: number) => {
    const progress = Math.min(1, Math.max(0, (now - startedAt) / durationMs))
    place([from[0] + (to[0] - from[0]) * progress, from[1] + (to[1] - from[1]) * progress])
    if (progress < 1) frame = requestAnimationFrame(step)
  }
  frame = requestAnimationFrame(step)
  return () => cancelAnimationFrame(frame)
}

interface FleetCamera {
  container: HTMLElement
  contains: (point: LngLat) => boolean
  fit: (points: LngLat[]) => void
  follow: (point: LngLat, zoomIn: boolean) => void
  onDrag: (handler: () => void) => () => void
}

/**
 * Follows the selected vehicle, or keeps the whole fleet in view, until the person moves the map themselves.
 * Selecting a vehicle or pressing Fit All hands control back.
 */
function useFleetCamera(
  camera: FleetCamera | null,
  liveLocations: LiveVehicleLocation[],
  focusedVehicleId: string | null | undefined,
  fitAllSignal: number,
  onReleaseFocus?: () => void,
) {
  const movedByUserRef = useRef(false)
  const lastRef = useRef<{ camera: FleetCamera | null; focused: string | null; fitAllSignal: number }>({
    camera: null, focused: null, fitAllSignal: 0,
  })

  useEffect(() => {
    if (!camera) return
    const takeOver = () => { movedByUserRef.current = true }
    const stopDrag = camera.onDrag(() => {
      takeOver()
      onReleaseFocus?.()
    })
    camera.container.addEventListener('pointerdown', takeOver, true)
    camera.container.addEventListener('wheel', takeOver, { capture: true, passive: true })
    return () => {
      stopDrag()
      camera.container.removeEventListener('pointerdown', takeOver, true)
      camera.container.removeEventListener('wheel', takeOver, true)
    }
  }, [camera, onReleaseFocus])

  useEffect(() => {
    if (!camera || liveLocations.length === 0) return
    const last = lastRef.current
    const focused = focusedVehicleId ?? null
    const asked = last.camera !== camera || last.fitAllSignal !== fitAllSignal || (focused !== null && focused !== last.focused)
    lastRef.current = { camera, focused, fitAllSignal }
    if (asked) movedByUserRef.current = false

    const target = focused ? liveLocations.find((location) => location.vehicleId === focused) : undefined
    if (target) {
      camera.follow([target.longitude, target.latitude], asked)
      return
    }

    const points = liveLocations.map((location): LngLat => [location.longitude, location.latitude])
    if (asked || (!movedByUserRef.current && !points.every(camera.contains))) camera.fit(points)
  }, [camera, fitAllSignal, focusedVehicleId, liveLocations])
}

function LeafletViewport({
  liveLocations,
  focus,
  focusedVehicleId,
  fitAllSignal = 0,
  onReleaseFocus,
}: {
  liveLocations: LiveVehicleLocation[]
  focus?: LeafletFocusLocation | null
  focusedVehicleId?: string | null
  fitAllSignal?: number
  onReleaseFocus?: () => void
}) {
  const map = useMap()
  // The map can be created before its container is on the page; fitting it at zero size leaves a useless zoom.
  const [hasSize, setHasSize] = useState(false)

  // Ensure Leaflet recalculates size whenever sidebar toggles or container resizes
  useEffect(() => {
    const container = map.getContainer()
    const observer = new ResizeObserver(() => {
      map.invalidateSize({ pan: false })
      setHasSize(container.clientWidth > 0 && container.clientHeight > 0)
    })
    observer.observe(container)
    const timer = window.setTimeout(() => map.invalidateSize({ pan: false }), 120)
    return () => {
      observer.disconnect()
      window.clearTimeout(timer)
      // Leaflet finishes a zoom on a timer, even on a map that is gone by then, and throws.
      ;(map as unknown as { _animatingZoom: boolean })._animatingZoom = false
    }
  }, [map])

  const camera = useMemo<FleetCamera | null>(() => hasSize ? {
    container: map.getContainer(),
    contains: ([lng, lat]) => map.getBounds().contains([lat, lng]),
    fit: (points) => {
      if (points.length > 1) {
        map.fitBounds(L.latLngBounds(points.map(([lng, lat]) => [lat, lng])), { padding: [42, 42], maxZoom: 14 })
      } else {
        map.setView([points[0][1], points[0][0]], 14, { animate: true })
      }
    },
    follow: ([lng, lat], zoomIn) => {
      if (zoomIn) map.setView([lat, lng], 15, { animate: true })
      else map.panTo([lat, lng])
    },
    onDrag: (handler) => {
      map.on('dragstart', handler)
      return () => { map.off('dragstart', handler) }
    },
  } : null, [hasSize, map])

  useFleetCamera(camera, liveLocations, focusedVehicleId, fitAllSignal, onReleaseFocus)

  const showFocus = liveLocations.length === 0 && focus && isValidCoord(focus.latitude, focus.longitude)
  const focusLat = showFocus ? focus.latitude : null
  const focusLng = showFocus ? focus.longitude : null
  useEffect(() => {
    if (focusLat != null && focusLng != null) map.setView([focusLat, focusLng], 13, { animate: true })
  }, [focusLat, focusLng, map])

  return null
}

function LeafletVehicleMarker({
  location,
  onSelectVehicle,
}: {
  location: LiveVehicleLocation
  onSelectVehicle?: (vehicleId: string) => void
}) {
  const { vehicleId, latitude, longitude, capturedAt } = location
  const markerRef = useRef<L.Marker | null>(null)
  const capturedAtRef = useRef(capturedAt)
  // Only where the marker first appears; after that it is moved below.
  const [firstPosition] = useState<LatLngExpression>([latitude, longitude])

  useEffect(() => {
    const marker = markerRef.current
    if (!marker) return
    const from = marker.getLatLng()
    const durationMs = glideDurationMs(capturedAtRef.current, capturedAt)
    capturedAtRef.current = capturedAt
    return glide([from.lng, from.lat], [longitude, latitude], durationMs, ([lng, lat]) => marker.setLatLng([lat, lng]))
  }, [capturedAt, latitude, longitude])

  const html = buildMarkerSvg(location)
  const icon = useMemo(() => buildVehicleIcon(html), [html])

  return (
    <Marker
      ref={markerRef}
      position={firstPosition}
      icon={icon}
      eventHandlers={{ click: () => onSelectVehicle?.(vehicleId) }}
    >
      <Popup>
        <div dangerouslySetInnerHTML={{ __html: buildPopupHtml(location) }} />
      </Popup>
    </Marker>
  )
}

function LeafletTrackingMap({
  liveLocations,
  focus,
  loading,
  theme,
  focusedVehicleId,
  fitAllSignal,
  heightClassName,
  fallbackReason,
  onSelectVehicle,
  onReleaseFocus,
}: {
  liveLocations: LiveVehicleLocation[]
  focus?: LeafletFocusLocation | null
  loading: boolean
  theme: 'light' | 'dark'
  focusedVehicleId?: string | null
  fitAllSignal?: number
  heightClassName: string
  fallbackReason?: string | null
  onSelectVehicle?: (vehicleId: string) => void
  onReleaseFocus?: () => void
}) {
  const center: LatLngExpression = liveLocations[0]
    ? [liveLocations[0].latitude, liveLocations[0].longitude]
    : focus && isValidCoord(focus.latitude, focus.longitude)
      ? [focus.latitude, focus.longitude]
      : DEFAULT_LEAFLET_CENTER

  const focusIcon = useMemo(() => buildFocusIcon(), [])

  return (
    <div
      className={cn(
        'relative overflow-hidden rounded-xl border border-[color:var(--app-border)] bg-[color:var(--app-surface)]',
        theme === 'dark' ? 'prodsync-leaflet-dark' : '',
        heightClassName === 'h-full' && 'h-full',
      )}
    >
      {fallbackReason ? (
        <span className="pointer-events-none absolute left-14 top-3 z-[400] rounded-md border border-white/25 bg-zinc-950/85 px-2.5 py-1 text-[11px] font-medium text-white backdrop-blur-sm">
          {fallbackReason}
        </span>
      ) : null}
      <MapContainer
        center={center}
        zoom={12}
        className={cn('w-full', heightClassName)}
        scrollWheelZoom={false}
      >
        <TileLayer attribution={MAP_CONFIG.osmAttribution} url={MAP_CONFIG.osmTileUrl} />
        <LeafletViewport
          liveLocations={liveLocations}
          focus={focus}
          focusedVehicleId={focusedVehicleId}
          fitAllSignal={fitAllSignal}
          onReleaseFocus={onReleaseFocus}
        />

        {liveLocations.map((location) => {
          const route = toLeafletRoute(getDisplayRouteCoordinates(location))
          if (route.length < 2) return null
          const planned = (location.plannedRouteCoordinates?.length ?? 0) > 1
          // Dashed when there is no road route to show, so a straight line does not pass for one.
          const dashArray = planned && location.plannedRouteProvider !== 'mapbox' ? '6 8' : undefined
          return (
            <Fragment key={`${location.vehicleId}-route`}>
              <Polyline
                positions={route}
                pathOptions={{ color: 'var(--app-accent)', weight: 3.5, opacity: 0.85, dashArray }}
              />
              {planned ? (
                <CircleMarker
                  center={route[route.length - 1]}
                  radius={7}
                  pathOptions={{ color: '#ffffff', weight: 2.5, fillColor: '#DC2626', fillOpacity: 1 }}
                >
                  <Popup>{`${location.vehicleName} · Destination`}</Popup>
                </CircleMarker>
              ) : null}
            </Fragment>
          )
        })}

        {liveLocations.map((location) => (
          <LeafletVehicleMarker key={location.vehicleId} location={location} onSelectVehicle={onSelectVehicle} />
        ))}

        {liveLocations.length === 0 && focus && isValidCoord(focus.latitude, focus.longitude) ? (
          <Marker position={[focus.latitude, focus.longitude]} icon={focusIcon}>
            <Popup>
              <div className="min-w-[180px]">
                <p className="text-sm font-semibold text-zinc-900">{focus.label}</p>
                {focus.description ? <p className="mt-1 text-xs text-zinc-600">{focus.description}</p> : null}
              </div>
            </Popup>
          </Marker>
        ) : null}
      </MapContainer>

      {liveLocations.length === 0 ? (
        <div className="border-t border-[color:var(--app-hairline)] bg-[color:var(--app-surface-recessed)] px-4 py-2.5 text-[12px] text-[color:var(--app-muted)]">
          {loading
            ? 'Syncing fleet coordinates...'
            : focus
              ? `Centered on ${focus.label}. Active trips and shared driver locations appear here automatically.`
              : 'Map is ready. Start a trip or enable driver GPS sharing to track vehicles in real time.'}
        </div>
      ) : null}
    </div>
  )
}

export const TransportTrackingMap = memo(function TransportTrackingMap({
  projectId,
  liveLocations,
  liveMeta,
  loading,
  hasActiveTrips,
  leafletFocusLocation,
  mapModeOverride = 'auto',
  isMapVisible = true,
  focusedVehicleId = null,
  fitAllSignal = 0,
  heightClassName = 'h-[380px] sm:h-[420px]',
  onSelectVehicle,
  onReleaseFocus,
}: TransportTrackingMapProps) {
  const { theme } = useTheme()
  const containerRef = useRef<HTMLDivElement | null>(null)
  const markersRef = useRef<Map<string, MarkerHandle>>(new Map())
  const selectVehicleRef = useRef(onSelectVehicle)
  useEffect(() => { selectVehicleRef.current = onSelectVehicle }, [onSelectVehicle])
  const [ready, setReady] = useState<{ map: mapboxgl.Map; mapbox: typeof mapboxgl } | null>(null)
  const [mapUnavailable, setMapUnavailable] = useState(false)
  const [quotaGuardOpen, setQuotaGuardOpen] = useState(false)

  // Strictly drop phantom (0, 0) or non-finite pins
  const validLocations = useMemo(
    () => liveLocations.filter((loc) => isValidCoord(loc.latitude, loc.longitude)),
    [liveLocations],
  )

  const routeCollection = useMemo(() => buildRouteCollection(validLocations), [validLocations])
  const mapboxAvailable = Boolean(MAP_CONFIG.publicToken && (liveMeta?.mapEnabled ?? false))

  // Mapbox Free-Tier Guardrail: only spin up Mapbox GL when activeTrips > 0 AND map is actively visible.
  // Not tied to the browser tab: every return to it would then load, and be billed for, a new map.
  const wantsMapbox =
    isMapVisible &&
    hasActiveTrips &&
    (mapModeOverride === 'mapbox'
      ? mapboxAvailable
      : mapModeOverride === 'osm'
        ? false
        : Boolean(liveMeta?.provider === 'mapbox' && liveMeta?.mapEnabled))
  const shouldUseMapbox = mapboxAvailable && wantsMapbox && !mapUnavailable

  const mapboxStyle =
    theme === 'dark' ? 'mapbox://styles/mapbox/dark-v11' : 'mapbox://styles/mapbox/light-v11'

  useEffect(() => {
    if (!shouldUseMapbox || !containerRef.current) {
      return
    }

    const routeColor = theme === 'dark' ? '#F5F0EA' : '#17110D'
    let disposed = false
    let map: mapboxgl.Map | null = null
    const markers = markersRef.current

    void (async () => {
      try {
        const loadCheckRes = await apiFetch('/maps/mapbox-load-check', {
          method: 'POST',
          body: JSON.stringify({ projectId }),
        })
        const loadQuota = await readApiJson<{ allowed: boolean; fallbackEngine?: string | null }>(loadCheckRes)
        if (!loadQuota.allowed) {
          if (!disposed) {
            setQuotaGuardOpen(true)
            setMapUnavailable(true)
          }
          return
        }
      } catch {
        if (!disposed) {
          setQuotaGuardOpen(true)
          setMapUnavailable(true)
        }
        return
      }

      if (disposed || !containerRef.current) return

      const module = await import('mapbox-gl')
      if (disposed || !containerRef.current) return

      const mapbox = module.default
      mapbox.accessToken = MAP_CONFIG.publicToken
      map = new mapbox.Map({
        container: containerRef.current,
        style: mapboxStyle,
        attributionControl: false,
      })

      map.addControl(new mapbox.NavigationControl({ showCompass: false }), 'top-right')
      // Mapbox refuses tiles when the token does not allow this web address, which leaves an empty grey map.
      map.on('error', ({ error }) => {
        const { status } = error as Error & { status?: number }
        if (!disposed && (status === 401 || status === 403)) setMapUnavailable(true)
      })
      map.on('load', () => {
        if (disposed) return

        if (!map?.getSource(ROUTE_SOURCE_ID)) {
          map?.addSource(ROUTE_SOURCE_ID, {
            type: 'geojson',
            data: buildRouteCollection([]),
          })
        }

        map?.addLayer({
          id: `${ROUTE_SOURCE_ID}-halo`,
          type: 'line',
          source: ROUTE_SOURCE_ID,
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: { 'line-color': routeColor, 'line-width': 7, 'line-opacity': 0.28 },
        })

        map?.addLayer({
          id: `${ROUTE_SOURCE_ID}-path`,
          type: 'line',
          source: ROUTE_SOURCE_ID,
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: { 'line-color': routeColor, 'line-width': 3.5, 'line-opacity': 0.94 },
        })

        map?.addLayer({
          id: `${ROUTE_SOURCE_ID}-destination`,
          type: 'circle',
          source: ROUTE_SOURCE_ID,
          filter: ['==', ['geometry-type'], 'Point'],
          paint: { 'circle-radius': 7, 'circle-color': '#DC2626', 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 2.5 },
        })

        if (map) setReady({ map, mapbox })
      })
    })().catch(() => {
      if (!disposed) setMapUnavailable(true)
    })

    return () => {
      disposed = true
      markers.forEach((handle) => {
        handle.stop()
        handle.popup.remove()
        handle.marker.remove()
      })
      markers.clear()
      setReady(null)
      map?.remove()
    }
  }, [mapboxStyle, projectId, shouldUseMapbox, theme])

  // Keep Mapbox sized properly when sidebar toggles or fullscreen opens/closes (throttled to rAF for 60fps)
  useEffect(() => {
    if (!ready || !containerRef.current) return
    const { map } = ready
    const container = containerRef.current
    let rafId: number | null = null

    const scheduleResize = () => {
      if (rafId !== null) return
      rafId = window.requestAnimationFrame(() => {
        rafId = null
        map.resize()
      })
    }

    const observer = new ResizeObserver(scheduleResize)
    observer.observe(container)
    window.addEventListener('resize', scheduleResize)
    const settleTimer = window.setTimeout(scheduleResize, 280)

    return () => {
      observer.disconnect()
      window.removeEventListener('resize', scheduleResize)
      window.clearTimeout(settleTimer)
      if (rafId !== null) window.cancelAnimationFrame(rafId)
    }
  }, [ready])

  useEffect(() => {
    if (!ready) return
    const source = ready.map.getSource(ROUTE_SOURCE_ID) as mapboxgl.GeoJSONSource | undefined
    source?.setData(routeCollection)
  }, [ready, routeCollection])

  useEffect(() => {
    if (!ready) return
    const { map, mapbox } = ready
    const activeVehicleIds = new Set(validLocations.map((location) => location.vehicleId))

    markersRef.current.forEach((handle, vehicleId) => {
      if (activeVehicleIds.has(vehicleId)) return
      handle.stop()
      handle.popup.remove()
      handle.marker.remove()
      markersRef.current.delete(vehicleId)
    })

    validLocations.forEach((location) => {
      const known = markersRef.current.get(location.vehicleId)
      if (known) {
        const html = buildMarkerSvg(location)
        if (known.html !== html) known.element.innerHTML = known.html = html
        known.popup.setHTML(buildPopupHtml(location))
        // Another vehicle moved, not this one: leave any glide in progress alone.
        if (known.capturedAt === location.capturedAt) return

        const durationMs = glideDurationMs(known.capturedAt, location.capturedAt)
        const { lng, lat } = known.marker.getLngLat()
        known.capturedAt = location.capturedAt
        known.stop()
        known.stop = glide([lng, lat], [location.longitude, location.latitude], durationMs, (point) => {
          known.marker.setLngLat(point)
          known.popup.setLngLat(point)
        })
        return
      }

      const element = buildMarkerElement(location)
      const popup = new mapbox.Popup({ closeButton: false, closeOnClick: false, offset: 20 }).setHTML(
        buildPopupHtml(location),
      )
      const marker = new mapbox.Marker({ element, anchor: 'center' })
        .setLngLat([location.longitude, location.latitude])
        .addTo(map)

      element.addEventListener('mouseenter', () => popup.setLngLat(marker.getLngLat()).addTo(map))
      element.addEventListener('mouseleave', () => popup.remove())
      element.addEventListener('click', () => {
        selectVehicleRef.current?.(location.vehicleId)
        popup.setLngLat(marker.getLngLat()).addTo(map)
      })

      markersRef.current.set(location.vehicleId, {
        marker, popup, element, html: buildMarkerSvg(location), stop: () => undefined, capturedAt: location.capturedAt,
      })
    })
  }, [ready, validLocations])

  const camera = useMemo<FleetCamera | null>(() => {
    if (!ready) return null
    const { map, mapbox } = ready
    return {
      container: map.getContainer(),
      contains: (point) => map.getBounds()?.contains(point) ?? false,
      fit: (points) => {
        const bounds = new mapbox.LngLatBounds()
        points.forEach((point) => bounds.extend(point))
        map.fitBounds(bounds, { padding: 54, maxZoom: 13.5, duration: 500 })
      },
      follow: (center, zoomIn) => map.easeTo({ center, duration: 500, ...(zoomIn ? { zoom: 14.5 } : {}) }),
      onDrag: (handler) => {
        map.on('dragstart', handler)
        return () => { map.off('dragstart', handler) }
      },
    }
  }, [ready])
  useFleetCamera(camera, validLocations, focusedVehicleId, fitAllSignal, onReleaseFocus)

  if (!shouldUseMapbox) {
    return (
      <LeafletTrackingMap
        liveLocations={validLocations}
        focus={leafletFocusLocation}
        loading={loading}
        theme={theme}
        focusedVehicleId={focusedVehicleId}
        fitAllSignal={fitAllSignal}
        heightClassName={heightClassName}
        fallbackReason={
          quotaGuardOpen || liveMeta?.fallbackActive || liveMeta?.mode === 'fallback'
            ? 'OSM Failsafe · Quota Guard'
            : null
        }
        onSelectVehicle={onSelectVehicle}
        onReleaseFocus={onReleaseFocus}
      />
    )
  }

  return (
    <div
      className={cn(
        'overflow-hidden rounded-xl border border-[color:var(--app-border)] bg-[color:var(--app-surface)]',
        heightClassName === 'h-full' && 'h-full',
      )}
    >
      <div ref={containerRef} className={cn('w-full', heightClassName)} />
    </div>
  )
})

/* -------------------------------------------------------------------------- */
/*  Portalized Fullscreen Interactive Fleet Map Modal                         */
/* -------------------------------------------------------------------------- */

export function FullscreenTransportMapModal({
  open,
  onClose,
  projectId,
  liveLocations,
  liveMeta,
  loading,
  hasActiveTrips,
  leafletFocusLocation,
  mapModeOverride,
  focusedVehicleId: controlledFocusedVehicleId,
  filter: filterMode,
  onChangeFilter: setFilterMode,
  onFocusVehicle,
  onFitAll,
  onAttachMapSlot,
}: {
  open: boolean
  onClose: () => void
  projectId?: string
  liveLocations: LiveVehicleLocation[]
  liveMeta: LiveTrackingMeta | null
  loading: boolean
  hasActiveTrips: boolean
  leafletFocusLocation?: LeafletFocusLocation | null
  mapModeOverride?: MapProviderMode
  focusedVehicleId?: string | null
  filter: MapGpsFilter
  onChangeFilter: (filter: MapGpsFilter) => void
  onFocusVehicle?: (id: string | null) => void
  onFitAll?: () => void
  onAttachMapSlot?: (slot: HTMLDivElement | null) => void
}) {
  const [localFocusedVehicleId, setLocalFocusedVehicleId] = useState<string | null>(null)
  const [fitAllSignal, setFitAllSignal] = useState(0)
  const focusedVehicleId = controlledFocusedVehicleId !== undefined ? controlledFocusedVehicleId : localFocusedVehicleId
  const setFocusedVehicleId = onFocusVehicle ?? setLocalFocusedVehicleId
  const [drawerOpen, setDrawerOpen] = useState(true)

  useEffect(() => {
    if (!open) {
      onAttachMapSlot?.(null)
    }
  }, [open, onAttachMapSlot])

  const validLocations = useMemo(
    () => liveLocations.filter((l) => isValidCoord(l.latitude, l.longitude)),
    [liveLocations],
  )

  const filteredLocations = useMemo(() => filterByGps(validLocations, filterMode), [filterMode, validLocations])

  return (
    <AppModal
      open={open}
      onClose={onClose}
      kicker="Live Fleet Map"
      title="Production Transport Map"
      subtitle="Inspect active routes, stationary on-set vehicles, and GPS signal freshness."
      maxWidthClassName="max-w-[94vw]"
      panelClassName="h-[88dvh] max-h-[88dvh]"
      bodyClassName="flex min-h-0 flex-1 flex-col overflow-hidden p-0"
    >
      {/* Map Controls Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[color:var(--app-border)] bg-[color:var(--app-surface-recessed)] px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'all', label: `All (${validLocations.length})` },
              { id: 'live', label: 'En Route' },
              { id: 'static', label: 'Static' },
              { id: 'stale', label: 'Stale' },
            ] as const
          ).map((chip) => {
            const active = filterMode === chip.id
            return (
              <button
                key={chip.id}
                type="button"
                onClick={() => {
                  setFilterMode(chip.id)
                  setFocusedVehicleId(null)
                }}
                className={cn(
                  'h-7 rounded-md border px-2.5 text-[11.5px] font-medium transition-colors',
                  active
                    ? 'border-[color:var(--app-accent-border)] bg-[color:var(--app-accent-soft)] text-[color:var(--app-accent-soft-text)]'
                    : 'border-[color:var(--app-border)] bg-[color:var(--app-surface)] text-[color:var(--app-muted)] hover:text-[color:var(--app-text)]',
                )}
              >
                {chip.label}
              </button>
            )
          })}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setFocusedVehicleId(null)
              setFitAllSignal((c) => c + 1)
              onFitAll?.()
            }}
            className={cn(FORM_BTN_SECONDARY, 'h-7 px-2.5 text-[11.5px]')}
          >
            <LocateFixed className="h-3.5 w-3.5" strokeWidth={1.75} />
            <span>Fit All</span>
          </button>
          <button
            type="button"
            onClick={() => setDrawerOpen((c) => !c)}
            className={cn(FORM_BTN_SECONDARY, 'h-7 px-2.5 text-[11.5px]')}
          >
            {drawerOpen ? <PanelRightClose className="h-3.5 w-3.5" /> : <PanelRightOpen className="h-3.5 w-3.5" />}
            <span className="hidden sm:inline">{drawerOpen ? 'Hide Fleet' : 'Show Fleet'}</span>
          </button>
        </div>
      </div>

      {/* Main Split Map + Collapsible Drawer */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        <div className="min-h-0 flex-1 p-3">
          {onAttachMapSlot ? (
            <div ref={onAttachMapSlot} className="h-[calc(88dvh-165px)] w-full" />
          ) : (
            <TransportTrackingMap
              projectId={projectId}
              liveLocations={filteredLocations}
              liveMeta={liveMeta}
              loading={loading}
              hasActiveTrips={hasActiveTrips}
              leafletFocusLocation={leafletFocusLocation}
              mapModeOverride={mapModeOverride}
              isMapVisible={open}
              focusedVehicleId={focusedVehicleId}
              fitAllSignal={fitAllSignal}
              heightClassName="h-[calc(88dvh-165px)]"
              onSelectVehicle={(id) => setFocusedVehicleId(id)}
            />
          )}
        </div>

        {drawerOpen ? (
          <aside className="hidden w-80 shrink-0 flex-col border-l border-[color:var(--app-border)] bg-[color:var(--app-surface)] md:flex">
            <div className="border-b border-[color:var(--app-hairline)] px-4 py-3">
              <p className="text-[11px] font-medium uppercase tracking-wider text-[color:var(--app-muted)]">
                Tracked Fleet ({filteredLocations.length})
              </p>
            </div>
            <div className="min-h-0 flex-1 divide-y divide-[color:var(--app-hairline)] overflow-y-auto settings-scrollbar">
              {filteredLocations.length === 0 ? (
                <div className="px-4 py-8 text-center text-[12.5px] text-[color:var(--app-muted)]">
                  No vehicles match this GPS filter.
                </div>
              ) : (
                filteredLocations.map((loc) => {
                  const selected = focusedVehicleId === loc.vehicleId
                  return (
                    <button
                      key={loc.vehicleId}
                      type="button"
                      onClick={() => setFocusedVehicleId(loc.vehicleId)}
                      className={cn(
                        'flex w-full items-start justify-between gap-2 px-4 py-3 text-left transition-colors hover:bg-[color:var(--app-surface-hover)]',
                        selected && 'bg-[color:var(--app-accent-soft)]',
                      )}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <Car className="h-3.5 w-3.5 shrink-0 text-[color:var(--app-accent)]" />
                          <span className="truncate text-[13px] font-medium text-[color:var(--app-text)]">
                            {loc.vehicleName}
                          </span>
                        </div>
                        <p className="mt-0.5 truncate text-[11.5px] text-[color:var(--app-muted)]">
                          {loc.driverName ?? 'Unassigned'} · {formatStatus(loc.movingStatus, loc.gpsStatus)}
                        </p>
                        <p className="mt-0.5 text-[11px] tabular-nums text-[color:var(--app-muted)]">
                          {loc.speedKph != null ? `${Math.round(loc.speedKph)} km/h` : '0 km/h'} · {timeAgo(loc.capturedAt)}
                        </p>
                      </div>
                      <ChevronRight className="mt-1 h-3.5 w-3.5 shrink-0 text-[color:var(--app-muted)]" />
                    </button>
                  )
                })
              )}
            </div>
          </aside>
        ) : null}
      </div>
    </AppModal>
  )
}

export { Maximize2, Navigation, Radio }
