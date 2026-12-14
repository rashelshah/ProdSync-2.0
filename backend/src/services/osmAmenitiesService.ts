import { adminClient } from '../config/supabaseClient'
import { env } from '../utils/env'
import { HttpError } from '../utils/httpError'
import { checkAndConsumeQuota } from './mapQuotaService'
import { getMapboxToken, hasMapboxToken } from './mapboxUsageService'

export type OsmAmenityCategory = 'hospital' | 'police_station' | 'petrol_bunk' | 'hotel'
export type NearbyAmenitiesProvider = 'osm_overpass' | 'hybrid_osm_mapbox' | 'mapbox_fallback'

export interface NearbyOsmAmenityRecord {
  id: string
  amenityType: OsmAmenityCategory
  categoryLabel: 'Hospital' | 'Police' | 'Fuel' | 'Hotel'
  name: string
  address: string
  phoneNumber: string | null
  distanceKm: number
  latitude: number
  longitude: number
  mapLink: string
  source: 'osm_overpass' | 'mapbox_fallback' | 'manual'
  pinnedToCallSheet?: boolean
}

export interface NearbyAmenitiesResponse {
  amenities: NearbyOsmAmenityRecord[]
  hotels: NearbyOsmAmenityRecord[]
  provider: NearbyAmenitiesProvider
  cacheHit: boolean
  staleFallback: boolean
  cachedAt: string | null
  attribution: string
  notice?: string
}

const ALL_CATEGORIES: OsmAmenityCategory[] = ['hospital', 'police_station', 'petrol_bunk', 'hotel']
const AMENITIES_CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000
const REFRESH_COOLDOWN_MS = 5 * 60 * 1000
const OVERPASS_TIMEOUT_MS = 10_000
const MAPBOX_CATEGORY_TIMEOUT_MS = 5_000
const PRIMARY_RADIUS_METERS = 5_000
const WIDENED_RADIUS_METERS = 10_000
const DUPLICATE_PROXIMITY_KM = 0.12 // 120 meters

const DEFAULT_OVERPASS_MIRRORS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass.openstreetmap.fr/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
]

const MAPBOX_CATEGORY_MAP: Record<OsmAmenityCategory, { id: string; label: 'Hospital' | 'Police' | 'Fuel' | 'Hotel' }> = {
  hospital: { id: 'hospital', label: 'Hospital' },
  police_station: { id: 'police', label: 'Police' },
  petrol_bunk: { id: 'gas_station', label: 'Fuel' },
  hotel: { id: 'hotel', label: 'Hotel' },
}

const memoryAmenitiesCache = new Map<
  string,
  { cachedAt: number; amenities: NearbyOsmAmenityRecord[] }
>()
const lastRefreshByLocation = new Map<string, number>()

function toRadians(deg: number) {
  return (deg * Math.PI) / 180
}

function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number) {
  const R = 6371
  const dLat = toRadians(lat2 - lat1)
  const dLng = toRadians(lng2 - lng1)
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRadians(lat1)) * Math.cos(toRadians(lat2)) * Math.sin(dLng / 2) ** 2
  return Number((R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))).toFixed(2))
}

