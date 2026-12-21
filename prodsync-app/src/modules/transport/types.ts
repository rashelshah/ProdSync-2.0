export type VehicleStatus = 'active' | 'idle' | 'maintenance' | 'exception'
export type VehicleGpsStatus = 'live' | 'static' | 'stale' | 'offline' | 'denied'
export type TripStatus = 'planned' | 'active' | 'completed' | 'flagged' | 'cancelled'
export type AuditStatus = 'verified' | 'mismatch' | 'pending'
export type FuelOcrStatus = 'verified' | 'mismatch' | 'unreadable' | 'overridden' | 'pending'
export type FraudStatus = 'NORMAL' | 'SUSPICIOUS' | 'FRAUD'
export type AlertSeverity = 'critical' | 'warning' | 'info'

export interface LocationPoint {
  latitude?: number
  longitude?: number
  address?: string
}

export interface FuelOcrExtractedData {
  amount?: number | null
  liters?: number | null
  date?: string | null
  confidence?: number | null
  rawSnippet?: string | null
}

export interface FuelReceiptOcrResult {
  amount: number | null
  liters: number | null
  date: string | null
  confidence: number
  rawSnippet: string | null
  status: 'verified' | 'mismatch' | 'unreadable'
}

export interface Vehicle {
  id: string
  projectId: string
  name: string
  vehicleType: string
  status: VehicleStatus
  registrationNumber: string | null
  capacity: number | null
  assignedDriverUserId: string | null
  assignedDriverName: string | null
  gpsDeviceId?: string | null
  baseLocation: string | null
  lastKnownLat?: number | null
  lastKnownLng?: number | null
  lastHeading?: number | null
  lastSpeedKmh?: number | null
  lastPingAt?: string | null
  gpsStatus?: VehicleGpsStatus
  lastOdometer?: number
  notes?: string | null
  metadata?: Record<string, unknown>
}

export interface TransportDriver {
  userId: string
  fullName: string
  department: string | null
  role: string | null
}

export interface Trip {
  id: string
  projectId: string
  vehicleId: string
  vehicleName: string
  driverUserId: string | null
  driverName: string | null
  startTime: string
  endTime: string | null
  startLocation: LocationPoint | null
  endLocation: LocationPoint | null
  startOdometerKm: number | null
  endOdometerKm: number | null
  distanceKm: number
  durationMinutes: number | null
  idleMinutes?: number | null
  status: TripStatus
  outstationFlag: boolean
  abnormalityScore: number
  origin?: string | null
  destination?: string | null
  purpose?: string | null
  sceneId?: string | null
  sceneIds?: string[]
  sceneLabel?: string | null
  metadata?: Record<string, unknown>
}

export interface FuelLog {
  id: string
  projectId: string
  vehicleId: string
  vehicleName: string
  tripId: string | null
  loggedBy: string
  loggedByName: string | null
  logDate: string
  fuelType?: string
  liters: number
  cost: number | null
  currencyCode?: string
  expectedMileage: number
  actualMileage: number
  calculatedMileage?: number | null
  auditStatus: AuditStatus
  ocrStatus?: FuelOcrStatus
  ocrExtractedJson?: FuelOcrExtractedData | null
  receiptHash?: string | null
  anomalyFlags?: string[]
  fraudStatus: FraudStatus
  fraudScore: number
  fraudReason: string | null
  odometerKm?: number | null
  odometerReading?: number | null
  notes?: string | null
  receiptFilePath: string | null
  receiptUrl: string | null
  odometerUrl: string | null
  odometerImagePath: string | null
  reviewedBy?: string | null
  reviewedAt?: string | null
  approvalNote?: string | null
  metadata?: Record<string, unknown>
}

export interface TransportAlert {
  id: string
  projectId: string
  vehicleId?: string | null
  tripId?: string | null
  fuelLogId?: string | null
  severity: AlertSeverity
  alertType: string
  title: string
  message: string
  status: 'open' | 'acknowledged' | 'resolved'
  triggeredAt: string
  metadata?: Record<string, unknown>
}

export interface GpsLog {
  id: number
  projectId: string
  vehicleId: string
  tripId: string | null
  capturedAt: string
  latitude: number
  longitude: number
  speedKph: number | null
  heading: number | null
  geofenceStatus: string | null
}

