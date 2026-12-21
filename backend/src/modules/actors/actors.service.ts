import { randomUUID } from 'node:crypto'
import { adminClient } from '../../config/supabaseClient'
import { invalidateProjectScenesCache } from '../screenplay/screenplay.service'
import { ensurePrivateBucket, signedFileUrls, type FileUrls } from '../../utils/fileStorage'
import { HttpError } from '../../utils/httpError'
import type {
  ActorLookCreateInput,
  ActorLookQueryInput,
  ActorPaymentCreateInput,
  ActorPaymentUpdateInput,
  CallSheetCreateInput,
  CallSheetUpdateInput,
  JuniorArtistCreateInput,
  JuniorArtistQueryInput,
} from './actors.schemas'

const ACTOR_LOOKS_BUCKET = 'actor-looks'
const FALLBACK_JUNIOR_ENTITY = 'actors_junior_log'
const FALLBACK_CALL_SHEET_ENTITY = 'actors_call_sheet'
const FALLBACK_PAYMENT_ENTITY = 'actors_payment'
const FALLBACK_LOOK_ENTITY = 'actors_look'

type DbRow = Record<string, unknown>
type ActorAlertType = 'warning' | 'critical'
type CallSheetType = 'standard' | 'one_and_half' | 'double' | 'custom'
type CallSheetAssignment = {
  assignmentType: 'actor' | 'crew'
  actorName?: string | null
  characterName?: string | null
  crewMemberId?: string | null
  crewName?: string | null
  department?: string | null
  designation?: string | null
}


function errorMessage(error: unknown) {
  if (error instanceof Error) {
    return error.message.toLowerCase()
  }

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
    || (
      (
        (message.includes('relation') && message.includes('does not exist'))
        || (message.includes('could not find') && message.includes('schema cache'))
        || message.includes('not found in the schema cache')
      )
      && (!relationName || message.includes(relationName.toLowerCase()))
    )
}

function isMissingColumnError(error: unknown) {
  const message = errorMessage(error)
  return errorCode(error) === '42703'
    || errorCode(error) === 'PGRST204'
    || message.includes('column')
}

function throwActorsModuleNotReady(error: unknown) {
  throw new HttpError(
    503,
    'Actor & Juniors database setup is incomplete. Apply the latest database migration and try again.',
    {
      code: errorCode(error),
      message: errorMessage(error) || 'Unknown database error.',
    },
  )
}

function fallbackRecordId() {
  return randomUUID()
}

function asString(value: unknown) {
  return typeof value === 'string' && value.trim().length > 0 ? value : null
}

function asObject(value: unknown): DbRow {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as DbRow
    : {}
}

function asNumber(value: unknown, fallback = 0) {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value
  }

  if (typeof value === 'string' && value.trim()) {
    const parsed = Number(value)
    if (Number.isFinite(parsed)) {
      return parsed
    }
  }

  return fallback
}

function asIsoTimestamp(value: unknown) {
  const stringValue = asString(value)
  if (!stringValue) {
    return new Date().toISOString()
  }

  const parsed = new Date(stringValue)
  if (Number.isNaN(parsed.getTime())) {
    return new Date().toISOString()
  }

  return parsed.toISOString()
}

function asDateOnly(value: unknown) {
  const stringValue = asString(value)
  if (!stringValue) {
    return new Date().toISOString().slice(0, 10)
  }

  if (/^\d{4}-\d{2}-\d{2}$/.test(stringValue)) {
    return stringValue
  }

  const parsed = new Date(stringValue)
  if (Number.isNaN(parsed.getTime())) {
    return new Date().toISOString().slice(0, 10)
  }

  return parsed.toISOString().slice(0, 10)
}

function asTime(value: unknown) {
  const stringValue = asString(value)
  if (!stringValue) {
    return null
  }

  const match = stringValue.match(/^(\d{2}:\d{2})(?::\d{2})?$/)
  return match ? match[1] : stringValue.slice(0, 5)
}

function normalizeTimeForDb(time: string) {
  return /^\d{2}:\d{2}$/.test(time) ? `${time}:00` : time
}

function normalizeTimeForApi(time: string) {
  return time.slice(0, 5)
}

function minutesFromTime(time: string) {
  const [hours, minutes] = normalizeTimeForApi(time).split(':').map(Number)
  return (hours * 60) + minutes
}

function durationMinutes(timeIn: string, timeOut: string) {
  const start = minutesFromTime(timeIn)
  const end = minutesFromTime(timeOut)
  const delta = end - start
  return delta > 0 ? delta : delta + (24 * 60)
}

const CALL_SHEET_PRESETS: Record<Exclude<CallSheetType, 'custom'>, Array<[string, string]>> = {
  standard: [
    ['09:00', '18:00'],
    ['14:00', '22:00'],
    ['18:00', '02:00'],
  ],
  one_and_half: [
    ['09:00', '21:00'],
    ['14:00', '02:00'],
  ],
  double: [
    ['09:00', '02:00'],
    ['14:00', '06:00'],
  ],
}

function validateCallSheetTiming(callType: CallSheetType, timeIn: string, timeOut: string) {
  const normalizedTimeIn = normalizeTimeForApi(timeIn)
  const normalizedTimeOut = normalizeTimeForApi(timeOut)

  if (normalizedTimeIn === normalizedTimeOut || durationMinutes(normalizedTimeIn, normalizedTimeOut) <= 0) {
    throw new HttpError(400, 'Invalid time range.')
  }

  if (callType !== 'custom') {
    const isPreset = CALL_SHEET_PRESETS[callType].some(([presetIn, presetOut]) => {
      return presetIn === normalizedTimeIn && presetOut === normalizedTimeOut
    })

    if (!isPreset) {
      throw new HttpError(400, 'Selected call sheet timing does not match the call sheet type.')
    }
  }
}

function safeFileName(name: string) {
  return name.replace(/[^a-zA-Z0-9._-]+/g, '-')
}

function todayDateOnly() {
  return new Date().toISOString().slice(0, 10)
}

function roundMoney(value: number) {
  return Number(value.toFixed(2))
}

function ensureActorLooksBucket() {
  return ensurePrivateBucket(ACTOR_LOOKS_BUCKET, {
    fileSizeLimit: 10 * 1024 * 1024,
    allowedMimeTypes: ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'],
  })
}

function extractActorLookStoragePath(imageUrl: string | null) {
  if (!imageUrl) {
    return null
  }

  if (!/^https?:\/\//i.test(imageUrl)) {
    return imageUrl
  }

  const match = imageUrl.match(new RegExp(`/storage/v1/object/public/${ACTOR_LOOKS_BUCKET}/(.+)$`, 'i'))
  return match?.[1] ? decodeURIComponent(match[1]) : null
}

function normalizeActorKey(value: string | null) {
  return value?.trim().toLowerCase() ?? ''
}

function normalizeAssignment(input: CallSheetAssignment): CallSheetAssignment {
  if (input.assignmentType === 'actor') {
    return {
      assignmentType: 'actor',
      actorName: input.actorName?.trim() || null,
      characterName: input.characterName?.trim() || null,
    }
  }

  return {
    assignmentType: 'crew',
    crewMemberId: input.crewMemberId ?? null,
    crewName: input.crewName?.trim() || null,
    department: input.department?.trim() || null,
    designation: input.designation?.trim() || null,
  }
}

