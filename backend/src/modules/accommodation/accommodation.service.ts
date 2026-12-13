import { randomUUID } from 'node:crypto'
import { adminClient } from '../../config/supabaseClient'
import { HttpError } from '../../utils/httpError'
import type {
  AccommodationListQuery,
  AllocationCreateInput,
  AllocationDispatchVehicleInput,
  AllocationStatusUpdateInput,
  AllocationUpdateInput,
  HotelCreateInput,
  HotelUpdateInput,
} from './accommodation.schemas'

type DbRow = Record<string, unknown>
type AlertType = 'warning' | 'critical'
type BookingStatus = 'confirmed' | 'checked_in' | 'checked_out' | 'cancelled'
type OccupancyType = 'single' | 'twin' | 'suite'

export interface AccommodationAlertRecord {
  id: string
  dedupKey: string
  alertType: string
  allocationId: string | null
  type: AlertType
  message: string
  timestamp: string
}

const HOTEL_BASE_SELECT =
  'id, project_id, hotel_name, address, city, contact_person, contact_number, latitude, longitude, created_at'
const HOTEL_EXTENDED_SELECT =
  'id, project_id, hotel_name, address, city, contact_person, contact_number, phone, nightly_rate, is_archived, latitude, longitude, created_at'

const ALLOCATION_BASE_SELECT =
  'id, project_id, person_name, role_title, department, hotel_name, room_number, check_in_date, check_out_date, booking_status, notes, created_at, updated_at'
const ALLOCATION_EXTENDED_SELECT =
  'id, project_id, hotel_id, person_name, role_title, department, hotel_name, room_number, occupancy_type, room_group_id, nightly_rate, linked_trip_id, checked_in_at, checked_out_at, check_in_date, check_out_date, booking_status, notes, created_at, updated_at'

type HotelRecord = ReturnType<typeof mapHotelRow>
type AllocationRecord = ReturnType<typeof mapAllocationRow>
type ReminderRecord = ReturnType<typeof mapReminderRow>
type StayLogRecord = ReturnType<typeof mapStayLogRow>

type AccommodationMetadataStore = {
  hotels: DbRow[]
  allocations: DbRow[]
  reminders: DbRow[]
  stayLogs: DbRow[]
}

function errorMessage(error: unknown) {
  if (error instanceof Error) return error.message.toLowerCase()
  if (error && typeof error === 'object' && 'message' in error && typeof (error as { message?: unknown }).message === 'string') {
    return ((error as { message: string }).message).toLowerCase()
  }
  return ''
}

function errorCode(error: unknown) {
  if (error && typeof error === 'object' && 'code' in error && typeof (error as { code?: unknown }).code === 'string') {
    return (error as { code: string }).code
  }
  return null
}

function isMissingRelationError(error: unknown, relationName?: string) {
  const message = errorMessage(error)
  return errorCode(error) === '42P01'
    || errorCode(error) === 'PGRST205'
    || (((message.includes('relation') && message.includes('does not exist'))
      || (message.includes('could not find') && message.includes('schema cache'))
      || message.includes('not found in the schema cache'))
      && (!relationName || message.includes(relationName.toLowerCase())))
}

function isMissingColumnError(error: unknown, columnName?: string) {
  const message = errorMessage(error)
  return errorCode(error) === '42703'
    || (((message.includes('column') && message.includes('does not exist'))
      || message.includes('not found in the schema cache'))
      && (!columnName || message.includes(columnName.toLowerCase())))
}

function asString(value: unknown) {
  return typeof value === 'string' && value.trim().length > 0 ? value : null
}

function asNumber(value: unknown) {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value.trim()) {
    const parsed = Number(value)
    if (Number.isFinite(parsed)) return parsed
  }
  return null
}

function asObject(value: unknown): DbRow {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as DbRow
    : {}
}

function asObjectArray(value: unknown): DbRow[] {
  if (!Array.isArray(value)) return []
  return value
    .filter(item => item && typeof item === 'object' && !Array.isArray(item))
    .map(item => item as DbRow)
}

function asDateOnly(value: unknown) {
  const stringValue = asString(value)
  if (!stringValue) return new Date().toISOString().slice(0, 10)
  if (/^\d{4}-\d{2}-\d{2}$/.test(stringValue)) return stringValue
  const parsed = new Date(stringValue)
  if (Number.isNaN(parsed.getTime())) return new Date().toISOString().slice(0, 10)
  return parsed.toISOString().slice(0, 10)
}

function asIsoTimestamp(value: unknown) {
  const stringValue = asString(value)
  if (!stringValue) return new Date().toISOString()
  const parsed = new Date(stringValue)
  if (Number.isNaN(parsed.getTime())) return new Date().toISOString()
  return parsed.toISOString()
}

function activeBooking(status: string | null) {
  return status === 'confirmed' || status === 'checked_in'
}

function datesOverlap(startA: string, endA: string, startB: string, endB: string) {
  return startA <= endB && startB <= endA
}

function reminderTimeFor(date: string, hoursBefore: number) {
  const base = new Date(`${date}T12:00:00.000Z`)
  base.setUTCHours(base.getUTCHours() - hoursBefore)
  return base.toISOString()
}

function buildAlert(type: AlertType, message: string, timestamp: string) {
  return { type, message, timestamp }
}

function mapHotelRow(row: DbRow) {
  const contactNumber = asString(row.contact_number) ?? asString(row.phone)
  return {
    id: String(row.id ?? ''),
    projectId: asString(row.project_id) ?? '',
    hotelName: asString(row.hotel_name) ?? '',
    address: asString(row.address) ?? '',
    city: asString(row.city) ?? '',
    contactPerson: asString(row.contact_person),
    contactNumber,
    phone: asString(row.phone) ?? contactNumber,
    nightlyRate: asNumber(row.nightly_rate) ?? 0,
    isArchived: Boolean(row.is_archived),
    latitude: asNumber(row.latitude),
    longitude: asNumber(row.longitude),
    createdAt: asIsoTimestamp(row.created_at),
  }
}

function mapAllocationRow(row: DbRow) {
  const rawOccupancy = asString(row.occupancy_type)
  const occupancyType: OccupancyType =
    rawOccupancy === 'twin' || rawOccupancy === 'suite' ? rawOccupancy : 'single'

  return {
    id: String(row.id ?? ''),
    projectId: String(row.project_id ?? ''),
    hotelId: asString(row.hotel_id),
    personName: asString(row.person_name) ?? '',
    roleTitle: asString(row.role_title),
    department: asString(row.department),
    hotelName: asString(row.hotel_name) ?? '',
    roomNumber: asString(row.room_number) ?? '',
    occupancyType,
    roomGroupId: asString(row.room_group_id),
    nightlyRate: asNumber(row.nightly_rate),
    linkedTripId: asString(row.linked_trip_id),
    checkedInAt: row.checked_in_at ? asIsoTimestamp(row.checked_in_at) : null,
    checkedOutAt: row.checked_out_at ? asIsoTimestamp(row.checked_out_at) : null,
    checkInDate: asDateOnly(row.check_in_date),
    checkOutDate: asDateOnly(row.check_out_date),
    bookingStatus: (asString(row.booking_status) ?? 'confirmed') as BookingStatus,
    notes: asString(row.notes),
    createdAt: asIsoTimestamp(row.created_at),
    updatedAt: asIsoTimestamp(row.updated_at),
  }
}

