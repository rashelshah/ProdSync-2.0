import type { NextFunction, Request, Response } from 'express'
import multer from 'multer'
import { z } from 'zod'
import { adminClient } from '../../config/supabaseClient'
import { deleteCacheKey } from '../../services/cache.service'
import { assertValidUploadedFiles } from '../../utils/fileValidation'
import { HttpError } from '../../utils/httpError'
import { formatPostUnitTitle, normalizeProductionFormat, type ProductionFormat } from '../../utils/postFormats'
import { getPostRole, postCan, resolvePostAccess, type PostAccess, type PostAction, type PostArea } from '../../utils/postRoles'
import { resolveProjectRole } from '../../utils/projectRoles'
import { postChanged } from './post.cache'

/** The first digit keeps out the year 0000, which the database does not have, and half-typed years. */
export const dateSchema = z.string().regex(/^[12]\d{3}-\d{2}-\d{2}$/, 'Use a valid date.')
  // Date.parse alone turns 31 February into 3 March.
  .refine(value => !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().startsWith(value), 'Use a valid date.').nullable()

/** From a form that was sent along with a file, an empty date is an empty text. */
export const optionalDateSchema = z.preprocess((value: unknown) => (value === '' || value === undefined ? null : value), dateSchema)

export const moneySchema = z.coerce.string().trim().regex(/^\d{1,10}(\.\d{1,2})?$/, 'Enter an amount like 1500 or 1500.50.').transform(Number)

export function actorOf(req: Request) {
  const post = req.projectAccess?.post
  const userId = req.authUser?.id
  if (!post || !userId) throw new HttpError(403, 'You are not part of Post Production on this project.')
  return { post, userId, name: req.authUser?.fullName || 'ProdSync User', projectId: req.projectAccess!.projectId }
}

export function requirePost(area: PostArea, action: PostAction) {
  return (req: Request, _res: Response, next: NextFunction) => {
    next(postCan(req, area, action) ? undefined : new HttpError(403, 'Your Post Production role does not allow this.'))
  }
}

// Reads as a sentence: who, action, label ("Asha removed Episode 3").
// ponytail: written right after the change, not in one transaction, so a crash in between loses the entry.
// Move the payments of the finance phase into a database function if that matters there.
export async function audit(
  actor: { post: Pick<PostAccess, 'title'>; userId: string; name: string; projectId: string },
  entry: { area: PostArea; action: string; entity: string; entityId?: string | null; label: string; department?: string | null; details?: Record<string, unknown> },
) {
  const { error } = await adminClient.from('post_audit_logs').insert({
    project_id: actor.projectId,
    actor_id: actor.userId,
    actor_name: actor.name,
    actor_role: actor.post.title,
    area: entry.area,
    department: entry.department ?? null,
    action: entry.action,
    entity: entry.entity,
    entity_id: entry.entityId ?? null,
    entity_label: entry.label,
    details: entry.details ?? {},
  })
  if (error) throw error
}

export function unitLabel(unit: { kind: string; number: number; title: string }, format?: ProductionFormat | null) {
  return format ? formatPostUnitTitle(unit, format) : `${unit.kind === 'episode' ? 'Episode' : 'Reel'} ${unit.number}${unit.title ? `: ${unit.title}` : ''}`
}

export function isPostSchemaError(error: unknown) {
  if (!error || typeof error !== 'object') return false
  const err = error as { code?: unknown; message?: unknown }
  const code = typeof err.code === 'string' ? err.code : ''
  const message = typeof err.message === 'string' ? err.message.toLowerCase() : ''
  return code === '42P01' || code === '42703' || code === 'PGRST204' || code === 'PGRST205' || message.includes('column') || message.includes('schema cache')
}

export async function loadProjectFormat(projectId: string): Promise<ProductionFormat> {
  const { data, error } = await adminClient
    .from('projects')
    .select('production_format')
    .eq('id', projectId)
    .maybeSingle()
  if (error) {
    if (isPostSchemaError(error)) return 'ott_series'
    throw error
  }
  return normalizeProductionFormat((data as { production_format?: string | null } | null)?.production_format)
}

