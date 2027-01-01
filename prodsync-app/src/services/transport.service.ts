import { apiFetch, readApiJson } from '@/lib/api'
import type {
  CreateVehicleInput,
  EndTripInput,
  FuelLog,
  FuelLogInput,
  FuelReceiptOcrResult,
  GpsLog,
  LiveTrackingMapOptions,
  LiveTrackingMeta,
  LiveVehicleLocation,
  OdometerValidation,
  ReviewFuelInput,
  StartTripInput,
  TransportAlert,
  TransportDriver,
  Trip,
  TripFilters,
  UpdateVehicleInput,
  Vehicle,
} from '@/modules/transport/types'

interface PaginatedResponse<T> {
  data: T[]
  pagination?: { totalPages: number }
}

/**
 * The whole list. The API answers 20 rows unless asked otherwise, which hid every vehicle, trip and receipt after that.
 * ponytail: loads everything, fine for a few thousand trips; page on the server if a project outgrows that.
 */
async function getAllPages<T>(path: string): Promise<T[]> {
  const getPage = async (page: number) =>
    readApiJson<PaginatedResponse<T>>(await apiFetch(`${path}&page=${page}&pageSize=100`))
  const first = await getPage(1)
  const rest = await Promise.all(
    Array.from({ length: Math.max(0, (first.pagination?.totalPages ?? 1) - 1) }, (_, index) => getPage(index + 2)),
  )
  return [first, ...rest].flatMap((page) => page.data)
}

function withProjectId(projectId: string) {
  return `projectId=${encodeURIComponent(projectId)}`
}

function withProjectFilters(projectId: string, filters?: TripFilters) {
  const params = new URLSearchParams()
  params.set('projectId', projectId)

  if (!filters) {
    return params.toString()
  }

  if (filters.vehicleId) params.set('vehicleId', filters.vehicleId)
  if (filters.driverId) params.set('driverId', filters.driverId)
  if (filters.dateFrom) params.set('dateFrom', filters.dateFrom)
  if (filters.dateTo) params.set('dateTo', filters.dateTo)
  if (filters.status) params.set('status', filters.status)

  return params.toString()
}

function normalizeFuelLog(log: FuelLog): FuelLog {
  return {
    ...log,
    expectedMileage: Number(log.expectedMileage ?? 0),
    actualMileage: Number(log.calculatedMileage ?? log.actualMileage ?? 0),
    calculatedMileage: log.calculatedMileage != null ? Number(log.calculatedMileage) : Number(log.actualMileage ?? 0) || null,
    liters: Number(log.liters ?? 0),
    cost: log.cost != null ? Number(log.cost) : null,
    fraudScore: Number(log.fraudScore ?? 0),
    ocrStatus: log.ocrStatus ?? 'pending',
    anomalyFlags: Array.isArray(log.anomalyFlags) ? log.anomalyFlags : [],
  }
}