function mapReminderRow(row: DbRow) {
  return {
    id: String(row.id ?? ''),
    allocationId: String(row.allocation_id ?? ''),
    reminderType: (asString(row.reminder_type) ?? 'checkin') as 'checkin' | 'checkout',
    reminderTime: asIsoTimestamp(row.reminder_time),
    status: (asString(row.status) ?? 'pending') as 'pending' | 'sent',
    createdAt: asIsoTimestamp(row.created_at),
  }
}

function mapStayLogRow(row: DbRow) {
  return {
    id: String(row.id ?? ''),
    allocationId: String(row.allocation_id ?? ''),
    date: asDateOnly(row.date),
    status: asString(row.status) ?? 'present',
    remarks: asString(row.remarks),
    createdAt: asIsoTimestamp(row.created_at),
  }
}

async function getProjectMetadataStore(projectId: string): Promise<{ metadata: DbRow; store: AccommodationMetadataStore }> {
  const { data, error } = await adminClient
    .from('projects')
    .select('id, metadata')
    .eq('id', projectId)
    .maybeSingle()

  if (error) {
    throw error
  }

  if (!data) {
    throw new HttpError(404, 'Project not found.')
  }

  const metadata = asObject((data as DbRow).metadata)
  const accommodation = asObject(metadata.accommodation)

  return {
    metadata,
    store: {
      hotels: asObjectArray(accommodation.hotels),
      allocations: asObjectArray(accommodation.allocations),
      reminders: asObjectArray(accommodation.reminders),
      stayLogs: asObjectArray(accommodation.stayLogs),
    },
  }
}

async function saveProjectMetadataStore(projectId: string, metadata: DbRow, store: AccommodationMetadataStore) {
  const nextMetadata = {
    ...metadata,
    accommodation: {
      hotels: store.hotels,
      allocations: store.allocations,
      reminders: store.reminders,
      stayLogs: store.stayLogs,
    },
  }

  const { error } = await adminClient
    .from('projects')
    .update({ metadata: nextMetadata })
    .eq('id', projectId)

  if (error) {
    throw error
  }
}

function syncReminderRows(store: AccommodationMetadataStore, allocationId: string, checkInDate: string, checkOutDate: string) {
  store.reminders = store.reminders.filter(row => String(row.allocation_id ?? '') !== allocationId)
  store.reminders.push(
    {
      id: randomUUID(),
      allocation_id: allocationId,
      reminder_type: 'checkin',
      reminder_time: reminderTimeFor(checkInDate, 12),
      status: 'pending',
      created_at: new Date().toISOString(),
    },
    {
      id: randomUUID(),
      allocation_id: allocationId,
      reminder_type: 'checkout',
      reminder_time: reminderTimeFor(checkOutDate, 6),
      status: 'pending',
      created_at: new Date().toISOString(),
    },
  )
}

async function syncRemindersForAllocation(allocationId: string, checkInDate: string, checkOutDate: string) {
  const deletion = await adminClient.from('hotel_reminders').delete().eq('allocation_id', allocationId)
  if (deletion.error) {
    if (isMissingRelationError(deletion.error, 'hotel_reminders')) {
      throw deletion.error
    }
    throw deletion.error
  }

  const reminders = [
    { id: randomUUID(), allocation_id: allocationId, reminder_type: 'checkin', reminder_time: reminderTimeFor(checkInDate, 12), status: 'pending' },
    { id: randomUUID(), allocation_id: allocationId, reminder_type: 'checkout', reminder_time: reminderTimeFor(checkOutDate, 6), status: 'pending' },
  ]
  const insertion = await adminClient.from('hotel_reminders').insert(reminders)
  if (insertion.error) {
    throw insertion.error
  }
}

async function ensureNoConflicts(
  projectId: string,
  hotelName: string,
  roomNumber: string,
  checkInDate: string,
  checkOutDate: string,
  excludeId?: string,
  occupancyType: OccupancyType = 'single',
  roomGroupId?: string | null,
): Promise<string | null> {
  let query = adminClient
    .from('hotel_allocations')
    .select('id, person_name, booking_status, check_in_date, check_out_date, occupancy_type, room_group_id')
    .eq('project_id', projectId)
    .eq('hotel_name', hotelName)
    .eq('room_number', roomNumber)

  if (excludeId) query = query.neq('id', excludeId)

  let result = await query
  if (result.error && (isMissingColumnError(result.error, 'occupancy_type') || isMissingColumnError(result.error, 'room_group_id'))) {
    let fallbackQuery = adminClient
      .from('hotel_allocations')
      .select('id, person_name, booking_status, check_in_date, check_out_date')
      .eq('project_id', projectId)
      .eq('hotel_name', hotelName)
      .eq('room_number', roomNumber)
    if (excludeId) fallbackQuery = fallbackQuery.neq('id', excludeId)
    result = await fallbackQuery as unknown as typeof result
  }

  if (result.error) {
    throw result.error
  }

  const overlapping = ((result.data ?? []) as DbRow[]).filter(row => {
    const status = asString(row.booking_status)
    return activeBooking(status) && datesOverlap(checkInDate, checkOutDate, asDateOnly(row.check_in_date), asDateOnly(row.check_out_date))
  })

  if (overlapping.length === 0) {
    return roomGroupId ?? (occupancyType === 'twin' ? `${hotelName.toLowerCase()}::${roomNumber.toLowerCase()}` : null)
  }

  const allTwin = occupancyType === 'twin' && overlapping.every(row => (asString(row.occupancy_type) ?? 'single') === 'twin')
  if (allTwin && overlapping.length < 2) {
    return asString(overlapping[0]?.room_group_id) ?? roomGroupId ?? `${hotelName.toLowerCase()}::${roomNumber.toLowerCase()}`
  }

  const firstGuest = asString(overlapping[0]?.person_name) ?? 'another guest'
  if (allTwin && overlapping.length >= 2) {
    throw new HttpError(409, `Twin room ${roomNumber} at ${hotelName} already has 2 guests assigned for overlapping dates.`)
  }
  throw new HttpError(409, `Room ${roomNumber} at ${hotelName} is already allocated to ${firstGuest} for overlapping stay dates.`)
}

