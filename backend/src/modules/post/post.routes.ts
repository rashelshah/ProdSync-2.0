import { createHash, randomBytes } from 'node:crypto'
import { Router } from 'express'
import { z } from 'zod'
import { adminClient } from '../../config/supabaseClient'
import { authMiddleware } from '../../middleware/auth.middleware'
import { requireIdempotency } from '../../middleware/idempotency.middleware'
import { postAccessMiddleware } from '../../middleware/projectAccess.middleware'
import { inviteRateLimiter } from '../../middleware/rateLimit.middleware'
import { revokeProjectRealtime } from '../../realtime/socket'
import { getProjectAccess } from '../../services/project-access.service'
import { asyncHandler } from '../../utils/asyncHandler'
import { withExportGuard } from '../../utils/exportGuard'
import { HttpError } from '../../utils/httpError'
import {
  canAssignPostRole, canPost, countsTowardProjectLimit, getPostRole, hidesPeople, visibleAuthor, POST_AREAS, POST_ROLES, postCan, resolvePostAccess,
  type PostAccess, type PostAction, type PostArea,
} from '../../utils/postRoles'
import { formatPostUnitTitle, getPostFormatMeta, PRODUCTION_FORMATS } from '../../utils/postFormats'
import { getRoleDefinition, resolveProjectRole } from '../../utils/projectRoles'
import { assertProjectSlot } from '../projects/projects.routes'
import { postCache, postChanged } from './post.cache'
import { deliveryRouter } from './post.delivery.routes'
import { financeRouter } from './post.finance.routes'
import { legalRouter } from './post.legal.routes'
import { mediaRouter } from './post.media.routes'
import { overheadsRouter } from './post.overheads.routes'
import { pipelineRouter } from './post.pipeline.routes'
import { actorOf, audit, dateSchema, fetchAll, toCsv, loadMembers, loadPostVendor, loadProjectFormat, loadVendors, requirePost, userNames } from './post.shared'
import { sumMoney } from '../../utils/money'
import { LIVE_INVOICES } from '../../utils/postFinance'

const INVITE_DAYS = 7
const AUDIT_PAGE = 100

const AREAS = Object.keys(POST_AREAS) as [PostArea, ...PostArea[]]
const areaSchema = z.enum(AREAS)
const roleKeySchema = z.string().refine(key => Boolean(getPostRole(key)), 'Choose a Post Production role.')
const vendorTypeSchema = roleKeySchema.refine(key => getPostRole(key)?.tier === 'vendor', 'Choose a vendor type.')
const unitFields = {
  kind: z.enum(['episode', 'reel']),
  number: z.coerce.number().int().min(1).max(999),
  title: z.string().trim().max(200),
  pictureLockDate: dateSchema,
  finishingDate: dateSchema,
  deliveryDate: dateSchema,
}
const createUnitSchema = z.object({
  ...unitFields,
  title: unitFields.title.default(''),
  pictureLockDate: dateSchema.default(null),
  finishingDate: dateSchema.default(null),
  deliveryDate: dateSchema.default(null),
})
const updateUnitSchema = z.object(unitFields).partial()
const assignSchema = z.object({ userId: z.string().uuid(), postRole: roleKeySchema })
const inviteSchema = z.object({ postRole: roleKeySchema, vendorId: z.string().uuid().nullish() })
const vendorSchema = z.object({
  type: vendorTypeSchema,
  vendorId: z.string().uuid().nullish(),
  name: z.string().trim().min(1).max(160).nullish(),
}).refine(value => value.vendorId || value.name, 'Enter the vendor\'s name.')
const flagSchema = z.object({
  area: areaSchema.nullish(),
  auditLogId: z.string().uuid().nullish(),
  note: z.string().trim().min(3, 'Describe the discrepancy.').max(2000),
}).refine(value => value.area || value.auditLogId, 'Choose what this flag is about.')
const resolveSchema = z.object({ note: z.string().trim().min(3, 'Say how it was resolved.').max(2000) })
const formatSchema = z.object({ productionFormat: z.enum(PRODUCTION_FORMATS) })
const auditQuerySchema = z.object({ area: areaSchema.optional(), offset: z.coerce.number().int().min(0).default(0) })

interface UnitRow {
  id: string
  kind: 'episode' | 'reel'
  number: number
  title: string
  picture_lock_date: string | null
  finishing_date: string | null
  delivery_date: string | null
}

interface AuditRow {
  id: string
  actor_name: string
  actor_role: string
  area: PostArea
  department: string | null
  action: string
  entity: string
  entity_label: string
  details: Record<string, unknown>
  created_at: string
}

const UNIT_FIELD_COLUMNS = {
  kind: 'kind', number: 'number', title: 'title',
  pictureLockDate: 'picture_lock_date', finishingDate: 'finishing_date', deliveryDate: 'delivery_date',
} as const
const UNIT_COLUMNS = 'id, kind, number, title, picture_lock_date, finishing_date, delivery_date'
const AUDIT_COLUMNS = 'id, actor_name, actor_role, area, department, action, entity, entity_label, details, created_at'

function toUnit(row: UnitRow) {
  return {
    id: row.id,
    kind: row.kind,
    number: row.number,
    title: row.title,
    pictureLockDate: row.picture_lock_date,
    finishingDate: row.finishing_date,
    deliveryDate: row.delivery_date,
  }
}

