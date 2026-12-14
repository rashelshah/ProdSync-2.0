import { adminClient } from '../config/supabaseClient'
import type { LocationPoint } from '../models/transport.types'
import { env } from '../utils/env'
import { getCacheJson, setCacheJson } from './cache.service'
import { checkAndConsumeQuota } from './mapQuotaService'
import {
  getMapboxToken,
  getMapboxUsageState,
  hasMapboxToken,
  incrementMapboxUsage,
  mapboxUsageSnapshot,
  type MapboxUsageState,
  type MapProviderRole,
} from './mapboxUsageService'

export { hasMapboxToken }
export { incrementMapboxUsage }
export type { MapProviderRole }

export type GeocodeProvider = 'cache' | 'osm' | 'mapbox_fallback'

export interface LocationSuggestionRecord {
  id: string
  label: string
  address: string
  location: LocationPoint
}

export type MapboxBudgetState = MapboxUsageState

export interface ReverseGeocodeResult {
  address: string
  provider: GeocodeProvider
  sourceProvider: Exclude<GeocodeProvider, 'cache'>
  cacheHit: boolean
  budget: ReturnType<typeof mapboxUsageSnapshot>
}

export interface ForwardGeocodeResult {
  suggestions: LocationSuggestionRecord[]
  provider: GeocodeProvider
  sourceProvider: Exclude<GeocodeProvider, 'cache'>
  cacheHit: boolean
  budget: ReturnType<typeof mapboxUsageSnapshot>
}

interface ReverseCacheEntry {
  address: string
  provider: 'osm'
}

interface SearchCacheEntry {
  suggestions: LocationSuggestionRecord[]
  provider: 'osm'
}

type NormalizedLocation = {
  latitude: number
  longitude: number
}

const CACHE_TTL_SECONDS = 30 * 24 * 60 * 60
const OSM_THROTTLE_MS = 1_000
const REQUEST_TIMEOUT_MS = 8_000
const MAPBOX_FALLBACK_TIMEOUT_MS = 5_000
const OSM_REVERSE_URL = `${env.osmGeocoderBaseUrl}/reverse`
const OSM_FORWARD_URL = `${env.osmGeocoderBaseUrl}/search`
const MAPBOX_FORWARD_URL = 'https://api.mapbox.com/search/searchbox/v1/forward'
const MAPBOX_REVERSE_URL = 'https://api.mapbox.com/search/geocode/v6/reverse'

const reverseInflight = new Map<string, Promise<ReverseGeocodeResult>>()
const searchInflight = new Map<string, Promise<ForwardGeocodeResult>>()

let osmQueue: Promise<unknown> = Promise.resolve()
let nextOsmRequestAt = 0

function sleep(ms: number) {
  return new Promise(resolve => setTimeout(resolve, ms))
}

function getOsmRequestHeaders() {
  return {
    Accept: 'application/json',
    'User-Agent': env.osmUserAgent,
  }
}

function getMapboxRequestHeaders() {
  return {
    Accept: 'application/json',
    'User-Agent': env.osmUserAgent,
  }
}

function normalizeCoordinate(value: number) {
  return Number(value.toFixed(4))
}

function normalizeLocation(latitude: number, longitude: number): NormalizedLocation {
  return {
    latitude: normalizeCoordinate(latitude),
    longitude: normalizeCoordinate(longitude),
  }
}

function formatCoordinate(value: number) {
  return normalizeCoordinate(value).toFixed(4)
}

function coordinateFallback(location: NormalizedLocation) {
  return `${formatCoordinate(location.latitude)}, ${formatCoordinate(location.longitude)}`
}

function reverseCacheKey(location: NormalizedLocation) {
  return `geo:${formatCoordinate(location.latitude)}:${formatCoordinate(location.longitude)}`
}

function searchCacheKey(query: string) {
  return `search:${(query ?? '').trim().toLowerCase()}`
}

