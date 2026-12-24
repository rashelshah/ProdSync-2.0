import { Router, type Request } from 'express'
import crypto from 'crypto'
import { z } from 'zod'
import { adminClient } from '../../config/supabaseClient'
import { invalidateProjectScenesCache } from '../screenplay/screenplay.service'
import { authMiddleware } from '../../middleware/auth.middleware'
import { projectAccessMiddleware } from '../../middleware/projectAccess.middleware'
import { inviteRateLimiter } from '../../middleware/rateLimit.middleware'
import { requireIdempotency } from '../../middleware/idempotency.middleware'
import { emitDepartmentEvent, emitProjectEvent, revokeProjectRealtime } from '../../realtime/socket'
import { BUDGET_ALLOCATION_DEPARTMENTS, listBudgetAllocations, saveBudgetAllocations } from '../../services/budgetAllocation.service'
import { listBudgetHistory, recordBudgetHistory } from '../../services/budgetHistory.service'
import { canManageProjectWorkflow, listProjectPhaseHistory, recordProjectPhaseChange } from '../../services/projectPhase.service'
import { calculateProjectProgress } from '../../services/projectFinance.service'
import { getProjectAccess } from '../../services/project-access.service'
import { getProjectProgressSnapshot } from '../../services/reportService'
import { asyncHandler } from '../../utils/asyncHandler'
import { HttpError } from '../../utils/httpError'
import { env } from '../../utils/env'
import { calculateTaxBreakdown, roundMoney, subtractMoney, sumMoney } from '../../utils/money'
import { buildDefaultCrewTemplatePayload, buildDefaultExpenseTemplatePayload, PLANNING_TEMPLATE_SEED_VERSION } from './expenseTemplate.registry'
import { countsTowardProjectLimit, resolvePostAccess } from '../../utils/postRoles'
import { getRoleDefinition, hasModule, requireBudgetAccess, requireModule, resolveProjectRole, roleSeesBudget } from '../../utils/projectRoles'
import { normalizeProductionFormat, PRODUCTION_FORMATS, type ProductionFormat } from '../../utils/postFormats'

export const projectsRouter = Router()

const departmentSchema = z.enum(['camera', 'art', 'transport', 'production', 'wardrobe', 'post', 'actors'])
const frontendProjectStatusSchema = z.enum(['pre-production', 'shooting', 'post'])
const currencySchema = z.enum(['INR', 'USD', 'EUR'])
const frontendProjectRoleSchema = z.enum([
  'Executive Producer',
  'Line Producer',
  'Production Manager',
  'Production Coordinator',
  'Director',
  'Writer',
  '1st AD',
  'DOP',
  '1st AC',
  'Camera Operator',
  'Art Director',
  'Art Assistant',
  'Transport Captain',
  'Driver',
  'Editor',
  'Colorist',
  'Costume Supervisor',
  'Wardrobe Stylist',
  'Actor Coordinator',
  'Junior Artist Coordinator',
  'Crew Member',
  'Data Wrangler',
])

const projectPhaseSchema = z.enum(['planning', 'pre_production', 'production', 'post_production', 'completed'])
const productionFormatSchema = z.enum(PRODUCTION_FORMATS)
const planningSectionSchema = z.enum(['project_information', 'crew_planning', 'cast_planning', 'expense_planning', 'budget_review'])

const createProjectSchema = z.object({
  name: z.string().trim().min(2).max(150),
  location: z.string().trim().max(150).optional().or(z.literal('')),
  status: frontendProjectStatusSchema.default('pre-production'),
  projectPhase: projectPhaseSchema.default('planning'),
  productionFormat: productionFormatSchema.default('ott_series'),
  budgetUSD: z.coerce.number().min(0).max(1_000_000_000),
  currency: currencySchema.default('INR'),
  activeCrew: z.coerce.number().int().min(0).max(100_000).optional(),
  startDate: z.string().date().optional().or(z.literal('')),
  endDate: z.string().date().optional().or(z.literal('')),
  enabledDepartments: z.array(departmentSchema).max(7).default([]),
  otRulesLabel: z.string().trim().max(200).optional(),
  projectType: z.string().trim().max(120).optional(),
  productionHouse: z.string().trim().max(160).optional(),
  client: z.string().trim().max(160).optional(),
  director: z.string().trim().max(160).optional(),
  language: z.string().trim().max(80).optional(),
  description: z.string().trim().max(2000).optional(),
})

const updateProjectSchema = createProjectSchema.extend({
  // No default: a form that does not show the format must not reset it.
  productionFormat: productionFormatSchema.optional(),
  activeCrew: z.coerce.number().int().min(0).max(100_000).optional(),
  reason: z.string().trim().max(500).optional(),
  budgetReason: z.string().trim().max(500).optional(),
  autoApproveThreshold: z.coerce.number().min(0).max(10_000_000).optional(),
  approvalSlaHours: z.coerce.number().int().min(1).max(720).optional(),
})

const updateProjectPhaseSchema = z.object({
  projectPhase: projectPhaseSchema,
  reason: z.string().trim().max(500).optional(),
})

const planningSectionPayloadSchema = z.object({
  sectionType: planningSectionSchema,
  payload: z.record(z.string(), z.unknown()).default({}),
  isCompleted: z.boolean().default(false),
  isSkipped: z.boolean().default(false),
})

const budgetAllocationDepartmentSchema = z.enum(BUDGET_ALLOCATION_DEPARTMENTS)

const budgetAllocationEntrySchema = z.object({
  department: budgetAllocationDepartmentSchema,
  allocatedAmount: z.coerce.number().min(0).optional(),
  allocatedPercentage: z.coerce.number().min(0).max(100).optional(),
}).superRefine((value, ctx) => {
  if (value.allocatedAmount == null && value.allocatedPercentage == null) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'Allocation amount or percentage is required.',
      path: ['allocatedAmount'],
    })
  }
})

const budgetAllocationPayloadSchema = z.object({
  allocations: z.array(budgetAllocationEntrySchema).max(BUDGET_ALLOCATION_DEPARTMENTS.length),
  reason: z.string().trim().max(500).optional(),
})

const createJoinRequestSchema = z.object({
  roleRequested: frontendProjectRoleSchema,
  message: z.string().trim().max(500).optional(),
})

const reviewJoinRequestSchema = z.object({
  status: z.enum(['approved', 'rejected']),
  roleRequested: frontendProjectRoleSchema.optional(),
  reviewNote: z.string().trim().max(500).optional(),
})

const joinProjectSchema = z.object({
  codeOrToken: z.string().trim().min(3),
  roleRequested: frontendProjectRoleSchema,
})

function generateProjectCode() {
  return crypto.randomBytes(4).toString('hex').toUpperCase().substring(0, 8)
}

// projects.slug is UNIQUE, but the DB trigger derives it from the name alone, so a second project with the
// same name (including one whose earlier copy was archived/"deleted") failed with "A record with the same details already exists."
// The project code is already unique, so suffixing it makes the slug unique too.
function buildProjectSlug(name: string, projectCode: string) {
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'project'
  return `${base}-${projectCode.toLowerCase()}`
}

const frontendProjectStatusToDb = {
  'pre-production': 'pre_production',
  shooting: 'shooting',
  post: 'post',
} as const

const dbProjectStatusToFrontend = {
  pre_production: 'pre-production',
  shooting: 'shooting',
  post: 'post',
} as const

const frontendRoleToDbRole = {
  'Executive Producer': 'executive_producer',
  'Line Producer': 'line_producer',
  'Production Manager': 'production_manager',
  'Production Coordinator': 'production_coordinator',
  Director: 'director',
  Writer: 'writer',
  '1st AD': 'first_ad',
  DOP: 'dop',
  '1st AC': 'first_ac',
  'Camera Operator': 'camera_operator',
  'Art Director': 'art_director',
  'Art Assistant': 'art_assistant',
  'Transport Captain': 'transport_captain',
  Driver: 'driver',
  Editor: 'editor',
  Colorist: 'colorist',
  'Costume Supervisor': 'costume_supervisor',
  'Wardrobe Stylist': 'wardrobe_stylist',
  'Actor Coordinator': 'actor_coordinator',
  'Junior Artist Coordinator': 'junior_artist_coordinator',
  'Crew Member': 'crew_member',
  'Data Wrangler': 'data_wrangler',
} as const

const frontendRoleToAccessRole = {
  'Executive Producer': 'EP',
  'Line Producer': 'LINE_PRODUCER',
  'Production Manager': 'SUPERVISOR',
  'Production Coordinator': 'SUPERVISOR',
  Director: 'HOD',
  Writer: 'SUPERVISOR',
  '1st AD': 'SUPERVISOR',
  DOP: 'HOD',
  '1st AC': 'SUPERVISOR',
  'Camera Operator': 'CREW',
  'Art Director': 'HOD',
  'Art Assistant': 'CREW',
  'Transport Captain': 'HOD',
  Driver: 'DRIVER',
  Editor: 'HOD',
  Colorist: 'SUPERVISOR',
  'Costume Supervisor': 'HOD',
  'Wardrobe Stylist': 'CREW',
  'Actor Coordinator': 'HOD',
  'Junior Artist Coordinator': 'CREW',
  'Crew Member': 'CREW',
  'Data Wrangler': 'DATA_WRANGLER',
} as const

const frontendRoleToDepartment = {
  'Executive Producer': 'production',
  'Line Producer': 'production',
  'Production Manager': 'production',
  'Production Coordinator': 'production',
  Director: 'production',
  Writer: 'production',
  '1st AD': 'production',
  DOP: 'camera',
  '1st AC': 'camera',
  'Camera Operator': 'camera',
  'Art Director': 'art',
  'Art Assistant': 'art',
  'Transport Captain': 'transport',
  Driver: 'transport',
  Editor: 'post',
  Colorist: 'post',
  'Costume Supervisor': 'wardrobe',
  'Wardrobe Stylist': 'wardrobe',
  'Actor Coordinator': 'actors',
  'Junior Artist Coordinator': 'actors',
  'Crew Member': 'production',
  'Data Wrangler': 'camera',
} as const

type FrontendProjectRole = keyof typeof frontendRoleToDbRole

interface MembershipRow {
  id: string
  project_id: string
  role: string
  access_role: string
  department: string
  approved_at: string | null
  post_role: string | null
  vendor_id: string | null
}

interface ProjectRow {
  id: string
  name: string
  owner_id: string
  status: keyof typeof dbProjectStatusToFrontend
  location: string | null
  budget: number | string | null
  currency_code: string | null
  start_date: string | null
  end_date: string | null
  project_phase?: string | null
  production_format?: string | null
  project_type?: string | null
  production_house?: string | null
  client_name?: string | null
  director_name?: string | null
  language?: string | null
  description?: string | null
  auto_approve_threshold?: number | string | null
  approval_sla_hours?: number | string | null
}

interface ProjectCrewRow {
  project_id: string
  active_crew_count: number | string | null
}

interface BurnSpendRow {
  project_id: string
  grand_total_daily_spend: number | string | null
}

interface DepartmentRow {
  project_id: string
  department: z.infer<typeof departmentSchema>
  enabled: boolean
}

interface SettingsRow {
  project_id: string
  ot_rules_label: string | null
}

interface JoinRequestRow {
  id: string
  user_id: string
  project_id: string
  role_requested: string
  status: 'pending' | 'approved' | 'rejected' | 'withdrawn'
  message: string | null
  created_at: string
}

interface UserRow {
  id: string
  full_name: string | null
}

type ProjectPayload = {
  id: string
  ownerId: string
  ownerName: string
  name: string
  location: string
  status: 'pre-production' | 'shooting' | 'post'
  projectPhase: z.infer<typeof projectPhaseSchema>
  productionFormat: ProductionFormat
  projectType: string
  productionHouse: string
  client: string
  director: string
  language: string
  description: string
  progressPercent: number
  spentAmount: number
  isOverBudget: boolean
  budgetUSD: number
  currency: z.infer<typeof currencySchema>
  activeCrew: number
  startDate: string
  endDate: string
  enabledDepartments: z.infer<typeof departmentSchema>[]
  otRulesLabel: string
  autoApproveThreshold: number
  approvalSlaHours: number
}

/** For roles that must not see money: the project without its budget, spend, or the progress derived from them. */
function withoutBudget<T extends { budgetUSD: number; spentAmount: number; isOverBudget: boolean; progressPercent: number }>(project: T) {
  return { ...project, budgetUSD: 0, spentAmount: 0, isOverBudget: false, progressPercent: 0, budgetHidden: true }
}

/** The project as this role may see it: no money without a budget role, and only the basics for Post-only people. */
function visibleProject(project: ProjectPayload | null, projectRole: string | null) {
  if (!project || roleSeesBudget(projectRole)) return project
  if (projectRole !== 'post_member') return withoutBudget(project)
  return { ...withoutBudget(project), client: '', description: '', activeCrew: 0, otRulesLabel: '', autoApproveThreshold: 0, approvalSlaHours: 0 }
}

function formatProjectRole(role?: string | null) {
  return getRoleDefinition(role)?.title ?? 'Crew Member'
}

function isMissingSchemaObjectError(error: unknown) {
  if (!error || typeof error !== 'object') return false
  const err = error as { code?: unknown; message?: unknown }
  const code = typeof err.code === 'string' ? err.code : ''
  const msg = typeof err.message === 'string' ? err.message.toLowerCase() : ''
  return code === '42703' || code === '42P01' || code === 'PGRST204' || code === 'PGRST205' || msg.includes('column') || msg.includes('schema cache') || msg.includes('does not exist')
}

function shiftIsoDate(isoDate: string, daysDelta: number) {
  const parts = isoDate.split('-').map(Number)
  if (parts.length !== 3 || parts.some(n => !Number.isFinite(n))) {
    return isoDate
  }
  const utcMs = Date.UTC(parts[0], parts[1] - 1, parts[2]) + daysDelta * 86_400_000
  return new Date(utcMs).toISOString().slice(0, 10)
}

