import { apiFetch, readApiJson } from '@/lib/api'
import type { ProductionFormat } from '@/utils/postFormats'
import type { BudgetAllocationDepartment, PaginatedBudgetHistory, PostAreas, ProjectBudgetAllocation, ProjectCurrency, ProjectDepartment, ProjectJoinRequest, ProjectMember, ProjectPhaseHistoryItem, ProjectPlanningSummary, ProjectProgressSnapshot, ProjectRecord, ProjectRequestedRole, PlanningSectionType, ProjectTeamMember } from '@/types'

interface BackendProject {
  id: string
  ownerId: string
  ownerName: string
  name: string
  location: string
  status: ProjectRecord['status']
  projectPhase?: ProjectRecord['projectPhase']
  productionFormat?: ProductionFormat
  projectType?: string
  productionHouse?: string
  client?: string
  director?: string
  language?: string
  description?: string
  progressPercent: number
  spentAmount: number
  isOverBudget: boolean
  budgetUSD: number
  budgetHidden?: boolean
  currency: ProjectCurrency
  activeCrew: number
  startDate: string
  endDate: string
  enabledDepartments: ProjectDepartment[]
  otRulesLabel: string
  autoApproveThreshold?: number
  approvalSlaHours?: number
}

interface AccessibleProjectRow {
  id: string
  projectId: string
  role: ProjectRequestedRole
  accessRole: string
  department: ProjectDepartment
  modules: string[]
  post?: PostAreas | null
  approvedAt: string | null
  project: BackendProject | null
}

/** Projects the user owns against their plan's limit. `limit` is null on Enterprise (no limit). */
export interface ProjectQuota {
  used: number
  limit: number | null
}

interface ProjectsResponse {
  projects: AccessibleProjectRow[]
  projectQuota?: ProjectQuota
}

export interface ProjectPreview {
  id: string
  name: string
  ownerName?: string
  location: string
  status: ProjectRecord['status']
  projectPhase?: ProjectRecord['projectPhase']
  startDate: string
  endDate: string
  enabledDepartments: ProjectDepartment[]
  activeCrew: number
  progressPercent: number
}

export interface ProjectInviteInfo {
  inviteToken: string
  projectCode: string
  inviteEnabled: boolean
  inviteExpiresAt?: string | null
  inviteRotatedAt?: string | null
  inviteLink: string
}

export interface AssetWrapItem {
  id: string
  name: string
  status: string
  detail: string
}

export interface AssetWrapCheckResult {
  canWrapCleanly: boolean
  totalUnresolved: number
  cameraItems: AssetWrapItem[]
  artProps: AssetWrapItem[]
  wardrobeAccessories: AssetWrapItem[]
}

export interface ScheduleShiftSampleItem {
  id: string
  label: string
  from: string
  to: string
}

export interface ScheduleShiftCollision {
  callSheetId: string
  locationName: string
  permissionLabel: string
  oldDate: string
  newDate: string
  expiryDate: string | null
  status: string
}

export interface ScheduleShiftPreview {
  dryRun: true
  daysDelta: number
  fromDate: string | null
  counts: {
    callSheets: number
    hotelAllocations: number
    foodForecasts: number
  }
  samples: {
    callSheets: ScheduleShiftSampleItem[]
    hotelAllocations: ScheduleShiftSampleItem[]
    foodForecasts: ScheduleShiftSampleItem[]
  }
  permissionCollisions: ScheduleShiftCollision[]
}

export interface ScheduleShiftApplyResult {
  dryRun: false
  daysDelta: number
  fromDate: string | null
  applied: {
    callSheets: number
    hotelAllocations: number
    foodForecasts: number
  }
  permissionCollisions: ScheduleShiftCollision[]
}

export interface ProjectVendor {
  id: string
  projectId: string
  name: string
  category: string
  phone: string | null
  gstin: string | null
  bankUpiRef: string | null
  defaultRate: number
  createdAt: string
}

export interface VendorSettlement {
  id: string
  projectId: string
  vendorId: string | null
  vendorName: string
  department: string
  sourceType: string | null
  sourceId: string | null
  committedAmount: number
  approvedAmount: number
  advancePaid: number
  balanceSettled: number
  gstAmount: number
  tdsAmount: number
  netPayable: number
  outstandingBalance: number
  paymentStatus: 'committed' | 'approved' | 'advance_paid' | 'settled'
  paymentMode: string | null
  utrReference: string | null
  isRefundableDeposit: boolean
  depositRefundedAt: string | null
  settledBy: string | null
  settledAt: string | null
  createdAt: string
}