function buildCallSheetAssignments(input: {
  assignmentType?: 'actor' | 'crew'
  assignments?: CallSheetAssignment[]
  actors?: Array<{ actorName: string; characterName?: string }>
  crew?: Array<{ crewMemberId?: string; crewName: string; department: string; designation: string }>
  actorName?: string
  characterName?: string
}) {
  const assignments: CallSheetAssignment[] = []

  for (const assignment of input.assignments ?? []) {
    assignments.push(normalizeAssignment(assignment))
  }

  for (const actor of input.actors ?? []) {
    assignments.push(normalizeAssignment({
      assignmentType: 'actor',
      actorName: actor.actorName,
      characterName: actor.characterName,
    }))
  }

  for (const crewMember of input.crew ?? []) {
    assignments.push(normalizeAssignment({
      assignmentType: 'crew',
      crewMemberId: crewMember.crewMemberId,
      crewName: crewMember.crewName,
      department: crewMember.department,
      designation: crewMember.designation,
    }))
  }

  if (input.actorName?.trim()) {
    assignments.push(normalizeAssignment({
      assignmentType: 'actor',
      actorName: input.actorName,
      characterName: input.characterName,
    }))
  }

  const validAssignments = assignments.filter(assignment => {
    if (assignment.assignmentType === 'actor') {
      return Boolean(assignment.actorName)
    }

    return Boolean(assignment.crewName && assignment.department && assignment.designation)
  })

  if (validAssignments.length === 0) {
    throw new HttpError(400, 'Missing assignee.')
  }

  if (input.assignmentType === 'actor' && !validAssignments.some(assignment => assignment.assignmentType === 'actor')) {
    throw new HttpError(400, 'Missing actor assignment.')
  }

  if (input.assignmentType === 'crew' && !validAssignments.some(assignment => assignment.assignmentType === 'crew')) {
    throw new HttpError(400, 'Missing crew assignment.')
  }

  return validAssignments
}

async function getProjectTimeline(projectId: string) {
  const { data, error } = await adminClient
    .from('projects')
    .select('id, start_date, end_date')
    .eq('id', projectId)
    .maybeSingle()

  if (error) {
    throw error
  }

  if (!data) {
    throw new HttpError(404, 'Project not found.')
  }

  return data as DbRow
}

function validateShootDateWithinProject(shootDate: string, project: DbRow) {
  const startDate = asString(project.start_date)
  const endDate = asString(project.end_date)

  if ((startDate && shootDate < startDate) || (endDate && shootDate > endDate)) {
    throw new HttpError(400, 'Call sheet date must be within project timeline.')
  }
}

async function resolveProjectLocation(projectId: string, locationId?: string | null, locationName?: string | null) {
  if (!locationId && !locationName?.trim()) {
    throw new HttpError(400, 'Missing location.')
  }

  let query = adminClient
    .from('locations')
    .select('id, name')
    .eq('project_id', projectId)

  if (locationId) {
    query = query.eq('id', locationId)
  } else {
    query = query.ilike('name', locationName!.trim())
  }

  const { data, error } = await query.limit(1).maybeSingle()

  if (error) {
    if (isMissingRelationError(error, 'locations')) {
      throwActorsModuleNotReady(error)
    }

    throw error
  }

  if (!data) {
    throw new HttpError(400, 'Location must belong to the selected project.')
  }

  return data as DbRow
}

async function validateCrewAssignments(projectId: string, assignments: CallSheetAssignment[]) {
  const crewIds = Array.from(new Set(
    assignments
      .filter(assignment => assignment.assignmentType === 'crew' && assignment.crewMemberId)
      .map(assignment => assignment.crewMemberId!),
  ))

  if (crewIds.length === 0) {
    return
  }

  const { data, error } = await adminClient
    .from('crew_members')
    .select('id')
    .eq('project_id', projectId)
    .in('id', crewIds)

  if (error) {
    if (isMissingRelationError(error, 'crew_members')) {
      throwActorsModuleNotReady(error)
    }

    throw error
  }

  const validCrewIds = new Set(((data ?? []) as DbRow[]).map(row => String(row.id)))
  if (crewIds.some(id => !validCrewIds.has(id))) {
    throw new HttpError(400, 'Crew assignment must belong to the selected project.')
  }
}

function mapAssignmentRow(row: DbRow): CallSheetAssignment & { id: string } {
  const assignmentType: 'actor' | 'crew' = asString(row.assignment_type) === 'crew' ? 'crew' : 'actor'
  return {
    id: String(row.id ?? ''),
    assignmentType,
    actorName: asString(row.actor_name),
    characterName: asString(row.character_name),
    crewMemberId: asString(row.crew_member_id),
    crewName: asString(row.crew_name),
    department: asString(row.department),
    designation: asString(row.designation),
  }
}

function mapCallSheetRowWithAssignments(row: DbRow, assignments: Array<CallSheetAssignment & { id: string }>) {
  const firstActor = assignments.find(assignment => assignment.assignmentType === 'actor')
  return {
    ...mapCallSheetRow(row),
    assignments,
    actorName: firstActor?.actorName ?? asString(row.actor_name) ?? '',
    characterName: firstActor?.characterName ?? asString(row.character_name),
  }
}

function mapJuniorArtistRow(row: DbRow) {
  return {
    id: String(row.id ?? ''),
    projectId: String(row.project_id ?? ''),
    shootDate: asDateOnly(row.shoot_date),
    agentName: asString(row.agent_name) ?? '',
    numberOfArtists: Math.max(0, Math.round(asNumber(row.number_of_artists))),
    ratePerArtist: roundMoney(asNumber(row.rate_per_artist)),
    totalCost: roundMoney(asNumber(row.total_cost)),
    createdById: asString(row.created_by),
    createdAt: asIsoTimestamp(row.created_at),
  }
}

function mapJuniorArtistFallbackRow(row: DbRow) {
  const payload = asObject(row.new_data)
  return {
    id: asString(payload.id) ?? asString(row.entity_id) ?? String(row.id ?? ''),
    projectId: asString(payload.projectId) ?? asString(row.project_id) ?? '',
    shootDate: asDateOnly(payload.shootDate),
    agentName: asString(payload.agentName) ?? '',
    numberOfArtists: Math.max(0, Math.round(asNumber(payload.numberOfArtists))),
    ratePerArtist: roundMoney(asNumber(payload.ratePerArtist)),
    totalCost: roundMoney(asNumber(payload.totalCost)),
    createdById: asString(payload.createdById) ?? asString(row.user_id),
    createdAt: asIsoTimestamp(row.created_at),
  }
}

