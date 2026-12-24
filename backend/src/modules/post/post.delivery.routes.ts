import { Router } from 'express'
import { z } from 'zod'
import { adminClient } from '../../config/supabaseClient'
import { requireIdempotency } from '../../middleware/idempotency.middleware'
import { asyncHandler } from '../../utils/asyncHandler'
import { HttpError } from '../../utils/httpError'
import {
  deliverableRights, DELIVERABLE_KINDS, DELIVERABLE_OPEN, isExpired, known, MILESTONES, readMilestones,
  type DeliverableStatus, type Milestone, type SignOffRow,
} from '../../utils/postDelivery'
import { formatPostUnitTitle, getPostFormatMeta } from '../../utils/postFormats'
import { isProducer } from '../../utils/postFinance'
import { canPost, hidesPeople, visibleAuthor, type PostAccess } from '../../utils/postRoles'
import { postChanged } from './post.cache'
import { actorOf, audit, dateSchema, fetchAll, isPostSchemaError, loadProjectFormat, loadUnits, loadVendors, requirePost, throwConflict } from './post.shared'

// Delivery checklist, QC and executive sign-off: /api/projects/:projectId/post/deliverables
export const deliveryRouter = Router({ mergeParams: true })
deliveryRouter.use(requirePost('deliverables', 'read'))

const MAX_NEW = 500
const SEVERITIES = ['critical', 'major', 'minor'] as const
const ISSUE_CATEGORIES = ['Video', 'Audio', 'Subtitles', 'Sync', 'S&P', 'Other'] as const
type Severity = (typeof SEVERITIES)[number]

const id = z.string().uuid()
const text = (max: number) => z.string().trim().max(max)
export const kindSchema = z.string().refine(key => known(DELIVERABLE_KINDS, key), 'Choose the kind of deliverable.')
const nameSchema = text(160).min(1, 'Enter a name.')
const versionNumber = z.number().int().min(0)
const createSchema = z.object({
  unitIds: z.array(id).min(1, 'Choose at least one episode or reel.').max(200),
  items: z.array(z.object({ kind: kindSchema, name: nameSchema, spec: text(4000).default('') })).min(1, 'Add at least one deliverable.').max(50),
  dueDate: dateSchema.default(null),
  vendorId: id.nullable().default(null),
}).refine(value => value.unitIds.length * value.items.length <= MAX_NEW, `Add at most ${MAX_NEW} at a time.`)
const updateSchema = z.object({ unitId: id, kind: kindSchema, name: nameSchema, spec: text(4000), dueDate: dateSchema, vendorId: id.nullable() }).partial()
const uploadSchema = z.object({ link: text(2000).min(1, 'Paste a link or the file\'s location.'), checksum: text(128).default(''), note: text(4000).default('') })
const decisionSchema = z.object({ action: z.enum(['submit', 'pass', 'reject', 'reopen']), version: versionNumber, note: text(4000).default('') })
const issueSchema = z.object({
  version: versionNumber,
  timecode: z.string().trim().regex(/^\d{2}:[0-5]\d:[0-5]\d([:;]\d{2})?$/, 'Write the timecode as HH:MM:SS, or HH:MM:SS:FF with frames.'),
  severity: z.enum(SEVERITIES),
  category: z.enum(ISSUE_CATEGORIES).nullish(),
  note: text(2000).min(1, 'Describe the issue.'),
})
const seedPresetSchema = z.object({ unitId: id })
const closeSchema = z.object({ note: text(2000).default('') })
const signOffSchema = z.object({
  unitId: id,
  milestone: z.enum(Object.keys(MILESTONES) as [Milestone, ...Milestone[]]),
  decision: z.enum(['approved', 'declined']),
  /** What was on screen, so nobody signs something that changed in the meantime. */
  state: z.string().min(1).max(64),
  note: text(4000).default(''),
})

interface DeliverableRow {
  id: string
  unit_id: string
  kind: string
  name: string
  spec: string
  due_date: string | null
  vendor_id: string | null
  status: DeliverableStatus
  version: number
  uploaded_by: string | null
  submitted_by: string | null
  source_pipeline_item_id?: string | null
}
interface IssueRow {
  id: string
  deliverable_id: string
  version: number
  timecode: string
  severity: Severity
  category?: string | null
  note: string
  logged_by_name: string
  created_at: string
  closed_at: string | null
  closed_by_name: string | null
  closed_version: number | null
  close_note: string
}
interface EventRow {
  id: string
  kind: 'version' | 'submitted' | 'passed' | 'rejected' | 'reopened'
  version: number
  body: string
  link: string | null
  checksum: string | null
  author_name: string
  author_role: string
  created_at: string
}

