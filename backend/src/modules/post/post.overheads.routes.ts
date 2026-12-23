import { createHash } from 'node:crypto'
import { Router, type Request } from 'express'
import { z } from 'zod'
import { adminClient } from '../../config/supabaseClient'
import { requireIdempotency } from '../../middleware/idempotency.middleware'
import { asyncHandler } from '../../utils/asyncHandler'
import { withExportGuard } from '../../utils/exportGuard'
import { removeFile, signedFileUrls, storeFile } from '../../utils/fileStorage'
import { HttpError } from '../../utils/httpError'
import { sumMoney } from '../../utils/money'
import { CLAIM_KINDS, claimKindsFor, claimRights, type ClaimStatus } from '../../utils/postFinance'
import { canPost, getPostRole, type PostAccess } from '../../utils/postRoles'
import { actorOf, audit, dateSchema, documentUpload, fetchAll, loadMembers, loadVendors, moneySchema, requirePost, sentDocument, syncPostExpenseToMainBudget, throwConflict, toCsv } from './post.shared'

// Food, travel, runner and outdoor claims, and shift logs: /api/projects/:projectId/post/overheads
export const overheadsRouter = Router({ mergeParams: true })
overheadsRouter.use(requirePost('overheads', 'read'))

const id = z.string().uuid()
const text = (max: number) => z.string().trim().max(max)
const claimSchema = z.object({
  kind: z.string().refine((kind: string) => Object.prototype.hasOwnProperty.call(CLAIM_KINDS, kind), 'Choose what this is for.'),
  claimedOn: dateSchema.refine((value: string | null) => value !== null, 'Enter the date.'),
  description: text(500).min(1, 'Say what it was for.'),
  fromPlace: text(200).default(''),
  toPlace: text(200).default(''),
  startsAt: text(5).default(''),
  endsAt: text(5).default(''),
  amount: moneySchema.default(0),
  noReceiptReason: text(500).default(''),
  /** The version being corrected. Not used for a new claim. */
  version: z.coerce.number().int().min(1).optional(),
})
const decisionSchema = z.object({ action: z.enum(['verify', 'return', 'lock', 'unlock']), status: z.string(), version: z.number().int().min(1), note: text(2000).default('') })
const viewSchema = z.string().regex(/^(open|all|[12]\d{3}-(0[1-9]|1[0-2]))$/, 'Choose a month.').default('open')

interface ClaimRow {
  id: string
  kind: string
  claimed_on: string
  department: string | null
  vendor_id: string | null
  description: string
  from_place: string
  to_place: string
  starts_at: string | null
  ends_at: string | null
  amount: number
  file_name: string | null
  file_path: string | null
  file_hash: string | null
  no_receipt_reason: string
  status: ClaimStatus
  version: number
  submitted_by: string | null
  submitted_by_name: string
  verified_by_name: string | null
  locked_by_name: string | null
  locked_at: string | null
  note: string
  created_at: string
}

const COLUMNS = 'id, kind, claimed_on, department, vendor_id, description, from_place, to_place, starts_at, ends_at, amount, file_name, file_path, file_hash, no_receipt_reason, status, version, submitted_by, submitted_by_name, verified_by_name, locked_by_name, locked_at, note, created_at'
const CHANGED = 'Someone else just changed this. Reload and try again.'
const NOT_ALLOWED = 'Your Post Production role does not allow this.'
const OPEN: readonly ClaimStatus[] = ['submitted', 'verified', 'returned']

/** Whose claims this person may open. Crew see their own, vendors their company's, heads their department's. Executives see only totals. */
function mayRead(post: PostAccess, userId: string, claim: Pick<ClaimRow, 'submitted_by' | 'vendor_id' | 'department'>) {
  if (post.tier === 'crew') return claim.submitted_by === userId
  if (post.tier === 'vendor') return claim.vendor_id === post.vendorId
  if (post.tier === 'dept_head') return claim.department === post.department
  return post.tier === 'admin' || post.tier === 'auditor'
}

