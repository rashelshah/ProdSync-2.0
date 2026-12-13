export type BookingStatus = 'confirmed' | 'checked_in' | 'checked_out' | 'cancelled'
export type OccupancyType = 'single' | 'twin' | 'suite'

export interface AccommodationHotel {
  id: string
  projectId: string
  hotelName: string
  address: string
  city: string
  contactPerson: string | null
  contactNumber: string | null
  phone?: string | null
  nightlyRate?: number
  isArchived?: boolean
  latitude: number | null
  longitude: number | null
  createdAt: string
}

export interface CreateAccommodationHotelInput {
  projectId: string
  hotelName: string
  address?: string
  city?: string
  contactPerson?: string
  contactNumber?: string
  phone?: string
  nightlyRate?: number
  isArchived?: boolean
  latitude?: number
  longitude?: number
}

export interface UpdateAccommodationHotelInput extends Partial<Omit<CreateAccommodationHotelInput, 'projectId'>> {
  projectId: string
}

export interface HotelAllocation {
  id: string
  projectId: string
  hotelId?: string | null
  personName: string
  roleTitle: string | null
  department: string | null
  hotelName: string
  roomNumber: string
  occupancyType?: OccupancyType
  roomGroupId?: string | null
  nightlyRate?: number | null
  linkedTripId?: string | null
  checkedInAt?: string | null
  checkedOutAt?: string | null
  checkInDate: string
  checkOutDate: string
  bookingStatus: BookingStatus
  notes: string | null
  createdAt: string
  updatedAt: string
}

export interface CreateHotelAllocationInput {
  projectId: string
  hotelId?: string | null
  inlineHotel?: {
    hotelName: string
    address?: string
    city?: string
    contactPerson?: string
    contactNumber?: string
    phone?: string
    nightlyRate?: number
  }
  personName: string
  roleTitle?: string
  department?: string
  hotelName: string
  roomNumber: string
  occupancyType?: OccupancyType
  roomGroupId?: string | null
  nightlyRate?: number | null
  linkedTripId?: string | null
  checkInDate: string
  checkOutDate: string
  bookingStatus: BookingStatus
  notes?: string
}

export interface UpdateHotelAllocationInput extends Partial<Omit<CreateHotelAllocationInput, 'projectId'>> {
  projectId: string
}

export interface HotelReminder {
  id: string
  allocationId: string
  reminderType: 'checkin' | 'checkout'
  reminderTime: string
  status: 'pending' | 'sent'
  createdAt: string
}

export interface TravelSyncItem {
  allocation_id?: string
  linked_trip_id?: string | null
  person_name: string
  hotel_name: string
  pickup_location: string | null
  drop_location?: string | null
  call_time: string | null
  assigned_vehicle: string | null
}

export interface AccommodationAlert {
  id?: string
  dedupKey?: string
  alertType?: string
  allocationId?: string | null
  type: 'warning' | 'critical'
  message: string
  timestamp: string
}

export interface DispatchVehicleInput {
  projectId: string
  vehicleId: string
  pickupTime?: string
  origin?: string
  destination?: string
  notes?: string
}
