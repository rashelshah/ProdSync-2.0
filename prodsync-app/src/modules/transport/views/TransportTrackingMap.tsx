import { memo, useEffect, useMemo, useRef, useState } from 'react'
import L, { type LatLngExpression } from 'leaflet'
import type mapboxgl from 'mapbox-gl'
import type { FeatureCollection, LineString } from 'geojson'
import { MapContainer, Marker, Polyline, Popup, TileLayer, useMap } from 'react-leaflet'
import { Car, ChevronRight, LocateFixed, Maximize2, Navigation, PanelRightClose, PanelRightOpen, Radio } from 'lucide-react'
import 'leaflet/dist/leaflet.css'
import 'mapbox-gl/dist/mapbox-gl.css'
import { AppModal } from '@/components/shared/AppModal'
import { FORM_BTN_SECONDARY } from '@/components/shared/formClasses'
import { useTheme } from '@/components/theme/ThemeProvider'
import { MAP_CONFIG, type MapProviderMode } from '@/config/map.config'
import { apiFetch, readApiJson } from '@/lib/api'
import { cn, timeAgo } from '@/utils'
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
  onExpandClick?: () => void
  onSelectVehicle?: (vehicleId: string) => void
}

type MarkerHandle = {
  marker: mapboxgl.Marker
  popup: mapboxgl.Popup
  element: HTMLDivElement
  animationFrame: number | null
  lastCapturedAt: string | null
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
  const speedText = location.speedKph != null ? `${Math.round(location.speedKph)} km/h` : 'Stationary'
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

function buildLeafletIcon(tone: 'vehicle' | 'focus', location?: LiveVehicleLocation) {
  if (tone === 'vehicle' && location) {
    return L.divIcon({
      className: 'transport-custom-marker',
      html: buildMarkerSvg(location),
      iconSize: [40, 40],
      iconAnchor: [20, 20],
      popupAnchor: [0, -20],
    })
  }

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

function buildRouteCollection(liveLocations: LiveVehicleLocation[]): FeatureCollection<LineString> {
  return {
    type: 'FeatureCollection',
    features: liveLocations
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
  }
}

function interpolateRoute(routeCoordinates: Array<[number, number]>, progress: number): [number, number] {
  if (routeCoordinates.length === 0) return [0, 0]
  if (routeCoordinates.length === 1 || progress <= 0) return routeCoordinates[0]
  if (progress >= 1) return routeCoordinates[routeCoordinates.length - 1]

  const segments = routeCoordinates.slice(1).map((coordinate, index) => {
    const previous = routeCoordinates[index]
    const deltaX = coordinate[0] - previous[0]
    const deltaY = coordinate[1] - previous[1]
    return { from: previous, to: coordinate, length: Math.hypot(deltaX, deltaY) }
  })
  const totalLength = segments.reduce((sum, segment) => sum + segment.length, 0)
  if (totalLength <= 0) return routeCoordinates[routeCoordinates.length - 1]

  let remaining = totalLength * progress
  for (const segment of segments) {
    if (remaining <= segment.length) {
      const segmentProgress = segment.length === 0 ? 0 : remaining / segment.length
      return [
        segment.from[0] + (segment.to[0] - segment.from[0]) * segmentProgress,
        segment.from[1] + (segment.to[1] - segment.from[1]) * segmentProgress,
      ]
    }
    remaining -= segment.length
  }

  return routeCoordinates[routeCoordinates.length - 1]
}

function closestProgressOnRoute(routeCoordinates: Array<[number, number]>, point: [number, number]) {
  if (routeCoordinates.length < 2) return 0

  let totalLength = 0
  let traversed = 0
  let bestProgress = 0
  let bestDistance = Number.POSITIVE_INFINITY

  for (let index = 1; index < routeCoordinates.length; index += 1) {
    const start = routeCoordinates[index - 1]
    const end = routeCoordinates[index]
    const segmentLength = Math.hypot(end[0] - start[0], end[1] - start[1])
    if (segmentLength > 0) totalLength += segmentLength
  }
  if (totalLength === 0) return 0

  for (let index = 1; index < routeCoordinates.length; index += 1) {
    const start = routeCoordinates[index - 1]
    const end = routeCoordinates[index]
    const deltaX = end[0] - start[0]
    const deltaY = end[1] - start[1]
    const segmentLength = Math.hypot(deltaX, deltaY)
    if (segmentLength === 0) continue

    const projection = Math.max(
      0,
      Math.min(1, ((point[0] - start[0]) * deltaX + (point[1] - start[1]) * deltaY) / (segmentLength * segmentLength)),
    )
    const projectedPoint: [number, number] = [start[0] + deltaX * projection, start[1] + deltaY * projection]
    const projectedDistance = Math.hypot(point[0] - projectedPoint[0], point[1] - projectedPoint[1])

    if (projectedDistance < bestDistance) {
      bestDistance = projectedDistance
      bestProgress = (traversed + segmentLength * projection) / totalLength
    }
    traversed += segmentLength
  }

  return bestProgress
}

function resolvePredictedCoordinate(
  location: LiveVehicleLocation,
  routeCoordinates: Array<[number, number]>,
  now: number,
): [number, number] {
  const capturedAt = new Date(location.capturedAt).getTime()
  const expectedNextUpdateAt = location.expectedNextUpdateAt ? new Date(location.expectedNextUpdateAt).getTime() : Number.NaN

  if (!Number.isFinite(capturedAt) || !Number.isFinite(expectedNextUpdateAt) || expectedNextUpdateAt <= capturedAt) {
    return [location.longitude, location.latitude]
  }

  const progressStart = closestProgressOnRoute(routeCoordinates, [location.longitude, location.latitude])
  const maxProgress = Math.min(0.985, progressStart + (1 - progressStart) * 0.92)
  const elapsedProgress = Math.max(0, Math.min(1, (now - capturedAt) / (expectedNextUpdateAt - capturedAt)))

  return interpolateRoute(routeCoordinates, progressStart + (maxProgress - progressStart) * elapsedProgress)
}

function toLeafletRoute(routeCoordinates: Array<[number, number]> | undefined) {
  return (routeCoordinates ?? [])
    .filter((point) => Array.isArray(point) && point.length === 2 && isValidCoord(point[1], point[0]))
    .map(([longitude, latitude]) => [latitude, longitude] as LatLngExpression)
}

function leafletLocationKey(
  liveLocations: LiveVehicleLocation[],
  focus?: LeafletFocusLocation | null,
  focusedVehicleId?: string | null,
  fitAllSignal?: number,
) {
  return JSON.stringify({
    fitAllSignal,
    focusedVehicleId,
    focus: focus ? [focus.latitude, focus.longitude] : null,
    locations: liveLocations.map((location) => [
      location.vehicleId,
      location.latitude,
      location.longitude,
      location.capturedAt,
    ]),
  })
}

function LeafletViewport({
  liveLocations,
  focus,
  focusedVehicleId,
  fitAllSignal,
}: {
  liveLocations: LiveVehicleLocation[]
  focus?: LeafletFocusLocation | null
  focusedVehicleId?: string | null
  fitAllSignal?: number
}) {
  const map = useMap()
  const viewportKey = useMemo(
    () => leafletLocationKey(liveLocations, focus, focusedVehicleId, fitAllSignal),
    [fitAllSignal, focus, focusedVehicleId, liveLocations],
  )

  // Ensure Leaflet recalculates size whenever sidebar toggles or container resizes
  useEffect(() => {
    const container = map.getContainer()
    const observer = new ResizeObserver(() => {
      map.invalidateSize({ pan: false })
    })
    observer.observe(container)
    const timer = window.setTimeout(() => map.invalidateSize({ pan: false }), 120)
    return () => {
      observer.disconnect()
      window.clearTimeout(timer)
    }
  }, [map])

  useEffect(() => {
    if (focusedVehicleId) {
      const match = liveLocations.find((l) => l.vehicleId === focusedVehicleId)
      if (match) {
        map.setView([match.latitude, match.longitude], 15, { animate: true })
        return
      }
    }

    const points =
      liveLocations.length > 0
        ? liveLocations.map((location) => [location.latitude, location.longitude] as LatLngExpression)
        : focus && isValidCoord(focus.latitude, focus.longitude)
          ? [[focus.latitude, focus.longitude] as LatLngExpression]
          : []

    if (points.length > 1) {
      map.fitBounds(L.latLngBounds(points), {
        padding: [42, 42],
        maxZoom: 14,
      })
      return
    }

    if (points.length === 1) {
      map.setView(points[0], 13, { animate: true })
    }
  }, [focusedVehicleId, liveLocations, focus, map, viewportKey])

  return null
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
}) {
  const center: LatLngExpression = liveLocations[0]
    ? [liveLocations[0].latitude, liveLocations[0].longitude]
    : focus && isValidCoord(focus.latitude, focus.longitude)
      ? [focus.latitude, focus.longitude]
      : DEFAULT_LEAFLET_CENTER

  const focusIcon = useMemo(() => buildLeafletIcon('focus'), [])

  return (
    <div
      className={cn(
        'relative overflow-hidden rounded-xl border border-[color:var(--app-border)] bg-[color:var(--app-surface)]',
        theme === 'dark' ? 'prodsync-leaflet-dark' : '',
        heightClassName === 'h-full' && 'h-full',
      )}
    >
      {fallbackReason ? (
        <span className="pointer-events-none absolute left-3 top-3 z-[400] rounded-md border border-white/25 bg-zinc-950/85 px-2.5 py-1 text-[11px] font-medium text-white backdrop-blur-sm">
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
        />

        {liveLocations.map((location) => {
          const route = toLeafletRoute(getDisplayRouteCoordinates(location))
          return route.length > 1 ? (
            <Polyline
              key={`${location.vehicleId}-route`}
              positions={route}
              pathOptions={{ color: 'var(--app-accent)', weight: 3.5, opacity: 0.85 }}
            />
          ) : null
        })}

        {liveLocations.map((location) => (
          <Marker
            key={location.vehicleId}
            position={[location.latitude, location.longitude]}
            icon={buildLeafletIcon('vehicle', location)}
            eventHandlers={{
              click: () => onSelectVehicle?.(location.vehicleId),
            }}
          >
            <Popup>
              <div dangerouslySetInnerHTML={{ __html: buildPopupHtml(location) }} />
            </Popup>
          </Marker>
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
}: TransportTrackingMapProps) {
  const { theme } = useTheme()
  const containerRef = useRef<HTMLDivElement | null>(null)
  const mapRef = useRef<mapboxgl.Map | null>(null)
  const mapboxRef = useRef<typeof mapboxgl | null>(null)
  const markersRef = useRef<Map<string, MarkerHandle>>(new Map())
  const hasFitBoundsRef = useRef(false)
  const [mapReady, setMapReady] = useState(false)
  const [mapUnavailable, setMapUnavailable] = useState(false)
  const [quotaGuardOpen, setQuotaGuardOpen] = useState(false)
  const [tabVisible, setTabVisible] = useState(() =>
    typeof document === 'undefined' ? true : document.visibilityState === 'visible',
  )

  useEffect(() => {
    const onVisibilityChange = () => setTabVisible(document.visibilityState === 'visible')
    document.addEventListener('visibilitychange', onVisibilityChange)
    return () => document.removeEventListener('visibilitychange', onVisibilityChange)
  }, [])

  // Strictly drop phantom (0, 0) or non-finite pins
  const validLocations = useMemo(
    () => liveLocations.filter((loc) => isValidCoord(loc.latitude, loc.longitude)),
    [liveLocations],
  )

  const routeCollection = useMemo(() => buildRouteCollection(validLocations), [validLocations])
  const mapboxAvailable = Boolean(MAP_CONFIG.publicToken && (liveMeta?.mapEnabled ?? false))

  // Mapbox Free-Tier Guardrail: only spin up Mapbox GL when activeTrips > 0 AND map is actively visible
  const wantsMapbox =
    isMapVisible &&
    tabVisible &&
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
    if (!shouldUseMapbox || !containerRef.current || mapRef.current) {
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
      mapboxRef.current = mapbox
      mapbox.accessToken = MAP_CONFIG.publicToken
      map = new mapbox.Map({
        container: containerRef.current,
        style: mapboxStyle,
        attributionControl: false,
      })

      map.addControl(new mapbox.NavigationControl({ showCompass: false }), 'top-right')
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

        mapRef.current = map
        setMapReady(true)
      })
    })().catch(() => {
      if (!disposed) setMapUnavailable(true)
    })

    return () => {
      disposed = true
      markers.forEach((handle) => {
        if (handle.animationFrame != null) cancelAnimationFrame(handle.animationFrame)
        handle.popup.remove()
        handle.marker.remove()
      })
      markers.clear()
      hasFitBoundsRef.current = false
      setMapReady(false)
      map?.remove()
      mapRef.current = null
    }
  }, [mapboxStyle, projectId, shouldUseMapbox, theme])

  // Keep Mapbox sized properly when sidebar toggles or fullscreen opens/closes (throttled to rAF for 60fps)
  useEffect(() => {
    if (!mapReady || !mapRef.current || !containerRef.current) return
    const map = mapRef.current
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
  }, [mapReady])

  useEffect(() => {
    if (!mapReady || !mapRef.current) return
    const source = mapRef.current.getSource(ROUTE_SOURCE_ID) as mapboxgl.GeoJSONSource | undefined
    source?.setData(routeCollection)
  }, [mapReady, routeCollection])

  useEffect(() => {
    if (!mapReady || !mapRef.current || !mapboxRef.current) return
    const map = mapRef.current
    const mapbox = mapboxRef.current
    const activeVehicleIds = new Set(validLocations.map((location) => location.vehicleId))

    markersRef.current.forEach((handle, vehicleId) => {
      if (activeVehicleIds.has(vehicleId)) return
      if (handle.animationFrame != null) cancelAnimationFrame(handle.animationFrame)
      handle.popup.remove()
      handle.marker.remove()
      markersRef.current.delete(vehicleId)
    })

    validLocations.forEach((location) => {
      let handle = markersRef.current.get(location.vehicleId)
      if (!handle) {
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
          onSelectVehicle?.(location.vehicleId)
          popup.setLngLat(marker.getLngLat()).addTo(map)
        })

        handle = { marker, popup, element, animationFrame: null, lastCapturedAt: null }
        markersRef.current.set(location.vehicleId, handle)
      }

      handle.element.innerHTML = buildMarkerSvg(location)
      handle.popup.setHTML(buildPopupHtml(location))

      const routeCoordinates = getDisplayRouteCoordinates(location)
      const [targetLng, targetLat] = resolvePredictedCoordinate(location, routeCoordinates, Date.now())
      if (handle.animationFrame != null) cancelAnimationFrame(handle.animationFrame)

      const startLngLat = handle.marker.getLngLat()
      const startTime = performance.now()
      const durationMs = handle.lastCapturedAt === location.capturedAt ? 0 : 900
      handle.lastCapturedAt = location.capturedAt

      if (durationMs === 0) {
        handle.marker.setLngLat([targetLng, targetLat])
        return
      }

      const animateStep = (frameTime: number) => {
        const progress = Math.min(1, (frameTime - startTime) / durationMs)
        handle?.marker.setLngLat([
          startLngLat.lng + (targetLng - startLngLat.lng) * progress,
          startLngLat.lat + (targetLat - startLngLat.lat) * progress,
        ])
        if (progress < 1) {
          handle!.animationFrame = requestAnimationFrame(animateStep)
        }
      }
      handle.animationFrame = requestAnimationFrame(animateStep)
    })
  }, [mapReady, onSelectVehicle, validLocations])

  useEffect(() => {
    if (!mapReady || !mapRef.current || !mapboxRef.current) return
    const map = mapRef.current
    const mapbox = mapboxRef.current

    if (focusedVehicleId) {
      const target = validLocations.find((l) => l.vehicleId === focusedVehicleId)
      if (target) {
        map.easeTo({ center: [target.longitude, target.latitude], zoom: 14.5, duration: 500 })
        return
      }
    }

    if (validLocations.length > 0 && (!hasFitBoundsRef.current || fitAllSignal > 0)) {
      const bounds = new mapbox.LngLatBounds()
      validLocations.forEach((loc) => bounds.extend([loc.longitude, loc.latitude]))
      map.fitBounds(bounds, { padding: 54, maxZoom: 13.5, duration: 500 })
      hasFitBoundsRef.current = true
    }
  }, [fitAllSignal, focusedVehicleId, mapReady, validLocations])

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
  onFocusVehicle?: (id: string | null) => void
  onFitAll?: () => void
  onAttachMapSlot?: (slot: HTMLDivElement | null) => void
}) {
  const [filterMode, setFilterMode] = useState<'all' | 'live' | 'static' | 'stale'>('all')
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

  const filteredLocations = useMemo(() => {
    if (filterMode === 'all') return validLocations
    return validLocations.filter((loc) => {
      if (filterMode === 'stale') return loc.gpsStatus === 'stale' || loc.movingStatus === 'stale'
      if (filterMode === 'static') return loc.gpsStatus === 'static' || (!loc.isActiveTrip && loc.movingStatus === 'idle')
      return loc.isActiveTrip || loc.gpsStatus === 'live'
    })
  }, [filterMode, validLocations])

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