function loadClaims(projectId: string, post: PostAccess, userId: string, view: string) {
  return fetchAll<ClaimRow>((from, to) => {
    let query = adminClient.from('post_claims').select(COLUMNS).eq('project_id', projectId).is('deleted_at', null)
    if (view === 'open') query = query.in('status', OPEN)
    else if (view !== 'all') query = query.gte('claimed_on', `${view}-01`).lte('claimed_on', lastDay(view))
    if (post.tier === 'crew') query = query.eq('submitted_by', userId)
    if (post.tier === 'vendor') query = query.eq('vendor_id', post.vendorId)
    if (post.tier === 'dept_head') query = query.eq('department', post.department)
    return query.order('claimed_on', { ascending: false }).order('created_at', { ascending: false }).order('id').range(from, to)
  })
}

const lastDay = (month: string) => {
  const [year, number] = month.split('-').map(Number)
  return new Date(Date.UTC(year, number, 0)).toISOString().slice(0, 10)
}

async function loadClaim(projectId: string, post: PostAccess, userId: string, claimId: unknown) {
  const { data, error } = await adminClient.from('post_claims').select(COLUMNS).eq('project_id', projectId).eq('id', id.parse(claimId)).is('deleted_at', null).maybeSingle()
  if (error) throw error
  if (!data || !mayRead(post, userId, data as ClaimRow)) throw new HttpError(404, 'That claim was not found.')
  return data as ClaimRow
}

type Heads = Array<{ userId: string; department: string | null }>
async function loadHeads(projectId: string): Promise<Heads> {
  return (await loadMembers(projectId)).flatMap(member => (member.post?.tier === 'dept_head' ? [{ userId: member.userId, department: member.post.department }] : []))
}

/** Whether the department has a head who can verify this. Crew who became the head cannot verify what they sent in before. */
const hasHead = (heads: Heads, claim: Pick<ClaimRow, 'department' | 'submitted_by'>) => heads.some(head => head.department === claim.department && head.userId !== claim.submitted_by)

const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3))
/** A shift can run past midnight. */
export const shiftHours = (startsAt: string | null, endsAt: string | null) =>
  startsAt && endsAt ? Math.round(((minutes(endsAt) - minutes(startsAt) + 1440) % 1440) / 0.6) / 100 : null

function present(post: PostAccess, userId: string, heads: Heads, vendors: Map<string, string>) {
  return (row: ClaimRow) => {
    const rights = claimRights(post, userId, row, hasHead(heads, row))
    return {
      id: row.id,
      kind: row.kind,
      kindTitle: CLAIM_KINDS[row.kind] ?? row.kind,
      claimedOn: row.claimed_on,
      department: row.department,
      description: row.description,
      fromPlace: row.from_place,
      toPlace: row.to_place,
      startsAt: row.starts_at,
      endsAt: row.ends_at,
      hours: shiftHours(row.starts_at, row.ends_at),
      amount: Number(row.amount),
      hasReceipt: Boolean(row.file_path),
      noReceiptReason: row.no_receipt_reason,
      status: row.status,
      version: row.version,
      submittedBy: row.submitted_by_name,
      vendorName: row.vendor_id ? vendors.get(row.vendor_id) ?? null : null,
      // Outside people are not told who inside handled it.
      ...(post.tier !== 'vendor' && { verifiedBy: row.verified_by_name, lockedBy: row.locked_by_name }),
      lockedAt: row.locked_at,
      note: row.note,
      ...rights,
      waitsForYou: rights.canVerify || rights.canLock || (rights.canEdit && row.status === 'returned'),
    }
  }
}

const loadNames = async (projectId: string, post: PostAccess) =>
  new Map(post.tier === 'vendor' || post.tier === 'crew' ? [] : (await loadVendors(projectId)).map(vendor => [vendor.id, vendor.name] as const))