function mapCallSheetRow(row: DbRow) {
  return {
    id: String(row.id ?? ''),
    projectId: String(row.project_id ?? ''),
    shootDate: asDateOnly(row.shoot_date),
    location: asString(row.location) ?? '',
    locationId: asString(row.location_id),
    callType: (asString(row.call_type) ?? 'custom') as CallSheetType,
    timeIn: asTime(row.time_in) ?? asTime(row.call_time) ?? '',
    timeOut: asTime(row.time_out) ?? asTime(row.call_time) ?? '',
    callTime: asTime(row.call_time) ?? asTime(row.time_in) ?? '',
    actorName: asString(row.actor_name) ?? '',
    characterName: asString(row.character_name),
    sceneId: asString(row.scene_id),
    sceneLabel: asString(row.scene_label),
    notes: asString(row.notes),
    assignments: [] as Array<CallSheetAssignment & { id: string }>,
    createdAt: asIsoTimestamp(row.created_at),
  }
}

function mapCallSheetFallbackRow(row: DbRow) {
  const payload = asObject(row.new_data)
  return {
    id: asString(payload.id) ?? asString(row.entity_id) ?? String(row.id ?? ''),
    projectId: asString(payload.projectId) ?? asString(row.project_id) ?? '',
    shootDate: asDateOnly(payload.shootDate),
    location: asString(payload.location) ?? '',
    locationId: asString(payload.locationId),
    callType: (asString(payload.callType) ?? 'custom') as CallSheetType,
    timeIn: asTime(payload.timeIn) ?? asTime(payload.callTime) ?? '',
    timeOut: asTime(payload.timeOut) ?? asTime(payload.callTime) ?? '',
    callTime: asTime(payload.callTime) ?? asTime(payload.timeIn) ?? '',
    actorName: asString(payload.actorName) ?? '',
    characterName: asString(payload.characterName),
    sceneId: asString(payload.sceneId),
    sceneLabel: asString(payload.sceneLabel),
    notes: asString(payload.notes),
    assignments: Array.isArray(payload.assignments)
      ? (payload.assignments as DbRow[]).map((assignment, index) => ({
        id: asString(assignment.id) ?? `${asString(row.entity_id) ?? String(row.id ?? '')}-${index}`,
        assignmentType: (asString(assignment.assignmentType) === 'crew' ? 'crew' : 'actor') as 'actor' | 'crew',
        actorName: asString(assignment.actorName),
        characterName: asString(assignment.characterName),
        crewMemberId: asString(assignment.crewMemberId),
        crewName: asString(assignment.crewName),
        department: asString(assignment.department),
        designation: asString(assignment.designation),
      }))
      : [] as Array<CallSheetAssignment & { id: string }>,
    createdAt: asIsoTimestamp(row.created_at),
  }
}

function mapActorPaymentRow(row: DbRow) {
  const paymentType = asString(row.payment_type)?.toLowerCase() === 'remuneration' ? 'remuneration' : 'batta'
  const status = asString(row.status)?.toLowerCase() === 'paid' ? 'paid' : 'pending'

  return {
    id: String(row.id ?? ''),
    projectId: String(row.project_id ?? ''),
    actorName: asString(row.actor_name) ?? '',
    paymentType,
    amount: roundMoney(asNumber(row.amount)),
    paymentDate: asDateOnly(row.payment_date),
    status,
    createdAt: asIsoTimestamp(row.created_at),
  }
}

function mapActorPaymentFallbackRow(row: DbRow) {
  const payload = asObject(row.new_data)
  const paymentType = asString(payload.paymentType)?.toLowerCase() === 'remuneration' ? 'remuneration' : 'batta'
  const status = asString(payload.status)?.toLowerCase() === 'paid' ? 'paid' : 'pending'

  return {
    id: asString(payload.id) ?? asString(row.entity_id) ?? String(row.id ?? ''),
    projectId: asString(payload.projectId) ?? asString(row.project_id) ?? '',
    actorName: asString(payload.actorName) ?? '',
    paymentType,
    amount: roundMoney(asNumber(payload.amount)),
    paymentDate: asDateOnly(payload.paymentDate),
    status,
    createdAt: asIsoTimestamp(row.created_at),
  }
}

/** Look images are private; one signing call covers a whole list. */
async function actorLookUrls(images: Array<string | null>) {
  return signedFileUrls(images.map(extractActorLookStoragePath), ACTOR_LOOKS_BUCKET)
}

function lookRowImage(row: DbRow) {
  return asString(row.image_url) ?? asString(asObject(row.metadata).imageUrl)
}

function lookFallbackImage(row: DbRow) {
  return asString(asObject(row.new_data).imageUrl)
}

function mapActorLookRow(row: DbRow, urls: FileUrls) {
  const metadata = asObject(row.metadata)
  const imageUrl = lookRowImage(row)

  return {
    id: String(row.id ?? ''),
    projectId: String(row.project_id ?? ''),
    actorName: asString(row.actor_name) ?? '',
    characterName: asString(row.character_name),
    sceneId: asString(row.scene_id) ?? asString(metadata.sceneId),
    sceneLabel: asString(row.scene_label) ?? asString(metadata.sceneLabel),
    imageUrl: urls.get(extractActorLookStoragePath(imageUrl) ?? '') ?? null,
    notes: asString(row.notes),
    createdAt: asIsoTimestamp(row.created_at),
  }
}

function mapActorLookFallbackRow(row: DbRow, urls: FileUrls) {
  const payload = asObject(row.new_data)
  return {
    id: asString(payload.id) ?? asString(row.entity_id) ?? String(row.id ?? ''),
    projectId: asString(payload.projectId) ?? asString(row.project_id) ?? '',
    actorName: asString(payload.actorName) ?? '',
    characterName: asString(payload.characterName),
    sceneId: asString(payload.sceneId),
    sceneLabel: asString(payload.sceneLabel),
    imageUrl: urls.get(extractActorLookStoragePath(asString(payload.imageUrl)) ?? '') ?? null,
    notes: asString(payload.notes),
    createdAt: asIsoTimestamp(row.created_at),
  }
}

async function insertActorsFallbackRecord(params: {
  projectId: string
  userId?: string | null
  entity: string
  entityLabel?: string | null
  payload: DbRow
}) {
  const id = fallbackRecordId()
  const { data, error } = await adminClient
    .from('activity_logs')
    .insert({
      project_id: params.projectId,
      user_id: params.userId ?? null,
      action: 'tracked',
      entity: params.entity,
      entity_id: id,
      entity_label: params.entityLabel ?? null,
      new_data: {
        id,
        ...params.payload,
      },
      context: {
        module: 'actors',
        fallbackStore: true,
      },
    })
    .select('id, project_id, user_id, entity, entity_id, entity_label, new_data, context, created_at')
    .single()

  if (error) {
    throw error
  }

  return data as DbRow
}

async function listActorsFallbackRecords(projectId: string, entity: string) {
  const { data, error } = await adminClient
    .from('activity_logs')
    .select('id, project_id, user_id, entity, entity_id, entity_label, new_data, context, created_at')
    .eq('project_id', projectId)
    .eq('entity', entity)
    .order('created_at', { ascending: false })

  if (error) {
    throw error
  }

  return (data ?? []) as DbRow[]
}

