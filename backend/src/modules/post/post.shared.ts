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

/** The database does not have this table or column yet. */
export function isPostSchemaError(error: unknown) {
  if (!error || typeof error !== 'object') return false
  // By code alone: "null value in column" is a real failure, not a migration that has not run yet.
  return ['42P01', '42703', 'PGRST204', 'PGRST205'].includes((error as { code?: string }).code ?? '')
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

/** The Reports page keeps its numbers for two minutes. Post money that moved has to show there at once. */
export const invalidateReports = (projectId: string) => deleteCacheKey(`reports:bundle:${projectId}`).catch(() => undefined)

/** Every scene a shot or a roll is linked to, the main one first. */
export const sceneIdsOf = (row: { scene_id?: string | null; scene_ids?: string[] | null }) =>
  [...new Set([row.scene_id, ...(row.scene_ids ?? [])].flatMap(sceneId => sceneId ?? []))]

/** The scenes to link, in the order asked for. One that was linked already and has since been cut from the script is dropped, not refused. */
export async function resolveScenes(projectId: string, wanted: string[], linked: string[] = []) {
  const ids = [...new Set(wanted)]
  if (ids.length === 0) return []
  const { data, error } = await adminClient.from('script_scenes').select('id, scene_number').eq('project_id', projectId).in('id', ids)
  if (error) throw error
  const found = new Map(((data ?? []) as Array<{ id: string; scene_number: string }>).map(scene => [scene.id, scene] as const))
  if (ids.some(sceneId => !found.has(sceneId) && !linked.includes(sceneId))) throw new HttpError(400, 'That scene is no longer in the script.')
  return ids.flatMap(sceneId => found.get(sceneId) ?? [])
}

/** The scenes a form asks for: the main one, then the others. Undefined when that is how it is already. */
export function wantedScenes(payload: { sceneId?: string | null; sceneIds?: string[] }, row: { scene_id?: string | null; scene_ids?: string[] | null }) {
  // The database clears scene_id when the scene is deleted, so a leftover in scene_ids is not a link any more.
  const main = row.scene_id ?? null
  if (payload.sceneIds === undefined && (payload.sceneId === undefined || payload.sceneId === main)) return undefined
  const wanted = sceneIdsOf({ scene_id: payload.sceneId, scene_ids: payload.sceneIds })
  return (wanted[0] ?? null) === main && wanted.join() === sceneIdsOf(row).join() ? undefined : wanted
}

/** Episodes and reels, in order. */
export async function loadUnits(projectId: string) {
  return (await loadAllUnits(projectId)).filter(unit => !unit.removed).map(({ id, label }) => ({ id, label }))
}

/** Removed ones too: money spent on an episode keeps saying which one it was. */
export async function loadAllUnits(projectId: string) {
  const [{ data, error }, format] = await Promise.all([
    adminClient.from('post_units').select('id, kind, number, title, deleted_at').eq('project_id', projectId).order('kind').order('number'),
    loadProjectFormat(projectId),
  ])
  if (error) throw error
  return ((data ?? []) as Array<{ id: string; kind: string; number: number; title: string; deleted_at: string | null }>)
    .map(unit => ({ id: unit.id, label: `${formatPostUnitTitle(unit, format)}${unit.deleted_at ? ' (removed)' : ''}`, removed: Boolean(unit.deleted_at) }))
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
