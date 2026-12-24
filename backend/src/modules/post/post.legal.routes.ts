import { Router } from 'express'
import { z } from 'zod'
import { adminClient } from '../../config/supabaseClient'
import { requireIdempotency } from '../../middleware/idempotency.middleware'
import { asyncHandler } from '../../utils/asyncHandler'
import { withExportGuard } from '../../utils/exportGuard'
import { removeFile, signedFileUrls, storeFile } from '../../utils/fileStorage'
import { HttpError } from '../../utils/httpError'
import {
  approvesClearances, CLEARANCE_KINDS, CLEARANCE_OPEN, CUE_USAGES, isExpired, known, managesClearance, opensLicences,
  type ClearanceStatus,
} from '../../utils/postDelivery'
import { hidesPeople, type PostAccess } from '../../utils/postRoles'
import { actorOf, audit, canHire, dateSchema, documentUpload, fetchAll, loadUnits, loadVendors, requirePost, sentDocument, throwConflict, toCsv } from './post.shared'

// Clearances, licences and music cue sheets: /api/projects/:projectId/post/legal
export const legalRouter = Router({ mergeParams: true })
legalRouter.use(requirePost('legal', 'read'))

const MAX_FILES = 20

const id = z.string().uuid()
const text = (max: number) => z.string().trim().max(max)
const clearanceFields = {
  unitId: id.nullable(),
  kind: z.string().refine(key => known(CLEARANCE_KINDS, key), 'Choose what is being cleared.'),
  title: text(200).min(1, 'Enter what is being cleared.'),
  licensor: text(200),
  usage: text(2000),
  expiresOn: dateSchema,
  vendorId: id.nullable(),
}
const createSchema = z.object({
  ...clearanceFields,
  unitId: clearanceFields.unitId.default(null),
  licensor: clearanceFields.licensor.default(''),
  usage: clearanceFields.usage.default(''),
  expiresOn: dateSchema.default(null),
  vendorId: clearanceFields.vendorId.default(null),
})
const updateSchema = z.object(clearanceFields).partial()
const decisionSchema = z.object({ action: z.enum(['submit', 'approve', 'reject', 'reopen']), version: z.number().int().min(0), note: text(4000).default('') })

const timeSchema = z.string().trim().regex(/^\d{2}:[0-5]\d:[0-5]\d$/, 'Write times as HH:MM:SS.')
const cueFields = {
  startsAt: timeSchema,
  endsAt: timeSchema,
  title: text(200).min(1, 'Enter the title of the music.'),
  composer: text(300),
  publisher: text(300),
  usage: z.string().refine(key => known(CUE_USAGES, key), 'Choose how the music is used.'),
  clearanceId: id.nullable(),
}
const createCueSchema = z.object({ unitId: id, ...cueFields, composer: cueFields.composer.default(''), publisher: cueFields.publisher.default(''), clearanceId: cueFields.clearanceId.default(null) })
const updateCueSchema = z.object(cueFields).partial()

interface ClearanceRow {
  id: string
  unit_id: string | null
  kind: string
  title: string
  licensor: string
  usage: string
  expires_on: string | null
  vendor_id: string | null
  status: ClearanceStatus
  version: number
  submitted_by: string | null
  decided_by_name: string | null
  decided_at: string | null
  decision_note: string
}
interface FileRow {
  id: string
  clearance_id: string
  name: string
  storage_path: string
  size_bytes: number
  vendor_id: string | null
  uploaded_by: string | null
  uploaded_by_name: string
  created_at: string
}
interface CueRow {
  id: string
  unit_id: string
  starts_at: string
  ends_at: string
  title: string
  composer: string
  publisher: string
  usage: string
  clearance_id: string | null
}

const COLUMNS = 'id, unit_id, kind, title, licensor, usage, expires_on, vendor_id, status, version, submitted_by, decided_by_name, decided_at, decision_note'
const FILE_COLUMNS = 'id, clearance_id, name, storage_path, size_bytes, vendor_id, uploaded_by, uploaded_by_name, created_at'
const CUE_COLUMNS = 'id, unit_id, starts_at, ends_at, title, composer, publisher, usage, clearance_id'
const FIELD_COLUMNS = { unitId: 'unit_id', kind: 'kind', title: 'title', licensor: 'licensor', usage: 'usage', expiresOn: 'expires_on', vendorId: 'vendor_id' } as const
const CUE_COLUMN_OF = { startsAt: 'starts_at', endsAt: 'ends_at', title: 'title', composer: 'composer', publisher: 'publisher', usage: 'usage', clearanceId: 'clearance_id' } as const