async function getActorsFallbackRecord(projectId: string, entity: string, id: string) {
  const { data, error } = await adminClient
    .from('activity_logs')
    .select('id, project_id, user_id, entity, entity_id, entity_label, new_data, context, created_at')
    .eq('project_id', projectId)
    .eq('entity', entity)
    .eq('entity_id', id)
    .maybeSingle()

  if (error) {
    throw error
  }

  return data as DbRow | null
}

async function updateActorsFallbackRecord(params: {
  projectId: string
  entity: string
  id: string
  payload: DbRow
  entityLabel?: string | null
}) {
  const existing = await getActorsFallbackRecord(params.projectId, params.entity, params.id)
  if (!existing) {
    throw new HttpError(404, 'Actor record not found.')
  }

  const currentPayload = asObject(existing.new_data)
  const { data, error } = await adminClient
    .from('activity_logs')
    .update({
      entity_label: params.entityLabel ?? asString(existing.entity_label),
      new_data: {
        ...currentPayload,
        ...params.payload,
        id: params.id,
      },
    })
    .eq('project_id', params.projectId)
    .eq('entity', params.entity)
    .eq('entity_id', params.id)
    .select('id, project_id, user_id, entity, entity_id, entity_label, new_data, context, created_at')
    .maybeSingle()

  if (error) {
    throw error
  }

  if (!data) {
    throw new HttpError(404, 'Actor record not found.')
  }

  return data as DbRow
}

async function deleteActorsFallbackRecord(projectId: string, entity: string, id: string) {
  const deleted = await adminClient
    .from('activity_logs')
    .delete()
    .eq('project_id', projectId)
    .eq('entity', entity)
    .eq('entity_id', id)
    .select('id')
    .maybeSingle()

  if (deleted.error) {
    throw deleted.error
  }

  if (!deleted.data) {
    throw new HttpError(404, 'Actor record not found.')
  }
}

function buildAlert(type: ActorAlertType, message: string, timestamp: string) {
  return { type, message, timestamp }
}

function groupCallSheetsByDate(callSheets: Array<ReturnType<typeof mapCallSheetRow> | ReturnType<typeof mapCallSheetFallbackRow>>) {
  return Array.from(
    callSheets.reduce((map, sheet) => {
      const existing = map.get(sheet.shootDate) ?? []
      existing.push(sheet)
      map.set(sheet.shootDate, existing)
      return map
    }, new Map<string, Array<ReturnType<typeof mapCallSheetRow> | ReturnType<typeof mapCallSheetFallbackRow>>>()),
  ).map(([shootDate, entries]) => ({
    shootDate,
    entries,
  }))
}

export async function createJuniorArtistLog(input: JuniorArtistCreateInput, userId: string | null) {
  const totalCost = roundMoney(input.numberOfArtists * input.ratePerArtist)

  const { data, error } = await adminClient
    .from('junior_artists_logs')
    .insert({
      project_id: input.projectId,
      shoot_date: input.shootDate,
      agent_name: input.agentName,
      number_of_artists: input.numberOfArtists,
      rate_per_artist: roundMoney(input.ratePerArtist),
      total_cost: totalCost,
      created_by: userId,
    })
    .select('id, project_id, shoot_date, agent_name, number_of_artists, rate_per_artist, total_cost, created_by, created_at')
    .single()

  if (error) {
    if (isMissingRelationError(error, 'junior_artists_logs')) {
      const fallback = await insertActorsFallbackRecord({
        projectId: input.projectId,
        userId,
        entity: FALLBACK_JUNIOR_ENTITY,
        entityLabel: input.agentName,
        payload: {
          projectId: input.projectId,
          shootDate: input.shootDate,
          agentName: input.agentName,
          numberOfArtists: input.numberOfArtists,
          ratePerArtist: roundMoney(input.ratePerArtist),
          totalCost,
          createdById: userId,
        },
      })

      return mapJuniorArtistFallbackRow(fallback)
    }

    throw error
  }

  return mapJuniorArtistRow(data as DbRow)
}

export async function listJuniorArtistLogs(projectId: string, filters?: Pick<JuniorArtistQueryInput, 'shootDate'>) {
  let query = adminClient
    .from('junior_artists_logs')
    .select('id, project_id, shoot_date, agent_name, number_of_artists, rate_per_artist, total_cost, created_by, created_at')
    .eq('project_id', projectId)
    .order('shoot_date', { ascending: false })
    .order('created_at', { ascending: false })

  if (filters?.shootDate) {
    query = query.eq('shoot_date', filters.shootDate)
  }

  const { data, error } = await query

  if (error) {
    if (isMissingRelationError(error, 'junior_artists_logs')) {
      const fallbackRows = await listActorsFallbackRecords(projectId, FALLBACK_JUNIOR_ENTITY)
      const logs = fallbackRows.map(mapJuniorArtistFallbackRow)

      if (filters?.shootDate) {
        return logs.filter(log => log.shootDate === filters.shootDate)
      }

      return logs
    }

    throw error
  }

  return ((data ?? []) as DbRow[]).map(mapJuniorArtistRow)
}

export async function deleteJuniorArtistLog(projectId: string, id: string) {
  const deleted = await adminClient
    .from('junior_artists_logs')
    .delete()
    .eq('project_id', projectId)
    .eq('id', id)
    .select('id')
    .maybeSingle()

  if (deleted.error) {
    if (isMissingRelationError(deleted.error, 'junior_artists_logs')) {
      await deleteActorsFallbackRecord(projectId, FALLBACK_JUNIOR_ENTITY, id)
      return
    }

    throw deleted.error
  }

  if (!deleted.data) {
    throw new HttpError(404, 'Junior artist log not found.')
  }
}

const callSheetSelect = 'id, project_id, shoot_date, location, location_id, call_time, call_type, time_in, time_out, actor_name, character_name, scene_id, scene_label, notes, created_at'
const callSheetLegacySelect = 'id, project_id, shoot_date, location, location_id, call_time, call_type, time_in, time_out, actor_name, character_name, notes, created_at'
const assignmentSelect = 'id, call_sheet_id, project_id, assignment_type, actor_name, character_name, crew_member_id, crew_name, department, designation, created_at'

async function insertCallSheetAssignments(callSheetId: string, projectId: string, assignments: CallSheetAssignment[]) {
  const rows = assignments.map(assignment => ({
    call_sheet_id: callSheetId,
    project_id: projectId,
    assignment_type: assignment.assignmentType,
    actor_name: assignment.assignmentType === 'actor' ? assignment.actorName : null,
    character_name: assignment.assignmentType === 'actor' ? assignment.characterName ?? null : null,
    crew_member_id: assignment.assignmentType === 'crew' ? assignment.crewMemberId ?? null : null,
    crew_name: assignment.assignmentType === 'crew' ? assignment.crewName : null,
    department: assignment.assignmentType === 'crew' ? assignment.department : null,
    designation: assignment.assignmentType === 'crew' ? assignment.designation : null,
  }))

  const { data, error } = await adminClient
    .from('call_sheet_assignments')
    .insert(rows)
    .select(assignmentSelect)

  if (error) {
    if (isMissingRelationError(error, 'call_sheet_assignments') || isMissingColumnError(error)) {
      throwActorsModuleNotReady(error)
    }

    throw error
  }

  return ((data ?? []) as DbRow[]).map(mapAssignmentRow)
}

