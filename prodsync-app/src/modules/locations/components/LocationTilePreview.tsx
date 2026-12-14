import { useMemo, useRef } from 'react'
import { MAP_CONFIG } from '@/config/map.config'
import { cn } from '@/utils'

interface LocationTilePreviewProps {
  lat: number
  lng: number
  theme: 'light' | 'dark'
  name?: string
  zoom?: number
  className?: string
  onAllTilesFailed?: () => void
}

const TILE_SIZE = 256

function latLngToTilePoint(lat: number, lng: number, zoom: number) {
  const clampedLat = Math.max(-85.0511, Math.min(85.0511, lat))
  const latRad = (clampedLat * Math.PI) / 180
  const n = 2 ** zoom
  const xFloat = ((lng + 180) / 360) * n
  const yFloat =
    ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n
  return { xFloat, yFloat, n }
}

function buildTileUrl(x: number, y: number, zoom: number, theme: 'light' | 'dark') {
  if (MAP_CONFIG.cartoBasemapKey) {
    const style = theme === 'dark' ? 'dark_all' : 'light_all'
    return `https://basemaps.cartocdn.com/${style}/${zoom}/${x}/${y}@2x.png?key=${encodeURIComponent(MAP_CONFIG.cartoBasemapKey)}`
  }
  return `https://tile.openstreetmap.org/${zoom}/${x}/${y}.png`
}

export function LocationTilePreview({
  lat,
  lng,
  theme,
  name = 'Location',
  zoom = 14,
  className,
  onAllTilesFailed,
}: LocationTilePreviewProps) {
  const failedCountRef = useRef(0)

  const grid = useMemo(() => {
    const { xFloat, yFloat, n } = latLngToTilePoint(lat, lng, zoom)
    const centerTileX = Math.floor(xFloat)
    const centerTileY = Math.floor(yFloat)
    const offsetInTileX = (xFloat - centerTileX) * TILE_SIZE
    const offsetInTileY = (yFloat - centerTileY) * TILE_SIZE

    const tiles: Array<{ key: string; url: string; col: number; row: number }> = []
    for (let dy = -1; dy <= 1; dy += 1) {
      for (let dx = -1; dx <= 1; dx += 1) {
        const tx = (((centerTileX + dx) % n) + n) % n
        const ty = centerTileY + dy
        if (ty < 0 || ty >= n) continue
        tiles.push({
          key: `${zoom}-${tx}-${ty}`,
          url: buildTileUrl(tx, ty, zoom, theme),
          col: dx + 1,
          row: dy + 1,
        })
      }
    }

    return {
      tiles,
      shiftLeftPx: TILE_SIZE + offsetInTileX,
      shiftTopPx: TILE_SIZE + offsetInTileY,
    }
  }, [lat, lng, theme, zoom])

  const useCarto = Boolean(MAP_CONFIG.cartoBasemapKey)
  const accentColor = theme === 'dark' ? '#F5F0EA' : '#17110D'

  function handleTileError() {
    failedCountRef.current += 1
    if (failedCountRef.current >= grid.tiles.length) {
      onAllTilesFailed?.()
    }
  }

  return (
    <div
      className={cn(
        'relative h-full w-full overflow-hidden select-none',
        theme === 'dark' ? 'bg-[#0C0C0E]' : 'bg-[#EFECE6]',
        className,
      )}
      aria-label={`${name} map preview`}
    >
      <div
        className={cn(
          'pointer-events-none absolute grid grid-cols-3',
          !useCarto && theme === 'dark'
            ? 'brightness-[0.74] contrast-[1.08] grayscale-[0.4] invert hue-rotate-180'
            : !useCarto
              ? 'brightness-[0.98] contrast-[1.02] saturate-[0.82]'
              : '',
        )}
        style={{
          width: TILE_SIZE * 3,
          height: TILE_SIZE * 3,
          left: `calc(50% - ${grid.shiftLeftPx}px)`,
          top: `calc(50% - ${grid.shiftTopPx}px)`,
        }}
      >
        {grid.tiles.map(tile => (
          <img
            key={tile.key}
            src={tile.url}
            alt=""
            width={TILE_SIZE}
            height={TILE_SIZE}
            loading="lazy"
            decoding="async"
            referrerPolicy="origin-when-cross-origin"
            draggable={false}
            onError={handleTileError}
            style={{ gridColumnStart: tile.col + 1, gridRowStart: tile.row + 1 }}
            className="h-[256px] w-[256px] max-w-none object-cover"
          />
        ))}
      </div>

      {/* Centered Pin */}
      <div className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-full drop-shadow-sm">
        <svg width="24" height="31" viewBox="0 0 28 36" fill="none" xmlns="http://www.w3.org/2000/svg">
          <path
            d="M14 2C7.925 2 3 6.925 3 13c0 8.25 11 20 11 20s11-11.75 11-20c0-6.075-4.925-11-11-11Z"
            fill={accentColor}
            stroke={theme === 'dark' ? '#09090B' : '#FFFFFF'}
            strokeWidth="2"
          />
          <circle cx="14" cy="13" r="4" fill={theme === 'dark' ? '#17110D' : '#FFFFFF'} />
        </svg>
      </div>

      {/* Unobtrusive Policy Attribution */}
      <span className="pointer-events-none absolute bottom-1.5 right-2 rounded bg-black/55 px-1.5 py-0.5 text-[9.5px] font-medium text-neutral-200 backdrop-blur-[2px]">
        {useCarto ? '© OSM · © CARTO' : '© OpenStreetMap'}
      </span>
    </div>
  )
}
