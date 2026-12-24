import { apiFetch, readApiJson } from '@/lib/api'
import { downloadResponse } from '@/services/reports.service'
import type { ProductionFormat } from '@/utils/postFormats'

// Mirrors backend/src/utils/postRoles.ts. The server decides; the app only shows what it was told.
export type PostArea = 'setup' | 'media' | 'pipeline' | 'deliverables' | 'legal' | 'finance' | 'overheads' | 'audit'
export type PostTier = 'admin' | 'dept_head' | 'crew' | 'vendor' | 'qc' | 'executive' | 'auditor'

export const POST_TIER_LABELS: Record<PostTier, string> = {
  admin: 'Post admins',
  executive: 'Executive approvers',
  dept_head: 'Department heads',
  crew: 'Crew & operators',
  qc: 'Quality control',
  auditor: 'Accounts & audit',
  vendor: 'Vendors',
}

export const POST_AREA_LABELS: Record<PostArea, string> = {
  setup: 'Setup & Team',
  media: 'Camera Reports, SAN & Drives',
  pipeline: 'Editorial, VFX, DI & Sound',
  deliverables: 'Deliverables & QC',
  legal: 'Legal & Cue Sheets',
  finance: 'Vendor POs & Invoices',
  overheads: 'Daily Overheads',
  audit: 'Audit Trail',
}

export interface PostRole {
  key: string
  title: string
  tier: PostTier
  department: string | null
  external: boolean
}

export interface PostOverview {
  me: {
    role: string
    title: string
    tier: PostTier
    department: string | null
    external: boolean
    vendorName: string | null
    areas: Partial<Record<PostArea, string[]>>
    isOwner?: boolean
  }
  productionFormat?: ProductionFormat
  openFlags: number
  assignableRoles: PostRole[]
}

export interface PostVendorSummary {
  vendor: {
    id: string
    name: string
    type: string
    typeTitle: string
    department: string | null
  }
  peopleCount: number
  tasksCount: number
  tasksApprovedCount: number
  deliverablesCount: number
  deliverablesPassedCount: number
  openOrdersCount: number
  totalCommitted: number
  totalBilled: number
  totalPaid: number
}

export interface PostUnit {
  id: string
  kind: 'episode' | 'reel'
  number: number
  title: string
  pictureLockDate: string | null
  finishingDate: string | null
  deliveryDate: string | null
}

export interface PostTeamMember {
  userId: string
  name: string
  role: string
  title: string
  tier: PostTier
  department: string | null
  external: boolean
  vendorId: string | null
  vendorName: string | null
  isYou: boolean
  canRemove: boolean
}

export interface PostTeam {
  members: PostTeamMember[]
  candidates: Array<{ userId: string; name: string; projectRole: string }>
  invites: Array<{ id: string; title: string; vendorId: string | null; vendorName: string | null; expiresAt: string }>
  vendors: Array<{ id: string; name: string; type: string; typeTitle: string; department: string | null }>
  ledgerVendors: Array<{ id: string; name: string }>
}

export interface PostAuditEntry {
  id: string
  actorName: string
  actorRole: string
  area: PostArea
  areaTitle: string
  department: string | null
  action: string
  entity: string
  label: string
  details: Record<string, unknown>
  createdAt: string
}

export interface PostFlag {
  id: string
  area: PostArea
  areaTitle: string
  note: string
  status: 'open' | 'resolved'
  raisedBy: string
  resolutionNote: string | null
  resolvedBy: string | null
  resolvedAt: string | null
  createdAt: string
}

export interface PostInvitePreview {
  projectName: string
  title: string
  vendorName: string | null
  expiresAt: string
}

export async function send<T>(path: string, method = 'GET', body?: unknown, signal?: AbortSignal) {
  return readApiJson<T>(await apiFetch(path, { method, signal, ...(body !== undefined && { body: JSON.stringify(body) }) }))
}

export const base = (projectId: string) => `/projects/${encodeURIComponent(projectId)}/post`

export const postService = {
  overview: (projectId: string) => send<PostOverview>(base(projectId)),
  setFormat: (projectId: string, productionFormat: ProductionFormat) =>
    send<{ productionFormat: ProductionFormat }>(`${base(projectId)}/format`, 'PATCH', { productionFormat }),
  vendorSummary: (projectId: string, vendorId: string) =>
    send<PostVendorSummary>(`${base(projectId)}/vendors/${encodeURIComponent(vendorId)}/summary`),
  units: async (projectId: string) => (await send<{ units: PostUnit[] }>(`${base(projectId)}/units`)).units,
  addUnit: (projectId: string, unit: Omit<PostUnit, 'id'>) => send(`${base(projectId)}/units`, 'POST', unit),
  /** Sends only what was changed in the form, so it does not undo someone else's edit. */
  updateUnit: (projectId: string, before: PostUnit, after: PostUnit) =>
    send(`${base(projectId)}/units/${after.id}`, 'PATCH', Object.fromEntries(Object.entries(after).filter(([key, value]) => before[key as keyof PostUnit] !== value))),
  removeUnit: (projectId: string, id: string) => send(`${base(projectId)}/units/${id}`, 'DELETE'),

  team: (projectId: string) => send<PostTeam>(`${base(projectId)}/team`),
  assign: (projectId: string, userId: string, postRole: string) => send(`${base(projectId)}/team`, 'POST', { userId, postRole }),
  removeMember: (projectId: string, userId: string) => send(`${base(projectId)}/team/${userId}`, 'DELETE'),
  async invite(projectId: string, postRole: string, vendorId?: string) {
    const { token, expiresAt } = await send<{ token: string; expiresAt: string }>(`${base(projectId)}/invites`, 'POST', { postRole, vendorId })
    return { link: `${window.location.origin}/post/join/${token}`, expiresAt }
  },
  cancelInvite: (projectId: string, id: string) => send(`${base(projectId)}/invites/${id}`, 'DELETE'),
  addVendor: (projectId: string, vendor: { type: string; name?: string; vendorId?: string }) => send(`${base(projectId)}/vendors`, 'POST', vendor),
  endVendor: (projectId: string, id: string) => send(`${base(projectId)}/vendors/${id}`, 'DELETE'),

  audit: (projectId: string, area: PostArea | '', offset: number, signal?: AbortSignal) => {
    const query = new URLSearchParams({ ...(area && { area }), offset: String(offset) })
    return send<{ entries: PostAuditEntry[]; nextOffset: number | null }>(`${base(projectId)}/audit?${query}`, 'GET', undefined, signal)
  },
  exportAudit: async (projectId: string, area: PostArea | '') =>
    downloadResponse(await apiFetch(`${base(projectId)}/audit/export${area ? `?area=${area}` : ''}`), 'post-audit-trail.csv'),

  flags: async (projectId: string) => (await send<{ flags: PostFlag[] }>(`${base(projectId)}/flags`)).flags,
  raiseFlag: (projectId: string, flag: { note: string; area?: PostArea; auditLogId?: string }) => send(`${base(projectId)}/flags`, 'POST', flag),
  resolveFlag: (projectId: string, id: string, note: string) => send(`${base(projectId)}/flags/${id}/resolve`, 'POST', { note }),

  previewInvite: (token: string) => send<PostInvitePreview>(`/post-invites/${encodeURIComponent(token)}`),
  acceptInvite: (token: string) => send<{ projectId: string }>(`/post-invites/${encodeURIComponent(token)}/accept`, 'POST'),
}