overheadsRouter.get('/claims', asyncHandler(async (req, res) => {
  const { post, projectId, userId } = actorOf(req)
  const view = viewSchema.parse(req.query.view) as string
  const [rows, heads, vendors] = await Promise.all([loadClaims(projectId, post, userId, view), loadHeads(projectId), loadNames(projectId, post)])
  const spent = rows.filter(row => row.status !== 'returned')
  res.json({
    claims: post.tier === 'executive' ? null : rows.map(present(post, userId, heads, vendors)),
    summary: Object.entries(CLAIM_KINDS).flatMap(([kind, title]) => {
      const own = spent.filter(row => row.kind === kind)
      return own.length === 0 ? [] : [{
        kind, title, count: own.length, amount: sumMoney(own.map(row => row.amount)), locked: sumMoney(own.filter(row => row.status === 'locked').map(row => row.amount)),
        hours: kind === 'shift' ? sumMoney(own.map(row => shiftHours(row.starts_at, row.ends_at))) : null,
      }]
    }),
    kinds: claimKindsFor(post).map(key => ({ key, title: CLAIM_KINDS[key] })),
    canExport: post.tier === 'admin' || post.tier === 'auditor',
  })
}))

overheadsRouter.get('/claims/:claimId', asyncHandler(async (req, res) => {
  const { post, projectId, userId } = actorOf(req)
  const row = await loadClaim(projectId, post, userId, req.params.claimId)
  const checks = post.tier === 'dept_head' || post.tier === 'admin' || post.tier === 'auditor'
  const [heads, vendors, urls, same] = await Promise.all([
    loadHeads(projectId), loadNames(projectId, post), row.file_path ? signedFileUrls([row.file_path]) : new Map<string, string>(),
    checks && row.file_hash
      ? adminClient.from('post_claims').select('id, claimed_on, submitted_by_name').eq('project_id', projectId).eq('file_hash', row.file_hash).neq('id', row.id).is('deleted_at', null).limit(5)
      : null,
  ])
  if (same?.error) throw same.error
  res.json({
    claim: present(post, userId, heads, vendors)(row),
    receipt: row.file_path ? { name: row.file_name ?? 'Receipt', url: urls.get(row.file_path) ?? null } : null,
    /** Other claims with the very same file: often a receipt handed in twice. */
    sameReceipt: ((same?.data ?? []) as Array<{ claimed_on: string; submitted_by_name: string }>).map(other => ({ claimedOn: other.claimed_on, submittedBy: other.submitted_by_name })),
  })
}))

const about = (row: Pick<ClaimRow, 'kind' | 'department' | 'description'>) => ({ area: 'overheads' as const, department: row.department, entity: row.kind === 'shift' ? 'shift log' : 'claim', label: `${CLAIM_KINDS[row.kind]}: ${row.description}` })
const amountOf = (row: Pick<ClaimRow, 'kind' | 'amount' | 'claimed_on' | 'starts_at' | 'ends_at'>) =>
  ({ date: row.claimed_on, ...(row.kind === 'shift' ? { hours: shiftHours(row.starts_at, row.ends_at) } : { amount: Number(row.amount).toFixed(2) }) })