function sanitizeLogText(input: string) {
  return input
    .replace(/access_token=[^&\s"']+/gi, 'access_token=[REDACTED]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 300)
}

function getOverpassMirrors(): string[] {
  const configured = process.env.OVERPASS_API_URL?.trim() || env.overpassApiUrl?.trim()
  const list = configured ? [configured, ...DEFAULT_OVERPASS_MIRRORS] : [...DEFAULT_OVERPASS_MIRRORS]
  return Array.from(new Set(list.filter(Boolean)))
}

function mapOverpassTags(tags: Record<string, unknown>): {
  amenityType: OsmAmenityCategory
  categoryLabel: 'Hospital' | 'Police' | 'Fuel' | 'Hotel'
} | null {
  const amenity = typeof tags.amenity === 'string' ? tags.amenity.toLowerCase() : ''
  const healthcare = typeof tags.healthcare === 'string' ? tags.healthcare.toLowerCase() : ''
  const tourism = typeof tags.tourism === 'string' ? tags.tourism.toLowerCase() : ''

  if (
    amenity === 'hospital' ||
    amenity === 'clinic' ||
    amenity === 'doctors' ||
    healthcare === 'hospital' ||
    healthcare === 'clinic'
  ) {
    return { amenityType: 'hospital', categoryLabel: 'Hospital' }
  }
  if (amenity === 'police') {
    return { amenityType: 'police_station', categoryLabel: 'Police' }
  }
  if (amenity === 'fuel') {
    return { amenityType: 'petrol_bunk', categoryLabel: 'Fuel' }
  }
  if (
    tourism === 'hotel' ||
    tourism === 'guest_house' ||
    tourism === 'motel' ||
    tourism === 'hostel' ||
    tourism === 'resort'
  ) {
    return { amenityType: 'hotel', categoryLabel: 'Hotel' }
  }
  return null
}

function formatOsmAddress(tags: Record<string, unknown>, fallbackLabel: string) {
  const parts = [
    tags['addr:housenumber'],
    tags['addr:street'],
    tags['addr:suburb'] ?? tags['addr:neighbourhood'],
    tags['addr:city'] ?? tags['addr:town'] ?? tags['addr:village'],
  ]
    .map(part => (typeof part === 'string' ? part.trim() : ''))
    .filter(Boolean)

  if (parts.length > 0) return parts.join(', ')
  if (typeof tags.operator === 'string' && tags.operator.trim()) {
    return `${fallbackLabel} · ${tags.operator.trim()}`
  }
  return 'Address available on map'
}

export function buildOverpassQuery(
  lat: number,
  lng: number,
  radiusM = PRIMARY_RADIUS_METERS,
  categories: OsmAmenityCategory[] = ALL_CATEGORIES,
) {
  const lines: string[] = []
  if (categories.includes('hospital')) {
    lines.push(`  nwr["amenity"~"^(hospital|clinic|doctors)$"](around:${radiusM},${lat},${lng});`)
    lines.push(`  nwr["healthcare"~"^(hospital|clinic)$"](around:${radiusM},${lat},${lng});`)
  }
  if (categories.includes('police_station')) {
    lines.push(`  nwr["amenity"="police"](around:${radiusM},${lat},${lng});`)
  }
  if (categories.includes('petrol_bunk')) {
    lines.push(`  nwr["amenity"="fuel"](around:${radiusM},${lat},${lng});`)
  }
  if (categories.includes('hotel')) {
    lines.push(`  nwr["tourism"~"^(hotel|guest_house|motel|hostel|resort)$"](around:${radiusM},${lat},${lng});`)
  }

  return `[out:json][timeout:10];
(
${lines.join('\n')}
);
out center;`
}

function parseOverpassElements(
  elements: Array<{
    id?: number
    type?: string
    lat?: number
    lon?: number
    center?: { lat?: number; lon?: number }
    tags?: Record<string, unknown>
  }>,
  originLat: number,
  originLng: number,
): NearbyOsmAmenityRecord[] {
  const candidates: NearbyOsmAmenityRecord[] = []
  for (const element of elements) {
    const tags = element.tags ?? {}
    const mapped = mapOverpassTags(tags)
    if (!mapped) continue

    const itemLat = typeof element.lat === 'number' ? element.lat : element.center?.lat
    const itemLng = typeof element.lon === 'number' ? element.lon : element.center?.lon
    if (
      typeof itemLat !== 'number' ||
      typeof itemLng !== 'number' ||
      !Number.isFinite(itemLat) ||
      !Number.isFinite(itemLng)
    ) {
      continue
    }

    const rawName =
      typeof tags.name === 'string' && tags.name.trim()
        ? tags.name.trim()
        : `${mapped.categoryLabel} (${itemLat.toFixed(4)}, ${itemLng.toFixed(4)})`

    const distanceKm = haversineKm(originLat, originLng, itemLat, itemLng)
    const phone =
      (typeof tags.phone === 'string' && tags.phone.trim()) ||
      (typeof tags['contact:phone'] === 'string' && tags['contact:phone'].trim()) ||
      null

    candidates.push({
      id: `osm-${element.type ?? 'nwr'}-${element.id ?? `${itemLat}-${itemLng}`}`,
      amenityType: mapped.amenityType,
      categoryLabel: mapped.categoryLabel,
      name: rawName,
      address: formatOsmAddress(tags, mapped.categoryLabel),
      phoneNumber: phone,
      distanceKm,
      latitude: Number(itemLat.toFixed(6)),
      longitude: Number(itemLng.toFixed(6)),
      mapLink: `https://www.openstreetmap.org/?mlat=${itemLat}&mlon=${itemLng}#map=17/${itemLat}/${itemLng}`,
      source: 'osm_overpass',
    })
  }
  return candidates
}

async function fetchFromOverpassMirror(mirrorUrl: string, query: string) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), OVERPASS_TIMEOUT_MS)

  try {
    const response = await fetch(mirrorUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        Accept: 'application/json',
        'User-Agent': process.env.OSM_USER_AGENT?.trim() || env.osmUserAgent || 'ProdSync/1.0 (+https://prodsync.app)',
      },
      body: `data=${encodeURIComponent(query)}`,
      signal: controller.signal,
    })

    if (!response.ok) {
      const errorText = await response.text().catch(() => '')
      console.warn('[osm][overpass] mirror failed', {
        mirrorUrl,
        status: response.status,
        bodyPreview: sanitizeLogText(errorText),
      })
      throw new Error(`Overpass mirror ${mirrorUrl} returned ${response.status}`)
    }

    const rawText = await response.text()
    let json: {
      remark?: string
      elements?: Array<{
        id?: number
        type?: string
        lat?: number
        lon?: number
        center?: { lat?: number; lon?: number }
        tags?: Record<string, unknown>
      }>
    }
    try {
      json = JSON.parse(rawText)
    } catch {
      console.warn('[osm][overpass] mirror returned non-JSON body', {
        mirrorUrl,
        status: response.status,
        bodyPreview: sanitizeLogText(rawText),
      })
      throw new Error(`Overpass mirror ${mirrorUrl} returned non-JSON response`)
    }
    if (!Array.isArray(json.elements) && json.remark) {
      console.warn('[osm][overpass] mirror returned remark error', {
        mirrorUrl,
        status: response.status,
        bodyPreview: sanitizeLogText(json.remark),
      })
      throw new Error(`Overpass mirror ${mirrorUrl} remark: ${sanitizeLogText(json.remark)}`)
    }
    return json.elements ?? []
  } catch (error) {
    if (!(error instanceof Error && error.message.startsWith('Overpass mirror '))) {
      console.warn('[osm][overpass] mirror network/timeout failure', {
        mirrorUrl,
        error: sanitizeLogText(error instanceof Error ? error.message : String(error)),
      })
    }
    throw error
  } finally {
    clearTimeout(timer)
  }
}

