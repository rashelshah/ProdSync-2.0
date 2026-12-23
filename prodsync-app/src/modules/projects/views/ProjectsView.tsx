import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ArrowRight,
  ArrowUpRight,
  Check,
  Compass,
  Copy,
  FileSpreadsheet,
  FolderKanban,
  KeyRound,
  Plus,
  Search,
  Settings2,
  Trash2,
  UserPlus,
  Wallet,
  X,
  Lock,
} from 'lucide-react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { ProjectPhaseControl } from '@/components/project/ProjectPhaseControl'
import { ConfirmAppModal } from '@/components/shared/AppModal'
import { StatusBadge } from '@/components/shared/StatusBadge'
import { AppSelect } from '@/components/shared/AppSelect'
import {
  CANVAS_ROW,
  CANVAS_TH,
  CANVAS_THEAD_ROW,
} from '@/components/shared/DepartmentCanvas'
import { ModuleTabs, type ModuleTabItem } from '@/components/shared/ModuleTabs'
import { PageHeader } from '@/components/shared/PageHeader'
import { TablePagination } from '@/components/shared/TablePagination'
import { TaperedDivider } from '@/components/shared/TaperedDivider'
import {
  FORM_BTN_PRIMARY,
  FORM_BTN_SECONDARY,
  FORM_INPUT_CLASS,
} from '@/components/shared/formClasses'
import { EmptyState, PageLoader } from '@/components/system/SystemStates'
import { invalidateProjectData } from '@/context/project-sync'
import { canAccessRoute, isPostOnly, toProjectUser } from '@/features/auth/access-rules'
import { useAuthStore } from '@/features/auth/auth.store'
import { getRoleOptionsForDepartment } from '@/features/auth/onboarding'
import { useProjectsStore } from '@/features/projects/projects.store'
import { useResolvedProjectContext } from '@/features/projects/useResolvedProjectContext'
import {
  canManageProjectWorkflowClient,
  formatProjectPhase,
  getDefaultWorkspacePath,
} from '@/features/workflow/projectWorkflow'
import { resolveErrorMessage, showError, showLoading, showSuccess } from '@/lib/toast'
import { ExcelBudgetImportModal } from '@/modules/projects/components/ExcelBudgetImportModal'
import { projectsService, type ProjectPreview } from '@/services/projects.service'
import type {
  ProjectDepartment,
  ProjectJoinRequest,
  ProjectPhase,
  ProjectRecord,
  ProjectRequestedRole,
} from '@/types'
import { cn, formatCurrency, formatDate, timeAgo } from '@/utils'

type WorkspaceTabId = 'projects' | 'requests' | 'join-project'
type PhaseFilter = 'all' | ProjectPhase
type RoleFilter = 'all' | 'owner' | 'crew'

const DEPARTMENTS: { id: ProjectDepartment; label: string }[] = [
  { id: 'camera', label: 'Camera' },
  { id: 'art', label: 'Art' },
  { id: 'transport', label: 'Transport' },
  { id: 'production', label: 'Production' },
  { id: 'wardrobe', label: 'Wardrobe' },
  { id: 'post', label: 'Post' },
  { id: 'actors', label: 'Actor & Juniors' },
]

const ASSIGNABLE_ROLES: ProjectRequestedRole[] = [
  'Line Producer',
  'Production Manager',
  'Production Coordinator',
  'Director',
  'Writer',
  '1st AD',
  'DOP',
  '1st AC',
  'Camera Operator',
  'Data Wrangler',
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
]