const COLUMNS = 'id, unit_id, kind, name, spec, due_date, vendor_id, status, version, uploaded_by, submitted_by, source_pipeline_item_id'
const COLUMNS_FALLBACK = 'id, unit_id, kind, name, spec, due_date, vendor_id, status, version, uploaded_by, submitted_by'
const ISSUE_COLUMNS = 'id, deliverable_id, version, timecode, severity, category, note, logged_by_name, created_at, closed_at, closed_by_name, closed_version, close_note'
const ISSUE_COLUMNS_FALLBACK = 'id, deliverable_id, version, timecode, severity, note, logged_by_name, created_at, closed_at, closed_by_name, closed_version, close_note'
const EVENT_COLUMNS = 'id, kind, version, body, link, checksum, author_name, author_role, created_at'
const FIELD_COLUMNS = { unitId: 'unit_id', kind: 'kind', name: 'name', spec: 'spec', dueDate: 'due_date', vendorId: 'vendor_id' } as const

const loadDeliverables = (projectId: string, vendorId: string | null = null) => fetchAll<DeliverableRow>(async (from, to) => {
  const build = (cols: string) => {
    const query = adminClient.from('post_deliverables').select(cols).eq('project_id', projectId).is('deleted_at', null)
    return (vendorId ? query.eq('vendor_id', vendorId) : query).order('created_at').order('id').range(from, to)
  }
  const res = await build(COLUMNS)
  return res.error && isPostSchemaError(res.error) ? build(COLUMNS_FALLBACK) : res
})

/** An item this person may see. For a vendor, someone else's does not exist. */
export async function loadDeliverable(projectId: string, post: PostAccess, itemId: unknown) {
  const parsedId = id.parse(itemId)
  let res = await adminClient.from('post_deliverables').select(COLUMNS)
    .eq('project_id', projectId).eq('id', parsedId).is('deleted_at', null).maybeSingle()
  if (res.error && isPostSchemaError(res.error)) {
    res = await adminClient.from('post_deliverables').select(COLUMNS_FALLBACK)
      .eq('project_id', projectId).eq('id', parsedId).is('deleted_at', null).maybeSingle()
  }
  if (res.error) throw res.error
  const item = res.data as DeliverableRow | null
  if (!item || (post.tier === 'vendor' && item.vendor_id !== post.vendorId)) throw new HttpError(404, 'That deliverable was not found.')
  return item
}

/** How an item reads in the audit trail. */
async function labelOf(projectId: string, item: { name: string; unit_id: string }) {
  return `${item.name}, ${(await loadUnits(projectId)).find(unit => unit.id === item.unit_id)?.label ?? 'a removed episode'}`
}

/** Everything an item is shown with. Loaded next to the items, not after them. */
const loadContext = async (projectId: string, post: PostAccess) => {
  const [units, vendors, open] = await Promise.all([
    loadUnits(projectId),
    isHidden(post) ? [] : loadVendors(projectId),
    fetchAll<Pick<IssueRow, 'deliverable_id' | 'severity'>>((from, to) => adminClient.from('post_qc_issues').select('deliverable_id, severity')
      .eq('project_id', projectId).is('closed_at', null).order('seq').range(from, to)),
  ])
  return { units, vendors, open }
}
const isHidden = (post: PostAccess) => post.tier === 'vendor' || hidesPeople(post)

function present(post: PostAccess, userId: string, items: DeliverableRow[], { units, vendors, open }: Awaited<ReturnType<typeof loadContext>>) {
  const hidden = isHidden(post)
  const unitLabels = new Map(units.map(unit => [unit.id, unit.label] as const))
  const vendorNames = new Map(vendors.map(vendor => [vendor.id, vendor.name] as const))
  const issues = new Map<string, Record<Severity, number>>()
  for (const issue of open) {
    const counts = issues.get(issue.deliverable_id) ?? { critical: 0, major: 0, minor: 0 }
    counts[issue.severity] += 1
    issues.set(issue.deliverable_id, counts)
  }
  return items.map(item => ({
    id: item.id,
    unitId: item.unit_id,
    unitLabel: unitLabels.get(item.unit_id) ?? null,
    kind: item.kind,
    kindTitle: DELIVERABLE_KINDS[item.kind]?.title ?? item.kind,
    name: item.name,
    spec: item.spec,
    dueDate: item.due_date,
    status: item.status,
    version: item.version,
    sourcePipelineItemId: item.source_pipeline_item_id ?? null,
    openIssues: issues.get(item.id) ?? { critical: 0, major: 0, minor: 0 },
    ...(!hidden && { vendorId: item.vendor_id, vendorName: item.vendor_id ? vendorNames.get(item.vendor_id) ?? 'Former vendor' : null }),
    ...deliverableRights(post, userId, item),
  }))
}

deliveryRouter.get('/', asyncHandler(async (req, res) => {
  const { post, projectId, userId } = actorOf(req)
  const { unitId } = z.object({ unitId: id.optional() }).parse(req.query)
  // ponytail: reads the whole checklist and filters it here; a long series has a few hundred items.
  const [all, context] = await Promise.all([loadDeliverables(projectId, post.vendorId), loadContext(projectId, post)])
  const manages = canPost(post, 'deliverables', 'manage')
  const { units, vendors } = context
  const place = new Map(units.map((unit, index) => [unit.id, index] as const))
  // By episode, then by name: items added together share one timestamp, so sorting by date would shuffle them.
  const shown = all.filter(item => !unitId || item.unit_id === unitId).sort((a, b) =>
    (place.get(a.unit_id) ?? units.length) - (place.get(b.unit_id) ?? units.length) || a.name.localeCompare(b.name, 'en', { numeric: true }))
  res.json({
    deliverables: present(post, userId, shown, context),
    // Vendors are offered only the episodes they have work in.
    units: post.tier === 'vendor' ? units.filter(unit => all.some(item => item.unit_id === unit.id)) : units,
    ...(manages && {
      kinds: Object.entries(DELIVERABLE_KINDS).map(([key, { title }]) => ({ key, title })),
      vendors: vendors.filter(vendor => vendor.type).map(({ id: vendorId, name }) => ({ id: vendorId, name })),
    }),
  })
}))

