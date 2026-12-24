import { Router } from 'express'
import { z } from 'zod'
import { adminClient } from '../../config/supabaseClient'
import { requireIdempotency } from '../../middleware/idempotency.middleware'
import { updateWorkingSceneStatus } from '../screenplay/screenplay.service'
import { asyncHandler } from '../../utils/asyncHandler'
import { HttpError } from '../../utils/httpError'
import { isProducer } from '../../utils/postFinance'
import { canPost, hidesPeople, isNetworkRole, visibleAuthor, type PostAccess } from '../../utils/postRoles'
import { DELIVERABLE_KINDS, DELIVERABLE_OPEN } from '../../utils/postDelivery'
import { getTaskKind, managesTask, nextStatuses, POST_STAGES, TASK_KINDS, TASK_STATUSES, worksOnTask, type PostStage, type TaskStatus } from '../../utils/postTasks'
import { kindSchema, loadDeliverable, moveItem, record } from './post.delivery.routes'
import { loadRolls, sceneToken, sceneTokens } from './post.media.routes'
import { actorOf, audit, canHire, dateSchema, fetchAll, isPostSchemaError, loadMembers, loadUnits, loadVendors, requirePost, resolveScenes, sceneIdsOf, userNames, wantedScenes } from './post.shared'

// Editorial, VFX, DI and Sound: /api/projects/:projectId/post/pipeline
export const pipelineRouter = Router({ mergeParams: true })
pipelineRouter.use(requirePost('pipeline', 'read'))

const PAGE = 100
const MAX_CODES = 200

const id = z.string().uuid()
const text = (max: number) => z.string().trim().max(max)
const codeSchema = text(60).min(1, 'Enter a code.')
const stageSchema = z.enum(Object.keys(POST_STAGES) as [PostStage, ...PostStage[]])
const taskFields = {
  title: text(200),
  brief: text(4000),
  unitId: id.nullable(),
  sceneId: id.nullable(),
  sceneIds: z.array(id).max(50),
  dueDate: dateSchema,
  assigneeId: id.nullable(),
  vendorId: id.nullable(),
}
const createSchema = z.object({
  kind: z.string().refine(key => Boolean(getTaskKind(key)), 'Choose the kind of work.'),
  codes: z.array(codeSchema).min(1, 'Enter at least one code.').max(MAX_CODES, `Add at most ${MAX_CODES} at a time.`),
  title: taskFields.title.default(''),
  brief: taskFields.brief.default(''),
  unitId: taskFields.unitId.default(null),
  sceneId: taskFields.sceneId.default(null),
  sceneIds: taskFields.sceneIds.optional().default([]),
  dueDate: dateSchema.default(null),
  assigneeId: taskFields.assigneeId.default(null),
  vendorId: taskFields.vendorId.default(null),
})
const updateSchema = z.object({ code: codeSchema, ...taskFields }).partial()
const reshootSchema = z.object({ note: text(1000).default('') })
const promoteSchema = z.object({
  deliverableId: id.optional(),
  unitId: id.optional(),
  name: text(160).optional(),
  kind: kindSchema.optional(),
  spec: text(4000).optional(),
})
const listSchema = z.object({
  stage: stageSchema.optional(),
  status: z.enum(TASK_STATUSES).optional(),
  unitId: id.optional(),
  mine: z.literal('1').optional(),
  search: text(80).optional(),
  offset: z.coerce.number().int().min(0).default(0),
  limit: z.coerce.number().int().min(1).max(500).default(PAGE),
})
/** from and version are what the person was looking at, so nobody approves a version they have not seen. */
const statusSchema = z.object({ status: z.enum(TASK_STATUSES), from: z.enum(TASK_STATUSES), version: z.number().int().min(0), note: text(4000).default('') })
const versionSchema = z.object({ link: text(2000).min(1, 'Paste a link or the file\'s location.'), checksum: text(128).default(''), note: text(4000).default('') })
const noteSchema = z.object({ body: text(4000).min(1, 'Write a note.'), shared: z.boolean().default(false) })

interface TaskRow {
  id: string
  kind: string
  code: string
  title: string
  brief: string
  unit_id: string | null
  scene_id: string | null
  scene_ids?: string[] | null
  scene_number: string | null
  flagged_for_reshoot_at?: string | null
  status: TaskStatus
  version: number
  assignee_id: string | null
  vendor_id: string | null
  due_date: string | null
}
interface EventRow {
  id: string
  kind: 'note' | 'version' | 'status'
  vendor_id: string | null
  internal: boolean
  body: string
  version: number | null
  link: string | null
  checksum: string | null
  from_status: TaskStatus | null
  to_status: TaskStatus | null
  author_name: string
  author_role: string
  created_at: string
}