async function listAssignmentsForCallSheets(callSheetIds: string[]) {
  if (callSheetIds.length === 0) {
    return new Map<string, Array<CallSheetAssignment & { id: string }>>()
  }

  const { data, error } = await adminClient
    .from('call_sheet_assignments')
    .select(assignmentSelect)
    .in('call_sheet_id', callSheetIds)
    .order('created_at', { ascending: true })

  if (error) {
    if (isMissingRelationError(error, 'call_sheet_assignments') || isMissingColumnError(error)) {
      throwActorsModuleNotReady(error)
    }

    throw error
  }

  return ((data ?? []) as DbRow[]).reduce((map, row) => {
    const callSheetId = String(row.call_sheet_id ?? '')
    const current = map.get(callSheetId) ?? []
    current.push(mapAssignmentRow(row))
    map.set(callSheetId, current)
    return map
  }, new Map<string, Array<CallSheetAssignment & { id: string }>>())
}

async function validateCallSheetInput(input: CallSheetCreateInput | CallSheetUpdateInput, existing?: ReturnType<typeof mapCallSheetRow>) {
  const project = await getProjectTimeline(input.projectId)
  const shootDate = input.shootDate ?? existing?.shootDate
  const callType = (input.callType ?? existing?.callType ?? 'custom') as CallSheetType
  const timeIn = input.timeIn ?? existing?.timeIn
  const timeOut = input.timeOut ?? existing?.timeOut
  const locationId = input.locationId ?? existing?.locationId
  const locationName = input.location ?? existing?.location

  if (!shootDate) {
    throw new HttpError(400, 'Call sheet date is required.')
  }

  if (!timeIn || !timeOut) {
    throw new HttpError(400, 'Invalid time range.')
  }

  validateShootDateWithinProject(shootDate, project)
  validateCallSheetTiming(callType, timeIn, timeOut)

  const location = await resolveProjectLocation(input.projectId, locationId, locationName)

  return {
    shootDate,
    callType,
    timeIn: normalizeTimeForApi(timeIn),
    timeOut: normalizeTimeForApi(timeOut),
    location,
  }
}

export async function createCallSheet(input: CallSheetCreateInput) {
  const assignments = buildCallSheetAssignments(input)
  await validateCrewAssignments(input.projectId, assignments)
  const validated = await validateCallSheetInput(input)
  const firstActor = assignments.find(assignment => assignment.assignmentType === 'actor')

  const insertPayload: DbRow = {
    project_id: input.projectId,
    shoot_date: validated.shootDate,
    location: asString(validated.location.name) ?? '',
    location_id: String(validated.location.id),
    call_time: normalizeTimeForDb(validated.timeIn),
    call_type: validated.callType,
    time_in: normalizeTimeForDb(validated.timeIn),
    time_out: normalizeTimeForDb(validated.timeOut),
    actor_name: firstActor?.actorName ?? null,
    character_name: firstActor?.characterName ?? null,
    scene_id: input.sceneId ?? null,
    scene_label: input.sceneLabel ?? null,
    notes: input.notes ?? null,
  }

  let { data, error } = await adminClient
    .from('call_sheets')
    .insert(insertPayload)
    .select(callSheetSelect)
    .single()

  if (error && isMissingColumnError(error) && errorMessage(error).includes('scene_')) {
    delete insertPayload.scene_id
    delete insertPayload.scene_label
    ;({ data, error } = await adminClient
      .from('call_sheets')
      .insert(insertPayload)
      .select(callSheetLegacySelect)
      .single())
  }

  if (error) {
    if (isMissingRelationError(error, 'call_sheets') || isMissingColumnError(error)) {
      const fallback = await insertActorsFallbackRecord({
        projectId: input.projectId,
        entity: FALLBACK_CALL_SHEET_ENTITY,
        entityLabel: firstActor?.actorName ?? asString(validated.location.name),
        payload: {
          projectId: input.projectId,
          shootDate: validated.shootDate,
          locationId: String(validated.location.id),
          location: asString(validated.location.name) ?? '',
          callType: validated.callType,
          timeIn: validated.timeIn,
          timeOut: validated.timeOut,
          callTime: validated.timeIn,
          actorName: firstActor?.actorName ?? null,
          characterName: firstActor?.characterName ?? null,
          sceneId: input.sceneId ?? null,
          sceneLabel: input.sceneLabel ?? null,
          assignments,
          notes: input.notes ?? null,
        },
      })

      await invalidateProjectScenesCache(input.projectId)
      return mapCallSheetFallbackRow(fallback)
    }

    throw error
  }

  try {
    const createdAssignments = await insertCallSheetAssignments(String((data as DbRow).id), input.projectId, assignments)
    await invalidateProjectScenesCache(input.projectId)
    return mapCallSheetRowWithAssignments(data as DbRow, createdAssignments)
  } catch (assignmentError) {
    await adminClient
      .from('call_sheets')
      .delete()
      .eq('project_id', input.projectId)
      .eq('id', String((data as DbRow).id))
    throw assignmentError
  }
}

export async function listCallSheets(projectId: string) {
  let { data, error } = await adminClient
    .from('call_sheets')
    .select(callSheetSelect)
    .eq('project_id', projectId)
    .order('shoot_date', { ascending: true })
    .order('call_time', { ascending: true })
    .order('created_at', { ascending: true })

  if (error && isMissingColumnError(error) && errorMessage(error).includes('scene_')) {
    ;({ data, error } = await adminClient
      .from('call_sheets')
      .select(callSheetLegacySelect)
      .eq('project_id', projectId)
      .order('shoot_date', { ascending: true })
      .order('call_time', { ascending: true })
      .order('created_at', { ascending: true }))
  }

  if (error) {
    if (isMissingRelationError(error, 'call_sheets') || isMissingColumnError(error)) {
      const fallbackRows = await listActorsFallbackRecords(projectId, FALLBACK_CALL_SHEET_ENTITY)
      const callSheets = fallbackRows
        .map(mapCallSheetFallbackRow)
        .sort((left, right) => {
          const dateDelta = left.shootDate.localeCompare(right.shootDate)
          if (dateDelta !== 0) {
            return dateDelta
          }

          const timeDelta = left.callTime.localeCompare(right.callTime)
          if (timeDelta !== 0) {
            return timeDelta
          }

          return left.createdAt.localeCompare(right.createdAt)
        })

      return {
        callSheets,
        groupedByDate: groupCallSheetsByDate(callSheets),
      }
    }

    throw error
  }

  const rows = (data ?? []) as DbRow[]
  const assignmentMap = await listAssignmentsForCallSheets(rows.map(row => String(row.id ?? '')).filter(Boolean))
  const callSheets = rows.map(row => mapCallSheetRowWithAssignments(row, assignmentMap.get(String(row.id ?? '')) ?? []))
  const groupedByDate = groupCallSheetsByDate(callSheets)

  return {
    callSheets,
    groupedByDate,
  }
}

