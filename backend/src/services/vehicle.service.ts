import { adminClient } from '../config/supabaseClient'
import type { VehicleCreateInput, VehicleListQuery, VehicleUpdateInput } from '../models/transport.schemas'
import type { AssignableDriverRecord, PaginatedResult, VehicleRecord } from '../models/transport.types'
import type { TransportAccessRole } from '../utils/role'
import { HttpError } from '../utils/httpError'
import { rangeFromPagination, toPaginatedResult } from '../utils/pagination'

function normalizeRoleValue(value: unknown) {
  return typeof value === 'string'
    ? value.trim().toUpperCase().replace(/[\s-]+/g, '_')
    : ''
}

const STALE_GPS_MS = 10 * 60 * 1000

function computeGpsStatus(
  row: Record<string, unknown>,
  lat: number | null,
  lng: number | null,
  hasActiveTrip: boolean,
): VehicleRecord['gpsStatus'] {
  const rawStatus = row.gps_status ? String(row.gps_status) : ''
  if (rawStatus === 'denied') return 'denied'
  if (lat == null || lng == null || (lat === 0 && lng === 0)) return 'offline'

  const lastPingAt = row.last_ping_at ? new Date(String(row.last_ping_at)).getTime() : NaN
  if (Number.isFinite(lastPingAt) && Date.now() - lastPingAt > STALE_GPS_MS) {
    return 'stale'
  }

  if (hasActiveTrip || rawStatus === 'live') return 'live'
  return 'static'
}

function toFiniteCoord(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value.trim()) {
    const parsed = Number(value)
    if (Number.isFinite(parsed)) return parsed
  }
  return null
}

function toVehicleRecord(row: Record<string, unknown>, activeTripVehicleIds?: Set<string>): VehicleRecord {
  const driver = row.assigned_driver as Record<string, unknown> | null
  const metadata = (row.metadata as Record<string, unknown> | null) ?? {}
  const presenceMeta = (metadata.driverPresence as Record<string, unknown> | undefined) ?? undefined
  const rawLat = toFiniteCoord(row.last_known_lat ?? presenceMeta?.latitude)
  const rawLng = toFiniteCoord(row.last_known_lng ?? presenceMeta?.longitude)
  const hasValidCoord = rawLat != null && rawLng != null && !(rawLat === 0 && rawLng === 0)
  const id = String(row.id)
  const hasActiveTrip = activeTripVehicleIds ? activeTripVehicleIds.has(id) : String(row.status) === 'active'
  const lastPingAt = row.last_ping_at
    ? String(row.last_ping_at)
    : typeof presenceMeta?.pingAt === 'string'
      ? presenceMeta.pingAt
      : null

  const normalizedRow = lastPingAt ? { ...row, last_ping_at: lastPingAt } : row

  return {
    id,
    projectId: String(row.project_id),
    name: String(row.name),
    vehicleType: String(row.vehicle_type),
    status: String(row.status) as VehicleRecord['status'],
    registrationNumber: row.registration_number ? String(row.registration_number) : null,
    capacity: typeof row.capacity === 'number' ? row.capacity : row.capacity ? Number(row.capacity) : null,
    assignedDriverUserId: row.assigned_driver_user_id ? String(row.assigned_driver_user_id) : null,
    assignedDriverName: driver?.full_name ? String(driver.full_name) : null,
    gpsDeviceId: row.gps_device_id ? String(row.gps_device_id) : null,
    baseLocation: row.base_location ? String(row.base_location) : null,
    lastKnownLat: hasValidCoord ? rawLat : null,
    lastKnownLng: hasValidCoord ? rawLng : null,
    lastHeading: toFiniteCoord(row.last_heading ?? presenceMeta?.heading),
    lastSpeedKmh: toFiniteCoord(row.last_speed_kmh ?? presenceMeta?.speedKph),
    lastPingAt,
    gpsStatus: computeGpsStatus(normalizedRow, hasValidCoord ? rawLat : null, hasValidCoord ? rawLng : null, hasActiveTrip),
    lastOdometer: Math.max(0, Math.round(Number(row.last_odometer ?? metadata.lastOdometer ?? 0) || 0)),
    notes: row.notes ? String(row.notes) : null,
    metadata,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  }
}

/** Ids are checked against the project: a valid id of someone outside it must not get a vehicle or a trip. */
export async function ensureProjectMember(projectId: string, userId: string) {
  const { data, error } = await adminClient
    .from('project_members')
    .select('user_id')
    .eq('project_id', projectId)
    .eq('user_id', userId)
    .eq('status', 'active')
    .limit(1)

  if (error) {
    throw error
  }

  if (!data?.length) {
    throw new HttpError(400, 'That driver is not a member of this project.')
  }
}