const TASK_COLUMNS = 'id, kind, code, title, brief, unit_id, scene_id, scene_ids, scene_number, flagged_for_reshoot_at, status, version, assignee_id, vendor_id, due_date'
const TASK_COLUMNS_FALLBACK = 'id, kind, code, title, brief, unit_id, scene_id, scene_number, status, version, assignee_id, vendor_id, due_date'
const EVENT_COLUMNS = 'id, kind, vendor_id, internal, body, version, link, checksum, from_status, to_status, author_name, author_role, created_at'
const FIELD_COLUMNS = {
  code: 'code', title: 'title', brief: 'brief', unitId: 'unit_id', dueDate: 'due_date', assigneeId: 'assignee_id', vendorId: 'vendor_id',
} as const

const loadTasks = (projectId: string, vendorId: string | null) => fetchAll<TaskRow>(async (from, to) => {
  const build = (cols: string) => {
    const query = adminClient.from('post_tasks').select(cols).eq('project_id', projectId)
    return (vendorId ? query.eq('vendor_id', vendorId) : query).order('code').order('id').range(from, to)
  }
  const res = await build(TASK_COLUMNS)
  return res.error && isPostSchemaError(res.error) ? build(TASK_COLUMNS_FALLBACK) : res
})

/** A shot this person may see. For a vendor, someone else's shot does not exist. */
async function loadTask(projectId: string, post: PostAccess, taskId: unknown) {
  const parsedId = id.parse(taskId)
  let res = await adminClient.from('post_tasks').select(TASK_COLUMNS).eq('project_id', projectId).eq('id', parsedId).maybeSingle()
  if (res.error && isPostSchemaError(res.error)) {
    res = await adminClient.from('post_tasks').select(TASK_COLUMNS_FALLBACK).eq('project_id', projectId).eq('id', parsedId).maybeSingle()
  }
  if (res.error) throw res.error
  const task = res.data as TaskRow | null
  if (!task || (post.tier === 'vendor' && task.vendor_id !== post.vendorId)) throw new HttpError(404, 'That item was not found.')
  return task
}

interface SceneRow { id: string; scene_number: string; slugline: string; status: string }
const loadScenes = (projectId: string) => fetchAll<SceneRow>((from, to) => adminClient
  .from('script_scenes').select('id, scene_number, slugline, status').eq('project_id', projectId).order('sort_order').order('id').range(from, to))

/** Everything a shot is shown with. Loaded next to the shots, not after them. */
async function loadContext(projectId: string, post: PostAccess) {
  const isVendor = post.tier === 'vendor'
  const [units, scenes, vendors, rolls] = await Promise.all([
    loadUnits(projectId),
    isVendor ? [] : loadScenes(projectId),
    isVendor || hidesPeople(post) ? [] : loadVendors(projectId),
    isVendor ? [] : loadRolls(projectId),
  ])
  return { units, scenes, vendors, rolls }
}

const canFlagReshootRole = (post: PostAccess, kind: string) =>
  post.isOwner || post.tier === 'admin' || post.role === 'executive_producer' || post.role === 'director' || managesTask(post, kind)

const canPromoteRole = (post: PostAccess, kind: string) =>
  post.isOwner || isProducer(post) || post.tier === 'admin' || managesTask(post, kind)