async function ensureNoFallbackConflicts(
  store: AccommodationMetadataStore,
  projectId: string,
  hotelName: string,
  roomNumber: string,
  checkInDate: string,
  checkOutDate: string,
  excludeId?: string,
  occupancyType: OccupancyType = 'single',
  roomGroupId?: string | null,
): Promise<string | null> {
  const overlapping = store.allocations.filter(row => {
    if (excludeId && String(row.id ?? '') === excludeId) return false
    if (String(row.project_id ?? '') !== projectId) return false
    if ((asString(row.hotel_name) ?? '').toLowerCase() !== hotelName.toLowerCase()) return false
    if ((asString(row.room_number) ?? '').toLowerCase() !== roomNumber.toLowerCase()) return false
    const status = asString(row.booking_status)
    if (!activeBooking(status)) return false
    return datesOverlap(checkInDate, checkOutDate, asDateOnly(row.check_in_date), asDateOnly(row.check_out_date))
  })

  if (overlapping.length === 0) {
    return roomGroupId ?? (occupancyType === 'twin' ? `${hotelName.toLowerCase()}::${roomNumber.toLowerCase()}` : null)
  }

  const allTwin = occupancyType === 'twin' && overlapping.every(row => (asString(row.occupancy_type) ?? 'single') === 'twin')
  if (allTwin && overlapping.length < 2) {
    return asString(overlapping[0]?.room_group_id) ?? roomGroupId ?? `${hotelName.toLowerCase()}::${roomNumber.toLowerCase()}`
  }

  const firstGuest = asString(overlapping[0]?.person_name) ?? 'another guest'
  throw new HttpError(409, `Room ${roomNumber} at ${hotelName} is already allocated to ${firstGuest} for overlapping stay dates.`)
}

export async function listHotels(projectId: string, includeArchived = false): Promise<HotelRecord[]> {
  let result = await adminClient
    .from('hotels')
    .select(HOTEL_EXTENDED_SELECT)
    .eq('project_id', projectId)
    .order('hotel_name', { ascending: true })

  if (result.error && isMissingColumnError(result.error)) {
    result = await adminClient
      .from('hotels')
      .select(HOTEL_BASE_SELECT)
      .eq('project_id', projectId)
      .order('hotel_name', { ascending: true }) as unknown as typeof result
  }

  const { data, error } = result

  if (error) {
    if (isMissingRelationError(error, 'hotels') || isMissingColumnError(error, 'project_id')) {
      const { store } = await getProjectMetadataStore(projectId)
      return store.hotels
        .map(mapHotelRow)
        .filter(row => (!row.projectId || row.projectId === projectId) && (includeArchived || !row.isArchived))
        .sort((left, right) => left.hotelName.localeCompare(right.hotelName))
    }
    throw error
  }

  const rows = ((data ?? []) as DbRow[]).map(mapHotelRow).filter(row => includeArchived || !row.isArchived)
  if (rows.length === 0) {
    const { store } = await getProjectMetadataStore(projectId)
    const fallbackHotels = store.hotels
      .map(mapHotelRow)
      .filter(row => (!row.projectId || row.projectId === projectId) && (includeArchived || !row.isArchived))
      .sort((left, right) => left.hotelName.localeCompare(right.hotelName))

    if (fallbackHotels.length > 0) {
      return fallbackHotels
    }
  }

  return rows
}

export async function queryHotels(query: AccommodationListQuery) {
  const hotels = await listHotels(query.projectId, Boolean(query.includeArchived))
  const search = (query.search ?? '').trim().toLowerCase()
  const filtered = search
    ? hotels.filter(h =>
        `${h.hotelName} ${h.city} ${h.address} ${h.contactPerson ?? ''} ${h.contactNumber ?? ''}`.toLowerCase().includes(search))
    : hotels

  const total = filtered.length
  const pageSize = query.pageSize ?? (total > 0 ? total : 25)
  const page = query.page ?? 1
  const start = (page - 1) * pageSize
  const items = query.page || query.pageSize ? filtered.slice(start, start + pageSize) : filtered

  return {
    items,
    total,
    page,
    pageSize,
    summary: {
      totalHotels: hotels.length,
      averageRate: hotels.length > 0
        ? Math.round(hotels.reduce((sum, h) => sum + (h.nightlyRate ?? 0), 0) / hotels.length)
        : 0,
    },
  }
}

export async function createHotel(input: HotelCreateInput) {
  const contactNumber = input.contactNumber ?? input.phone ?? null
  let insertion = await adminClient
    .from('hotels')
    .insert({
      project_id: input.projectId,
      hotel_name: input.hotelName,
      address: input.address ?? '',
      city: input.city ?? '',
      contact_person: input.contactPerson ?? null,
      contact_number: contactNumber,
      phone: input.phone ?? contactNumber,
      nightly_rate: input.nightlyRate ?? 0,
      is_archived: input.isArchived ?? false,
      latitude: input.latitude ?? null,
      longitude: input.longitude ?? null,
    })
    .select(HOTEL_EXTENDED_SELECT)
    .single()

  if (insertion.error && isMissingColumnError(insertion.error)) {
    insertion = await adminClient
      .from('hotels')
      .insert({
        project_id: input.projectId,
        hotel_name: input.hotelName,
        address: input.address ?? '',
        city: input.city ?? '',
        contact_person: input.contactPerson ?? null,
        contact_number: contactNumber,
        latitude: input.latitude ?? null,
        longitude: input.longitude ?? null,
      })
      .select(HOTEL_BASE_SELECT)
      .single() as unknown as typeof insertion
  }

  if (insertion.error) {
    if (!isMissingRelationError(insertion.error, 'hotels') && !isMissingColumnError(insertion.error, 'project_id')) {
      throw insertion.error
    }

    const { metadata, store } = await getProjectMetadataStore(input.projectId)
    const hotelRow: DbRow = {
      id: randomUUID(),
      project_id: input.projectId,
      hotel_name: input.hotelName,
      address: input.address ?? '',
      city: input.city ?? '',
      contact_person: input.contactPerson ?? null,
      contact_number: contactNumber,
      phone: input.phone ?? contactNumber,
      nightly_rate: input.nightlyRate ?? 0,
      is_archived: input.isArchived ?? false,
      latitude: input.latitude ?? null,
      longitude: input.longitude ?? null,
      created_at: new Date().toISOString(),
    }
    store.hotels.push(hotelRow)
    await saveProjectMetadataStore(input.projectId, metadata, store)
    return mapHotelRow(hotelRow)
  }

  return mapHotelRow(insertion.data as DbRow)
}