async function fetchProjectRowsWithOptionalColumns(projectIds: string[]) {
  const extended = await adminClient
    .from('projects')
    .select('id, name, owner_id, status, location, budget, currency_code, start_date, end_date, project_phase, production_format, project_type, production_house, client_name, director_name, language, description, auto_approve_threshold, approval_sla_hours')
    .in('id', projectIds)
    .eq('is_archived', false)

  if (!extended.error || !isMissingSchemaObjectError(extended.error)) {
    return extended
  }

  return adminClient
    .from('projects')
    .select('id, name, owner_id, status, location, budget, currency_code, start_date, end_date, project_phase, project_type, production_house, client_name, director_name, language, description')
    .in('id', projectIds)
    .eq('is_archived', false)
}

async function buildProjectPayloads(projectIds: string[]) {
  if (projectIds.length === 0) {
    return new Map<string, ProjectPayload>()
  }

  const [{ data: projectRows, error: projectError }, { data: departmentRows, error: departmentError }, { data: settingsRows, error: settingsError }, { data: crewRows, error: crewError }, { data: burnRows, error: burnError }] = await Promise.all([
    fetchProjectRowsWithOptionalColumns(projectIds),
    adminClient
      .from('project_departments')
      .select('project_id, department, enabled')
      .in('project_id', projectIds)
      .eq('enabled', true),
    adminClient
      .from('project_settings')
      .select('project_id, ot_rules_label')
      .in('project_id', projectIds),
    adminClient
      .from('project_summary')
      .select('project_id, active_crew_count')
      .in('project_id', projectIds),
    adminClient
      .from('view_daily_burn_rate')
      .select('project_id, grand_total_daily_spend')
      .in('project_id', projectIds),
  ])

  if (projectError) {
    throw projectError
  }
  if (departmentError) {
    throw departmentError
  }
  if (settingsError) {
    throw settingsError
  }
  if (crewError) {
    throw crewError
  }
  if (burnError) {
    throw burnError
  }

  const ownerIds = Array.from(new Set(((projectRows ?? []) as ProjectRow[]).map(row => row.owner_id)))
  const { data: ownerRows, error: ownerError } = ownerIds.length > 0
    ? await adminClient
      .from('users')
      .select('id, full_name')
      .in('id', ownerIds)
    : { data: [], error: null }

  if (ownerError) {
    throw ownerError
  }

  const enabledDepartmentsByProject = new Map<string, z.infer<typeof departmentSchema>[]>()
  for (const row of (departmentRows ?? []) as DepartmentRow[]) {
    const existing = enabledDepartmentsByProject.get(row.project_id) ?? []
    existing.push(row.department)
    enabledDepartmentsByProject.set(row.project_id, existing)
  }

  const settingsByProject = new Map<string, SettingsRow>()
  for (const row of (settingsRows ?? []) as SettingsRow[]) {
    settingsByProject.set(row.project_id, row)
  }

  const ownerNamesById = new Map<string, string>()
  for (const row of (ownerRows ?? []) as UserRow[]) {
    ownerNamesById.set(row.id, row.full_name ?? 'Project Owner')
  }

  const activeCrewByProject = new Map<string, number>()
  for (const row of (crewRows ?? []) as ProjectCrewRow[]) {
    activeCrewByProject.set(row.project_id, Number(row.active_crew_count ?? 0))
  }

  const spendByProject = new Map<string, number>()
  for (const row of (burnRows ?? []) as BurnSpendRow[]) {
    spendByProject.set(
      row.project_id,
      Number(((spendByProject.get(row.project_id) ?? 0) + Number(row.grand_total_daily_spend ?? 0)).toFixed(2)),
    )
  }

  const projects = new Map<string, ProjectPayload>()
  for (const row of (projectRows ?? []) as ProjectRow[]) {
    const budget = Number(row.budget ?? 0)
    const progress = calculateProjectProgress(spendByProject.get(row.id) ?? 0, budget)

    projects.set(row.id, {
      id: row.id,
      ownerId: row.owner_id,
      ownerName: ownerNamesById.get(row.owner_id) ?? 'Project Owner',
      name: row.name,
      location: row.location ?? 'Location pending',
      status: dbProjectStatusToFrontend[row.status] ?? 'pre-production',
      projectPhase: projectPhaseSchema.catch('planning').parse(row.project_phase ?? 'planning'),
      productionFormat: normalizeProductionFormat(row.production_format),
      projectType: row.project_type ?? '',
      productionHouse: row.production_house ?? '',
      client: row.client_name ?? '',
      director: row.director_name ?? '',
      language: row.language ?? '',
      description: row.description ?? '',
      progressPercent: progress.progress,
      spentAmount: progress.spent,
      isOverBudget: progress.isOverBudget,
      budgetUSD: budget,
      currency: currencySchema.catch('INR').parse(row.currency_code ?? 'INR'),
      activeCrew: activeCrewByProject.get(row.id) ?? 0,
      startDate: row.start_date ?? '',
      endDate: row.end_date ?? '',
      enabledDepartments: enabledDepartmentsByProject.get(row.id) ?? [],
      otRulesLabel: settingsByProject.get(row.id)?.ot_rules_label ?? '',
      autoApproveThreshold: Number(row.auto_approve_threshold ?? 0),
      approvalSlaHours: Number(row.approval_sla_hours ?? 12),
    })
  }

  return projects
}

/** Free plan: each person can be in this many live projects, created or joined. */
export const FREE_PROJECT_LIMIT = 2

/** How many live projects the user is in (owners are members of their own), and their limit (null = Enterprise). */
async function getProjectQuota(userId: string, email: string | null | undefined) {
  const { data: memberships, error: membershipError } = await adminClient
    .from('project_members')
    .select('project_id, role, post_role')
    .eq('user_id', userId)
    .eq('status', 'active')

  if (membershipError) {
    throw membershipError
  }

  const projectIds = [...new Set(((memberships ?? []) as Array<{ project_id: string; role: string; post_role: string | null }>)
    .filter(row => countsTowardProjectLimit(row.role, row.post_role))
    .map(row => row.project_id))]
  let used = 0
  if (projectIds.length > 0) {
    const { count, error } = await adminClient
      .from('projects')
      .select('id', { count: 'exact', head: true })
      .in('id', projectIds)
      .eq('is_archived', false)

    if (error) {
      throw error
    }
    used = count ?? 0
  }

  const isEnterprise = Boolean(email && env.projectLimitExemptEmails.has(email.toLowerCase()))
  return { used, limit: isEnterprise ? null : FREE_PROJECT_LIMIT }
}

/** Refuses creating or joining once the user is in as many projects as their plan allows. */
export async function assertProjectSlot(userId: string, email: string | null | undefined, action: 'create' | 'join' | 'approve') {
  const quota = await getProjectQuota(userId, email)
  if (quota.limit === null || quota.used < quota.limit) {
    return
  }

  throw new HttpError(403, action === 'approve'
    ? `This person is on the Free plan and is already in ${quota.limit} projects, so they can't be added. They need to leave a project or move to Enterprise.`
    : `The Free plan includes ${quota.limit} projects, created or joined. Leave or delete a project, or contact us about the Enterprise plan for more.`)
}

async function listAccessibleProjects(userId: string) {
  const { data, error } = await adminClient
    .from('project_members')
    .select('id, project_id, role, access_role, department, approved_at, post_role, vendor_id')
    .eq('user_id', userId)
    .eq('status', 'active')

  if (error) {
    throw error
  }

  const memberships = (data ?? []) as MembershipRow[]
  const projectsById = await buildProjectPayloads(memberships.map(membership => membership.project_id))

  return memberships
    .map(membership => {
      const project = projectsById.get(membership.project_id) ?? null
      const projectRole = resolveProjectRole(membership.role, project?.ownerId === userId)
      const definition = getRoleDefinition(projectRole)
      const post = resolvePostAccess({ projectRole, postRole: membership.post_role, vendorId: membership.vendor_id, isOwner: project?.ownerId === userId })

      return {
        id: membership.id,
        projectId: membership.project_id,
        role: projectRole === 'post_member' && post ? post.title : formatProjectRole(projectRole),
        accessRole: definition?.accessRole ?? 'CREW',
        department: definition?.department ?? 'production',
        modules: [...(definition?.modules ?? []), ...(post ? ['post'] : [])],
        // Which parts of Post they have, so the app can list only those.
        post: post && { tier: post.tier, areas: post.areas },
        approvedAt: membership.approved_at,
        project: visibleProject(project, projectRole),
      }
    })
    .filter(item => item.project)
}

async function listDiscoverableProjects() {
  const { data, error } = await adminClient
    .from('projects')
    .select('id')
    .eq('is_archived', false)

  if (error) {
    throw error
  }

  const projectIds = (data ?? []).map(row => String((row as { id: string }).id))
  const projectsById = await buildProjectPayloads(projectIds)
  return Array.from(projectsById.values())
}

async function getProjectPayload(projectId: string) {
  return (await buildProjectPayloads([projectId])).get(projectId) ?? null
}

// Someone still waiting for approval may see which project it is, not its budget or crew.
function toPendingProject(project: ProjectPayload | null | undefined) {
  return project
    ? { id: project.id, name: project.name, location: project.location, status: project.status, ownerName: project.ownerName }
    : null
}

async function listRelevantJoinRequests(userId: string) {
  const [{ data: manageableMemberships, error: manageableError }, { data: ownRequests, error: ownRequestsError }] = await Promise.all([
    adminClient
      .from('project_members')
      .select('project_id')
      .eq('user_id', userId)
      .eq('status', 'active')
      .or('is_owner.eq.true,role.eq.executive_producer,role.eq.line_producer'),
    adminClient
      .from('project_join_requests')
      .select('id, user_id, project_id, role_requested, status, message, created_at')
      .eq('user_id', userId),
  ])

  if (manageableError) {
    throw manageableError
  }
  if (ownRequestsError) {
    throw ownRequestsError
  }

  const manageableProjectIds = Array.from(new Set((manageableMemberships ?? []).map(row => String((row as { project_id: string }).project_id))))

  const { data: pendingManagedRequests, error: pendingManagedRequestsError } = manageableProjectIds.length > 0
    ? await adminClient
      .from('project_join_requests')
      .select('id, user_id, project_id, role_requested, status, message, created_at')
      .in('project_id', manageableProjectIds)
      .eq('status', 'pending')
    : { data: [], error: null }

  if (pendingManagedRequestsError) {
    throw pendingManagedRequestsError
  }

  const rows = [...(ownRequests ?? []), ...(pendingManagedRequests ?? [])] as JoinRequestRow[]
  const dedupedRows = Array.from(new Map(rows.map(row => [row.id, row])).values())
  const projectIds = Array.from(new Set(dedupedRows.map(row => row.project_id)))
  const requesterIds = Array.from(new Set(dedupedRows.map(row => row.user_id)))

  const [projectsById, usersResponse] = await Promise.all([
    buildProjectPayloads(projectIds),
    requesterIds.length > 0
      ? adminClient.from('users').select('id, full_name, email').in('id', requesterIds)
      : Promise.resolve({ data: [], error: null }),
  ])

  if (usersResponse.error) {
    throw usersResponse.error
  }

  const userById = new Map<string, { fullName: string; email?: string }>()
  for (const row of (usersResponse.data ?? []) as Array<UserRow & { email?: string | null }>) {
    userById.set(row.id, {
      fullName: row.full_name ?? 'ProdSync User',
      email: row.email ?? undefined,
    })
  }

  return dedupedRows.map(row => ({
    id: row.id,
    userId: row.user_id,
    userName: userById.get(row.user_id)?.fullName ?? 'ProdSync User',
    userEmail: userById.get(row.user_id)?.email,
    projectId: row.project_id,
    projectName: projectsById.get(row.project_id)?.name ?? 'Project',
    projectDetails: toPendingProject(projectsById.get(row.project_id)),
    roleRequested: formatProjectRole(row.role_requested),
    status: row.status,
    message: row.message ?? undefined,
    createdAt: row.created_at,
  }))
}

projectsRouter.get(
  '/',
  authMiddleware,
  asyncHandler(async (req, res) => {
    const userId = req.authUser?.id ?? ''
    console.log('[projects][list] route hit', { userId })

    const [projects, projectQuota] = await Promise.all([
      listAccessibleProjects(userId),
      getProjectQuota(userId, req.authUser?.email),
    ])
    console.log('[projects][list] db result', { userId, count: projects.length })

    res.json({ projects, projectQuota })
  }),
)