const DATES_OUT_OF_ORDER = 'Dates must run in order: picture lock, finishing, then delivery.'

function assertDatesInOrder(unit: Pick<ReturnType<typeof toUnit>, 'pictureLockDate' | 'finishingDate' | 'deliveryDate'>) {
  const dates = [unit.pictureLockDate, unit.finishingDate, unit.deliveryDate].filter((date): date is string => Boolean(date))
  if (dates.some((date, index) => index > 0 && date < dates[index - 1])) {
    throw new HttpError(400, DATES_OUT_OF_ORDER)
  }
}

function throwUnitError(error: { code?: string }): never {
  if (error.code === '23505') throw new HttpError(409, 'That number is already used on this project.')
  // Two people changed different dates at the same moment.
  if (error.code === '23514') throw new HttpError(400, DATES_OUT_OF_ORDER)
  throw error
}

const UNIT_GONE = 'That episode or reel no longer exists.'

async function loadUnit(projectId: string, unitId: string) {
  const { data, error } = await adminClient
    .from('post_units').select(UNIT_COLUMNS)
    .eq('project_id', projectId).eq('id', z.string().uuid().parse(unitId)).is('deleted_at', null).maybeSingle()
  if (error) throw error
  if (!data) throw new HttpError(404, UNIT_GONE)
  return toUnit(data as UnitRow)
}

// ─── Project routes: /api/projects/:projectId/post ───────────────────────────

export const postRouter = Router({ mergeParams: true })
postRouter.use(authMiddleware, postAccessMiddleware, postCache)
postRouter.use('/media', mediaRouter)
postRouter.use('/pipeline', pipelineRouter)
postRouter.use('/deliverables', deliveryRouter)
postRouter.use('/legal', legalRouter)
postRouter.use('/finance', financeRouter)
postRouter.use('/overheads', overheadsRouter)

postRouter.get('/', asyncHandler(async (req, res) => {
  const { post, projectId } = actorOf(req)
  const [vendor, flags, productionFormat] = await Promise.all([
    post.vendorId ? loadPostVendor(projectId, post.vendorId) : null,
    canPost(post, 'setup', 'manage')
      ? adminClient.from('post_flags').select('id', { count: 'exact', head: true }).eq('project_id', projectId).eq('status', 'open')
      : null,
    loadProjectFormat(projectId),
  ])
  if (flags?.error) throw flags.error

  res.json({
    me: {
      role: post.role,
      title: post.title,
      tier: post.tier,
      department: post.department,
      external: post.external,
      vendorName: vendor?.name ?? null,
      areas: post.areas,
      isOwner: post.isOwner,
    },
    productionFormat,
    openFlags: flags?.count ?? 0,
    assignableRoles: Object.entries(POST_ROLES)
      .filter(([key]) => canAssignPostRole(post, key))
      .map(([key, definition]) => ({ key, ...definition })),
  })
}))

postRouter.patch('/format', asyncHandler(async (req, res) => {
  const actor = actorOf(req)
  const allowed = actor.post.isOwner || actor.post.tier === 'admin' || actor.post.role === 'executive_producer'
  if (!allowed) throw new HttpError(403, 'Only the Project Owner, Executive Producer, or a Post Admin can change the production format.')
  const { productionFormat } = formatSchema.parse(req.body)
  const before = await loadProjectFormat(actor.projectId)
  if (before === productionFormat) return res.json({ productionFormat })

  const { error } = await adminClient
    .from('projects')
    .update({ production_format: productionFormat })
    .eq('id', actor.projectId)
  if (error) throw error

  const meta = getPostFormatMeta(productionFormat)
  await audit(actor, {
    area: 'setup',
    action: 'changed production format to',
    entity: 'project',
    entityId: actor.projectId,
    label: meta.label,
    details: { from: getPostFormatMeta(before).label, to: meta.label },
  })
  await postChanged(actor.projectId)
  res.json({ productionFormat })
}))

// Milestones are for the production and OTT executives. A vendor's dates come with its own work, in the pipeline.
postRouter.get('/units', requirePost('pipeline', 'read'), asyncHandler(async (req, res) => {
  const { post, projectId } = actorOf(req)
  if (post.tier === 'vendor') return res.json({ units: [] })

  const { data, error } = await adminClient
    .from('post_units').select(UNIT_COLUMNS)
    .eq('project_id', projectId).is('deleted_at', null)
    .order('kind').order('number')
  if (error) throw error
  res.json({ units: ((data ?? []) as UnitRow[]).map(toUnit) })
}))

postRouter.post('/units', requirePost('setup', 'manage'), requireIdempotency('post:units:create'), asyncHandler(async (req, res) => {
  const actor = actorOf(req)
  const payload = createUnitSchema.parse(req.body)
  assertDatesInOrder(payload)

  const { data, error } = await adminClient.from('post_units').insert({
    project_id: actor.projectId,
    kind: payload.kind,
    number: payload.number,
    title: payload.title,
    picture_lock_date: payload.pictureLockDate,
    finishing_date: payload.finishingDate,
    delivery_date: payload.deliveryDate,
    created_by: actor.userId,
  }).select(UNIT_COLUMNS).single()
  if (error) throwUnitError(error)

  const unit = toUnit(data as UnitRow)
  await audit(actor, { area: 'setup', action: 'created', entity: 'unit', entityId: unit.id, label: formatPostUnitTitle(unit, await loadProjectFormat(actor.projectId)) })
  res.status(201).json({ unit })
}))