const loadClearances = (projectId: string, vendorId: string | null = null) => fetchAll<ClearanceRow>((from, to) => {
  const query = adminClient.from('post_clearances').select(COLUMNS).eq('project_id', projectId).is('deleted_at', null)
  return (vendorId ? query.eq('vendor_id', vendorId) : query).order('created_at').order('id').range(from, to)
})

async function loadClearance(projectId: string, post: PostAccess, clearanceId: unknown) {
  const { data, error } = await adminClient.from('post_clearances').select(COLUMNS)
    .eq('project_id', projectId).eq('id', id.parse(clearanceId)).is('deleted_at', null).maybeSingle()
  if (error) throw error
  const row = data as ClearanceRow | null
  if (!row || (post.tier === 'vendor' && row.vendor_id !== post.vendorId)) throw new HttpError(404, 'That clearance was not found.')
  return row
}

/** A vendor's documents are for that vendor and the production. When the item moves on, the next vendor does not get them. */
const loadFiles = (projectId: string, post: PostAccess, clearanceId?: string) => fetchAll<FileRow>((from, to) => {
  let query = adminClient.from('post_clearance_files').select(FILE_COLUMNS).eq('project_id', projectId)
  if (clearanceId) query = query.eq('clearance_id', clearanceId)
  if (post.vendorId) query = query.eq('vendor_id', post.vendorId)
  return query.order('created_at').order('id').range(from, to)
})

const canAddFiles = (post: PostAccess, row: ClearanceRow) =>
  managesClearance(post, row.kind) || (post.tier === 'vendor' && Boolean(post.vendorId) && row.vendor_id === post.vendorId)

const isHidden = (post: PostAccess) => post.tier === 'vendor' || hidesPeople(post)
/** Everything a clearance is shown with. Loaded next to the clearances, not after them. */
async function loadContext(projectId: string, post: PostAccess) {
  const [units, vendors] = await Promise.all([loadUnits(projectId), isHidden(post) ? [] : loadVendors(projectId)])
  return { units, vendors }
}

function present(post: PostAccess, userId: string, rows: ClearanceRow[], files: FileRow[], { units, vendors }: Awaited<ReturnType<typeof loadContext>>) {
  const hidden = isHidden(post)
  const unitLabels = new Map(units.map(unit => [unit.id, unit.label] as const))
  const vendorNames = new Map(vendors.map(vendor => [vendor.id, vendor.name] as const))
  return rows.map(row => {
    const own = files.filter(file => file.clearance_id === row.id)
    const manages = managesClearance(post, row.kind)
    const open = CLEARANCE_OPEN.includes(row.status)
    const ownWork = row.submitted_by === userId || own.some(file => file.uploaded_by === userId)
    const judges = approvesClearances(post) && row.status === 'submitted'
    return {
      id: row.id,
      unitId: row.unit_id,
      unitLabel: row.unit_id ? unitLabels.get(row.unit_id) ?? null : null,
      kind: row.kind,
      kindTitle: CLEARANCE_KINDS[row.kind]?.title ?? row.kind,
      title: row.title,
      licensor: row.licensor,
      usage: row.usage,
      expiresOn: row.expires_on,
      expired: isExpired(row),
      status: row.status,
      version: row.version,
      fileCount: own.length,
      decision: row.decided_at ? { by: post.tier === 'vendor' ? null : row.decided_by_name, at: row.decided_at, note: row.decision_note } : null,
      ...(!hidden && { vendorId: row.vendor_id, vendorName: row.vendor_id ? vendorNames.get(row.vendor_id) ?? 'Former vendor' : null }),
      canManage: manages,
      canAddFiles: open && canAddFiles(post, row),
      canSubmit: open && manages,
      canJudge: judges && !ownWork,
      ownWork: judges && ownWork,
      canReopen: !open && manages,
    }
  })
}

