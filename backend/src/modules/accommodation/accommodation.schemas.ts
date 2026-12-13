import { z } from 'zod'

const uuidSchema = z.string().uuid()

export const accommodationProjectQuerySchema = z.object({
  projectId: uuidSchema,
})

export const accommodationListQuerySchema = z.object({
  projectId: uuidSchema,
  page: z.coerce.number().int().min(1).optional(),
  pageSize: z.coerce.number().int().min(1).max(100).optional(),
  search: z.string().trim().max(160).optional(),
  status: z.string().trim().max(48).optional(),
  includeArchived: z.coerce.boolean().optional(),
})

export const hotelCreateSchema = z.object({
  projectId: uuidSchema,
  hotelName: z.string().trim().min(2).max(160),
  address: z.string().trim().max(300).optional().default(''),
  city: z.string().trim().max(120).optional().default(''),
  contactPerson: z.string().trim().max(160).optional(),
  contactNumber: z.string().trim().max(40).optional(),
  phone: z.string().trim().max(40).optional(),
  nightlyRate: z.coerce.number().min(0).max(10_000_000).optional().default(0),
  isArchived: z.boolean().optional().default(false),
  latitude: z.coerce.number().min(-90).max(90).optional(),
  longitude: z.coerce.number().min(-180).max(180).optional(),
})

export const hotelUpdateSchema = hotelCreateSchema.partial().extend({
  projectId: uuidSchema,
})

const inlineHotelSchema = z.object({
  hotelName: z.string().trim().min(2).max(160),
  address: z.string().trim().max(300).optional().default(''),
  city: z.string().trim().max(120).optional().default(''),
  contactPerson: z.string().trim().max(160).optional(),
  contactNumber: z.string().trim().max(40).optional(),
  phone: z.string().trim().max(40).optional(),
  nightlyRate: z.coerce.number().min(0).max(10_000_000).optional().default(0),
})

export const allocationCreateSchema = z.object({
  projectId: uuidSchema,
  hotelId: uuidSchema.nullable().optional(),
  inlineHotel: inlineHotelSchema.optional(),
  personName: z.string().trim().min(1).max(160),
  roleTitle: z.string().trim().max(160).optional(),
  department: z.string().trim().max(120).optional(),
  hotelName: z.string().trim().min(1).max(160),
  roomNumber: z.string().trim().min(1).max(80),
  occupancyType: z.enum(['single', 'twin', 'suite']).default('single'),
  roomGroupId: z.string().trim().max(64).nullable().optional(),
  nightlyRate: z.coerce.number().min(0).max(10_000_000).nullable().optional(),
  linkedTripId: uuidSchema.nullable().optional(),
  checkInDate: z.string().trim().min(10).max(40),
  checkOutDate: z.string().trim().min(10).max(40),
  bookingStatus: z.enum(['confirmed', 'checked_in', 'checked_out', 'cancelled']).default('confirmed'),
  notes: z.string().trim().max(2000).optional(),
})

export const allocationUpdateSchema = allocationCreateSchema.partial().extend({
  projectId: uuidSchema,
})

export const allocationStatusUpdateSchema = z.object({
  projectId: uuidSchema,
  bookingStatus: z.enum(['confirmed', 'checked_in', 'checked_out', 'cancelled']),
  remarks: z.string().trim().max(500).optional(),
})

export const allocationDispatchVehicleSchema = z.object({
  projectId: uuidSchema,
  vehicleId: uuidSchema,
  pickupTime: z.string().trim().max(64).optional(),
  origin: z.string().trim().max(240).optional(),
  destination: z.string().trim().max(240).optional(),
  notes: z.string().trim().max(500).optional(),
})

export type AccommodationProjectQuery = z.infer<typeof accommodationProjectQuerySchema>
export type AccommodationListQuery = z.infer<typeof accommodationListQuerySchema>
export type HotelCreateInput = z.infer<typeof hotelCreateSchema>
export type HotelUpdateInput = z.infer<typeof hotelUpdateSchema>
export type AllocationCreateInput = z.infer<typeof allocationCreateSchema>
export type AllocationUpdateInput = z.infer<typeof allocationUpdateSchema>
export type AllocationStatusUpdateInput = z.infer<typeof allocationStatusUpdateSchema>
export type AllocationDispatchVehicleInput = z.infer<typeof allocationDispatchVehicleSchema>