postRouter.patch('/units/:unitId', requirePost('setup', 'manage'), asyncHandler(async (req, res) => {
  const actor = actorOf(req)
  const before = await loadUnit(actor.projectId, String(req.params.unitId))
  const after = { ...before, ...updateUnitSchema.parse(req.body) }
  assertDatesInOrder(after)

  const changed = (Object.keys(UNIT_FIELD_COLUMNS) as Array<keyof typeof UNIT_FIELD_COLUMNS>).filter(key => before[key] !== after[key])
  if (changed.length === 0) return res.json({ unit: before })

  // Only what changed, so two people editing different fields don't undo each other.
  const { data, error } = await adminClient.from('post_units')
    .update(Object.fromEntries(changed.map(key => [UNIT_FIELD_COLUMNS[key], after[key]])))
    .eq('project_id', actor.projectId).eq('id', before.id).is('deleted_at', null).select(UNIT_COLUMNS).maybeSingle()
  if (error) throwUnitError(error)
  if (!data) throw new HttpError(404, UNIT_GONE)

  const unit = toUnit(data as UnitRow)
  await audit(actor, {
    area: 'setup', action: 'updated', entity: 'unit', entityId: unit.id, label: formatPostUnitTitle(unit, await loadProjectFormat(actor.projectId)),
    details: Object.fromEntries(changed.map(key => [key, { from: before[key], to: after[key] }])),
  })
  res.json({ unit })
}))

postRouter.delete('/units/:unitId', requirePost('setup', 'manage'), asyncHandler(async (req, res) => {
  const actor = actorOf(req)
  const unit = await loadUnit(actor.projectId, String(req.params.unitId))
  const assertUnused = async () => {
    const inUse = (await Promise.all([
      adminClient.from('post_tasks').select('id', { count: 'exact', head: true }).eq('project_id', actor.projectId).eq('unit_id', unit.id).neq('status', 'omitted'),
      adminClient.from('post_deliverables').select('id', { count: 'exact', head: true }).eq('project_id', actor.projectId).eq('unit_id', unit.id).is('deleted_at', null),
      adminClient.from('post_clearances').select('id', { count: 'exact', head: true }).eq('project_id', actor.projectId).eq('unit_id', unit.id).is('deleted_at', null),
      adminClient.from('post_cues').select('id', { count: 'exact', head: true }).eq('project_id', actor.projectId).eq('unit_id', unit.id),
      // Issued POs do not hold an episode back: they cannot be moved, and keep its name.
      adminClient.from('post_orders').select('id', { count: 'exact', head: true }).eq('project_id', actor.projectId).eq('unit_id', unit.id).in('status', ['requested', 'quoted', 'pending']),
    ])).flatMap(({ count, error }, index) => {
      if (error) throw error
      return count ? [`${count} ${['pipeline', 'delivery checklist', 'clearance', 'music cue', 'open vendor order'][index]} ${count === 1 ? 'item' : 'items'}`] : []
    })
    if (inUse.length > 0) throw new HttpError(409, `This still has ${inUse.join(', ')}. Move, omit, cancel or remove them first.`)
  }
  const mark = (deleted_at: string | null) => adminClient.from('post_units').update({ deleted_at }).eq('project_id', actor.projectId).eq('id', unit.id)
  await assertUnused()
  const { data, error } = await mark(new Date().toISOString()).is('deleted_at', null).select('id')
  if (error) throw error
  if (!data?.length) throw new HttpError(404, UNIT_GONE)
  // Someone may have added work between the check and the removal. Then the episode stays.
  // ponytail: work landing after this second check stays listed under "A removed episode", to be moved or removed. A database trigger would close that.
  try {
    await assertUnused()
  } catch (reason) {
    const { error: undoError } = await mark(null)
    if (undoError) throw undoError
    throw reason
  }
  await audit(actor, { area: 'setup', action: 'removed', entity: 'unit', entityId: unit.id, label: formatPostUnitTitle(unit, await loadProjectFormat(actor.projectId)) })
  res.json({ ok: true })
}))