projectsRouter.get(
  '/preview/:codeOrToken',
  inviteRateLimiter,
  authMiddleware,
  asyncHandler(async (req, res) => {
    const codeOrToken = req.params.codeOrToken ?? ''

    const extendedPreview = await adminClient
      .from('projects')
      .select('id, name, location, status, project_phase, owner_id, start_date, end_date, invite_enabled, invite_code_enabled, invite_code_expires_at')
      .eq('is_archived', false)
      .eq('invite_enabled', true)
      .or(`project_code.eq.${codeOrToken.toUpperCase()},invite_token.eq.${codeOrToken.toLowerCase()}`)
      .maybeSingle()

    const { data: projectRow, error } = (extendedPreview.error && isMissingSchemaObjectError(extendedPreview.error))
      ? await adminClient
        .from('projects')
        .select('id, name, location, status, project_phase, owner_id, start_date, end_date, invite_enabled')
        .eq('is_archived', false)
        .eq('invite_enabled', true)
        .or(`project_code.eq.${codeOrToken.toUpperCase()},invite_token.eq.${codeOrToken.toLowerCase()}`)
        .maybeSingle()
      : extendedPreview

    if (error || !projectRow) {
      throw new HttpError(404, 'Invalid or expired project code / link')
    }

    const rowInvite = projectRow as {
      invite_code_enabled?: boolean | null
      invite_code_expires_at?: string | null
    }
    if (rowInvite.invite_code_enabled === false) {
      throw new HttpError(403, 'Invites are currently paused for this project.')
    }
    if (
      rowInvite.invite_code_expires_at &&
      new Date(rowInvite.invite_code_expires_at).getTime() <= Date.now()
    ) {
      throw new HttpError(410, 'This invite code has expired. Ask the producer to regenerate it.')
    }

    const [{ data: departmentRows }, { data: crewCountRows }, { data: ownerRow }] = await Promise.all([
      adminClient.from('project_departments').select('department').eq('project_id', projectRow.id).eq('enabled', true),
      adminClient.from('project_summary').select('active_crew_count').eq('project_id', projectRow.id),
      projectRow.owner_id
        ? adminClient.from('users').select('full_name').eq('id', projectRow.owner_id).maybeSingle()
        : Promise.resolve({ data: null }),
    ])

    const departments = (departmentRows ?? []).map(row => row.department)
    const activeCrew = Number(crewCountRows?.[0]?.active_crew_count ?? 0)
    const ownerName = (ownerRow as { full_name?: string | null } | null)?.full_name ?? 'Project Owner'

    res.json({
      project: {
        id: projectRow.id, // We expose ID so the frontend can check if they are already members
        name: projectRow.name,
        ownerName,
        location: projectRow.location ?? 'Location pending',
        status: dbProjectStatusToFrontend[projectRow.status] ?? 'pre-production',
        projectPhase: (projectRow as { project_phase?: string | null }).project_phase ?? 'planning',
        startDate: projectRow.start_date ?? '',
        endDate: projectRow.end_date ?? '',
        enabledDepartments: departments,
        activeCrew,
        progressPercent: 0, // spend ÷ budget: not for people who are not on the project
      }
    })
  }),
)

projectsRouter.post(
  '/join',
  inviteRateLimiter,
  authMiddleware,
  asyncHandler(async (req, res) => {
    const payload = joinProjectSchema.parse(req.body)
    const userId = req.authUser?.id

    if (!userId) {
      throw new HttpError(401, 'Authenticated user context is missing.')
    }

    const extendedJoin = await adminClient
      .from('projects')
      .select('id, invite_code_enabled, invite_code_expires_at')
      .eq('is_archived', false)
      .eq('invite_enabled', true)
      .or(`project_code.eq.${payload.codeOrToken.toUpperCase()},invite_token.eq.${payload.codeOrToken.toLowerCase()}`)
      .maybeSingle()

    const { data: projectRow, error } = (extendedJoin.error && isMissingSchemaObjectError(extendedJoin.error))
      ? await adminClient
        .from('projects')
        .select('id')
        .eq('is_archived', false)
        .eq('invite_enabled', true)
        .or(`project_code.eq.${payload.codeOrToken.toUpperCase()},invite_token.eq.${payload.codeOrToken.toLowerCase()}`)
        .maybeSingle()
      : extendedJoin

    if (error || !projectRow) {
      throw new HttpError(404, 'Invalid or expired project code / link')
    }

    const joinMeta = projectRow as {
      id: string
      invite_code_enabled?: boolean | null
      invite_code_expires_at?: string | null
    }
    if (joinMeta.invite_code_enabled === false) {
      throw new HttpError(403, 'Invites are currently paused for this project.')
    }
    if (
      joinMeta.invite_code_expires_at &&
      new Date(joinMeta.invite_code_expires_at).getTime() <= Date.now()
    ) {
      throw new HttpError(410, 'This invite code has expired. Ask the producer for a fresh code.')
    }

    const projectId = projectRow.id
    const access = await getProjectAccess(projectId, userId)

    // Check membership explicitly (though DB unique constraint also prevents it)
    if (access.isMember || access.isOwner) {
      const project = await getProjectPayload(projectId)
      return res.json({ project: visibleProject(project, access.projectRole) })
    }

    await assertProjectSlot(userId, req.authUser?.email, 'join')

    const dbRole = frontendRoleToDbRole[payload.roleRequested as FrontendProjectRole]
    const accessRole = frontendRoleToAccessRole[payload.roleRequested as FrontendProjectRole]

    const { error: insertError } = await adminClient
      .from('project_join_requests')
      .insert({
        user_id: userId,
        project_id: projectId,
        department: frontendRoleToDepartment[payload.roleRequested as FrontendProjectRole],
        role_requested: dbRole,
        access_role_requested: accessRole,
        status: 'pending',
      })

    if (insertError) {
      if (insertError.code === '23505') { // unique violation
        return res.json({ project: toPendingProject(await getProjectPayload(projectId)), joinStatus: 'pending' })
      }
      throw insertError ?? new Error('Failed to request to join project.')
    }

    res.json({ project: toPendingProject(await getProjectPayload(projectId)), joinStatus: 'pending' })
  }),
)

projectsRouter.get(
  '/:projectId/invite-info',
  authMiddleware,
  projectAccessMiddleware,
  asyncHandler(async (req, res) => {
    const projectId = req.params.projectId ?? ''
    const access = await getProjectAccess(projectId, req.authUser?.id ?? '')

    if (!access.isMember && !access.isOwner) {
      throw new HttpError(403, 'Access denied.')
    }

    const extendedInviteRead = await adminClient
      .from('projects')
      .select('id, name, invite_token, project_code, invite_enabled, invite_code_enabled, invite_code_expires_at, invite_code_rotated_at')
      .eq('id', projectId)
      .maybeSingle()

    const { data: projectRow, error } = (extendedInviteRead.error && isMissingSchemaObjectError(extendedInviteRead.error))
      ? await adminClient
        .from('projects')
        .select('id, name, invite_token, project_code, invite_enabled')
        .eq('id', projectId)
        .maybeSingle()
      : extendedInviteRead

    if (error || !projectRow) {
      throw new HttpError(404, 'Project not found.')
    }

    // Backfill if missing
    let { invite_token, project_code } = projectRow as { invite_token: string | null; project_code: string | null }

    if (!invite_token || !project_code) {
      let code = generateProjectCode()
      let attempts = 0
      let unique = false
      while (!unique && attempts < 5) {
        const { data: existing } = await adminClient.from('projects').select('id').eq('project_code', code).maybeSingle()
        if (!existing) unique = true
        else { code = generateProjectCode(); attempts++ }
      }

      const updates: Record<string, string> = {}
      if (!invite_token) updates.invite_token = crypto.randomUUID()
      if (!project_code) updates.project_code = code

      const { data: updated } = await adminClient
        .from('projects')
        .update(updates)
        .eq('id', projectId)
        .select('invite_token, project_code')
        .single()

      if (updated) {
        invite_token = (updated as { invite_token: string }).invite_token
        project_code = (updated as { project_code: string }).project_code
      }
    }

    const inviteMeta = projectRow as {
      invite_enabled: boolean
      invite_code_enabled?: boolean | null
      invite_code_expires_at?: string | null
      invite_code_rotated_at?: string | null
    }
    const baseUrl = process.env.FRONTEND_URL ?? 'https://app.prodsync.com'
    res.json({
      inviteToken: invite_token,
      projectCode: project_code,
      inviteEnabled: Boolean(inviteMeta.invite_enabled && inviteMeta.invite_code_enabled !== false),
      inviteExpiresAt: inviteMeta.invite_code_expires_at ?? null,
      inviteRotatedAt: inviteMeta.invite_code_rotated_at ?? null,
      inviteLink: `${baseUrl}/join/${invite_token}`,
    })
  }),
)

projectsRouter.post(
  '/:projectId/invite-code/regenerate',
  authMiddleware,
  projectAccessMiddleware,
  asyncHandler(async (req, res) => {
    const projectId = String(req.params.projectId ?? '')
    const isEpOrOwner =
      req.projectAccess?.isOwner ||
      req.projectAccess?.membershipRole === 'EP' ||
      req.projectAccess?.projectRole === 'executive_producer'
    if (!isEpOrOwner) {
      throw new HttpError(403, 'Only Project Owners and Executive Producers can regenerate invite codes.')
    }

    let nextCode = generateProjectCode()
    for (let attempts = 0; attempts < 5; attempts++) {
      const { data: existing } = await adminClient.from('projects').select('id').eq('project_code', nextCode).maybeSingle()
      if (!existing) break
      nextCode = generateProjectCode()
    }
    const nextToken = crypto.randomUUID()
    const now = new Date().toISOString()

    const extendedRegen = await adminClient
      .from('projects')
      .update({
        project_code: nextCode,
        invite_token: nextToken,
        invite_code_rotated_at: now,
      })
      .eq('id', projectId)
      .select('project_code, invite_token, invite_enabled, invite_code_enabled, invite_code_expires_at, invite_code_rotated_at')
      .single()

    const { data, error } = (extendedRegen.error && isMissingSchemaObjectError(extendedRegen.error))
      ? await adminClient
        .from('projects')
        .update({
          project_code: nextCode,
          invite_token: nextToken,
        })
        .eq('id', projectId)
        .select('project_code, invite_token, invite_enabled')
        .single()
      : extendedRegen

    if (error || !data) throw error ?? new HttpError(404, 'Project not found.')
    const row = data as {
      project_code: string
      invite_token: string
      invite_enabled: boolean
      invite_code_enabled?: boolean | null
      invite_code_expires_at?: string | null
      invite_code_rotated_at?: string | null
    }
    const baseUrl = process.env.FRONTEND_URL ?? 'https://app.prodsync.com'
    res.json({
      projectCode: row.project_code,
      inviteToken: row.invite_token,
      inviteEnabled: Boolean(row.invite_enabled && row.invite_code_enabled !== false),
      inviteExpiresAt: row.invite_code_expires_at ?? null,
      inviteRotatedAt: row.invite_code_rotated_at ?? now,
      inviteLink: `${baseUrl}/join/${row.invite_token}`,
    })
  }),
)

projectsRouter.patch(
  '/:projectId/invite-code/settings',
  authMiddleware,
  projectAccessMiddleware,
  asyncHandler(async (req, res) => {
    const projectId = String(req.params.projectId ?? '')
    const isEpOrOwner =
      req.projectAccess?.isOwner ||
      req.projectAccess?.membershipRole === 'EP' ||
      req.projectAccess?.projectRole === 'executive_producer'
    if (!isEpOrOwner) {
      throw new HttpError(403, 'Only Project Owners and Executive Producers can configure invite settings.')
    }

    const bodySchema = z.object({
      inviteEnabled: z.boolean().optional(),
      expiresAt: z.string().nullable().optional(),
    })
    const payload = bodySchema.parse(req.body)

    const updates: Record<string, unknown> = {}
    if (typeof payload.inviteEnabled === 'boolean') {
      updates.invite_enabled = payload.inviteEnabled
      updates.invite_code_enabled = payload.inviteEnabled
    }
    if (payload.expiresAt !== undefined) {
      updates.invite_code_expires_at = payload.expiresAt ? new Date(payload.expiresAt).toISOString() : null
    }

    const extendedInviteSettings = await adminClient
      .from('projects')
      .update(updates)
      .eq('id', projectId)
      .select('project_code, invite_token, invite_enabled, invite_code_enabled, invite_code_expires_at, invite_code_rotated_at')
      .single()

    const { data, error } = (extendedInviteSettings.error && isMissingSchemaObjectError(extendedInviteSettings.error))
      ? await adminClient
        .from('projects')
        .update(typeof payload.inviteEnabled === 'boolean' ? { invite_enabled: payload.inviteEnabled } : {})
        .eq('id', projectId)
        .select('project_code, invite_token, invite_enabled')
        .single()
      : extendedInviteSettings

    if (error || !data) throw error ?? new HttpError(404, 'Project not found.')
    const row = data as {
      project_code: string
      invite_token: string
      invite_enabled: boolean
      invite_code_enabled?: boolean | null
      invite_code_expires_at?: string | null
      invite_code_rotated_at?: string | null
    }
    const baseUrl = process.env.FRONTEND_URL ?? 'https://app.prodsync.com'
    res.json({
      projectCode: row.project_code,
      inviteToken: row.invite_token,
      inviteEnabled: Boolean(row.invite_enabled && row.invite_code_enabled !== false),
      inviteExpiresAt: row.invite_code_expires_at ?? null,
      inviteRotatedAt: row.invite_code_rotated_at ?? null,
      inviteLink: `${baseUrl}/join/${row.invite_token}`,
    })
  }),
)

projectsRouter.get(
  '/join-requests',
  authMiddleware,
  asyncHandler(async (req, res) => {
    const userId = req.authUser?.id ?? ''
    console.log('[projects][joinRequests][list] route hit', { userId })
    const requests = await listRelevantJoinRequests(userId)
    console.log('[projects][joinRequests][list] db result', { userId, count: requests.length })
    res.json({ requests })
  }),
)