// ─── Milestones ──────────────────────────────────────────────────────────────

type TaskItem = { id: string; unit_id: string | null; kind: string; code: string; status: string; version: number }
type ClearanceItem = { id: string; unit_id: string | null; status: string; version: number; expires_on: string | null }
type CueItem = { id: string; unit_id: string; clearance_id: string | null }

/** Every episode and reel with what its three milestones depend on, and the open work that belongs to none of them. */
async function loadProgress(projectId: string) {
  const [format, units, tasks, deliverables, clearances, cues, signOffs] = await Promise.all([
    loadProjectFormat(projectId),
    adminClient.from('post_units').select('id, kind, number, title, picture_lock_date, finishing_date, delivery_date').eq('project_id', projectId).is('deleted_at', null).order('kind').order('number'),
    fetchAll<TaskItem>((from, to) => adminClient.from('post_tasks').select('id, unit_id, kind, code, status, version')
      .eq('project_id', projectId).neq('status', 'omitted').order('id').range(from, to)),
    loadDeliverables(projectId),
    fetchAll<ClearanceItem>((from, to) => adminClient.from('post_clearances').select('id, unit_id, status, version, expires_on')
      .eq('project_id', projectId).is('deleted_at', null).order('id').range(from, to)),
    fetchAll<CueItem>(async (from, to) => {
      const res = await adminClient.from('post_cues').select('id, unit_id, clearance_id').eq('project_id', projectId).order('id').range(from, to)
      return res.error && isPostSchemaError(res.error) ? { data: [], error: null } : res
    }),
    fetchAll<SignOffRow & { unit_id: string }>((from, to) => adminClient.from('post_sign_offs')
      .select('unit_id, milestone, decision, network, state, note, author_name, author_role, created_at')
      .eq('project_id', projectId).order('seq', { ascending: false }).range(from, to)),
  ])
  if (units.error) throw units.error
  const rows = (units.data ?? []) as Array<{ id: string; kind: string; number: number; title: string; picture_lock_date: string | null; finishing_date: string | null; delivery_date: string | null }>
  const milestoneTitles = getPostFormatMeta(format).milestones

  const progress = rows.map(unit => {
    const of = <T extends { unit_id: string | null }>(items: T[]) => items.filter(row => row.unit_id === unit.id)
    const own = {
      tasks: of(tasks),
      deliverables: of(deliverables),
      // One for the whole project holds back every episode.
      clearances: clearances.filter(row => !row.unit_id || row.unit_id === unit.id),
      cues: of(cues),
    }
    const targets = { picture_lock: unit.picture_lock_date, finishing: unit.finishing_date, final_delivery: unit.delivery_date }
    return {
      ...own,
      id: unit.id,
      label: formatPostUnitTitle(unit, format),
      milestones: readMilestones({ ...own, signOffs: of(signOffs), milestoneTitles }).map(item => ({ ...item, targetDate: targets[item.milestone] })),
    }
  })
  return { format, units: progress, unplaced: tasks.filter(task => !task.unit_id && task.status !== 'approved').length }
}

/** The latest cut of each edit that is up for viewing. */
async function loadScreeners(projectId: string, tasks: TaskItem[]) {
  const cuts = new Map(tasks.filter(task => ['offline_edit', 'online_edit'].includes(task.kind) && task.version > 0).map(task => [task.id, task] as const))
  const ids = [...cuts.keys()]
  const chunks = Array.from({ length: Math.ceil(ids.length / 100) }, (_, index) => ids.slice(index * 100, (index + 1) * 100))
  const rows = (await Promise.all(chunks.map(chunk => fetchAll<{ task_id: string; version: number; link: string | null; created_at: string }>((from, to) => adminClient
    .from('post_task_events').select('task_id, version, link, created_at').eq('project_id', projectId).eq('kind', 'version').in('task_id', chunk).order('seq').range(from, to))))).flat()
  return rows.flatMap(row => {
    const task = cuts.get(row.task_id)
    return task && row.link && row.version === task.version ? [{ unitId: task.unit_id, code: task.code, version: row.version, link: row.link, approved: task.status === 'approved', at: row.created_at }] : []
  })
}

