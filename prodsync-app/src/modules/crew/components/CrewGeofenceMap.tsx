import { useEffect, useMemo, useRef } from 'react'
import { MapContainer, TileLayer, Marker, Circle, useMapEvents, useMap } from 'react-leaflet'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { cn } from '@/utils'

export interface CrewGeofenceMapProps {
  center: { lat: number; lng: number }
  radiusMeters: number
  editable?: boolean
  onCenterChange?: (center: { lat: number; lng: number }) => void
  className?: string
  heightClassName?: string
}

const centerPinIcon = L.divIcon({
  className: 'crew-custom-marker',
  html: `<div style="width:26px;height:26px;border-radius:9999px;background:#17110d;border:3px solid #ffffff;box-shadow:0 2px 8px rgba(0,0,0,0.45);display:flex;align-items:center;justify-content:center;">
    <div style="width:7px;height:7px;border-radius:9999px;background:#ffffff;"></div>
  </div>`,
  iconSize: [26, 26],
  iconAnchor: [13, 13],
})

function MapEventsHandler({
  editable,
  onCenterChange,
}: {
  editable: boolean
  onCenterChange?: (next: { lat: number; lng: number }) => void
}) {
  useMapEvents({
    click(event) {
      if (!editable || !onCenterChange) return
      onCenterChange({
        lat: Number(event.latlng.lat.toFixed(6)),
        lng: Number(event.latlng.lng.toFixed(6)),
      })
    },
  })
  return null
}

function MapViewportController({
  center,
  radiusMeters,
}: {
  center: { lat: number; lng: number }
  radiusMeters: number
}) {
  const map = useMap()
  const prevKeyRef = useRef('')

  useEffect(() => {
    const key = `${center.lat.toFixed(5)}:${center.lng.toFixed(5)}:${radiusMeters}`
    if (prevKeyRef.current === key) return
    prevKeyRef.current = key

    const zoom =
      radiusMeters <= 120
        ? 17
        : radiusMeters <= 300
          ? 16
          : radiusMeters <= 600
            ? 15
            : 14
    map.setView([center.lat, center.lng], zoom, { animate: true })
  }, [center.lat, center.lng, map, radiusMeters])

  return null
}

export function CrewGeofenceMap({
  center,
  radiusMeters,
  editable = false,
  onCenterChange,
  className,
  heightClassName = 'h-[290px] sm:h-[340px]',
}: CrewGeofenceMapProps) {
  const position = useMemo<[number, number]>(() => [center.lat, center.lng], [center.lat, center.lng])

  return (
    <div
      className={cn(
        'crew-geofence-map relative w-full overflow-hidden rounded-lg border border-zinc-200 dark:border-white/[0.08]',
        heightClassName,
        className,
      )}
    >
      <MapContainer
        center={position}
        zoom={16}
        scrollWheelZoom={false}
        className="h-full w-full"
      >
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />
        <MapViewportController center={center} radiusMeters={radiusMeters} />
        <MapEventsHandler editable={editable} onCenterChange={onCenterChange} />

        <Marker
          position={position}
          icon={centerPinIcon}
          draggable={editable}
          eventHandlers={{
            dragend(event: L.LeafletEvent) {
              if (!editable || !onCenterChange) return
              const marker = event.target as L.Marker
              const next = marker.getLatLng()
              onCenterChange({
                lat: Number(next.lat.toFixed(6)),
                lng: Number(next.lng.toFixed(6)),
              })
            },
          }}
        />

        <Circle
          center={position}
          radius={radiusMeters}
          pathOptions={{
            color: 'var(--app-accent)',
            weight: 2,
            opacity: 0.9,
            fillColor: 'var(--app-accent)',
            fillOpacity: 0.14,
          }}
        />
      </MapContainer>

      {editable ? (
        <div className="pointer-events-none absolute left-3 top-3 z-[400] rounded-md border border-white/25 bg-black/80 px-2.5 py-1 text-[11px] font-medium text-white backdrop-blur-sm">
          Click map or drag pin to reposition base
        </div>
      ) : null}
    </div>
  )
}