async function queryOverpassWithFailover(
  lat: number,
  lng: number,
  radiusM: number,
  categories: OsmAmenityCategory[],
): Promise<NearbyOsmAmenityRecord[]> {
  const query = buildOverpassQuery(lat, lng, radiusM, categories)
  const mirrors = getOverpassMirrors()
  let lastError: unknown = new Error('No Overpass mirrors configured')

  for (const mirrorUrl of mirrors) {
    try {
      const elements = await fetchFromOverpassMirror(mirrorUrl, query)
      return parseOverpassElements(elements, lat, lng)
    } catch (err) {
      lastError = err
    }
  }

  throw lastError
}

function mergeAndDedupeRecords(
  items: NearbyOsmAmenityRecord[],
  perCategoryCap = 6,
): NearbyOsmAmenityRecord[] {
  const sorted = [...items].sort((a, b) => a.distanceKm - b.distanceKm)
  const accepted: NearbyOsmAmenityRecord[] = []
  const counts = new Map<OsmAmenityCategory, number>()

  for (const candidate of sorted) {
    const normalizedName = candidate.name.trim().toLowerCase()
    const isDuplicate = accepted.some(existing => {
      if (existing.amenityType !== candidate.amenityType) return false
      if (existing.name.trim().toLowerCase() === normalizedName) return true
      const distBetween = haversineKm(
        existing.latitude,
        existing.longitude,
        candidate.latitude,
        candidate.longitude,
      )
      return (
        distBetween < DUPLICATE_PROXIMITY_KM &&
        (existing.name.trim().toLowerCase().includes(normalizedName) ||
          normalizedName.includes(existing.name.trim().toLowerCase()))
      )
    })
    if (isDuplicate) continue

    const count = counts.get(candidate.amenityType) ?? 0
    if (count >= perCategoryCap) continue
    counts.set(candidate.amenityType, count + 1)
    accepted.push(candidate)
  }

  return accepted
}