export const transportService = {
  async getTrips(projectId: string, filters?: TripFilters): Promise<Trip[]> {
    return getAllPages<Trip>(`/trips?${withProjectFilters(projectId, filters)}`)
  },

  async getFuelLogs(projectId: string, filters?: TripFilters): Promise<FuelLog[]> {
    return (await getAllPages<FuelLog>(`/fuel?${withProjectFilters(projectId, filters)}`)).map(normalizeFuelLog)
  },

  async getVehicles(projectId: string): Promise<Vehicle[]> {
    return getAllPages<Vehicle>(`/vehicles?${withProjectId(projectId)}`)
  },

  /** Alerts still waiting for someone. */
  async getAlerts(projectId: string): Promise<TransportAlert[]> {
    return getAllPages<TransportAlert>(`/transport-alerts?${withProjectId(projectId)}&status=open`)
  },

  async resolveAlert(projectId: string, id: string): Promise<void> {
    await readApiJson(await apiFetch(`/transport-alerts/${encodeURIComponent(id)}/resolve`, {
      method: 'PATCH',
      body: JSON.stringify({ projectId }),
    }))
  },

  async getAssignableDrivers(projectId: string): Promise<TransportDriver[]> {
    const response = await apiFetch(`/vehicles/assignable-drivers?${withProjectId(projectId)}`)
    const payload = await readApiJson<{ drivers: TransportDriver[] }>(response)
    return payload.drivers ?? []
  },

  async getGpsLogs(projectId: string, input?: { tripId?: string; vehicleId?: string }): Promise<GpsLog[]> {
    const params = new URLSearchParams()
    params.set('projectId', projectId)
    if (input?.tripId) params.set('tripId', input.tripId)
    if (input?.vehicleId) params.set('vehicleId', input.vehicleId)

    const response = await apiFetch(`/gps-logs?${params.toString()}`)
    const payload = await readApiJson<PaginatedResponse<GpsLog>>(response)
    return payload.data
  },

  async getLiveVehicleLocations(projectId: string): Promise<LiveVehicleLocation[]> {
    const response = await apiFetch(`/tracking/live?${withProjectId(projectId)}`)
    const payload = await readApiJson<{ data: LiveVehicleLocation[]; meta: LiveTrackingMeta }>(response)
    return payload.data
  },

  async getLiveTrackingState(projectId: string): Promise<{ data: LiveVehicleLocation[]; meta: LiveTrackingMeta }> {
    const response = await apiFetch(`/tracking/live?${withProjectId(projectId)}`)
    return readApiJson<{ data: LiveVehicleLocation[]; meta: LiveTrackingMeta }>(response)
  },

  async getLiveTrackingMapBlob(projectId: string, options?: LiveTrackingMapOptions): Promise<Blob> {
    const params = new URLSearchParams()
    params.set('projectId', projectId)
    if (options?.width) params.set('width', String(options.width))
    if (options?.height) params.set('height', String(options.height))

    const response = await apiFetch(`/tracking/map-image?${params.toString()}`)
    if (!response.ok) {
      const errorPayload = await response.json().catch(() => null) as { error?: string } | null
      throw new Error(errorPayload?.error ?? `Request failed with status ${response.status}`)
    }

    return response.blob()
  },

  async createVehicle(input: CreateVehicleInput): Promise<Vehicle> {
    const response = await apiFetch('/vehicles', {
      method: 'POST',
      body: JSON.stringify(input),
    })
    const payload = await readApiJson<{ vehicle: Vehicle }>(response)
    return payload.vehicle
  },

  async updateVehicle(id: string, input: UpdateVehicleInput): Promise<Vehicle> {
    const response = await apiFetch(`/vehicles/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    })
    const payload = await readApiJson<{ vehicle: Vehicle }>(response)
    return payload.vehicle
  },

  async startTrip(input: StartTripInput): Promise<Trip> {
    const response = await apiFetch('/trips/start', {
      method: 'POST',
      body: JSON.stringify(input),
    })
    const payload = await readApiJson<{ trip: Trip }>(response)
    return payload.trip
  },

  async endTrip(input: EndTripInput): Promise<Trip> {
    const response = await apiFetch('/trips/end', {
      method: 'POST',
      body: JSON.stringify(input),
    })
    const payload = await readApiJson<{ trip: Trip }>(response)
    return payload.trip
  },

  async logFuel(input: FuelLogInput): Promise<FuelLog> {
    const formData = new FormData()
    formData.append('projectId', input.projectId)
    formData.append('vehicleId', input.vehicleId)
    formData.append('liters', String(input.liters))
    formData.append('receiptImage', input.receiptImage)
    if (input.odometerImage) formData.append('odometerImage', input.odometerImage)

    if (input.tripId) formData.append('tripId', input.tripId)
    if (input.logDate) formData.append('logDate', input.logDate)
    if (input.cost !== undefined) formData.append('cost', String(input.cost))
    if (input.currencyCode) formData.append('currencyCode', input.currencyCode)
    if (input.odometerKm !== undefined) formData.append('odometerKm', String(input.odometerKm))
    if (input.odometerReading !== undefined) formData.append('odometerReading', String(input.odometerReading))
    if (input.fuelType) formData.append('fuelType', input.fuelType)
    if (input.expectedMileage !== undefined) formData.append('expectedMileage', String(input.expectedMileage))
    if (input.ocrStatus) formData.append('ocrStatus', input.ocrStatus)
    if (input.ocrExtractedJson) formData.append('ocrExtractedJson', JSON.stringify(input.ocrExtractedJson))
    if (input.notes) formData.append('notes', input.notes)

    const response = await apiFetch(`/fuel?projectId=${encodeURIComponent(input.projectId)}`, {
      method: 'POST',
      body: formData,
    })
    const payload = await readApiJson<{ fuelLog: FuelLog }>(response)
    return normalizeFuelLog(payload.fuelLog)
  },

  async parseFuelReceiptOcr(input: {
    projectId: string
    receiptImage: File
    manualCost?: number
    manualLiters?: number
  }): Promise<FuelReceiptOcrResult> {
    const formData = new FormData()
    formData.append('projectId', input.projectId)
    formData.append('receiptImage', input.receiptImage)
    if (input.manualCost !== undefined) formData.append('manualCost', String(input.manualCost))
    if (input.manualLiters !== undefined) formData.append('manualLiters', String(input.manualLiters))

    const response = await apiFetch(`/fuel/ocr-receipt?projectId=${encodeURIComponent(input.projectId)}`, {
      method: 'POST',
      body: formData,
    })
    const payload = await readApiJson<{ ocr: FuelReceiptOcrResult }>(response)
    return payload.ocr
  },

  async reviewFuel(id: string, input: ReviewFuelInput): Promise<FuelLog> {
    const response = await apiFetch(`/fuel/${encodeURIComponent(id)}/review`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    })
    const payload = await readApiJson<{ fuelLog: FuelLog }>(response)
    return normalizeFuelLog(payload.fuelLog)
  },

  async recordDriverPresence(input: {
    projectId: string
    vehicleId: string
    latitude?: number
    longitude?: number
    heading?: number | null
    speedKph?: number | null
    accuracyMeters?: number | null
    denied?: boolean
  }) {
    const response = await apiFetch('/transport/driver-presence', {
      method: 'POST',
      body: JSON.stringify(input),
    })
    return readApiJson<{
      presence: {
        vehicleId: string
        gpsStatus: string
        latitude: number | null
        longitude: number | null
        pingAt: string
      }
    }>(response)
  },

  async validateFuelOdometer(input: {
    projectId: string
    odometerImage: File
    manualOdometerKm?: number
  }): Promise<OdometerValidation> {
    const formData = new FormData()
    formData.append('projectId', input.projectId)
    formData.append('odometerImage', input.odometerImage)

    if (input.manualOdometerKm !== undefined) {
      formData.append('manualOdometerKm', String(input.manualOdometerKm))
    }

    const response = await apiFetch(`/fuel/ocr-odometer?projectId=${encodeURIComponent(input.projectId)}`, {
      method: 'POST',
      body: formData,
    })
    const payload = await readApiJson<{ validation: OdometerValidation }>(response)
    return payload.validation
  },
}