/** The dashboard: how far each episode is, what is left, and what waits for a signature. */
deliveryRouter.get('/progress', asyncHandler(async (req, res) => {
  const { post, projectId } = actorOf(req)
  if (post.tier === 'vendor') throw new HttpError(403, 'Your Post Production role does not allow this.')
  const { format, units, unplaced } = await loadProgress(projectId)
  const screeners = await loadScreeners(projectId, units.flatMap(unit => unit.tasks))
  const done = (rows: Array<{ status: string }>, status: string) => ({ done: rows.filter(row => row.status === status).length, total: rows.length })
  res.json({
    productionFormat: format,
    signsAs: canPost(post, 'deliverables', 'sign_off') ? (hidesPeople(post) ? 'network' : 'production') : null,
    unplaced,
    units: units.map(unit => ({
      id: unit.id,
      label: unit.label,
      milestones: unit.milestones,
      pipeline: done(unit.tasks, 'approved'),
      deliverables: done(unit.deliverables, 'passed'),
      clearances: { done: unit.clearances.filter(row => row.status === 'cleared' && !isExpired(row)).length, total: unit.clearances.length },
      screeners: screeners.filter(item => item.unitId === unit.id),
    })),
  })
}))

deliveryRouter.post('/sign-offs', requirePost('deliverables', 'sign_off'), requireIdempotency('post:sign-offs:create'), asyncHandler(async (req, res) => {
  const actor = actorOf(req)
  const payload = signOffSchema.parse(req.body)
  if (payload.decision === 'declined' && !payload.note) throw new HttpError(400, 'Say what needs to change.')
  const unit = (await loadProgress(actor.projectId)).units.find(item => item.id === payload.unitId)
  if (!unit) throw new HttpError(404, 'That episode or reel no longer exists.')
  const now = unit.milestones.find(item => item.milestone === payload.milestone)!
  const network = hidesPeople(actor.post)

  if (now.state !== payload.state) throw new HttpError(409, 'Something changed since you opened this. Look again, then decide.')
  if (payload.decision === 'approved') {
    if (now.blockers.length > 0) throw new HttpError(409, `Not ready to sign: ${now.blockers.join('; ')}.`)
    const signed = network ? now.network?.decision === 'approved' && now.network.current : now.status === 'signed'
    if (signed) throw new HttpError(409, 'This is already signed off.')
    // Someone who used to work on it and has since become an executive.
    if (unit.deliverables.some(item => payload.milestone === 'final_delivery' && [item.uploaded_by, item.submitted_by].includes(actor.userId))) {
      throw new HttpError(403, 'You worked on one of these deliverables yourself. Another executive has to sign.')
    }
  }

  // If anything changes between the check above and this line, the fingerprint no longer fits and the sign-off does not count.
  const { data, error } = await adminClient.from('post_sign_offs').insert({
    project_id: actor.projectId, unit_id: unit.id, milestone: payload.milestone, decision: payload.decision, network, state: now.state, note: payload.note,
    author_id: actor.userId, author_name: actor.name, author_role: actor.post.title,
  }).select('id').single()
  if (error) throw error
  await audit(actor, {
    area: 'deliverables', action: `${payload.decision === 'approved' ? 'signed off' : 'declined'} ${now.title} for`, entity: 'sign-off', entityId: data.id, label: unit.label,
    details: { ...(network && { onBehalfOf: 'the network' }), ...(payload.note && { note: payload.note }) },
  })
  res.status(201).json({ ok: true })
}))

// ─── Checklist ───────────────────────────────────────────────────────────────

async function checkLinks(projectId: string, unitIds: string[], vendorId: string | null | undefined) {
  const [units, vendors] = await Promise.all([unitIds.length > 0 ? loadUnits(projectId) : [], vendorId ? loadVendors(projectId) : []])
  if (unitIds.some(unitId => !units.some(unit => unit.id === unitId))) throw new HttpError(400, 'That episode or reel no longer exists.')
  const vendor = vendors.find(item => item.id === vendorId && item.type)
  if (vendorId && !vendor) throw new HttpError(400, 'That vendor is not in Post Production.')
  return { units, vendorName: vendor?.name ?? null }
}

function throwNameTaken(error: { code?: string }): never {
  if (error.code === '23505') throw new HttpError(409, 'An episode or reel already has a deliverable with that name. Nothing was saved.')
  throw error
}

deliveryRouter.post('/', requirePost('deliverables', 'manage'), requireIdempotency('post:deliverables:create'), asyncHandler(async (req, res) => {
  const actor = actorOf(req)
  const payload = createSchema.parse(req.body)
  const unitIds = [...new Set<string>(payload.unitIds)]
  if (new Set(payload.items.map(item => item.name.toLowerCase())).size !== payload.items.length) throw new HttpError(400, 'The same name is in the list twice.')
  const { units, vendorName } = await checkLinks(actor.projectId, unitIds, payload.vendorId)

  // One statement, so either all of them are added or none.
  const { data, error } = await adminClient.from('post_deliverables').insert(unitIds.flatMap(unitId => payload.items.map(item => ({
    project_id: actor.projectId, unit_id: unitId, kind: item.kind, name: item.name, spec: item.spec, due_date: payload.dueDate, vendor_id: payload.vendorId,
    status: 'waiting', version: 0, uploaded_by: null, submitted_by: null, created_by: actor.userId,
  })))).select('id')
  if (error) throwNameTaken(error)

  const ids = (data as Array<{ id: string }>).map(row => row.id)
  await audit(actor, {
    area: 'deliverables', action: 'added', entity: 'deliverable', entityId: ids.length === 1 ? ids[0] : null,
    label: ids.length === 1 ? await labelOf(actor.projectId, { name: payload.items[0].name, unit_id: unitIds[0] }) : `${ids.length} deliverables`,
    department: payload.items.length === 1 ? DELIVERABLE_KINDS[payload.items[0].kind].department : null,
    details: {
      ...(ids.length > 1 && { items: payload.items.map(item => item.name).join(', '), for: units.filter(unit => unitIds.includes(unit.id)).map(unit => unit.label).join(', ') }),
      ...(vendorName && { vendor: vendorName }),
    },
  })
  res.status(201).json({ ids })
}))