legalRouter.get('/clearances', asyncHandler(async (req, res) => {
  const { post, projectId, userId } = actorOf(req)
  // ponytail: reads the whole list, which the page filters. A feature has a few hundred clearances.
  const [rows, files, context] = await Promise.all([loadClearances(projectId, post.vendorId), loadFiles(projectId, post), loadContext(projectId, post)])
  const { units, vendors } = context
  const kinds = Object.entries(CLEARANCE_KINDS).filter(([key]) => managesClearance(post, key)).map(([key, { title }]) => ({ key, title }))
  res.json({
    clearances: present(post, userId, rows, files, context),
    units: post.tier === 'vendor' ? units.filter(unit => rows.some(row => row.unit_id === unit.id)) : units,
    /** The kinds this person may add. */
    kinds,
    vendors: kinds.length > 0 ? vendors.filter(vendor => canHire(post, vendor.type)).map(({ id: vendorId, name }) => ({ id: vendorId, name })) : [],
  })
}))

async function checkLinks(projectId: string, post: PostAccess, links: { unitId?: string | null; vendorId?: string | null }) {
  const [units, vendors] = await Promise.all([links.unitId ? loadUnits(projectId) : [], links.vendorId ? loadVendors(projectId) : []])
  if (links.unitId && !units.some(unit => unit.id === links.unitId)) throw new HttpError(400, 'That episode or reel no longer exists.')
  if (links.vendorId && !vendors.some(vendor => vendor.id === links.vendorId && canHire(post, vendor.type))) throw new HttpError(400, 'Choose a vendor who works in Post Production for your department.')
}

const about = (row: { kind: string; title: string }) => ({ area: 'legal' as const, department: CLEARANCE_KINDS[row.kind]?.department ?? null, entity: 'clearance', label: row.title })

legalRouter.post('/clearances', requirePost('legal', 'write'), requireIdempotency('post:clearances:create'), asyncHandler(async (req, res) => {
  const actor = actorOf(req)
  const payload = createSchema.parse(req.body)
  if (!managesClearance(actor.post, payload.kind)) throw new HttpError(403, 'Your role does not cover this kind of clearance.')
  await checkLinks(actor.projectId, actor.post, payload)
  const { data, error } = await adminClient.from('post_clearances').insert({
    project_id: actor.projectId, unit_id: payload.unitId, kind: payload.kind, title: payload.title, licensor: payload.licensor, usage: payload.usage,
    expires_on: payload.expiresOn, vendor_id: payload.vendorId, status: 'needed', version: 0, submitted_by: null, decision_note: '', created_by: actor.userId,
  }).select('id').single()
  if (error) throw error
  await audit(actor, { ...about(payload), action: 'added', entityId: data.id, details: { kind: CLEARANCE_KINDS[payload.kind].title } })
  res.status(201).json({ id: data.id })
}))

legalRouter.get('/clearances/:clearanceId', asyncHandler(async (req, res) => {
  const { post, projectId, userId } = actorOf(req)
  const clearanceId = id.parse(req.params.clearanceId)
  // Side by side: when the clearance is not theirs to see, the first of these throws and the rest is never sent.
  const [row, files, context] = await Promise.all([loadClearance(projectId, post, clearanceId), loadFiles(projectId, post, clearanceId), loadContext(projectId, post)])
  const opens = opensLicences(post, row.kind)
  const urls = opens ? await signedFileUrls(files.map(file => file.storage_path)) : new Map<string, string>()
  const [clearance] = present(post, userId, [row], files, context)
  res.json({
    clearance,
    opensFiles: opens,
    files: opens ? files.map(file => ({
      id: file.id, name: file.name, size: file.size_bytes, url: urls.get(file.storage_path) ?? null, uploadedBy: file.uploaded_by_name, createdAt: file.created_at,
      canRemove: clearance.canAddFiles,
    })) : [],
  })
}))

const LOCKED = 'This is with S&P or already cleared. Reopen it first.'

