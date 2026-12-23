import { Router } from 'express'
import { z } from 'zod'
import { adminClient } from '../../config/supabaseClient'
import { requireIdempotency } from '../../middleware/idempotency.middleware'
import { invalidateProjectScenesCache } from '../screenplay/screenplay.service'
import { asyncHandler } from '../../utils/asyncHandler'
import { HttpError } from '../../utils/httpError'
import { canPost, hidesPeople, managesMedia, type PostAccess } from '../../utils/postRoles'
import { actorOf, audit, dateSchema, fetchAll, isPostSchemaError, loadMembers, loadVendors, requirePost, userNames } from './post.shared'

// Camera reports, shuttle drives and SAN storage: /api/projects/:projectId/post/media
export const mediaRouter = Router({ mergeParams: true })
mediaRouter.use(requirePost('media', 'read'))

const PAGE = 100
const DATA = { area: 'media', department: 'data' } as const
/** Checksums are written in hex, so their length gives away a wrong or cut-off one. */
const CHECKSUM_LENGTHS = { xxh64: 16, xxh128: 32, md5: 32, sha1: 40, sha256: 64 } as const
type Algorithm = keyof typeof CHECKSUM_LENGTHS

const id = z.string().uuid()
const text = (max: number) => z.string().trim().max(max)
// Kept to two decimals, like the columns. Not coerced: an empty value must not become a size of zero.
const size = z.number().min(0).max(1_000_000).transform(value => Math.round(value * 100) / 100)
const capacity = size.pipe(z.number().positive('Enter at least 0.01 TB.'))
const checksumFields = {
  algorithm: z.enum(Object.keys(CHECKSUM_LENGTHS) as [Algorithm, ...Algorithm[]]),
  checksum: z.string().trim().toLowerCase().min(1).max(128),
}
const driveSchema = z.object({
  label: text(80).min(1, 'Enter the drive\'s label.'),
  serial: text(120).default(''),
  capacityTb: capacity.nullish(),
  location: text(160).default(''),
})
const updateDriveSchema = z.object({ label: driveSchema.shape.label, serial: text(120), capacityTb: capacity.nullable() }).partial()
const moveSchema = z.object({
  kind: z.enum(['handover', 'received', 'missing', 'retired']),
  /** The last custody line this person was looking at. */
  after: z.number().int().min(0),
  to: z.discriminatedUnion('type', [
    z.object({ type: z.literal('member'), id }),
    z.object({ type: z.literal('vendor'), id }),
    z.object({ type: z.literal('other'), name: text(120).min(2, 'Enter who receives the drive.') }),
  ]).optional(),
  location: text(160).default(''),
  condition: z.enum(['good', 'damaged']).optional(),
  note: text(1000).default(''),
})
const rollFields = {
  roll: text(40).min(1, 'Enter the card or roll name.'),
  shootDate: dateSchema.refine(value => value !== null, 'Choose the shoot date.'),
  camera: text(40),
  scenes: text(200),
  clipCount: z.number().int().min(0).max(100_000).nullable(),
  sizeGb: size.nullable(),
  notes: text(2000),
  driveId: id.nullable(),
  sceneId: id.nullable(),
  sceneIds: z.array(id).max(50),
}
const createRollSchema = z.object({
  ...rollFields,
  camera: rollFields.camera.default(''),
  scenes: rollFields.scenes.default(''),
  clipCount: rollFields.clipCount.default(null),
  sizeGb: rollFields.sizeGb.default(null),
  notes: rollFields.notes.default(''),
  driveId: rollFields.driveId.default(null),
  sceneId: rollFields.sceneId.optional().default(null),
  sceneIds: rollFields.sceneIds.optional().default([]),
  check: z.object(checksumFields).optional(),
})
const updateRollSchema = z.object({
  ...rollFields,
  proxyStatus: z.enum(['not_started', 'in_progress', 'done', 'failed']),
}).partial()
const checkSchema = z.object({
  target: z.enum(['set', 'san', 'lto']),
  ...checksumFields,
  storageId: id.nullish(),
  tape: text(80).optional(),
})
const rollQuerySchema = z.object({
  driveId: id.optional(),
  state: z.enum(['attention', 'not_on_san', 'not_on_lto', 'no_proxy']).optional(),
  search: text(80).optional(),
  offset: z.coerce.number().int().min(0).default(0),
})
const storageSchema = z.object({ name: text(80).min(1, 'Enter a name.'), capacityTb: capacity, usedTb: size })

interface DriveRow { id: string; label: string; serial: string; capacity_tb: number | string | null }
interface MoveRow {
  drive_id: string
  number: number
  kind: 'handover' | 'received' | 'missing' | 'retired'
  from_name: string | null
  to_user_id: string | null
  to_vendor_id: string | null
  to_name: string
  confirmed: boolean
  location: string
  condition: 'good' | 'damaged'
  note: string
  logged_by_name: string
  created_at: string
}
interface RollRow {
  id: string
  roll: string
  shoot_date: string
  camera: string
  scenes: string
  scene_id?: string | null
  scene_ids?: string[] | null
  clip_count: number | null
  size_gb: number | string | null
  notes: string
  drive_id: string | null
  proxy_status: 'not_started' | 'in_progress' | 'done' | 'failed'
  created_by_name: string
}
interface CheckRow {
  roll_id: string
  target: 'set' | 'san' | 'lto'
  copy_label: string
  algorithm: Algorithm
  checksum: string
  matched: boolean | null
  logged_by_name: string
  created_at: string
}