deliveryRouter.post('/seed-preset', requirePost('deliverables', 'manage'), requireIdempotency('post:deliverables:seed'), asyncHandler(async (req, res) => {
  const actor = actorOf(req)
  const allowed = actor.post.isOwner || actor.post.tier === 'admin' || isProducer(actor.post)
  if (!allowed) throw new HttpError(403, 'Only the Project Owner, Executive Producer, or a Post Admin can seed format deliverables.')
  const { unitId } = seedPresetSchema.parse(req.body)
  const [format, units, existing] = await Promise.all([
    loadProjectFormat(actor.projectId),
    loadUnits(actor.projectId),
    loadDeliverables(actor.projectId),
  ])
  const unit = units.find(item => item.id === unitId)
  if (!unit) throw new HttpError(404, 'That episode or reel no longer exists.')

  const meta = getPostFormatMeta(format)
  const existingNames = new Set(existing.filter(item => item.unit_id === unitId).map(item => item.name.trim().toLowerCase()))
  const toInsert = meta.presets.filter(preset => !existingNames.has(preset.name.toLowerCase()))
  if (toInsert.length === 0) {
    return res.json({ addedCount: 0, skippedCount: meta.presets.length, productionFormat: format, ids: [] })
  }

  const { data, error } = await adminClient
    .from('post_deliverables')
    .insert(
      toInsert.map(item => ({
        project_id: actor.projectId,
        unit_id: unitId,
        kind: item.kind,
        name: item.name,
        spec: item.spec,
        due_date: null,
        vendor_id: null,
        status: 'waiting',
        version: 0,
        uploaded_by: null,
        submitted_by: null,
        created_by: actor.userId,
      })),
    )
    .select('id')
  if (error) throwNameTaken(error)

  const ids = ((data ?? []) as Array<{ id: string }>).map(r => r.id)
  await audit(actor, {
    area: 'deliverables',
    action: 'seeded preset deliverables for',
    entity: 'deliverable',
    entityId: ids.length === 1 ? ids[0] : null,
    label: unit.label,
    details: { format: meta.label, added: toInsert.map(i => i.name).join(', ') },
  })
  await postChanged(actor.projectId)
  res.status(201).json({
    addedCount: ids.length,
    skippedCount: meta.presets.length - toInsert.length,
    productionFormat: format,
    ids,
  })
}))

deliveryRouter.get('/issues', asyncHandler(async (req, res) => {
  const { post, projectId, userId } = actorOf(req)
  const [deliverables, units, issues, vendorEvents] = await Promise.all([
    loadDeliverables(projectId, post.vendorId),
    loadUnits(projectId),
    fetchAll<IssueRow>(async (from, to) => {
      const q = await adminClient.from('post_qc_issues').select(ISSUE_COLUMNS)
        .eq('project_id', projectId).order('seq', { ascending: false }).range(from, to)
      return q.error && isPostSchemaError(q.error)
        ? adminClient.from('post_qc_issues').select(ISSUE_COLUMNS_FALLBACK)
          .eq('project_id', projectId).order('seq', { ascending: false }).range(from, to)
        : q
    }),
    post.tier === 'vendor' && post.vendorId
      ? fetchAll<{ deliverable_id: string; version: number }>((from, to) => adminClient
        .from('post_deliverable_events').select('deliverable_id, version')
        .eq('project_id', projectId).eq('vendor_id', post.vendorId!).order('seq', { ascending: false }).range(from, to))
      : Promise.resolve([]),
  ])

  const delivMap = new Map(deliverables.map(item => [item.id, item] as const))
  const unitLabels = new Map(units.map(unit => [unit.id, unit.label] as const))
  const ownVersions = new Map<string, Set<number>>()
  for (const ev of vendorEvents) {
    const set = ownVersions.get(ev.deliverable_id) ?? new Set<number>()
    set.add(ev.version)
    ownVersions.set(ev.deliverable_id, set)
  }

  const visibleIssues = issues
    .filter(issue => {
      const deliv = delivMap.get(issue.deliverable_id)
      if (!deliv) return false
      if (post.tier === 'vendor' && issue.closed_at && !ownVersions.get(issue.deliverable_id)?.has(issue.version)) {
        return false
      }
      return true
    })
    .map(issue => {
      const deliv = delivMap.get(issue.deliverable_id)!
      const rights = deliverableRights(post, userId, deliv)
      return {
        id: issue.id,
        deliverableId: deliv.id,
        deliverableName: deliv.name,
        deliverableStatus: deliv.status,
        deliverableVersion: deliv.version,
        unitId: deliv.unit_id,
        unitLabel: unitLabels.get(deliv.unit_id) ?? null,
        version: issue.version,
        timecode: issue.timecode,
        severity: issue.severity,
        category: issue.category ?? null,
        note: issue.note,
        loggedBy: issue.logged_by_name,
        createdAt: issue.created_at,
        canJudge: rights.canJudge && deliv.status === 'in_qc',
        closed: issue.closed_at ? { by: issue.closed_by_name, at: issue.closed_at, version: issue.closed_version, note: issue.close_note } : null,
      }
    })

  res.json({ issues: visibleIssues })
}))