async function fetchJson<T>(url: string, headers: Record<string, string>, timeoutMs = REQUEST_TIMEOUT_MS): Promise<T> {
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), timeoutMs)

  try {
    const response = await fetch(url, {
      headers,
      signal: controller.signal,
    })

    if (!response.ok) {
      throw new Error(`Provider request failed with status ${response.status}`)
    }

    return response.json() as Promise<T>
  } finally {
    clearTimeout(timeout)
  }
}

async function scheduleOsmRequest<T>(task: () => Promise<T>) {
  const scheduled = osmQueue.then(async () => {
    const waitMs = Math.max(0, nextOsmRequestAt - Date.now())
    if (waitMs > 0) {
      await sleep(waitMs)
    }

    nextOsmRequestAt = Date.now() + OSM_THROTTLE_MS
    return task()
  })

  osmQueue = scheduled.catch(() => undefined)
  return scheduled
}

function normalizeAddress(value: string | null | undefined, fallback: string) {
  const trimmed = value?.trim()
  return trimmed || fallback
}

function extractAddressParts(properties: Record<string, unknown>) {
  return [
    properties.name,
    properties.full_address,
    properties.place_formatted,
    properties.street,
    properties.housenumber,
    properties.district,
    properties.city,
    properties.state,
    properties.country,
  ]
    .map(part => (typeof part === 'string' ? part.trim() : ''))
    .filter(Boolean)
}

function buildSuggestionLabel(properties: Record<string, unknown>, fallback: string) {
  const parts = extractAddressParts(properties)
  return parts.length > 0 ? parts.slice(0, 4).join(', ') : fallback
}

export function mapboxBudgetSnapshot(budget: MapboxBudgetState) {
  return mapboxUsageSnapshot(budget)
}

export function getMapProvider(userRole: MapProviderRole, budget?: MapboxBudgetState) {
  if (!hasMapboxToken()) {
    return 'osm'
  }

  if (budget && (!budget.enabled || budget.mode === 'disabled' || budget.circuitOpen)) {
    return 'osm'
  }

  if (userRole === 'ADMIN' || userRole === 'PRODUCER') {
    return 'mapbox'
  }

  return 'osm'
}

export async function getMapboxBudgetState(): Promise<MapboxBudgetState> {
  return getMapboxUsageState('mapbox_search_box')
}

export function providerOrder(_userRole: MapProviderRole, _budget: MapboxBudgetState): Array<Exclude<GeocodeProvider, 'cache'>> {
  return ['osm', 'mapbox_fallback']
}

async function reverseWithOsm(location: NormalizedLocation) {
  const params = new URLSearchParams({
    format: 'jsonv2',
    lat: String(location.latitude),
    lon: String(location.longitude),
    zoom: '18',
    addressdetails: '1',
  })

  const payload = await scheduleOsmRequest(() =>
    fetchJson<{ display_name?: string }>(`${OSM_REVERSE_URL}?${params.toString()}`, getOsmRequestHeaders()),
  )
  return normalizeAddress(payload.display_name, '')
}

async function reverseWithMapboxFallback(location: NormalizedLocation): Promise<string | null> {
  const quota = await checkAndConsumeQuota('mapbox_geocoding', 1)
  if (!quota.allowed) {
    return null
  }
  const token = getMapboxToken()
  if (!token) return null

  const params = new URLSearchParams({
    longitude: String(location.longitude),
    latitude: String(location.latitude),
    limit: '1',
    access_token: token,
  })
  const payload = await fetchJson<{
    features?: Array<{
      properties?: Record<string, unknown>
      place_name?: string
      name_preferred?: string
    }>
  }>(`${MAPBOX_REVERSE_URL}?${params.toString()}`, getMapboxRequestHeaders(), MAPBOX_FALLBACK_TIMEOUT_MS)

  const feature = payload.features?.[0]
  if (!feature) return null
  const label = buildSuggestionLabel(
    feature.properties ?? {},
    normalizeAddress(feature.place_name ?? feature.name_preferred, ''),
  )
  return label || null
}