projectsRouter.get(
  '/:projectId/search',
  authMiddleware,
  projectAccessMiddleware,
  asyncHandler(async (req, res) => {
    const projectId = String(req.params.projectId ?? '')
    const query = String(req.query.q ?? '').trim()

    if (query.length < 2) {
      res.json({ results: [] })
      return
    }

    const escapedQuery = query.replace(/[^a-zA-Z0-9\s-]/g, '').trim()
    if (escapedQuery.length < 2) {
      res.json({ results: [] })
      return
    }
    const pattern = `%${escapedQuery}%`
    const [project, locationsResult, approvalsResult, activityResult] = await Promise.all([
      getProjectPayload(projectId),
      adminClient
        .from('locations')
        .select('id, name, address')
        .eq('project_id', projectId)
        .or(`name.ilike.${pattern},address.ilike.${pattern}`)
        .limit(8),
      adminClient
        .from('approvals')
        .select('id, request_title, request_description, source_module, department')
        .eq('project_id', projectId)
        .or(`request_title.ilike.${pattern},request_description.ilike.${pattern}`)
        .limit(8),
      adminClient
        .from('activity_logs')
        .select('id, entity, entity_label, action')
        .eq('project_id', projectId)
        .or(`entity_label.ilike.${pattern},action.ilike.${pattern}`)
        .order('created_at', { ascending: false })
        .limit(8),
    ])

    if (locationsResult.error) throw locationsResult.error
    if (approvalsResult.error) throw approvalsResult.error
    if (activityResult.error) throw activityResult.error

    const results = [
      ...(project && project.name.toLowerCase().includes(query.toLowerCase()) ? [{
        id: project.id,
        title: project.name,
        subtitle: project.location,
        module: 'Project Workspace',
        path: '/projects',
        phase: project.projectPhase,
        entityType: 'project',
      }] : []),
      ...((hasModule(req, 'locations') ? locationsResult.data ?? [] : []) as Array<{ id: string; name: string | null; address: string | null }>).map(row => ({
        id: row.id,
        title: row.name ?? 'Location',
        subtitle: row.address ?? 'Locations workspace',
        module: 'Locations',
        path: `/locations?locationId=${row.id}`,
        phase: 'pre_production',
        entityType: 'location',
      })),
      ...((hasModule(req, 'approvals') ? approvalsResult.data ?? [] : []) as Array<{ id: string; request_title: string | null; request_description: string | null; source_module: string | null; department: string | null }>).map(row => ({
        id: row.id,
        title: row.request_title ?? 'Approval',
        subtitle: row.request_description ?? row.department ?? 'Approvals',
        module: 'Approvals',
        path: '/approvals',
        phase: row.source_module === 'locations' ? 'pre_production' : 'production',
        entityType: 'approval',
      })),
      ...((hasModule(req, 'dashboard') ? activityResult.data ?? [] : []) as Array<{ id: string; entity: string | null; entity_label: string | null; action: string | null }>).map(row => ({
        id: row.id,
        title: row.entity_label ?? row.action ?? 'Activity',
        subtitle: row.entity ?? 'Recent project activity',
        module: 'Project Activity',
        path: row.entity?.startsWith('location') ? '/locations' : row.entity?.startsWith('approval') ? '/approvals' : '/projects',
        phase: row.entity?.startsWith('location') ? 'pre_production' : row.entity?.startsWith('approval') ? 'production' : project?.projectPhase ?? 'planning',
        entityType: 'activity',
      })),
    ].slice(0, 20)

    res.json({ results })
  }),
)

projectsRouter.get(
  '/:projectId/phase-history',
  authMiddleware,
  projectAccessMiddleware,
  asyncHandler(async (req, res) => {
    const projectId = String(req.params.projectId ?? '')
    const history = await listProjectPhaseHistory(projectId)
    res.json({ history })
  }),
)

projectsRouter.patch(
  '/:projectId/phase',
  authMiddleware,
  projectAccessMiddleware,
  asyncHandler(async (req, res) => {
    const projectId = String(req.params.projectId ?? '')
    const userId = req.authUser?.id

    if (!userId) {
      throw new HttpError(401, 'Authenticated user context is missing.')
    }

    const access = await getProjectAccess(projectId, userId)
    if (!canManageProjectWorkflow({
      membershipRole: access.membershipRole,
      projectRole: access.projectRole,
      isOwner: access.isOwner,
    })) {
      throw new HttpError(403, 'You do not have permission to change the project phase.')
    }

    const payload = updateProjectPhaseSchema.parse(req.body)
    const currentProject = await getProjectPayload(projectId)
    if (!currentProject) {
      throw new HttpError(404, 'Project not found.')
    }

    if (currentProject.projectPhase !== payload.projectPhase) {
      const { error: projectError } = await adminClient
        .from('projects')
        .update({ project_phase: payload.projectPhase })
        .eq('id', projectId)

      if (projectError) throw projectError

      await recordProjectPhaseChange({
        projectId,
        previousPhase: currentProject.projectPhase,
        nextPhase: payload.projectPhase,
        changedBy: userId,
        changedByName: req.authUser?.fullName ?? req.authUser?.email ?? null,
        notes: payload.reason,
        source: 'manual',
      })
    }

    const [projectBase, progress, history] = await Promise.all([
      getProjectPayload(projectId),
      getProjectProgressSnapshot(projectId),
      listProjectPhaseHistory(projectId),
    ])
    const project = projectBase
      ? {
        ...projectBase,
        progressPercent: progress.progress,
        spentAmount: progress.spent,
        isOverBudget: progress.isOverBudget,
        budgetUSD: progress.budget,
      }
      : null

    emitProjectEvent('project_updated', {
      projectId,
      data: { type: 'project_phase_changed', projectPhase: payload.projectPhase },
    })

    res.json({ project: visibleProject(project, access.projectRole), history })
  }),
)

projectsRouter.get(
  '/:projectId',
  authMiddleware,
  projectAccessMiddleware,
  asyncHandler(async (req, res) => {
    const projectId = String(req.params.projectId ?? '')
    const project = await getProjectPayload(projectId)

    if (!project) {
      throw new HttpError(404, 'Project not found.')
    }

    const progress = await getProjectProgressSnapshot(projectId)
    const full = {
      ...project,
      progressPercent: progress.progress,
      spentAmount: progress.spent,
      isOverBudget: progress.isOverBudget,
      budgetUSD: progress.budget,
    }
    res.json({ project: roleSeesBudget(req.projectAccess?.projectRole) ? full : withoutBudget(full) })
  }),
)

projectsRouter.get(
  '/:projectId/progress',
  authMiddleware,
  projectAccessMiddleware,
  asyncHandler(async (req, res) => {
    const projectId = String(req.params.projectId ?? '')
    const progress = await getProjectProgressSnapshot(projectId)

    if (!roleSeesBudget(req.projectAccess?.projectRole)) {
      return res.json({ progress: 0, spent: 0, budget: 0, isOverBudget: false, overBudgetAmount: 0, budgetHidden: true })
    }

    res.json({
      progress: progress.progress,
      spent: progress.spent,
      budget: progress.budget,
      isOverBudget: progress.isOverBudget,
      overBudgetAmount: progress.overBudgetAmount,
    })
  }),
)

projectsRouter.get(
  '/:projectId/budget-allocation',
  authMiddleware,
  projectAccessMiddleware,
  requireBudgetAccess,
  asyncHandler(async (req, res) => {
    const projectId = String(req.params.projectId ?? '')
    const allocations = await listBudgetAllocations(projectId)
    res.json({ allocations })
  }),
)

projectsRouter.post(
  '/:projectId/budget-allocation',
  authMiddleware,
  projectAccessMiddleware,
  requireBudgetAccess,
  asyncHandler(async (req, res) => {
    const projectId = String(req.params.projectId ?? '')
    const userId = req.authUser?.id

    if (!userId) {
      throw new HttpError(401, 'Authenticated user context is missing.')
    }

    const access = await getProjectAccess(projectId, userId)
    const canEditProject = canManageProjectWorkflow({
      membershipRole: access.membershipRole,
      projectRole: access.projectRole,
      isOwner: access.isOwner,
    })
    if (!canEditProject) {
      throw new HttpError(403, 'Only an Executive Producer can edit budget allocations.')
    }

    const payload = budgetAllocationPayloadSchema.parse(req.body)
    const previousAllocations = await listBudgetAllocations(projectId)
    const previousMap = new Map(previousAllocations.map(item => [item.department, item]))
    const result = await saveBudgetAllocations(projectId, payload.allocations)

    await Promise.all(
      result.allocations
        .filter(item => {
          const prev = previousMap.get(item.department)
          return !prev || Math.abs(prev.allocatedAmount - item.allocatedAmount) > 0.01
        })
        .map(item => {
          const prevAmount = previousMap.get(item.department)?.allocatedAmount ?? 0
          return recordBudgetHistory({
            projectId,
            eventType: 'dept_allocation_updated',
            department: item.department,
            previousAmount: prevAmount,
            newAmount: item.allocatedAmount,
            reason: payload.reason ?? null,
            changedBy: userId,
            changedByName: req.authUser?.fullName ?? req.authUser?.email ?? null,
            changedByRole: access.projectRole,
          })
        }),
    )

    emitProjectEvent('project_updated', {
      projectId,
      data: {
        type: 'budget_allocation_updated',
      },
    })

    res.json(result)
  }),
)

projectsRouter.get(
  '/:projectId/budget-history',
  authMiddleware,
  projectAccessMiddleware,
  requireBudgetAccess,
  asyncHandler(async (req, res) => {
    const projectId = String(req.params.projectId ?? '')
    const page = Number(req.query.page ?? 1) || 1
    const pageSize = Number(req.query.pageSize ?? 5) || 5
    const eventType = typeof req.query.eventType === 'string' ? req.query.eventType : undefined
    const department = typeof req.query.department === 'string' ? req.query.department : undefined

    const history = await listBudgetHistory({
      projectId,
      page,
      pageSize,
      eventType,
      department,
    })

    res.json(history)
  }),
)


type PlanningSectionRow = {
  section_type: z.infer<typeof planningSectionSchema>
  payload: Record<string, unknown> | null
  is_completed: boolean | null
  is_skipped: boolean | null
  updated_at: string | null
}

const PLANNING_SECTIONS: z.infer<typeof planningSectionSchema>[] = [
  'project_information',
  'crew_planning',
  'cast_planning',
  'expense_planning',
  'budget_review',
]

function isPlanningComplete(summary: ReturnType<typeof buildPlanningSummary>) {
  return summary.completedCount === summary.totalCount && summary.skippedCount === 0
}

function buildPlanningSummary(rows: PlanningSectionRow[]) {
  const bySection = new Map(rows.map(row => [row.section_type, row]))
  const sections = PLANNING_SECTIONS.map(sectionType => {
    const row = bySection.get(sectionType)
    return {
      sectionType,
      payload: row?.payload ?? {},
      isCompleted: Boolean(row?.is_completed),
      isSkipped: Boolean(row?.is_skipped),
      updatedAt: row?.updated_at ?? null,
    }
  })
  const doneCount = sections.filter(section => section.isCompleted || section.isSkipped).length
  return {
    sections,
    progressPercent: Math.round((doneCount / PLANNING_SECTIONS.length) * 100),
    completedCount: sections.filter(section => section.isCompleted).length,
    skippedCount: sections.filter(section => section.isSkipped).length,
    totalCount: PLANNING_SECTIONS.length,
  }
}

async function getPlanningSummary(projectId: string) {
  const { data, error } = await adminClient
    .from('project_planning_sections')
    .select('section_type, payload, is_completed, is_skipped, updated_at')
    .eq('project_id', projectId)

  if (error) {
    if (error.code === '42P01') {
      return buildPlanningSummary([])
    }
    throw error
  }

  return buildPlanningSummary((data ?? []) as PlanningSectionRow[])
}

async function ensurePlanningTemplates(projectId: string, userId?: string | null) {
  const { data: rows, error } = await adminClient
    .from('project_planning_sections')
    .select('section_type, payload')
    .eq('project_id', projectId)
    .in('section_type', ['project_information', 'crew_planning', 'expense_planning'])

  if (error) {
    throw error
  }

  const projectInformationRow = (rows ?? []).find(row => row.section_type === 'project_information')
  const crewPlanningRow = (rows ?? []).find(row => row.section_type === 'crew_planning')
  const expensePlanningRow = (rows ?? []).find(row => row.section_type === 'expense_planning')
  const planningInitialized = Boolean(projectInformationRow?.payload && typeof projectInformationRow.payload === 'object' && !Array.isArray(projectInformationRow.payload) && (projectInformationRow.payload as Record<string, unknown>).planningInitialized)
  const seedVersion = Number(
    projectInformationRow?.payload && typeof projectInformationRow.payload === 'object' && !Array.isArray(projectInformationRow.payload)
      ? (projectInformationRow.payload as Record<string, unknown>).planningTemplateSeedVersion
      : 0,
  ) || 0

  if (!planningInitialized) {
    return getPlanningSummary(projectId)
  }

  const templateRows: Array<Record<string, unknown>> = []

  if (!expensePlanningRow) {
    templateRows.push({
      project_id: projectId,
      section_type: 'expense_planning',
      payload: buildDefaultExpenseTemplatePayload(),
      is_completed: false,
      is_skipped: false,
      updated_by: userId ?? null,
    })
  }

  if (!crewPlanningRow && seedVersion >= PLANNING_TEMPLATE_SEED_VERSION) {
    templateRows.push({
      project_id: projectId,
      section_type: 'crew_planning',
      payload: buildDefaultCrewTemplatePayload(),
      is_completed: false,
      is_skipped: false,
      updated_by: userId ?? null,
    })
  }

  if (templateRows.length > 0) {
    const { error: templateSeedError } = await adminClient
      .from('project_planning_sections')
      .upsert(templateRows, { onConflict: 'project_id,section_type' })

    if (templateSeedError) {
      throw templateSeedError
    }
  }

  return getPlanningSummary(projectId)
}

projectsRouter.get(
  '/:projectId/planning',
  authMiddleware,
  projectAccessMiddleware,
  requireBudgetAccess,
  asyncHandler(async (req, res) => {
    const projectId = String(req.params.projectId ?? '')
    const [project, planning] = await Promise.all([
      getProjectPayload(projectId),
      getPlanningSummary(projectId),
    ])

    if (!project) {
      throw new HttpError(404, 'Project not found.')
    }

    const seededPlanning = await ensurePlanningTemplates(projectId, req.authUser?.id ?? null)

    res.json({ planning: { ...seededPlanning, project } })
  }),
)