export async function updateHotel(id: string, input: HotelUpdateInput) {
  const contactNumber = input.contactNumber ?? input.phone
  let updateQuery = await adminClient
    .from('hotels')
    .update({
      project_id: input.projectId,
      hotel_name: input.hotelName,
      address: input.address,
      city: input.city,
      contact_person: input.contactPerson,
      contact_number: contactNumber,
      phone: input.phone ?? contactNumber,
      nightly_rate: input.nightlyRate,
      is_archived: input.isArchived,
      latitude: input.latitude,
      longitude: input.longitude,
    })
    .eq('project_id', input.projectId)
    .eq('id', id)
    .select(HOTEL_EXTENDED_SELECT)
    .maybeSingle()

  if (updateQuery.error && isMissingColumnError(updateQuery.error)) {
    updateQuery = await adminClient
      .from('hotels')
      .update({
        project_id: input.projectId,
        hotel_name: input.hotelName,
        address: input.address,
        city: input.city,
        contact_person: input.contactPerson,
        contact_number: contactNumber,
        latitude: input.latitude,
        longitude: input.longitude,
      })
      .eq('project_id', input.projectId)
      .eq('id', id)
      .select(HOTEL_BASE_SELECT)
      .maybeSingle() as unknown as typeof updateQuery
  }

  if (updateQuery.error) {
    if (!isMissingRelationError(updateQuery.error, 'hotels') && !isMissingColumnError(updateQuery.error, 'project_id')) {
      throw updateQuery.error
    }

    const { metadata, store } = await getProjectMetadataStore(input.projectId)
    const hotelIndex = store.hotels.findIndex(row => String(row.id ?? '') === id && (!asString(row.project_id) || String(row.project_id ?? '') === input.projectId))
    if (hotelIndex < 0) {
      throw new HttpError(404, 'Hotel not found.')
    }

    const current = store.hotels[hotelIndex]
    store.hotels[hotelIndex] = {
      ...current,
      project_id: input.projectId,
      hotel_name: input.hotelName ?? current.hotel_name,
      address: input.address ?? current.address,
      city: input.city ?? current.city,
      contact_person: input.contactPerson ?? current.contact_person ?? null,
      contact_number: contactNumber ?? current.contact_number ?? null,
      phone: input.phone ?? contactNumber ?? current.phone ?? null,
      nightly_rate: input.nightlyRate ?? current.nightly_rate ?? 0,
      is_archived: input.isArchived ?? current.is_archived ?? false,
      latitude: input.latitude ?? current.latitude ?? null,
      longitude: input.longitude ?? current.longitude ?? null,
    }
    await saveProjectMetadataStore(input.projectId, metadata, store)
    return mapHotelRow(store.hotels[hotelIndex])
  }

  if (!updateQuery.data) throw new HttpError(404, 'Hotel not found.')
  return mapHotelRow(updateQuery.data as DbRow)
}

export async function listAllocations(projectId: string): Promise<AllocationRecord[]> {
  let result = await adminClient
    .from('hotel_allocations')
    .select(ALLOCATION_EXTENDED_SELECT)
    .eq('project_id', projectId)
    .order('check_in_date', { ascending: true })

  if (result.error && isMissingColumnError(result.error)) {
    result = await adminClient
      .from('hotel_allocations')
      .select(ALLOCATION_BASE_SELECT)
      .eq('project_id', projectId)
      .order('check_in_date', { ascending: true }) as unknown as typeof result
  }

  const { data, error } = result

  if (error) {
    if (isMissingRelationError(error, 'hotel_allocations')) {
      const { store } = await getProjectMetadataStore(projectId)
      return store.allocations
        .filter(row => String(row.project_id ?? '') === projectId)
        .map(mapAllocationRow)
        .sort((left, right) => left.checkInDate.localeCompare(right.checkInDate))
    }
    throw error
  }

  return ((data ?? []) as DbRow[]).map(mapAllocationRow)
}

export async function queryAllocations(query: AccommodationListQuery) {
  const allocations = await listAllocations(query.projectId)
  const search = (query.search ?? '').trim().toLowerCase()
  const statusFilter = (query.status ?? '').trim().toLowerCase()

  const filtered = allocations.filter(item => {
    if (statusFilter && statusFilter !== 'all' && item.bookingStatus !== statusFilter) {
      return false
    }
    if (search) {
      const haystack = `${item.personName} ${item.hotelName} ${item.roomNumber} ${item.department ?? ''} ${item.roleTitle ?? ''}`.toLowerCase()
      return haystack.includes(search)
    }
    return true
  })

  const total = filtered.length
  const pageSize = query.pageSize ?? (total > 0 ? total : 25)
  const page = query.page ?? 1
  const start = (page - 1) * pageSize
  const items = query.page || query.pageSize ? filtered.slice(start, start + pageSize) : filtered

  return {
    items,
    total,
    page,
    pageSize,
    summary: {
      totalBookings: allocations.length,
      confirmedCount: allocations.filter(a => a.bookingStatus === 'confirmed').length,
      checkedInCount: allocations.filter(a => a.bookingStatus === 'checked_in').length,
      checkedOutCount: allocations.filter(a => a.bookingStatus === 'checked_out').length,
    },
  }
}

async function resolveDirectoryHotel(input: AllocationCreateInput) {
  const hotels = await listHotels(input.projectId, true)
  const targetName = (input.inlineHotel?.hotelName ?? input.hotelName).trim()
  const byId = input.hotelId ? hotels.find(h => h.id === input.hotelId) : undefined
  const byName = hotels.find(h => h.hotelName.toLowerCase() === targetName.toLowerCase())
  const matched = byId ?? byName

  if (matched) {
    return {
      hotelId: matched.id,
      hotelName: matched.hotelName,
      nightlyRate: input.nightlyRate ?? matched.nightlyRate ?? 0,
    }
  }

  if (input.inlineHotel) {
    const created = await createHotel({
      projectId: input.projectId,
      hotelName: input.inlineHotel.hotelName,
      address: input.inlineHotel.address ?? '',
      city: input.inlineHotel.city ?? '',
      contactPerson: input.inlineHotel.contactPerson,
      contactNumber: input.inlineHotel.contactNumber ?? input.inlineHotel.phone,
      phone: input.inlineHotel.phone ?? input.inlineHotel.contactNumber,
      nightlyRate: input.inlineHotel.nightlyRate ?? input.nightlyRate ?? 0,
      isArchived: false,
    })
    return {
      hotelId: created.id,
      hotelName: created.hotelName,
      nightlyRate: input.nightlyRate ?? created.nightlyRate ?? 0,
    }
  }

  return {
    hotelId: input.hotelId ?? null,
    hotelName: input.hotelName,
    nightlyRate: input.nightlyRate ?? null,
  }
}