deliveryRouter.get('/:itemId', asyncHandler(async (req, res) => {
  const { post, projectId, userId } = actorOf(req)
  const itemId = id.parse(req.params.itemId)
  // Side by side: when the item is not theirs to see, the first of these throws and the rest is never sent.
  const [item, context, events, issues] = await Promise.all([
    loadDeliverable(projectId, post, itemId),
    loadContext(projectId, post),
    fetchAll<EventRow>((from, to) => {
      const query = adminClient.from('post_deliverable_events').select(EVENT_COLUMNS).eq('project_id', projectId).eq('deliverable_id', itemId)
      // Only what happened while this vendor had it.
      return (post.vendorId ? query.eq('vendor_id', post.vendorId) : query).order('seq', { ascending: false }).range(from, to)
    }),
    fetchAll<IssueRow>(async (from, to) => {
      const res = await adminClient.from('post_qc_issues').select(ISSUE_COLUMNS)
        .eq('project_id', projectId).eq('deliverable_id', itemId).order('seq', { ascending: false }).range(from, to)
      return res.error && isPostSchemaError(res.error)
        ? adminClient.from('post_qc_issues').select(ISSUE_COLUMNS_FALLBACK)
          .eq('project_id', projectId).eq('deliverable_id', itemId).order('seq', { ascending: false }).range(from, to)
        : res
    }),
  ])
  // What is still open has to be fixed by whoever has the item now; what was settled before a vendor got it is not theirs.
  const own = new Set(events.map(event => event.version))
  res.json({
    deliverable: present(post, userId, [item], context)[0],
    events: events.map(event => ({
      id: event.id, kind: event.kind, version: event.version, body: event.body, link: event.link, checksum: event.checksum, createdAt: event.created_at,
      author: visibleAuthor(post, { name: event.author_name, role: event.author_role }),
    })),
    issues: issues.filter(issue => post.tier !== 'vendor' || !issue.closed_at || own.has(issue.version)).map(issue => ({
      id: issue.id, version: issue.version, timecode: issue.timecode, severity: issue.severity, category: issue.category ?? null, note: issue.note, loggedBy: issue.logged_by_name, createdAt: issue.created_at,
      closed: issue.closed_at ? { by: issue.closed_by_name, at: issue.closed_at, version: issue.closed_version, note: issue.close_note } : null,
    })),
  })
}))

const LOCKED = 'This is with QC or has passed. Reopen it first.'

deliveryRouter.patch('/:itemId', requirePost('deliverables', 'manage'), asyncHandler(async (req, res) => {
  const actor = actorOf(req)
  const item = await loadDeliverable(actor.projectId, actor.post, req.params.itemId)
  const payload = updateSchema.parse(req.body)
  const changed = (Object.keys(FIELD_COLUMNS) as Array<keyof typeof FIELD_COLUMNS>).filter(key => payload[key] !== undefined && payload[key] !== item[FIELD_COLUMNS[key]])
  if (changed.length === 0) return res.json({ ok: true })
  // Its due date can move at any time. The rest is what QC judges it by.
  const locked = changed.some(key => key !== 'dueDate')
  if (locked && !DELIVERABLE_OPEN.includes(item.status)) throw new HttpError(409, LOCKED)
  await checkLinks(actor.projectId, changed.includes('unitId') ? [payload.unitId!] : [], changed.includes('vendorId') ? payload.vendorId : null)

  // A new vendor starts with their own file, not with someone else's marked as ready to submit.
  const startsOver = changed.includes('vendorId') && Boolean(payload.vendorId) && item.status === 'uploaded'
  let query = adminClient.from('post_deliverables')
    .update({ ...Object.fromEntries(changed.map(key => [FIELD_COLUMNS[key], payload[key]])), ...(startsOver && { status: 'waiting' }) })
    .eq('project_id', actor.projectId).eq('id', item.id).is('deleted_at', null)
  if (changed.includes('vendorId')) query = query.eq('status', item.status)
  const { data, error } = await (locked ? query.in('status', DELIVERABLE_OPEN) : query).select(COLUMNS)
  if (error) throwNameTaken(error)
  if (!data?.length) throw new HttpError(409, 'Someone else just changed this. Reload and try again.')

  const [units, vendors] = await Promise.all([loadUnits(actor.projectId), changed.includes('vendorId') ? loadVendors(actor.projectId) : []])
  const show = (key: keyof typeof FIELD_COLUMNS, value: string | null | undefined) => {
    if (!value) return null
    if (key === 'unitId') return units.find(unit => unit.id === value)?.label ?? 'a removed item'
    if (key === 'vendorId') return vendors.find(vendor => vendor.id === value)?.name ?? 'a former vendor'
    return key === 'kind' ? DELIVERABLE_KINDS[value]?.title ?? value : value
  }
  const after = data[0] as DeliverableRow
  await audit(actor, {
    area: 'deliverables', department: DELIVERABLE_KINDS[after.kind]?.department, action: 'updated', entity: 'deliverable', entityId: item.id, label: await labelOf(actor.projectId, after),
    details: Object.fromEntries(changed.map(key => [({ unitId: 'episodeOrReel', vendorId: 'vendor' } as Record<string, string>)[key] ?? key, { from: show(key, item[FIELD_COLUMNS[key]]), to: show(key, payload[key]) }])),
  })
  res.json({ ok: true })
}))