projectsRouter.put(
  '/:projectId/planning',
  authMiddleware,
  projectAccessMiddleware,
  requireBudgetAccess,
  asyncHandler(async (req, res) => {
    const projectId = String(req.params.projectId ?? '')
    const userId = req.authUser?.id

    if (!userId) {
      throw new HttpError(401, 'Authenticated user context is missing.')
    }

    const access = await getProjectAccess(projectId, userId)
    const canEditProject = canManageProjectWorkflow({
      membershipRole: access.membershipRole,
      projectRole: access.projectRole,
      isOwner: access.isOwner,
    })
    if (!canEditProject) {
      throw new HttpError(403, 'You do not have permission to edit project planning.')
    }

    const payload = planningSectionPayloadSchema.parse(req.body)
    const { error } = await adminClient
      .from('project_planning_sections')
      .upsert({
        project_id: projectId,
        section_type: payload.sectionType,
        payload: payload.payload,
        is_completed: payload.isCompleted,
        is_skipped: payload.isSkipped,
        updated_by: userId,
      }, { onConflict: 'project_id,section_type' })

    if (error) {
      throw error
    }

    if (payload.sectionType === 'project_information') {
      const info = payload.payload as Record<string, unknown>
      const phase = projectPhaseSchema.safeParse(info.projectPhase).success ? String(info.projectPhase) : undefined
      const updates: Record<string, unknown> = {
        name: typeof info.name === 'string' && info.name.trim() ? info.name.trim() : undefined,
        location: typeof info.location === 'string' ? info.location.trim() || null : undefined,
        budget: Number(info.budgetUSD ?? 0) || 0,
        currency_code: typeof info.currency === 'string' ? info.currency : undefined,
        start_date: typeof info.startDate === 'string' && info.startDate ? info.startDate : null,
        end_date: typeof info.endDate === 'string' && info.endDate ? info.endDate : null,
        project_phase: phase,
        production_format: productionFormatSchema.safeParse(info.productionFormat).data,
        project_type: typeof info.projectType === 'string' ? info.projectType.trim() || null : undefined,
        production_house: typeof info.productionHouse === 'string' ? info.productionHouse.trim() || null : undefined,
        client_name: typeof info.client === 'string' ? info.client.trim() || null : undefined,
        director_name: typeof info.director === 'string' ? info.director.trim() || null : undefined,
        language: typeof info.language === 'string' ? info.language.trim() || null : undefined,
        description: typeof info.description === 'string' ? info.description.trim() || null : undefined,
      }
      Object.keys(updates).forEach(key => updates[key] === undefined && delete updates[key])
      if (Object.keys(updates).length > 0) {
        const { error: projectError } = await adminClient.from('projects').update(updates).eq('id', projectId)
        if (projectError) throw projectError
      }

      if (Boolean(info.planningInitialized)) {
        await ensurePlanningTemplates(projectId, userId)
      }
    }

    const planning = await getPlanningSummary(projectId)
    let project = await getProjectPayload(projectId)
    let projectEventPayload: Record<string, unknown> = { type: 'project_planning_updated' }

    if (project && project.projectPhase === 'planning' && isPlanningComplete(planning)) {
      const { error: phaseUpdateError } = await adminClient
        .from('projects')
        .update({ project_phase: 'pre_production' })
        .eq('id', projectId)

      if (phaseUpdateError) {
        throw phaseUpdateError
      }

      await recordProjectPhaseChange({
        projectId,
        previousPhase: 'planning',
        nextPhase: 'pre_production',
        changedBy: userId,
        changedByName: req.authUser?.fullName ?? req.authUser?.email ?? null,
        notes: 'Project planning completed and moved to pre-production automatically.',
        source: 'project_planning_complete',
      })

      project = await getProjectPayload(projectId)
      projectEventPayload = { type: 'project_phase_auto_advanced', projectPhase: 'pre_production' }
    }

    await invalidateProjectScenesCache(projectId)
    emitProjectEvent('project_updated', { projectId, data: projectEventPayload })
    res.json({ planning: { ...planning, project } })
  }),
)

projectsRouter.delete(
  '/:projectId',
  authMiddleware,
  projectAccessMiddleware,
  asyncHandler(async (req, res) => {
    const projectId = String(req.params.projectId ?? '')
    const userId = req.authUser?.id

    if (!userId) {
      throw new HttpError(401, 'Authenticated user context is missing.')
    }

    const access = await getProjectAccess(projectId, userId)
    const canDeleteProject = canManageProjectWorkflow({
      membershipRole: access.membershipRole,
      projectRole: access.projectRole,
      isOwner: access.isOwner,
    })

    if (!canDeleteProject) {
      throw new HttpError(403, 'You do not have permission to delete this project.')
    }

    const currentProject = await getProjectPayload(projectId)
    if (!currentProject) {
      throw new HttpError(404, 'Project not found.')
    }

    const { error } = await adminClient
      .from('projects')
      .update({
        is_archived: true,
        invite_enabled: false,
      })
      .eq('id', projectId)

    if (error) {
      throw error
    }

    await recordProjectPhaseChange({
      projectId,
      previousPhase: currentProject.projectPhase,
      nextPhase: currentProject.projectPhase,
      changedBy: userId,
      changedByName: req.authUser?.fullName ?? req.authUser?.email ?? null,
      notes: 'Project archived.',
      source: 'project_delete',
    })

    emitProjectEvent('project_updated', {
      projectId,
      data: { type: 'project_archived' },
    })

    res.json({ ok: true })
  }),
)
projectsRouter.post(
  '/',
  authMiddleware,
  asyncHandler(async (req, res) => {
    console.log('[projects][create] route hit', { userId: req.authUser?.id ?? null, body: req.body })
    const payload = createProjectSchema.parse(req.body)
    const ownerId = req.authUser?.id

    if (!ownerId) {
      throw new HttpError(401, 'Authenticated user context is missing.')
    }

    // The New Project button is locked at the limit too; this is the check that counts.
    // ponytail: two requests sent at the same instant could both pass; a database trigger would close that.
    await assertProjectSlot(ownerId, req.authUser?.email, 'create')

    let projectCode = generateProjectCode()
    let isUnique = false
    let attempts = 0
    while (!isUnique && attempts < 5) {
      const { data } = await adminClient.from('projects').select('id').eq('project_code', projectCode).maybeSingle()
      if (!data) {
        isUnique = true
      } else {
        projectCode = generateProjectCode()
        attempts++
      }
    }

    if (!isUnique) {
      throw new HttpError(500, 'Could not generate a unique project code.')
    }

    const projectInsertBase = {
      owner_id: ownerId,
      name: payload.name,
      slug: buildProjectSlug(payload.name, projectCode),
      location: payload.location?.trim() || null,
      status: frontendProjectStatusToDb[payload.status],
      project_phase: payload.projectPhase,
      project_type: payload.projectType?.trim() || null,
      production_house: payload.productionHouse?.trim() || null,
      client_name: payload.client?.trim() || null,
      director_name: payload.director?.trim() || null,
      language: payload.language?.trim() || null,
      description: payload.description?.trim() || null,
      budget: payload.budgetUSD,
      currency_code: payload.currency,
      progress_percent: 0,
      start_date: payload.startDate || null,
      end_date: payload.endDate || null,
      invite_token: crypto.randomUUID(),
      project_code: projectCode,
    }

    let insertResult = await adminClient
      .from('projects')
      .insert({ ...projectInsertBase, production_format: payload.productionFormat })
      .select('id')
      .single()

    if (insertResult.error && isMissingSchemaObjectError(insertResult.error)) {
      insertResult = await adminClient
        .from('projects')
        .insert(projectInsertBase)
        .select('id')
        .single()
    }

    const { data: insertedProject, error: insertError } = insertResult

    if (insertError || !insertedProject) {
      console.error('[projects][create] db insert error', insertError)
      throw insertError ?? new Error('Project insert did not return a record.')
    }

    const projectId = String((insertedProject as { id: string }).id)
    const enabledDepartments = new Set(['production', ...payload.enabledDepartments])
    const departmentUpserts = Array.from(enabledDepartments).map(department => ({
      project_id: projectId,
      department,
      enabled: true,
    }))
    const departmentDisables = ['camera', 'art', 'transport', 'production', 'wardrobe', 'post', 'actors']
      .filter(department => !enabledDepartments.has(department as z.infer<typeof departmentSchema>))
      .map(department => ({
        project_id: projectId,
        department,
        enabled: false,
      }))

    const [{ error: settingsError }, { error: departmentUpsertError }] = await Promise.all([
      adminClient
        .from('project_settings')
        .upsert({
          project_id: projectId,
          base_location: payload.location?.trim() || null,
          ot_rules_label: payload.otRulesLabel?.trim() || 'Standard OT with producer approval',
        }),
      adminClient
        .from('project_departments')
        .upsert([...departmentUpserts, ...departmentDisables], { onConflict: 'project_id,department' }),
    ])

    if (settingsError) {
      console.error('[projects][create] project_settings upsert error', settingsError)
      throw settingsError
    }
    if (departmentUpsertError) {
      console.error('[projects][create] project_departments upsert error', departmentUpsertError)
      throw departmentUpsertError
    }

    await recordProjectPhaseChange({
      projectId,
      previousPhase: null,
      nextPhase: payload.projectPhase,
      changedBy: ownerId,
      changedByName: req.authUser?.fullName ?? req.authUser?.email ?? null,
      source: 'project_create',
    })

    const createdProject = await getProjectPayload(projectId)

    console.log('[projects][create] db result', { projectId, ownerId })
    res.status(201).json({ project: createdProject, projectId })
  }),
)

projectsRouter.put(
  '/:projectId',
  authMiddleware,
  projectAccessMiddleware,
  asyncHandler(async (req, res) => {
    const payload = updateProjectSchema.parse(req.body)
    const projectId = String(req.params.projectId ?? '')
    const userId = req.authUser?.id

    if (!userId) {
      throw new HttpError(401, 'Authenticated user context is missing.')
    }

    const access = await getProjectAccess(projectId, userId)
    const canEditProject = canManageProjectWorkflow({
      membershipRole: access.membershipRole,
      projectRole: access.projectRole,
      isOwner: access.isOwner,
    })
    if (!canEditProject) {
      throw new HttpError(403, 'You do not have permission to edit project settings.')
    }

    const currentProject = await getProjectPayload(projectId)
    const enabledDepartments = new Set(['production', ...payload.enabledDepartments])
    const departmentRows = ['camera', 'art', 'transport', 'production', 'wardrobe', 'post', 'actors'].map(department => ({
      project_id: projectId,
      department,
      enabled: enabledDepartments.has(department as z.infer<typeof departmentSchema>),
    }))

    const projectUpdateBase = {
      name: payload.name,
      location: payload.location?.trim() || null,
      status: frontendProjectStatusToDb[payload.status],
      project_phase: payload.projectPhase,
      project_type: payload.projectType?.trim() || null,
      production_house: payload.productionHouse?.trim() || null,
      client_name: payload.client?.trim() || null,
      director_name: payload.director?.trim() || null,
      language: payload.language?.trim() || null,
      description: payload.description?.trim() || null,
      // A role that cannot see the budget sends 0 for it: never let that overwrite the real figure.
      ...(roleSeesBudget(access.projectRole) ? { budget: payload.budgetUSD } : {}),
      currency_code: payload.currency,
      start_date: payload.startDate || null,
      end_date: payload.endDate || null,
    }

    const projectUpdateExtended = {
      ...projectUpdateBase,
      ...(payload.productionFormat ? { production_format: payload.productionFormat } : {}),
      ...(payload.autoApproveThreshold !== undefined && roleSeesBudget(access.projectRole)
        ? { auto_approve_threshold: roundMoney(payload.autoApproveThreshold) }
        : {}),
      ...(payload.approvalSlaHours !== undefined ? { approval_sla_hours: payload.approvalSlaHours } : {}),
    }

    const updateProjectWithGuardrails = async () => {
      const attempt = await adminClient
        .from('projects')
        .update(projectUpdateExtended)
        .eq('id', projectId)
      if (!attempt.error || !isMissingSchemaObjectError(attempt.error)) {
        return attempt
      }
      return adminClient.from('projects').update(projectUpdateBase).eq('id', projectId)
    }

    const [{ error: projectError }, { error: settingsError }, { error: departmentError }] = await Promise.all([
      updateProjectWithGuardrails(),
      adminClient
        .from('project_settings')
        .upsert({
          project_id: projectId,
          base_location: payload.location?.trim() || null,
          ot_rules_label: payload.otRulesLabel?.trim() || 'Standard OT with producer approval',
        }),
      adminClient
        .from('project_departments')
        .upsert(departmentRows, { onConflict: 'project_id,department' }),
    ])

    if (projectError) {
      throw projectError
    }
    if (settingsError) {
      throw settingsError
    }
    if (departmentError) {
      throw departmentError
    }

    if (currentProject && payload.projectPhase && currentProject.projectPhase !== payload.projectPhase) {
      await recordProjectPhaseChange({
        projectId,
        previousPhase: currentProject.projectPhase,
        nextPhase: payload.projectPhase,
        changedBy: userId,
        changedByName: req.authUser?.fullName ?? req.authUser?.email ?? null,
        source: 'settings',
      })
    }

    if (currentProject && roleSeesBudget(access.projectRole)) {
      const previousBudget = Number(currentProject.budgetUSD ?? 0)
      const nextBudget = Number(payload.budgetUSD ?? 0)
      if (Math.abs(previousBudget - nextBudget) > 0.01) {
        await recordBudgetHistory({
          projectId,
          eventType: 'total_budget_updated',
          previousAmount: previousBudget,
          newAmount: nextBudget,
          currency: payload.currency,
          reason: payload.budgetReason ?? payload.reason ?? null,
          changedBy: userId,
          changedByName: req.authUser?.fullName ?? req.authUser?.email ?? null,
          changedByRole: access.projectRole,
        })
      }
    }

    const [projectBase, progress] = await Promise.all([
      getProjectPayload(projectId),
      getProjectProgressSnapshot(projectId),
    ])
    const project = projectBase
      ? {
        ...projectBase,
        progressPercent: progress.progress,
        spentAmount: progress.spent,
        isOverBudget: progress.isOverBudget,
        budgetUSD: progress.budget,
      }
      : null

    emitProjectEvent('project_updated', {
      projectId,
      // No amounts: every member receives this, and the app only uses it as a cue to refetch.
      data: { type: 'project_progress_updated' },
    })

    res.json({ project: visibleProject(project, access.projectRole) })
  }),
)