async function searchWithOsm(query: string) {
  const params = new URLSearchParams({
    format: 'jsonv2',
    q: query,
    limit: '5',
    addressdetails: '1',
  })

  const payload = await scheduleOsmRequest(() =>
    fetchJson<Array<{
      lat?: string
      lon?: string
      display_name?: string
      place_id?: number
      name?: string
    }>>(`${OSM_FORWARD_URL}?${params.toString()}`, getOsmRequestHeaders()),
  )

  return payload.reduce<LocationSuggestionRecord[]>((accumulator, item, index) => {
    const latitude = Number(item.lat)
    const longitude = Number(item.lon)
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
      return accumulator
    }

    const address = normalizeAddress(item.display_name ?? item.name, 'Unnamed location')
    accumulator.push({
      id: String(item.place_id ?? `${address}-${latitude}-${longitude}-${index}`),
      label: address,
      address,
      location: {
        latitude,
        longitude,
        address,
      },
    })
    return accumulator
  }, []).slice(0, 5)
}

async function searchWithMapboxFallback(
  query: string,
  options?: { proximity?: { latitude: number; longitude: number } | null; country?: string | null },
) {
  const quota = await checkAndConsumeQuota('mapbox_search_box', 1)
  if (!quota.allowed) {
    return []
  }

  const token = getMapboxToken()
  if (!token) return []

  const params = new URLSearchParams({
    q: query,
    access_token: token,
    limit: '5',
    auto_complete: 'false',
  })
  if (options?.proximity && Number.isFinite(options.proximity.latitude) && Number.isFinite(options.proximity.longitude)) {
    params.set('proximity', `${options.proximity.longitude},${options.proximity.latitude}`)
  }
  if (options?.country) {
    params.set('country', options.country)
  }

  const payload = await fetchJson<{
    features?: Array<{
      id?: string
      geometry?: { coordinates?: [number, number] }
      properties?: Record<string, unknown>
      place_name?: string
      name_preferred?: string
      text?: string
    }>
  }>(`${MAPBOX_FORWARD_URL}?${params.toString()}`, getMapboxRequestHeaders(), MAPBOX_FALLBACK_TIMEOUT_MS)

  return (payload.features ?? []).reduce<LocationSuggestionRecord[]>((accumulator, feature, index) => {
    const latitude = feature.geometry?.coordinates?.[1]
    const longitude = feature.geometry?.coordinates?.[0]

    if (typeof latitude !== 'number' || typeof longitude !== 'number') {
      return accumulator
    }

    const properties = feature.properties ?? {}
    const label = buildSuggestionLabel(
      properties,
      normalizeAddress(feature.place_name ?? feature.name_preferred ?? feature.text, 'Unnamed location'),
    )

    accumulator.push({
      id: String(feature.id ?? `${label}-${latitude}-${longitude}-${index}`),
      label,
      address: label,
      location: {
        latitude,
        longitude,
        address: label,
      },
    })

    return accumulator
  }, []).slice(0, 5)
}

async function readReverseCache(location: NormalizedLocation): Promise<ReverseCacheEntry | null> {
  const key = reverseCacheKey(location)
  const mem = await getCacheJson<ReverseCacheEntry>(key)
  if (mem?.address && mem.provider === 'osm') return mem

  try {
    const { data, error } = await adminClient
      .from('osm_geocode_cache')
      .select('response_json, source_provider, expires_at')
      .eq('cache_key', key)
      .eq('lookup_type', 'reverse')
      .maybeSingle()

    if (!error && data) {
      const row = data as { response_json?: { address?: string }; expires_at?: string }
      if (row.expires_at && new Date(row.expires_at).getTime() > Date.now() && row.response_json?.address) {
        const hit: ReverseCacheEntry = { address: row.response_json.address, provider: 'osm' }
        await setCacheJson(key, hit, CACHE_TTL_SECONDS)
        return hit
      }
    }
  } catch {
    // Non-fatal if migration 035 not yet applied
  }
  return null
}