export async function invalidateBudgetAndReportCaches(projectId: string) {
  await Promise.all([
    postChanged(projectId),
    deleteCacheKey(`reports:summary:${projectId}`).catch(() => {}),
    deleteCacheKey(`reports:departments:${projectId}`).catch(() => {}),
    deleteCacheKey(`reports:burn-chart:${projectId}`).catch(() => {}),
  ])
}

/**
 * Syncs a settled Post Invoice (`paid`) or Claim (`locked` / `unlocked`) into `public.expenses`
 * without duplicating rows across retries or trigger runs.
 */
export async function syncPostExpenseToMainBudget(params: {
  projectId: string
  recordId: string
  source: 'post_invoice' | 'post_claim'
  targetTable: 'post_invoices' | 'post_claims'
  title: string
  vendorName: string | null
  incurredOn: string
  amount: number
  currencyCode: string
  requestedBy: string
  status: 'paid' | 'approved' | 'cancelled'
  metadata: Record<string, unknown>
}) {
  if (params.status === 'cancelled') {
    const { error: cancelErr } = await adminClient
      .from('expenses')
      .update({ status: 'cancelled' })
      .eq('project_id', params.projectId)
      .eq('id', params.recordId)
    if (cancelErr && !isPostSchemaError(cancelErr)) throw cancelErr
    await invalidateBudgetAndReportCaches(params.projectId)
    return
  }

  const basePayload = {
    id: params.recordId,
    project_id: params.projectId,
    department: 'post',
    category: 'Post Production',
    title: params.title,
    vendor_name: params.vendorName,
    incurred_on: params.incurredOn,
    amount: params.amount,
    currency_code: params.currencyCode,
    requested_by: params.requestedBy,
    status: params.status,
    metadata: params.metadata,
  }

  const extended = await adminClient
    .from('expenses')
    .upsert({ ...basePayload, source: params.source, source_ref_id: params.recordId }, { onConflict: 'id' })
    .select('id')
    .maybeSingle()

  if (extended.error && isPostSchemaError(extended.error)) {
    const fallback = await adminClient
      .from('expenses')
      .upsert(basePayload, { onConflict: 'id' })
      .select('id')
      .maybeSingle()
    if (fallback.error && !isPostSchemaError(fallback.error)) throw fallback.error
  } else if (extended.error) {
    throw extended.error
  }

  const linkRes = await adminClient
    .from(params.targetTable)
    .update({ budget_expense_id: params.recordId })
    .eq('project_id', params.projectId)
    .eq('id', params.recordId)
  if (linkRes.error && !isPostSchemaError(linkRes.error)) throw linkRes.error

  await invalidateBudgetAndReportCaches(params.projectId)
}

/** Episodes and reels, in order. */
export async function loadUnits(projectId: string) {
  return (await loadAllUnits(projectId)).filter(unit => !unit.removed).map(({ id, label }) => ({ id, label }))
}

/** Removed ones too: money spent on an episode keeps saying which one it was. */
export async function loadAllUnits(projectId: string) {
  const { data, error } = await adminClient.from('post_units').select('id, kind, number, title, deleted_at').eq('project_id', projectId).order('kind').order('number')
  if (error) throw error
  return ((data ?? []) as Array<{ id: string; kind: string; number: number; title: string; deleted_at: string | null }>)
    .map(unit => ({ id: unit.id, label: unit.deleted_at ? `${unitLabel(unit)} (removed)` : unitLabel(unit), removed: Boolean(unit.deleted_at) }))
}

interface MemberRow {
  id: string
  user_id: string
  role: string
  post_role: string | null
  vendor_id: string | null
}

export async function userNames(ids: string[]) {
  if (ids.length === 0) return new Map<string, string>()
  const { data, error } = await adminClient.from('users').select('id, full_name').in('id', ids)
  if (error) throw error
  return new Map(((data ?? []) as Array<{ id: string; full_name: string | null }>).map(user => [user.id, user.full_name || 'ProdSync User']))
}