const DRIVE_COLUMNS = 'id, label, serial, capacity_tb'
const MOVE_COLUMNS = 'drive_id, number, kind, from_name, to_user_id, to_vendor_id, to_name, confirmed, location, condition, note, logged_by_name, created_at'
const ROLL_COLUMNS = 'id, roll, shoot_date, camera, scenes, scene_id, scene_ids, clip_count, size_gb, notes, drive_id, proxy_status, created_by_name'
const ROLL_COLUMNS_FALLBACK = 'id, roll, shoot_date, camera, scenes, clip_count, size_gb, notes, drive_id, proxy_status, created_by_name'
const CHECK_COLUMNS = 'roll_id, target, copy_label, algorithm, checksum, matched, logged_by_name, created_at'
const STORAGE_COLUMNS = 'id, name, capacity_tb, used_tb, read_at, read_by_name'

const number = (value: number | string | null) => (value === null ? null : Number(value))

function requireManager(post: PostAccess) {
  if (!managesMedia(post)) throw new HttpError(403, 'Only a Post admin or the data department\'s head can do this.')
}

function throwDuplicate(error: { code?: string }, message: string): never {
  if (error.code === '23505') throw new HttpError(409, message)
  throw error
}

function assertChecksum(algorithm: Algorithm, checksum: string) {
  const length = CHECKSUM_LENGTHS[algorithm]
  if (checksum.length !== length || /[^0-9a-f]/.test(checksum)) {
    throw new HttpError(400, `That is not a complete ${algorithm.toUpperCase()} checksum. It has ${length} characters, 0-9 and a-f.`)
  }
}

const loadCustody = (projectId: string) => fetchAll<MoveRow>((from, to) => adminClient
  .from('post_drive_custody').select(MOVE_COLUMNS).eq('project_id', projectId).order('drive_id').range(from, to))

/** Rolls with where their copies stand. A copy counts as verified only while it equals the latest checksum from set. */
// ponytail: loads all of a project's rolls; fine for the few thousand a series has. Filter in the database if one outgrows that.
async function loadRolls(projectId: string) {
  const [rows, checks] = await Promise.all([
    fetchAll<RollRow>(async (from, to) => {
      const res = await adminClient.from('post_rolls').select(ROLL_COLUMNS).eq('project_id', projectId).is('deleted_at', null)
        .order('shoot_date', { ascending: false }).order('roll').order('id').range(from, to)
      if (res.error && isPostSchemaError(res.error)) {
        return adminClient.from('post_rolls').select(ROLL_COLUMNS_FALLBACK).eq('project_id', projectId).is('deleted_at', null)
          .order('shoot_date', { ascending: false }).order('roll').order('id').range(from, to)
      }
      return res
    }),
    fetchAll<CheckRow>((from, to) => adminClient.from('post_roll_checks_latest').select(CHECK_COLUMNS).eq('project_id', projectId)
      .order('roll_id').order('target').range(from, to)),
  ])
  const latest = new Map(checks.map(check => [`${check.roll_id}:${check.target}`, check] as const))

  return rows.map(row => {
    const set = latest.get(`${row.id}:set`)
    const copy = (target: 'san' | 'lto') => {
      const check = latest.get(`${row.id}:${target}`)
      return check
        ? { state: check.algorithm === set?.algorithm && check.checksum === set.checksum ? 'verified' as const : 'mismatch' as const, where: check.copy_label, at: check.created_at }
        : { state: 'none' as const, where: null, at: null }
    }
    const sceneIds = [...new Set([...(Array.isArray(row.scene_ids) ? row.scene_ids : []), ...(row.scene_id ? [row.scene_id] : [])])]
    return {
      id: row.id,
      roll: row.roll,
      shootDate: row.shoot_date,
      camera: row.camera,
      scenes: row.scenes,
      sceneId: row.scene_id ?? sceneIds[0] ?? null,
      sceneIds,
      clipCount: row.clip_count,
      sizeGb: number(row.size_gb),
      notes: row.notes,
      driveId: row.drive_id,
      proxyStatus: row.proxy_status,
      loggedBy: row.created_by_name,
      setChecksum: set ? { algorithm: set.algorithm, checksum: set.checksum } : null,
      san: copy('san'),
      lto: copy('lto'),
    }
  })
}
type Roll = Awaited<ReturnType<typeof loadRolls>>[number]

const needsAttention = (roll: Roll) => roll.san.state === 'mismatch' || roll.lto.state === 'mismatch' || roll.proxyStatus === 'failed'

async function loadRoll(projectId: string, rollId: string) {
  let res = await adminClient.from('post_rolls').select(ROLL_COLUMNS)
    .eq('project_id', projectId).eq('id', id.parse(rollId)).is('deleted_at', null).maybeSingle()
  if (res.error && isPostSchemaError(res.error)) {
    res = await adminClient.from('post_rolls').select(ROLL_COLUMNS_FALLBACK)
      .eq('project_id', projectId).eq('id', id.parse(rollId)).is('deleted_at', null).maybeSingle()
  }
  if (res.error) throw res.error
  if (!res.data) throw new HttpError(404, 'That camera report line no longer exists.')
  return res.data as RollRow
}