/** Reads the form into columns. Fields that do not belong to the kind are dropped. */
function readClaim(req: Request, post: PostAccess, hadReceipt: boolean) {
  const payload = claimSchema.parse(req.body)
  if (!claimKindsFor(post).includes(payload.kind)) throw new HttpError(403, 'Your role does not send in this kind of claim.')
  // A day of grace: it may already be tomorrow where they are.
  if (Date.parse(payload.claimedOn) > Date.now() + 86_400_000) throw new HttpError(400, 'That date is in the future.')
  const shift = payload.kind === 'shift'
  const trip = payload.kind === 'conveyance' || payload.kind === 'runner'
  if (shift) {
    if (![payload.startsAt, payload.endsAt].every(time => /^([01]\d|2[0-3]):[0-5]\d$/.test(time))) throw new HttpError(400, 'Enter when the shift started and ended.')
    if (payload.startsAt === payload.endsAt) throw new HttpError(400, 'The shift has to end after it starts.')
  } else if (payload.amount <= 0) throw new HttpError(400, 'Enter the amount.')
  if (trip && (!payload.fromPlace || !payload.toPlace)) throw new HttpError(400, 'Enter where the trip started and ended.')
  const document = shift ? null : sentDocument(req)
  if (!shift && !document && !hadReceipt && !payload.noReceiptReason) throw new HttpError(400, 'Attach the receipt, or say why there is none.')
  return {
    version: payload.version as number | undefined,
    document,
    columns: {
      kind: payload.kind as string, claimed_on: payload.claimedOn as string, description: payload.description as string, from_place: trip ? payload.fromPlace : '', to_place: trip ? payload.toPlace : '',
      starts_at: shift ? payload.startsAt : null, ends_at: shift ? payload.endsAt : null, amount: shift ? 0 : payload.amount,
      no_receipt_reason: shift || document || hadReceipt ? '' : payload.noReceiptReason,
    },
  }
}

async function storeReceipt(projectId: string, document: ReturnType<typeof sentDocument>) {
  if (!document) return null
  const { storagePath } = await storeFile(projectId, 'post-receipts', document.file)
  return { file_name: document.name, file_path: storagePath, file_hash: createHash('sha256').update(document.file.buffer!).digest('hex') }
}

overheadsRouter.post('/claims', requirePost('overheads', 'submit'), requireIdempotency('post:claims:create'), documentUpload, asyncHandler(async (req, res) => {
  const actor = actorOf(req)
  const { columns, document } = readClaim(req, actor.post, false)
  const receipt = await storeReceipt(actor.projectId, document)
  const row = {
    ...columns, ...(receipt ?? { file_name: null, file_path: null, file_hash: null }), project_id: actor.projectId, department: getPostRole(actor.post.role)?.department ?? null, vendor_id: actor.post.vendorId,
    status: 'submitted', version: 1, submitted_by: actor.userId, submitted_by_name: actor.name, verified_by_name: null, locked_by_name: null, locked_at: null, note: '',
  }
  const { data, error } = await adminClient.from('post_claims').insert(row).select('id').single()
  if (error) {
    if (receipt) await removeFile(receipt.file_path)
    throw error
  }
  await audit(actor, { ...about(row), action: 'submitted', entityId: data.id, details: { ...amountOf(row), ...(row.no_receipt_reason && { noReceipt: row.no_receipt_reason }) } })
  res.status(201).json({ id: data.id })
}))

/** Decides who may send a file before any of it is read. */
const gateEdit = asyncHandler(async (req, _res, next) => {
  const { post, projectId, userId } = actorOf(req)
  const claim = await loadClaim(projectId, post, userId, req.params.claimId)
  if (!claimRights(post, userId, { ...claim, status: 'returned' }, true).canEdit) throw new HttpError(403, NOT_ALLOWED)
  if (claim.status === 'verified' || claim.status === 'locked') throw new HttpError(409, 'This was already verified, so it can no longer be changed.')
  next()
})

