import { z } from 'zod'

const uuidSchema = z.string().uuid()

export const locationSchema = z.object({
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
  address: z.string().trim().max(300).optional(),
})
  .refine(value => (value.latitude == null && value.longitude == null) || (value.latitude != null && value.longitude != null), {
    message: 'Latitude and longitude must both be provided when using GPS coordinates.',
    path: ['latitude'],
  })
  .refine(value => (value.latitude != null && value.longitude != null) || Boolean(value.address?.trim()), {
    message: 'Either GPS coordinates or an address is required.',
    path: ['address'],
  })

const paginationSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
})

export const vehicleListQuerySchema = paginationSchema.extend({
  projectId: uuidSchema,
  status: z.enum(['active', 'idle', 'maintenance', 'exception']).optional(),
  search: z.string().trim().max(120).optional(),
  vehicleType: z.string().trim().max(80).optional(),
})

export const vehicleDriversQuerySchema = z.object({
  projectId: uuidSchema,
})

export const vehicleCreateSchema = z.object({
  projectId: uuidSchema,
  name: z.string().trim().min(2).max(120),
  vehicleType: z.string().trim().min(2).max(80),
  registrationNumber: z.string().trim().max(50).optional(),
  status: z.enum(['active', 'idle', 'maintenance', 'exception']).default('idle'),
  capacity: z.number().int().min(0).max(500).optional(),
  assignedDriverUserId: uuidSchema.optional().nullable(),
  gpsDeviceId: z.string().trim().max(120).optional(),
  baseLocation: z.string().trim().max(200).optional(),
  lastOdometer: z.coerce.number().int().min(0).max(10_000_000).optional(),
  notes: z.string().trim().max(1000).optional(),
})

export const vehicleUpdateSchema = vehicleCreateSchema.partial().extend({
  projectId: uuidSchema,
  // Redeclared without the default: zod fills defaults in even on a partial schema, so editing a note reset the status.
  status: z.enum(['active', 'idle', 'maintenance', 'exception']).optional(),
  capacity: z.number().int().min(0).max(500).nullable().optional(),
})

export const tripListQuerySchema = paginationSchema.extend({
  projectId: uuidSchema,
  status: z.enum(['planned', 'active', 'completed', 'flagged', 'cancelled']).optional(),
  vehicleId: uuidSchema.optional(),
  driverId: uuidSchema.optional(),
  dateFrom: z.string().date().optional(),
  dateTo: z.string().date().optional(),
})

export const tripStartSchema = z.object({
  projectId: uuidSchema,
  vehicleId: uuidSchema,
  driverId: uuidSchema.optional(),
  startTime: z.string().datetime().optional(),
  startLocation: locationSchema,
  destinationLocation: locationSchema.optional(),
  origin: z.string().trim().max(200).optional(),
  destination: z.string().trim().max(200).optional(),
  purpose: z.string().trim().max(500).optional(),
  callSheetReference: z.string().trim().max(120).optional(),
  sceneId: uuidSchema.nullable().optional(),
  sceneIds: z.array(uuidSchema).max(100).optional(),
  sceneLabel: z.string().trim().max(160).nullable().optional(),
  odometerKm: z.number().min(0).max(10000000).optional(),
})

export const tripEndSchema = z.object({
  projectId: uuidSchema,
  tripId: uuidSchema,
  endTime: z.string().datetime().optional(),
  endLocation: locationSchema,
  odometerKm: z.number().min(0).max(10000000),
  destination: z.string().trim().max(200).optional(),
  remarks: z.string().trim().max(500).optional(),
})

export const locationReverseGeocodeQuerySchema = z.object({
  projectId: uuidSchema,
  lat: z.coerce.number().min(-90).max(90).optional(),
  lng: z.coerce.number().min(-180).max(180).optional(),
  latitude: z.coerce.number().min(-90).max(90).optional(),
  longitude: z.coerce.number().min(-180).max(180).optional(),
})
  .refine(value => value.lat != null || value.latitude != null, {
    message: 'Latitude is required.',
    path: ['lat'],
  })
  .refine(value => value.lng != null || value.longitude != null, {
    message: 'Longitude is required.',
    path: ['lng'],
  })
  .transform(value => ({
    projectId: value.projectId,
    latitude: value.latitude ?? value.lat ?? 0,
    longitude: value.longitude ?? value.lng ?? 0,
  }))

export const locationSearchQuerySchema = z.object({
  projectId: uuidSchema,
  q: z.string().trim().min(2).max(200).optional(),
  query: z.string().trim().min(2).max(200).optional(),
})
  .refine(value => Boolean(value.q ?? value.query), {
    message: 'Search query is required.',
    path: ['q'],
  })
  .transform(value => ({
    projectId: value.projectId,
    query: value.query ?? value.q ?? '',
  }))

export const locationResolveQuerySchema = z.object({
  projectId: uuidSchema,
  input: z.string().trim().min(1).max(2048),
})

export const trackingLiveQuerySchema = paginationSchema.extend({
  projectId: uuidSchema,
})

export const trackingMapQuerySchema = z.object({
  projectId: uuidSchema,
  width: z.coerce.number().int().min(320).max(1600).default(1080),
  height: z.coerce.number().int().min(200).max(900).default(420),
})