async function loadDrive(projectId: string, driveId: string) {
  const [{ data: drive, error }, { data: move, error: moveError }] = await Promise.all([
    adminClient.from('post_drives').select(DRIVE_COLUMNS).eq('project_id', projectId).eq('id', id.parse(driveId)).maybeSingle(),
    adminClient.from('post_drive_custody').select(MOVE_COLUMNS).eq('project_id', projectId).eq('drive_id', driveId).maybeSingle(),
  ])
  if (error || moveError) throw error ?? moveError
  if (!drive) throw new HttpError(404, 'That drive is not on this project.')
  return { drive: drive as DriveRow, custody: move as MoveRow | null }
}

async function assertDriveInUse(projectId: string, driveId: string | null | undefined) {
  if (driveId && (await loadDrive(projectId, driveId)).custody?.kind === 'retired') throw new HttpError(400, 'That drive is retired. Choose another one.')
}

function toCustody(move: MoveRow, post: PostAccess, userId: string) {
  const vendorHidden = hidesPeople(post) && move.to_vendor_id
  return {
    number: move.number,
    kind: move.kind,
    holder: vendorHidden ? 'An outside vendor' : move.to_name,
    confirmed: move.confirmed,
    isYou: move.to_user_id === userId,
    location: vendorHidden ? '' : move.location,
    condition: move.condition,
    since: move.created_at,
  }
}

/** The post team, who can be handed a drive. */
async function loadRecipients(projectId: string) {
  const people = (await loadMembers(projectId)).filter(member => member.post && !member.post.external)
  return { people, names: await userNames(people.map(member => member.userId)) }
}

mediaRouter.get('/', asyncHandler(async (req, res) => {
  const { post, projectId, userId } = actorOf(req)
  const canWrite = canPost(post, 'media', 'write')
  const inside = !post.vendorId
  const [custody, drives, rolls, storageRows, { people, names }, vendors] = await Promise.all([
    loadCustody(projectId),
    fetchAll<DriveRow>((from, to) => adminClient.from('post_drives').select(DRIVE_COLUMNS).eq('project_id', projectId).order('label').order('id').range(from, to)),
    inside ? loadRolls(projectId) : [],
    inside ? adminClient.from('post_storages').select(STORAGE_COLUMNS).eq('project_id', projectId).is('deleted_at', null).order('name') : null,
    inside && canWrite ? loadRecipients(projectId) : { people: [], names: new Map<string, string>() },
    inside && canWrite ? loadVendors(projectId) : [],
  ])
  if (storageRows?.error) throw storageRows.error
  const storages = storageRows?.data
  const custodyOf = new Map(custody.map(move => [move.drive_id, move] as const))
  const toDrive = (row: DriveRow) => {
    const move = custodyOf.get(row.id)
    return { id: row.id, label: row.label, serial: row.serial, capacityTb: number(row.capacity_tb), custody: move ? toCustody(move, post, userId) : null }
  }

  // A vendor sees the drives they are holding, and nothing about anyone else's.
  if (post.vendorId) {
    const own = drives.filter(row => custodyOf.get(row.id)?.to_vendor_id === post.vendorId && custodyOf.get(row.id)?.kind !== 'retired')
    return res.json({ drives: own.map(row => ({ ...toDrive(row), rolls: null })), storages: [], recipients: null, summary: null, can: { write: false, manage: false } })
  }

  res.json({
    drives: drives.map(row => {
      const carried = rolls.filter(roll => roll.driveId === row.id)
      return {
        ...toDrive(row),
        rolls: {
          total: carried.length,
          notOnSan: carried.filter(roll => roll.san.state !== 'verified').length,
          safeToReuse: carried.length > 0 && carried.every(roll => roll.san.state === 'verified' && roll.lto.state === 'verified'),
        },
      }
    }),
    storages: ((storages ?? []) as Array<{ id: string; name: string; capacity_tb: number | string; used_tb: number | string; read_at: string; read_by_name: string }>).map(row => ({
      id: row.id, name: row.name, capacityTb: Number(row.capacity_tb), usedTb: Number(row.used_tb), readAt: row.read_at, readBy: row.read_by_name,
    })),
    recipients: canWrite ? {
      members: people.map(member => ({ id: member.userId, name: names.get(member.userId) ?? 'ProdSync User', title: member.post!.title })),
      vendors: vendors.filter(vendor => vendor.type).map(({ id: vendorId, name }) => ({ id: vendorId, name })),
    } : null,
    summary: {
      rolls: rolls.length,
      attention: rolls.filter(needsAttention).length,
      notOnSan: rolls.filter(roll => roll.san.state !== 'verified').length,
      notOnLto: rolls.filter(roll => roll.lto.state !== 'verified').length,
      noProxy: rolls.filter(roll => roll.proxyStatus !== 'done').length,
    },
    can: { write: canWrite, manage: managesMedia(post) },
  })
}))

// ─── Drives ──────────────────────────────────────────────────────────────────