deliveryRouter.delete('/:itemId', requirePost('deliverables', 'manage'), asyncHandler(async (req, res) => {
  const actor = actorOf(req)
  const item = await loadDeliverable(actor.projectId, actor.post, req.params.itemId)
  const { data, error } = await adminClient.from('post_deliverables').update({ deleted_at: new Date().toISOString() })
    .eq('project_id', actor.projectId).eq('id', item.id).is('deleted_at', null).select('id')
  if (error) throw error
  if (!data?.length) throw new HttpError(404, 'That deliverable was not found.')
  await audit(actor, {
    area: 'deliverables', department: DELIVERABLE_KINDS[item.kind]?.department, action: 'removed', entity: 'deliverable', entityId: item.id, label: await labelOf(actor.projectId, item),
    details: { status: item.status, version: item.version },
  })
  res.json({ ok: true })
}))

// ─── Versions and QC ─────────────────────────────────────────────────────────

/** Moves the item on, unless someone else moved it (or gave it away) in the meantime. */
export async function moveItem(projectId: string, item: DeliverableRow, change: Partial<Pick<DeliverableRow, 'status' | 'version' | 'uploaded_by' | 'submitted_by' | 'source_pipeline_item_id'>>) {
  let query = adminClient.from('post_deliverables').update(change)
    .eq('project_id', projectId).eq('id', item.id).eq('status', item.status).eq('version', item.version).is('deleted_at', null)
  query = item.vendor_id ? query.eq('vendor_id', item.vendor_id) : query.is('vendor_id', null)
  const { data, error } = await query.select('id')
  if (error) throwConflict(error)
  if (!data?.length) throw new HttpError(409, 'Someone else just changed this. Reload and try again.')
}

export async function record(actor: ReturnType<typeof actorOf>, item: Pick<DeliverableRow, 'id' | 'kind' | 'name' | 'unit_id' | 'vendor_id'>, action: string, event: Pick<EventRow, 'kind' | 'version'> & Partial<EventRow>, details: Record<string, unknown> = {}) {
  const { error } = await adminClient.from('post_deliverable_events').insert({
    body: '', ...event, project_id: actor.projectId, deliverable_id: item.id, vendor_id: item.vendor_id,
    author_id: actor.userId, author_name: actor.name, author_role: actor.post.title,
  })
  if (error) throw error
  await audit(actor, {
    area: 'deliverables', department: DELIVERABLE_KINDS[item.kind]?.department, action, entity: 'deliverable', entityId: item.id, label: await labelOf(actor.projectId, item),
    details: { version: event.version, ...details, ...(event.body && { note: event.body }) },
  })
}

/** A new version: where the file is, never the file itself. */
deliveryRouter.post('/:itemId/versions', requireIdempotency('post:deliverables:version'), asyncHandler(async (req, res) => {
  const actor = actorOf(req)
  const payload = uploadSchema.parse(req.body)
  const item = await loadDeliverable(actor.projectId, actor.post, req.params.itemId)
  if (!deliverableRights(actor.post, actor.userId, { ...item, status: 'waiting' }).canUpload) throw new HttpError(403, 'This deliverable is not yours to add files to.')
  if (!DELIVERABLE_OPEN.includes(item.status)) throw new HttpError(409, 'This is with QC or has passed. Ask a Post admin to reopen it first.')

  const version = item.version + 1
  await moveItem(actor.projectId, item, { status: 'uploaded', version, uploaded_by: actor.userId, submitted_by: null })
  await record(actor, item, 'added a version of', { kind: 'version', version, link: payload.link, checksum: payload.checksum || null, body: payload.note }, payload.checksum ? { checksum: payload.checksum } : {})
  res.status(201).json({ version })
}))

const DECISIONS = {
  submit: { from: ['uploaded'], to: 'in_qc', event: 'submitted', action: 'submitted to QC:' },
  pass: { from: ['in_qc'], to: 'passed', event: 'passed', action: 'passed' },
  reject: { from: ['in_qc'], to: 'changes', event: 'rejected', action: 'rejected' },
  reopen: { from: ['in_qc', 'passed'], to: 'changes', event: 'reopened', action: 'reopened' },
} as const