export async function getCallSheetById(projectId: string, id: string) {
  let { data, error } = await adminClient
    .from('call_sheets')
    .select(callSheetSelect)
    .eq('project_id', projectId)
    .eq('id', id)
    .maybeSingle()

  if (error && isMissingColumnError(error) && errorMessage(error).includes('scene_')) {
    ;({ data, error } = await adminClient
      .from('call_sheets')
      .select(callSheetLegacySelect)
      .eq('project_id', projectId)
      .eq('id', id)
      .maybeSingle())
  }

  if (error) {
    if (isMissingRelationError(error, 'call_sheets') || isMissingColumnError(error)) {
      const fallback = await getActorsFallbackRecord(projectId, FALLBACK_CALL_SHEET_ENTITY, id)
      if (!fallback) {
        throw new HttpError(404, 'Call sheet not found.')
      }

      return mapCallSheetFallbackRow(fallback)
    }

    throw error
  }

  if (!data) {
    throw new HttpError(404, 'Call sheet not found.')
  }

  const assignmentMap = await listAssignmentsForCallSheets([id])
  return mapCallSheetRowWithAssignments(data as DbRow, assignmentMap.get(id) ?? [])
}

export async function updateCallSheet(id: string, input: CallSheetUpdateInput) {
  const existing = await getCallSheetById(input.projectId, id)
  const shouldReplaceAssignments = Boolean(input.assignments || input.actors || input.crew || input.actorName || input.assignmentType)
  const assignments = shouldReplaceAssignments ? buildCallSheetAssignments(input) : existing.assignments
  await validateCrewAssignments(input.projectId, assignments)
  const validated = await validateCallSheetInput(input, existing)
  const firstActor = assignments.find(assignment => assignment.assignmentType === 'actor')

  const updatePayload: DbRow = {
    shoot_date: validated.shootDate,
    location: asString(validated.location.name) ?? '',
    location_id: String(validated.location.id),
    call_time: normalizeTimeForDb(validated.timeIn),
    call_type: validated.callType,
    time_in: normalizeTimeForDb(validated.timeIn),
    time_out: normalizeTimeForDb(validated.timeOut),
    actor_name: firstActor?.actorName ?? null,
    character_name: firstActor?.characterName ?? null,
    scene_id: input.sceneId === undefined ? existing.sceneId ?? null : input.sceneId ?? null,
    scene_label: input.sceneLabel === undefined ? existing.sceneLabel ?? null : input.sceneLabel ?? null,
    notes: input.notes === undefined ? existing.notes : input.notes ?? null,
  }

  let { data, error } = await adminClient
    .from('call_sheets')
    .update(updatePayload)
    .eq('project_id', input.projectId)
    .eq('id', id)
    .select(callSheetSelect)
    .maybeSingle()

  if (error && isMissingColumnError(error) && errorMessage(error).includes('scene_')) {
    delete updatePayload.scene_id
    delete updatePayload.scene_label
    ;({ data, error } = await adminClient
      .from('call_sheets')
      .update(updatePayload)
      .eq('project_id', input.projectId)
      .eq('id', id)
      .select(callSheetLegacySelect)
      .maybeSingle())
  }

  if (error) {
    if (isMissingRelationError(error, 'call_sheets') || isMissingColumnError(error)) {
      const fallback = await updateActorsFallbackRecord({
        projectId: input.projectId,
        entity: FALLBACK_CALL_SHEET_ENTITY,
        id,
        entityLabel: firstActor?.actorName ?? asString(validated.location.name),
        payload: {
          projectId: input.projectId,
          shootDate: validated.shootDate,
          locationId: String(validated.location.id),
          location: asString(validated.location.name) ?? '',
          callType: validated.callType,
          timeIn: validated.timeIn,
          timeOut: validated.timeOut,
          callTime: validated.timeIn,
          actorName: firstActor?.actorName ?? null,
          characterName: firstActor?.characterName ?? null,
          sceneId: input.sceneId === undefined ? existing.sceneId ?? null : input.sceneId ?? null,
          sceneLabel: input.sceneLabel === undefined ? existing.sceneLabel ?? null : input.sceneLabel ?? null,
          assignments,
          notes: input.notes === undefined ? existing.notes : input.notes ?? null,
        },
      })

      await invalidateProjectScenesCache(input.projectId)
      return mapCallSheetFallbackRow(fallback)
    }

    throw error
  }

  if (!data) {
    throw new HttpError(404, 'Call sheet not found.')
  }

  if (shouldReplaceAssignments) {
    const deleted = await adminClient
      .from('call_sheet_assignments')
      .delete()
      .eq('call_sheet_id', id)
      .eq('project_id', input.projectId)

    if (deleted.error) {
      if (isMissingRelationError(deleted.error, 'call_sheet_assignments') || isMissingColumnError(deleted.error)) {
        throwActorsModuleNotReady(deleted.error)
      }

      throw deleted.error
    }

    const createdAssignments = await insertCallSheetAssignments(id, input.projectId, assignments)
    await invalidateProjectScenesCache(input.projectId)
    return mapCallSheetRowWithAssignments(data as DbRow, createdAssignments)
  }

  await invalidateProjectScenesCache(input.projectId)
  return mapCallSheetRowWithAssignments(data as DbRow, existing.assignments)
}

export async function deleteCallSheet(projectId: string, id: string) {
  const deleted = await adminClient
    .from('call_sheets')
    .delete()
    .eq('project_id', projectId)
    .eq('id', id)
    .select('id')
    .maybeSingle()

  if (deleted.error) {
    if (isMissingRelationError(deleted.error, 'call_sheets')) {
      await deleteActorsFallbackRecord(projectId, FALLBACK_CALL_SHEET_ENTITY, id)
      await invalidateProjectScenesCache(projectId)
      return
    }

    throw deleted.error
  }

  if (!deleted.data) {
    throw new HttpError(404, 'Call sheet not found.')
  }

  await invalidateProjectScenesCache(projectId)
}

export async function listProjectLocations(projectId: string) {
  const { data, error } = await adminClient
    .from('locations')
    .select('id, name')
    .eq('project_id', projectId)
    .order('name', { ascending: true })

  if (error) {
    if (isMissingRelationError(error, 'locations')) {
      throwActorsModuleNotReady(error)
    }

    throw error
  }

  return ((data ?? []) as DbRow[]).map(row => ({
    id: String(row.id ?? ''),
    name: asString(row.name) ?? '',
  })).filter(location => location.id && location.name)
}

export async function listProjectCrewMembers(projectId: string) {
  const { data, error } = await adminClient
    .from('crew_members')
    .select('id, user_id, department, role_title')
    .eq('project_id', projectId)
    .order('department', { ascending: true })
    .order('role_title', { ascending: true })

  if (error) {
    if (isMissingRelationError(error, 'crew_members')) {
      throwActorsModuleNotReady(error)
    }

    throw error
  }

  const rows = (data ?? []) as DbRow[]
  const userIds = Array.from(new Set(rows.map(row => asString(row.user_id)).filter(Boolean) as string[]))
  const userMap = new Map<string, string>()

  if (userIds.length > 0) {
    const users = await adminClient
      .from('users')
      .select('id, full_name')
      .in('id', userIds)

    if (users.error) {
      throw users.error
    }

    for (const user of (users.data ?? []) as DbRow[]) {
      userMap.set(String(user.id ?? ''), asString(user.full_name) ?? 'Crew Member')
    }
  }

  return rows.map(row => ({
    id: String(row.id ?? ''),
    name: userMap.get(asString(row.user_id) ?? '') ?? 'Crew Member',
    department: asString(row.department) ?? '',
    designation: asString(row.role_title) ?? 'Crew Member',
  })).filter(member => member.id)
}