async function logMove(actor: ReturnType<typeof actorOf>, driveId: string, move: Omit<MoveRow, 'drive_id' | 'logged_by_name' | 'created_at'>) {
  const { error } = await adminClient.from('post_drive_moves')
    .insert({ ...move, project_id: actor.projectId, drive_id: driveId, logged_by: actor.userId, logged_by_name: actor.name })
  if (error) throwDuplicate(error, 'Someone else just logged this drive. Check where it is now and try again.')
}

mediaRouter.post('/drives', requirePost('media', 'write'), requireIdempotency('post:drives:create'), asyncHandler(async (req, res) => {
  const actor = actorOf(req)
  const payload = driveSchema.parse(req.body)
  const { data, error } = await adminClient.from('post_drives').insert({
    project_id: actor.projectId, label: payload.label, serial: payload.serial, capacity_tb: payload.capacityTb ?? null, created_by: actor.userId,
  }).select('id').single()
  if (error) throwDuplicate(error, 'This project already has a drive with that label.')

  // Whoever adds a drive has it in their hands.
  await logMove(actor, data.id, {
    number: 1, kind: 'handover', from_name: null, to_user_id: actor.userId, to_vendor_id: null, to_name: actor.name,
    confirmed: true, location: payload.location, condition: 'good', note: '',
  })
  await audit(actor, { ...DATA, action: 'added drive', entity: 'drive', entityId: data.id, label: payload.label, details: payload.serial ? { serial: payload.serial } : {} })
  res.status(201).json({ id: data.id })
}))

mediaRouter.patch('/drives/:driveId', requirePost('media', 'write'), asyncHandler(async (req, res) => {
  const actor = actorOf(req)
  requireManager(actor.post)
  const { drive } = await loadDrive(actor.projectId, String(req.params.driveId))
  const payload = updateDriveSchema.parse(req.body)
  const before = { label: drive.label, serial: drive.serial, capacityTb: number(drive.capacity_tb) }
  const changed = (['label', 'serial', 'capacityTb'] as const).filter(key => payload[key] !== undefined && payload[key] !== before[key])
  if (changed.length === 0) return res.json({ ok: true })
  const { error } = await adminClient.from('post_drives')
    .update(Object.fromEntries(changed.map(key => [key === 'capacityTb' ? 'capacity_tb' : key, payload[key]]))).eq('project_id', actor.projectId).eq('id', drive.id)
  if (error) throwDuplicate(error, 'This project already has a drive with that label.')
  await audit(actor, {
    ...DATA, action: 'updated drive', entity: 'drive', entityId: drive.id, label: payload.label ?? drive.label,
    details: Object.fromEntries(changed.map(key => [key, { from: before[key], to: payload[key] }])),
  })
  res.json({ ok: true })
}))

/** One drive from set to SAN: everyone who had it, and what it carried. */
mediaRouter.get('/drives/:driveId', asyncHandler(async (req, res) => {
  const { post, projectId, userId } = actorOf(req)
  if (post.vendorId) throw new HttpError(403, 'Only the production can see a drive\'s history.')
  const driveId = id.parse(req.params.driveId)
  const [{ drive }, moves, rolls] = await Promise.all([
    loadDrive(projectId, driveId),
    fetchAll<MoveRow>((from, to) => adminClient.from('post_drive_moves').select(MOVE_COLUMNS).eq('project_id', projectId).eq('drive_id', driveId).order('number', { ascending: false }).range(from, to)),
    loadRolls(projectId),
  ])
  res.json({
    label: drive.label,
    moves: moves.map(move => ({
      ...toCustody(move, post, userId),
      // An earlier holder can be a vendor too, and the line does not say, so these are left out for OTT executives.
      from: hidesPeople(post) ? null : move.from_name,
      note: hidesPeople(post) ? '' : move.note,
      loggedBy: move.logged_by_name,
    })),
    rolls: rolls.filter(roll => roll.driveId === drive.id),
  })
}))

