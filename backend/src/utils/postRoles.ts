import type { Request } from 'express'

// Post Production roles, from the client's role sheet. project_members stores only the key (post_role):
// tier, department and access all follow from it here, so a stored mismatch can never grant anything.

export type PostTier = 'admin' | 'dept_head' | 'crew' | 'vendor' | 'qc' | 'executive' | 'auditor'
export type PostDepartment = 'editorial' | 'vfx' | 'di' | 'sound' | 'music' | 'data' | 'qc'
export type PostArea = 'setup' | 'media' | 'pipeline' | 'deliverables' | 'legal' | 'finance' | 'overheads' | 'audit'
export type PostAction =
  | 'read' | 'write' | 'manage' | 'team' | 'comment' | 'submit' | 'verify' | 'approve' | 'sign_off' | 'lock' | 'flag' | 'export'

export const POST_AREAS: Record<PostArea, string> = {
  setup: 'Setup & Team',
  media: 'Camera Reports, SAN & Drives',
  pipeline: 'Editorial, VFX, DI & Sound',
  deliverables: 'Deliverables & QC',
  legal: 'Legal & Cue Sheets',
  finance: 'Vendor POs & Invoices',
  overheads: 'Daily Overheads',
  audit: 'Audit Trail',
}

interface PostRoleDefinition {
  title: string
  tier: PostTier
  department: PostDepartment | null
  /** Someone from outside the production. They can only join as Post-only members. */
  external: boolean
}

const role = (title: string, tier: PostTier, department: PostDepartment | null = null, external = false): PostRoleDefinition =>
  ({ title, tier, department, external })

export const POST_ROLES: Record<string, PostRoleDefinition> = {
  post_supervisor: role('Post Supervisor / Coordinator', 'admin'),
  assistant_post_head: role('Assistant Post Head', 'admin'),
  line_producer: role('Line Producer', 'admin'),

  chief_editor: role('Chief Editor', 'dept_head', 'editorial'),
  technical_director: role('Technical Director', 'dept_head', 'data'),
  vfx_supervisor: role('VFX Supervisor / Producer', 'dept_head', 'vfx'),
  di_producer: role('DI Producer / Finishing Producer', 'dept_head', 'di'),
  supervising_sound_editor: role('Supervising Sound Editor / Sound Designer', 'dept_head', 'sound'),
  music_supervisor: role('Music Supervisor', 'dept_head', 'music'),
  lead_data_manager: role('Lead Data Manager', 'dept_head', 'data'),

  offline_editor: role('Offline Editor', 'crew', 'editorial'),
  associate_editor: role('Associate Editor', 'crew', 'editorial'),
  assistant_editor: role('Assistant Editor (Line-up / Outdoor)', 'crew', 'editorial'),
  online_editor: role('Online Editor', 'crew', 'editorial'),
  dit: role('DIT / Data Wrangler', 'crew', 'data'),
  ingest_operator: role('Ingest Operator', 'crew', 'data'),
  post_runner: role('Post Runner', 'crew', 'data'),
  di_colorist: role('In-House DI Colorist', 'crew', 'di'),
  dialogue_editor: role('Dialogue Editor', 'crew', 'sound'),
  adr_recordist: role('ADR Recordist', 'crew', 'sound'),
  mixing_engineer: role('In-House Mixing Engineer', 'crew', 'sound'),
  vfx_coordinator: role('VFX Coordinator', 'crew', 'vfx'),

  // Vendor keys must end in _vendor: the database ties that suffix to a vendor id.
  edit_studio_vendor: role('Edit Studio / Machine Vendor', 'vendor', 'editorial', true),
  vfx_vendor: role('VFX / Stock Footage House', 'vendor', 'vfx', true),
  di_vendor: role('DI / Grading & Mastering Facility', 'vendor', 'di', true),
  sound_vendor: role('Sound / Dubbing / Foley Studio', 'vendor', 'sound', true),
  music_vendor: role('External Composer / Musicians', 'vendor', 'music', true),
  localization_vendor: role('Localization / Subtitling Agency', 'vendor', 'qc', true),
  outdoor_vendor: role('Outdoor Edit Setup & Transport', 'vendor', 'data', true),

  technical_qc_lead: role('Technical QC Lead', 'qc', 'qc'),
  qc_operator: role('QC Operator', 'qc', 'qc'),
  sp_coordinator: role('Compliance / S&P Coordinator', 'qc', 'qc'),
  subtitle_qcer: role('Subtitle / Localization QCer', 'qc', 'qc'),

  executive_producer: role('Executive Producer (EP)', 'executive'),
  showrunner: role('Showrunner', 'executive'),
  director: role('Director', 'executive'),
  ott_post_executive: role('Network / OTT Post Executive', 'executive', null, true),

  post_accountant: role('Post Accountant', 'auditor'),
  production_auditor: role('Production Auditor', 'auditor'),
  external_ott_auditor: role('External OTT / Compliance Auditor', 'auditor', null, true),
}