projectsRouter.post(
  '/:projectId/join-requests',
  authMiddleware,
  asyncHandler(async (req, res) => {
    const payload = createJoinRequestSchema.parse(req.body)
    const userId = req.authUser?.id
    const projectId = String(req.params.projectId ?? '')

    console.log('[projects][joinRequests][create] route hit', { userId, projectId, body: req.body })

    if (!userId) {
      throw new HttpError(401, 'Authenticated user context is missing.')
    }

    const access = await getProjectAccess(projectId, userId)
    if (access.isMember || access.isOwner) {
      throw new HttpError(409, 'You already have access to this project.')
    }

    await assertProjectSlot(userId, req.authUser?.email, 'join')

    const dbRole = frontendRoleToDbRole[payload.roleRequested as FrontendProjectRole]
    const accessRole = frontendRoleToAccessRole[payload.roleRequested as FrontendProjectRole]
    const department = frontendRoleToDepartment[payload.roleRequested as FrontendProjectRole]

    const { data, error } = await adminClient
      .from('project_join_requests')
      .insert({
        user_id: userId,
        project_id: projectId,
        department,
        role_requested: dbRole,
        access_role_requested: accessRole,
        status: 'pending',
        message: payload.message?.trim() || null,
      })
      .select('id, user_id, project_id, role_requested, status, message, created_at')
      .single()

    if (error || !data) {
      console.error('[projects][joinRequests][create] db insert error', error)
      throw error ?? new Error('Join request insert did not return a record.')
    }

    const [request] = await listRelevantJoinRequests(userId)
      .then(requests => requests.filter(item => item.id === String((data as { id: string }).id)))

    console.log('[projects][joinRequests][create] db result', { requestId: (data as { id: string }).id, userId, projectId })
    res.status(201).json({ request })
  }),
)

projectsRouter.patch(
  '/join-requests/:requestId',
  authMiddleware,
  asyncHandler(async (req, res) => {
    const payload = reviewJoinRequestSchema.parse(req.body)
    const reviewerId = req.authUser?.id
    const requestId = String(req.params.requestId ?? '')

    console.log('[projects][joinRequests][review] route hit', { reviewerId, requestId, body: req.body })

    if (!reviewerId) {
      throw new HttpError(401, 'Authenticated user context is missing.')
    }

    const { data: joinRequest, error: joinRequestError } = await adminClient
      .from('project_join_requests')
      .select('id, project_id, user_id, status')
      .eq('id', requestId)
      .single()

    if (joinRequestError || !joinRequest) {
      throw joinRequestError ?? new HttpError(404, 'Join request not found.')
    }

    const access = await getProjectAccess(String((joinRequest as { project_id: string }).project_id), reviewerId)
    const isManager = access.isOwner || access.membershipRole === 'EP' || access.membershipRole === 'LINE_PRODUCER'
    if (!isManager) {
      throw new HttpError(403, 'You do not have permission to review this join request.')
    }

    // Approving adds them to the project, so it must fit the requester's plan, not the reviewer's.
    if (payload.status === 'approved' && (joinRequest as { status: string }).status !== 'approved') {
      const requesterId = String((joinRequest as { user_id: string }).user_id)
      const { data: requester } = await adminClient.from('users').select('email').eq('id', requesterId).maybeSingle()
      await assertProjectSlot(requesterId, (requester as { email?: string | null } | null)?.email, 'approve')

      // An outside company must not become crew because of a request made before it was invited to Post Production.
      if ((await getProjectAccess(String((joinRequest as { project_id: string }).project_id), requesterId)).post?.external) {
        throw new HttpError(409, 'This person is on the project as an outside company. End that access on the Post Production page first.')
      }
    }

    const roleUpdates: Record<string, string> = {}
    if (payload.roleRequested) {
      const requested = payload.roleRequested as FrontendProjectRole
      roleUpdates.role_requested = frontendRoleToDbRole[requested]
      roleUpdates.access_role_requested = frontendRoleToAccessRole[requested]
      roleUpdates.department = frontendRoleToDepartment[requested]
    }

    const { data: updatedJoinRequest, error: updateError } = await adminClient
      .from('project_join_requests')
      .update({
        ...roleUpdates,
        status: payload.status,
        review_note: payload.reviewNote?.trim() || null,
        reviewed_by: reviewerId,
      })
      .eq('id', requestId)
      .select('id')
      .single()

    if (updateError || !updatedJoinRequest) {
      console.error('[projects][joinRequests][review] db update error', updateError)
      throw updateError ?? new Error('Join request update did not return a record.')
    }

    const requests = await listRelevantJoinRequests(reviewerId)
    const request = requests.find(item => item.id === requestId) ?? null

    console.log('[projects][joinRequests][review] db result', { requestId, reviewerId, status: payload.status })
    res.json({ request })
  }),
)

projectsRouter.delete(
  '/join-requests/:requestId',
  authMiddleware,
  asyncHandler(async (req, res) => {
    const userId = req.authUser?.id
    const requestId = String(req.params.requestId ?? '')

    if (!userId) {
      throw new HttpError(401, 'Authenticated user context is missing.')
    }

    const { data: existing, error: fetchError } = await adminClient
      .from('project_join_requests')
      .select('id, user_id, status')
      .eq('id', requestId)
      .maybeSingle()

    if (fetchError) throw fetchError
    if (!existing) throw new HttpError(404, 'Join request not found.')
    if (String((existing as { user_id: string }).user_id) !== userId) {
      throw new HttpError(403, 'You can only withdraw your own join requests.')
    }
    if ((existing as { status: string }).status !== 'pending') {
      throw new HttpError(409, 'Only pending join requests can be withdrawn.')
    }

    const { error: deleteError } = await adminClient
      .from('project_join_requests')
      .delete()
      .eq('id', requestId)
      .eq('user_id', userId)

    if (deleteError) throw deleteError

    res.json({ ok: true })
  }),
)

const memberRoleSchema = z.object({ role: frontendProjectRoleSchema })

type MemberActor = { id: string; isOwner: boolean }

function isProducerRole(role: string | null | undefined) {
  return role === 'executive_producer' || role === 'line_producer'
}

/** Producers (owner, Executive and Line Producers) run the team. */
async function requireMemberManager(req: Request) {
  const userId = req.authUser?.id
  if (!userId) {
    throw new HttpError(401, 'Authenticated user context is missing.')
  }

  const access = req.projectAccess
  if (!access || !(access.isOwner || access.projectRole === 'executive_producer' || access.projectRole === 'line_producer')) {
    throw new HttpError(403, 'Only producers can manage the team.')
  }

  return { id: userId, isOwner: access.isOwner } satisfies MemberActor
}

/** The owner is permanent; only the owner may change or remove another producer. Nobody edits themselves here. */
function canManageMember(actor: MemberActor, target: { userId: string; role: string | null; isOwner: boolean }) {
  if (target.userId === actor.id || target.isOwner) return false
  return actor.isOwner || !isProducerRole(target.role)
}

async function loadMembership(projectId: string, userId: string) {
  const [{ data: member, error }, { data: project }] = await Promise.all([
    adminClient.from('project_members').select('user_id, role, status').eq('project_id', projectId).eq('user_id', userId).eq('status', 'active').maybeSingle(),
    adminClient.from('projects').select('owner_id').eq('id', projectId).maybeSingle(),
  ])
  if (error) throw error
  if (!member) throw new HttpError(404, 'That person is not an active member of this project.')

  const isOwner = project?.owner_id === userId
  return { userId, role: resolveProjectRole((member as { role: string }).role, isOwner), isOwner }
}

projectsRouter.get(
  '/:projectId/members',
  authMiddleware,
  projectAccessMiddleware,
  asyncHandler(async (req, res) => {
    const actor = await requireMemberManager(req)
    const projectId = String(req.params.projectId ?? '')
    const [{ data: rows, error }, { data: project }] = await Promise.all([
      adminClient.from('project_members').select('user_id, role, approved_at, joined_at').eq('project_id', projectId).eq('status', 'active'),
      adminClient.from('projects').select('owner_id').eq('id', projectId).maybeSingle(),
    ])
    if (error) throw error

    const ids = (rows ?? []).map(row => String((row as { user_id: string }).user_id))
    const { data: users, error: usersError } = ids.length
      ? await adminClient.from('users').select('id, full_name, email').in('id', ids)
      : { data: [], error: null }
    if (usersError) throw usersError
    const byId = new Map<string, { full_name: string | null; email: string | null }>((users ?? []).map(user => [String((user as { id: string }).id), user as { full_name: string | null; email: string | null }]))

    // Post-only people are run from Post Production, where a role change can't turn a vendor into crew.
    const members = (rows ?? []).filter(row => (row as { role: string }).role !== 'post_member').map(row => {
      const record = row as { user_id: string; role: string; approved_at: string | null; joined_at: string | null }
      const isOwner = project?.owner_id === record.user_id
      const role = resolveProjectRole(record.role, isOwner)
      return {
        userId: record.user_id,
        name: byId.get(record.user_id)?.full_name ?? 'ProdSync User',
        email: byId.get(record.user_id)?.email ?? null,
        role: getRoleDefinition(role)?.title ?? 'Crew Member',
        isOwner,
        isYou: record.user_id === actor.id,
        canManage: canManageMember(actor, { userId: record.user_id, role, isOwner }),
        joinedAt: record.approved_at ?? record.joined_at,
      }
    })

    res.json({ members, canAssignProducerRoles: actor.isOwner })
  }),
)

projectsRouter.patch(
  '/:projectId/members/:userId',
  authMiddleware,
  projectAccessMiddleware,
  asyncHandler(async (req, res) => {
    const actor = await requireMemberManager(req)
    const projectId = String(req.params.projectId ?? '')
    const targetId = String(req.params.userId ?? '')
    const { role } = memberRoleSchema.parse(req.body)

    const target = await loadMembership(projectId, targetId)
    if (!canManageMember(actor, target)) {
      throw new HttpError(403, 'You cannot change this person\'s role.')
    }
    if (target.role === 'post_member') {
      throw new HttpError(409, 'Manage this person on the Post Production page.')
    }

    const dbRole = frontendRoleToDbRole[role]
    if (isProducerRole(dbRole) && !actor.isOwner) {
      throw new HttpError(403, 'Only the project owner can make someone a producer.')
    }

    const { error } = await adminClient
      .from('project_members')
      .update({
        role: dbRole,
        access_role: frontendRoleToAccessRole[role],
        department: frontendRoleToDepartment[role],
        permissions: isProducerRole(dbRole) ? ['project:*', 'budget:approve', 'member:approve'] : ['project:read', 'request:create'],
      })
      .eq('project_id', projectId)
      .eq('user_id', targetId)
      .eq('status', 'active')
    if (error) throw error

    await revokeProjectRealtime(projectId, targetId, false)
    emitProjectEvent('project_updated', { projectId, data: { type: 'member_role_changed', userId: targetId } })
    res.json({ ok: true, role })
  }),
)

projectsRouter.delete(
  '/:projectId/members/:userId',
  authMiddleware,
  projectAccessMiddleware,
  asyncHandler(async (req, res) => {
    const actor = await requireMemberManager(req)
    const projectId = String(req.params.projectId ?? '')
    const targetId = String(req.params.userId ?? '')

    const target = await loadMembership(projectId, targetId)
    if (!canManageMember(actor, target)) {
      throw new HttpError(403, 'You cannot remove this person.')
    }

    // Kept as a suspended row, not deleted: their past records stay linked. Joining again goes through a new request.
    const { error } = await adminClient
      .from('project_members')
      .update({ status: 'suspended', post_role: null, vendor_id: null })
      .eq('project_id', projectId)
      .eq('user_id', targetId)
      .eq('status', 'active')
    if (error) throw error

    await revokeProjectRealtime(projectId, targetId, true)
    emitProjectEvent('project_updated', { projectId, data: { type: 'member_removed', userId: targetId } })
    res.json({ ok: true })
  }),
)

projectsRouter.get(
  '/:projectId/access',
  authMiddleware,
  projectAccessMiddleware,
  asyncHandler(async (req, res) => {
    res.json({ access: req.projectAccess })
  }),
)