/** A correction goes back to the start: what was checked before is no longer what is there. */
overheadsRouter.post('/claims/:claimId', requirePost('overheads', 'submit'), gateEdit, requireIdempotency('post:claims:update'), documentUpload, asyncHandler(async (req, res) => {
  const actor = actorOf(req)
  const claim = await loadClaim(actor.projectId, actor.post, actor.userId, req.params.claimId)
  const { columns, document, version } = readClaim(req, actor.post, Boolean(claim.file_path))
  if (version !== claim.version) throw new HttpError(409, CHANGED)
  const receipt = await storeReceipt(actor.projectId, document)
  const dropsReceipt = columns.kind === 'shift' && claim.file_path
  const { data, error } = await adminClient.from('post_claims').update({
    ...columns, ...(receipt ?? (dropsReceipt ? { file_name: null, file_path: null, file_hash: null } : {})), status: 'submitted', version: claim.version + 1, verified_by_name: null, locked_by_name: null, locked_at: null, note: '',
  }).eq('project_id', actor.projectId).eq('id', claim.id).eq('version', claim.version).eq('status', claim.status).is('deleted_at', null).select('id')
  if (error || !data?.length) {
    if (receipt) await removeFile(receipt.file_path)
    if (error) throwConflict(error)
    throw new HttpError(409, CHANGED)
  }
  // The replaced receipt is kept in storage: it may have been seen, and the audit trail names it.
  const changed = (Object.keys(columns) as Array<keyof typeof columns>).filter(key => String(columns[key] ?? '') !== String(claim[key] ?? ''))
  await audit(actor, {
    ...about({ ...claim, ...columns }), action: 'corrected', entityId: claim.id,
    details: { ...amountOf(columns), ...(changed.includes('amount') && { amount: { from: Number(claim.amount).toFixed(2), to: Number(columns.amount).toFixed(2) } }), ...(receipt && { receipt: { from: claim.file_name, to: receipt.file_name } }) },
  })
  res.json({ ok: true })
}))

overheadsRouter.delete('/claims/:claimId', asyncHandler(async (req, res) => {
  const actor = actorOf(req)
  const claim = await loadClaim(actor.projectId, actor.post, actor.userId, req.params.claimId)
  if (!claimRights(actor.post, actor.userId, { ...claim, status: 'returned' }, true).canRemove) throw new HttpError(403, NOT_ALLOWED)
  if (claim.status === 'verified' || claim.status === 'locked') throw new HttpError(409, 'This was already verified, so it can no longer be removed.')
  if (!claimRights(actor.post, actor.userId, claim, true).canRemove) throw new HttpError(409, 'Send it back first, so the person who sent it in can correct it.')
  const { data, error } = await adminClient.from('post_claims').update({ deleted_at: new Date().toISOString() })
    .eq('project_id', actor.projectId).eq('id', claim.id).eq('status', claim.status).is('deleted_at', null).select('id')
  if (error) throwConflict(error)
  if (!data?.length) throw new HttpError(409, CHANGED)
  await audit(actor, { ...about(claim), action: 'removed', entityId: claim.id, details: amountOf(claim) })
  res.json({ ok: true })
}))

const STEPS = {
  verify: { from: ['submitted'], to: 'verified', action: 'verified' },
  return: { from: ['submitted', 'verified'], to: 'returned', action: 'sent back' },
  lock: { from: ['submitted', 'verified'], to: 'locked', action: 'approved and locked' },
  unlock: { from: ['locked'], to: 'returned', action: 'unlocked' },
} as const