async function readSearchCache(query: string): Promise<SearchCacheEntry | null> {
  const key = searchCacheKey(query)
  const mem = await getCacheJson<SearchCacheEntry>(key)
  if (mem && mem.provider === 'osm' && mem.suggestions.length > 0) return mem

  try {
    const { data, error } = await adminClient
      .from('osm_geocode_cache')
      .select('response_json, source_provider, expires_at')
      .eq('cache_key', key)
      .eq('lookup_type', 'search')
      .maybeSingle()

    if (!error && data) {
      const row = data as { response_json?: { suggestions?: LocationSuggestionRecord[] }; expires_at?: string }
      const suggestions = row.response_json?.suggestions ?? []
      if (row.expires_at && new Date(row.expires_at).getTime() > Date.now() && suggestions.length > 0) {
        const hit: SearchCacheEntry = { suggestions, provider: 'osm' }
        await setCacheJson(key, hit, CACHE_TTL_SECONDS)
        return hit
      }
    }
  } catch {
    // Non-fatal if migration 035 not yet applied
  }
  return null
}

async function writeReverseOsmCache(location: NormalizedLocation, address: string) {
  if (!address || address === 'Location unavailable') return
  const key = reverseCacheKey(location)
  const entry: ReverseCacheEntry = { address, provider: 'osm' }
  await setCacheJson(key, entry, CACHE_TTL_SECONDS)
  try {
    await adminClient.from('osm_geocode_cache').upsert(
      {
        cache_key: key,
        lookup_type: 'reverse',
        response_json: { address },
        source_provider: 'osm',
        expires_at: new Date(Date.now() + CACHE_TTL_SECONDS * 1000).toISOString(),
      },
      { onConflict: 'cache_key' },
    )
  } catch {
    // Non-fatal if migration 035 not yet applied
  }
}

async function writeSearchOsmCache(query: string, suggestions: LocationSuggestionRecord[]) {
  if (suggestions.length === 0) return
  const key = searchCacheKey(query)
  const entry: SearchCacheEntry = { suggestions, provider: 'osm' }
  await setCacheJson(key, entry, CACHE_TTL_SECONDS)
  try {
    await adminClient.from('osm_geocode_cache').upsert(
      {
        cache_key: key,
        lookup_type: 'search',
        response_json: { suggestions },
        source_provider: 'osm',
        expires_at: new Date(Date.now() + CACHE_TTL_SECONDS * 1000).toISOString(),
      },
      { onConflict: 'cache_key' },
    )
  } catch {
    // Non-fatal if migration 035 not yet applied
  }
}

export async function reverseGeocode(
  latitude: number,
  longitude: number,
  _userRole: MapProviderRole = 'MEMBER',
): Promise<ReverseGeocodeResult> {
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
    return {
      address: 'Location unavailable',
      provider: 'osm',
      sourceProvider: 'osm',
      cacheHit: false,
      budget: mapboxBudgetSnapshot(await getMapboxBudgetState()),
    }
  }

  const location = normalizeLocation(latitude, longitude)
  try {
    const budget = await getMapboxBudgetState()
    const cached = await readReverseCache(location)
    if (cached?.address) {
      return {
        address: cached.address,
        provider: 'cache',
        sourceProvider: 'osm',
        cacheHit: true,
        budget: mapboxBudgetSnapshot(budget),
      }
    }

    const cacheKey = reverseCacheKey(location)
    const inflight = reverseInflight.get(cacheKey)
    if (inflight) {
      return inflight
    }

    const request = (async () => {
      try {
        const address = await reverseWithOsm(location)
        if (address) {
          await writeReverseOsmCache(location, address)
          return {
            address,
            provider: 'osm' as const,
            sourceProvider: 'osm' as const,
            cacheHit: false,
            budget: mapboxBudgetSnapshot(await getMapboxBudgetState()),
          }
        }
      } catch (error) {
        console.warn('[location][reverse] osm failed', {
          latitude: location.latitude,
          longitude: location.longitude,
          error: error instanceof Error ? error.message : error,
        })
      }

      // Single guarded Mapbox fallback ONLY when OSM fails or yields empty address
      try {
        const mapboxAddress = await reverseWithMapboxFallback(location)
        if (mapboxAddress) {
          return {
            address: mapboxAddress,
            provider: 'mapbox_fallback' as const,
            sourceProvider: 'mapbox_fallback' as const,
            cacheHit: false,
            budget: mapboxBudgetSnapshot(await getMapboxBudgetState()),
          }
        }
      } catch (err) {
        console.warn('[location][reverse] mapbox fallback skipped', {
          error: err instanceof Error ? err.message : err,
        })
      }

      return {
        address: coordinateFallback(location),
        provider: 'osm' as const,
        sourceProvider: 'osm' as const,
        cacheHit: false,
        budget: mapboxBudgetSnapshot(await getMapboxBudgetState()),
      }
    })().finally(() => {
      reverseInflight.delete(cacheKey)
    })

    reverseInflight.set(cacheKey, request)
    return request
  } catch {
    return {
      address: 'Location unavailable',
      provider: 'osm',
      sourceProvider: 'osm',
      cacheHit: false,
      budget: mapboxBudgetSnapshot(await getMapboxBudgetState()),
    }
  }
}