postRouter.get('/team', requirePost('setup', 'read'), asyncHandler(async (req, res) => {
  const { post, projectId, userId } = actorOf(req)
  // A department head runs their own department's in-house team, and sees no vendors.
  const inScope = (role: { tier: string; department: string | null }) =>
    post.tier !== 'dept_head' || (role.department === post.department && role.tier !== 'vendor')

  const [members, vendors, { data: invites, error }] = await Promise.all([
    loadMembers(projectId),
    post.tier === 'dept_head' ? [] : loadVendors(projectId),
    adminClient.from('post_invites').select('id, post_role, vendor_id, expires_at, used_at, created_by')
      .eq('project_id', projectId).is('used_at', null).gt('expires_at', new Date().toISOString()).order('created_at', { ascending: false }),
  ])
  if (error) throw error

  const canAdd = canPost(post, 'setup', 'team')
  const names = await userNames(members.map(member => member.userId))
  const vendorNames = new Map<string, string>(vendors.map(vendor => [vendor.id, vendor.name] as const))

  res.json({
    members: members.flatMap(member => member.post && inScope(member.post) ? [{
      userId: member.userId,
      name: names.get(member.userId) ?? 'ProdSync User',
      role: member.post.role,
      title: member.post.title,
      tier: member.post.tier,
      department: member.post.department,
      external: member.post.external,
      vendorId: member.post.vendorId,
      vendorName: vendorNames.get(member.post.vendorId ?? '') ?? null,
      isYou: member.userId === userId,
      canRemove: member.userId !== userId && !member.post.derived && canAssignPostRole(post, member.post.role),
    }] : []),
    // People already on the project who can be given a post role.
    candidates: canAdd ? members.filter(member => !member.post && member.projectRole !== 'post_member').map(member => ({
      userId: member.userId,
      name: names.get(member.userId) ?? 'ProdSync User',
      projectRole: getRoleDefinition(member.projectRole)?.title ?? 'Crew Member',
    })) : [],
    invites: ((invites ?? []) as Array<{ id: string; post_role: string; vendor_id: string | null; expires_at: string; created_by: string | null }>)
      .filter(invite => canAssignPostRole(post, invite.post_role))
      // A link stops working when the person who made it could no longer make it.
      .filter(invite => canAssignPostRole(members.find(member => member.userId === invite.created_by)?.post, invite.post_role))
      .map(invite => ({
        id: invite.id,
        title: getPostRole(invite.post_role)?.title ?? invite.post_role,
        vendorId: invite.vendor_id,
        vendorName: vendorNames.get(invite.vendor_id ?? '') ?? null,
        expiresAt: invite.expires_at,
      })),
    vendors: vendors.filter(vendor => vendor.type).map(vendor => ({ ...vendor, typeTitle: getPostRole(vendor.type)?.title ?? 'Vendor', department: getPostRole(vendor.type)?.department ?? null })),
    // Vendors in the producers' ledger that are not in Post yet, to pick instead of typing the name again.
    ledgerVendors: canPost(post, 'setup', 'manage') ? vendors.filter(vendor => !vendor.type).map(({ id, name }) => ({ id, name })) : [],
  })
}))

/** Gives someone already on the project a post role, or changes the one they have. */
postRouter.post('/team', requirePost('setup', 'team'), asyncHandler(async (req, res) => {
  const actor = actorOf(req)
  const { userId, postRole } = assignSchema.parse(req.body)
  const definition = getPostRole(postRole)!

  if (userId === actor.userId) throw new HttpError(403, 'You cannot change your own role.')
  if (!canAssignPostRole(actor.post, postRole)) throw new HttpError(403, 'You cannot give out this role.')
  if (definition.external) throw new HttpError(400, 'People from outside the production join with an invite link.')

  const target = (await loadMembers(actor.projectId)).find(member => member.userId === userId)
  if (!target) throw new HttpError(404, 'That person is not on this project.')
  if (target.post?.derived) throw new HttpError(409, 'Their Post role follows from being a producer on this project.')
  if (target.post?.external) throw new HttpError(409, 'Remove their outside access first, then invite them again.')
  if (target.post && !canAssignPostRole(actor.post, target.post.role)) throw new HttpError(403, 'You cannot change this person\'s role.')

  const { error } = await adminClient.from('project_members')
    .update({ post_role: postRole, vendor_id: null })
    .eq('project_id', actor.projectId).eq('user_id', userId).eq('status', 'active')
  if (error) throw error

  const name = (await userNames([userId])).get(userId) ?? 'ProdSync User'
  await audit(actor, {
    area: 'setup', action: target.post ? 'changed the role of' : 'added', entity: 'member', entityId: userId, label: name,
    department: definition.department, details: { role: definition.title, ...(target.post && { previousRole: target.post.title }) },
  })
  await revokeProjectRealtime(actor.projectId, userId, false)
  res.json({ ok: true })
}))

/** Takes away Post access. People who were only here for Post leave the project; others keep their production role. */
async function endPostAccess(projectId: string, member: { userId: string; projectRole: string | null; post: PostAccess | null }) {
  const postOnly = member.projectRole === 'post_member'
  const { data, error } = await adminClient.from('project_members')
    .update({ post_role: null, vendor_id: null, ...(postOnly && { status: 'suspended' }) })
    .eq('project_id', projectId).eq('user_id', member.userId).eq('status', 'active').eq('post_role', member.post?.role).select('id')
  if (error) throw error
  await revokeProjectRealtime(projectId, member.userId, postOnly)
  return Boolean(data?.length)
}

postRouter.delete('/team/:userId', requirePost('setup', 'team'), asyncHandler(async (req, res) => {
  const actor = actorOf(req)
  const target = (await loadMembers(actor.projectId)).find(member => member.userId === String(req.params.userId))
  if (!target?.post) throw new HttpError(404, 'That person is not in Post Production.')
  if (target.userId === actor.userId || target.post.derived || !canAssignPostRole(actor.post, target.post.role)) {
    throw new HttpError(403, 'You cannot remove this person.')
  }

  if (!await endPostAccess(actor.projectId, target)) throw new HttpError(409, 'Someone else just changed this person\'s access. Reload and try again.')
  await audit(actor, {
    area: 'setup', action: 'removed', entity: 'member', entityId: target.userId,
    label: (await userNames([target.userId])).get(target.userId) ?? 'ProdSync User',
    department: target.post.department, details: { role: target.post.title },
  })
  res.json({ ok: true })
}))