export async function createActorPayment(input: ActorPaymentCreateInput) {
  const { data, error } = await adminClient
    .from('actor_payments')
    .insert({
      project_id: input.projectId,
      actor_name: input.actorName,
      payment_type: input.paymentType,
      amount: roundMoney(input.amount),
      payment_date: input.paymentDate,
      status: input.status,
    })
    .select('id, project_id, actor_name, payment_type, amount, payment_date, status, created_at')
    .single()

  if (error) {
    if (isMissingRelationError(error, 'actor_payments')) {
      const fallback = await insertActorsFallbackRecord({
        projectId: input.projectId,
        entity: FALLBACK_PAYMENT_ENTITY,
        entityLabel: input.actorName,
        payload: {
          projectId: input.projectId,
          actorName: input.actorName,
          paymentType: input.paymentType,
          amount: roundMoney(input.amount),
          paymentDate: input.paymentDate,
          status: input.status,
        },
      })

      return mapActorPaymentFallbackRow(fallback)
    }

    throw error
  }

  return mapActorPaymentRow(data as DbRow)
}

export async function listActorPayments(projectId: string) {
  const { data, error } = await adminClient
    .from('actor_payments')
    .select('id, project_id, actor_name, payment_type, amount, payment_date, status, created_at')
    .eq('project_id', projectId)
    .order('payment_date', { ascending: false })
    .order('created_at', { ascending: false })

  if (error) {
    if (isMissingRelationError(error, 'actor_payments')) {
      return (await listActorsFallbackRecords(projectId, FALLBACK_PAYMENT_ENTITY))
        .map(mapActorPaymentFallbackRow)
        .sort((left, right) => {
          const dateDelta = right.paymentDate.localeCompare(left.paymentDate)
          if (dateDelta !== 0) {
            return dateDelta
          }

          return right.createdAt.localeCompare(left.createdAt)
        })
    }

    throw error
  }

  return ((data ?? []) as DbRow[]).map(mapActorPaymentRow)
}

export async function updateActorPaymentStatus(id: string, input: ActorPaymentUpdateInput) {
  const { data, error } = await adminClient
    .from('actor_payments')
    .update({
      status: input.status,
    })
    .eq('project_id', input.projectId)
    .eq('id', id)
    .select('id, project_id, actor_name, payment_type, amount, payment_date, status, created_at')
    .maybeSingle()

  if (error) {
    if (isMissingRelationError(error, 'actor_payments')) {
      const fallback = await updateActorsFallbackRecord({
        projectId: input.projectId,
        entity: FALLBACK_PAYMENT_ENTITY,
        id,
        entityLabel: null,
        payload: {
          status: input.status,
        },
      })

      return mapActorPaymentFallbackRow(fallback)
    }

    throw error
  }

  if (!data) {
    throw new HttpError(404, 'Actor payment not found.')
  }

  return mapActorPaymentRow(data as DbRow)
}

export async function createActorLook(input: ActorLookCreateInput, file?: Express.Multer.File) {
  if (!file) {
    throw new HttpError(400, 'A look test image is required.')
  }

  await ensureActorLooksBucket()

  const objectPath = `${input.projectId}/${randomUUID()}-${safeFileName(file.originalname)}`
  const uploaded = await adminClient.storage
    .from(ACTOR_LOOKS_BUCKET)
    .upload(objectPath, file.buffer, {
      contentType: file.mimetype,
      upsert: false,
    })

  if (uploaded.error) {
    throw uploaded.error
  }

  const lookInsert: DbRow = {
    project_id: input.projectId,
    actor_name: input.actorName,
    character_name: input.characterName ?? null,
    scene_id: input.sceneId ?? null,
    scene_label: input.sceneLabel ?? null,
    // The path, not a link: files are private and links are made fresh each time they are shown.
    image_url: objectPath,
    notes: input.notes ?? null,
    metadata: {
      imageUrl: objectPath,
      storagePath: objectPath,
      sceneId: input.sceneId ?? null,
      sceneLabel: input.sceneLabel ?? null,
    },
  }

  let created = await adminClient
    .from('actor_looks')
    .insert(lookInsert)
    .select('id, project_id, actor_name, character_name, scene_id, scene_label, image_url, notes, metadata, created_at')
    .single()

  if (created.error && isMissingColumnError(created.error) && errorMessage(created.error).includes('scene_')) {
    delete lookInsert.scene_id
    delete lookInsert.scene_label
    created = await adminClient
      .from('actor_looks')
      .insert(lookInsert)
      .select('id, project_id, actor_name, character_name, image_url, notes, metadata, created_at')
      .single()
  }

  if (created.error) {
    if (isMissingRelationError(created.error, 'actor_looks')) {
      const fallback = await insertActorsFallbackRecord({
        projectId: input.projectId,
        entity: FALLBACK_LOOK_ENTITY,
        entityLabel: input.actorName,
        payload: {
          projectId: input.projectId,
          actorName: input.actorName,
          characterName: input.characterName ?? null,
          sceneId: input.sceneId ?? null,
          sceneLabel: input.sceneLabel ?? null,
          imageUrl: objectPath,
          notes: input.notes ?? null,
          storagePath: objectPath,
        },
      })

      await invalidateProjectScenesCache(input.projectId)
      return mapActorLookFallbackRow(fallback, await actorLookUrls([objectPath]))
    }

    await adminClient.storage.from(ACTOR_LOOKS_BUCKET).remove([objectPath])

    throw created.error
  }

  await invalidateProjectScenesCache(input.projectId)
  return mapActorLookRow(created.data as DbRow, await actorLookUrls([lookRowImage(created.data as DbRow)]))
}