legalRouter.patch('/clearances/:clearanceId', requirePost('legal', 'write'), asyncHandler(async (req, res) => {
  const actor = actorOf(req)
  const row = await loadClearance(actor.projectId, actor.post, req.params.clearanceId)
  const payload = updateSchema.parse(req.body)
  if (!managesClearance(actor.post, row.kind) || (payload.kind && !managesClearance(actor.post, payload.kind))) throw new HttpError(403, 'Your role does not cover this kind of clearance.')
  const changed = (Object.keys(FIELD_COLUMNS) as Array<keyof typeof FIELD_COLUMNS>).filter(key => payload[key] !== undefined && payload[key] !== row[FIELD_COLUMNS[key]])
  if (changed.length === 0) return res.json({ ok: true })
  if (!CLEARANCE_OPEN.includes(row.status)) throw new HttpError(409, LOCKED)
  await checkLinks(actor.projectId, actor.post, { ...(changed.includes('unitId') && { unitId: payload.unitId }), ...(changed.includes('vendorId') && { vendorId: payload.vendorId }) })

  const { data, error } = await adminClient.from('post_clearances').update({
    ...Object.fromEntries(changed.map(key => [FIELD_COLUMNS[key], payload[key]])),
    // Why one vendor was sent back is not the next one's business. The audit trail keeps it.
    ...(changed.includes('vendorId') && { decided_at: null, decided_by_name: null, decision_note: '' }),
  })
    .eq('project_id', actor.projectId).eq('id', row.id).is('deleted_at', null).in('status', CLEARANCE_OPEN).select('id')
  if (error) throw error
  if (!data?.length) throw new HttpError(409, 'Someone else just changed this. Reload and try again.')

  const [units, vendors] = await Promise.all([changed.includes('unitId') ? loadUnits(actor.projectId) : [], changed.includes('vendorId') ? loadVendors(actor.projectId) : []])
  const show = (key: keyof typeof FIELD_COLUMNS, value: string | null | undefined) => {
    if (key === 'unitId') return value ? units.find(unit => unit.id === value)?.label ?? 'a removed item' : 'the whole project'
    if (!value) return null
    if (key === 'vendorId') return vendors.find(vendor => vendor.id === value)?.name ?? 'a former vendor'
    return key === 'kind' ? CLEARANCE_KINDS[value]?.title ?? value : value
  }
  await audit(actor, {
    ...about({ kind: payload.kind ?? row.kind, title: payload.title ?? row.title }), action: 'updated', entityId: row.id,
    details: Object.fromEntries(changed.map(key => [({ unitId: 'episodeOrReel', vendorId: 'vendor' } as Record<string, string>)[key] ?? key, { from: show(key, row[FIELD_COLUMNS[key]]), to: show(key, payload[key]) }])),
  })
  res.json({ ok: true })
}))

legalRouter.delete('/clearances/:clearanceId', requirePost('legal', 'write'), asyncHandler(async (req, res) => {
  const actor = actorOf(req)
  const row = await loadClearance(actor.projectId, actor.post, req.params.clearanceId)
  if (!managesClearance(actor.post, row.kind)) throw new HttpError(403, 'Your role does not cover this kind of clearance.')
  // A licence that was granted is evidence, and removing one under review would hide it from S&P.
  if (!CLEARANCE_OPEN.includes(row.status)) throw new HttpError(409, LOCKED)
  const { data, error } = await adminClient.from('post_clearances').update({ deleted_at: new Date().toISOString() })
    .eq('project_id', actor.projectId).eq('id', row.id).is('deleted_at', null).in('status', CLEARANCE_OPEN).select('id')
  if (error) throw error
  if (!data?.length) throw new HttpError(409, 'Someone else just changed this. Reload and try again.')
  await audit(actor, { ...about(row), action: 'removed', entityId: row.id })
  res.json({ ok: true })
}))

const CLEARANCE_DECISIONS = {
  submit: { from: CLEARANCE_OPEN, to: 'submitted', action: 'submitted to S&P:' },
  approve: { from: ['submitted'], to: 'cleared', action: 'cleared' },
  reject: { from: ['submitted'], to: 'rejected', action: 'rejected' },
  reopen: { from: ['submitted', 'cleared'], to: 'needed', action: 'reopened' },
} as const