type AreaAccess = Partial<Record<PostArea, readonly PostAction[]>>

// The client's permission matrix. An area that is not listed is closed to that tier.
// This says what a tier may do; whose records it may do it to is checked where they are read:
// department heads stay within their department, vendors within their own vendor_id.
const TIER_ACCESS: Record<PostTier, AreaAccess> = {
  admin: {
    setup: ['read', 'manage', 'team'],
    media: ['read', 'write', 'manage'],
    pipeline: ['read', 'write', 'manage'],
    // Everything but the final sign-off, which is the executives' alone.
    deliverables: ['read', 'write', 'submit', 'approve', 'manage'],
    legal: ['read', 'write', 'approve', 'manage'],
    finance: ['read', 'write', 'submit', 'verify', 'approve', 'manage'],
    overheads: ['read', 'approve', 'lock'],
    audit: ['read'],
  },
  dept_head: {
    setup: ['read', 'team'],
    media: ['read', 'write', 'manage'],
    pipeline: ['read', 'write', 'manage'],
    deliverables: ['read', 'submit'],
    legal: ['read', 'write'],
    finance: ['read', 'submit', 'verify'],
    overheads: ['read', 'verify'],
    audit: ['read'],
  },
  crew: {
    media: ['read', 'write'],
    pipeline: ['read', 'write'],
    deliverables: ['read', 'write'],
    overheads: ['read', 'submit'],
  },
  vendor: {
    media: ['read'],
    pipeline: ['read', 'write'],
    deliverables: ['read', 'write'],
    legal: ['read', 'write'],
    finance: ['read', 'submit'],
    overheads: ['read', 'submit'],
  },
  qc: {
    media: ['read'],
    pipeline: ['read'],
    deliverables: ['read', 'approve'],
    legal: ['read', 'approve'],
    audit: ['read'],
  },
  executive: {
    setup: ['read', 'team'],
    media: ['read'],
    pipeline: ['read', 'comment'],
    deliverables: ['read', 'sign_off'],
    legal: ['read', 'approve'],
    finance: ['read', 'approve'],
    overheads: ['read'],
    audit: ['read'],
  },
  auditor: {
    setup: ['read'],
    media: ['read'],
    pipeline: ['read'],
    deliverables: ['read'],
    legal: ['read', 'flag'],
    finance: ['read', 'flag'],
    overheads: ['read', 'flag'],
    audit: ['read', 'export', 'flag'],
  },
}

// An OTT executive never sees the team, the vendors or any money.
const OTT_EXECUTIVE_CLOSED: readonly PostArea[] = ['setup', 'finance', 'overheads']

export interface PostAccess {
  role: string
  title: string
  tier: PostTier
  department: PostDepartment | null
  external: boolean
  /** Set for vendors only. Everything a vendor reads or writes must be filtered by it. */
  vendorId: string | null
  /** Follows from their producer role on the project, so it cannot be changed inside Post. */
  derived: boolean
  isOwner: boolean
  areas: AreaAccess
}