mediaRouter.post('/drives/:driveId/moves', requirePost('media', 'write'), asyncHandler(async (req, res) => {
  const actor = actorOf(req)
  const payload = moveSchema.parse(req.body)
  const { drive, custody } = await loadDrive(actor.projectId, String(req.params.driveId))
  if (payload.after !== (custody?.number ?? 0)) throw new HttpError(409, 'Someone else just logged this drive. Check where it is now and try again.')

  const next = {
    number: payload.after + 1,
    kind: payload.kind,
    from_name: custody?.to_name ?? null,
    location: payload.location || custody?.location || '',
    condition: payload.condition ?? custody?.condition ?? 'good',
    note: payload.note,
  }

  if (payload.kind === 'handover') {
    if (custody?.kind === 'retired') requireManager(actor.post)
    if (!payload.to) throw new HttpError(400, 'Choose who receives the drive.')
    const to = await resolveRecipient(actor.projectId, payload.to)
    // Taking a drive yourself, or handing it to someone without a login, is complete as logged.
    const confirmed = to.to_user_id === null || to.to_user_id === actor.userId
    await logMove(actor, drive.id, { ...next, ...to, confirmed, location: payload.location })
    await audit(actor, {
      ...DATA, action: 'handed over drive', entity: 'drive', entityId: drive.id, label: drive.label,
      details: { from: next.from_name ?? 'nobody', to: to.to_name, ...(payload.location && { location: payload.location }), condition: next.condition, ...(payload.note && { note: payload.note }) },
    })
    return res.status(201).json({ ok: true })
  }

  if (!custody) throw new HttpError(409, 'Log who has this drive first.')
  const holder = { to_user_id: custody.to_user_id, to_vendor_id: custody.to_vendor_id, to_name: custody.to_name }

  if (payload.kind === 'received') {
    if (custody.kind !== 'handover' || custody.confirmed) throw new HttpError(409, 'This drive is not waiting for anyone to confirm it.')
    if (custody.to_user_id !== actor.userId) requireManager(actor.post)
    await logMove(actor, drive.id, { ...next, ...holder, confirmed: true })
    await audit(actor, { ...DATA, action: 'confirmed receipt of drive', entity: 'drive', entityId: drive.id, label: drive.label, details: { holder: custody.to_name, condition: next.condition, ...(payload.note && { note: payload.note }) } })
    return res.status(201).json({ ok: true })
  }

  if (custody.kind === payload.kind || custody.kind === 'retired') throw new HttpError(409, `This drive is already ${custody.kind}.`)
  if (payload.kind === 'retired') {
    requireManager(actor.post)
    const waiting = (await loadRolls(actor.projectId)).filter(roll => roll.driveId === drive.id && roll.san.state !== 'verified').length
    if (waiting > 0) throw new HttpError(409, `${waiting === 1 ? '1 roll' : `${waiting} rolls`} on this drive ${waiting === 1 ? 'is' : 'are'} not verified on the SAN yet.`)
  } else if (!payload.note) {
    throw new HttpError(400, 'Say what happened and where the drive was last seen.')
  }
  await logMove(actor, drive.id, { ...next, ...holder, confirmed: custody.confirmed })
  await audit(actor, {
    ...DATA, action: payload.kind === 'missing' ? 'reported missing drive' : 'retired drive', entity: 'drive', entityId: drive.id, label: drive.label,
    details: { lastHolder: custody.to_name, ...(payload.note && { note: payload.note }) },
  })
  res.status(201).json({ ok: true })
}))

async function resolveRecipient(projectId: string, to: NonNullable<z.infer<typeof moveSchema>['to']>) {
  if (to.type === 'other') return { to_user_id: null, to_vendor_id: null, to_name: to.name }
  if (to.type === 'vendor') {
    const vendor = (await loadVendors(projectId)).find(item => item.id === to.id && item.type)
    if (!vendor) throw new HttpError(404, 'That vendor is not in Post Production.')
    return { to_user_id: null, to_vendor_id: vendor.id, to_name: vendor.name }
  }
  const member = (await loadMembers(projectId)).find(item => item.userId === to.id && item.post && !item.post.external)
  if (!member) throw new HttpError(404, 'That person is not on the post team.')
  return { to_user_id: member.userId, to_vendor_id: null, to_name: (await userNames([member.userId])).get(member.userId) ?? 'ProdSync User' }
}

// ─── Camera reports ──────────────────────────────────────────────────────────

const normalizeSceneToken = (value: string) => value.trim().toUpperCase().replace(/^SC\s*/i, '')

async function resolveRollScenes(projectId: string, sceneId: string | null | undefined, sceneIds: string[] | undefined) {
  const unique = [...new Set([...(sceneIds ?? []), ...(sceneId ? [sceneId] : [])])]
  if (unique.length === 0) return { sceneId: null as string | null, sceneIds: [] as string[], labels: [] as string[] }
  const { data, error } = await adminClient
    .from('script_scenes')
    .select('id, scene_number')
    .eq('project_id', projectId)
    .in('id', unique)
  if (error) throw error
  const found = (data ?? []) as Array<{ id: string; scene_number: string }>
  if (found.length !== unique.length) throw new HttpError(400, 'One of the linked script scenes no longer exists.')
  return {
    sceneId: unique[0] ?? null,
    sceneIds: unique,
    labels: found.map(item => item.scene_number),
  }
}

mediaRouter.get('/awaiting-ingest', asyncHandler(async (req, res) => {
  const { post, projectId } = actorOf(req)
  if (post.vendorId) return res.json({ scenes: [] })

  const [scenesRes, rolls] = await Promise.all([
    adminClient
      .from('script_scenes')
      .select('id, scene_number, slugline, int_ext, location_name, time_of_day, page_eighths, wrapped_at')
      .eq('project_id', projectId)
      .eq('status', 'wrapped')
      .order('wrapped_at', { ascending: false }),
    loadRolls(projectId),
  ])
  if (scenesRes.error) {
    if (isPostSchemaError(scenesRes.error)) return res.json({ scenes: [] })
    throw scenesRes.error
  }

  const coveredIds = new Set<string>()
  const coveredNumbers = new Set<string>()
  for (const roll of rolls) {
    if (roll.sceneId) coveredIds.add(roll.sceneId)
    for (const sid of roll.sceneIds) coveredIds.add(sid)
    for (const token of roll.scenes.split(/[,\s]+/)) {
      const normalized = normalizeSceneToken(token)
      if (normalized) coveredNumbers.add(normalized)
    }
  }

  const awaiting = ((scenesRes.data ?? []) as Array<{
    id: string
    scene_number: string
    slugline: string
    int_ext: string
    location_name: string | null
    time_of_day: string | null
    page_eighths: number | null
    wrapped_at: string | null
  }>)
    .filter(scene => !coveredIds.has(scene.id) && !coveredNumbers.has(normalizeSceneToken(scene.scene_number)))
    .map(scene => ({
      id: scene.id,
      sceneNumber: scene.scene_number,
      slugline: scene.slugline,
      intExt: scene.int_ext,
      locationName: scene.location_name,
      timeOfDay: scene.time_of_day,
      pageEighths: Math.max(1, Number(scene.page_eighths ?? 1)),
      wrappedAt: scene.wrapped_at,
    }))

  res.json({ scenes: awaiting })
}))