legalRouter.post('/clearances/:clearanceId/decision', asyncHandler(async (req, res) => {
  const actor = actorOf(req)
  const { action, version, note } = decisionSchema.parse(req.body)
  const row = await loadClearance(actor.projectId, actor.post, req.params.clearanceId)
  const judging = action === 'approve' || action === 'reject'
  if (judging ? !approvesClearances(actor.post) : !managesClearance(actor.post, row.kind)) throw new HttpError(403, 'Your Post Production role does not allow this.')

  const files = await loadFiles(actor.projectId, actor.post, row.id)
  if (judging && (row.submitted_by === actor.userId || files.some(file => file.uploaded_by === actor.userId))) {
    throw new HttpError(403, 'You submitted this or added its documents yourself. Someone else has to approve it.')
  }
  const rule = CLEARANCE_DECISIONS[action]
  if (version !== row.version || !(rule.from as readonly string[]).includes(row.status)) throw new HttpError(409, 'This changed while you had it open. Look at it again, then decide.')
  if ((action === 'reject' || action === 'reopen') && !note) throw new HttpError(400, action === 'reject' ? 'Say what is wrong.' : 'Say why it is being reopened.')
  if (action === 'submit' && files.length === 0 && row.kind !== 'compliance') throw new HttpError(400, 'Add the licence or release first.')
  if (action === 'approve' && isExpired(row)) throw new HttpError(409, 'This licence has expired.')

  const { data, error } = await adminClient.from('post_clearances').update({
    status: rule.to,
    ...(action === 'submit'
      ? { version: row.version + 1, submitted_by: actor.userId, decided_at: null, decided_by_name: null, decision_note: '' }
      : { decided_at: new Date().toISOString(), decided_by_name: actor.name, decision_note: note }),
  }).eq('project_id', actor.projectId).eq('id', row.id).eq('status', row.status).eq('version', row.version).is('deleted_at', null).select('id')
  if (error) throw error
  if (!data?.length) throw new HttpError(409, 'Someone else just changed this. Reload and try again.')
  await audit(actor, {
    ...about(row), action: rule.action, entityId: row.id,
    details: { ...(files.length > 0 && { documents: files.map(file => file.name).join(', ') }), ...(row.expires_on && { expires: row.expires_on }), ...(note && { note }) },
  })
  res.json({ ok: true })
}))

/** Decides who may send a file before any of it is read. */
const gateLicence = asyncHandler(async (req, _res, next) => {
  const { post, projectId } = actorOf(req)
  const row = await loadClearance(projectId, post, req.params.clearanceId)
  if (!canAddFiles(post, row)) throw new HttpError(403, 'You cannot add documents to this clearance.')
  if (!CLEARANCE_OPEN.includes(row.status)) throw new HttpError(409, LOCKED)
  if ((await loadFiles(projectId, post, row.id)).length >= MAX_FILES) throw new HttpError(409, `A clearance holds at most ${MAX_FILES} documents.`)
  next()
})

legalRouter.post('/clearances/:clearanceId/files', gateLicence, requireIdempotency('post:clearances:file'), documentUpload, asyncHandler(async (req, res) => {
  const actor = actorOf(req)
  const document = sentDocument(req)
  if (!document) throw new HttpError(400, 'Choose a file.')
  const { file, name } = document
  const row = await loadClearance(actor.projectId, actor.post, req.params.clearanceId)

  const { storagePath } = await storeFile(actor.projectId, 'post-licences', file)
  const { data, error } = await adminClient.from('post_clearance_files').insert({
    project_id: actor.projectId, clearance_id: row.id, name, storage_path: storagePath, size_bytes: file.size,
    vendor_id: actor.post.vendorId, uploaded_by: actor.userId, uploaded_by_name: actor.name,
  }).select('id').single()
  if (error) {
    await removeFile(storagePath)
    throwConflict(error)
  }
  await audit(actor, { ...about(row), action: 'added a document to', entityId: row.id, details: { document: name } })
  res.status(201).json({ id: data.id })
}))

legalRouter.delete('/clearances/:clearanceId/files/:fileId', asyncHandler(async (req, res) => {
  const actor = actorOf(req)
  const row = await loadClearance(actor.projectId, actor.post, req.params.clearanceId)
  if (!canAddFiles(actor.post, row)) throw new HttpError(403, 'You cannot remove documents from this clearance.')
  if (!CLEARANCE_OPEN.includes(row.status)) throw new HttpError(409, LOCKED)
  const file = (await loadFiles(actor.projectId, actor.post, row.id)).find(item => item.id === id.parse(req.params.fileId))
  if (!file) throw new HttpError(404, 'That document was not found.')
  const { data, error } = await adminClient.from('post_clearance_files').delete().eq('project_id', actor.projectId).eq('id', file.id).select('id')
  if (error) throwConflict(error)
  if (!data?.length) throw new HttpError(404, 'That document was not found.')
  await removeFile(file.storage_path)
  await audit(actor, { ...about(row), action: 'removed a document from', entityId: row.id, details: { document: file.name } })
  res.json({ ok: true })
}))

// ─── Cue sheets ──────────────────────────────────────────────────────────────

const MUSIC = { area: 'legal', department: 'music', entity: 'music cue' } as const