export async function createAllocation(input: AllocationCreateInput) {
  const checkInDate = asDateOnly(input.checkInDate)
  const checkOutDate = asDateOnly(input.checkOutDate)
  if (checkOutDate < checkInDate) throw new HttpError(400, 'Check-out date cannot be earlier than check-in date.')

  const resolvedHotel = await resolveDirectoryHotel(input)
  const occupancyType: OccupancyType = input.occupancyType ?? 'single'

  try {
    const resolvedRoomGroupId = await ensureNoConflicts(
      input.projectId,
      resolvedHotel.hotelName,
      input.roomNumber,
      checkInDate,
      checkOutDate,
      undefined,
      occupancyType,
      input.roomGroupId,
    )

    const existingQuery = await adminClient
      .from('hotel_allocations')
      .select('id, booking_status')
      .eq('project_id', input.projectId)
      .eq('person_name', input.personName)

    if (existingQuery.error) throw existingQuery.error
    if (((existingQuery.data ?? []) as DbRow[]).some(row => activeBooking(asString(row.booking_status)))) {
      throw new HttpError(409, `${input.personName} already has an active hotel allocation.`)
    }

    let insertion = await adminClient
      .from('hotel_allocations')
      .insert({
        project_id: input.projectId,
        hotel_id: resolvedHotel.hotelId,
        person_name: input.personName,
        role_title: input.roleTitle ?? null,
        department: input.department ?? null,
        hotel_name: resolvedHotel.hotelName,
        room_number: input.roomNumber,
        occupancy_type: occupancyType,
        room_group_id: resolvedRoomGroupId,
        nightly_rate: resolvedHotel.nightlyRate,
        linked_trip_id: input.linkedTripId ?? null,
        checked_in_at: input.bookingStatus === 'checked_in' ? new Date().toISOString() : null,
        checked_out_at: input.bookingStatus === 'checked_out' ? new Date().toISOString() : null,
        check_in_date: checkInDate,
        check_out_date: checkOutDate,
        booking_status: input.bookingStatus,
        notes: input.notes ?? null,
      })
      .select(ALLOCATION_EXTENDED_SELECT)
      .single()

    if (insertion.error && isMissingColumnError(insertion.error)) {
      insertion = await adminClient
        .from('hotel_allocations')
        .insert({
          project_id: input.projectId,
          person_name: input.personName,
          role_title: input.roleTitle ?? null,
          department: input.department ?? null,
          hotel_name: resolvedHotel.hotelName,
          room_number: input.roomNumber,
          check_in_date: checkInDate,
          check_out_date: checkOutDate,
          booking_status: input.bookingStatus,
          notes: input.notes ?? null,
        })
        .select(ALLOCATION_BASE_SELECT)
        .single() as unknown as typeof insertion
    }

    if (insertion.error) throw insertion.error
    const allocation = mapAllocationRow(insertion.data as DbRow)
    await syncRemindersForAllocation(allocation.id, allocation.checkInDate, allocation.checkOutDate)
    return allocation
  } catch (error) {
    if (!isMissingRelationError(error, 'hotel_allocations') && !isMissingRelationError(error, 'hotel_reminders')) {
      throw error
    }

    const { metadata, store } = await getProjectMetadataStore(input.projectId)
    const resolvedRoomGroupId = await ensureNoFallbackConflicts(
      store,
      input.projectId,
      resolvedHotel.hotelName,
      input.roomNumber,
      checkInDate,
      checkOutDate,
      undefined,
      occupancyType,
      input.roomGroupId,
    )
    if (store.allocations.some(row => String(row.project_id ?? '') === input.projectId && (asString(row.person_name) ?? '') === input.personName && activeBooking(asString(row.booking_status)))) {
      throw new HttpError(409, `${input.personName} already has an active hotel allocation.`)
    }

    const now = new Date().toISOString()
    const allocationRow: DbRow = {
      id: randomUUID(),
      project_id: input.projectId,
      hotel_id: resolvedHotel.hotelId,
      person_name: input.personName,
      role_title: input.roleTitle ?? null,
      department: input.department ?? null,
      hotel_name: resolvedHotel.hotelName,
      room_number: input.roomNumber,
      occupancy_type: occupancyType,
      room_group_id: resolvedRoomGroupId,
      nightly_rate: resolvedHotel.nightlyRate,
      linked_trip_id: input.linkedTripId ?? null,
      checked_in_at: input.bookingStatus === 'checked_in' ? now : null,
      checked_out_at: input.bookingStatus === 'checked_out' ? now : null,
      check_in_date: checkInDate,
      check_out_date: checkOutDate,
      booking_status: input.bookingStatus,
      notes: input.notes ?? null,
      created_at: now,
      updated_at: now,
    }
    store.allocations.push(allocationRow)
    syncReminderRows(store, String(allocationRow.id), checkInDate, checkOutDate)
    await saveProjectMetadataStore(input.projectId, metadata, store)
    return mapAllocationRow(allocationRow)
  }
}