projectsRouter.get(
  '/:projectId/asset-wrap-check',
  authMiddleware,
  projectAccessMiddleware,
  asyncHandler(async (req, res) => {
    const projectId = String(req.params.projectId ?? '')

    const [cameraLogsRes, cameraRequestsRes, artAssetsRes, wardrobeAccRes] = await Promise.all([
      adminClient
        .from('asset_logs')
        .select('id, asset_id, event_type, metadata, created_at')
        .eq('project_id', projectId)
        .in('event_type', ['camera_checkin', 'camera_checkout'])
        .order('created_at', { ascending: false })
        .limit(250),
      adminClient
        .from('approvals')
        .select('id, request_title, status, approvable_table, metadata')
        .eq('project_id', projectId)
        .eq('status', 'pending')
        .limit(100),
      adminClient
        .from('assets')
        .select('id, name, category, owner_vendor, status, metadata')
        .eq('project_id', projectId)
        .eq('department', 'art')
        .limit(250),
      adminClient
        .from('accessory_inventory')
        .select('id, item_name, category, assigned_character, status')
        .eq('project_id', projectId)
        .in('status', ['on_set', 'in_use', 'missing'])
        .limit(200),
    ])

    const seenAssets = new Set<string>()
    const checkedInCameraItems: Array<{ id: string; name: string; status: string; detail: string }> = []
    if (!cameraLogsRes.error) {
      for (const row of (cameraLogsRes.data ?? []) as Array<{ id: string; asset_id: string | null; event_type: string; metadata: Record<string, unknown> | null }>) {
        const assetKey = String(row.asset_id ?? row.id)
        if (seenAssets.has(assetKey)) continue
        seenAssets.add(assetKey)
        const meta = row.metadata ?? {}
        const status = typeof meta.status === 'string'
          ? meta.status
          : (row.event_type === 'camera_checkout' ? 'checked_out' : 'checked_in')
        if (status === 'checked_in') {
          checkedInCameraItems.push({
            id: assetKey,
            name: typeof meta.assetName === 'string' && meta.assetName ? meta.assetName : 'Camera Gear',
            status: 'checked_in',
            detail: 'Active equipment check-in not yet wrapped/checked out',
          })
        }
      }
    }

    if (!cameraRequestsRes.error) {
      for (const row of (cameraRequestsRes.data ?? []) as Array<{ id: string; request_title: string | null; status: string; approvable_table: string | null; metadata: Record<string, unknown> | null }>) {
        const meta = row.metadata ?? {}
        if (row.approvable_table === 'camera_requests' || meta.cameraModuleType === 'camera_request') {
          checkedInCameraItems.push({
            id: row.id,
            name: row.request_title ?? 'Pending Camera Request',
            status: row.status,
            detail: 'Pending equipment request',
          })
        }
      }
    }

    const artProps: Array<{ id: string; name: string; status: string; detail: string }> = []
    if (!artAssetsRes.error) {
      for (const row of (artAssetsRes.data ?? []) as Array<{ id: string; name: string; owner_vendor: string | null; status: string | null; metadata: Record<string, unknown> | null }>) {
        const meta = row.metadata ?? {}
        if (meta.artModuleType !== 'art_prop') continue
        const sourcing = String(meta.sourcingType ?? '').toLowerCase()
        const lifecycle = String(meta.lifecycleStatus ?? row.status ?? '').toLowerCase()
        if ((sourcing === 'rented' || sourcing === 'rental' || !sourcing) && lifecycle !== 'returned') {
          artProps.push({
            id: row.id,
            name: row.name,
            status: lifecycle || 'on_set',
            detail: row.owner_vendor ? `Vendor: ${row.owner_vendor}` : 'Unreturned rented prop',
          })
        }
      }
    }

    const wardrobeAccessories: Array<{ id: string; name: string; status: string; detail: string }> = []
    if (!wardrobeAccRes.error) {
      for (const row of (wardrobeAccRes.data ?? []) as Array<{ id: string; item_name: string; category: string; assigned_character: string | null; status: string }>) {
        wardrobeAccessories.push({
          id: row.id,
          name: row.item_name,
          status: row.status,
          detail: row.assigned_character ? `${row.category} · ${row.assigned_character}` : row.category,
        })
      }
    }

    const totalUnresolved = checkedInCameraItems.length + artProps.length + wardrobeAccessories.length
    res.json({
      canWrapCleanly: totalUnresolved === 0,
      totalUnresolved,
      cameraItems: checkedInCameraItems,
      artProps,
      wardrobeAccessories,
    })
  }),
)

const scheduleShiftSchema = z.object({
  daysDelta: z.coerce.number().int().min(-365).max(365).refine(v => v !== 0, 'Shift days cannot be 0.'),
  fromDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal('')),
  dryRun: z.boolean().default(true),
})

projectsRouter.post(
  '/:projectId/schedule-shift',
  authMiddleware,
  projectAccessMiddleware,
  asyncHandler(async (req, res) => {
    const projectId = String(req.params.projectId ?? '')
    const userId = req.authUser?.id
    if (!userId) throw new HttpError(401, 'Authenticated user context is missing.')

    const access = await getProjectAccess(projectId, userId)
    const canShiftSchedule =
      canManageProjectWorkflow({
        membershipRole: access.membershipRole,
        projectRole: access.projectRole,
        isOwner: access.isOwner,
      }) ||
      access.projectRole === 'production_manager' ||
      access.projectRole === 'first_ad'

    if (!canShiftSchedule) {
      throw new HttpError(403, 'Only producers, production managers, or 1st ADs can shift project shoot dates.')
    }

    const payload = scheduleShiftSchema.parse(req.body)
    const fromDate = payload.fromDate?.trim() || null

    const queryCallSheets = async () => {
      const attempt = await adminClient
        .from('call_sheets')
        .select('id, shoot_date, location, location_id')
        .eq('project_id', projectId)
        .is('deleted_at', null)
        .order('shoot_date', { ascending: true })
      if (!attempt.error || !isMissingSchemaObjectError(attempt.error)) return attempt
      return adminClient
        .from('call_sheets')
        .select('id, shoot_date, location, location_id')
        .eq('project_id', projectId)
        .order('shoot_date', { ascending: true })
    }

    const queryHotelAllocations = async () => {
      const attempt = await adminClient
        .from('hotel_allocations')
        .select('id, person_name, hotel_name, check_in_date, check_out_date, booking_status')
        .eq('project_id', projectId)
        .neq('booking_status', 'cancelled')
        .is('deleted_at', null)
        .order('check_in_date', { ascending: true })
      if (!attempt.error || !isMissingSchemaObjectError(attempt.error)) return attempt
      return adminClient
        .from('hotel_allocations')
        .select('id, person_name, hotel_name, check_in_date, check_out_date, booking_status')
        .eq('project_id', projectId)
        .neq('booking_status', 'cancelled')
        .order('check_in_date', { ascending: true })
    }

    const queryPermissions = async () => {
      const attempt = await adminClient
        .from('location_permissions')
        .select('id, location_id, permission_type, custom_label, status, expiry_date')
        .eq('project_id', projectId)
        .is('deleted_at', null)
      if (!attempt.error || !isMissingSchemaObjectError(attempt.error)) return attempt
      return adminClient
        .from('location_permissions')
        .select('id, location_id, permission_type, custom_label, status, expiry_date')
        .eq('project_id', projectId)
    }

    const [callSheetsRes, hotelRes, foodRes, permsRes] = await Promise.all([
      queryCallSheets(),
      queryHotelAllocations(),
      adminClient
        .from('food_beverage_forecasts')
        .select('id, forecast_date, department, meal_count')
        .eq('project_id', projectId)
        .order('forecast_date', { ascending: payload.daysDelta < 0 }),
      queryPermissions(),
    ])

    const callSheets = ((callSheetsRes.data ?? []) as Array<{ id: string; shoot_date: string; location: string | null; location_id: string | null }>)
      .filter(row => row.shoot_date && (!fromDate || row.shoot_date >= fromDate))
      .map(row => ({
        ...row,
        oldDate: row.shoot_date,
        newDate: shiftIsoDate(row.shoot_date, payload.daysDelta),
      }))

    const hotelAllocations = ((hotelRes.data ?? []) as Array<{ id: string; person_name: string; hotel_name: string; check_in_date: string; check_out_date: string }>)
      .filter(row => row.check_out_date && (!fromDate || row.check_out_date >= fromDate))
      .map(row => {
        const shiftCheckIn = !fromDate || row.check_in_date >= fromDate
        const nextCheckIn = shiftCheckIn ? shiftIsoDate(row.check_in_date, payload.daysDelta) : row.check_in_date
        const rawCheckOut = shiftIsoDate(row.check_out_date, payload.daysDelta)
        const nextCheckOut = rawCheckOut < nextCheckIn ? nextCheckIn : rawCheckOut
        return {
          ...row,
          oldCheckIn: row.check_in_date,
          oldCheckOut: row.check_out_date,
          newCheckIn: nextCheckIn,
          newCheckOut: nextCheckOut,
        }
      })

    const foodForecasts = ((foodRes.data ?? []) as Array<{ id: string; forecast_date: string; department: string; meal_count: number }>)
      .filter(row => row.forecast_date && (!fromDate || row.forecast_date >= fromDate))
      .map(row => ({
        ...row,
        oldDate: row.forecast_date,
        newDate: shiftIsoDate(row.forecast_date, payload.daysDelta),
      }))

    const permissions = (permsRes.data ?? []) as Array<{
      id: string
      location_id: string | null
      permission_type: string
      custom_label: string | null
      status: string
      expiry_date: string | null
    }>

    const permissionCollisions: Array<{
      callSheetId: string
      locationName: string
      permissionLabel: string
      oldDate: string
      newDate: string
      expiryDate: string | null
      status: string
    }> = []

    for (const sheet of callSheets) {
      if (!sheet.location_id) continue
      const matchingPerms = permissions.filter(perm => perm.location_id === sheet.location_id)
      for (const perm of matchingPerms) {
        const expiredBeforeNewDate = Boolean(perm.expiry_date && perm.expiry_date < sheet.newDate)
        if (expiredBeforeNewDate || perm.status === 'expired' || perm.status === 'rejected') {
          permissionCollisions.push({
            callSheetId: sheet.id,
            locationName: sheet.location ?? 'Shoot Location',
            permissionLabel: perm.custom_label || perm.permission_type,
            oldDate: sheet.oldDate,
            newDate: sheet.newDate,
            expiryDate: perm.expiry_date,
            status: perm.status,
          })
        }
      }
    }

    if (payload.dryRun) {
      return res.json({
        dryRun: true,
        daysDelta: payload.daysDelta,
        fromDate,
        counts: {
          callSheets: callSheets.length,
          hotelAllocations: hotelAllocations.length,
          foodForecasts: foodForecasts.length,
        },
        samples: {
          callSheets: callSheets.slice(0, 8).map(c => ({ id: c.id, label: c.location ?? 'Shoot Day', from: c.oldDate, to: c.newDate })),
          hotelAllocations: hotelAllocations.slice(0, 8).map(h => ({ id: h.id, label: `${h.person_name} (${h.hotel_name})`, from: `${h.oldCheckIn} → ${h.oldCheckOut}`, to: `${h.newCheckIn} → ${h.newCheckOut}` })),
          foodForecasts: foodForecasts.slice(0, 8).map(f => ({ id: f.id, label: `${f.department} (${f.meal_count} meals)`, from: f.oldDate, to: f.newDate })),
        },
        permissionCollisions,
      })
    }

    const updatedCallSheets: Array<{ id: string; shoot_date: string }> = []
    const updatedHotels: Array<{ id: string; check_in_date: string; check_out_date: string }> = []
    const updatedFood: Array<{ id: string; forecast_date: string }> = []

    try {
      for (const sheet of callSheets) {
        const { error } = await adminClient.from('call_sheets').update({ shoot_date: sheet.newDate }).eq('id', sheet.id).eq('project_id', projectId)
        if (error) throw error
        updatedCallSheets.push({ id: sheet.id, shoot_date: sheet.oldDate })
      }
      for (const stay of hotelAllocations) {
        const { error } = await adminClient
          .from('hotel_allocations')
          .update({ check_in_date: stay.newCheckIn, check_out_date: stay.newCheckOut })
          .eq('id', stay.id)
          .eq('project_id', projectId)
        if (error) throw error
        updatedHotels.push({ id: stay.id, check_in_date: stay.oldCheckIn, check_out_date: stay.oldCheckOut })
      }
      for (const forecast of foodForecasts) {
        const { error } = await adminClient
          .from('food_beverage_forecasts')
          .update({ forecast_date: forecast.newDate })
          .eq('id', forecast.id)
          .eq('project_id', projectId)
        if (error) throw error
        updatedFood.push({ id: forecast.id, forecast_date: forecast.oldDate })
      }
    } catch (err) {
      // Best-effort rollback of already mutated records so dates remain coherent across departments.
      await Promise.allSettled([
        ...updatedCallSheets.map(item => adminClient.from('call_sheets').update({ shoot_date: item.shoot_date }).eq('id', item.id)),
        ...updatedHotels.map(item => adminClient.from('hotel_allocations').update({ check_in_date: item.check_in_date, check_out_date: item.check_out_date }).eq('id', item.id)),
        ...updatedFood.map(item => adminClient.from('food_beverage_forecasts').update({ forecast_date: item.forecast_date }).eq('id', item.id)),
      ])
      throw err
    }

    await adminClient.from('activity_logs').insert({
      project_id: projectId,
      actor_id: userId,
      action: 'schedule_shifted',
      entity: 'call_sheets',
      entity_label: `Shifted ${payload.daysDelta > 0 ? `+${payload.daysDelta}` : payload.daysDelta} days`,
      details: {
        daysDelta: payload.daysDelta,
        fromDate,
        callSheets: updatedCallSheets.length,
        hotelAllocations: updatedHotels.length,
        foodForecasts: updatedFood.length,
        collisionCount: permissionCollisions.length,
      },
    }).then(() => undefined, () => undefined)

    emitProjectEvent('project_updated', { projectId, data: { type: 'schedule_shifted' } })
    emitDepartmentEvent(projectId, 'actors', 'call_sheets_shifted', { projectId, daysDelta: payload.daysDelta })
    emitDepartmentEvent(projectId, 'accommodation', 'allocations_shifted', { projectId, daysDelta: payload.daysDelta })
    emitDepartmentEvent(projectId, 'food-beverages', 'forecasts_shifted', { projectId, daysDelta: payload.daysDelta })
    emitDepartmentEvent(projectId, 'crew', 'geofence_updated', { projectId })

    res.json({
      dryRun: false,
      daysDelta: payload.daysDelta,
      fromDate,
      applied: {
        callSheets: updatedCallSheets.length,
        hotelAllocations: updatedHotels.length,
        foodForecasts: updatedFood.length,
      },
      permissionCollisions,
    })
  }),
)

const createVendorSchema = z.object({
  name: z.string().trim().min(2).max(160),
  category: z.string().trim().min(2).max(64).default('general'),
  phone: z.string().trim().max(32).optional().or(z.literal('')),
  gstin: z.string().trim().max(32).optional().or(z.literal('')),
  bankUpiRef: z.string().trim().max(128).optional().or(z.literal('')),
  defaultRate: z.coerce.number().min(0).max(1_000_000_000).default(0),
})