mediaRouter.get('/rolls', asyncHandler(async (req, res) => {
  const { post, projectId } = actorOf(req)
  if (post.vendorId) throw new HttpError(403, 'Camera reports are only for the production.')
  const { driveId, state, search, offset } = rollQuerySchema.parse(req.query)
  const term = search?.toLowerCase()
  const rolls = (await loadRolls(projectId)).filter(roll =>
    (!driveId || roll.driveId === driveId)
    && (!term || [roll.roll, roll.camera, roll.scenes].some(value => value.toLowerCase().includes(term)))
    && (state !== 'attention' || needsAttention(roll))
    && (state !== 'not_on_san' || roll.san.state !== 'verified')
    && (state !== 'not_on_lto' || roll.lto.state !== 'verified')
    && (state !== 'no_proxy' || roll.proxyStatus !== 'done'))
  res.json({ rolls: rolls.slice(offset, offset + PAGE), total: rolls.length })
}))

mediaRouter.post('/rolls', requirePost('media', 'write'), requireIdempotency('post:rolls:create'), asyncHandler(async (req, res) => {
  const actor = actorOf(req)
  const { check, sceneId, sceneIds, ...payload } = createRollSchema.parse(req.body)
  if (check) assertChecksum(check.algorithm, check.checksum)
  await assertDriveInUse(actor.projectId, payload.driveId)
  const linked = await resolveRollScenes(actor.projectId, sceneId, sceneIds)
  const scenesText = payload.scenes || linked.labels.join(', ')

  const baseInsert = {
    project_id: actor.projectId, roll: payload.roll, shoot_date: payload.shootDate, camera: payload.camera, scenes: scenesText,
    clip_count: payload.clipCount, size_gb: payload.sizeGb, notes: payload.notes, drive_id: payload.driveId,
    proxy_status: 'not_started', created_by: actor.userId, created_by_name: actor.name,
  }
  let insertRes = await adminClient
    .from('post_rolls')
    .insert({ ...baseInsert, scene_id: linked.sceneId, scene_ids: linked.sceneIds })
    .select('id')
    .single()
  if (insertRes.error && isPostSchemaError(insertRes.error)) {
    insertRes = await adminClient.from('post_rolls').insert(baseInsert).select('id').single()
  }
  const { data, error } = insertRes
  if (error || !data) throwDuplicate(error ?? {}, 'That card or roll is already logged on this project.')

  if (check) await logCheck(actor, data.id, { target: 'set', copy_label: '', matched: null, ...check })
  await audit(actor, { ...DATA, action: 'logged roll', entity: 'roll', entityId: data.id, label: payload.roll, details: { shootDate: payload.shootDate, ...(check && { checksum: `${check.algorithm.toUpperCase()} ${check.checksum}` }) } })
  if (linked.sceneIds.length > 0) await invalidateProjectScenesCache(actor.projectId)
  res.status(201).json({ id: data.id })
}))

const ROLL_FIELD_COLUMNS = {
  roll: 'roll', shootDate: 'shoot_date', camera: 'camera', scenes: 'scenes', clipCount: 'clip_count', sizeGb: 'size_gb', notes: 'notes', driveId: 'drive_id', proxyStatus: 'proxy_status',
} as const