export function getPostRole(key?: string | null) {
  return key && Object.prototype.hasOwnProperty.call(POST_ROLES, key) ? POST_ROLES[key] : null
}

/** What someone can do in Post, or null when they are not part of it. */
export function resolvePostAccess(member: {
  projectRole: string | null
  postRole?: string | null
  vendorId?: string | null
  isOwner?: boolean
}): PostAccess | null {
  const derived = member.projectRole === 'executive_producer' || member.projectRole === 'line_producer'
  const key = derived ? member.projectRole : member.postRole
  const definition = getPostRole(key)
  if (!key || !definition) return null

  // Outside people are only ever Post-only members, and a vendor without a vendor would be unscoped.
  if (definition.external && member.projectRole !== 'post_member') return null
  if (definition.tier === 'vendor' && !member.vendorId) return null

  const areas: AreaAccess = { ...TIER_ACCESS[definition.tier] }
  if (definition.tier === 'executive' && definition.external) OTT_EXECUTIVE_CLOSED.forEach(area => delete areas[area])
  // The project owner can set Post up alone, before appointing a Post Supervisor.
  if (member.isOwner) areas.setup = TIER_ACCESS.admin.setup

  return {
    role: key,
    ...definition,
    vendorId: definition.tier === 'vendor' ? member.vendorId ?? null : null,
    derived,
    isOwner: Boolean(member.isOwner),
    areas,
  }
}

export function canPost(access: PostAccess | null | undefined, area: PostArea, action: PostAction) {
  return Boolean(access?.areas[area]?.includes(action))
}

export function postCan(req: Pick<Request, 'projectAccess'>, area: PostArea, action: PostAction) {
  return canPost(req.projectAccess?.post, area, action)
}

/** Who may give or take away which role: admins run the team, heads their own crew, and only in-house executives name admins and approvers. */
export function canAssignPostRole(actor: PostAccess | null | undefined, roleKey: string) {
  const target = getPostRole(roleKey)
  if (!actor || !target || !canPost(actor, 'setup', 'team')) return false
  if (target.tier === 'admin' || target.tier === 'executive') return actor.tier === 'executive' || actor.isOwner
  if (actor.tier === 'dept_head') return target.tier === 'crew' && target.department === actor.department
  return actor.tier === 'admin' || actor.isOwner
}

/** Vendors, auditors and OTT executives work across many productions, so theirs don't use up a Free plan. */
export function countsTowardProjectLimit(projectRole: string | null, postRole: string | null) {
  const definition = getPostRole(postRole)
  return !(projectRole === 'post_member' && definition && (definition.external || definition.tier === 'auditor'))
}

/** Crew log custody and checks. Correcting, removing and retiring belong to the Post admins and the data department's heads. */
export function managesMedia(post: PostAccess) {
  return canPost(post, 'media', 'manage') && (post.tier !== 'dept_head' || post.department === 'data')
}

/** OTT executives follow the work, not who does it or which vendors are hired. */
export function hidesPeople(post: PostAccess) {
  return post.external && post.tier === 'executive'
}

/** Whether a line was written by an OTT executive, going by the role title kept on it. */
export function isNetworkRole(title: string) {
  return Object.values(POST_ROLES).some(definition => definition.tier === 'executive' && definition.external && definition.title === title)
}

export const isVendorTitle = (title: string) => Object.values(POST_ROLES).some(definition => definition.tier === 'vendor' && definition.title === title)

/** The name on a log line, as this person may see it. Lines keep the writer's role title, which tells vendors apart. */
export function visibleAuthor(post: PostAccess, author: { name: string; role: string }) {
  return hidesPeople(post) && isVendorTitle(author.role) ? { name: 'An outside vendor', role: '' } : author
}
