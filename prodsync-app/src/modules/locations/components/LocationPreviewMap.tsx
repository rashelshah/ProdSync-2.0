import { useEffect, useMemo, useState } from 'react'
import L, { type LatLngExpression } from 'leaflet'
import { MapContainer, Marker, Popup, TileLayer, useMap, useMapEvents } from 'react-leaflet'
import 'leaflet/dist/leaflet.css'
import { Maximize2, MapPin } from 'lucide-react'
import { useTheme } from '@/components/theme/ThemeProvider'
import { MAP_CONFIG } from '@/config/map.config'
import { EmptyState } from '@/components/system/SystemStates'
import { cn } from '@/utils'
import type { LocationType } from '../types'
import { LocationTilePreview } from './LocationTilePreview'

interface LocationPreviewMapProps {
  latitude: number | null | undefined
  longitude: number | null | undefined
  name: string
  address: string
  heightClassName?: string
  interactive?: boolean
  onSelectCoordinates?: (coords: { latitude: number; longitude: number }) => void
  onExpandClick?: () => void
  zoom?: number
  className?: string
}

function buildPinIcon(accentHex: string, dotHex: string) {
  const svg = `<svg width="28" height="36" viewBox="0 0 28 36" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M14 2C7.925 2 3 6.925 3 13c0 8.25 11 20 11 20s11-11.75 11-20c0-6.075-4.925-11-11-11Z" fill="${accentHex}" stroke="#09090B" stroke-width="2"/><circle cx="14" cy="13" r="4" fill="${dotHex}"/></svg>`
  return L.divIcon({
    className: 'prodsync-location-pin',
    html: svg,
    iconSize: [28, 36],
    iconAnchor: [14, 34],
    popupAnchor: [0, -32],
  })
}

function RecenterViewport({
  center,
  zoom,
}: {
  center: LatLngExpression
  zoom: number
}) {
  const map = useMap()
  useEffect(() => {
    map.setView(center, zoom, { animate: true })
  }, [center, map, zoom])

  useEffect(() => {
    const container = map.getContainer()
    let rafId: number | null = null
    const scheduleInvalidate = () => {
      if (rafId !== null) return
      rafId = window.requestAnimationFrame(() => {
        rafId = null
        map.invalidateSize({ pan: false })
      })
    }
    const observer = new ResizeObserver(scheduleInvalidate)
    observer.observe(container)
    const settleTimer = window.setTimeout(scheduleInvalidate, 280)
    return () => {
      observer.disconnect()
      window.clearTimeout(settleTimer)
      if (rafId !== null) window.cancelAnimationFrame(rafId)
    }
  }, [map])

  return null
}

function MapClickHandler({
  enabled,
  onSelect,
}: {
  enabled: boolean
  onSelect?: (coords: { latitude: number; longitude: number }) => void
}) {
  useMapEvents({
    click(event) {
      if (!enabled || !onSelect) return
      onSelect({
        latitude: Number(event.latlng.lat.toFixed(5)),
        longitude: Number(event.latlng.lng.toFixed(5)),
      })
    },
  })
  return null
}

