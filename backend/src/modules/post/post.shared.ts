import type { NextFunction, Request, Response } from 'express'
import { z } from 'zod'
import { adminClient } from '../../config/supabaseClient'
import { HttpError } from '../../utils/httpError'
import { getPostRole, postCan, resolvePostAccess, type PostAccess, type PostAction, type PostArea } from '../../utils/postRoles'
import { resolveProjectRole } from '../../utils/projectRoles'

export const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a valid date.')
  // Date.parse alone turns 31 February into 3 March.
  .refine(value => !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().startsWith(value), 'Use a valid date.').nullable()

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

export function unitLabel(unit: { kind: string; number: number; title: string }) {
  return `${unit.kind === 'episode' ? 'Episode' : 'Reel'} ${unit.number}${unit.title ? `: ${unit.title}` : ''}`
}

/** Episodes and reels, in order. */
export async function loadUnits(projectId: string) {
  const { data, error } = await adminClient.from('post_units').select('id, kind, number, title').eq('project_id', projectId).is('deleted_at', null).order('kind').order('number')
  if (error) throw error
  return ((data ?? []) as Array<{ id: string; kind: string; number: number; title: string }>).map(unit => ({ id: unit.id, label: unitLabel(unit) }))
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