mediaRouter.patch('/rolls/:rollId', requirePost('media', 'write'), asyncHandler(async (req, res) => {
  const actor = actorOf(req)
  const before = await loadRoll(actor.projectId, String(req.params.rollId))
  const payload = updateRollSchema.parse(req.body)
  const current = (key: keyof typeof ROLL_FIELD_COLUMNS) => (key === 'sizeGb' ? number(before.size_gb) : before[ROLL_FIELD_COLUMNS[key]])
  const changed = (Object.keys(ROLL_FIELD_COLUMNS) as Array<keyof typeof ROLL_FIELD_COLUMNS>).filter(key => payload[key] !== undefined && payload[key] !== current(key))
  const scenesChanged = payload.sceneId !== undefined || payload.sceneIds !== undefined
  if (changed.length === 0 && !scenesChanged) return res.json({ ok: true })
  if (changed.includes('driveId')) await assertDriveInUse(actor.projectId, payload.driveId)

  const linked = scenesChanged
    ? await resolveRollScenes(actor.projectId, payload.sceneId !== undefined ? payload.sceneId : before.scene_id, payload.sceneIds !== undefined ? payload.sceneIds : before.scene_ids ?? [])
    : null
  const updateBody: Record<string, unknown> = Object.fromEntries(changed.map(key => [ROLL_FIELD_COLUMNS[key], payload[key]]))
  if (linked) {
    updateBody.scene_id = linked.sceneId
    updateBody.scene_ids = linked.sceneIds
    if (payload.scenes === undefined && !before.scenes && linked.labels.length > 0) {
      updateBody.scenes = linked.labels.join(', ')
    }
  }

  let updateRes = await adminClient.from('post_rolls').update(updateBody)
    .eq('project_id', actor.projectId).eq('id', before.id).is('deleted_at', null).select('id')
  if (updateRes.error && isPostSchemaError(updateRes.error) && linked) {
    delete updateBody.scene_id
    delete updateBody.scene_ids
    updateRes = await adminClient.from('post_rolls').update(updateBody)
      .eq('project_id', actor.projectId).eq('id', before.id).is('deleted_at', null).select('id')
  }
  const { data, error } = updateRes
  if (error) throwDuplicate(error, 'That card or roll is already logged on this project.')
  if (!data?.length) throw new HttpError(404, 'That camera report line no longer exists.')

  const driveLabel = async (driveId: string | null | undefined) => (driveId ? (await loadDrive(actor.projectId, driveId)).drive.label : null)
  const details = Object.fromEntries(await Promise.all(changed.map(async key => (key === 'driveId'
    ? ['drive', { from: await driveLabel(before.drive_id), to: await driveLabel(payload.driveId) }]
    : [key, { from: current(key), to: payload[key] }]))))
  await audit(actor, { ...DATA, action: 'updated roll', entity: 'roll', entityId: before.id, label: payload.roll ?? before.roll, details })
  if (scenesChanged) await invalidateProjectScenesCache(actor.projectId)
  res.json({ ok: true })
}))

mediaRouter.delete('/rolls/:rollId', requirePost('media', 'write'), asyncHandler(async (req, res) => {
  const actor = actorOf(req)
  requireManager(actor.post)
  const roll = await loadRoll(actor.projectId, String(req.params.rollId))
  const { data, error } = await adminClient.from('post_rolls').update({ deleted_at: new Date().toISOString() })
    .eq('project_id', actor.projectId).eq('id', roll.id).is('deleted_at', null).select('id')
  if (error) throw error
  if (!data?.length) throw new HttpError(404, 'That camera report line no longer exists.')
  await audit(actor, { ...DATA, action: 'removed roll', entity: 'roll', entityId: roll.id, label: roll.roll })
  res.json({ ok: true })
}))

/** Every checksum logged for a roll, newest first. */
mediaRouter.get('/rolls/:rollId/checks', asyncHandler(async (req, res) => {
  const { post, projectId } = actorOf(req)
  if (post.vendorId) throw new HttpError(403, 'Camera reports are only for the production.')
  const roll = await loadRoll(projectId, String(req.params.rollId))
  const { data, error } = await adminClient.from('post_roll_checks').select(CHECK_COLUMNS)
    .eq('project_id', projectId).eq('roll_id', roll.id).order('seq', { ascending: false }).limit(200)
  if (error) throw error
  res.json({
    checks: ((data ?? []) as CheckRow[]).map(row => ({
      target: row.target, where: row.copy_label, algorithm: row.algorithm, checksum: row.checksum, matched: row.matched, loggedBy: row.logged_by_name, createdAt: row.created_at,
    })),
  })
}))

async function logCheck(actor: ReturnType<typeof actorOf>, rollId: string, check: Pick<CheckRow, 'target' | 'copy_label' | 'algorithm' | 'checksum' | 'matched'>) {
  const { error } = await adminClient.from('post_roll_checks')
    .insert({ ...check, project_id: actor.projectId, roll_id: rollId, logged_by: actor.userId, logged_by_name: actor.name })
  if (error) throw error
}

mediaRouter.post('/rolls/:rollId/checks', requirePost('media', 'write'), asyncHandler(async (req, res) => {
  const actor = actorOf(req)
  const payload = checkSchema.parse(req.body)
  assertChecksum(payload.algorithm, payload.checksum)
  const roll = await loadRoll(actor.projectId, String(req.params.rollId))
  const { data, error } = await adminClient.from('post_roll_checks_latest').select(CHECK_COLUMNS)
    .eq('project_id', actor.projectId).eq('roll_id', roll.id).eq('target', 'set').maybeSingle()
  if (error) throw error
  const set = data as CheckRow | null

  let where = ''
  if (payload.target === 'set') {
    // Changing it would turn every mismatch into a match, so crew cannot.
    if (set) requireManager(actor.post)
  } else {
    if (!set) throw new HttpError(400, 'Log the checksum taken on set first, so there is something to compare with.')
    if (set.algorithm !== payload.algorithm) throw new HttpError(400, `The checksum from set is ${set.algorithm.toUpperCase()}. Use the same kind.`)
    if (payload.target === 'lto') where = payload.tape ?? ''
    else if (payload.storageId) where = (await loadStorage(actor.projectId, payload.storageId)).name
    if (!where) throw new HttpError(400, payload.target === 'lto' ? 'Enter the tape\'s label.' : 'Choose the SAN volume.')
  }

  const matched = payload.target === 'set' ? null : set!.checksum === payload.checksum
  await logCheck(actor, roll.id, { target: payload.target, copy_label: where, algorithm: payload.algorithm, checksum: payload.checksum, matched })
  await audit(actor, {
    ...DATA,
    action: matched === null ? (set ? 'corrected the set checksum of roll' : 'logged the set checksum of roll') : matched ? 'verified roll' : 'found a checksum mismatch on roll',
    entity: 'roll', entityId: roll.id, label: roll.roll,
    details: { ...(where && { [payload.target === 'san' ? 'volume' : 'tape']: where }), checksum: set && matched === null ? { from: set.checksum, to: payload.checksum } : `${payload.algorithm.toUpperCase()} ${payload.checksum}` },
  })
  res.status(201).json({ matched })
}))