postRouter.post('/invites', requirePost('setup', 'team'), asyncHandler(async (req, res) => {
  const actor = actorOf(req)
  const { postRole, vendorId } = inviteSchema.parse(req.body)
  const definition = getPostRole(postRole)!
  if (!canAssignPostRole(actor.post, postRole)) throw new HttpError(403, 'You cannot give out this role.')

  const isVendor = definition.tier === 'vendor'
  if (isVendor !== Boolean(vendorId)) throw new HttpError(400, isVendor ? 'Choose the vendor this link is for.' : 'Only vendor roles belong to a vendor.')
  const vendor = vendorId ? await loadPostVendor(actor.projectId, vendorId) : null
  if (vendor && vendor.type !== postRole) throw new HttpError(400, 'This vendor is set up for a different kind of work.')

  const token = randomBytes(32).toString('hex')
  const expiresAt = new Date(Date.now() + INVITE_DAYS * 86_400_000).toISOString()
  const { data, error } = await adminClient.from('post_invites').insert({
    project_id: actor.projectId,
    token_hash: hashToken(token),
    post_role: postRole,
    vendor_id: vendor?.id ?? null,
    created_by: actor.userId,
    expires_at: expiresAt,
  }).select('id').single()
  if (error) throw error

  await audit(actor, {
    area: 'setup', action: 'invited', entity: 'invite', entityId: data.id, label: vendor?.name ?? definition.title,
    department: definition.department, details: { role: definition.title },
  })
  // The only time the token is ever shown.
  res.status(201).json({ token, expiresAt })
}))

postRouter.delete('/invites/:inviteId', requirePost('setup', 'team'), asyncHandler(async (req, res) => {
  const actor = actorOf(req)
  const inviteId = z.string().uuid().parse(req.params.inviteId)
  const { data: invite, error } = await adminClient.from('post_invites').select('id, post_role')
    .eq('project_id', actor.projectId).eq('id', inviteId).is('used_at', null).maybeSingle()
  if (error) throw error
  if (!invite) throw new HttpError(404, 'That invite was already used or cancelled.')
  if (!canAssignPostRole(actor.post, invite.post_role)) throw new HttpError(403, 'You cannot cancel this invite.')

  const { data: removed, error: deleteError } = await adminClient.from('post_invites')
    .delete().eq('project_id', actor.projectId).eq('id', inviteId).is('used_at', null).select('id')
  if (deleteError) throw deleteError
  if (!removed?.length) throw new HttpError(409, 'That invite was just used.')
  const definition = getPostRole(invite.post_role)
  await audit(actor, {
    area: 'setup', action: 'cancelled an invite for', entity: 'invite', entityId: inviteId,
    label: definition?.title ?? invite.post_role, department: definition?.department,
  })
  res.json({ ok: true })
}))

postRouter.post('/vendors', requirePost('setup', 'manage'), requireIdempotency('post:vendors:create'), asyncHandler(async (req, res) => {
  const actor = actorOf(req)
  const payload = vendorSchema.parse(req.body)
  const typeTitle = getPostRole(payload.type)!.title

  let vendor: { id: string; name: string }
  if (payload.vendorId) {
    vendor = await loadPostVendor(actor.projectId, payload.vendorId)
    if ((vendor as { type?: string | null }).type) throw new HttpError(409, 'This vendor is already in Post Production.')
    const { data, error } = await adminClient.from('project_vendors')
      .update({ post_vendor_type: payload.type }).eq('project_id', actor.projectId).eq('id', vendor.id).is('post_vendor_type', null).select('id')
    if (error) throw error
    if (!data?.length) throw new HttpError(409, 'This vendor is already in Post Production.')
  } else {
    // A second record would split the vendor's payments in the ledger.
    const name = payload.name!.toLowerCase()
    if ((await loadVendors(actor.projectId)).some(item => item.name.trim().toLowerCase() === name)) {
      throw new HttpError(409, 'This project already has a vendor with that name. Choose it from the list instead.')
    }
    const { data, error } = await adminClient.from('project_vendors')
      .insert({ project_id: actor.projectId, name: payload.name, category: typeTitle, post_vendor_type: payload.type })
      .select('id, name').single()
    if (error) throw error
    vendor = data as { id: string; name: string }
  }

  await audit(actor, {
    area: 'setup', action: 'added', entity: 'vendor', entityId: vendor.id, label: vendor.name,
    department: getPostRole(payload.type)!.department, details: { type: typeTitle },
  })
  res.status(201).json({ vendor: { id: vendor.id, name: vendor.name, type: payload.type, typeTitle } })
}))