export interface VendorSettlementSummary {
  committedTotal: number
  approvedTotal: number
  advancePaidTotal: number
  balanceSettledTotal: number
  gstTotal: number
  tdsTotal: number
  outstandingLiability: number
  refundableDepositsHeld: number
}

interface JoinRequestsResponse {
  requests: Array<ProjectJoinRequest & { projectName?: string }>
}

interface CreateProjectInput {
  name: string
  location: string
  status: ProjectRecord['status']
  projectPhase?: ProjectRecord['projectPhase']
  productionFormat?: ProductionFormat
  budgetUSD: number
  currency: ProjectCurrency
  activeCrew: number
  startDate: string
  endDate: string
  enabledDepartments: ProjectDepartment[]
  otRulesLabel: string
  projectType?: string
  productionHouse?: string
  client?: string
  director?: string
  language?: string
  description?: string
}

interface JoinRequestCreateInput {
  projectId: string
  roleRequested: ProjectRequestedRole
  message?: string
}

interface UpdateProjectInput extends CreateProjectInput {
  projectId: string
  reason?: string
  budgetReason?: string
  autoApproveThreshold?: number
  approvalSlaHours?: number
}

function toProjectRecord(project: BackendProject): ProjectRecord {
  return {
    id: project.id,
    ownerId: project.ownerId,
    ownerName: project.ownerName,
    name: project.name,
    location: project.location,
    status: project.status,
    projectPhase: project.projectPhase ?? 'planning',
    productionFormat: project.productionFormat ?? 'ott_series',
    projectType: project.projectType ?? '',
    productionHouse: project.productionHouse ?? '',
    client: project.client ?? '',
    director: project.director ?? '',
    language: project.language ?? '',
    description: project.description ?? '',
    progressPercent: Number(project.progressPercent ?? 0),
    spentAmount: Number(project.spentAmount ?? 0),
    isOverBudget: Boolean(project.isOverBudget),
    budgetUSD: Number(project.budgetUSD ?? 0),
    budgetHidden: Boolean(project.budgetHidden),
    currency: project.currency ?? 'INR',
    activeCrew: Number(project.activeCrew ?? 0),
    startDate: project.startDate ?? '',
    endDate: project.endDate ?? '',
    enabledDepartments: project.enabledDepartments ?? [],
    otRulesLabel: project.otRulesLabel ?? '',
    autoApproveThreshold: Number(project.autoApproveThreshold ?? 0),
    approvalSlaHours: Number(project.approvalSlaHours ?? 12),
  }
}

function toProjectMember(row: AccessibleProjectRow, userId: string): ProjectMember {
  return {
    id: row.id,
    userId,
    projectId: row.projectId,
    role: row.role,
    accessRole: row.accessRole,
    department: row.department,
    modules: row.modules ?? [],
    post: row.post ?? null,
    permissions: [],
    approvedAt: row.approvedAt ?? new Date(0).toISOString(),
  }
}