function extractInviteCode(rawInput: string): string {
  const trimmed = rawInput.trim()
  if (!trimmed) return ''
  const match = trimmed.match(/\/join\/([^/?#\s]+)/i)
  if (match?.[1]) {
    return match[1].trim()
  }
  return trimmed
}

export function ProjectsView() {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const user = useAuthStore(state => state.user)
  const setActiveProject = useProjectsStore(state => state.setActiveProject)
  const { projects, projectMembers, projectQuota, activeProjectId, isLoadingProjectContext } =
    useResolvedProjectContext()
  // Free plan: creating and joining lock once the user is in `limit` projects. The server refuses both too.
  const atProjectLimit = projectQuota?.limit != null && projectQuota.used >= projectQuota.limit
  const lockedTitle = atProjectLimit ? `The Free plan includes ${projectQuota?.limit} projects, created or joined` : undefined

  const rawTab = searchParams.get('tab')
  const activeTab: WorkspaceTabId =
    rawTab === 'requests' || rawTab === 'join-project' ? rawTab : 'projects'

  const setActiveTab = (tab: WorkspaceTabId) => {
    setSearchParams(
      prev => {
        const next = new URLSearchParams(prev)
        if (tab === 'projects') next.delete('tab')
        else next.set('tab', tab)
        return next
      },
      { replace: true },
    )
  }

  // My Projects filters & pagination
  const [searchQuery, setSearchQuery] = useState('')
  const [phaseFilter, setPhaseFilter] = useState<PhaseFilter>('all')
  const [roleFilter, setRoleFilter] = useState<RoleFilter>('all')
  const [projectsPage, setProjectsPage] = useState(1)
  const [projectsPageSize, setProjectsPageSize] = useState(6)

  // Join Requests state & pagination
  const [requestsPage, setRequestsPage] = useState(1)
  const [requestsPageSize, setRequestsPageSize] = useState(5)
  const [roleOverrides, setRoleOverrides] = useState<Record<string, ProjectRequestedRole>>({})
  const [declineTarget, setDeclineTarget] = useState<ProjectJoinRequest | null>(null)
  const [withdrawTarget, setWithdrawTarget] = useState<ProjectJoinRequest | null>(null)

  // Join a Project state
  const [joinCodeInput, setJoinCodeInput] = useState('')
  const [previewProject, setPreviewProject] = useState<ProjectPreview | null>(null)
  const [joinLookupError, setJoinLookupError] = useState<string | null>(null)
  const [alreadyMemberProject, setAlreadyMemberProject] = useState<ProjectRecord | null>(null)
  const [alreadyPendingProjectName, setAlreadyPendingProjectName] = useState<string | null>(null)
  const [isVerifyingCode, setIsVerifyingCode] = useState(false)
  const [joinDepartment, setJoinDepartment] = useState<ProjectDepartment>('production')
  const [joinRole, setJoinRole] = useState<ProjectRequestedRole>('1st AD')

  // Shared modals / actions
  const [projectAction, setProjectAction] = useState<string | null>(null)
  const [deleteProjectTarget, setDeleteProjectTarget] = useState<ProjectRecord | null>(null)
  const [showExcelImportModal, setShowExcelImportModal] = useState(false)

  const joinRequestsQ = useQuery({
    queryKey: ['project-join-requests'],
    queryFn: projectsService.getJoinRequests,
    enabled: Boolean(user),
    staleTime: 15_000,
  })

  const inviteInfoQ = useQuery({
    queryKey: ['project-invite-info', activeProjectId],
    queryFn: () => projectsService.getProjectInviteInfo(activeProjectId!),
    enabled: Boolean(activeProjectId) && !isPostOnly(projectMembers.find(member => member.projectId === activeProjectId)),
    staleTime: 60_000,
  })

  const joinRequests = useMemo(() => joinRequestsQ.data ?? [], [joinRequestsQ.data])
  const userId = user?.id ?? ''
  const ownedProjectIds = useMemo(
    () => new Set(projects.filter(p => p.ownerId === userId).map(p => p.id)),
    [projects, userId],
  )
  const membershipProjectIds = useMemo(
    () =>
      new Set(projectMembers.filter(m => m.userId === userId).map(m => m.projectId)),
    [projectMembers, userId],
  )
  const accessibleProjectIds = useMemo(
    () => Array.from(new Set([...Array.from(ownedProjectIds), ...Array.from(membershipProjectIds)])),
    [ownedProjectIds, membershipProjectIds],
  )

  const canReviewJoinRequests =
    ownedProjectIds.size > 0 ||
    projectMembers.some(m => m.accessRole === 'EP' || m.accessRole === 'LINE_PRODUCER')

  const pendingRequests = useMemo(
    () => joinRequests.filter(r => r.status === 'pending'),
    [joinRequests],
  )
  const myPendingRequests = useMemo(
    () => pendingRequests.filter(r => r.userId === userId),
    [pendingRequests, userId],
  )
  const incomingRequests = useMemo(
    () => pendingRequests.filter(r => r.userId !== userId),
    [pendingRequests, userId],
  )

  const reviewJoinRequestMutation = useMutation({
    mutationFn: ({
      requestId,
      status,
      roleRequested,
    }: {
      requestId: string
      status: 'approved' | 'rejected'
      roleRequested?: ProjectRequestedRole
    }) => projectsService.reviewJoinRequest(requestId, status, roleRequested),
    onSuccess: async () => {
      await invalidateProjectData(queryClient, { userId: user?.id })
      await joinRequestsQ.refetch()
    },
  })

  const withdrawJoinRequestMutation = useMutation({
    mutationFn: (requestId: string) => projectsService.withdrawJoinRequest(requestId),
    onSuccess: async () => {
      await joinRequestsQ.refetch()
    },
  })

  useEffect(() => {
    if (!user) return
    if (activeProjectId && accessibleProjectIds.includes(activeProjectId)) return
    const nextProject = projects.find(project => project.id === accessibleProjectIds[0]) ?? null
    setActiveProject(accessibleProjectIds[0] ?? null, nextProject?.currency ?? 'INR')
  }, [accessibleProjectIds, activeProjectId, projects, setActiveProject, user])

  const filteredProjects = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    return projects
      .filter(project => phaseFilter === 'all' || project.projectPhase === phaseFilter)
      .filter(project => {
        if (roleFilter === 'owner') return project.ownerId === userId
        if (roleFilter === 'crew') return project.ownerId !== userId
        return true
      })
      .filter(project => {
        if (!q) return true
        return [project.name, project.location, project.ownerName]
          .filter(Boolean)
          .some(val => String(val).toLowerCase().includes(q))
      })
  }, [projects, searchQuery, phaseFilter, roleFilter, userId])

  const safeProjectsPage = Math.max(
    1,
    Math.min(projectsPage, Math.max(1, Math.ceil(filteredProjects.length / projectsPageSize))),
  )
  const paginatedProjects = useMemo(() => {
    const start = (safeProjectsPage - 1) * projectsPageSize
    return filteredProjects.slice(start, start + projectsPageSize)
  }, [filteredProjects, safeProjectsPage, projectsPageSize])

  const safeRequestsPage = Math.max(
    1,
    Math.min(requestsPage, Math.max(1, Math.ceil(incomingRequests.length / requestsPageSize))),
  )
  const paginatedIncomingRequests = useMemo(() => {
    const start = (safeRequestsPage - 1) * requestsPageSize
    return incomingRequests.slice(start, start + requestsPageSize)
  }, [incomingRequests, safeRequestsPage, requestsPageSize])

  if (!user) return null
  if (isLoadingProjectContext) {
    return <PageLoader open message="Loading project access..." />
  }

  function projectUserFor(projectId: string) {
    return toProjectUser(user, projectMembers.find(member => member.projectId === projectId))
  }

  function openProject(projectId: string) {
    const project = projects.find(item => item.id === projectId) ?? null
    setActiveProject(projectId, project?.currency ?? 'INR')
    navigate(getDefaultWorkspacePath(projectUserFor(projectId), project?.projectPhase))
  }

  function openPlanning(projectId: string) {
    const project = projects.find(item => item.id === projectId) ?? null
    setActiveProject(projectId, project?.currency ?? 'INR')
    navigate(`/projects/${projectId}/planning`)
  }

  async function runProjectAction<T>(
    action: () => Promise<T>,
    options: {
      actionKey: string
      loadingMessage: string
      successMessage: string
      errorMessage: string
    },
  ) {
    setProjectAction(options.actionKey)
    showLoading(options.loadingMessage, { id: options.actionKey })

    try {
      const result = await action()
      showSuccess(options.successMessage, { id: options.actionKey })
      return result
    } catch (error) {
      showError(resolveErrorMessage(error, options.errorMessage), { id: options.actionKey })
      throw error
    } finally {
      setProjectAction(null)
    }
  }

  async function handleVerifyCode() {
    const token = extractInviteCode(joinCodeInput)
    if (token.length < 3) {
      setJoinLookupError('Enter a valid project code or invite link.')
      return
    }

    setIsVerifyingCode(true)
    setJoinLookupError(null)
    setAlreadyMemberProject(null)
    setAlreadyPendingProjectName(null)
    setPreviewProject(null)

    try {
      const preview = await projectsService.previewProject(token)
      const existingMember = projects.find(p => p.id === preview.id)
      if (existingMember || membershipProjectIds.has(preview.id) || ownedProjectIds.has(preview.id)) {
        setAlreadyMemberProject(existingMember ?? null)
        setJoinLookupError('You are already a member of this project.')
        return
      }

      const existingPending = myPendingRequests.find(r => r.projectId === preview.id)
      if (existingPending) {
        setAlreadyPendingProjectName(preview.name)
        setJoinLookupError('You already have a pending request for this project.')
        return
      }

      setPreviewProject(preview)
    } catch (error) {
      setJoinLookupError(resolveErrorMessage(error, 'Invalid or expired project code or link.'))
    } finally {
      setIsVerifyingCode(false)
    }
  }

  async function handleSubmitJoinRequest() {
    if (!previewProject) return
    const token = extractInviteCode(joinCodeInput)
    if (!token) return

    await runProjectAction(
      async () => {
        await projectsService.joinProject(token, joinRole, joinDepartment)
        setPreviewProject(null)
        setJoinCodeInput('')
        setJoinLookupError(null)
        await invalidateProjectData(queryClient, { userId: user?.id })
        await joinRequestsQ.refetch()
        setActiveTab('requests')
      },
      {
        actionKey: 'project-join',
        loadingMessage: 'Sending join request...',
        successMessage: 'Join request sent to the project producer.',
        errorMessage: 'Could not send join request.',
      },
    )
  }

  function handleConfirmDeleteProject() {
    if (!deleteProjectTarget) return
    void runProjectAction(
      async () => {
        const projectId = deleteProjectTarget.id
        await projectsService.deleteProject(projectId)
        setDeleteProjectTarget(null)
        await invalidateProjectData(queryClient, { projectId, userId: user?.id })
        if (activeProjectId === projectId) {
          setActiveProject(null, 'INR')
        }
      },
      {
        actionKey: `project-delete-${deleteProjectTarget.id}`,
        loadingMessage: 'Archiving project...',
        successMessage: 'Project archived.',
        errorMessage: 'Project could not be archived.',
      },
    )
  }

  async function handleCopyActiveInviteCode() {
    const code = inviteInfoQ.data?.projectCode
    if (!code) {
      showError('Select an active project first to copy its invite code.')
      return
    }
    try {
      await navigator.clipboard.writeText(code)
      showSuccess(`Project code ${code} copied!`)
    } catch {
      showError('Could not copy invite code.')
    }
  }

  const totalPendingRequestsCount = incomingRequests.length + myPendingRequests.length
  const joinRoleOptions = getRoleOptionsForDepartment(joinDepartment).map(opt => opt.id)

  const tabs: ModuleTabItem<WorkspaceTabId>[] = [
    {
      id: 'projects',
      label: 'My Projects',
      icon: FolderKanban,
      badge: projects.length,
    },
    {
      id: 'requests',
      label: 'Join Requests',
      icon: UserPlus,
      badge: totalPendingRequestsCount > 0 ? totalPendingRequestsCount : undefined,
    },
    {
      id: 'join-project',
      label: 'Join a Project',
      icon: KeyRound,
    },
  ]

  return (
    <div className="page-shell page-shell-narrow">
      <PageHeader
        eyebrow="WORKSPACE"
        title="Project Workspace"
        subtitle="Switch active productions, review access requests, or join a crew."
        actions={
          <>
            <button
              type="button"
              onClick={() => setShowExcelImportModal(true)}
              disabled={atProjectLimit}
              title={lockedTitle}
              className={FORM_BTN_SECONDARY}
            >
              {atProjectLimit ? <Lock className="h-4 w-4" strokeWidth={1.75} /> : <FileSpreadsheet className="h-4 w-4" strokeWidth={1.75} />}
              <span>Import Excel / CSV</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('join-project')}
              disabled={atProjectLimit}
              title={lockedTitle}
              className={FORM_BTN_SECONDARY}
            >
              {atProjectLimit ? <Lock className="h-4 w-4" strokeWidth={1.75} /> : <KeyRound className="h-4 w-4" strokeWidth={1.75} />}
              <span>Join with Code</span>
            </button>
            <button
              type="button"
              onClick={() => navigate('/projects/new/planning')}
              disabled={atProjectLimit}
              title={lockedTitle}
              className={FORM_BTN_PRIMARY}
            >
              {atProjectLimit ? <Lock className="h-4 w-4" strokeWidth={2} /> : <Plus className="h-4 w-4" strokeWidth={2} />}
              <span>New Project</span>
            </button>
          </>
        }
      />

      {atProjectLimit ? (
        <div role="status" className="mb-5 flex flex-wrap items-center justify-between gap-3 border-l-2 border-[color:var(--app-accent)] bg-[color:var(--app-surface-recessed)] px-4 py-3 text-[13px]">
          <p className="flex items-center gap-2 text-[color:var(--app-text)]">
            <Lock className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <span>
              <span className="font-semibold">Free plan: {projectQuota?.used} of {projectQuota?.limit} projects used, so creating and joining are locked.</span>{' '}
              <span className="text-[color:var(--app-text-secondary)]">Delete a project you own or ask a producer to remove you from one, or move to Enterprise for more.</span>
            </span>
          </p>
          <Link to="/contact" className={FORM_BTN_SECONDARY}>Contact us</Link>
        </div>
      ) : null}

      <ModuleTabs
        tabs={tabs}
        activeTab={activeTab}
        onChange={setActiveTab}
        ariaLabel="Project workspace tabs"
        idPrefix="projects-tab"
      />

      <section
        role="tabpanel"
        id={`projects-tab-panel-${activeTab}`}
        aria-labelledby={`projects-tab-${activeTab}`}
        className="pt-0.5"
      >
        {activeTab === 'projects' ? (
          <div className="space-y-4">
            {/* Compact Toolbar */}
            <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    { id: 'all', label: 'All' },
                    { id: 'planning', label: 'Planning' },
                    { id: 'pre_production', label: 'Pre-Production' },
                    { id: 'production', label: 'Production' },
                    { id: 'post_production', label: 'Post' },
                  ] as const
                ).map(pill => {
                  const active = phaseFilter === pill.id
                  return (
                    <button
                      key={pill.id}
                      type="button"
                      onClick={() => {
                        setPhaseFilter(pill.id)
                        setProjectsPage(1)
                      }}
                      className={cn(
                        'inline-flex h-8 items-center rounded-lg border px-2.5 text-[12px] font-medium transition-colors',
                        active
                          ? 'border-[color:var(--app-accent-soft-border)] bg-[color:var(--app-accent-soft)] text-[color:var(--app-accent-soft-text)]'
                          : 'border-[color:var(--app-border)] text-[color:var(--app-muted)] hover:border-[color:var(--app-border-strong)] hover:text-[color:var(--app-text)]',
                      )}
                    >
                      {pill.label}
                    </button>
                  )
                })}
              </div>

              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <div className="relative w-full sm:w-64">
                  <Search
                    className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[color:var(--app-muted)]"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  <input
                    value={searchQuery}
                    onChange={e => {
                      setSearchQuery(e.target.value)
                      setProjectsPage(1)
                    }}
                    placeholder="Search project, location..."
                    aria-label="Search projects"
                    className={cn(FORM_INPUT_CLASS, 'pl-8 pr-8')}
                  />
                  {searchQuery ? (
                    <button
                      type="button"
                      onClick={() => {
                        setSearchQuery('')
                        setProjectsPage(1)
                      }}
                      aria-label="Clear search"
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[color:var(--app-muted)] hover:text-[color:var(--app-text)]"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  ) : null}
                </div>

                <div className="w-full sm:w-36">
                  <AppSelect
                    value={roleFilter}
                    onChange={val => {
                      setRoleFilter(val as RoleFilter)
                      setProjectsPage(1)
                    }}
                    ariaLabel="Filter by membership role"
                    options={[
                      { value: 'all', label: 'All Roles' },
                      { value: 'owner', label: 'Owner' },
                      { value: 'crew', label: 'Crew' },
                    ]}
                  />
                </div>
              </div>
            </div>

            {filteredProjects.length === 0 ? (
              <div className="py-12 text-center">
                <EmptyState
                  icon="movie"
                  title={projects.length === 0 ? 'No projects in your workspace' : 'No matching productions'}
                  description={
                    projects.length === 0
                      ? 'Start a new production or join an existing crew using an invite code.'
                      : 'Try clearing your search or phase filters.'
                  }
                />
                {projects.length === 0 ? (
                  <div className="mt-4 flex flex-wrap justify-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => setActiveTab('join-project')}
                      className={FORM_BTN_SECONDARY}
                    >
                      Join with Code
                    </button>
                    <button
                      type="button"
                      onClick={() => navigate('/projects/new/planning')}
                      disabled={atProjectLimit}
                      title={lockedTitle}
                      className={FORM_BTN_PRIMARY}
                    >
                      {atProjectLimit ? <Lock className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
                      <span>New Project</span>
                    </button>
                  </div>
                ) : null}
              </div>
            ) : (
              <>
                <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
                  {paginatedProjects.map(project => {
                    const isOwner = project.ownerId === userId
                    const projectUser = projectUserFor(project.id)
                    const isCurrentActive = project.id === activeProjectId
                    const canPlan =
                      !project.budgetHidden &&
                      (isOwner || canManageProjectWorkflowClient(projectUser))

                    return (
                      <ProjectRowCard
                        key={project.id}
                        project={project}
                        isActive={isCurrentActive}
                        membershipLabel={isOwner ? 'Owner' : projectUser?.projectRoleTitle}
                        onActivate={() => {
                          setActiveProject(project.id, project.currency)
                          showSuccess(`Switched to ${project.name}`, { id: 'switch-project' })
                        }}
                        onOpen={() => openProject(project.id)}
                        onBudget={
                          !project.budgetHidden
                            ? () => {
                                setActiveProject(project.id, project.currency)
                                navigate('/settings?tab=budget')
                              }
                            : undefined
                        }
                        onSettings={canAccessRoute(projectUser, 'settings')
                          ? () => {
                              setActiveProject(project.id, project.currency)
                              navigate('/settings')
                            }
                          : undefined}
                        onPlanning={canPlan ? () => openPlanning(project.id) : undefined}
                        onDelete={isOwner ? () => setDeleteProjectTarget(project) : undefined}
                      />
                    )
                  })}
                </div>

                {filteredProjects.length > 6 ? (
                  <TablePagination
                    page={safeProjectsPage}
                    pageSize={projectsPageSize}
                    totalItems={filteredProjects.length}
                    pageSizeOptions={[6, 12, 24]}
                    onPageChange={setProjectsPage}
                    onPageSizeChange={size => {
                      setProjectsPageSize(size)
                      setProjectsPage(1)
                    }}
                    itemLabel="projects"
                  />
                ) : null}
              </>
            )}
          </div>
        ) : activeTab === 'requests' ? (
          totalPendingRequestsCount === 0 ? (
            <div className="py-12 text-center">
              <EmptyState
                icon="mark_email_unread"
                title="No pending join requests"
                description="Incoming crew access requests and your outgoing requests will appear here."
              />
              <div className="mt-4 flex flex-wrap justify-center gap-2.5">
                {activeProjectId && inviteInfoQ.data?.projectCode ? (
                  <button
                    type="button"
                    onClick={() => void handleCopyActiveInviteCode()}
                    className={FORM_BTN_SECONDARY}
                  >
                    <Copy className="h-3.5 w-3.5" />
                    <span>Copy Invite Code ({inviteInfoQ.data.projectCode})</span>
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={() => setActiveTab('join-project')}
                  disabled={atProjectLimit}
                  title={lockedTitle}
                  className={FORM_BTN_PRIMARY}
                >
                  {atProjectLimit ? <Lock className="h-3.5 w-3.5" /> : <KeyRound className="h-3.5 w-3.5" />}
                  <span>Join a Project</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-6">
              {canReviewJoinRequests && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="section-title">Incoming Crew Requests</h2>
                    <span className="rounded-md border border-[color:var(--app-border)] bg-[color:var(--app-surface-recessed)] px-2 py-0.5 text-[11px] font-medium tabular-nums text-[color:var(--app-muted)]">
                      {incomingRequests.length}
                    </span>
                  </div>

                  {incomingRequests.length === 0 ? (
                    <p className="py-4 text-[13px] text-[color:var(--app-muted)]">
                      No incoming requests awaiting your review.
                    </p>
                  ) : (
                    <>
                      <div className="overflow-x-auto">
                        <table className="w-full min-w-[740px] border-collapse text-left">
                          <thead>
                            <tr className={CANVAS_THEAD_ROW}>
                              <th className={CANVAS_TH}>Requester &amp; Email</th>
                              <th className={CANVAS_TH}>Target Project</th>
                              <th className={CANVAS_TH}>Assign Role</th>
                              <th className={CANVAS_TH}>Requested</th>
                              <th className={cn(CANVAS_TH, 'text-right')}>Actions</th>
                            </tr>
                          </thead>
                          <tbody>
                            {paginatedIncomingRequests.map(request => {
                              const targetProjectName =
                                projects.find(p => p.id === request.projectId)?.name ?? 'Project'
                              const assignedRole =
                                roleOverrides[request.id] ?? request.roleRequested
                              const isBusy = projectAction === `project-review-${request.id}`

                              return (
                                <tr key={request.id} className={CANVAS_ROW}>
                                  <td className="px-3 py-3 align-middle">
                                    <p className="text-[13.5px] font-medium text-[color:var(--app-text)]">
                                      {request.userName}
                                    </p>
                                    <p className="text-[12px] text-[color:var(--app-muted)]">
                                      {request.userEmail || 'Crew applicant'}
                                    </p>
                                  </td>
                                  <td className="px-3 py-3 align-middle text-[13px] text-[color:var(--app-text-secondary)]">
                                    {targetProjectName}
                                  </td>
                                  <td className="w-52 px-3 py-2.5 align-middle">
                                    <AppSelect
                                      value={assignedRole}
                                      onChange={val =>
                                        setRoleOverrides(prev => ({
                                          ...prev,
                                          [request.id]: val as ProjectRequestedRole,
                                        }))
                                      }
                                      ariaLabel={`Assign role for ${request.userName}`}
                                      disabled={isBusy}
                                      options={ASSIGNABLE_ROLES.map(r => ({
                                        value: r,
                                        label: r,
                                      }))}
                                    />
                                  </td>
                                  <td className="px-3 py-3 align-middle text-[12.5px] text-[color:var(--app-muted)]">
                                    {timeAgo(new Date(request.createdAt))}
                                  </td>
                                  <td className="px-3 py-3 text-right align-middle">
                                    <div className="inline-flex items-center justify-end gap-1.5">
                                      <button
                                        type="button"
                                        disabled={isBusy}
                                        onClick={() =>
                                          void runProjectAction(
                                            () =>
                                              reviewJoinRequestMutation.mutateAsync({
                                                requestId: request.id,
                                                status: 'approved',
                                                roleRequested: assignedRole,
                                              }),
                                            {
                                              actionKey: `project-review-${request.id}`,
                                              loadingMessage: 'Approving join request...',
                                              successMessage: `${request.userName} added as ${assignedRole}.`,
                                              errorMessage: 'Join request approval failed.',
                                            },
                                          )
                                        }
                                        className="inline-flex h-8 items-center gap-1 rounded-lg border border-emerald-500/35 bg-emerald-500/[0.08] px-2.5 text-xs font-medium text-emerald-700 transition-colors hover:bg-emerald-500/15 disabled:opacity-50 dark:text-emerald-300"
                                      >
                                        <Check className="h-3.5 w-3.5" />
                                        <span>Approve</span>
                                      </button>
                                      <button
                                        type="button"
                                        disabled={isBusy}
                                        onClick={() => setDeclineTarget(request)}
                                        className="inline-flex h-8 items-center rounded-lg border border-red-500/25 px-2.5 text-xs font-medium text-red-600 transition-colors hover:border-red-500/45 hover:bg-red-500/10 disabled:opacity-50 dark:text-red-400"
                                      >
                                        Decline
                                      </button>
                                    </div>
                                  </td>
                                </tr>
                              )
                            })}
                          </tbody>
                        </table>
                      </div>

                      <TablePagination
                        page={safeRequestsPage}
                        pageSize={requestsPageSize}
                        totalItems={incomingRequests.length}
                        onPageChange={setRequestsPage}
                        onPageSizeChange={size => {
                          setRequestsPageSize(size)
                          setRequestsPage(1)
                        }}
                        itemLabel="requests"
                      />
                    </>
                  )}
                </div>
              )}

              {myPendingRequests.length > 0 && (
                <>
                  {canReviewJoinRequests && <TaperedDivider />}
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <h2 className="section-title">My Sent Requests</h2>
                      <span className="rounded-md border border-[color:var(--app-border)] bg-[color:var(--app-surface-recessed)] px-2 py-0.5 text-[11px] font-medium tabular-nums text-[color:var(--app-muted)]">
                        {myPendingRequests.length}
                      </span>
                    </div>

                    <div className="divide-y divide-[color:var(--app-hairline)] border-y border-[color:var(--app-border)]">
                      {myPendingRequests.map(request => (
                        <div
                          key={request.id}
                          className="flex flex-wrap items-center justify-between gap-3 py-3"
                        >
                          <div className="min-w-0">
                            <p className="text-[13.5px] font-semibold text-[color:var(--app-text)]">
                              {request.projectDetails?.name ?? 'Project'}
                            </p>
                            <p className="mt-0.5 text-[12.5px] text-[color:var(--app-muted)]">
                              Requested Role: {request.roleRequested} · Pending Producer Approval · Sent{' '}
                              {formatDate(request.createdAt)}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => setWithdrawTarget(request)}
                            disabled={projectAction === `withdraw-${request.id}`}
                            className="inline-flex h-8 items-center rounded-lg border border-red-500/25 px-3 text-xs font-medium text-red-600 transition-colors hover:border-red-500/45 hover:bg-red-500/10 dark:text-red-400"
                          >
                            Withdraw
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                </>
              )}
            </div>
          )
        ) : atProjectLimit ? (
          <EmptyState
            icon="lock"
            title="Joining is locked on the Free plan"
            description={`You're already in ${projectQuota?.used} of ${projectQuota?.limit} projects. Make room first, or contact us about Enterprise.`}
          />
        ) : (
          /* Tab 3: Join a Project */
          <div className="max-w-2xl space-y-5">
            <div>
              <h2 className="section-title">Join an Existing Production</h2>
              <p className="mt-0.5 text-[13px] text-[color:var(--app-muted)]">
                Enter the project code or invite link shared by your Executive or Line Producer.
              </p>
            </div>

            <div className="space-y-2">
              <label
                htmlFor="join-project-code"
                className="block text-xs font-medium text-[color:var(--app-text-secondary)]"
              >
                Project Code or Invite Link
              </label>
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <input
                  id="join-project-code"
                  type="text"
                  value={joinCodeInput}
                  onChange={e => {
                    setJoinCodeInput(e.target.value)
                    setJoinLookupError(null)
                    setAlreadyMemberProject(null)
                    setAlreadyPendingProjectName(null)
                  }}
                  onKeyDown={e => {
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      void handleVerifyCode()
                    }
                  }}
                  placeholder="e.g., 8594DBAA or https://app.prodsync.com/join/..."
                  disabled={isVerifyingCode}
                  className={cn(FORM_INPUT_CLASS, 'flex-1 font-mono')}
                />
                <button
                  type="button"
                  onClick={() => void handleVerifyCode()}
                  disabled={isVerifyingCode || extractInviteCode(joinCodeInput).length < 3}
                  className={cn(FORM_BTN_PRIMARY, 'shrink-0')}
                >
                  {isVerifyingCode ? 'Verifying...' : 'Verify Code'}
                </button>
              </div>
            </div>

            {/* Inline Edge-Case Feedback */}
            {joinLookupError ? (
              <div
                role="alert"
                className="flex flex-wrap items-center justify-between gap-3 border-l-2 border-warn-fill bg-warn-fill/[0.08] px-4 py-3 text-[13px] text-[color:var(--app-text)]"
              >
                <div>
                  <p className="font-medium">{joinLookupError}</p>
                  {alreadyPendingProjectName ? (
                    <p className="mt-0.5 text-xs text-[color:var(--app-muted)]">
                      {alreadyPendingProjectName} is awaiting producer review under Join Requests.
                    </p>
                  ) : null}
                </div>
                {alreadyMemberProject ? (
                  <button
                    type="button"
                    onClick={() => openProject(alreadyMemberProject.id)}
                    className={cn(FORM_BTN_PRIMARY, 'h-8 px-3 text-xs')}
                  >
                    <span>Open Project</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                ) : alreadyPendingProjectName ? (
                  <button
                    type="button"
                    onClick={() => setActiveTab('requests')}
                    className={cn(FORM_BTN_SECONDARY, 'h-8 px-3 text-xs')}
                  >
                    View Request
                  </button>
                ) : null}
              </div>
            ) : null}

            {/* 2-Step Verification Preview Strip */}
            {previewProject ? (
              <div className="space-y-4 border-l-2 border-[color:var(--app-accent)] bg-[color:var(--app-surface-recessed)] p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-[color:var(--app-accent-soft-text)]">
                      Verified Project Preview
                    </p>
                    <h3 className="mt-0.5 text-base font-semibold text-[color:var(--app-text)]">
                      {previewProject.name}
                    </h3>
                    <p className="mt-0.5 text-[12.5px] text-[color:var(--app-muted)]">
                      {previewProject.location || 'Location pending'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setPreviewProject(null)}
                    className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-xs text-[color:var(--app-muted)] hover:text-[color:var(--app-text)]"
                  >
                    <X className="h-3.5 w-3.5" />
                    Clear
                  </button>
                </div>

                <div className="grid grid-cols-3 gap-3 border-y border-[color:var(--app-border)] py-2.5 text-[13px]">
                  <div>
                    <p className="text-[10.5px] uppercase tracking-wider text-[color:var(--app-muted)]">
                      Phase
                    </p>
                    <p className="mt-0.5 font-medium text-[color:var(--app-text)]">
                      {previewProject.projectPhase
                        ? formatProjectPhase(previewProject.projectPhase)
                        : previewProject.status}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10.5px] uppercase tracking-wider text-[color:var(--app-muted)]">
                      Project Owner
                    </p>
                    <p className="mt-0.5 truncate font-medium text-[color:var(--app-text)]">
                      {previewProject.ownerName ?? 'Producer'}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10.5px] uppercase tracking-wider text-[color:var(--app-muted)]">
                      Active Crew
                    </p>
                    <p className="mt-0.5 font-medium tabular-nums text-[color:var(--app-text)]">
                      {previewProject.activeCrew} members
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-[color:var(--app-text-secondary)]">
                      Requested Department
                    </label>
                    <AppSelect
                      value={joinDepartment}
                      onChange={val => {
                        const dept = val as ProjectDepartment
                        setJoinDepartment(dept)
                        setJoinRole(getRoleOptionsForDepartment(dept)[0].id)
                      }}
                      ariaLabel="Requested Department"
                      options={DEPARTMENTS.map(d => ({ value: d.id, label: d.label }))}
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-[color:var(--app-text-secondary)]">
                      Requested Role
                    </label>
                    <AppSelect
                      value={joinRole}
                      onChange={val => setJoinRole(val as ProjectRequestedRole)}
                      ariaLabel="Requested Role"
                      options={joinRoleOptions.map(role => ({ value: role, label: role }))}
                    />
                  </div>
                </div>

                <div className="flex justify-end pt-1">
                  <button
                    type="button"
                    disabled={projectAction === 'project-join'}
                    onClick={() => void handleSubmitJoinRequest()}
                    className={FORM_BTN_PRIMARY}
                  >
                    {projectAction === 'project-join' ? 'Sending...' : 'Send Join Request'}
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        )}
      </section>

      {/* Archive / Delete Project Confirmation */}
      <ConfirmAppModal
        open={Boolean(deleteProjectTarget)}
        onClose={() => setDeleteProjectTarget(null)}
        title="Archive Project"
        message={`Archive "${deleteProjectTarget?.name ?? ''}" and remove it from active workspaces?`}
        confirmLabel="Archive Project"
        tone="danger"
        isSubmitting={Boolean(
          deleteProjectTarget && projectAction === `project-delete-${deleteProjectTarget.id}`,
        )}
        onConfirm={handleConfirmDeleteProject}
      />

      {/* Decline Incoming Join Request Confirmation */}
      <ConfirmAppModal
        open={Boolean(declineTarget)}
        onClose={() => setDeclineTarget(null)}
        title="Decline Join Request"
        message={`Decline ${declineTarget?.userName ?? 'this applicant'}'s request to join as ${declineTarget?.roleRequested ?? 'crew'}?`}
        confirmLabel="Decline Request"
        tone="danger"
        isSubmitting={Boolean(
          declineTarget && projectAction === `project-review-${declineTarget.id}`,
        )}
        onConfirm={() => {
          if (!declineTarget) return
          const target = declineTarget
          void runProjectAction(
            () =>
              reviewJoinRequestMutation.mutateAsync({
                requestId: target.id,
                status: 'rejected',
              }),
            {
              actionKey: `project-review-${target.id}`,
              loadingMessage: 'Declining join request...',
              successMessage: 'Join request declined.',
              errorMessage: 'Could not decline join request.',
            },
          ).then(() => setDeclineTarget(null))
        }}
      />

      {/* Withdraw Outgoing Request Confirmation */}
      <ConfirmAppModal
        open={Boolean(withdrawTarget)}
        onClose={() => setWithdrawTarget(null)}
        title="Withdraw Join Request"
        message={`Withdraw your pending request for "${withdrawTarget?.projectDetails?.name ?? 'this project'}"?`}
        confirmLabel="Withdraw"
        tone="danger"
        isSubmitting={Boolean(withdrawTarget && projectAction === `withdraw-${withdrawTarget.id}`)}
        onConfirm={() => {
          if (!withdrawTarget) return
          const target = withdrawTarget
          void runProjectAction(() => withdrawJoinRequestMutation.mutateAsync(target.id), {
            actionKey: `withdraw-${target.id}`,
            loadingMessage: 'Withdrawing request...',
            successMessage: 'Join request withdrawn.',
            errorMessage: 'Could not withdraw join request.',
          }).then(() => setWithdrawTarget(null))
        }}
      />

      <ExcelBudgetImportModal
        open={showExcelImportModal}
        onClose={() => setShowExcelImportModal(false)}
        onImported={async ({ projectId, currency }) => {
          await invalidateProjectData(queryClient, { projectId, userId: user?.id })
          setActiveProject(projectId, currency ?? 'INR')
          navigate(`/projects/${projectId}/planning`)
        }}
      />
    </div>
  )
}

function ProjectRowCard({
  project,
  isActive,
  membershipLabel,
  onActivate,
  onOpen,
  onBudget,
  onSettings,
  onPlanning,
  onDelete,
}: {
  project: ProjectRecord
  isActive: boolean
  membershipLabel?: string
  onActivate: () => void
  onOpen: () => void
  onBudget?: () => void
  onSettings?: () => void
  onPlanning?: () => void
  onDelete?: () => void
}) {
  // The server leaves the head count out for people who are only in Post Production.
  const crewHidden = project.budgetHidden && project.activeCrew === 0
  const planningLabel =
    project.projectPhase !== 'planning' || project.progressPercent >= 100
      ? 'Edit Planning'
      : project.progressPercent > 0
        ? 'Continue Planning'
        : 'Start Planning'

  const progressWidth = Math.max(0, Math.min(project.progressPercent, 100))

  return (
    <article
      className={cn(
        'flex flex-col justify-between border-y border-[color:var(--app-border)] p-4 transition-colors',
        isActive
          ? 'border-l-2 border-l-[color:var(--app-accent)] bg-[color:var(--app-surface-recessed)]'
          : 'hover:bg-[color:var(--app-surface-hover)]',
      )}
    >
      <div>
        {/* Eyebrow + Switch */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] font-medium uppercase tracking-[0.14em] text-[color:var(--app-muted)]">
            {formatProjectPhase(project.projectPhase)} · {project.currency}
          </span>

          <div className="flex items-center gap-1.5">
            {membershipLabel ? (
              <span className="rounded-md bg-[color:var(--app-surface-recessed)] px-2 py-0.5 text-[11px] font-medium text-[color:var(--app-text-secondary)]">
                {membershipLabel}
              </span>
            ) : null}
            {isActive ? (
              <StatusBadge variant="active" />
            ) : (
              <button
                type="button"
                onClick={onActivate}
                className="rounded-md border border-[color:var(--app-border)] px-2 py-0.5 text-[11px] font-medium text-[color:var(--app-muted)] transition-colors hover:border-[color:var(--app-border-strong)] hover:text-[color:var(--app-text)]"
              >
                Switch
              </button>
            )}
          </div>
        </div>

        {/* Title & Location */}
        <div className="mt-2 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="truncate text-[15px] font-semibold tracking-tight text-[color:var(--app-text)]">
              {project.name}
            </h3>
            <p className="mt-0.5 truncate text-[12.5px] text-[color:var(--app-muted)]">
              {project.location?.trim() ? project.location : 'Location pending'} ·{' '}
              {formatDate(project.startDate)} – {formatDate(project.endDate)}
            </p>
          </div>
          {onDelete ? (
            <button
              type="button"
              onClick={onDelete}
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[color:var(--app-muted)] transition-colors hover:bg-red-500/10 hover:text-red-500"
              aria-label={`Archive ${project.name}`}
              title="Archive project"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          ) : null}
        </div>

        <TaperedDivider className="my-3" />

        {/* Inline Hairline Metric Strip */}
        <div
          className={cn(
            'grid gap-3 divide-x divide-[color:var(--app-hairline)]',
            crewHidden ? 'grid-cols-1' : project.budgetHidden ? 'grid-cols-2' : 'grid-cols-3',
          )}
        >
          {!project.budgetHidden ? (
            <div className="flex min-w-0 flex-col justify-between pr-2">
              <span className="truncate text-[10.5px] font-medium uppercase tracking-[0.12em] text-[color:var(--app-muted)]">
                Budget
              </span>
              <span className="mt-1 truncate text-[13.5px] font-semibold tabular-nums text-[color:var(--app-text)]">
                {formatCurrency(project.budgetUSD, project.currency)}
              </span>
            </div>
          ) : null}

          {crewHidden ? null : (
            <div className={cn('flex min-w-0 flex-col justify-between', !project.budgetHidden && 'px-3')}>
              <span className="truncate text-[10.5px] font-medium uppercase tracking-[0.12em] text-[color:var(--app-muted)]">
                Crew
              </span>
              <span className="mt-1 truncate text-[13.5px] font-semibold tabular-nums text-[color:var(--app-text)]">
                {project.activeCrew} {project.activeCrew === 1 ? 'member' : 'members'}
              </span>
            </div>
          )}

          <div className={cn('flex min-w-0 flex-col justify-between', !crewHidden && 'pl-3')}>
            <div className="flex items-center justify-between gap-1">
              <span className="truncate text-[10.5px] font-medium uppercase tracking-[0.12em] text-[color:var(--app-muted)]">
                Progress
              </span>
              <span
                className={cn(
                  'text-xs font-semibold tabular-nums',
                  project.isOverBudget ? 'text-red-500' : 'text-[color:var(--app-text)]',
                )}
              >
                {project.progressPercent}%
              </span>
            </div>
            <div className="mt-2 h-[3px] w-full overflow-hidden rounded-full bg-[color:var(--app-hairline)]">
              <div
                className={cn(
                  'h-full rounded-full transition-[width] duration-200',
                  project.isOverBudget ? 'bg-red-500' : 'bg-[color:var(--app-accent)]',
                )}
                style={{ width: `${progressWidth}%` }}
              />
            </div>
          </div>
        </div>

        <div className="mt-3">
          <ProjectPhaseControl project={project} compact />
        </div>
      </div>

      <div>
        <TaperedDivider className="my-3" />

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={onOpen}
            className="btn-primary h-8 px-3 text-xs"
          >
            <span>Open Dashboard</span>
            <ArrowUpRight className="h-3.5 w-3.5" />
          </button>
          {onBudget ? (
            <button
              type="button"
              onClick={onBudget}
              className="btn-soft h-8 px-2.5 text-xs"
            >
              <Wallet className="h-3.5 w-3.5" />
              <span>Budget</span>
            </button>
          ) : null}
          {onSettings ? (
            <button
              type="button"
              onClick={onSettings}
              className="btn-soft h-8 px-2.5 text-xs"
            >
              <Settings2 className="h-3.5 w-3.5" />
              <span>Settings</span>
            </button>
          ) : null}
          {onPlanning ? (
            <button
              type="button"
              onClick={onPlanning}
              className="btn-soft h-8 px-2.5 text-xs"
            >
              <Compass className="h-3.5 w-3.5" />
              <span>{planningLabel}</span>
            </button>
          ) : null}
        </div>
      </div>
    </article>
  )
}