// ─── SAN storage ─────────────────────────────────────────────────────────────

async function loadStorage(projectId: string, storageId: string) {
  const { data, error } = await adminClient.from('post_storages').select(STORAGE_COLUMNS)
    .eq('project_id', projectId).eq('id', id.parse(storageId)).is('deleted_at', null).maybeSingle()
  if (error) throw error
  if (!data) throw new HttpError(404, 'That SAN volume no longer exists.')
  return data as { id: string; name: string; capacity_tb: number | string; used_tb: number | string }
}

function assertFits(usedTb: number, capacityTb: number) {
  if (usedTb > capacityTb) throw new HttpError(400, 'Used space cannot be more than the capacity.')
}

mediaRouter.post('/storages', requirePost('media', 'write'), requireIdempotency('post:storages:create'), asyncHandler(async (req, res) => {
  const actor = actorOf(req)
  requireManager(actor.post)
  const payload = storageSchema.parse(req.body)
  assertFits(payload.usedTb, payload.capacityTb)
  const { data, error } = await adminClient.from('post_storages').insert({
    project_id: actor.projectId, name: payload.name, capacity_tb: payload.capacityTb, used_tb: payload.usedTb, read_at: new Date().toISOString(), read_by_name: actor.name,
  }).select('id').single()
  if (error) throwDuplicate(error, 'This project already has a SAN volume with that name.')
  await audit(actor, { ...DATA, action: 'added SAN volume', entity: 'storage', entityId: data.id, label: payload.name, details: { capacityTb: payload.capacityTb, usedTb: payload.usedTb } })
  res.status(201).json({ id: data.id })
}))

mediaRouter.patch('/storages/:storageId', requirePost('media', 'write'), asyncHandler(async (req, res) => {
  const actor = actorOf(req)
  const row = await loadStorage(actor.projectId, String(req.params.storageId))
  const before = { name: row.name, capacityTb: Number(row.capacity_tb), usedTb: Number(row.used_tb) }
  const payload = storageSchema.partial().parse(req.body)
  const after = { ...before, ...payload }
  // The same number again is still a fresh reading; the name or capacity alone is not.
  const reading = payload.usedTb !== undefined
  const changed = (['name', 'capacityTb'] as const).filter(key => after[key] !== before[key])
  if (changed.length > 0) requireManager(actor.post)
  if (changed.length === 0 && !reading) return res.json({ ok: true })
  assertFits(after.usedTb, after.capacityTb)

  const { data, error } = await adminClient.from('post_storages').update({
    ...(changed.includes('name') && { name: after.name }),
    ...(changed.includes('capacityTb') && { capacity_tb: after.capacityTb }),
    ...(reading && { used_tb: after.usedTb, read_at: new Date().toISOString(), read_by_name: actor.name }),
  }).eq('project_id', actor.projectId).eq('id', row.id).is('deleted_at', null).select('id')
  // Someone else changed the other number in the meantime, and together they no longer fit.
  if (error?.code === '23514') throw new HttpError(409, 'Someone else just changed this volume. Reload and try again.')
  if (error) throwDuplicate(error, 'This project already has a SAN volume with that name.')
  if (!data?.length) throw new HttpError(404, 'That SAN volume no longer exists.')
  await audit(actor, {
    ...DATA, action: 'updated SAN volume', entity: 'storage', entityId: row.id, label: after.name,
    details: Object.fromEntries([...changed, ...(reading ? ['usedTb' as const] : [])].map(key => [key, { from: before[key], to: after[key] }])),
  })
  res.json({ ok: true })
}))

mediaRouter.delete('/storages/:storageId', requirePost('media', 'write'), asyncHandler(async (req, res) => {
  const actor = actorOf(req)
  requireManager(actor.post)
  const storage = await loadStorage(actor.projectId, String(req.params.storageId))
  const { data, error } = await adminClient.from('post_storages').update({ deleted_at: new Date().toISOString() })
    .eq('project_id', actor.projectId).eq('id', storage.id).is('deleted_at', null).select('id')
  if (error) throw error
  if (!data?.length) throw new HttpError(404, 'That SAN volume no longer exists.')
  await audit(actor, { ...DATA, action: 'removed SAN volume', entity: 'storage', entityId: storage.id, label: storage.name })
  res.json({ ok: true })
}))