export const projectsService = {
  async getAccessibleProjects(userId: string) {
    console.log('[projectsService] fetching accessible projects')
    const response = await apiFetch('/projects')
    const payload = await readApiJson<ProjectsResponse>(response)
    const rows = payload.projects ?? []
    const projects = rows
      .map(row => row.project)
      .filter((project): project is BackendProject => project !== null)
      .map(toProjectRecord)
    const projectMembers = rows.map(row => toProjectMember(row, userId))

    console.log('[projectsService] accessible projects loaded', { count: projects.length })
    return { projects, projectMembers, projectQuota: payload.projectQuota ?? null }
  },

  async previewProject(codeOrToken: string) {
    console.log('[projectsService] fetching project preview', { codeOrToken })
    const response = await apiFetch(`/projects/preview/${encodeURIComponent(codeOrToken)}`)
    const payload = await readApiJson<{ project: ProjectPreview }>(response)
    return payload.project
  },

  async joinProject(codeOrToken: string, roleRequested: ProjectRequestedRole, department: ProjectDepartment, message?: string) {
    console.log('[projectsService] joining project', { codeOrToken, roleRequested, department })
    const response = await apiFetch(`/projects/join`, {
      method: 'POST',
      body: JSON.stringify({ codeOrToken, roleRequested, department, message }),
    })
    const payload = await readApiJson<{ project: BackendProject | null; joinStatus?: string }>(response)
    return {
      project: payload.project ? toProjectRecord(payload.project) : null,
      joinStatus: payload.joinStatus ?? 'active',
    }
  },

  async getProjectInviteInfo(projectId: string) {
    console.log('[projectsService] fetching invite info', { projectId })
    const response = await apiFetch(`/projects/${encodeURIComponent(projectId)}/invite-info`)
    return readApiJson<ProjectInviteInfo>(response)
  },

  async regenerateInviteCode(projectId: string) {
    const response = await apiFetch(`/projects/${encodeURIComponent(projectId)}/invite-code/regenerate`, {
      method: 'POST',
    })
    return readApiJson<ProjectInviteInfo>(response)
  },

  async updateInviteSettings(projectId: string, settings: { inviteEnabled?: boolean; expiresAt?: string | null }) {
    const response = await apiFetch(`/projects/${encodeURIComponent(projectId)}/invite-code/settings`, {
      method: 'PATCH',
      body: JSON.stringify(settings),
    })
    return readApiJson<ProjectInviteInfo>(response)
  },

  async getJoinRequests() {
    console.log('[projectsService] fetching join requests')
    const response = await apiFetch('/projects/join-requests')
    const payload = await readApiJson<JoinRequestsResponse>(response)
    console.log('[projectsService] join requests loaded', { count: payload.requests?.length ?? 0 })
    return payload.requests ?? []
  },

  async createProject(input: CreateProjectInput) {
    console.log('[projectsService] creating project', { name: input.name, status: input.status })
    const response = await apiFetch('/projects', {
      method: 'POST',
      body: JSON.stringify(input),
    })
    const payload = await readApiJson<{ project: BackendProject | null; projectId: string }>(response)
    console.log('[projectsService] project create response', { projectId: payload.projectId })
    return payload.project ? toProjectRecord(payload.project) : null
  },

  async updateProject(input: UpdateProjectInput) {
    console.log('[projectsService] updating project', { projectId: input.projectId, name: input.name })
    const response = await apiFetch(`/projects/${encodeURIComponent(input.projectId)}`, {
      method: 'PUT',
      body: JSON.stringify(input),
    })
    const payload = await readApiJson<{ project: BackendProject | null }>(response)
    console.log('[projectsService] update project response', { projectId: input.projectId })
    return payload.project ? toProjectRecord(payload.project) : null
  },

  async deleteProject(projectId: string) {
    console.log('[projectsService] deleting project', { projectId })
    const response = await apiFetch(`/projects/${encodeURIComponent(projectId)}`, {
      method: 'DELETE',
    })
    return readApiJson<{ ok: boolean }>(response)
  },

  async getProject(projectId: string) {
    console.log('[projectsService] fetching live project', { projectId })
    const response = await apiFetch(`/projects/${encodeURIComponent(projectId)}`)
    const payload = await readApiJson<{ project: BackendProject | null }>(response)
    return payload.project ? toProjectRecord(payload.project) : null
  },

  async updateProjectPhase(projectId: string, projectPhase: ProjectRecord['projectPhase'], reason?: string) {
    const response = await apiFetch(`/projects/${encodeURIComponent(projectId)}/phase`, {
      method: 'PATCH',
      body: JSON.stringify({ projectPhase, reason }),
    })
    const payload = await readApiJson<{ project: BackendProject | null }>(response)
    return payload.project ? toProjectRecord(payload.project) : null
  },

  async getProjectPhaseHistory(projectId: string) {
    const response = await apiFetch(`/projects/${encodeURIComponent(projectId)}/phase-history`)
    const payload = await readApiJson<{ history: ProjectPhaseHistoryItem[] }>(response)
    return payload.history ?? []
  },

  async getProjectPlanning(projectId: string) {
    console.log('[projectsService] fetching planning', { projectId })
    const response = await apiFetch(`/projects/${encodeURIComponent(projectId)}/planning`)
    const payload = await readApiJson<{ planning: ProjectPlanningSummary }>(response)
    return {
      ...payload.planning,
      project: toProjectRecord(payload.planning.project as unknown as BackendProject),
    }
  },

  async savePlanningSection(projectId: string, input: {
    sectionType: PlanningSectionType
    payload: Record<string, unknown>
    isCompleted?: boolean
    isSkipped?: boolean
  }) {
    console.log('[projectsService] saving planning section', { projectId, sectionType: input.sectionType })
    const response = await apiFetch(`/projects/${encodeURIComponent(projectId)}/planning`, {
      method: 'PUT',
      body: JSON.stringify({
        sectionType: input.sectionType,
        payload: input.payload,
        isCompleted: input.isCompleted ?? false,
        isSkipped: input.isSkipped ?? false,
      }),
    })
    const payload = await readApiJson<{ planning: ProjectPlanningSummary }>(response)
    return {
      ...payload.planning,
      project: toProjectRecord(payload.planning.project as unknown as BackendProject),
    }
  },
  async getProjectProgress(projectId: string) {
    console.log('[projectsService] fetching project progress', { projectId })
    const response = await apiFetch(`/projects/${encodeURIComponent(projectId)}/progress`)
    return readApiJson<ProjectProgressSnapshot>(response)
  },

  async getBudgetAllocations(projectId: string) {
    console.log('[projectsService] fetching budget allocations', { projectId })
    const response = await apiFetch(`/projects/${encodeURIComponent(projectId)}/budget-allocation`)
    const payload = await readApiJson<{ allocations: ProjectBudgetAllocation[] }>(response)
    return payload.allocations ?? []
  },

  async saveBudgetAllocations(projectId: string, allocations: Array<{
    department: BudgetAllocationDepartment
    allocatedAmount: number
    allocatedPercentage: number
  }>, reason?: string) {
    console.log('[projectsService] saving budget allocations', { projectId, count: allocations.length })
    const response = await apiFetch(`/projects/${encodeURIComponent(projectId)}/budget-allocation`, {
      method: 'POST',
      body: JSON.stringify({
        allocations,
        ...(reason?.trim() ? { reason: reason.trim() } : {}),
      }),
    })
    return readApiJson<{
      allocations: ProjectBudgetAllocation[]
      totals: {
        allocatedAmount: number
        allocatedPercentage: number
        remainingAmount: number
        budget: number
      }
    }>(response)
  },

  async getBudgetHistory(
    projectId: string,
    params?: {
      page?: number
      pageSize?: number
      eventType?: string
      department?: string
    },
  ) {
    const query = new URLSearchParams()
    if (params?.page) query.set('page', String(params.page))
    if (params?.pageSize) query.set('pageSize', String(params.pageSize))
    if (params?.eventType && params.eventType !== 'all') query.set('eventType', params.eventType)
    if (params?.department && params.department !== 'all') query.set('department', params.department)
    const qs = query.toString()
    const response = await apiFetch(
      `/projects/${encodeURIComponent(projectId)}/budget-history${qs ? `?${qs}` : ''}`,
    )
    return readApiJson<PaginatedBudgetHistory>(response)
  },

  async createJoinRequest(input: JoinRequestCreateInput) {
    console.log('[projectsService] creating join request', { projectId: input.projectId, roleRequested: input.roleRequested })
    const response = await apiFetch(`/projects/${encodeURIComponent(input.projectId)}/join-requests`, {
      method: 'POST',
      body: JSON.stringify({
        roleRequested: input.roleRequested,
        message: input.message,
      }),
    })
    const payload = await readApiJson<{ request: ProjectJoinRequest | null }>(response)
    console.log('[projectsService] join request response', { projectId: input.projectId })
    return payload.request
  },

  async getMembers(projectId: string, options?: { query?: string; signal?: AbortSignal }) {
    const trimmedQuery = options?.query?.trim()
    const queryString = trimmedQuery ? `?q=${encodeURIComponent(trimmedQuery)}` : ''
    const response = await apiFetch(`/projects/${encodeURIComponent(projectId)}/members${queryString}`, {
      signal: options?.signal,
    })
    return readApiJson<{ members: ProjectTeamMember[]; canAssignProducerRoles: boolean }>(response)
  },

  async changeMemberRole(projectId: string, userId: string, role: ProjectRequestedRole) {
    const response = await apiFetch(`/projects/${encodeURIComponent(projectId)}/members/${encodeURIComponent(userId)}`, {
      method: 'PATCH',
      body: JSON.stringify({ role }),
    })
    return readApiJson<{ ok: boolean }>(response)
  },

  async removeMember(projectId: string, userId: string) {
    const response = await apiFetch(`/projects/${encodeURIComponent(projectId)}/members/${encodeURIComponent(userId)}`, {
      method: 'DELETE',
    })
    return readApiJson<{ ok: boolean }>(response)
  },

  async reviewJoinRequest(
    requestId: string,
    status: 'approved' | 'rejected',
    roleRequested?: ProjectRequestedRole,
  ) {
    console.log('[projectsService] reviewing join request', { requestId, status, roleRequested })
    const response = await apiFetch(`/projects/join-requests/${encodeURIComponent(requestId)}`, {
      method: 'PATCH',
      body: JSON.stringify({
        status,
        ...(roleRequested ? { roleRequested } : {}),
      }),
    })
    const payload = await readApiJson<{ request: ProjectJoinRequest | null }>(response)
    console.log('[projectsService] join request review response', { requestId, status })
    return payload.request
  },

  async withdrawJoinRequest(requestId: string) {
    const response = await apiFetch(`/projects/join-requests/${encodeURIComponent(requestId)}`, {
      method: 'DELETE',
    })
    return readApiJson<{ ok: boolean }>(response)
  },

  async getAssetWrapCheck(projectId: string) {
    const response = await apiFetch(`/projects/${encodeURIComponent(projectId)}/asset-wrap-check`)
    return readApiJson<AssetWrapCheckResult>(response)
  },

  async previewScheduleShift(projectId: string, input: { daysDelta: number; fromDate?: string }) {
    const response = await apiFetch(`/projects/${encodeURIComponent(projectId)}/schedule-shift`, {
      method: 'POST',
      body: JSON.stringify({ ...input, dryRun: true }),
    })
    return readApiJson<ScheduleShiftPreview>(response)
  },

  async applyScheduleShift(projectId: string, input: { daysDelta: number; fromDate?: string }) {
    const response = await apiFetch(`/projects/${encodeURIComponent(projectId)}/schedule-shift`, {
      method: 'POST',
      body: JSON.stringify({ ...input, dryRun: false }),
    })
    return readApiJson<ScheduleShiftApplyResult>(response)
  },

  async getVendors(projectId: string) {
    const response = await apiFetch(`/projects/${encodeURIComponent(projectId)}/vendors`)
    return readApiJson<{ vendors: ProjectVendor[]; schemaPending?: boolean }>(response)
  },

  async createVendor(
    projectId: string,
    input: {
      name: string
      category?: string
      phone?: string
      gstin?: string
      bankUpiRef?: string
      defaultRate?: number
    },
  ) {
    const response = await apiFetch(`/projects/${encodeURIComponent(projectId)}/vendors`, {
      method: 'POST',
      body: JSON.stringify(input),
    })
    return readApiJson<{ vendor: ProjectVendor }>(response)
  },

  async getSettlements(projectId: string) {
    const response = await apiFetch(`/projects/${encodeURIComponent(projectId)}/settlements`)
    return readApiJson<{
      settlements: VendorSettlement[]
      summary: VendorSettlementSummary
      schemaPending?: boolean
    }>(response)
  },

  async recordSettlement(
    projectId: string,
    input: {
      vendorId?: string | null
      vendorName: string
      department: string
      committedAmount: number
      approvedAmount?: number
      advancePaid?: number
      balanceSettled?: number
      gstRate?: number
      tdsRate?: number
      paymentStatus?: 'committed' | 'approved' | 'advance_paid' | 'settled'
      paymentMode?: 'UPI' | 'BANK' | 'CASH' | 'CHEQUE' | 'CARD' | null
      utrReference?: string | null
      isRefundableDeposit?: boolean
    },
  ) {
    const response = await apiFetch(`/projects/${encodeURIComponent(projectId)}/settlements`, {
      method: 'POST',
      body: JSON.stringify(input),
    })
    return readApiJson<{ settlement: VendorSettlement }>(response)
  },

  async updateSettlement(
    projectId: string,
    settlementId: string,
    input: {
      paymentStatus?: 'committed' | 'approved' | 'advance_paid' | 'settled'
      advancePaid?: number
      balanceSettled?: number
      paymentMode?: 'UPI' | 'BANK' | 'CASH' | 'CHEQUE' | 'CARD' | null
      utrReference?: string | null
      depositRefunded?: boolean
    },
  ) {
    const response = await apiFetch(
      `/projects/${encodeURIComponent(projectId)}/settlements/${encodeURIComponent(settlementId)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(input),
      },
    )
    return readApiJson<{ settlement: VendorSettlement }>(response)
  },
}