deliveryRouter.post('/:itemId/decision', asyncHandler(async (req, res) => {
  const actor = actorOf(req)
  const { action, version, note } = decisionSchema.parse(req.body)
  const item = await loadDeliverable(actor.projectId, actor.post, req.params.itemId)
  const rule = DECISIONS[action]

  // Asked as if the item were where it should be, so a refusal says which of the two is wrong: the person or the moment.
  const could = deliverableRights(actor.post, actor.userId, { ...item, status: rule.from[0] })
  if ((action === 'pass' || action === 'reject') && could.ownWork) throw new HttpError(403, 'You added or submitted this version yourself. Someone else has to check it.')
  if (!({ submit: could.canSubmit, pass: could.canJudge, reject: could.canJudge, reopen: could.canReopen })[action]) throw new HttpError(403, 'Your Post Production role does not allow this.')
  if (version !== item.version || !(rule.from as readonly string[]).includes(item.status)) throw new HttpError(409, 'This changed while you had it open. Look at the latest version, then decide.')
  if (action === 'reopen' && !note) throw new HttpError(400, 'Say why it is being reopened.')
  if (action === 'pass' || (action === 'reject' && !note)) {
    const { data, error } = await adminClient.from('post_qc_issues').select('severity').eq('project_id', actor.projectId).eq('deliverable_id', item.id).is('closed_at', null)
    if (error) throw error
    const open = (data ?? []) as Array<{ severity: Severity }>
    if (action === 'reject' && open.length === 0) throw new HttpError(400, 'Say what is wrong, or log an issue first.')
    // The database holds to this as well, for an issue logged at the same moment.
    if (action === 'pass' && open.some(issue => issue.severity !== 'minor')) throw new HttpError(409, 'Critical and Major issues are still open. Close them first, or reject this version.')
  }

  await moveItem(actor.projectId, item, { status: rule.to, ...(action === 'submit' && { submitted_by: actor.userId }) })
  await record(actor, item, rule.action, { kind: rule.event, version: item.version, body: note })
  res.json({ ok: true })
}))

/** QC logs and closes issues only while the version is with them. */
async function loadForQc(actor: ReturnType<typeof actorOf>, itemId: unknown) {
  const item = await loadDeliverable(actor.projectId, actor.post, itemId)
  const rights = deliverableRights(actor.post, actor.userId, { ...item, status: 'in_qc' })
  if (rights.ownWork) throw new HttpError(403, 'You added or submitted this version yourself. Someone else has to check it.')
  if (!rights.canJudge) throw new HttpError(403, 'Only QC can do this.')
  if (item.status !== 'in_qc') throw new HttpError(409, 'This version is no longer with QC.')
  return item
}

deliveryRouter.post('/:itemId/issues', requireIdempotency('post:qc-issues:create'), asyncHandler(async (req, res) => {
  const actor = actorOf(req)
  const payload = issueSchema.parse(req.body)
  const item = await loadForQc(actor, req.params.itemId)
  if (payload.version !== item.version) throw new HttpError(409, 'A newer version came in. Look at that one instead.')
  const baseIssue = {
    project_id: actor.projectId, deliverable_id: item.id, version: item.version, timecode: payload.timecode, severity: payload.severity, note: payload.note,
    logged_by: actor.userId, logged_by_name: actor.name,
  }
  let insertIssue = await adminClient.from('post_qc_issues').insert({
    ...baseIssue,
    ...(payload.category ? { category: payload.category } : {}),
  }).select('id').single()
  if (insertIssue.error && isPostSchemaError(insertIssue.error)) {
    insertIssue = await adminClient.from('post_qc_issues').insert(baseIssue).select('id').single()
  }
  const { data, error } = insertIssue
  if (error) throwConflict(error)
  await audit(actor, {
    area: 'deliverables', department: DELIVERABLE_KINDS[item.kind]?.department, action: `logged a ${payload.severity} issue on`, entity: 'QC issue', entityId: data!.id, label: await labelOf(actor.projectId, item),
    details: { timecode: payload.timecode, version: item.version, issue: payload.note },
  })
  res.status(201).json({ id: data!.id })
}))

deliveryRouter.post('/:itemId/issues/:issueId/close', asyncHandler(async (req, res) => {
  const actor = actorOf(req)
  const { note } = closeSchema.parse(req.body)
  const item = await loadForQc(actor, req.params.itemId)
  const { data, error } = await adminClient.from('post_qc_issues')
    .update({ closed_at: new Date().toISOString(), closed_by_name: actor.name, closed_version: item.version, close_note: note })
    .eq('project_id', actor.projectId).eq('deliverable_id', item.id).eq('id', id.parse(req.params.issueId)).is('closed_at', null).select('id, timecode, severity').maybeSingle()
  if (error) throw error
  if (!data) throw new HttpError(409, 'That issue is already closed.')
  await audit(actor, {
    area: 'deliverables', department: DELIVERABLE_KINDS[item.kind]?.department, action: `closed a ${data.severity} issue on`, entity: 'QC issue', entityId: data.id, label: await labelOf(actor.projectId, item),
    details: { timecode: data.timecode, version: item.version, ...(note && { note }) },
  })
  res.json({ ok: true })
}))