async function queryMapboxCategoryFallback(
  lat: number,
  lng: number,
  categories: OsmAmenityCategory[],
  projectId: string,
): Promise<{ records: NearbyOsmAmenityRecord[]; quotaTripped: boolean }> {
  if (categories.length === 0 || !hasMapboxToken()) {
    return { records: [], quotaTripped: false }
  }

  const quota = await checkAndConsumeQuota('mapbox_search_box', categories.length, { projectId })
  if (!quota.allowed) {
    return { records: [], quotaTripped: true }
  }

  const token = getMapboxToken()
  if (!token) {
    return { records: [], quotaTripped: false }
  }

  const results = await Promise.allSettled(
    categories.map(async category => {
      const meta = MAPBOX_CATEGORY_MAP[category]
      const params = new URLSearchParams({
        proximity: `${lng},${lat}`,
        limit: '5',
        access_token: token,
      })
      const url = `https://api.mapbox.com/search/searchbox/v1/category/${encodeURIComponent(meta.id)}?${params.toString()}`
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), MAPBOX_CATEGORY_TIMEOUT_MS)

      try {
        const res = await fetch(url, {
          headers: {
            Accept: 'application/json',
            'User-Agent': process.env.OSM_USER_AGENT?.trim() || env.osmUserAgent || 'ProdSync/1.0 (+https://prodsync.app)',
          },
          signal: controller.signal,
        })
        if (!res.ok) {
          const text = await res.text().catch(() => '')
          console.warn('[mapbox][category-fallback] failed', {
            category: meta.id,
            status: res.status,
            bodyPreview: sanitizeLogText(text),
          })
          return [] as NearbyOsmAmenityRecord[]
        }

        const payload = (await res.json()) as {
          features?: Array<{
            id?: string
            geometry?: { coordinates?: [number, number] }
            properties?: {
              name?: string
              name_preferred?: string
              full_address?: string
              place_formatted?: string
              address?: string
              metadata?: { phone?: string }
            }
          }>
        }

        const parsed: NearbyOsmAmenityRecord[] = []
        for (const feature of payload.features ?? []) {
          const coords = feature.geometry?.coordinates
          if (!coords || typeof coords[0] !== 'number' || typeof coords[1] !== 'number') continue
          const [fLng, fLat] = coords
          if (!Number.isFinite(fLat) || !Number.isFinite(fLng)) continue
          const props = feature.properties ?? {}
          const name = props.name_preferred?.trim() || props.name?.trim() || meta.label
          const address =
            props.full_address?.trim() ||
            props.place_formatted?.trim() ||
            props.address?.trim() ||
            'Address available on map'

          parsed.push({
            id: `mb-${category}-${feature.id ?? `${fLat}-${fLng}`}`,
            amenityType: category,
            categoryLabel: meta.label,
            name,
            address,
            phoneNumber: props.metadata?.phone?.trim() || null,
            distanceKm: haversineKm(lat, lng, fLat, fLng),
            latitude: Number(fLat.toFixed(6)),
            longitude: Number(fLng.toFixed(6)),
            mapLink: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${fLat},${fLng}`)}`,
            source: 'mapbox_fallback',
          })
        }
        return parsed
      } finally {
        clearTimeout(timer)
      }
    }),
  )

  const combined: NearbyOsmAmenityRecord[] = []
  for (const outcome of results) {
    if (outcome.status === 'fulfilled') {
      combined.push(...outcome.value)
    }
  }
  return { records: combined, quotaTripped: false }
}

function isMissingColumnOrConstraint(error: unknown) {
  if (!error || typeof error !== 'object') return false
  const e = error as { code?: unknown; message?: unknown }
  const msg = typeof e.message === 'string' ? e.message.toLowerCase() : ''
  return e.code === '42703' || e.code === '23514' || e.code === 'PGRST204' || msg.includes('column')
}