overheadsRouter.post('/claims/:claimId/decision', asyncHandler(async (req, res) => {
  const actor = actorOf(req)
  const { action, status, version, note } = decisionSchema.parse(req.body)
  if (!canPost(actor.post, 'overheads', 'verify') && !canPost(actor.post, 'overheads', 'lock')) throw new HttpError(403, NOT_ALLOWED)
  const [claim, heads] = await Promise.all([loadClaim(actor.projectId, actor.post, actor.userId, req.params.claimId), loadHeads(actor.projectId)])
  const step = STEPS[action]
  if (status !== claim.status || version !== claim.version || !(step.from as readonly string[]).includes(claim.status)) throw new HttpError(409, 'This changed while you had it open. Look at it again, then decide.')
  const rights = claimRights(actor.post, actor.userId, claim, hasHead(heads, claim))
  if (action === 'lock' && !rights.canLock && actor.post.tier === 'admin' && claim.status === 'submitted' && claim.submitted_by !== actor.userId) throw new HttpError(409, 'The department head has to verify this first.')
  if (!{ verify: rights.canVerify, return: rights.canReturn, lock: rights.canLock, unlock: rights.canUnlock }[action]) throw new HttpError(403, claim.submitted_by === actor.userId ? 'This is your own claim. Someone else has to check it.' : NOT_ALLOWED)
  if ((action === 'return' || action === 'unlock') && !note) throw new HttpError(400, action === 'return' ? 'Say what is wrong.' : 'Say why it is being unlocked.')

  const { data, error } = await adminClient.from('post_claims').update({
    status: step.to,
    ...(action === 'verify' && { verified_by_name: actor.name }),
    ...(action === 'lock' && { locked_by_name: actor.name, locked_at: new Date().toISOString() }),
    ...((action === 'return' || action === 'unlock') && { note, verified_by_name: null, locked_by_name: null, locked_at: null }),
  }).eq('project_id', actor.projectId).eq('id', claim.id).eq('status', claim.status).eq('version', claim.version).is('deleted_at', null).select('id')
  if (error) throwConflict(error)
  if (!data?.length) throw new HttpError(409, CHANGED)

  if ((action === 'lock' || action === 'unlock') && claim.kind !== 'shift') {
    const [{ data: projectRow }, vendorMap] = await Promise.all([
      adminClient.from('projects').select('currency_code').eq('id', actor.projectId).maybeSingle(),
      loadNames(actor.projectId, actor.post),
    ])
    await syncPostExpenseToMainBudget({
      projectId: actor.projectId,
      recordId: claim.id,
      source: 'post_claim',
      targetTable: 'post_claims',
      title: claim.description,
      vendorName: claim.vendor_id ? vendorMap.get(claim.vendor_id) ?? null : null,
      incurredOn: claim.claimed_on,
      amount: Number(claim.amount),
      currencyCode: (projectRow as { currency_code?: string | null } | null)?.currency_code ?? 'INR',
      requestedBy: claim.submitted_by ?? actor.userId,
      status: action === 'lock' ? 'approved' : 'cancelled',
      metadata: { source: 'post_claim', claimKind: claim.kind },
    })
  }

  await audit(actor, {
    ...about(claim), action: step.action, entityId: claim.id,
    details: { ...amountOf(claim), by: claim.submitted_by_name, ...(action === 'lock' && claim.status === 'submitted' && { verified: 'no department head on this project who could' }), ...(note && { note }) },
  })
  res.json({ ok: true })
}))

overheadsRouter.get('/export', asyncHandler(async (req, res) => {
  const actor = actorOf(req)
  if (actor.post.tier !== 'admin' && actor.post.tier !== 'auditor') throw new HttpError(403, NOT_ALLOWED)
  const view = viewSchema.parse(req.query.view) as string
  const [rows, vendors] = await withExportGuard(actor.userId, () => Promise.all([loadClaims(actor.projectId, actor.post, actor.userId, view), loadNames(actor.projectId, actor.post)]))
  await audit(actor, { area: 'overheads', action: 'exported', entity: 'export', label: view === 'open' ? 'the open claims' : view === 'all' ? 'all claims' : `the claims of ${view}`, details: { lines: rows.length } })
  res.setHeader('Content-Type', 'text/csv; charset=utf-8')
  res.setHeader('Content-Disposition', `attachment; filename="post-claims-${view}.csv"`)
  res.send(toCsv([
    ['Date', 'Kind', 'What for', 'Department', 'Person', 'Vendor', 'From', 'To', 'Start', 'End', 'Hours', 'Amount', 'Receipt', 'Status', 'Verified by', 'Locked by', 'Locked at (UTC)', 'Claim ID'],
    ...rows.map(row => [
      row.claimed_on, CLAIM_KINDS[row.kind] ?? row.kind, row.description, row.department, row.submitted_by_name, row.vendor_id ? vendors.get(row.vendor_id) ?? 'Former vendor' : '', row.from_place, row.to_place, row.starts_at, row.ends_at,
      shiftHours(row.starts_at, row.ends_at)?.toString() ?? '', row.kind === 'shift' ? '' : Number(row.amount).toFixed(2), row.kind === 'shift' ? '' : row.file_path ? 'Yes' : `No: ${row.no_receipt_reason}`, row.status, row.verified_by_name, row.locked_by_name, row.locked_at, row.id,
    ]),
  ]))
}))