export function LocationPreviewMap({
  latitude,
  longitude,
  name,
  address,
  heightClassName = 'h-[260px]',
  interactive = false,
  onSelectCoordinates,
  onExpandClick,
  zoom = 14,
  className,
}: LocationPreviewMapProps) {
  const { theme } = useTheme()
  const accentHex = theme === 'dark' ? '#F5F0EA' : '#17110D'
  const pinIcon = useMemo(() => buildPinIcon(accentHex, theme === 'dark' ? '#17110D' : '#FFFFFF'), [accentHex, theme])

  const hasCoords =
    typeof latitude === 'number' &&
    typeof longitude === 'number' &&
    Number.isFinite(latitude) &&
    Number.isFinite(longitude)

  if (!hasCoords) {
    return (
      <div
        className={cn(
          'flex items-center justify-center rounded-xl border border-dashed border-[color:var(--app-border-strong)] bg-[color:var(--app-surface-recessed)] p-6',
          heightClassName,
          className,
        )}
      >
        <EmptyState
          icon="map"
          title="Coordinates not pinned"
          description="Set GPS coordinates or search a place to preview the map."
        />
      </div>
    )
  }

  const center: LatLngExpression = [latitude, longitude]

  return (
    <div
      className={cn(
        'relative overflow-hidden rounded-xl border border-[color:var(--app-border)] bg-[color:var(--app-surface)]',
        theme === 'dark' ? 'prodsync-leaflet-dark' : '',
        className,
      )}
    >
      <MapContainer
        center={center}
        zoom={zoom}
        className={cn('w-full', heightClassName)}
        scrollWheelZoom={interactive}
      >
        <TileLayer attribution={MAP_CONFIG.osmAttribution} url={MAP_CONFIG.osmTileUrl} />
        <RecenterViewport center={center} zoom={zoom} />
        <MapClickHandler enabled={interactive} onSelect={onSelectCoordinates} />
        <Marker position={center} icon={pinIcon}>
          <Popup>
            <div className="space-y-0.5 text-xs">
              <p className="font-semibold text-zinc-900">{name || 'Selected Location'}</p>
              {address ? <p className="text-zinc-600">{address}</p> : null}
              <p className="font-mono text-[10.5px] text-zinc-500">
                {latitude.toFixed(5)}, {longitude.toFixed(5)}
              </p>
            </div>
          </Popup>
        </Marker>
      </MapContainer>

      {onExpandClick ? (
        <button
          type="button"
          onClick={onExpandClick}
          className="absolute right-2.5 top-2.5 z-[450] inline-flex h-7 items-center gap-1 rounded-lg border border-[color:var(--app-border)] bg-[color:var(--app-surface-strong)]/95 px-2.5 text-[11px] font-medium text-[color:var(--app-text)] shadow-sm backdrop-blur-sm transition-colors hover:bg-[color:var(--app-surface-muted)]"
        >
          <Maximize2 className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
          <span>Expand</span>
        </button>
      ) : null}

      {interactive ? (
        <span className="pointer-events-none absolute bottom-2 left-2.5 z-[450] rounded-md border border-[color:var(--app-border)] bg-[color:var(--app-surface-strong)]/90 px-2 py-0.5 text-[10.5px] text-[color:var(--app-muted)] backdrop-blur-sm">
          Click map to adjust pin
        </span>
      ) : null}
    </div>
  )
}

function TypeGeometricPlaceholder({ locationType }: { locationType: LocationType }) {
  return (
    <div className="relative flex h-full w-full items-center justify-center overflow-hidden bg-[color:var(--app-surface-recessed)]">
      <svg
        viewBox="0 0 320 200"
        className="h-full w-full opacity-55"
        aria-hidden="true"
      >
        <defs>
          <pattern id={`grid-${locationType}`} width="24" height="24" patternUnits="userSpaceOnUse">
            <path d="M 24 0 L 0 0 0 24" fill="none" stroke="currentColor" strokeOpacity="0.16" strokeWidth="0.75" />
          </pattern>
        </defs>
        <rect width="320" height="200" fill={`url(#grid-${locationType})`} className="text-[color:var(--app-muted)]" />
        {locationType === 'studio' ? (
          <g stroke="currentColor" strokeOpacity="0.45" fill="none" strokeWidth="1.5" className="text-[color:var(--app-muted)]">
            <rect x="96" y="54" width="128" height="92" rx="6" />
            <path d="M96 82h128M136 54v92M184 54v92" strokeOpacity="0.25" />
            <circle cx="160" cy="100" r="14" stroke="var(--app-accent)" strokeOpacity="0.85" />
          </g>
        ) : locationType === 'outdoor' ? (
          <g stroke="currentColor" strokeOpacity="0.45" fill="none" strokeWidth="1.5" className="text-[color:var(--app-muted)]">
            <path d="M40 148 L116 74 L166 122 L208 86 L280 148" />
            <circle cx="222" cy="60" r="16" stroke="var(--app-accent)" strokeOpacity="0.8" />
          </g>
        ) : locationType === 'government' ? (
          <g stroke="currentColor" strokeOpacity="0.45" fill="none" strokeWidth="1.5" className="text-[color:var(--app-muted)]">
            <path d="M92 78 L160 44 L228 78 Z" />
            <path d="M104 78v64M132 78v64M188 78v64M216 78v64M84 142h152" />
            <circle cx="160" cy="64" r="5" fill="var(--app-accent)" stroke="none" />
          </g>
        ) : locationType === 'indoor' ? (
          <g stroke="currentColor" strokeOpacity="0.45" fill="none" strokeWidth="1.5" className="text-[color:var(--app-muted)]">
            <rect x="92" y="56" width="136" height="88" rx="4" />
            <path d="M92 56l44 26v36l-44 26M228 56l-44 26v36l44 26" strokeOpacity="0.28" />
            <rect x="136" y="82" width="48" height="36" stroke="var(--app-accent)" strokeOpacity="0.8" />
          </g>
        ) : (
          <g stroke="currentColor" strokeOpacity="0.45" fill="none" strokeWidth="1.5" className="text-[color:var(--app-muted)]">
            <path d="M96 96 L160 50 L224 96 V148 H96 Z" />
            <rect x="144" y="106" width="32" height="42" stroke="var(--app-accent)" strokeOpacity="0.8" />
          </g>
        )}
      </svg>
      <span className="absolute bottom-2.5 left-3 inline-flex items-center gap-1 rounded-md border border-[color:var(--app-border)] bg-[color:var(--app-surface-strong)]/85 px-2 py-0.5 text-[10px] font-medium uppercase tracking-wider text-[color:var(--app-muted)]">
        <MapPin className="h-2.5 w-2.5 text-[color:var(--app-accent)]" aria-hidden="true" />
        {locationType.replace(/_/g, ' ')}
      </span>
    </div>
  )
}