export async function updateAllocation(id: string, input: AllocationUpdateInput) {
  let currentQuery = await adminClient
    .from('hotel_allocations')
    .select(ALLOCATION_EXTENDED_SELECT)
    .eq('project_id', input.projectId)
    .eq('id', id)
    .maybeSingle()

  if (currentQuery.error && isMissingColumnError(currentQuery.error)) {
    currentQuery = await adminClient
      .from('hotel_allocations')
      .select(ALLOCATION_BASE_SELECT)
      .eq('project_id', input.projectId)
      .eq('id', id)
      .maybeSingle() as unknown as typeof currentQuery
  }

  if (!currentQuery.error) {
    if (!currentQuery.data) throw new HttpError(404, 'Allocation not found.')

    const current = mapAllocationRow(currentQuery.data as DbRow)
    const hotels = await listHotels(input.projectId, true)
    const nextHotelName = input.hotelName ?? current.hotelName
    const matchedHotel = input.hotelId
      ? hotels.find(h => h.id === input.hotelId)
      : hotels.find(h => h.hotelName.toLowerCase() === nextHotelName.toLowerCase())

    const next = {
      hotelId: input.hotelId !== undefined ? input.hotelId : (matchedHotel?.id ?? current.hotelId),
      personName: input.personName ?? current.personName,
      roleTitle: input.roleTitle ?? current.roleTitle,
      department: input.department ?? current.department,
      hotelName: matchedHotel?.hotelName ?? nextHotelName,
      roomNumber: input.roomNumber ?? current.roomNumber,
      occupancyType: input.occupancyType ?? current.occupancyType,
      roomGroupId: input.roomGroupId !== undefined ? input.roomGroupId : current.roomGroupId,
      nightlyRate: input.nightlyRate !== undefined ? input.nightlyRate : (current.nightlyRate ?? matchedHotel?.nightlyRate ?? null),
      linkedTripId: input.linkedTripId !== undefined ? input.linkedTripId : current.linkedTripId,
      checkInDate: input.checkInDate ? asDateOnly(input.checkInDate) : current.checkInDate,
      checkOutDate: input.checkOutDate ? asDateOnly(input.checkOutDate) : current.checkOutDate,
      bookingStatus: input.bookingStatus ?? current.bookingStatus,
      notes: input.notes ?? current.notes,
      checkedInAt: input.bookingStatus === 'checked_in' && !current.checkedInAt ? new Date().toISOString() : current.checkedInAt,
      checkedOutAt: input.bookingStatus === 'checked_out' && !current.checkedOutAt ? new Date().toISOString() : current.checkedOutAt,
    }

    if (next.checkOutDate < next.checkInDate) throw new HttpError(400, 'Check-out date cannot be earlier than check-in date.')
    if (activeBooking(next.bookingStatus)) {
      next.roomGroupId = await ensureNoConflicts(
        input.projectId,
        next.hotelName,
        next.roomNumber,
        next.checkInDate,
        next.checkOutDate,
        id,
        next.occupancyType,
        next.roomGroupId,
      )
    }

    let updated = await adminClient
      .from('hotel_allocations')
      .update({
        hotel_id: next.hotelId,
        person_name: next.personName,
        role_title: next.roleTitle ?? null,
        department: next.department ?? null,
        hotel_name: next.hotelName,
        room_number: next.roomNumber,
        occupancy_type: next.occupancyType,
        room_group_id: next.roomGroupId,
        nightly_rate: next.nightlyRate,
        linked_trip_id: next.linkedTripId,
        checked_in_at: next.checkedInAt,
        checked_out_at: next.checkedOutAt,
        check_in_date: next.checkInDate,
        check_out_date: next.checkOutDate,
        booking_status: next.bookingStatus,
        notes: next.notes ?? null,
        updated_at: new Date().toISOString(),
      })
      .eq('project_id', input.projectId)
      .eq('id', id)
      .select(ALLOCATION_EXTENDED_SELECT)
      .single()

    if (updated.error && isMissingColumnError(updated.error)) {
      updated = await adminClient
        .from('hotel_allocations')
        .update({
          person_name: next.personName,
          role_title: next.roleTitle ?? null,
          department: next.department ?? null,
          hotel_name: next.hotelName,
          room_number: next.roomNumber,
          check_in_date: next.checkInDate,
          check_out_date: next.checkOutDate,
          booking_status: next.bookingStatus,
          notes: next.notes ?? null,
          updated_at: new Date().toISOString(),
        })
        .eq('project_id', input.projectId)
        .eq('id', id)
        .select(ALLOCATION_BASE_SELECT)
        .single() as unknown as typeof updated
    }

    if (!updated.error) {
      const allocation = mapAllocationRow(updated.data as DbRow)
      try {
        await syncRemindersForAllocation(allocation.id, allocation.checkInDate, allocation.checkOutDate)
        if (next.bookingStatus === 'checked_in' || next.bookingStatus === 'checked_out') {
          await adminClient
            .from('hotel_reminders')
            .update({ status: 'sent' })
            .eq('allocation_id', allocation.id)
            .eq('reminder_type', next.bookingStatus === 'checked_in' ? 'checkin' : 'checkout')
        }
      } catch (syncError) {
        if (!isMissingRelationError(syncError, 'hotel_reminders')) {
          throw syncError
        }
      }

      const stayStatus = next.bookingStatus === 'checked_out'
        ? 'checked_out'
        : next.checkOutDate > current.checkOutDate
          ? 'extended'
          : 'present'
      const stayLogInsert = await adminClient.from('stay_logs').insert({
        allocation_id: allocation.id,
        date: new Date().toISOString().slice(0, 10),
        status: stayStatus,
        remarks: next.notes ?? null,
      })

      if (stayLogInsert.error && !isMissingRelationError(stayLogInsert.error, 'stay_logs')) {
        throw stayLogInsert.error
      }

      return allocation
    }

    if (!isMissingRelationError(updated.error, 'hotel_allocations')) {
      throw updated.error
    }
  } else if (!isMissingRelationError(currentQuery.error, 'hotel_allocations')) {
    throw currentQuery.error
  }

  const { metadata, store } = await getProjectMetadataStore(input.projectId)
  const currentIndex = store.allocations.findIndex(row => String(row.project_id ?? '') === input.projectId && String(row.id ?? '') === id)
  if (currentIndex < 0) {
    throw new HttpError(404, 'Allocation not found.')
  }

  const currentRow = store.allocations[currentIndex]
  const current = mapAllocationRow(currentRow)
  const next = {
    hotelId: input.hotelId !== undefined ? input.hotelId : current.hotelId,
    personName: input.personName ?? current.personName,
    roleTitle: input.roleTitle ?? current.roleTitle,
    department: input.department ?? current.department,
    hotelName: input.hotelName ?? current.hotelName,
    roomNumber: input.roomNumber ?? current.roomNumber,
    occupancyType: input.occupancyType ?? current.occupancyType,
    roomGroupId: input.roomGroupId !== undefined ? input.roomGroupId : current.roomGroupId,
    nightlyRate: input.nightlyRate !== undefined ? input.nightlyRate : current.nightlyRate,
    linkedTripId: input.linkedTripId !== undefined ? input.linkedTripId : current.linkedTripId,
    checkInDate: input.checkInDate ? asDateOnly(input.checkInDate) : current.checkInDate,
    checkOutDate: input.checkOutDate ? asDateOnly(input.checkOutDate) : current.checkOutDate,
    bookingStatus: input.bookingStatus ?? current.bookingStatus,
    notes: input.notes ?? current.notes,
    checkedInAt: input.bookingStatus === 'checked_in' && !current.checkedInAt ? new Date().toISOString() : current.checkedInAt,
    checkedOutAt: input.bookingStatus === 'checked_out' && !current.checkedOutAt ? new Date().toISOString() : current.checkedOutAt,
  }

  if (next.checkOutDate < next.checkInDate) throw new HttpError(400, 'Check-out date cannot be earlier than check-in date.')
  if (activeBooking(next.bookingStatus)) {
    next.roomGroupId = await ensureNoFallbackConflicts(
      store,
      input.projectId,
      next.hotelName,
      next.roomNumber,
      next.checkInDate,
      next.checkOutDate,
      id,
      next.occupancyType,
      next.roomGroupId,
    )
  }

  const nextRow: DbRow = {
    ...currentRow,
    hotel_id: next.hotelId,
    person_name: next.personName,
    role_title: next.roleTitle ?? null,
    department: next.department ?? null,
    hotel_name: next.hotelName,
    room_number: next.roomNumber,
    occupancy_type: next.occupancyType,
    room_group_id: next.roomGroupId,
    nightly_rate: next.nightlyRate,
    linked_trip_id: next.linkedTripId,
    checked_in_at: next.checkedInAt,
    checked_out_at: next.checkedOutAt,
    check_in_date: next.checkInDate,
    check_out_date: next.checkOutDate,
    booking_status: next.bookingStatus,
    notes: next.notes ?? null,
    updated_at: new Date().toISOString(),
  }
  store.allocations[currentIndex] = nextRow
  syncReminderRows(store, id, next.checkInDate, next.checkOutDate)
  store.stayLogs.push({
    id: randomUUID(),
    allocation_id: id,
    date: new Date().toISOString().slice(0, 10),
    status: next.bookingStatus === 'checked_out' ? 'checked_out' : 'present',
    remarks: next.notes ?? null,
    created_at: new Date().toISOString(),
  })
  await saveProjectMetadataStore(input.projectId, metadata, store)
  return mapAllocationRow(nextRow)
}

export async function updateAllocationStatus(id: string, input: AllocationStatusUpdateInput) {
  const allocations = await listAllocations(input.projectId)
  const current = allocations.find(a => a.id === id)
  if (!current) {
    throw new HttpError(404, 'Allocation not found.')
  }

  const allowedTransitions: Record<BookingStatus, BookingStatus[]> = {
    confirmed: ['confirmed', 'checked_in', 'checked_out', 'cancelled'],
    checked_in: ['checked_in', 'checked_out', 'cancelled'],
    checked_out: ['checked_out'],
    cancelled: ['confirmed', 'cancelled'],
  }

  if (!allowedTransitions[current.bookingStatus]?.includes(input.bookingStatus)) {
    throw new HttpError(409, `Cannot transition stay from ${current.bookingStatus} to ${input.bookingStatus}.`)
  }

  return updateAllocation(id, {
    projectId: input.projectId,
    bookingStatus: input.bookingStatus,
    notes: input.remarks ?? current.notes ?? undefined,
  })
}