export async function fetchNearbyAmenitiesForLocation(
  projectId: string,
  locationId: string,
  options: { forceRefresh?: boolean } = {},
): Promise<NearbyAmenitiesResponse> {
  const locAttempt = await adminClient
    .from('locations')
    .select('id, project_id, latitude, longitude, amenities_cached_at')
    .eq('id', locationId)
    .eq('project_id', projectId)
    .maybeSingle()

  const locationRes =
    locAttempt.error && isMissingColumnOrConstraint(locAttempt.error)
      ? await adminClient
          .from('locations')
          .select('id, project_id, latitude, longitude')
          .eq('id', locationId)
          .eq('project_id', projectId)
          .maybeSingle()
      : locAttempt

  if (locationRes.error) throw locationRes.error
  if (!locationRes.data) {
    throw new HttpError(404, 'Location not found.')
  }

  const locRow = locationRes.data as {
    id: string
    latitude: number | string | null
    longitude: number | string | null
    amenities_cached_at?: string | null
  }
  const lat = locRow.latitude == null ? NaN : Number(locRow.latitude)
  const lng = locRow.longitude == null ? NaN : Number(locRow.longitude)

  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    return {
      amenities: [],
      hotels: [],
      provider: 'osm_overpass',
      cacheHit: false,
      staleFallback: false,
      cachedAt: null,
      attribution: 'Data © OpenStreetMap contributors',
    }
  }

  const { data: storedRows } = await adminClient
    .from('location_amenities')
    .select('id, amenity_type, name, address, phone_number, distance_km, latitude, longitude, map_link, source, metadata')
    .eq('project_id', projectId)
    .eq('location_id', locationId)
    .eq('source', 'osm_overpass')
    .order('distance_km', { ascending: true })

  const cachedRecords: NearbyOsmAmenityRecord[] = ((storedRows ?? []) as Array<{
    id: string
    amenity_type: OsmAmenityCategory
    name: string | null
    address: string | null
    phone_number: string | null
    distance_km: number | string | null
    latitude: number | null
    longitude: number | null
    map_link: string | null
    metadata: Record<string, unknown> | null
  }>)
    .filter(r => r.latitude != null && r.longitude != null)
    .map(r => {
      const labelMap: Record<OsmAmenityCategory, 'Hospital' | 'Police' | 'Fuel' | 'Hotel'> = {
        hospital: 'Hospital',
        police_station: 'Police',
        petrol_bunk: 'Fuel',
        hotel: 'Hotel',
      }
      return {
        id: r.id,
        amenityType: r.amenity_type,
        categoryLabel: labelMap[r.amenity_type] ?? 'Hospital',
        name: r.name ?? 'Nearby Spot',
        address: r.address ?? 'Address available on map',
        phoneNumber: r.phone_number,
        distanceKm: Number(r.distance_km ?? 0),
        latitude: Number(r.latitude),
        longitude: Number(r.longitude),
        mapLink: r.map_link ?? '',
        source: 'osm_overpass',
        pinnedToCallSheet: Boolean(r.metadata?.pinnedToCallSheet),
      }
    })

  const memCached = memoryAmenitiesCache.get(locationId)
  const dbCachedAtMs = locRow.amenities_cached_at ? new Date(locRow.amenities_cached_at).getTime() : 0
  const effectiveCachedAtMs = Math.max(dbCachedAtMs, memCached?.cachedAt ?? 0)
  const isCacheFresh =
    effectiveCachedAtMs > 0 &&
    Date.now() - effectiveCachedAtMs < AMENITIES_CACHE_TTL_MS &&
    (cachedRecords.length > 0 || (memCached?.amenities.length ?? 0) > 0)

  const lastRefresh = lastRefreshByLocation.get(locationId) ?? 0
  const inRefreshCooldown = Date.now() - lastRefresh < REFRESH_COOLDOWN_MS

  if (isCacheFresh && (!options.forceRefresh || inRefreshCooldown)) {
    const records = cachedRecords.length > 0 ? cachedRecords : memCached!.amenities
    return {
      amenities: records.filter(r => r.amenityType !== 'hotel'),
      hotels: records.filter(r => r.amenityType === 'hotel'),
      provider: 'osm_overpass',
      cacheHit: true,
      staleFallback: false,
      cachedAt: new Date(effectiveCachedAtMs).toISOString(),
      attribution: 'Data © OpenStreetMap contributors',
      ...(options.forceRefresh && inRefreshCooldown
        ? { notice: 'Showing cached OpenStreetMap data (5-minute refresh cooldown active).' }
        : {}),
    }
  }

  lastRefreshByLocation.set(locationId, Date.now())

  let osmRecords: NearbyOsmAmenityRecord[] = []
  let overpassFailed = false

  try {
    const primaryOsm = await queryOverpassWithFailover(lat, lng, PRIMARY_RADIUS_METERS, ALL_CATEGORIES)
    osmRecords = mergeAndDedupeRecords(primaryOsm, 6)

    const emptyCategories = ALL_CATEGORIES.filter(
      cat => osmRecords.filter(r => r.amenityType === cat).length === 0,
    )
    if (emptyCategories.length > 0) {
      try {
        const widenedOsm = await queryOverpassWithFailover(lat, lng, WIDENED_RADIUS_METERS, emptyCategories)
        osmRecords = mergeAndDedupeRecords([...osmRecords, ...widenedOsm], 6)
      } catch {
        // Primary OSM results already captured; keep them cleanly
      }
    }
  } catch (err) {
    overpassFailed = true
    console.warn('[osm][overpass] all mirrors failed', {
      locationId,
      error: sanitizeLogText(err instanceof Error ? err.message : String(err)),
    })
  }

  const nowIso = new Date().toISOString()

  // Persist ONLY valid OSM records in Postgres (never overwrite valid cache with empty on failure)
  if (!overpassFailed && osmRecords.length > 0) {
    memoryAmenitiesCache.set(locationId, { cachedAt: Date.now(), amenities: osmRecords })
    try {
      await adminClient
        .from('location_amenities')
        .delete()
        .eq('project_id', projectId)
        .eq('location_id', locationId)
        .eq('source', 'osm_overpass')

      await adminClient.from('location_amenities').insert(
        osmRecords.map(item => ({
          project_id: projectId,
          location_id: locationId,
          amenity_type: item.amenityType,
          name: item.name,
          address: item.address,
          phone_number: item.phoneNumber,
          distance_km: item.distanceKm,
          latitude: item.latitude,
          longitude: item.longitude,
          map_link: item.mapLink,
          source: 'osm_overpass',
          amenities_cached_at: nowIso,
          amenities_source: 'osm_overpass',
          amenities_radius_m: WIDENED_RADIUS_METERS,
          metadata: { categoryLabel: item.categoryLabel },
        })),
      )

      await adminClient
        .from('locations')
        .update({
          amenities_cached_at: nowIso,
          amenities_source: 'osm_overpass',
          amenities_radius_m: PRIMARY_RADIUS_METERS,
        })
        .eq('id', locationId)
        .eq('project_id', projectId)
    } catch {
      // Non-fatal if migration 035 columns are not yet applied
    }
  }

  // Legal 45K-guarded live Mapbox Search Box gap-fill ONLY when Overpass failed or any category has < 2 results
  const sparseCategories = ALL_CATEGORIES.filter(
    cat => osmRecords.filter(r => r.amenityType === cat).length < 2,
  )

  let mapboxRecords: NearbyOsmAmenityRecord[] = []
  let quotaTripped = false
  if (overpassFailed || sparseCategories.length > 0) {
    const categoriesToFill = overpassFailed ? ALL_CATEGORIES : sparseCategories
    const mbResult = await queryMapboxCategoryFallback(lat, lng, categoriesToFill, projectId)
    mapboxRecords = mbResult.records
    quotaTripped = mbResult.quotaTripped
  }

  // Strictly in-memory merge for response — Mapbox Search Box items are NEVER saved to PostgreSQL
  if (osmRecords.length > 0 || mapboxRecords.length > 0) {
    const merged = mergeAndDedupeRecords([...osmRecords, ...mapboxRecords], 6)
    const hasOsm = merged.some(item => item.source === 'osm_overpass')
    const hasMapbox = merged.some(item => item.source === 'mapbox_fallback')
    const provider: NearbyAmenitiesProvider =
      hasOsm && hasMapbox ? 'hybrid_osm_mapbox' : hasMapbox ? 'mapbox_fallback' : 'osm_overpass'
    const attribution =
      provider === 'hybrid_osm_mapbox'
        ? 'Data © OpenStreetMap contributors · © Mapbox'
        : provider === 'mapbox_fallback'
          ? 'Data © Mapbox'
          : 'Data © OpenStreetMap contributors'

    return {
      amenities: merged.filter(r => r.amenityType !== 'hotel'),
      hotels: merged.filter(r => r.amenityType === 'hotel'),
      provider,
      cacheHit: false,
      staleFallback: false,
      cachedAt: !overpassFailed && osmRecords.length > 0 ? nowIso : null,
      attribution,
    }
  }

  // Both Overpass and Mapbox fallback yielded nothing: serve cached OSM rows if available
  const staleRecords = cachedRecords.length > 0 ? cachedRecords : memCached?.amenities ?? []
  return {
    amenities: staleRecords.filter(r => r.amenityType !== 'hotel'),
    hotels: staleRecords.filter(r => r.amenityType === 'hotel'),
    provider: 'osm_overpass',
    cacheHit: staleRecords.length > 0,
    staleFallback: true,
    cachedAt: effectiveCachedAtMs > 0 ? new Date(effectiveCachedAtMs).toISOString() : null,
    attribution: 'Data © OpenStreetMap contributors',
    notice:
      staleRecords.length > 0
        ? 'OpenStreetMap Overpass temporarily busy; showing cached nearby places.'
        : quotaTripped
          ? 'Nearby places temporarily unavailable (Mapbox fallback quota reached). Use Google Maps links above or retry shortly.'
          : 'Nearby places temporarily unavailable. Please retry in a moment.',
  }
}