/** What this person may see of the shots. Vendors get their brief and nothing about who else is involved. */
async function present(post: PostAccess, userId: string, tasks: TaskRow[], { units, scenes, vendors, rolls }: Awaited<ReturnType<typeof loadContext>>) {
  const isVendor = post.tier === 'vendor'
  const hidden = isVendor || hidesPeople(post)
  const names = hidden ? new Map<string, string>() : await userNames([...new Set(tasks.flatMap(task => task.assignee_id ?? []))])
  const unitLabels = new Map(units.map(unit => [unit.id, unit.label] as const))
  const vendorNames = new Map(vendors.map(vendor => [vendor.id, vendor.name] as const))
  const sceneOf = new Map(scenes.map(scene => [scene.id, scene] as const))
  const footage = rolls.map(roll => ({ ...roll, numbers: sceneTokens(roll.scenes) }))

  return tasks.map(task => {
    // One cut from the script since is no longer linked.
    const taskSceneIds = sceneIdsOf(task).filter(sceneId => sceneOf.has(sceneId))
    const scene = task.scene_id ? sceneOf.get(task.scene_id) : null
    const number = sceneToken(scene?.scene_number ?? task.scene_number ?? '')
    const shot = footage.filter(roll => taskSceneIds.some(sceneId => roll.sceneIds.includes(sceneId)) || (number && roll.numbers.includes(number)))
    const notOnSan = shot.find(roll => roll.san.state !== 'verified')
    const noProxy = shot.find(roll => roll.proxyStatus !== 'done')
    const ingestWarningReason = notOnSan ? `Roll ${notOnSan.roll} is not verified on SAN yet.` : noProxy ? `Proxy not ready on Roll ${noProxy.roll}.` : null

    return {
      id: task.id,
      code: task.code,
      kind: task.kind,
      kindTitle: getTaskKind(task.kind)?.title ?? task.kind,
      stage: getTaskKind(task.kind)?.stage ?? null,
      title: task.title,
      brief: task.brief,
      status: task.status,
      version: task.version,
      dueDate: task.due_date,
      unitId: task.unit_id,
      unitLabel: unitLabels.get(task.unit_id ?? '') ?? null,
      // Follows the script when it is revised; the copy is what is left once the scene is gone.
      sceneNumber: scene?.scene_number ?? task.scene_number,
      ...(!isVendor && {
        sceneId: task.scene_id,
        sceneIds: taskSceneIds,
        scene: scene ? { slugline: scene.slugline, omitted: scene.status === 'omitted', status: scene.status } : null,
        sceneGone: Boolean(task.scene_number && !task.scene_id),
        flaggedForReshootAt: task.flagged_for_reshoot_at ?? null,
        ingestWarning: Boolean(ingestWarningReason),
        ingestWarningReason,
        canFlagReshoot: taskSceneIds.length > 0 && canFlagReshootRole(post, task.kind),
        canPromoteToDelivery: task.status === 'approved' && canPromoteRole(post, task.kind),
      }),
      ...(!hidden && {
        assigneeId: task.assignee_id,
        assigneeName: task.assignee_id ? names.get(task.assignee_id) ?? 'Former member' : null,
        vendorId: task.vendor_id,
        vendorName: task.vendor_id ? vendorNames.get(task.vendor_id) ?? 'Former vendor' : null,
      }),
      canManage: managesTask(post, task.kind),
      canWork: worksOnTask(post, userId, task),
      nextStatuses: nextStatuses(post, userId, task),
    }
  })
}

pipelineRouter.get('/', asyncHandler(async (req, res) => {
  const { post, projectId, userId } = actorOf(req)
  const { stage, status, unitId, mine, search, offset, limit } = listSchema.parse(req.query)
  // ponytail: loads all of a project's shots to count and filter them; fine for a few thousand. Count in the database if one outgrows that.
  const [all, context] = await Promise.all([loadTasks(projectId, post.vendorId), loadContext(projectId, post)])
  const { units } = context
  const term = search?.toLowerCase()

  const counts = Object.fromEntries((Object.keys(POST_STAGES) as PostStage[]).map(key => {
    // Omitted shots are no longer work to be done.
    const live = all.filter(task => getTaskKind(task.kind)?.stage === key && task.status !== 'omitted')
    return [key, { total: live.length, approved: live.filter(task => task.status === 'approved').length, inReview: live.filter(task => task.status === 'in_review').length }]
  }))
  const matching = all.filter(task =>
    (!stage || getTaskKind(task.kind)?.stage === stage)
    && (!status || task.status === status)
    && (!unitId || task.unit_id === unitId)
    && (!mine || task.assignee_id === userId)
    && (!term || [task.code, task.title, task.scene_number ?? ''].some(value => value.toLowerCase().includes(term))))

  // Vendors are offered only the episodes they have work in.
  res.json({
    tasks: await present(post, userId, matching.slice(offset, offset + limit), context),
    units: post.tier === 'vendor' ? units.filter(unit => all.some(task => task.unit_id === unit.id)) : units,
    total: matching.length,
    counts,
    kinds: Object.entries(TASK_KINDS).filter(([key]) => managesTask(post, key)).map(([key, kind]) => ({ key, ...kind })),
  })
}))

/** What someone who hands out work can choose from. */
pipelineRouter.get('/options', requirePost('pipeline', 'manage'), asyncHandler(async (req, res) => {
  const { post, projectId } = actorOf(req)
  const [units, scenes, vendors, members] = await Promise.all([loadUnits(projectId), loadScenes(projectId), loadVendors(projectId), loadMembers(projectId)])
  const people = members.filter(member => canBeAssigned(post, member.post))
  const names = await userNames(people.map(member => member.userId))
  res.json({
    units,
    scenes: scenes.map(scene => ({ id: scene.id, number: scene.scene_number, slugline: scene.slugline })),
    vendors: vendors.filter(vendor => canHire(post, vendor.type)).map(({ id: vendorId, name }) => ({ id: vendorId, name })),
    people: people.map(member => ({ id: member.userId, name: names.get(member.userId) ?? 'ProdSync User', title: member.post!.title })),
  })
}))

/** Heads give work to their own department's people and vendors, Post admins to anyone's. */
const inReach = (post: PostAccess, department: string | null | undefined) => post.tier !== 'dept_head' || department === post.department
const canBeAssigned = (post: PostAccess, target: PostAccess | null) =>
  Boolean(target && ['admin', 'dept_head', 'crew'].includes(target.tier) && inReach(post, target.department))

const ONE_OWNER = 'Give the work to a person or to a vendor, not both.'