export interface LiveVehicleLocation {
  projectId: string
  tripId: string
  vehicleId: string
  vehicleName: string
  vehicleType?: string
  registrationNumber: string | null
  driverUserId: string | null
  driverName: string | null
  driverPhone?: string | null
  latitude: number
  longitude: number
  speedKph: number | null
  heading: number | null
  accuracyMeters: number | null
  capturedAt: string
  source: 'cache' | 'database' | 'stream'
  gpsStatus?: VehicleGpsStatus
  isActiveTrip?: boolean
  destination?: string | null
  purpose?: string | null
  previousLatitude: number | null
  previousLongitude: number | null
  previousCapturedAt: string | null
  routeCoordinates: Array<[number, number]>
  routeProvider: 'mapbox' | 'straight_line' | 'none'
  plannedRouteCoordinates?: Array<[number, number]>
  plannedRouteProvider?: 'mapbox' | 'straight_line' | 'none'
  updateIntervalMs: number | null
  expectedNextUpdateAt: string | null
  distanceRemainingKm: number | null
  trackingMode: 'short_trip' | 'long_trip' | 'approaching_destination' | 'idle' | 'arrived'
  movingStatus: 'enroute' | 'approaching_destination' | 'arrived' | 'idle' | 'stale'
}

export interface LiveTrackingMeta {
  mapEnabled: boolean
  provider: 'mapbox' | 'osm'
  mode: 'live' | 'fallback'
  fallback: boolean
  reason?: string
  mapboxMode?: 'disabled' | 'admin_only' | 'enabled'
  mapboxEnabledForAdmin?: boolean
  fallbackActive?: boolean
}

export interface TripUI extends Trip {
  efficiencyFlag: string
  durationLabel: string
  statusLabel?: string
  idleLabel?: string
}

export interface FuelLogUI extends FuelLog {
  efficiencyRating: 'good' | 'warning' | 'critical'
  variancePercent: number
  mismatchPercent?: number
}

export interface TransportKpis {
  totalVehicles: number
  activeVehicles: number
  inTransit: number
  idleVehicles: number
  maintenanceVehicles: number
  tripsToday: number
  totalDistanceKm: number
  fuelCost: number
  fuelBurnStatus: 'ok' | 'warning' | 'critical'
}

export interface StartTripInput {
  projectId: string
  vehicleId: string
  driverId?: string
  startTime?: string
  startLocation: LocationPoint
  destinationLocation?: LocationPoint
  origin?: string
  destination?: string
  purpose?: string
  callSheetReference?: string
  sceneId?: string | null
  sceneLabel?: string | null
  odometerKm?: number
}

export interface EndTripInput {
  projectId: string
  tripId: string
  endTime?: string
  endLocation: LocationPoint
  odometerKm: number
  destination?: string
  remarks?: string
}

export interface CreateVehicleInput {
  projectId: string
  name: string
  vehicleType: string
  registrationNumber?: string
  status?: VehicleStatus
  capacity?: number
  assignedDriverUserId?: string | null
  baseLocation?: string
  lastOdometer?: number
  notes?: string
}

export interface UpdateVehicleInput {
  projectId: string
  name?: string
  vehicleType?: string
  registrationNumber?: string
  status?: VehicleStatus
  capacity?: number
  assignedDriverUserId?: string | null
  baseLocation?: string
  lastOdometer?: number
  notes?: string
}

export interface FuelLogInput {
  projectId: string
  vehicleId: string
  tripId?: string
  logDate?: string
  liters: number
  cost?: number
  currencyCode?: string
  odometerKm?: number
  odometerReading?: number
  fuelType?: string
  expectedMileage?: number
  ocrStatus?: FuelOcrStatus
  ocrExtractedJson?: FuelOcrExtractedData | null
  notes?: string
  receiptImage: File
  odometerImage?: File
}

export interface OdometerValidation {
  success: boolean
  text: string
  previewText: string
  extractedOdometerKm: number | null
  manualOdometerKm: number | null
  deltaKm: number | null
  marginKm: number
  withinMargin: boolean | null
  flagged: boolean
  errorMessage: string | null
  extractionSource: 'tesseract'
}

export interface ReviewFuelInput {
  projectId: string
  auditStatus?: 'verified' | 'mismatch' | 'overridden' | 'fraud'
  ocrStatus?: FuelOcrStatus
  status?: 'verified' | 'mismatch' | 'overridden' | 'fraud'
  approvalNote?: string
}

export interface LiveTrackingMapOptions {
  width?: number
  height?: number
}

export interface TripFilters {
  vehicleId?: string
  driverId?: string
  dateFrom?: string
  dateTo?: string
  status?: TripStatus | ''
}