function vehicleSaveError(error: { code?: string }, registrationNumber?: string | null) {
  return error.code === '23505' && registrationNumber
    ? new HttpError(409, `Another vehicle in this project already has the registration number ${registrationNumber}.`)
    : error
}

async function ensureVehicleExists(id: string, projectId: string) {
  const { data, error } = await adminClient
    .from('vehicles')
    .select('id, assigned_driver_user_id')
    .eq('id', id)
    .eq('project_id', projectId)
    .maybeSingle()

  if (error) {
    throw error
  }

  if (!data) {
    throw new HttpError(404, 'Vehicle not found for the selected project.')
  }

  return data as Record<string, unknown>
}

export async function listVehicles(query: VehicleListQuery): Promise<PaginatedResult<VehicleRecord>> {
  return listVehiclesForActor(query, null, new Set<TransportAccessRole>(['LINE_PRODUCER']))
}

export async function listVehiclesForActor(
  query: VehicleListQuery,
  actorUserId: string | null,
  roles: Set<TransportAccessRole>,
): Promise<PaginatedResult<VehicleRecord>> {
  const { from, to } = rangeFromPagination(query)
  const isDriverOnly =
    roles.has('DRIVER') && actorUserId && !roles.has('TRANSPORT_CAPTAIN') && !roles.has('LINE_PRODUCER')

  let summaryQuery = adminClient
    .from('vehicles')
    .select('id, status, last_known_lat, last_known_lng, last_ping_at, gps_status, metadata')
    .eq('project_id', query.projectId)

  let activeTripsQuery = adminClient
    .from('trips')
    .select('vehicle_id')
    .eq('project_id', query.projectId)
    .eq('status', 'active')

  let request = adminClient
    .from('vehicles')
    .select('*, assigned_driver:users!vehicles_assigned_driver_user_id_fkey(full_name)', { count: 'exact' })
    .eq('project_id', query.projectId)
    .order('created_at', { ascending: false })

  if (query.status) {
    request = request.eq('status', query.status)
  }

  if (query.vehicleType) {
    request = request.ilike('vehicle_type', query.vehicleType)
  }

  if (query.search) {
    const escaped = query.search.replace(/[%_,()]/g, '')
    if (escaped) {
      request = request.or(
        `name.ilike.%${escaped}%,registration_number.ilike.%${escaped}%,vehicle_type.ilike.%${escaped}%,base_location.ilike.%${escaped}%`,
      )
    }
  }

  if (isDriverOnly) {
    request = request.eq('assigned_driver_user_id', actorUserId)
    summaryQuery = summaryQuery.eq('assigned_driver_user_id', actorUserId)
    activeTripsQuery = activeTripsQuery.eq('driver_user_id', actorUserId)
  }

  request = request.range(from, to)

  const [{ data, error, count }, summaryRes, activeTripsRes] = await Promise.all([
    request,
    summaryQuery,
    activeTripsQuery,
  ])

  if (error) {
    throw error
  }

  const activeTripVehicleIds = new Set(
    ((activeTripsRes.data ?? []) as Array<Record<string, unknown>>).map(r => String(r.vehicle_id)),
  )

  const summaryRows = (summaryRes.error ? (data ?? []) : (summaryRes.data ?? [])) as Array<Record<string, unknown>>
  let inTransit = 0
  let maintenance = 0
  let gpsLive = 0
  let gpsStatic = 0
  let gpsStale = 0
  let gpsOffline = 0
  for (const row of summaryRows) {
    const id = String(row.id)
    const status = String(row.status)
    const onTrip = activeTripVehicleIds.has(id) || status === 'active'
    if (status === 'maintenance') {
      maintenance += 1
    } else if (onTrip) {
      inTransit += 1
    }
    const lat = toFiniteCoord(row.last_known_lat)
    const lng = toFiniteCoord(row.last_known_lng)
    const g = computeGpsStatus(row, lat, lng, onTrip)
    if (g === 'live') gpsLive += 1
    else if (g === 'static') gpsStatic += 1
    else if (g === 'stale') gpsStale += 1
    else gpsOffline += 1
  }
  const totalVehicles = summaryRows.length
  const idle = Math.max(0, totalVehicles - inTransit - maintenance)

  const records = (data ?? []).map(item => toVehicleRecord(item as Record<string, unknown>, activeTripVehicleIds))
  return {
    ...toPaginatedResult(records, count ?? records.length, query),
    summary: {
      total: totalVehicles,
      inTransit,
      idle,
      maintenance,
      gpsLive,
      gpsStatic,
      gpsStale,
      gpsOffline,
    },
  }
}