async function checkLinks(projectId: string, post: PostAccess, links: { unitId?: string | null; assigneeId?: string | null; vendorId?: string | null }) {
  if (links.assigneeId && links.vendorId) throw new HttpError(400, ONE_OWNER)
  const [units, members, vendors] = await Promise.all([
    links.unitId ? loadUnits(projectId) : null,
    links.assigneeId ? loadMembers(projectId) : null,
    links.vendorId ? loadVendors(projectId) : null,
  ])
  if (units && !units.some(unit => unit.id === links.unitId)) throw new HttpError(400, 'That episode or reel no longer exists.')
  if (members && !canBeAssigned(post, members.find(member => member.userId === links.assigneeId)?.post ?? null)) throw new HttpError(400, 'You cannot give this work to that person.')
  const vendor = vendors?.find(item => item.id === links.vendorId)
  if (vendors && !(vendor && canHire(post, vendor.type))) throw new HttpError(400, 'You cannot give this work to that vendor.')
  return { vendorName: vendor?.name ?? null }
}

pipelineRouter.post('/', requirePost('pipeline', 'manage'), requireIdempotency('post:tasks:create'), asyncHandler(async (req, res) => {
  const actor = actorOf(req)
  const payload = createSchema.parse(req.body)
  if (!managesTask(actor.post, payload.kind)) throw new HttpError(403, 'You can only add work for your own department.')
  const { codes } = payload
  if (new Set(codes.map(code => code.toLowerCase())).size !== codes.length) throw new HttpError(400, 'The same code is in the list twice.')
  const [scenes, { vendorName }] = await Promise.all([
    resolveScenes(actor.projectId, sceneIdsOf({ scene_id: payload.sceneId, scene_ids: payload.sceneIds })),
    checkLinks(actor.projectId, actor.post, payload),
  ])

  // One statement, so either all of them are added or none.
  const baseRows = codes.map(code => ({
    project_id: actor.projectId, kind: payload.kind, code, title: payload.title, brief: payload.brief, unit_id: payload.unitId,
    scene_id: scenes[0]?.id ?? null, scene_number: scenes[0]?.scene_number ?? null, status: 'not_started', version: 0,
    assignee_id: payload.assigneeId, vendor_id: payload.vendorId, due_date: payload.dueDate, created_by: actor.userId,
  }))
  let insertRes = await adminClient
    .from('post_tasks')
    .insert(baseRows.map(r => ({ ...r, scene_ids: scenes.map(scene => scene.id) })))
    .select('id')
  if (insertRes.error && isPostSchemaError(insertRes.error)) {
    insertRes = await adminClient.from('post_tasks').insert(baseRows).select('id')
  }
  const { data, error } = insertRes
  if (error) throwCodeTaken(error)

  const kind = getTaskKind(payload.kind)!
  await audit(actor, {
    area: 'pipeline', department: kind.department, action: 'added', entity: 'task', entityId: codes.length === 1 ? data![0].id : null,
    label: codes.length === 1 ? codes[0] : `${codes.length} items`,
    details: { kind: kind.title, ...(codes.length > 1 && { codes: codes.join(', ') }), ...(vendorName && { vendor: vendorName }) },
  })
  res.status(201).json({ ids: (data as Array<{ id: string }>).map(row => row.id) })
}))

function throwCodeTaken(error: { code?: string }): never {
  if (error.code === '23505') throw new HttpError(409, 'That code is already used on this project. Nothing was saved.')
  throw error
}

async function loadSceneContinuityContext(projectId: string, sceneId: string | null) {
  if (!sceneId) return null
  // Only for show: a table that cannot be read must not keep the shot from opening.
  const all = <T>(table: string, columns: string) => fetchAll<T>((from, to) => adminClient.from(table).select(columns).eq('project_id', projectId).order('id').range(from, to)).catch(() => [])
  const [sceneRes, locations, continuity, costumes] = await Promise.all([
    adminClient.from('script_scenes').select('id, scene_number, slugline, int_ext, location_name, time_of_day, status').eq('project_id', projectId).eq('id', sceneId).maybeSingle(),
    all<{ scene_id?: string | null; scene_ids?: string[] | null }>('locations', 'id, scene_id, scene_ids'),
    all<{ scene_id?: string | null; scene_number?: string | null }>('continuity_logs', 'id, scene_id, scene_number'),
    all<{ scene_id?: string | null; last_used_scene?: string | null }>('costumes', 'id, scene_id, last_used_scene'),
  ])
  if (sceneRes.error || !sceneRes.data) return null
  const sc = sceneRes.data as { id: string; scene_number: string; slugline: string; int_ext: string; location_name: string | null; time_of_day: string | null; status: string }
  const here = (row: { scene_id?: string | null }, number?: string | null) => row.scene_id === sc.id || (Boolean(number) && sceneToken(number!) === sceneToken(sc.scene_number))
  return {
    sceneId: sc.id,
    sceneNumber: sc.scene_number,
    slugline: sc.slugline,
    intExt: sc.int_ext,
    locationName: sc.location_name,
    timeOfDay: sc.time_of_day,
    status: sc.status,
    locationsCount: locations.filter(row => sceneIdsOf(row).includes(sc.id)).length,
    wardrobeCount: continuity.filter(row => here(row, row.scene_number)).length + costumes.filter(row => here(row, row.last_used_scene)).length,
  }
}

