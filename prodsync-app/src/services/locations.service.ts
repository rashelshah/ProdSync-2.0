import { apiFetch, apiOrigin, readApiJson } from '@/lib/api'
import type { LocationPoint } from '@/modules/transport/types'
import type {
  CreateLocationCommentInput,
  CreateLocationCostInput,
  CreateLocationInput,
  CreateLocationPermissionInput,
  CreateLocationTimelineInput,
  LocationDashboardRecord,
  LocationDetailRecord,
  LocationDocumentRecord,
  LocationListFilters,
  LocationMediaRecord,
  LocationPermissionRecord,
  LocationReportsRecord,
  LocationRecord,
  LocationSearchSuggestion,
  LocationTimelineRecord,
  NearbyAmenitySuggestion,
  NearbyHotelSuggestion,
  PaginatedLocationDocuments,
  PaginatedLocationMedia,
  PaginatedLocations,
  UpdateLocationCostInput,
  UpdateLocationInput,
  UpsertLocationAmenityInput,
} from '@/modules/locations/types'

function withProjectId(projectId: string) {
  return `projectId=${encodeURIComponent(projectId)}`
}

function toQueryString(projectId: string, filters?: LocationListFilters) {
  const params = new URLSearchParams({ projectId })
  if (filters?.search) params.set('search', filters.search)
  if (filters?.status) params.set('status', filters.status)
  if (filters?.riskLevel) params.set('riskLevel', filters.riskLevel)
  if (filters?.locationType) params.set('locationType', filters.locationType)
  if (filters?.page) params.set('page', String(filters.page))
  if (filters?.pageSize) params.set('pageSize', String(filters.pageSize))
  return params.toString()
}

function buildUploadFormData(
  input: Record<string, string | number | boolean | null | undefined>,
  fileOrFiles: File | File[],
) {
  const formData = new FormData()
  Object.entries(input).forEach(([key, value]) => {
    if (value === undefined || value === null || value === '') return
    formData.append(key, String(value))
  })
  if (Array.isArray(fileOrFiles)) {
    for (const file of fileOrFiles.slice(0, 5)) {
      formData.append('files', file)
    }
  } else {
    formData.append('file', fileOrFiles)
  }
  return formData
}