/** Ends a vendor's Post access for all of their people. The vendor stays in the project's ledger, with its payments. */
postRouter.delete('/vendors/:vendorId', requirePost('setup', 'manage'), asyncHandler(async (req, res) => {
  const actor = actorOf(req)
  const vendor = await loadPostVendor(actor.projectId, String(req.params.vendorId))
  if (!vendor.type) throw new HttpError(404, 'That vendor is not in Post Production.')

  // Links first, so nobody can join while access is being removed.
  const { error: inviteError } = await adminClient.from('post_invites')
    .delete().eq('project_id', actor.projectId).eq('vendor_id', vendor.id).is('used_at', null)
  if (inviteError) throw inviteError

  const people = (await loadMembers(actor.projectId)).filter(member => member.post?.vendorId === vendor.id)
  for (const person of people) await endPostAccess(actor.projectId, person)

  const { error } = await adminClient.from('project_vendors')
    .update({ post_vendor_type: null }).eq('project_id', actor.projectId).eq('id', vendor.id)
  if (error) throw error

  await audit(actor, {
    area: 'setup', action: 'ended access for', entity: 'vendor', entityId: vendor.id, label: vendor.name,
    department: getPostRole(vendor.type)?.department, details: { peopleRemoved: people.length },
  })
  res.json({ ok: true })
}))

postRouter.get('/vendors/:vendorId/summary', asyncHandler(async (req, res) => {
  const { post, projectId } = actorOf(req)
  if (post.tier === 'vendor' || hidesPeople(post) || post.tier === 'crew' || post.tier === 'qc') {
    throw new HttpError(403, 'Your Post Production role does not allow this.')
  }
  const vendorId = z.string().uuid().parse(req.params.vendorId)
  const vendor = await loadPostVendor(projectId, vendorId)
  if (!vendor.type) throw new HttpError(404, 'That vendor is not in Post Production.')
  const vendorRole = getPostRole(vendor.type)
  if (post.tier === 'dept_head' && vendorRole?.department !== post.department) {
    throw new HttpError(403, 'You can only view summaries for your own department\'s vendors.')
  }

  const [members, tasks, deliverables, orders, invoices] = await Promise.all([
    loadMembers(projectId),
    fetchAll<{ id: string; status: string }>((from, to) => adminClient
      .from('post_tasks').select('id, status').eq('project_id', projectId).eq('vendor_id', vendorId).order('id').range(from, to)),
    fetchAll<{ id: string; status: string }>((from, to) => adminClient
      .from('post_deliverables').select('id, status').eq('project_id', projectId).eq('vendor_id', vendorId).is('deleted_at', null).order('id').range(from, to)),
    fetchAll<{ id: string; status: string; amount: number | string | null }>((from, to) => adminClient
      .from('post_orders').select('id, status, amount').eq('project_id', projectId).eq('vendor_id', vendorId).order('id').range(from, to)),
    fetchAll<{ id: string; status: string; amount: number | string; gst: number | string }>((from, to) => adminClient
      .from('post_invoices').select('id, status, amount, gst').eq('project_id', projectId).eq('vendor_id', vendorId).order('id').range(from, to)),
  ])

  const liveOrders = orders.filter(order => ['requested', 'quoted', 'pending', 'approved'].includes(order.status))
  const openOrdersCount = orders.filter(order => ['requested', 'quoted', 'pending'].includes(order.status)).length
  const totalCommitted = sumMoney(liveOrders.filter(order => order.status === 'approved').map(order => order.amount))
  const liveBills = invoices.filter(inv => LIVE_INVOICES.includes(inv.status as typeof LIVE_INVOICES[number]))
  const totalBilled = sumMoney(liveBills.flatMap(inv => [inv.amount, inv.gst]))
  const totalPaid = sumMoney(invoices.filter(inv => inv.status === 'paid').flatMap(inv => [inv.amount, inv.gst]))

  res.json({
    vendor: {
      id: vendor.id,
      name: vendor.name,
      type: vendor.type,
      typeTitle: vendorRole?.title ?? 'Vendor',
      department: vendorRole?.department ?? null,
    },
    peopleCount: members.filter(member => member.post?.vendorId === vendorId).length,
    tasksCount: tasks.filter(task => task.status !== 'omitted').length,
    tasksApprovedCount: tasks.filter(task => task.status === 'approved').length,
    deliverablesCount: deliverables.length,
    deliverablesPassedCount: deliverables.filter(item => item.status === 'passed').length,
    openOrdersCount,
    totalCommitted,
    totalBilled,
    totalPaid,
  })
}))

/** The entries this person may read: areas their role can open, QC logs only for QC, own department for heads. */
async function readAudit(projectId: string, post: PostAccess, options: { area?: PostArea; offset: number; limit: number }) {
  const areas = (post.tier === 'qc' ? (['deliverables', 'legal'] as PostArea[]) : AREAS)
    .filter(area => canPost(post, area, 'read') && (!options.area || options.area === area))
  let query = adminClient.from('post_audit_logs').select(AUDIT_COLUMNS).eq('project_id', projectId).in('area', areas)
  if (post.tier === 'dept_head') query = query.eq('department', post.department)
  // By position: the log only grows, so a new entry can repeat one across pages (callers drop those) but never hide one.
  const { data, error } = await query.order('created_at', { ascending: false }).order('id').range(options.offset, options.offset + options.limit - 1)
  if (error) throw error
  // The details name vendors and people, which an OTT executive is not shown.
  return ((data ?? []) as AuditRow[]).map(row => {
    const author = visibleAuthor(post, { name: row.actor_name, role: row.actor_role })
    return { ...row, actor_name: author.name, actor_role: author.role, ...(hidesPeople(post) && { details: {} }) }
  })
}