pipelineRouter.get('/:taskId', asyncHandler(async (req, res) => {
  const { post, projectId, userId } = actorOf(req)
  const taskId = id.parse(req.params.taskId)
  // Side by side: when the shot is not theirs to see, the first of these throws and the rest is never sent.
  const [task, context, rows] = await Promise.all([loadTask(projectId, post, taskId), loadContext(projectId, post), fetchAll<EventRow>((from, to) => {
    let query = adminClient.from('post_task_events').select(EVENT_COLUMNS).eq('project_id', projectId).eq('task_id', taskId)
    // Only what happened while this vendor had the shot, and never the production's own notes.
    if (post.tier === 'vendor') query = query.eq('vendor_id', post.vendorId).eq('internal', false)
    if (hidesPeople(post)) query = query.eq('internal', false)
    return query.order('seq', { ascending: false }).range(from, to)
  })])
  const sceneContext = post.tier === 'vendor' ? null : await loadSceneContinuityContext(projectId, task.scene_id)
  // OTT executives are not told which vendor has a shot, so what they write must not go straight to that vendor.
  const fromNetwork = (row: EventRow) => Boolean(row.vendor_id) && isNetworkRole(row.author_role)
  res.json({
    task: (await present(post, userId, [task], context))[0],
    sceneContext,
    canComment: canComment(post, userId, task),
    // Only the production can decide what a vendor gets to read.
    canShare: post.tier !== 'vendor' && Boolean(task.vendor_id) && !hidesPeople(post),
    events: rows.filter(row => post.tier !== 'vendor' || !fromNetwork(row)).map(row => ({
      id: row.id, kind: row.kind, internal: row.internal || (fromNetwork(row) && !hidesPeople(post)), body: row.body, version: row.version, link: row.link, checksum: row.checksum,
      from: row.from_status, to: row.to_status, createdAt: row.created_at,
      author: visibleAuthor(post, { name: row.author_name, role: row.author_role }),
    })),
  })
}))

const canComment = (post: PostAccess, userId: string, task: TaskRow) => canPost(post, 'pipeline', 'comment') || worksOnTask(post, userId, task)

async function addEvent(actor: ReturnType<typeof actorOf>, task: TaskRow, event: Partial<Omit<EventRow, 'id'>> & Pick<EventRow, 'kind'>) {
  const { error } = await adminClient.from('post_task_events').insert({
    internal: false, body: '', ...event,
    project_id: actor.projectId, task_id: task.id, vendor_id: task.vendor_id,
    author_id: actor.userId, author_name: actor.name, author_role: actor.post.title,
  })
  return error as { code?: string } | null
}