export async function dispatchVehicleForAllocation(
  allocationId: string,
  input: AllocationDispatchVehicleInput,
  actorUserId: string,
) {
  const [allocations, hotels] = await Promise.all([
    listAllocations(input.projectId),
    listHotels(input.projectId, true),
  ])
  const allocation = allocations.find(item => item.id === allocationId)
  if (!allocation) {
    throw new HttpError(404, 'Allocation not found.')
  }

  const { data: vehicle, error: vehicleError } = await adminClient
    .from('vehicles')
    .select('id, project_id, name, registration_number, status, assigned_driver_user_id')
    .eq('project_id', input.projectId)
    .eq('id', input.vehicleId)
    .maybeSingle()

  if (vehicleError) {
    throw vehicleError
  }
  if (!vehicle) {
    throw new HttpError(404, 'Selected vehicle not found in this project.')
  }

  const hotel = hotels.find(
    h => (allocation.hotelId && h.id === allocation.hotelId) || h.hotelName.toLowerCase() === allocation.hotelName.toLowerCase(),
  )
  const originLabel = input.origin ?? hotel?.address ?? allocation.hotelName
  const destinationLabel = input.destination ?? (await getProjectLocations(input.projectId))
  const startLocation = {
    address: originLabel,
    ...(hotel?.latitude != null && hotel?.longitude != null
      ? { latitude: hotel.latitude, longitude: hotel.longitude }
      : {}),
  }

  const { data: createdTrip, error: tripError } = await adminClient
    .from('trips')
    .insert({
      project_id: input.projectId,
      vehicle_id: input.vehicleId,
      driver_user_id: vehicle.assigned_driver_user_id ? String(vehicle.assigned_driver_user_id) : actorUserId,
      origin: originLabel,
      destination: destinationLabel,
      start_time: new Date().toISOString(),
      start_location: startLocation,
      purpose: `Crew pickup · ${allocation.personName}`,
      call_sheet_reference: input.pickupTime ?? null,
      status: 'planned',
      metadata: {
        source: 'accommodation_dispatch',
        allocationId: allocation.id,
        person_name: allocation.personName,
        hotelName: allocation.hotelName,
        pickupTime: input.pickupTime ?? null,
        notes: input.notes ?? null,
      },
      created_by: actorUserId,
    })
    .select('id, vehicle_id, origin, destination, start_time, status')
    .single()

  if (tripError) {
    throw tripError
  }

  const linkedTripId = String(createdTrip.id)
  const updatedAllocation = await updateAllocation(allocation.id, {
    projectId: input.projectId,
    linkedTripId,
  })

  return {
    allocation: updatedAllocation,
    trip: createdTrip,
    vehicle: {
      id: String(vehicle.id),
      name: String(vehicle.name ?? ''),
      registrationNumber: asString(vehicle.registration_number),
    },
  }
}

export async function deleteAllocation(projectId: string, id: string) {
  const deletion = await adminClient.from('hotel_allocations').delete().eq('project_id', projectId).eq('id', id)
  if (deletion.error) {
    if (!isMissingRelationError(deletion.error, 'hotel_allocations')) {
      throw deletion.error
    }

    const { metadata, store } = await getProjectMetadataStore(projectId)
    store.allocations = store.allocations.filter(row => !(String(row.project_id ?? '') === projectId && String(row.id ?? '') === id))
    store.reminders = store.reminders.filter(row => String(row.allocation_id ?? '') !== id)
    store.stayLogs = store.stayLogs.filter(row => String(row.allocation_id ?? '') !== id)
    await saveProjectMetadataStore(projectId, metadata, store)
    return { ok: true }
  }
  return { ok: true }
}

export async function listReminders(projectId: string): Promise<ReminderRecord[]> {
  const { data, error } = await adminClient
    .from('hotel_reminders')
    .select('id, allocation_id, reminder_type, reminder_time, status, created_at, hotel_allocations!inner(project_id)')
    .eq('hotel_allocations.project_id', projectId)
    .order('reminder_time', { ascending: true })

  if (error) {
    if (isMissingRelationError(error, 'hotel_reminders') || isMissingRelationError(error, 'hotel_allocations')) {
      const { store } = await getProjectMetadataStore(projectId)
      return store.reminders
        .map(mapReminderRow)
        .sort((left, right) => left.reminderTime.localeCompare(right.reminderTime))
    }
    throw error
  }

  return ((data ?? []) as DbRow[]).map(mapReminderRow)
}

export async function listStayLogs(projectId: string): Promise<StayLogRecord[]> {
  const { data, error } = await adminClient
    .from('stay_logs')
    .select('id, allocation_id, date, status, remarks, created_at, hotel_allocations!inner(project_id)')
    .eq('hotel_allocations.project_id', projectId)
    .order('date', { ascending: false })

  if (error) {
    if (isMissingRelationError(error, 'stay_logs') || isMissingRelationError(error, 'hotel_allocations')) {
      const { store } = await getProjectMetadataStore(projectId)
      return store.stayLogs
        .map(mapStayLogRow)
        .sort((left, right) => right.date.localeCompare(left.date))
    }
    throw error
  }

  return ((data ?? []) as DbRow[]).map(mapStayLogRow)
}

async function getProjectLocations(projectId: string) {
  const { data, error } = await adminClient
    .from('project_locations')
    .select('name, created_at')
    .eq('project_id', projectId)
    .order('created_at', { ascending: false })
    .limit(1)

  if (error && !isMissingRelationError(error, 'project_locations')) throw error
  const row = ((data ?? []) as DbRow[])[0]
  return asString(row?.name) ?? 'Shoot location'
}

async function getUpcomingCallTimes(projectId: string) {
  const { data, error } = await adminClient
    .from('call_sheets')
    .select('actor_name, call_time, shoot_date, location')
    .eq('project_id', projectId)
    .gte('shoot_date', new Date().toISOString().slice(0, 10))
    .order('shoot_date', { ascending: true })
    .order('call_time', { ascending: true })

  if (error && !isMissingRelationError(error, 'call_sheets')) throw error
  return (data ?? []) as DbRow[]
}

async function getAssignedVehicles(projectId: string) {
  const { data, error } = await adminClient
    .from('trips')
    .select('metadata, created_at, vehicle:vehicles!trips_vehicle_id_fkey(name, registration_number)')
    .eq('project_id', projectId)
    .order('created_at', { ascending: false })
    .limit(50)

  if (error && !isMissingRelationError(error, 'trips')) throw error
  return (data ?? []) as DbRow[]
}

export async function getTravelSync(projectId: string) {
  const [allocations, hotels, callSheets, vehicles, shootLocation] = await Promise.all([
    listAllocations(projectId),
    listHotels(projectId),
    getUpcomingCallTimes(projectId),
    getAssignedVehicles(projectId),
    getProjectLocations(projectId),
  ])

  return allocations
    .filter(allocation => activeBooking(allocation.bookingStatus))
    .map(allocation => {
      const hotel = hotels.find(item => item.hotelName.toLowerCase() === allocation.hotelName.toLowerCase())
      const callSheet = callSheets.find(row => (asString(row.actor_name) ?? '').toLowerCase() === allocation.personName.toLowerCase())
      const vehicleRecord = vehicles.find(row => {
        const metadata = row.metadata as DbRow | null
        return (asString(metadata?.person_name) ?? '').toLowerCase() === allocation.personName.toLowerCase()
      })
      const vehicle = vehicleRecord?.vehicle as DbRow | undefined

      return {
        allocation_id: allocation.id,
        linked_trip_id: allocation.linkedTripId,
        person_name: allocation.personName,
        hotel_name: allocation.hotelName,
        pickup_location: hotel?.address || allocation.hotelName,
        drop_location: asString(callSheet?.location) ?? shootLocation,
        call_time: asString(callSheet?.call_time) ?? null,
        assigned_vehicle: asString(vehicle?.name) ?? asString(vehicle?.registration_number) ?? null,
      }
    })
}