postRouter.get('/audit', requirePost('audit', 'read'), asyncHandler(async (req, res) => {
  const { post, projectId } = actorOf(req)
  const { area, offset } = auditQuerySchema.parse(req.query)
  const rows = await readAudit(projectId, post, { area, offset, limit: AUDIT_PAGE })
  res.json({
    entries: rows.map(row => ({
      id: row.id,
      actorName: row.actor_name,
      actorRole: row.actor_role,
      area: row.area,
      areaTitle: POST_AREAS[row.area],
      department: row.department,
      action: row.action,
      entity: row.entity,
      label: row.entity_label,
      details: row.details,
      createdAt: row.created_at,
    })),
    nextOffset: rows.length === AUDIT_PAGE ? offset + AUDIT_PAGE : null,
  })
}))

postRouter.get('/audit/export', requirePost('audit', 'export'), asyncHandler(async (req, res) => {
  const actor = actorOf(req)
  const { area } = auditQuerySchema.parse(req.query)
  const rows = await withExportGuard(actor.userId, async () => {
    const all = new Map<string, AuditRow>()
    // The database returns at most 1000 rows at a time.
    for (let offset = 0; ; offset += 1000) {
      const page = await readAudit(actor.projectId, actor.post, { area, offset, limit: 1000 })
      page.forEach(row => all.set(row.id, row))
      if (page.length < 1000) return [...all.values()]
    }
  })

  await audit(actor, { area: 'audit', action: 'exported the audit trail for', entity: 'audit trail', label: area ? POST_AREAS[area] : 'All areas', details: { entries: rows.length } })
  const lines = [
    ['Time (UTC)', 'Person', 'Role', 'Area', 'Department', 'Action', 'Type', 'Item', 'Details', 'Entry ID'],
    ...rows.map(row => [row.created_at, row.actor_name, row.actor_role, POST_AREAS[row.area], row.department, row.action, row.entity, row.entity_label, row.details, row.id]),
  ]
  res.setHeader('Content-Type', 'text/csv; charset=utf-8')
  res.setHeader('Content-Disposition', 'attachment; filename="post-audit-trail.csv"')
  res.send(toCsv(lines))
}))

function canSeeFlags(post: PostAccess) {
  return canPost(post, 'setup', 'manage') || canPost(post, 'audit', 'flag')
}

postRouter.get('/flags', asyncHandler(async (req, res) => {
  const { post, projectId } = actorOf(req)
  if (!canSeeFlags(post)) throw new HttpError(403, 'Your Post Production role does not allow this.')

  const { data, error } = await adminClient.from('post_flags')
    .select('id, area, note, status, raised_by_name, resolution_note, resolved_by_name, resolved_at, created_at, audit_log_id')
    .eq('project_id', projectId).order('created_at', { ascending: false }).limit(500)
  if (error) throw error

  res.json({
    flags: ((data ?? []) as Array<Record<string, string | null>>).map(row => ({
      id: row.id,
      area: row.area,
      areaTitle: POST_AREAS[row.area as PostArea],
      note: row.note,
      status: row.status,
      raisedBy: row.raised_by_name,
      resolutionNote: row.resolution_note,
      resolvedBy: row.resolved_by_name,
      resolvedAt: row.resolved_at,
      createdAt: row.created_at,
      auditLogId: row.audit_log_id,
    })),
  })
}))

postRouter.post('/flags', requireIdempotency('post:flags:create'), asyncHandler(async (req, res) => {
  const actor = actorOf(req)
  const payload = flagSchema.parse(req.body)

  let area = payload.area ?? 'audit'
  let label = POST_AREAS[area]
  if (payload.auditLogId) {
    if (!canPost(actor.post, 'audit', 'flag')) throw new HttpError(403, 'Only auditors can raise a flag.')
    const { data: entry, error } = await adminClient.from('post_audit_logs').select('id, area, entity_label')
      .eq('project_id', actor.projectId).eq('id', payload.auditLogId).maybeSingle()
    if (error) throw error
    if (!entry) throw new HttpError(404, 'That audit entry was not found.')
    area = entry.area as PostArea
    label = entry.entity_label
  } else if (!canPost(actor.post, area, 'flag')) {
    throw new HttpError(403, 'Only auditors can raise a flag, on legal, vendor bills, overheads or the audit trail.')
  }

  const { data, error } = await adminClient.from('post_flags').insert({
    project_id: actor.projectId,
    area,
    audit_log_id: payload.auditLogId ?? null,
    note: payload.note,
    status: 'open',
    raised_by: actor.userId,
    raised_by_name: actor.name,
  }).select('id').single()
  if (error) throw error
  await audit(actor, { area, action: 'flagged', entity: 'flag', entityId: data.id, label, details: { note: payload.note } })
  res.status(201).json({ id: data.id })
}))

postRouter.post('/flags/:flagId/resolve', requirePost('setup', 'manage'), asyncHandler(async (req, res) => {
  const actor = actorOf(req)
  const { note } = resolveSchema.parse(req.body)
  const { data, error } = await adminClient.from('post_flags').update({
    status: 'resolved',
    resolution_note: note,
    resolved_by: actor.userId,
    resolved_by_name: actor.name,
    resolved_at: new Date().toISOString(),
  }).eq('project_id', actor.projectId).eq('id', z.string().uuid().parse(req.params.flagId)).eq('status', 'open').select('id, area').maybeSingle()
  if (error) throw error
  if (!data) throw new HttpError(409, 'That flag is already resolved.')
  await audit(actor, { area: data.area, action: 'resolved a flag on', entity: 'flag', entityId: data.id, label: POST_AREAS[data.area as PostArea], details: { note } })
  res.json({ ok: true })
}))