/** A cue sheet lists other people's music and rights, so vendors do not get it. */
legalRouter.use('/cues', (req, _res, next) => next(actorOf(req).post.tier === 'vendor' ? new HttpError(403, 'Your Post Production role does not allow this.') : undefined))

const seconds = (time: string) => time.split(':').reduce((total, part) => total * 60 + Number(part), 0)
const duration = (cue: { starts_at: string; ends_at: string }) => {
  const length = seconds(cue.ends_at) - seconds(cue.starts_at)
  return [length / 3600, (length / 60) % 60, length % 60].map(part => String(Math.floor(part)).padStart(2, '0')).join(':')
}

const loadCues = (projectId: string, unitId: string) => fetchAll<CueRow>((from, to) => adminClient.from('post_cues').select(CUE_COLUMNS)
  .eq('project_id', projectId).eq('unit_id', unitId).order('starts_at').order('id').range(from, to))

async function loadCue(projectId: string, cueId: unknown) {
  const { data, error } = await adminClient.from('post_cues').select(CUE_COLUMNS).eq('project_id', projectId).eq('id', id.parse(cueId)).maybeSingle()
  if (error) throw error
  if (!data) throw new HttpError(404, 'That cue was not found.')
  return data as CueRow
}

const requireMusic = (post: PostAccess) => {
  if (!managesClearance(post, 'music')) throw new HttpError(403, 'Only the Music Supervisor and the Post admins write cue sheets.')
}
const assertOrder = (startsAt: string, endsAt: string) => {
  if (endsAt <= startsAt) throw new HttpError(400, 'The music has to end after it starts.')
}

async function loadCueUnit(projectId: string, unitId: unknown) {
  const unit = (await loadUnits(projectId)).find(item => item.id === id.parse(unitId))
  if (!unit) throw new HttpError(404, 'That episode or reel no longer exists.')
  return unit
}

/** A licence for one episode says nothing about another. */
const covers = (clearance: { unit_id: string | null }, unitId: string) => !clearance.unit_id || clearance.unit_id === unitId

async function checkMusic(projectId: string, unitId: string, clearanceId: string | null | undefined) {
  if (!clearanceId) return
  const { data, error } = await adminClient.from('post_clearances').select('id, unit_id').eq('project_id', projectId).eq('id', clearanceId).eq('kind', 'music').is('deleted_at', null).maybeSingle()
  if (error) throw error
  if (!data) throw new HttpError(400, 'That music clearance no longer exists.')
  if (!covers(data as { unit_id: string | null }, unitId)) throw new HttpError(400, 'That clearance does not cover this episode or reel.')
}

legalRouter.get('/cues', asyncHandler(async (req, res) => {
  const { post, projectId } = actorOf(req)
  const unitId = id.parse(req.query.unitId)
  const [unit, cues, clearances] = await Promise.all([loadCueUnit(projectId, unitId), loadCues(projectId, unitId), loadClearances(projectId)])
  const music = new Map(clearances.filter(row => row.kind === 'music' && covers(row, unit.id)).map(row => [row.id, row] as const))
  const canEdit = managesClearance(post, 'music')
  res.json({
    canEdit,
    clearances: canEdit ? [...music.values()].map(row => ({ id: row.id, title: row.title })) : [],
    cues: cues.map(cue => {
      const clearance = music.get(cue.clearance_id ?? '')
      const expired = clearance ? isExpired(clearance) : false
      const clearanceStatus: 'cleared' | 'with_sp' | 'expired' | 'not_cleared' = !clearance
        ? 'not_cleared'
        : expired
          ? 'expired'
          : clearance.status === 'cleared'
            ? 'cleared'
            : clearance.status === 'submitted'
              ? 'with_sp'
              : 'not_cleared'
      return {
        id: cue.id, startsAt: cue.starts_at, endsAt: cue.ends_at, duration: duration(cue), title: cue.title, composer: cue.composer, publisher: cue.publisher,
        usage: cue.usage, usageTitle: CUE_USAGES[cue.usage] ?? cue.usage, clearanceId: clearance?.id ?? null,
        clearanceTitle: clearance?.title ?? null,
        clearanceStatus,
        cleared: clearance ? clearance.status === 'cleared' && !expired : null,
      }
    }),
  })
}))