export const liveLocationUpdateSchema = z.object({
  projectId: uuidSchema,
  vehicleId: uuidSchema,
  tripId: uuidSchema,
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  speedKph: z.number().min(0).max(300).optional().nullable(),
  heading: z.number().min(0).max(360).optional().nullable(),
  accuracyMeters: z.number().min(0).max(5000).optional().nullable(),
})

export const driverPresenceSchema = z.object({
  projectId: uuidSchema,
  vehicleId: uuidSchema,
  latitude: z.coerce.number().min(-90).max(90).optional(),
  longitude: z.coerce.number().min(-180).max(180).optional(),
  heading: z.coerce.number().min(0).max(360).optional().nullable(),
  speedKph: z.coerce.number().min(0).max(300).optional().nullable(),
  accuracyMeters: z.coerce.number().min(0).max(5000).optional().nullable(),
  denied: z.boolean().optional().default(false),
})

export const fuelListQuerySchema = paginationSchema.extend({
  projectId: uuidSchema,
  auditStatus: z.enum(['verified', 'mismatch', 'pending']).optional(),
  ocrStatus: z.enum(['verified', 'mismatch', 'unreadable', 'overridden', 'pending']).optional(),
  search: z.string().trim().max(120).optional(),
  vehicleId: uuidSchema.optional(),
  driverId: uuidSchema.optional(),
  dateFrom: z.string().date().optional(),
  dateTo: z.string().date().optional(),
})

export const fuelCreateBodySchema = z.object({
  projectId: uuidSchema,
  vehicleId: uuidSchema,
  tripId: uuidSchema.optional(),
  logDate: z.string().date().optional(),
  fuelType: z.string().trim().min(2).max(50).default('diesel'),
  // The database keeps two decimals, and refuses what would round to zero.
  liters: z.coerce.number().min(0.01).max(10000),
  cost: z.coerce.number().positive().max(100000000).optional(),
  currencyCode: z.string().trim().min(3).max(8).optional(),
  odometerKm: z.coerce.number().min(0).max(10000000).optional(),
  odometerReading: z.coerce.number().int().min(0).max(10000000).optional(),
  expectedMileage: z.coerce.number().positive().max(200).optional(),
  // 'overridden' is a manager's decision, made in review.
  ocrStatus: z.enum(['verified', 'mismatch', 'unreadable', 'pending']).optional(),
  ocrExtractedJson: z.string().max(4000).optional(),
  notes: z.string().trim().max(1000).optional(),
})

export const fuelReviewSchema = z.object({
  projectId: uuidSchema,
  auditStatus: z.enum(['verified', 'mismatch', 'overridden', 'fraud']).optional(),
  ocrStatus: z.enum(['verified', 'mismatch', 'unreadable', 'overridden', 'pending']).optional(),
  status: z.enum(['verified', 'mismatch', 'overridden', 'fraud']).optional(),
  approvalNote: z.string().trim().max(500).optional(),
}).refine(
  val => Boolean(val.auditStatus || val.ocrStatus || val.status),
  { message: 'At least one review status field is required.' },
)

export const fuelOdometerOcrSchema = z.object({
  projectId: uuidSchema,
  manualOdometerKm: z.coerce.number().min(0).max(10000000).optional(),
})

export const alertsListQuerySchema = paginationSchema.extend({
  projectId: uuidSchema,
  status: z.enum(['open', 'acknowledged', 'resolved']).optional(),
})

export const alertResolveSchema = z.object({
  projectId: uuidSchema,
})

export const gpsLogsListQuerySchema = paginationSchema.extend({
  projectId: uuidSchema,
  tripId: uuidSchema.optional(),
  vehicleId: uuidSchema.optional(),
})

export type VehicleListQuery = z.infer<typeof vehicleListQuerySchema>
export type VehicleDriversQuery = z.infer<typeof vehicleDriversQuerySchema>
export type VehicleCreateInput = z.infer<typeof vehicleCreateSchema>
export type VehicleUpdateInput = z.infer<typeof vehicleUpdateSchema>
export type TripListQuery = z.infer<typeof tripListQuerySchema>
export type TripStartInput = z.infer<typeof tripStartSchema>
export type TripEndInput = z.infer<typeof tripEndSchema>
export type LocationReverseGeocodeQuery = z.infer<typeof locationReverseGeocodeQuerySchema>
export type LocationSearchQuery = z.infer<typeof locationSearchQuerySchema>
export type LocationResolveQuery = z.infer<typeof locationResolveQuerySchema>
export type TrackingLiveQuery = z.infer<typeof trackingLiveQuerySchema>
export type TrackingMapQuery = z.infer<typeof trackingMapQuerySchema>
export type LiveLocationUpdateInput = z.infer<typeof liveLocationUpdateSchema>
export type DriverPresenceInput = z.infer<typeof driverPresenceSchema>
export type FuelListQuery = z.infer<typeof fuelListQuerySchema>
export type FuelCreateBodyInput = z.infer<typeof fuelCreateBodySchema>
export type FuelReviewInput = z.infer<typeof fuelReviewSchema>
export type FuelOdometerOcrInput = z.infer<typeof fuelOdometerOcrSchema>
export type AlertsListQuery = z.infer<typeof alertsListQuerySchema>
export type GpsLogsListQuery = z.infer<typeof gpsLogsListQuerySchema>