export async function loadMembers(projectId: string) {
  const [{ data: rows, error }, { data: project, error: projectError }] = await Promise.all([
    adminClient.from('project_members').select('id, user_id, role, post_role, vendor_id').eq('project_id', projectId).eq('status', 'active'),
    adminClient.from('projects').select('owner_id').eq('id', projectId).maybeSingle(),
  ])
  if (error || projectError) throw error ?? projectError

  return ((rows ?? []) as MemberRow[]).map(row => {
    const isOwner = project?.owner_id === row.user_id
    const projectRole = resolveProjectRole(row.role, isOwner)
    return {
      userId: row.user_id,
      projectRole,
      post: resolvePostAccess({ projectRole, postRole: row.post_role, vendorId: row.vendor_id, isOwner }),
    }
  })
}

/** Post vendors only. Their phone, bank details and rates stay with the producers' vendor ledger. */
export async function loadVendors(projectId: string) {
  const { data, error } = await adminClient
    .from('project_vendors').select('id, name, post_vendor_type')
    .eq('project_id', projectId).is('deleted_at', null).order('name', { ascending: true })
  if (error) throw error
  return ((data ?? []) as Array<{ id: string; name: string; post_vendor_type: string | null }>)
    .map(row => ({ id: row.id, name: row.name, type: row.post_vendor_type }))
}

/** Heads give work to their own department's vendors, Post admins to anyone's. */
export const canHire = (post: PostAccess, vendorType: string | null) =>
  Boolean(vendorType && (post.tier !== 'dept_head' || getPostRole(vendorType)?.department === post.department))

export async function loadPostVendor(projectId: string, vendorId: string) {
  const vendor = (await loadVendors(projectId)).find(item => item.id === vendorId)
  if (!vendor) throw new HttpError(404, 'That vendor is not on this project.')
  return vendor
}

/** Every row of a query. The database returns at most 1000 at a time. */
export async function fetchAll<T>(page: (from: number, to: number) => PromiseLike<{ data: unknown; error: unknown }>): Promise<T[]> {
  const all: T[] = []
  for (let from = 0; ; from += 1000) {
    const { data, error } = await page(from, from + 999)
    if (error) throw error
    const rows = (data ?? []) as T[]
    all.push(...rows)
    if (rows.length < 1000) return all
  }
}

// Quoted, and never starting with a character a spreadsheet would run as a formula.
function csvCell(value: unknown) {
  const text = typeof value === 'string' ? value : value == null ? '' : JSON.stringify(value)
  return `"${(/^[=+\-@\t\r]/.test(text) ? `'${text}` : text).replace(/"/g, '""')}"`
}

/** Opens with a mark that makes Excel read it as UTF-8. */
export const toCsv = (lines: unknown[][]) => `\uFEFF${lines.map(line => line.map(csvCell).join(',')).join('\r\n')}`

/** A rule the database itself enforces (errcode PT409) was broken by someone acting at the same moment. */
export function throwConflict(error: { code?: string; message?: string }): never {
  if (error.code === 'PT409') throw new HttpError(409, error.message || 'Someone else just changed this. Reload and try again.')
  throw error
}

const MAX_FILE_BYTES = 15 * 1024 * 1024

/** One PDF or photo, in the form field "file". */
export const documentUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_FILE_BYTES, files: 1 } }).single('file')

/** The document sent along, checked, with a name fit to show; or null when there is none. */
export function sentDocument(req: Request) {
  const file = (req as unknown as { file?: Express.Multer.File }).file
  if (!file) return null
  assertValidUploadedFiles([file], { allowedKinds: ['pdf', 'jpeg', 'png', 'webp', 'heic'], maxImageBytes: MAX_FILE_BYTES, maxPdfBytes: MAX_FILE_BYTES })
  // Browsers send the name as UTF-8, which the upload library reads as Latin-1.
  const fullName = Buffer.from(file.originalname, 'latin1').toString('utf8').replace(/[\u0000-\u001f]/g, '').trim()
  // Spread, so an emoji at the cut is not split in half.
  return { file, name: [...fullName].slice(0, 200).join('') || 'Document' }
}