export async function listActorLooks(projectId: string, filters?: Pick<ActorLookQueryInput, 'actor' | 'character'>) {
  const buildLookQuery = (cols: string) => {
    let query = adminClient
      .from('actor_looks')
      .select(cols)
      .eq('project_id', projectId)
      .order('created_at', { ascending: false })

    if (filters?.actor) {
      query = query.ilike('actor_name', `%${filters.actor}%`)
    }

    if (filters?.character) {
      query = query.ilike('character_name', `%${filters.character}%`)
    }

    return query
  }

  let { data, error } = await buildLookQuery(
    'id, project_id, actor_name, character_name, scene_id, scene_label, image_url, notes, metadata, created_at',
  )

  if (error && isMissingColumnError(error) && errorMessage(error).includes('scene_')) {
    ;({ data, error } = await buildLookQuery(
      'id, project_id, actor_name, character_name, image_url, notes, metadata, created_at',
    ))
  }

  if (error) {
    if (isMissingRelationError(error, 'actor_looks')) {
      const fallbackRows = await listActorsFallbackRecords(projectId, FALLBACK_LOOK_ENTITY)
      const fallbackUrls = await actorLookUrls(fallbackRows.map(lookFallbackImage))
      let looks = fallbackRows.map(row => mapActorLookFallbackRow(row, fallbackUrls))

      if (filters?.actor) {
        looks = looks.filter(look => look.actorName.toLowerCase().includes(filters.actor!.toLowerCase()))
      }

      if (filters?.character) {
        looks = looks.filter(look => (look.characterName ?? '').toLowerCase().includes(filters.character!.toLowerCase()))
      }

      return looks
    }

    throw error
  }

  const rows = (data ?? []) as DbRow[]
  const urls = await actorLookUrls(rows.map(lookRowImage))
  return rows.map(row => mapActorLookRow(row, urls))
}

export async function deleteActorLook(projectId: string, id: string) {
  const { data, error } = await adminClient
    .from('actor_looks')
    .select('id, project_id, image_url, metadata')
    .eq('project_id', projectId)
    .eq('id', id)
    .maybeSingle()

  if (error) {
    if (isMissingRelationError(error, 'actor_looks')) {
      const fallback = await getActorsFallbackRecord(projectId, FALLBACK_LOOK_ENTITY, id)
      if (!fallback) {
        throw new HttpError(404, 'Actor look not found.')
      }

      const payload = asObject(fallback.new_data)
      const storagePath = extractActorLookStoragePath(asString(payload.storagePath) ?? asString(payload.imageUrl))
      if (storagePath) {
        await adminClient.storage.from(ACTOR_LOOKS_BUCKET).remove([storagePath])
      }

      await deleteActorsFallbackRecord(projectId, FALLBACK_LOOK_ENTITY, id)
      return
    }

    throw error
  }

  if (!data) {
    throw new HttpError(404, 'Actor look not found.')
  }

  const row = data as DbRow
  const metadata = asObject(row.metadata)
  const storagePath = extractActorLookStoragePath(asString(metadata.storagePath) ?? asString(row.image_url))
  if (storagePath) {
    await adminClient.storage.from(ACTOR_LOOKS_BUCKET).remove([storagePath])
  }

  const deleted = await adminClient
    .from('actor_looks')
    .delete()
    .eq('project_id', projectId)
    .eq('id', id)

  if (deleted.error) {
    if (isMissingRelationError(deleted.error, 'actor_looks')) {
      throwActorsModuleNotReady(deleted.error)
    }

    throw deleted.error
  }

  await invalidateProjectScenesCache(projectId)
}

export async function listActorAlerts(projectId: string) {
  const [juniors, callSheetsResponse, payments, looks, project] = await Promise.all([
    listJuniorArtistLogs(projectId),
    listCallSheets(projectId),
    listActorPayments(projectId),
    listActorLooks(projectId),
    getProjectTimeline(projectId),
  ])

  const callSheets = callSheetsResponse.callSheets
  const alerts: Array<{ type: ActorAlertType; message: string; timestamp: string }> = []
  const today = todayDateOnly()
  const upcomingShootDates = Array.from(new Set(
    [...callSheets.map(sheet => sheet.shootDate), ...juniors.map(log => log.shootDate)]
      .filter(date => date >= today),
  )).sort()
  const upcomingShootDate = upcomingShootDates[0] ?? null

  if (upcomingShootDate && !callSheets.some(sheet => sheet.shootDate === upcomingShootDate)) {
    alerts.push(buildAlert(
      'critical',
      `Call sheets are missing for the upcoming shoot day on ${upcomingShootDate}.`,
      new Date().toISOString(),
    ))
  }

  if (upcomingShootDate && !juniors.some(log => log.shootDate === upcomingShootDate)) {
    alerts.push(buildAlert(
      'warning',
      `Junior artist entries are missing for the shoot day on ${upcomingShootDate}.`,
      new Date().toISOString(),
    ))
  }

  for (const sheet of callSheets) {
    const timestamp = sheet.createdAt
    const assignmentCount = sheet.assignments.length
    const hasActorAssignment = sheet.assignments.some(assignment => assignment.assignmentType === 'actor')
    const hasCrewAssignment = sheet.assignments.some(assignment => assignment.assignmentType === 'crew')

    if (!sheet.locationId || !sheet.location.trim()) {
      alerts.push(buildAlert('critical', `Missing location for call sheet on ${sheet.shootDate}.`, timestamp))
    }

    try {
      validateShootDateWithinProject(sheet.shootDate, project)
    } catch {
      alerts.push(buildAlert('critical', 'Call sheet outside project timeline.', timestamp))
    }

    try {
      validateCallSheetTiming(sheet.callType as CallSheetType, sheet.timeIn, sheet.timeOut)
    } catch {
      alerts.push(buildAlert('critical', `Invalid time range for call sheet on ${sheet.shootDate}.`, timestamp))
    }

    if (assignmentCount === 0) {
      alerts.push(buildAlert('critical', `Missing assignee for call sheet on ${sheet.shootDate}.`, timestamp))
    }

    if (sheet.assignments.some(assignment => assignment.assignmentType === 'actor' && !assignment.actorName)) {
      alerts.push(buildAlert('critical', `Missing actor assignment for call sheet on ${sheet.shootDate}.`, timestamp))
    }

    if (sheet.assignments.some(assignment => assignment.assignmentType === 'crew' && (!assignment.crewName || !assignment.department || !assignment.designation))) {
      alerts.push(buildAlert('critical', `Missing crew assignment for call sheet on ${sheet.shootDate}.`, timestamp))
    }

    if (!hasActorAssignment && !hasCrewAssignment && assignmentCount > 0) {
      alerts.push(buildAlert('critical', `Missing assignee for call sheet on ${sheet.shootDate}.`, timestamp))
    }
  }

  for (const payment of payments.filter(entry => entry.paymentType === 'batta' && entry.status === 'pending')) {
    alerts.push(buildAlert(
      payment.paymentDate < today ? 'critical' : 'warning',
      `Batta payment is still pending for ${payment.actorName}.`,
      payment.createdAt,
    ))
  }

  const lookCoverage = new Set(
    looks
      .map(item => normalizeActorKey(item.actorName))
      .filter(Boolean),
  )
  const missingLookActors = Array.from(new Set(
    callSheets
      .flatMap(sheet => sheet.assignments.length > 0
        ? sheet.assignments
          .filter(assignment => assignment.assignmentType === 'actor')
          .map(assignment => assignment.actorName ?? '')
        : [sheet.actorName])
      .filter(name => !lookCoverage.has(normalizeActorKey(name))),
  ))

  for (const actorName of missingLookActors) {
    alerts.push(buildAlert(
      'warning',
      `Look test is missing for ${actorName}.`,
      new Date().toISOString(),
    ))
  }

  return alerts
    .sort((left, right) => right.timestamp.localeCompare(left.timestamp))
    .slice(0, 20)
}