pipelineRouter.patch('/:taskId', requirePost('pipeline', 'manage'), asyncHandler(async (req, res) => {
  const actor = actorOf(req)
  const task = await loadTask(actor.projectId, actor.post, req.params.taskId)
  if (!managesTask(actor.post, task.kind)) throw new HttpError(403, 'You can only change your own department\'s work.')
  const payload = updateSchema.parse(req.body)
  if (payload.assigneeId && payload.vendorId) throw new HttpError(400, ONE_OWNER)
  // Giving the work to one side takes it from the other.
  if (payload.assigneeId && payload.vendorId === undefined) payload.vendorId = null
  if (payload.vendorId && payload.assigneeId === undefined) payload.assigneeId = null

  const changed = (Object.keys(FIELD_COLUMNS) as Array<keyof typeof FIELD_COLUMNS>).filter(key => payload[key] !== undefined && payload[key] !== task[FIELD_COLUMNS[key]])
  const wanted = wantedScenes(payload, task)
  if (changed.length === 0 && !wanted) return res.json({ ok: true })
  // Checks only what is new: a link that has gone stale since must not block an unrelated edit.
  const [scenes] = await Promise.all([
    wanted ? resolveScenes(actor.projectId, wanted, sceneIdsOf(task)) : null,
    checkLinks(actor.projectId, actor.post, Object.fromEntries(changed.map(key => [key, payload[key]]))),
  ])

  const updateBody: Record<string, unknown> = {
    ...Object.fromEntries(changed.map(key => [FIELD_COLUMNS[key], payload[key]])),
    ...(scenes && { scene_id: scenes[0]?.id ?? null, scene_number: scenes[0]?.scene_number ?? null, scene_ids: scenes.map(scene => scene.id) }),
  }
  let updateRes = await adminClient.from('post_tasks').update(updateBody).eq('project_id', actor.projectId).eq('id', task.id).select('id')
  if (updateRes.error && isPostSchemaError(updateRes.error) && 'scene_ids' in updateBody) {
    delete updateBody.scene_ids
    updateRes = await adminClient.from('post_tasks').update(updateBody).eq('project_id', actor.projectId).eq('id', task.id).select('id')
  }
  const { data, error } = updateRes
  if (error?.code === '23514') throw new HttpError(409, 'Someone else just changed who has this work. Reload and try again.')
  if (error) throwCodeTaken(error)
  if (!data?.length) throw new HttpError(404, 'That item was not found.')

  const [units, vendors, names] = await Promise.all([
    changed.includes('unitId') ? loadUnits(actor.projectId) : [],
    changed.includes('vendorId') ? loadVendors(actor.projectId) : [],
    changed.includes('assigneeId') ? userNames([task.assignee_id, payload.assigneeId].flatMap(value => value ?? [])) : new Map<string, string>(),
  ])
  const show = (key: keyof typeof FIELD_COLUMNS, value: string | null | undefined) => {
    if (!value) return null
    if (key === 'unitId') return units.find(unit => unit.id === value)?.label ?? 'a removed item'
    if (key === 'vendorId') return vendors.find(vendor => vendor.id === value)?.name ?? 'a former vendor'
    if (key === 'assigneeId') return names.get(value) ?? 'a former member'
    return value
  }
  const auditNames = { unitId: 'item', vendorId: 'vendor', assigneeId: 'assignedTo' } as Record<string, string>
  await audit(actor, {
    area: 'pipeline', department: getTaskKind(task.kind)!.department, action: 'updated', entity: 'task', entityId: task.id, label: payload.code ?? task.code,
    details: {
      ...Object.fromEntries(changed.map(key => [auditNames[key] ?? key, { from: show(key, task[FIELD_COLUMNS[key]]), to: show(key, payload[key]) }])),
      ...(scenes && { scene: { from: task.scene_number, to: scenes.map(scene => scene.scene_number).join(', ') || null } }),
    },
  })
  res.json({ ok: true })
}))

/** Moves the shot on, unless someone else moved it (or gave it away) in the meantime. */
async function moveTask(projectId: string, task: TaskRow, change: Partial<Pick<TaskRow, 'status' | 'version'>>) {
  let query = adminClient.from('post_tasks').update(change).eq('project_id', projectId).eq('id', task.id).eq('status', task.status).eq('version', task.version)
  query = task.vendor_id ? query.eq('vendor_id', task.vendor_id) : query.is('vendor_id', null)
  const { data, error } = await query.select('id')
  if (error) throw error
  if (!data?.length) throw new HttpError(409, 'Someone else just changed this. Reload and try again.')
}

pipelineRouter.post('/:taskId/status', requirePost('pipeline', 'write'), asyncHandler(async (req, res) => {
  const actor = actorOf(req)
  const { status, from, version, note } = statusSchema.parse(req.body)
  const task = await loadTask(actor.projectId, actor.post, req.params.taskId)
  if (!worksOnTask(actor.post, actor.userId, task)) throw new HttpError(403, 'You cannot set this status.')
  if (status === task.status) throw new HttpError(409, 'It already has that status.')
  if (!nextStatuses(actor.post, actor.userId, task).includes(status)) throw new HttpError(403, 'You cannot set this status.')
  if (from !== task.status || version !== task.version) throw new HttpError(409, 'This changed while you had it open. Look at the latest version, then decide.')
  if (status === 'changes_requested' && !note) throw new HttpError(400, 'Say what needs to change.')

  await moveTask(actor.projectId, task, { status })
  const error = await addEvent(actor, task, { kind: 'status', body: note, from_status: task.status, to_status: status })
  if (error) throw error
  await audit(actor, {
    area: 'pipeline', department: getTaskKind(task.kind)!.department, action: status === 'approved' ? 'approved' : 'changed the status of', entity: 'task', entityId: task.id, label: task.code,
    details: { status: { from: task.status, to: status }, ...(task.version > 0 && { version: task.version }), ...(note && { note }) },
  })
  res.json({ ok: true })
}))