projectsRouter.get(
  '/:projectId/vendors',
  authMiddleware,
  projectAccessMiddleware,
  requireBudgetAccess,
  asyncHandler(async (req, res) => {
    const projectId = String(req.params.projectId ?? '')
    const { data, error } = await adminClient
      .from('project_vendors')
      .select('id, project_id, name, category, phone, gstin, bank_upi_ref, default_rate, created_at')
      .eq('project_id', projectId)
      .is('deleted_at', null)
      .order('name', { ascending: true })

    if (error) {
      if (isMissingSchemaObjectError(error)) {
        return res.json({ vendors: [], schemaPending: true })
      }
      throw error
    }

    const vendors = ((data ?? []) as Array<{
      id: string
      project_id: string
      name: string
      category: string
      phone: string | null
      gstin: string | null
      bank_upi_ref: string | null
      default_rate: number | string | null
      created_at: string
    }>).map(row => ({
      id: row.id,
      projectId: row.project_id,
      name: row.name,
      category: row.category,
      phone: row.phone,
      gstin: row.gstin,
      bankUpiRef: row.bank_upi_ref,
      defaultRate: roundMoney(Number(row.default_rate ?? 0)),
      createdAt: row.created_at,
    }))

    res.json({ vendors })
  }),
)

projectsRouter.post(
  '/:projectId/vendors',
  authMiddleware,
  projectAccessMiddleware,
  requireBudgetAccess,
  requireIdempotency('projects:vendors:create'),
  asyncHandler(async (req, res) => {
    const projectId = String(req.params.projectId ?? '')
    const payload = createVendorSchema.parse(req.body)

    const { data, error } = await adminClient
      .from('project_vendors')
      .insert({
        project_id: projectId,
        name: payload.name,
        category: payload.category,
        phone: payload.phone?.trim() || null,
        gstin: payload.gstin?.trim() || null,
        bank_upi_ref: payload.bankUpiRef?.trim() || null,
        default_rate: roundMoney(payload.defaultRate),
      })
      .select('id, project_id, name, category, phone, gstin, bank_upi_ref, default_rate, created_at')
      .single()

    if (error) {
      if (isMissingSchemaObjectError(error)) {
        throw new HttpError(503, 'Vendor ledger migration (034) has not been applied yet.')
      }
      throw error
    }

    res.status(201).json({
      vendor: {
        id: data.id,
        projectId: data.project_id,
        name: data.name,
        category: data.category,
        phone: data.phone,
        gstin: data.gstin,
        bankUpiRef: data.bank_upi_ref,
        defaultRate: roundMoney(Number(data.default_rate ?? 0)),
        createdAt: data.created_at,
      },
    })
  }),
)

const createSettlementSchema = z.object({
  vendorId: z.string().uuid().optional().nullable(),
  vendorName: z.string().trim().min(2).max(160),
  department: z.string().trim().min(2).max(64).default('production'),
  sourceType: z.string().trim().max(48).optional(),
  sourceId: z.string().uuid().optional().nullable(),
  committedAmount: z.coerce.number().min(0).max(1_000_000_000).default(0),
  approvedAmount: z.coerce.number().min(0).max(1_000_000_000).default(0),
  advancePaid: z.coerce.number().min(0).max(1_000_000_000).default(0),
  balanceSettled: z.coerce.number().min(0).max(1_000_000_000).default(0),
  gstRate: z.coerce.number().min(0).max(100).optional(),
  tdsRate: z.coerce.number().min(0).max(100).optional(),
  gstAmount: z.coerce.number().min(0).max(1_000_000_000).optional(),
  tdsAmount: z.coerce.number().min(0).max(1_000_000_000).optional(),
  paymentStatus: z.enum(['committed', 'approved', 'advance_paid', 'settled']).default('committed'),
  paymentMode: z.enum(['UPI', 'BANK', 'CASH', 'CHEQUE', 'CARD']).optional().nullable(),
  utrReference: z.string().trim().max(128).optional().nullable(),
  isRefundableDeposit: z.boolean().default(false),
})

const updateSettlementSchema = z.object({
  paymentStatus: z.enum(['committed', 'approved', 'advance_paid', 'settled']).optional(),
  advancePaid: z.coerce.number().min(0).max(1_000_000_000).optional(),
  balanceSettled: z.coerce.number().min(0).max(1_000_000_000).optional(),
  paymentMode: z.enum(['UPI', 'BANK', 'CASH', 'CHEQUE', 'CARD']).optional().nullable(),
  utrReference: z.string().trim().max(128).optional().nullable(),
  depositRefunded: z.boolean().optional(),
})

type VendorSettlementRow = {
  id: string
  project_id: string
  vendor_id: string | null
  vendor_name: string | null
  department: string
  source_type: string | null
  source_id: string | null
  committed_amount: number | string | null
  approved_amount: number | string | null
  advance_paid: number | string | null
  balance_settled: number | string | null
  gst_amount: number | string | null
  tds_amount: number | string | null
  payment_status: 'committed' | 'approved' | 'advance_paid' | 'settled'
  payment_mode: string | null
  utr_reference: string | null
  is_refundable_deposit: boolean
  deposit_refunded_at: string | null
  settled_by: string | null
  settled_at: string | null
  created_at: string
}

function mapSettlementRow(row: VendorSettlementRow) {
  const committedAmount = roundMoney(Number(row.committed_amount ?? 0))
  const approvedAmount = roundMoney(Number(row.approved_amount ?? 0))
  const advancePaid = roundMoney(Number(row.advance_paid ?? 0))
  const balanceSettled = roundMoney(Number(row.balance_settled ?? 0))
  const gstAmount = roundMoney(Number(row.gst_amount ?? 0))
  const tdsAmount = roundMoney(Number(row.tds_amount ?? 0))
  const baseObligation = approvedAmount > 0 ? approvedAmount : committedAmount
  const netPayable = Math.max(0, subtractMoney(baseObligation + gstAmount, tdsAmount))
  const totalPaid = roundMoney(advancePaid + balanceSettled)
  const outstandingBalance = Math.max(0, subtractMoney(netPayable, totalPaid))

  return {
    id: row.id,
    projectId: row.project_id,
    vendorId: row.vendor_id,
    vendorName: row.vendor_name ?? 'Vendor',
    department: row.department,
    sourceType: row.source_type,
    sourceId: row.source_id,
    committedAmount,
    approvedAmount,
    advancePaid,
    balanceSettled,
    gstAmount,
    tdsAmount,
    netPayable,
    outstandingBalance,
    paymentStatus: row.payment_status,
    paymentMode: row.payment_mode,
    utrReference: row.utr_reference,
    isRefundableDeposit: Boolean(row.is_refundable_deposit),
    depositRefundedAt: row.deposit_refunded_at,
    settledBy: row.settled_by,
    settledAt: row.settled_at,
    createdAt: row.created_at,
  }
}

projectsRouter.get(
  '/:projectId/settlements',
  authMiddleware,
  projectAccessMiddleware,
  requireBudgetAccess,
  asyncHandler(async (req, res) => {
    const projectId = String(req.params.projectId ?? '')
    const { data, error } = await adminClient
      .from('vendor_settlements')
      .select('id, project_id, vendor_id, vendor_name, department, source_type, source_id, committed_amount, approved_amount, advance_paid, balance_settled, gst_amount, tds_amount, payment_status, payment_mode, utr_reference, is_refundable_deposit, deposit_refunded_at, settled_by, settled_at, created_at')
      .eq('project_id', projectId)
      .is('deleted_at', null)
      .order('created_at', { ascending: false })

    if (error) {
      if (isMissingSchemaObjectError(error)) {
        return res.json({
          settlements: [],
          summary: {
            committedTotal: 0,
            approvedTotal: 0,
            advancePaidTotal: 0,
            balanceSettledTotal: 0,
            gstTotal: 0,
            tdsTotal: 0,
            outstandingLiability: 0,
            refundableDepositsHeld: 0,
          },
          schemaPending: true,
        })
      }
      throw error
    }

    const settlements = ((data ?? []) as VendorSettlementRow[]).map(mapSettlementRow)
    const refundableDepositsHeld = sumMoney(
      settlements
        .filter(item => item.isRefundableDeposit && !item.depositRefundedAt)
        .map(item => roundMoney(item.advancePaid + item.balanceSettled)),
    )

    res.json({
      settlements,
      summary: {
        committedTotal: sumMoney(settlements.map(item => item.committedAmount)),
        approvedTotal: sumMoney(settlements.map(item => item.approvedAmount)),
        advancePaidTotal: sumMoney(settlements.map(item => item.advancePaid)),
        balanceSettledTotal: sumMoney(settlements.map(item => item.balanceSettled)),
        gstTotal: sumMoney(settlements.map(item => item.gstAmount)),
        tdsTotal: sumMoney(settlements.map(item => item.tdsAmount)),
        outstandingLiability: sumMoney(settlements.map(item => item.outstandingBalance)),
        refundableDepositsHeld,
      },
    })
  }),
)

projectsRouter.post(
  '/:projectId/settlements',
  authMiddleware,
  projectAccessMiddleware,
  requireBudgetAccess,
  requireIdempotency('projects:settlements:create'),
  asyncHandler(async (req, res) => {
    const projectId = String(req.params.projectId ?? '')
    const userId = req.authUser?.id
    if (!userId) throw new HttpError(401, 'Authenticated user context is missing.')

    const payload = createSettlementSchema.parse(req.body)
    const baseAmount = roundMoney(payload.approvedAmount > 0 ? payload.approvedAmount : payload.committedAmount)
    const taxBreakdown = calculateTaxBreakdown(baseAmount, payload.gstRate ?? 0, payload.tdsRate ?? 0)
    const gstAmount = payload.gstAmount !== undefined ? roundMoney(payload.gstAmount) : taxBreakdown.gstAmount
    const tdsAmount = payload.tdsAmount !== undefined ? roundMoney(payload.tdsAmount) : taxBreakdown.tdsAmount
    const isSettled = payload.paymentStatus === 'settled'

    const { data, error } = await adminClient
      .from('vendor_settlements')
      .insert({
        project_id: projectId,
        vendor_id: payload.vendorId ?? null,
        vendor_name: payload.vendorName,
        department: payload.department,
        source_type: payload.sourceType ?? null,
        source_id: payload.sourceId ?? null,
        committed_amount: roundMoney(payload.committedAmount),
        approved_amount: roundMoney(payload.approvedAmount),
        advance_paid: roundMoney(payload.advancePaid),
        balance_settled: roundMoney(payload.balanceSettled),
        gst_amount: gstAmount,
        tds_amount: tdsAmount,
        payment_status: payload.paymentStatus,
        payment_mode: payload.paymentMode ?? null,
        utr_reference: payload.utrReference?.trim() || null,
        is_refundable_deposit: payload.isRefundableDeposit,
        settled_by: isSettled ? userId : null,
        settled_at: isSettled ? new Date().toISOString() : null,
      })
      .select('id, project_id, vendor_id, vendor_name, department, source_type, source_id, committed_amount, approved_amount, advance_paid, balance_settled, gst_amount, tds_amount, payment_status, payment_mode, utr_reference, is_refundable_deposit, deposit_refunded_at, settled_by, settled_at, created_at')
      .single()

    if (error) {
      if (isMissingSchemaObjectError(error)) {
        throw new HttpError(503, 'Vendor settlement migration (034) has not been applied yet.')
      }
      throw error
    }

    emitProjectEvent('project_updated', { projectId, data: { type: 'vendor_settlement_recorded' } })
    res.status(201).json({ settlement: mapSettlementRow(data as VendorSettlementRow) })
  }),
)

projectsRouter.patch(
  '/:projectId/settlements/:settlementId',
  authMiddleware,
  projectAccessMiddleware,
  requireBudgetAccess,
  requireIdempotency('projects:settlements:update'),
  asyncHandler(async (req, res) => {
    const projectId = String(req.params.projectId ?? '')
    const settlementId = String(req.params.settlementId ?? '')
    const userId = req.authUser?.id
    if (!userId) throw new HttpError(401, 'Authenticated user context is missing.')

    const payload = updateSettlementSchema.parse(req.body)
    const updates: Record<string, unknown> = {}
    if (payload.paymentStatus !== undefined) {
      updates.payment_status = payload.paymentStatus
      if (payload.paymentStatus === 'settled') {
        updates.settled_by = userId
        updates.settled_at = new Date().toISOString()
      }
    }
    if (payload.advancePaid !== undefined) updates.advance_paid = roundMoney(payload.advancePaid)
    if (payload.balanceSettled !== undefined) updates.balance_settled = roundMoney(payload.balanceSettled)
    if (payload.paymentMode !== undefined) updates.payment_mode = payload.paymentMode
    if (payload.utrReference !== undefined) updates.utr_reference = payload.utrReference?.trim() || null
    if (payload.depositRefunded === true) updates.deposit_refunded_at = new Date().toISOString()

    const { data, error } = await adminClient
      .from('vendor_settlements')
      .update(updates)
      .eq('id', settlementId)
      .eq('project_id', projectId)
      .is('deleted_at', null)
      .select('id, project_id, vendor_id, vendor_name, department, source_type, source_id, committed_amount, approved_amount, advance_paid, balance_settled, gst_amount, tds_amount, payment_status, payment_mode, utr_reference, is_refundable_deposit, deposit_refunded_at, settled_by, settled_at, created_at')
      .single()

    if (error) {
      if (isMissingSchemaObjectError(error)) {
        throw new HttpError(503, 'Vendor settlement migration (034) has not been applied yet.')
      }
      throw error
    }
    if (!data) throw new HttpError(404, 'Settlement entry not found.')

    emitProjectEvent('project_updated', { projectId, data: { type: 'vendor_settlement_updated' } })
    res.json({ settlement: mapSettlementRow(data as VendorSettlementRow) })
  }),
)