export async function forwardGeocode(
  query: string | null | undefined,
  _userRole: MapProviderRole = 'MEMBER',
  options?: { proximity?: { latitude: number; longitude: number } | null; country?: string | null },
): Promise<ForwardGeocodeResult> {
  const normalizedQuery = (query ?? '').trim()
  const budget = await getMapboxBudgetState()
  if (normalizedQuery.length < 3) {
    return {
      suggestions: [],
      provider: 'cache',
      sourceProvider: 'osm',
      cacheHit: false,
      budget: mapboxBudgetSnapshot(budget),
    }
  }

  try {
    const cached = await readSearchCache(normalizedQuery)
    if (cached) {
      return {
        suggestions: cached.suggestions,
        provider: 'cache',
        sourceProvider: 'osm',
        cacheHit: true,
        budget: mapboxBudgetSnapshot(budget),
      }
    }

    const cacheKey = searchCacheKey(normalizedQuery)
    const inflight = searchInflight.get(cacheKey)
    if (inflight) {
      return inflight
    }

    const request = (async () => {
      let osmSuggestions: LocationSuggestionRecord[] = []
      let osmErrored = false

      try {
        osmSuggestions = await searchWithOsm(normalizedQuery)
        if (osmSuggestions.length > 0) {
          await writeSearchOsmCache(normalizedQuery, osmSuggestions)
          return {
            suggestions: osmSuggestions,
            provider: 'osm' as const,
            sourceProvider: 'osm' as const,
            cacheHit: false,
            budget: mapboxBudgetSnapshot(await getMapboxBudgetState()),
          }
        }
      } catch (error) {
        osmErrored = true
        console.warn('[location][search] osm failed', {
          query: normalizedQuery,
          error: error instanceof Error ? error.message : error,
        })
      }

      // Guarded single fallback ONLY if OSM failed OR returned 0 usable results
      if (osmErrored || osmSuggestions.length === 0) {
        try {
          const mapboxSuggestions = await searchWithMapboxFallback(normalizedQuery, options)
          if (mapboxSuggestions.length > 0) {
            // Mapbox ToS compliance: never permanently cache unconfirmed Mapbox suggestions
            return {
              suggestions: mapboxSuggestions,
              provider: 'mapbox_fallback' as const,
              sourceProvider: 'mapbox_fallback' as const,
              cacheHit: false,
              budget: mapboxBudgetSnapshot(await getMapboxBudgetState()),
            }
          }
        } catch (err) {
          console.warn('[location][search] mapbox fallback failed', {
            query: normalizedQuery,
            error: err instanceof Error ? err.message : err,
          })
        }
      }

      return {
        suggestions: [],
        provider: 'osm' as const,
        sourceProvider: 'osm' as const,
        cacheHit: false,
        budget: mapboxBudgetSnapshot(await getMapboxBudgetState()),
      }
    })().finally(() => {
      searchInflight.delete(cacheKey)
    })

    searchInflight.set(cacheKey, request)
    return request
  } catch {
    return {
      suggestions: [],
      provider: 'osm',
      sourceProvider: 'osm',
      cacheHit: false,
      budget: mapboxBudgetSnapshot(budget),
    }
  }
}