/** A new version of the work: where the file is, never the file itself. It goes to review. */
pipelineRouter.post('/:taskId/versions', requirePost('pipeline', 'write'), requireIdempotency('post:tasks:version'), asyncHandler(async (req, res) => {
  const actor = actorOf(req)
  const payload = versionSchema.parse(req.body)
  const task = await loadTask(actor.projectId, actor.post, req.params.taskId)
  if (!worksOnTask(actor.post, actor.userId, task)) throw new HttpError(403, 'This is not assigned to you.')
  if (['approved', 'on_hold', 'omitted'].includes(task.status)) throw new HttpError(409, 'This is closed. Ask the head of department to reopen it first.')

  // The shot moves first: whoever loses to someone else's change has then left nothing in the history.
  const version = task.version + 1
  await moveTask(actor.projectId, task, { status: 'in_review', version })
  const error = await addEvent(actor, task, { kind: 'version', version, link: payload.link, checksum: payload.checksum || null, body: payload.note, from_status: task.status, to_status: 'in_review' })
  if (error) throw error
  await audit(actor, {
    area: 'pipeline', department: getTaskKind(task.kind)!.department, action: 'submitted a version of', entity: 'task', entityId: task.id, label: task.code,
    details: { version, ...(payload.checksum && { checksum: payload.checksum }) },
  })
  res.status(201).json({ version })
}))

pipelineRouter.post('/:taskId/notes', asyncHandler(async (req, res) => {
  const actor = actorOf(req)
  const { body, shared } = noteSchema.parse(req.body)
  const task = await loadTask(actor.projectId, actor.post, req.params.taskId)
  if (!canComment(actor.post, actor.userId, task)) throw new HttpError(403, 'Your Post Production role does not allow this.')
  // On a vendor's shot, a note stays inside the production unless its writer chooses to share it.
  const internal = actor.post.tier !== 'vendor' && !hidesPeople(actor.post) && Boolean(task.vendor_id) && !shared
  const error = await addEvent(actor, task, { kind: 'note', body, internal })
  if (error) throw error
  res.status(201).json({ ok: true })
}))

pipelineRouter.post('/:itemId/flag-reshoot', asyncHandler(async (req, res) => {
  const actor = actorOf(req)
  const { note } = reshootSchema.parse(req.body ?? {})
  const task = await loadTask(actor.projectId, actor.post, req.params.itemId)
  if (!canFlagReshootRole(actor.post, task.kind)) {
    throw new HttpError(403, 'Only the Project Owner, Executive Producer, Director, Post Admin, or department head can flag a scene for reshoot.')
  }
  const linked = sceneIdsOf(task)
  if (linked.length === 0) throw new HttpError(400, 'Link this item to a script scene first before flagging a reshoot.')
  const { data, error: sceneError } = await adminClient.from('script_scenes').select('id, scene_number, status').eq('project_id', actor.projectId).in('id', linked)
  if (sceneError) throw sceneError
  // A scene that was cut from the film is not to be shot again.
  const scenes = ((data ?? []) as Array<Pick<SceneRow, 'id' | 'scene_number' | 'status'>>).filter(scene => scene.status !== 'omitted')
  if (scenes.length === 0) throw new HttpError(409, 'The linked scene is no longer in the script.')

  // One after the other: each of them locks the whole script for a moment.
  for (const scene of scenes) {
    if (scene.status !== 'reshoot') await updateWorkingSceneStatus({ projectId: actor.projectId, sceneId: scene.id, userId: actor.userId, input: { status: 'reshoot', demoteCurrentTo: 'wrapped' } })
  }
  const now = new Date().toISOString()
  const { error } = await adminClient.from('post_tasks').update({ flagged_for_reshoot_at: now }).eq('project_id', actor.projectId).eq('id', task.id)
  if (error && !isPostSchemaError(error)) throw error

  const scenesFlagged = scenes.map(scene => `SC ${scene.scene_number}`).join(', ')
  const eventError = await addEvent(actor, task, { kind: 'note', internal: true, body: `Flagged ${scenesFlagged} for reshoot${note ? `: ${note}` : '.'}` })
  if (eventError) throw eventError
  await audit(actor, {
    area: 'pipeline', department: getTaskKind(task.kind)!.department, action: 'flagged scene for reshoot on', entity: 'task', entityId: task.id, label: task.code,
    details: { scenes: scenesFlagged, ...(note && { note }) },
  })
  res.json({ ok: true, scenesFlagged, flaggedAt: now })
}))

const PROMOTE_KIND: Record<string, keyof typeof DELIVERABLE_KINDS> = {
  offline_edit: 'picture_master',
  online_edit: 'picture_master',
  vfx_shot: 'vfx_elements',
  grade: 'picture_master',
  finishing: 'picture_master',
  dialogue_edit: 'audio_mix',
  adr: 'audio_mix',
  foley: 'audio_mix',
  sound_design: 'audio_mix',
  music: 'music_stems',
  final_mix: 'audio_mix',
}