export function LocationCardThumbnail({
  name,
  coverPhotoUrl,
  latitude,
  longitude,
  locationType,
}: {
  name: string
  coverPhotoUrl?: string | null
  latitude: number | null
  longitude: number | null
  locationType: LocationType
}) {
  const { theme } = useTheme()
  const [imgFailed, setImgFailed] = useState(false)
  const [tilePreviewFailed, setTilePreviewFailed] = useState(false)

  const hasCover = Boolean(coverPhotoUrl && coverPhotoUrl.trim() && !imgFailed)
  const hasCoords =
    typeof latitude === 'number' &&
    typeof longitude === 'number' &&
    Number.isFinite(latitude) &&
    Number.isFinite(longitude)

  if (hasCover) {
    return (
      <img
        src={coverPhotoUrl!}
        alt={name}
        loading="lazy"
        onError={() => setImgFailed(true)}
        className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
      />
    )
  }

  if (hasCoords && !tilePreviewFailed) {
    return (
      <LocationTilePreview
        lat={latitude!}
        lng={longitude!}
        theme={theme}
        name={name}
        onAllTilesFailed={() => setTilePreviewFailed(true)}
      />
    )
  }

  if (hasCoords) {
    return (
      <div className="relative flex h-full w-full items-center justify-center overflow-hidden bg-[color:var(--app-surface-recessed)]">
        <svg viewBox="0 0 320 200" className="h-full w-full" aria-hidden="true">
          <defs>
            <pattern id="coord-grid" width="20" height="20" patternUnits="userSpaceOnUse">
              <path d="M 20 0 L 0 0 0 20" fill="none" stroke="currentColor" strokeOpacity="0.14" strokeWidth="0.6" />
            </pattern>
          </defs>
          <rect width="320" height="200" fill="url(#coord-grid)" className="text-[color:var(--app-muted)]" />
          <path d="M0 112 Q 95 92, 160 104 T 320 84" fill="none" stroke="currentColor" strokeOpacity="0.22" strokeWidth="2" className="text-[color:var(--app-muted)]" />
          <path d="M128 0 Q 152 100, 174 200" fill="none" stroke="currentColor" strokeOpacity="0.2" strokeWidth="1.5" className="text-[color:var(--app-muted)]" />
          <circle cx="160" cy="100" r="22" fill="var(--app-accent)" fillOpacity="0.14" />
          <circle cx="160" cy="100" r="7" fill="var(--app-accent)" />
        </svg>
        <span className="absolute bottom-2.5 left-3 rounded-md border border-[color:var(--app-border)] bg-[color:var(--app-surface-strong)]/90 px-2 py-0.5 font-mono text-[10.5px] text-[color:var(--app-text-secondary)] backdrop-blur-sm">
          {latitude!.toFixed(4)}, {longitude!.toFixed(4)}
        </span>
      </div>
    )
  }

  return <TypeGeometricPlaceholder locationType={locationType} />
}