export async function listAssignableDrivers(projectId: string): Promise<AssignableDriverRecord[]> {
  const { data, error } = await adminClient
    .from('project_members')
    .select('user_id, department, access_role, role, user:users!project_members_user_id_fkey(full_name)')
    .eq('project_id', projectId)
    .eq('status', 'active')
    .order('approved_at', { ascending: false })

  if (error) {
    throw error
  }

  const seen = new Set<string>()
  const drivers: AssignableDriverRecord[] = []

  for (const row of (data ?? []) as Array<Record<string, unknown>>) {
    const userId = String(row.user_id ?? '')
    const memberRole = normalizeRoleValue(row.role)
    const accessRole = normalizeRoleValue(row.access_role)
    if (!userId || seen.has(userId)) {
      continue
    }

    const user = row.user as Record<string, unknown> | null
    const isDriver = memberRole === 'DRIVER'
    if (!isDriver) {
      continue
    }

    seen.add(userId)
    drivers.push({
      userId,
      fullName: user?.full_name ? String(user.full_name) : 'Driver',
      department: row.department ? String(row.department) : null,
      role: memberRole || accessRole || null,
    })
  }

  return drivers
}

export async function createVehicle(input: VehicleCreateInput): Promise<VehicleRecord> {
  if (input.assignedDriverUserId) await ensureProjectMember(input.projectId, input.assignedDriverUserId)

  const payload: Record<string, unknown> = {
    project_id: input.projectId,
    name: input.name,
    vehicle_type: input.vehicleType,
    registration_number: input.registrationNumber || null,
    status: input.status,
    capacity: input.capacity ?? null,
    assigned_driver_user_id: input.assignedDriverUserId ?? null,
    gps_device_id: input.gpsDeviceId ?? null,
    base_location: input.baseLocation ?? null,
    notes: input.notes ?? null,
    metadata: { lastOdometer: input.lastOdometer ?? 0 },
  }
  if (input.lastOdometer !== undefined) {
    payload.last_odometer = input.lastOdometer
  }

  let { data, error } = await adminClient
    .from('vehicles')
    .insert(payload)
    .select('*, assigned_driver:users!vehicles_assigned_driver_user_id_fkey(full_name)')
    .single()

  if (error && String(error.message ?? '').toLowerCase().includes('last_odometer')) {
    delete payload.last_odometer
    const retry = await adminClient
      .from('vehicles')
      .insert(payload)
      .select('*, assigned_driver:users!vehicles_assigned_driver_user_id_fkey(full_name)')
      .single()
    data = retry.data
    error = retry.error
  }

  if (error) {
    throw vehicleSaveError(error, input.registrationNumber)
  }

  return toVehicleRecord(data as Record<string, unknown>)
}

export async function updateVehicle(vehicleId: string, input: VehicleUpdateInput): Promise<VehicleRecord> {
  const existing = await ensureVehicleExists(vehicleId, input.projectId)
  // Only a new driver is checked, so a vehicle whose driver has left can still be edited.
  if (input.assignedDriverUserId && input.assignedDriverUserId !== existing.assigned_driver_user_id) {
    await ensureProjectMember(input.projectId, input.assignedDriverUserId)
  }

  const updatePayload: Record<string, unknown> = {}
  if (input.name !== undefined) updatePayload.name = input.name
  if (input.vehicleType !== undefined) updatePayload.vehicle_type = input.vehicleType
  if (input.registrationNumber !== undefined) updatePayload.registration_number = input.registrationNumber || null
  if (input.status !== undefined) updatePayload.status = input.status
  if (input.capacity !== undefined) updatePayload.capacity = input.capacity
  if (input.assignedDriverUserId !== undefined) updatePayload.assigned_driver_user_id = input.assignedDriverUserId
  if (input.gpsDeviceId !== undefined) updatePayload.gps_device_id = input.gpsDeviceId || null
  if (input.baseLocation !== undefined) updatePayload.base_location = input.baseLocation || null
  if (input.notes !== undefined) updatePayload.notes = input.notes || null
  if (input.lastOdometer !== undefined) updatePayload.last_odometer = input.lastOdometer

  let { data, error } = await adminClient
    .from('vehicles')
    .update(updatePayload)
    .eq('id', vehicleId)
    .eq('project_id', input.projectId)
    .select('*, assigned_driver:users!vehicles_assigned_driver_user_id_fkey(full_name)')
    .single()

  if (error && String(error.message ?? '').toLowerCase().includes('last_odometer')) {
    delete updatePayload.last_odometer
    const retry = await adminClient
      .from('vehicles')
      .update(updatePayload)
      .eq('id', vehicleId)
      .eq('project_id', input.projectId)
      .select('*, assigned_driver:users!vehicles_assigned_driver_user_id_fkey(full_name)')
      .single()
    data = retry.data
    error = retry.error
  }

  if (error) {
    throw vehicleSaveError(error, input.registrationNumber)
  }

  return toVehicleRecord(data as Record<string, unknown>)
}
