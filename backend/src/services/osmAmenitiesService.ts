import { adminClient } from '../config/supabaseClient'
import { env } from '../utils/env'
import { HttpError } from '../utils/httpError'

export type OsmAmenityCategory = 'hospital' | 'police_station' | 'petrol_bunk' | 'hotel'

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
  source: 'osm_overpass' | 'manual'
  pinnedToCallSheet?: boolean
}

export interface NearbyAmenitiesResponse {
  amenities: NearbyOsmAmenityRecord[]
  hotels: NearbyOsmAmenityRecord[]
  provider: 'osm_overpass'
  cacheHit: boolean
  staleFallback: boolean
  cachedAt: string | null
  attribution: string
  notice?: string
}

const AMENITIES_CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000
const REFRESH_COOLDOWN_MS = 5 * 60 * 1000
const OVERPASS_TIMEOUT_MS = 16_000
const DEFAULT_RADIUS_METERS = 5_000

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

function mapOverpassTags(tags: Record<string, unknown>): {
  amenityType: OsmAmenityCategory
  categoryLabel: 'Hospital' | 'Police' | 'Fuel' | 'Hotel'
} | null {
  const amenity = typeof tags.amenity === 'string' ? tags.amenity.toLowerCase() : ''
  const tourism = typeof tags.tourism === 'string' ? tags.tourism.toLowerCase() : ''

  if (amenity === 'hospital' || amenity === 'clinic') {
    return { amenityType: 'hospital', categoryLabel: 'Hospital' }
  }
  if (amenity === 'police') {
    return { amenityType: 'police_station', categoryLabel: 'Police' }
  }
  if (amenity === 'fuel') {
    return { amenityType: 'petrol_bunk', categoryLabel: 'Fuel' }
  }
  if (tourism === 'hotel' || tourism === 'guest_house' || tourism === 'motel') {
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

function buildOverpassQuery(lat: number, lng: number, radiusM = DEFAULT_RADIUS_METERS) {
  return `[out:json][timeout:15];
(
  node["amenity"~"^(hospital|clinic|police|fuel)$"](around:${radiusM},${lat},${lng});
  way["amenity"~"^(hospital|clinic|police|fuel)$"](around:${radiusM},${lat},${lng});
  node["tourism"~"^(hotel|guest_house|motel)$"](around:${radiusM},${lat},${lng});
  way["tourism"~"^(hotel|guest_house|motel)$"](around:${radiusM},${lat},${lng});
);
out center 60;`
}

async function queryOverpassApi(lat: number, lng: number, radiusM = DEFAULT_RADIUS_METERS): Promise<NearbyOsmAmenityRecord[]> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), OVERPASS_TIMEOUT_MS)

  try {
    const body = new URLSearchParams({ data: buildOverpassQuery(lat, lng, radiusM) })
    const response = await fetch(env.overpassApiUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        Accept: 'application/json',
        'User-Agent': env.osmUserAgent,
      },
      body: body.toString(),
      signal: controller.signal,
    })

    if (!response.ok) {
      throw new Error(`Overpass API returned ${response.status}`)
    }

    const json = (await response.json()) as {
      elements?: Array<{
        id?: number
        type?: string
        lat?: number
        lon?: number
        center?: { lat?: number; lon?: number }
        tags?: Record<string, unknown>
      }>
    }

    const deduped = new Map<string, NearbyOsmAmenityRecord>()
    const perCategoryCounts = new Map<OsmAmenityCategory, number>()

    const candidates: NearbyOsmAmenityRecord[] = []
    for (const element of json.elements ?? []) {
      const tags = element.tags ?? {}
      const mapped = mapOverpassTags(tags)
      if (!mapped) continue

      const itemLat = typeof element.lat === 'number' ? element.lat : element.center?.lat
      const itemLng = typeof element.lon === 'number' ? element.lon : element.center?.lon
      if (typeof itemLat !== 'number' || typeof itemLng !== 'number' || !Number.isFinite(itemLat) || !Number.isFinite(itemLng)) {
        continue
      }

      const rawName = typeof tags.name === 'string' && tags.name.trim()
        ? tags.name.trim()
        : `${mapped.categoryLabel} (${itemLat.toFixed(4)}, ${itemLng.toFixed(4)})`
      const dedupeKey = `${mapped.amenityType}:${rawName.toLowerCase()}`
      if (deduped.has(dedupeKey)) continue

      const distanceKm = haversineKm(lat, lng, itemLat, itemLng)
      const phone =
        (typeof tags.phone === 'string' && tags.phone.trim()) ||
        (typeof tags['contact:phone'] === 'string' && tags['contact:phone'].trim()) ||
        null

      const record: NearbyOsmAmenityRecord = {
        id: `osm-${element.type ?? 'node'}-${element.id ?? `${itemLat}-${itemLng}`}`,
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
      }
      deduped.set(dedupeKey, record)
      candidates.push(record)
    }

    candidates.sort((a, b) => a.distanceKm - b.distanceKm)

    const capped: NearbyOsmAmenityRecord[] = []
    for (const item of candidates) {
      const count = perCategoryCounts.get(item.amenityType) ?? 0
      if (count >= 6) continue
      perCategoryCounts.set(item.amenityType, count + 1)
      capped.push(item)
    }
    return capped
  } finally {
    clearTimeout(timer)
  }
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

  // Load any stored DB amenities from location_amenities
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

  try {
    lastRefreshByLocation.set(locationId, Date.now())
    const fresh = await queryOverpassApi(lat, lng, DEFAULT_RADIUS_METERS)
    const nowIso = new Date().toISOString()

    memoryAmenitiesCache.set(locationId, { cachedAt: Date.now(), amenities: fresh })

    // Persist fresh Overpass cache rows cleanly without disturbing user-created 'manual' amenities
    if (fresh.length > 0) {
      try {
        await adminClient
          .from('location_amenities')
          .delete()
          .eq('project_id', projectId)
          .eq('location_id', locationId)
          .eq('source', 'osm_overpass')

        await adminClient.from('location_amenities').insert(
          fresh.map(item => ({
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
            amenities_radius_m: DEFAULT_RADIUS_METERS,
            metadata: { categoryLabel: item.categoryLabel },
          })),
        )

        await adminClient
          .from('locations')
          .update({
            amenities_cached_at: nowIso,
            amenities_source: 'osm_overpass',
            amenities_radius_m: DEFAULT_RADIUS_METERS,
          })
          .eq('id', locationId)
          .eq('project_id', projectId)
      } catch {
        // Non-fatal if migration 035 columns are not yet applied in Postgres
      }
    }

    return {
      amenities: fresh.filter(r => r.amenityType !== 'hotel'),
      hotels: fresh.filter(r => r.amenityType === 'hotel'),
      provider: 'osm_overpass',
      cacheHit: false,
      staleFallback: false,
      cachedAt: nowIso,
      attribution: 'Data © OpenStreetMap contributors',
    }
  } catch (error) {
    console.warn('[osm][overpass] lookup failed, serving cached amenities if present', {
      locationId,
      error: error instanceof Error ? error.message : error,
    })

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
          : 'Nearby places temporarily unavailable. Please retry in a moment.',
    }
  }
}