export async function listAccommodationAlerts(projectId: string) {
  const [allocations, hotels, reminders, travelSync, stayLogs] = await Promise.all([
    listAllocations(projectId),
    listHotels(projectId, true),
    listReminders(projectId),
    getTravelSync(projectId),
    listStayLogs(projectId),
  ])

  const deduped = new Map<string, AccommodationAlertRecord>()
  const pushAlert = (
    dedupKey: string,
    alertType: string,
    allocationId: string | null,
    type: AlertType,
    message: string,
    timestamp: string,
  ) => {
    if (deduped.has(dedupKey)) return
    deduped.set(dedupKey, {
      id: dedupKey,
      dedupKey,
      alertType,
      allocationId,
      type,
      message,
      timestamp,
    })
  }

  const now = new Date()
  const nowIso = now.toISOString()
  const todayKey = nowIso.slice(0, 10)
  const hotelNames = new Set(hotels.map(item => item.hotelName.toLowerCase()))
  const hotelIds = new Set(hotels.map(item => item.id))
  const allocationById = new Map(allocations.map(item => [item.id, item]))
  const overdueAllocationIds = new Set<string>()

  for (const allocation of allocations) {
    const linkedInDirectory =
      (allocation.hotelId ? hotelIds.has(allocation.hotelId) : false)
      || hotelNames.has(allocation.hotelName.toLowerCase())

    if (!linkedInDirectory && activeBooking(allocation.bookingStatus)) {
      pushAlert(
        `missing_hotel:${allocation.id}`,
        'missing_hotel',
        allocation.id,
        'warning',
        `${allocation.personName} is allocated to ${allocation.hotelName}, which is not linked in the hotel directory.`,
        allocation.updatedAt,
      )
    }

    if (!allocation.roomNumber.trim() && activeBooking(allocation.bookingStatus)) {
      pushAlert(
        `missing_room:${allocation.id}`,
        'missing_room',
        allocation.id,
        'critical',
        `${allocation.personName} is missing a room assignment.`,
        allocation.updatedAt,
      )
    }

    if (activeBooking(allocation.bookingStatus)) {
      const checkout = new Date(`${allocation.checkOutDate}T12:00:00.000Z`)
      const diffHours = (checkout.getTime() - now.getTime()) / 36e5
      if (diffHours <= 24 && diffHours >= 0) {
        pushAlert(
          `checkout_soon:${allocation.id}:${todayKey}`,
          'checkout_soon',
          allocation.id,
          'warning',
          `${allocation.personName} is due to check out within 24 hours (${allocation.hotelName} · Room ${allocation.roomNumber}).`,
          allocation.updatedAt,
        )
      }
      if (diffHours < 0) {
        overdueAllocationIds.add(allocation.id)
        pushAlert(
          `checkout_overdue:${allocation.id}:${todayKey}`,
          'checkout_overdue',
          allocation.id,
          'critical',
          `${allocation.personName} is overdue for checkout at ${allocation.hotelName} (Room ${allocation.roomNumber}).`,
          allocation.updatedAt,
        )
      }
    }
  }

  for (const reminder of reminders) {
    const alloc = allocationById.get(reminder.allocationId)
    if (!alloc || !activeBooking(alloc.bookingStatus)) continue
    if (overdueAllocationIds.has(alloc.id)) continue
    if (reminder.reminderType === 'checkout' && reminder.status === 'pending' && new Date(reminder.reminderTime).getTime() < now.getTime()) {
      pushAlert(
        `checkout_overdue:${alloc.id}:${todayKey}`,
        'checkout_overdue',
        alloc.id,
        'warning',
        `Checkout confirmation pending for ${alloc.personName} at ${alloc.hotelName}.`,
        reminder.reminderTime,
      )
    }
  }

  const logsByAllocation = new Map<string, StayLogRecord[]>()
  for (const log of stayLogs) {
    const bucket = logsByAllocation.get(log.allocationId) ?? []
    bucket.push(log)
    logsByAllocation.set(log.allocationId, bucket)
  }

  for (const allocation of allocations) {
    if (!activeBooking(allocation.bookingStatus)) continue
    const logs = logsByAllocation.get(allocation.id) ?? []
    if (logs.some(log => log.status === 'extended')) {
      pushAlert(
        `extended_stay:${allocation.id}:${logs[0]?.date ?? todayKey}`,
        'extended_stay',
        allocation.id,
        'warning',
        `${allocation.personName} has an extended stay at ${allocation.hotelName}.`,
        logs[0]?.createdAt ?? allocation.updatedAt,
      )
    }
  }

  const activeAllocations = allocations.filter(item => activeBooking(item.bookingStatus))
  for (const allocation of activeAllocations) {
    const conflicts = activeAllocations.filter(other => other.id !== allocation.id
      && other.hotelName.toLowerCase() === allocation.hotelName.toLowerCase()
      && other.roomNumber.toLowerCase() === allocation.roomNumber.toLowerCase()
      && datesOverlap(allocation.checkInDate, allocation.checkOutDate, other.checkInDate, other.checkOutDate))

    const sharedTwinValid =
      allocation.occupancyType === 'twin'
      && conflicts.length === 1
      && conflicts[0]?.occupancyType === 'twin'

    if (conflicts.length > 0 && !sharedTwinValid) {
      const roomKey = `conflict:${allocation.hotelName.toLowerCase()}:${allocation.roomNumber.toLowerCase()}`
      pushAlert(
        roomKey,
        'room_conflict',
        allocation.id,
        'critical',
        `Room ${allocation.roomNumber} at ${allocation.hotelName} has an overbooking conflict.`,
        allocation.updatedAt,
      )
    }
  }

  for (const travel of travelSync) {
    if (!travel.pickup_location || !travel.drop_location) {
      pushAlert(
        `transport_mismatch:${travel.allocation_id}:${todayKey}`,
        'transport_mismatch',
        travel.allocation_id,
        'warning',
        `Pickup or shoot drop location is missing for ${travel.person_name}.`,
        nowIso,
      )
    }
  }

  const finalAlerts = Array.from(deduped.values())
    .sort((left, right) => right.timestamp.localeCompare(left.timestamp))
    .slice(0, 25)

  // Best-effort persistent dedup write when migration 032 is applied.
  if (finalAlerts.length > 0) {
    void adminClient
      .from('accommodation_alerts')
      .upsert(
        finalAlerts.map(item => ({
          project_id: projectId,
          allocation_id: item.allocationId,
          alert_type: item.alertType,
          alert_date: todayKey,
          severity: item.type,
          title: item.alertType.replace(/_/g, ' '),
          message: item.message,
          status: 'open',
        })),
        { onConflict: 'project_id,allocation_id,alert_type,alert_date', ignoreDuplicates: true },
      )
      .then(() => undefined, () => undefined)
  }

  return finalAlerts
}