legalRouter.get('/cues/export', asyncHandler(async (req, res) => {
  const actor = actorOf(req)
  const unit = await loadCueUnit(actor.projectId, req.query.unitId)
  const cues = await withExportGuard(actor.userId, () => loadCues(actor.projectId, unit.id))
  await audit(actor, { ...MUSIC, action: 'exported the cue sheet for', entity: 'cue sheet', entityId: unit.id, label: unit.label, details: { cues: cues.length } })
  res.setHeader('Content-Type', 'text/csv; charset=utf-8')
  res.setHeader('Content-Disposition', 'attachment; filename="cue-sheet.csv"')
  res.send(toCsv([
    ['Cue', 'Title', 'Composer', 'Publisher', 'Usage', 'Time in', 'Time out', 'Duration', 'Episode or reel'],
    ...cues.map((cue, index) => [String(index + 1), cue.title, cue.composer, cue.publisher, CUE_USAGES[cue.usage] ?? cue.usage, cue.starts_at, cue.ends_at, duration(cue), unit.label]),
  ]))
}))

legalRouter.post('/cues', requireIdempotency('post:cues:create'), asyncHandler(async (req, res) => {
  const actor = actorOf(req)
  requireMusic(actor.post)
  const payload = createCueSchema.parse(req.body)
  assertOrder(payload.startsAt, payload.endsAt)
  const [unit] = await Promise.all([loadCueUnit(actor.projectId, payload.unitId), checkMusic(actor.projectId, payload.unitId, payload.clearanceId)])
  const { data, error } = await adminClient.from('post_cues').insert({
    project_id: actor.projectId, unit_id: unit.id, starts_at: payload.startsAt, ends_at: payload.endsAt, title: payload.title, composer: payload.composer,
    publisher: payload.publisher, usage: payload.usage, clearance_id: payload.clearanceId,
  }).select('id').single()
  if (error) throw error
  await audit(actor, { ...MUSIC, action: 'added', entityId: data.id, label: payload.title, details: { for: unit.label, from: payload.startsAt, until: payload.endsAt } })
  res.status(201).json({ id: data.id })
}))

legalRouter.patch('/cues/:cueId', asyncHandler(async (req, res) => {
  const actor = actorOf(req)
  requireMusic(actor.post)
  const cue = await loadCue(actor.projectId, req.params.cueId)
  const payload = updateCueSchema.parse(req.body)
  const changed = (Object.keys(CUE_COLUMN_OF) as Array<keyof typeof CUE_COLUMN_OF>).filter(key => payload[key] !== undefined && payload[key] !== cue[CUE_COLUMN_OF[key]])
  if (changed.length === 0) return res.json({ ok: true })
  assertOrder(payload.startsAt ?? cue.starts_at, payload.endsAt ?? cue.ends_at)
  if (changed.includes('clearanceId')) await checkMusic(actor.projectId, cue.unit_id, payload.clearanceId)
  const { data, error } = await adminClient.from('post_cues').update(Object.fromEntries(changed.map(key => [CUE_COLUMN_OF[key], payload[key]])))
    .eq('project_id', actor.projectId).eq('id', cue.id).select('id')
  // Someone else moved the other end at the same moment.
  if (error?.code === '23514') throw new HttpError(409, 'Someone else just changed this cue. Reload and try again.')
  if (error) throw error
  if (!data?.length) throw new HttpError(404, 'That cue was not found.')
  await audit(actor, {
    ...MUSIC, action: 'updated', entityId: cue.id, label: payload.title ?? cue.title,
    details: Object.fromEntries(changed.map(key => (key === 'clearanceId' ? ['clearance', payload.clearanceId ? 'linked' : 'unlinked'] : [key, { from: cue[CUE_COLUMN_OF[key]], to: payload[key] }]))),
  })
  res.json({ ok: true })
}))

legalRouter.delete('/cues/:cueId', asyncHandler(async (req, res) => {
  const actor = actorOf(req)
  requireMusic(actor.post)
  const cue = await loadCue(actor.projectId, req.params.cueId)
  const { data, error } = await adminClient.from('post_cues').delete().eq('project_id', actor.projectId).eq('id', cue.id).select('id')
  if (error) throw error
  if (!data?.length) throw new HttpError(404, 'That cue was not found.')
  await audit(actor, { ...MUSIC, action: 'removed', entityId: cue.id, label: cue.title, details: { from: cue.starts_at, until: cue.ends_at, composer: cue.composer, publisher: cue.publisher } })
  res.json({ ok: true })
}))