function toAbsoluteApiUrl(url: string | null | undefined) {
  if (!url) return null
  if (/^https?:\/\//i.test(url)) return url
  return new URL(url, apiOrigin()).toString()
}

const locationSearchCache = new Map<string, LocationSearchSuggestion[]>()
const reverseGeocodeCache = new Map<string, string>()
const nearbyOverpassCache = new Map<
  string,
  {
    amenities: NearbyAmenitySuggestion[]
    hotels: NearbyHotelSuggestion[]
    attribution: string
    notice?: string
  }
>()
const inflightLocationSearches = new Map<string, Promise<LocationSearchSuggestion[]>>()
const inflightReverseLookups = new Map<string, Promise<string>>()
const inflightNearbyOverpass = new Map<
  string,
  Promise<{
    amenities: NearbyAmenitySuggestion[]
    hotels: NearbyHotelSuggestion[]
    attribution: string
    notice?: string
  }>
>()
const resolvedLocationCache = new Map<string, { expiresAt: number; value: LocationResolutionRecord }>()
const inflightLocationResolutions = new Map<string, Promise<LocationResolutionRecord>>()
const RESOLVED_LOCATION_CACHE_TTL_MS = 20 * 60 * 1000

export interface LocationResolutionRecord {
  projectId: string
  input: string
  address: string
  latitude: number | null
  longitude: number | null
  source: 'coordinates' | 'address' | 'search' | 'url'
  resolvedUrl: string | null
}

function normalizeCoordinate(value: number) {
  return Number(value.toFixed(5))
}

function coordinateCacheKey(projectId: string, latitude: number, longitude: number) {
  return `${projectId}:${normalizeCoordinate(latitude)}:${normalizeCoordinate(longitude)}`
}

function getLocationSearchKey(projectId: string, query: string) {
  return `${projectId}:${query.trim().toLowerCase()}`
}

function normalizeGeocodeText(value: string | null | undefined, fallback: string) {
  const trimmed = value?.trim()
  return trimmed || fallback
}

function normalizeLocationRecord(record: LocationRecord): LocationRecord {
  return {
    ...record,
    coverPhotoUrl: toAbsoluteApiUrl(record.coverPhotoUrl ?? null),
  }
}

function normalizeMediaRecord(record: LocationMediaRecord): LocationMediaRecord {
  const resolvedPrimary = toAbsoluteApiUrl(record.url) ?? record.url
  const normalizedImages =
    record.images && record.images.length > 0
      ? record.images.map((img, idx) => ({
          ...img,
          id: img.id || `${record.id}-${idx}`,
          url: toAbsoluteApiUrl(img.url) ?? img.url,
          sortOrder: typeof img.sortOrder === 'number' ? img.sortOrder : idx,
        }))
      : resolvedPrimary
        ? [{ id: `${record.id}-0`, url: resolvedPrimary, sortOrder: 0, originalName: record.originalName }]
        : []

  return {
    ...record,
    url: resolvedPrimary,
    images: normalizedImages,
  }
}

function normalizeDocumentRecord(record: LocationDocumentRecord): LocationDocumentRecord {
  return {
    ...record,
    url: toAbsoluteApiUrl(record.url) ?? record.url,
  }
}

export const locationsService = {
  async getLocations(projectId: string, filters?: LocationListFilters): Promise<PaginatedLocations> {
    const response = await apiFetch(`/locations?${toQueryString(projectId, filters)}`)
    const payload = await readApiJson<PaginatedLocations>(response)
    return {
      ...payload,
      data: (payload.data ?? []).map(normalizeLocationRecord),
    }
  },

  async getLocation(projectId: string, id: string): Promise<LocationDetailRecord> {
    const response = await apiFetch(`/locations/${encodeURIComponent(id)}?${withProjectId(projectId)}`)
    const payload = await readApiJson<LocationDetailRecord>(response)
    return {
      ...payload,
      location: normalizeLocationRecord(payload.location),
    }
  },

  async createLocation(input: CreateLocationInput): Promise<LocationDetailRecord> {
    const response = await apiFetch('/locations', {
      method: 'POST',
      body: JSON.stringify(input),
    })
    return readApiJson<LocationDetailRecord>(response)
  },

  async updateLocation(id: string, input: UpdateLocationInput): Promise<LocationDetailRecord> {
    const response = await apiFetch(`/locations/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    })
    return readApiJson<LocationDetailRecord>(response)
  },

  async deleteLocation(projectId: string, id: string): Promise<void> {
    const response = await apiFetch(`/locations/${encodeURIComponent(id)}?${withProjectId(projectId)}`, {
      method: 'DELETE',
    })
    await readApiJson<{ ok: boolean }>(response)
  },

  async getDashboard(projectId: string): Promise<LocationDashboardRecord> {
    const response = await apiFetch(`/locations/dashboard?${withProjectId(projectId)}`)
    const payload = await readApiJson<{ dashboard: LocationDashboardRecord }>(response)
    return payload.dashboard
  },

  async getReports(projectId: string): Promise<LocationReportsRecord> {
    const response = await apiFetch(`/locations/reports?${withProjectId(projectId)}`)
    const payload = await readApiJson<{ reports: LocationReportsRecord }>(response)
    return payload.reports
  },

  async getMedia(projectId: string, locationId: string, page = 1, pageSize = 18): Promise<PaginatedLocationMedia> {
    const response = await apiFetch(`/locations/${encodeURIComponent(locationId)}/media?${withProjectId(projectId)}&page=${page}&pageSize=${pageSize}`)
    const payload = await readApiJson<PaginatedLocationMedia>(response)
    return {
      ...payload,
      data: (payload.data ?? []).map(normalizeMediaRecord),
    }
  },

  async uploadMedia(locationId: string, input: { projectId: string; notes?: string; latitude?: number; longitude?: number; uploadTime?: string }, fileOrFiles: File | File[]): Promise<LocationMediaRecord> {
    const formData = buildUploadFormData(input, fileOrFiles)
    const response = await apiFetch(`/locations/${encodeURIComponent(locationId)}/media?projectId=${encodeURIComponent(input.projectId)}`, {
      method: 'POST',
      body: formData,
    })
    const payload = await readApiJson<{ media: LocationMediaRecord }>(response)
    return normalizeMediaRecord(payload.media)
  },

  async deleteMedia(projectId: string, locationId: string, mediaId: string): Promise<void> {
    const response = await apiFetch(`/locations/${encodeURIComponent(locationId)}/media/${encodeURIComponent(mediaId)}?${withProjectId(projectId)}`, {
      method: 'DELETE',
    })
    await readApiJson<{ ok: boolean }>(response)
  },

  async getDocuments(projectId: string, locationId: string, page = 1, pageSize = 18): Promise<PaginatedLocationDocuments> {
    const response = await apiFetch(`/locations/${encodeURIComponent(locationId)}/documents?${withProjectId(projectId)}&page=${page}&pageSize=${pageSize}`)
    const payload = await readApiJson<PaginatedLocationDocuments>(response)
    return {
      ...payload,
      data: (payload.data ?? []).map(normalizeDocumentRecord),
    }
  },

  async uploadDocument(locationId: string, input: { projectId: string; category: string; permissionId?: string; notes?: string }, file: File): Promise<LocationDocumentRecord> {
    const formData = buildUploadFormData(input, file)
    const response = await apiFetch(`/locations/${encodeURIComponent(locationId)}/documents?projectId=${encodeURIComponent(input.projectId)}`, {
      method: 'POST',
      body: formData,
    })
    const payload = await readApiJson<{ document: LocationDocumentRecord }>(response)
    return normalizeDocumentRecord(payload.document)
  },

  async deleteDocument(projectId: string, locationId: string, documentId: string): Promise<void> {
    const response = await apiFetch(`/locations/${encodeURIComponent(locationId)}/documents/${encodeURIComponent(documentId)}?${withProjectId(projectId)}`, {
      method: 'DELETE',
    })
    await readApiJson<{ ok: boolean }>(response)
  },

  async getPermissions(projectId: string, locationId: string): Promise<LocationPermissionRecord[]> {
    const response = await apiFetch(`/locations/${encodeURIComponent(locationId)}/permissions?${withProjectId(projectId)}`)
    const payload = await readApiJson<{ permissions: LocationPermissionRecord[] }>(response)
    return payload.permissions ?? []
  },

  async createPermission(locationId: string, input: CreateLocationPermissionInput): Promise<LocationPermissionRecord> {
    const response = await apiFetch(`/locations/${encodeURIComponent(locationId)}/permissions`, {
      method: 'POST',
      body: JSON.stringify(input),
    })
    const payload = await readApiJson<{ permission: LocationPermissionRecord }>(response)
    return payload.permission
  },

  async updatePermission(locationId: string, permissionId: string, input: Partial<CreateLocationPermissionInput> & { projectId: string }): Promise<LocationPermissionRecord> {
    const response = await apiFetch(`/locations/${encodeURIComponent(locationId)}/permissions/${encodeURIComponent(permissionId)}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    })
    const payload = await readApiJson<{ permission: LocationPermissionRecord }>(response)
    return payload.permission
  },

  async deletePermission(projectId: string, locationId: string, permissionId: string): Promise<void> {
    const response = await apiFetch(`/locations/${encodeURIComponent(locationId)}/permissions/${encodeURIComponent(permissionId)}?${withProjectId(projectId)}`, {
      method: 'DELETE',
    })
    await readApiJson<{ ok: boolean }>(response)
  },

  async getAmenities(projectId: string, locationId: string) {
    const response = await apiFetch(`/locations/${encodeURIComponent(locationId)}/amenities?${withProjectId(projectId)}`)
    const payload = await readApiJson<{ amenities: LocationDetailRecord['amenities'] }>(response)
    return payload.amenities ?? []
  },

  async upsertAmenity(locationId: string, input: UpsertLocationAmenityInput) {
    const response = await apiFetch(`/locations/${encodeURIComponent(locationId)}/amenities`, {
      method: 'POST',
      body: JSON.stringify(input),
    })
    const payload = await readApiJson<{ amenity: LocationDetailRecord['amenities'][number] }>(response)
    return payload.amenity
  },

  async updateAmenity(
    locationId: string,
    amenityId: string,
    input: { projectId: string; pinnedToCallSheet?: boolean },
  ) {
    const response = await apiFetch(
      `/locations/${encodeURIComponent(locationId)}/amenities/${encodeURIComponent(amenityId)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(input),
      },
    )
    const payload = await readApiJson<{ amenity: LocationDetailRecord['amenities'][number] }>(response)
    return payload.amenity
  },

  async deleteAmenity(projectId: string, locationId: string, amenityId: string) {
    const response = await apiFetch(
      `/locations/${encodeURIComponent(locationId)}/amenities/${encodeURIComponent(amenityId)}?${withProjectId(projectId)}`,
      {
        method: 'DELETE',
      },
    )
    await readApiJson<{ ok: boolean }>(response)
  },

  clearNearbyCaches(projectId: string, location?: LocationPoint & { id?: string }) {
    if (location?.id) {
      nearbyOverpassCache.delete(`${projectId}:${location.id}`)
      return
    }
    const prefix = `${projectId}:`
    for (const key of nearbyOverpassCache.keys()) {
      if (key.startsWith(prefix)) {
        nearbyOverpassCache.delete(key)
      }
    }
  },

  async getTimeline(projectId: string, locationId: string): Promise<LocationTimelineRecord[]> {
    const response = await apiFetch(`/locations/${encodeURIComponent(locationId)}/timeline?${withProjectId(projectId)}`)
    const payload = await readApiJson<{ timeline: LocationTimelineRecord[] }>(response)
    return payload.timeline ?? []
  },

  async createTimeline(locationId: string, input: CreateLocationTimelineInput) {
    const response = await apiFetch(`/locations/${encodeURIComponent(locationId)}/timeline`, {
      method: 'POST',
      body: JSON.stringify(input),
    })
    const payload = await readApiJson<{ timelineEvent: unknown }>(response)
    return payload.timelineEvent
  },

  async getComments(projectId: string, locationId: string) {
    const response = await apiFetch(`/locations/${encodeURIComponent(locationId)}/comments?${withProjectId(projectId)}`)
    const payload = await readApiJson<{ comments: LocationDetailRecord['comments'] }>(response)
    return payload.comments ?? []
  },

  async createComment(locationId: string, input: CreateLocationCommentInput) {
    const response = await apiFetch(`/locations/${encodeURIComponent(locationId)}/comments`, {
      method: 'POST',
      body: JSON.stringify(input),
    })
    const payload = await readApiJson<{ comment: unknown }>(response)
    return payload.comment
  },

  async getCosts(projectId: string, locationId: string) {
    const response = await apiFetch(`/locations/${encodeURIComponent(locationId)}/costs?${withProjectId(projectId)}`)
    const payload = await readApiJson<{ costs: LocationDetailRecord['costs'] }>(response)
    return payload.costs ?? []
  },

  async createCost(locationId: string, input: CreateLocationCostInput) {
    const response = await apiFetch(`/locations/${encodeURIComponent(locationId)}/costs`, {
      method: 'POST',
      body: JSON.stringify(input),
    })
    const payload = await readApiJson<{ cost: unknown }>(response)
    return payload.cost
  },

  async updateCost(locationId: string, costId: string, input: UpdateLocationCostInput) {
    const response = await apiFetch(`/locations/${encodeURIComponent(locationId)}/costs/${encodeURIComponent(costId)}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    })
    const payload = await readApiJson<{ cost: unknown }>(response)
    return payload.cost
  },

  async deleteCost(projectId: string, locationId: string, costId: string) {
    const response = await apiFetch(`/locations/${encodeURIComponent(locationId)}/costs/${encodeURIComponent(costId)}?${withProjectId(projectId)}`, {
      method: 'DELETE',
    })
    await readApiJson<{ ok: boolean }>(response)
  },

  async searchLocationSuggestions(projectId: string, query: string, signal?: AbortSignal): Promise<LocationSearchSuggestion[]> {
    const trimmedQuery = query.trim()
    if (trimmedQuery.length < 3) {
      return []
    }

    const cacheKey = getLocationSearchKey(projectId, trimmedQuery)
    const cached = locationSearchCache.get(cacheKey)
    if (cached) {
      return cached
    }

    const inflight = inflightLocationSearches.get(cacheKey)
    if (inflight) {
      return inflight
    }

    const request = (async () => {
      const response = await apiFetch('/locations/geocode', {
        method: 'POST',
        body: JSON.stringify({ projectId, query: trimmedQuery }),
        signal,
      })
      const payload = await readApiJson<{
        suggestions?: Array<{
          id: string
          label: string
          address: string
          latitude: number
          longitude: number
          source?: 'osm' | 'mapbox_fallback'
        }>
        provider?: 'osm' | 'mapbox_fallback'
      }>(response)
      const results: LocationSearchSuggestion[] = (payload.suggestions ?? [])
        .filter(item => typeof item.latitude === 'number' && typeof item.longitude === 'number')
        .map((item, idx) => ({
          id: item.id || `geo-${idx}`,
          label: normalizeGeocodeText(item.label, 'Location suggestion'),
          address: normalizeGeocodeText(item.address, item.label),
          latitude: Number(item.latitude),
          longitude: Number(item.longitude),
          source: item.source === 'mapbox_fallback' ? ('mapbox_fallback' as const) : ('osm' as const),
        }))

      // Never permanently cache unconfirmed Mapbox fallback responses client-side
      if (payload.provider !== 'mapbox_fallback' && results.some(r => r.source !== 'mapbox_fallback')) {
        locationSearchCache.set(cacheKey, results)
      }
      return results
    })().finally(() => {
      inflightLocationSearches.delete(cacheKey)
    })

    inflightLocationSearches.set(cacheKey, request)
    return request
  },

  async reverseGeocodeLocation(projectId: string, latitude: number, longitude: number, signal?: AbortSignal): Promise<string> {
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
      return 'Location unavailable'
    }

    const cacheKey = coordinateCacheKey(projectId, latitude, longitude)
    const cached = reverseGeocodeCache.get(cacheKey)
    if (cached) {
      return cached
    }

    const inflight = inflightReverseLookups.get(cacheKey)
    if (inflight) {
      return inflight
    }

    const request = (async () => {
      const response = await apiFetch('/locations/reverse-geocode', {
        method: 'POST',
        body: JSON.stringify({ projectId, latitude, longitude }),
        signal,
      })
      const payload = await readApiJson<{ address?: string; name?: string; provider?: string }>(response)
      const address = normalizeGeocodeText(payload.address ?? payload.name, `${normalizeCoordinate(latitude)}, ${normalizeCoordinate(longitude)}`)
      if (payload.provider !== 'mapbox_fallback') {
        reverseGeocodeCache.set(cacheKey, address)
      }
      return address
    })().finally(() => {
      inflightReverseLookups.delete(cacheKey)
    })

    inflightReverseLookups.set(cacheKey, request)
    return request
  },

  async getLocationNearbyOverpassAmenities(
    projectId: string,
    locationId: string,
    options?: { refresh?: boolean; signal?: AbortSignal },
  ): Promise<{
    amenities: NearbyAmenitySuggestion[]
    hotels: NearbyHotelSuggestion[]
    attribution: string
    notice?: string
  }> {
    const cacheKey = `${projectId}:${locationId}`
    if (!options?.refresh) {
      const cached = nearbyOverpassCache.get(cacheKey)
      if (cached) return cached
    }

    const inflight = !options?.refresh ? inflightNearbyOverpass.get(cacheKey) : undefined
    if (inflight) return inflight

    const request = (async () => {
      const refreshParam = options?.refresh ? '&refresh=true' : ''
      const response = await apiFetch(
        `/locations/${encodeURIComponent(locationId)}/nearby-amenities?${withProjectId(projectId)}${refreshParam}`,
        { signal: options?.signal },
      )
      const payload = await readApiJson<{
        amenities?: NearbyAmenitySuggestion[]
        hotels?: Array<{
          id: string
          name: string
          address: string
          phoneNumber: string | null
          distanceKm: number
          latitude: number | null
          longitude: number | null
          mapLink: string | null
          source?: 'osm_overpass' | 'osm' | 'manual' | 'mapbox_fallback'
        }>
        provider?: 'osm_overpass' | 'hybrid_osm_mapbox' | 'mapbox_fallback'
        staleFallback?: boolean
        attribution?: string
        notice?: string
      }>(response)

      const result = {
        amenities: (payload.amenities ?? []).map(item => ({
          ...item,
          source: item.source ?? ('osm_overpass' as const),
        })),
        hotels: (payload.hotels ?? []).map(item => ({
          ...item,
          source: item.source ?? ('osm_overpass' as const),
        })),
        attribution: payload.attribution ?? 'Data © OpenStreetMap contributors',
        notice: payload.notice,
      }
      if (!payload.staleFallback && (payload.provider === 'osm_overpass' || !payload.provider)) {
        nearbyOverpassCache.set(cacheKey, result)
      }
      return result
    })().finally(() => {
      inflightNearbyOverpass.delete(cacheKey)
    })

    if (!options?.refresh) {
      inflightNearbyOverpass.set(cacheKey, request)
    }
    return request
  },

  async getNearbyAmenities(projectId: string, location: LocationPoint & { id?: string }, signal?: AbortSignal): Promise<NearbyAmenitySuggestion[]> {
    if (location.id) {
      const res = await this.getLocationNearbyOverpassAmenities(projectId, location.id, { signal })
      return res.amenities
    }
    return []
  },

  async getNearbyHotels(projectId: string, location: LocationPoint & { id?: string }, signal?: AbortSignal): Promise<NearbyHotelSuggestion[]> {
    if (location.id) {
      const res = await this.getLocationNearbyOverpassAmenities(projectId, location.id, { signal })
      return res.hotels
    }
    return []
  },

  async resolveLocationInput(projectId: string, input: string, signal?: AbortSignal): Promise<LocationResolutionRecord> {
    const trimmed = input.trim()
    if (trimmed.length === 0) {
      throw new Error('Paste a location link, coordinates, or an address.')
    }

    const cacheKey = `${projectId}:resolve:${trimmed.toLowerCase()}`
    const cached = resolvedLocationCache.get(cacheKey)
    if (cached && cached.expiresAt > Date.now()) {
      return cached.value
    }

    if (cached) {
      resolvedLocationCache.delete(cacheKey)
    }

    const inflight = inflightLocationResolutions.get(cacheKey)
    if (inflight) {
      return inflight
    }

    const request = (async () => {
      const response = await apiFetch(`/location/resolve?projectId=${encodeURIComponent(projectId)}&input=${encodeURIComponent(trimmed)}`, { signal })
      const payload = await readApiJson<{ resolution: LocationResolutionRecord }>(response)
      resolvedLocationCache.set(cacheKey, {
        value: payload.resolution,
        expiresAt: Date.now() + RESOLVED_LOCATION_CACHE_TTL_MS,
      })
      return payload.resolution
    })().finally(() => {
      inflightLocationResolutions.delete(cacheKey)
    })

    inflightLocationResolutions.set(cacheKey, request)
    return request
  },
}