pipelineRouter.post('/:itemId/promote-to-delivery', requireIdempotency('post:tasks:promote'), asyncHandler(async (req, res) => {
  const actor = actorOf(req)
  const payload = promoteSchema.parse(req.body ?? {})
  const task = await loadTask(actor.projectId, actor.post, req.params.itemId)
  if (!canPromoteRole(actor.post, task.kind)) {
    throw new HttpError(403, 'Only the Project Owner, Executive Producer, Post Admin, or department head can promote items to Delivery & QC.')
  }
  if (task.status !== 'approved') {
    throw new HttpError(409, 'Approve this item first before promoting it to Delivery & QC.')
  }

  const { data: versions, error: versionError } = await adminClient.from('post_task_events').select('link, checksum')
    .eq('project_id', actor.projectId).eq('task_id', task.id).eq('kind', 'version').order('version', { ascending: false }).limit(1)
  if (versionError) throw versionError
  const { link = null, checksum = null } = (versions?.[0] ?? {}) as { link?: string | null; checksum?: string | null }
  const body = `Promoted from ${task.code}${task.title ? ` · ${task.title}` : ''}.`

  // Sent before: the next version goes to the same deliverable, unless they ask for another one.
  let targetId = payload.deliverableId
  if (!targetId && !payload.name && !payload.unitId && !payload.kind) {
    const { data, error } = await adminClient.from('post_deliverables').select('id')
      .eq('project_id', actor.projectId).eq('source_pipeline_item_id', task.id).is('deleted_at', null).order('created_at', { ascending: false }).limit(1)
    if (error && !isPostSchemaError(error)) throw error
    targetId = (data as Array<{ id: string }> | null)?.[0]?.id
  }

  if (targetId) {
    const item = await loadDeliverable(actor.projectId, actor.post, targetId)
    if (!link) throw new HttpError(400, 'This item has no version yet, so there is no file to send.')
    if (!DELIVERABLE_OPEN.includes(item.status)) throw new HttpError(409, `${item.name} is with QC or has passed. Ask a Post admin to reopen it first.`)
    if (item.status === 'uploaded') {
      const { data, error } = await adminClient.from('post_deliverable_events').select('link, checksum')
        .eq('project_id', actor.projectId).eq('deliverable_id', item.id).eq('kind', 'version').eq('version', item.version).maybeSingle()
      if (error) throw error
      if (data?.link === link && (data?.checksum ?? null) === checksum) throw new HttpError(409, `This version is already in Delivery & QC as ${item.name}.`)
    }
    const version = item.version + 1
    await moveItem(actor.projectId, item, { status: 'uploaded', version, uploaded_by: actor.userId, submitted_by: null, source_pipeline_item_id: task.id })
    await record(actor, item, 'promoted', { kind: 'version', version, link, checksum, body }, { fromPipelineItem: task.code })
    return res.status(201).json({ deliverableId: item.id, name: item.name, status: 'uploaded' })
  }

  const targetUnitId = payload.unitId ?? task.unit_id
  if (!targetUnitId) throw new HttpError(400, 'Assign an episode or reel first before promoting to Delivery & QC.')
  const unit = (await loadUnits(actor.projectId)).find(item => item.id === targetUnitId)
  if (!unit) throw new HttpError(404, 'That episode or reel no longer exists.')

  const deliverableKind = payload.kind ?? PROMOTE_KIND[task.kind] ?? 'other'
  const baseName = (payload.name || `${task.code}${task.title ? ` · ${task.title}` : ''}`).slice(0, 160)
  const nextStatus = link ? 'uploaded' : 'waiting'
  const baseInsert = {
    project_id: actor.projectId,
    unit_id: targetUnitId,
    kind: deliverableKind,
    name: baseName,
    spec: payload.spec ?? task.brief ?? '',
    due_date: task.due_date,
    vendor_id: task.vendor_id,
    status: nextStatus,
    version: link ? 1 : 0,
    uploaded_by: link ? actor.userId : null,
    submitted_by: null,
    created_by: actor.userId,
  }

  let insertRes = await adminClient
    .from('post_deliverables')
    .insert({ ...baseInsert, source_pipeline_item_id: task.id })
    .select('id')
    .single()
  if (insertRes.error && isPostSchemaError(insertRes.error)) {
    insertRes = await adminClient.from('post_deliverables').insert(baseInsert).select('id').single()
  }
  if (insertRes.error?.code === '23505') {
    throw new HttpError(409, `${unit.label} already has a deliverable named "${baseName}". Pick it to update its version or choose another name.`)
  }
  if (insertRes.error || !insertRes.data) throw insertRes.error ?? new Error('Could not create deliverable.')

  const item = { id: insertRes.data.id as string, kind: deliverableKind, name: baseName, unit_id: targetUnitId, vendor_id: task.vendor_id }
  if (link) await record(actor, item, 'promoted', { kind: 'version', version: 1, link, checksum, body }, { fromPipelineItem: task.code })
  else {
    await audit(actor, {
      area: 'deliverables', department: DELIVERABLE_KINDS[deliverableKind]?.department, action: 'promoted', entity: 'deliverable', entityId: item.id, label: `${baseName}, ${unit.label}`,
      details: { fromPipelineItem: task.code },
    })
  }
  res.status(201).json({ deliverableId: item.id, name: baseName, status: nextStatus })
}))