// ─── Invite links: /api/post-invites ─────────────────────────────────────────

export const postInvitesRouter = Router()
postInvitesRouter.use(authMiddleware, inviteRateLimiter)

function hashToken(token: string) {
  return createHash('sha256').update(token).digest('hex')
}

async function loadInvite(token: string) {
  const { data: invite, error } = await adminClient.from('post_invites')
    .select('id, project_id, post_role, vendor_id, expires_at, created_by').eq('token_hash', hashToken(token)).is('used_at', null).maybeSingle()
  if (error) throw error
  const definition = getPostRole(invite?.post_role)
  if (!invite || !definition || Date.parse(invite.expires_at) <= Date.now()) {
    throw new HttpError(410, 'This invite has expired or was already used. Ask for a new link.')
  }

  const { data: project, error: projectError } = await adminClient.from('projects')
    .select('id, name, owner_id').eq('id', invite.project_id).eq('is_archived', false).maybeSingle()
  if (projectError) throw projectError
  if (!project) throw new HttpError(410, 'This project is no longer open.')

  // The link is only as good as its maker's access today: it must not let anyone in after they have left or moved.
  const maker = invite.created_by ? (await getProjectAccess(project.id, invite.created_by)).post : null
  const vendor = invite.vendor_id ? await loadPostVendor(project.id, invite.vendor_id) : null
  if (!canAssignPostRole(maker, invite.post_role) || (vendor && vendor.type !== invite.post_role)) {
    throw new HttpError(410, 'This invite is no longer valid. Ask for a new link.')
  }
  return { invite: invite as { id: string; post_role: string; vendor_id: string | null; expires_at: string }, definition, project: project as { id: string; name: string; owner_id: string }, vendor }
}

postInvitesRouter.get('/:token', asyncHandler(async (req, res) => {
  const { invite, definition, project, vendor } = await loadInvite(String(req.params.token))
  res.json({ projectName: project.name, title: definition.title, vendorName: vendor?.name ?? null, expiresAt: invite.expires_at })
}))

postInvitesRouter.post('/:token/accept', asyncHandler(async (req, res) => {
  const userId = req.authUser!.id
  const { invite, definition, project, vendor } = await loadInvite(String(req.params.token))

  const { data: existing, error } = await adminClient.from('project_members').select('id, role, status, post_role')
    .eq('project_id', project.id).eq('user_id', userId).maybeSingle()
  if (error) throw error

  const active = existing?.status === 'active'
  if (project.owner_id === userId || (active && ['executive_producer', 'line_producer'].includes(existing.role))) {
    throw new HttpError(409, 'You already have Post Production access as a producer on this project.')
  }
  if (active && existing.post_role) throw new HttpError(409, 'You already have a Post Production role on this project.')
  if (active && existing.role !== 'post_member' && definition.external) {
    throw new HttpError(409, 'You are on this project\'s crew, so you can\'t join it as an outside company. Use a different account.')
  }
  if (!active && countsTowardProjectLimit('post_member', invite.post_role)) await assertProjectSlot(userId, req.authUser?.email, 'join')

  // Claiming the link comes first and only one request can win it, so a link never lets in two people.
  const { data: claimed, error: claimError } = await adminClient.from('post_invites')
    .update({ used_by: userId, used_at: new Date().toISOString() }).eq('id', invite.id).is('used_at', null).select('id').maybeSingle()
  if (claimError) throw claimError
  if (!claimed) throw new HttpError(410, 'This invite was already used. Ask for a new link.')

  const post = { post_role: invite.post_role, vendor_id: invite.vendor_id }
  const postOnly = { ...post, role: 'post_member', access_role: 'CREW', department: 'post', permissions: [], status: 'active', approved_at: new Date().toISOString() }
  // Matched on what was read above, so using two links at once gives one role, not a mix.
  const { data: joined, error: memberError } = await (active
    ? adminClient.from('project_members').update(post).eq('id', existing.id).eq('status', 'active').is('post_role', null).select('id')
    : existing
      ? adminClient.from('project_members').update(postOnly).eq('id', existing.id).eq('status', existing.status).select('id')
      : adminClient.from('project_members').insert({ ...postOnly, project_id: project.id, user_id: userId }).select('id'))
  if (memberError || !joined?.length) {
    await adminClient.from('post_invites').update({ used_by: null, used_at: null }).eq('id', invite.id)
    if (memberError && memberError.code !== '23505') throw memberError
    throw new HttpError(409, 'Your access to this project just changed. Reload and try again.')
  }

  await audit({ post: definition, userId, name: req.authUser?.fullName || 'ProdSync User', projectId: project.id }, {
    area: 'setup', action: 'joined as', entity: 'member', entityId: userId, label: definition.title,
    department: definition.department, details: vendor ? { vendor: vendor.name } : {},
  })
  await Promise.all([revokeProjectRealtime(project.id, userId, false), postChanged(project.id)])
  res.status(201).json({ projectId: project.id })
}))
