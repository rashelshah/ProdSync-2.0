import { useEffect, useState, type ReactNode } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { ArrowUpRight, FileSpreadsheet, Plus, Settings2, Trash2, Wallet, X } from 'lucide-react'
import { PageHeader } from '@/components/shared/PageHeader'
import { Surface } from '@/components/shared/Surface'
import { TaperedDivider } from '@/components/shared/TaperedDivider'
import { ProjectPhaseControl } from '@/components/project/ProjectPhaseControl'
import { ExcelBudgetImportModal } from '@/modules/projects/components/ExcelBudgetImportModal'
import { EmptyState, PageLoader } from '@/components/system/SystemStates'
import { invalidateProjectData } from '@/context/project-sync'
import { toProjectUser } from '@/features/auth/access-rules'
import { getRoleOptionsForDepartment } from '@/features/auth/onboarding'
import { useAuthStore } from '@/features/auth/auth.store'
import { useResolvedProjectContext } from '@/features/projects/useResolvedProjectContext'
import { useProjectsStore } from '@/features/projects/projects.store'
import { canManageProjectWorkflowClient, formatProjectPhase, getDefaultWorkspacePath } from '@/features/workflow/projectWorkflow'
import { resolveErrorMessage, showError, showLoading, showSuccess } from '@/lib/toast'
import { projectsService, type ProjectPreview } from '@/services/projects.service'
import { cn, formatCurrency, formatDate, timeAgo } from '@/utils'
import type { ProjectDepartment, ProjectJoinRequest, ProjectRecord, ProjectRequestedRole, ProjectStage } from '@/types'

const DEPARTMENTS: { id: ProjectDepartment; label: string }[] = [
  { id: 'camera', label: 'Camera' },
  { id: 'art', label: 'Art' },
  { id: 'transport', label: 'Transport' },
  { id: 'production', label: 'Production' },
  { id: 'wardrobe', label: 'Wardrobe' },
  { id: 'post', label: 'Post' },
  { id: 'actors', label: 'Actor & Juniors' },
]

const statusTone: Record<ProjectStage, string> = {
  'pre-production': 'bg-zinc-100 text-zinc-700 dark:bg-white/[0.06] dark:text-zinc-300',
  shooting: 'bg-orange-500/15 text-orange-600 dark:text-orange-400',
  post: 'bg-zinc-200/80 text-zinc-800 dark:bg-white/[0.1] dark:text-zinc-200',
}

export function ProjectsView() {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const user = useAuthStore(state => state.user)
  const setActiveProject = useProjectsStore(state => state.setActiveProject)
  const { projects, projectMembers, activeProjectId, isLoadingProjectContext } = useResolvedProjectContext()
  const [joinCodeInput, setJoinCodeInput] = useState('')
  const [previewProject, setPreviewProject] = useState<ProjectPreview | null>(null)
  const [isVerifyingCode, setIsVerifyingCode] = useState(false)
  const [showJoinModal, setShowJoinModal] = useState(false)
  const [joinDepartment, setJoinDepartment] = useState<ProjectDepartment>('production')
  const [joinRole, setJoinRole] = useState<ProjectRequestedRole>('1st AD')

  const joinRequestsQ = useQuery({
    queryKey: ['project-join-requests'],
    queryFn: projectsService.getJoinRequests,
    enabled: Boolean(user),
    staleTime: 15_000,
  })
  const joinRequests = joinRequestsQ.data ?? []

  const [projectAction, setProjectAction] = useState<string | null>(null)
  const [deleteProjectTarget, setDeleteProjectTarget] = useState<ProjectRecord | null>(null)
  const [showExcelImportModal, setShowExcelImportModal] = useState(false)

  const userId = user?.id ?? ''
  const ownedProjects = projects.filter(project => project.ownerId === userId)
  const membershipProjectIds = new Set(projectMembers.filter(member => member.userId === userId).map(member => member.projectId))
  const accessibleProjectIds = Array.from(new Set([...ownedProjects.map(project => project.id), ...Array.from(membershipProjectIds)]))
  const joinRoleOptions = getRoleOptionsForDepartment(joinDepartment).map(option => option.id)
  // Shown to anyone who can review join requests on at least one project; the server scopes the list.
  const canReviewJoinRequests = ownedProjects.length > 0
    || projectMembers.some(member => member.accessRole === 'EP' || member.accessRole === 'LINE_PRODUCER')
  const pendingRequests = joinRequests.filter(request => request.status === 'pending')
  const myPendingRequests = pendingRequests.filter(request => request.userId === userId)
  const requestsToReview = pendingRequests.filter(request => request.userId !== userId)

  async function verifyProjectCode(code: string) {
    if (!code.trim()) return
    setIsVerifyingCode(true)
    try {
      // Basic check if it's a full URL
      const upperCode = code.toUpperCase()
      const token = upperCode.includes('/JOIN/') ? upperCode.split('/JOIN/')[1].trim() : code.trim()
      const preview = await projectsService.previewProject(token)
      if (preview) {
        setPreviewProject(preview)
        // If they're already a member, we handle it
        if (membershipProjectIds.has(preview.id)) {
           showError('You are already a member of this project.', { id: 'join-code' })
           setPreviewProject(null)
           setJoinCodeInput('')
        }
      }
    } catch (err: unknown) {
      showError(resolveErrorMessage(err, 'Invalid or expired project code'), { id: 'join-code' })
      setPreviewProject(null)
    } finally {
      setIsVerifyingCode(false)
    }
  }

  async function performJoin() {
    if (!previewProject) return

    void runProjectAction(
      async () => {
        const upperCode = joinCodeInput.toUpperCase()
        const token = upperCode.includes('/JOIN/') ? upperCode.split('/JOIN/')[1].trim() : joinCodeInput.trim()
        const joined = await projectsService.joinProject(token, joinRole, joinDepartment)
        setShowJoinModal(false)
        setPreviewProject(null)
        setJoinCodeInput('')
        await invalidateProjectData(queryClient, { userId: user?.id })
        await joinRequestsQ.refetch()
        return joined
      },
      {
        actionKey: 'project-join',
        loadingMessage: 'Sending join request...',
        successMessage: 'Request sent. You get access once a producer approves it.',
        errorMessage: 'Could not join project at this time.',
      }
    )
  }

  const reviewJoinRequestMutation = useMutation({
    mutationFn: ({ requestId, status }: { requestId: string; status: 'approved' | 'rejected' }) =>
      projectsService.reviewJoinRequest(requestId, status),
    onSuccess: async () => {
      await invalidateProjectData(queryClient, { userId: user?.id })
    },
  })

  useEffect(() => {
    if (!user) return
    if (activeProjectId && accessibleProjectIds.includes(activeProjectId)) return
    const nextProject = projects.find(project => project.id === accessibleProjectIds[0]) ?? null
    setActiveProject(accessibleProjectIds[0] ?? null, nextProject?.currency ?? 'INR')
  }, [accessibleProjectIds, activeProjectId, projects, setActiveProject, user])

  if (!user) return null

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

  function openPlanning(projectId: string) {
    const project = projects.find(item => item.id === projectId) ?? null
    setActiveProject(projectId, project?.currency ?? 'INR')
    navigate(`/projects/${projectId}/planning`)
  }

  function startPlanning() {
    navigate('/projects/new/planning')
  }

  function openProject(projectId: string) {
    const project = projects.find(item => item.id === projectId) ?? null
    setActiveProject(projectId, project?.currency ?? 'INR')
    navigate(getDefaultWorkspacePath(projectUserFor(projectId), project?.projectPhase))
  }

  function projectUserFor(projectId: string) {
    return toProjectUser(user, projectMembers.find(member => member.projectId === projectId))
  }

  function confirmDeleteProject() {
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
        navigate('/projects')
      },
      {
        actionKey: `project-delete-${deleteProjectTarget.id}`,
        loadingMessage: 'Deleting project...',
        successMessage: 'Project deleted successfully.',
        errorMessage: 'Project could not be deleted.',
      },
    )
  }

  if (isLoadingProjectContext) {
    return <PageLoader open message="Loading project access..." />
  }

  return (
    <div className="page-shell page-shell-narrow">
      <PageHeader
        eyebrow="Workspace"
        title="Projects Hub"
        subtitle="Switch active productions or start a new project."
        actions={
          <>
            <button onClick={() => setShowExcelImportModal(true)} className="btn-soft">
              <FileSpreadsheet className="h-4 w-4" strokeWidth={1.75} />
              Import Excel / CSV
            </button>
            <button onClick={startPlanning} className="btn-primary">
              <Plus className="h-4 w-4" strokeWidth={2} />
              New Project
            </button>
          </>
        }
      />

      <TaperedDivider />

      <div className="space-y-6">
        {(accessibleProjectIds.length > 0 || myPendingRequests.length > 0) && (
          <section className="space-y-4">
            <div className="flex items-center justify-between gap-4">
              <h2 className="section-title">Your Projects</h2>
              <span className="text-xs font-medium text-zinc-500 dark:text-zinc-400 tabular-nums">
                {projects.length} {projects.length === 1 ? 'production' : 'productions'}
              </span>
            </div>

            <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
              {projects.map(project => {
                const isOwner = project.ownerId === userId
                const projectUser = projectUserFor(project.id)
                const isCurrentActive = project.id === activeProjectId
                const canPlan = !project.budgetHidden && (isOwner || canManageProjectWorkflowClient(projectUser))

                return (
                  <ProjectCard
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
                    onSettings={() => {
                      setActiveProject(project.id, project.currency)
                      navigate('/settings')
                    }}
                    onPlanning={canPlan ? () => openPlanning(project.id) : undefined}
                    onDelete={isOwner ? () => setDeleteProjectTarget(project) : undefined}
                  />
                )
              })}
              {myPendingRequests.map(request => (
                <Surface key={request.id} variant="raised" padding="md">
                  <div className="inline-flex rounded-md bg-zinc-100 px-2 py-0.5 text-[11px] font-medium uppercase tracking-[0.14em] text-zinc-600 dark:bg-white/[0.06] dark:text-zinc-300">
                    Pending approval
                  </div>
                  <h3 className="mt-3 text-base font-semibold tracking-tight text-zinc-900 dark:text-white">
                    {request.projectDetails?.name ?? 'Project'}
                  </h3>
                  <p className="mt-1.5 text-[13px] text-zinc-500 dark:text-zinc-400">
                    Requested role: {request.roleRequested}. Waiting for producer approval.
                  </p>
                </Surface>
              ))}
            </div>
          </section>
        )}

        {canReviewJoinRequests && (
          <>
            <TaperedDivider />
            <section className="space-y-4">
              <div className="flex items-center justify-between gap-4">
                <h2 className="section-title">Pending Join Requests</h2>
                <span className="text-xs font-medium text-zinc-500 dark:text-zinc-400 tabular-nums">
                  {requestsToReview.length}
                </span>
              </div>

              <Surface variant="raised" padding="none" className="overflow-hidden">
                {requestsToReview.length === 0 ? (
                  <div className="p-6">
                    <EmptyState
                      icon="mark_email_unread"
                      title="No pending requests"
                      description="Crew and department lead access requests will appear here."
                    />
                  </div>
                ) : (
                  <div className="divide-y divide-zinc-200/70 dark:divide-zinc-800/80">
                    {requestsToReview.map(request => (
                      <JoinRequestRow
                        key={request.id}
                        request={request}
                        projectName={projects.find(project => project.id === request.projectId)?.name ?? 'Project'}
                        onApprove={() => {
                          void runProjectAction(
                            () => reviewJoinRequestMutation.mutateAsync({ requestId: request.id, status: 'approved' }),
                            {
                              actionKey: `project-review-${request.id}`,
                              loadingMessage: 'Approving join request...',
                              successMessage: 'Approved successfully',
                              errorMessage: 'Join request approval failed.',
                            },
                          )
                        }}
                        onReject={() => {
                          void runProjectAction(
                            () => reviewJoinRequestMutation.mutateAsync({ requestId: request.id, status: 'rejected' }),
                            {
                              actionKey: `project-review-${request.id}`,
                              loadingMessage: 'Flagging join request...',
                              successMessage: 'Request flagged',
                              errorMessage: 'Join request could not be flagged.',
                            },
                          )
                        }}
                        isBusy={projectAction === `project-review-${request.id}`}
                      />
                    ))}
                  </div>
                )}
              </Surface>
            </section>
          </>
        )}

        <TaperedDivider />

        <section className="space-y-4">
          <div className="flex items-center justify-between gap-4">
            <h2 className="section-title">Join a Project</h2>
          </div>

          {previewProject ? (
            <ProjectPreviewCard
              preview={previewProject}
              onJoin={() => setShowJoinModal(true)}
              onCancel={() => {
                setPreviewProject(null)
                setJoinCodeInput('')
              }}
            />
          ) : (
            <Surface variant={accessibleProjectIds.length === 0 ? 'muted' : 'raised'} padding="md">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className="text-sm font-medium text-zinc-900 dark:text-white">Enter project code or invite link</p>
                  <p className="mt-0.5 text-[13px] text-zinc-500 dark:text-zinc-400">Paste a project code shared by your producer to request crew access.</p>
                </div>

                <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:items-center">
                  <input
                    value={joinCodeInput}
                    onChange={e => setJoinCodeInput(e.target.value.toUpperCase())}
                    placeholder="PROJECT-CODE"
                    className="h-9 w-full rounded-lg border border-zinc-200 bg-zinc-50 px-3 font-mono text-[13px] uppercase tracking-wider text-zinc-900 outline-none transition-colors focus:border-orange-500 disabled:opacity-50 dark:border-zinc-800 dark:bg-zinc-950 dark:text-white sm:w-56"
                    disabled={isVerifyingCode}
                    autoFocus={accessibleProjectIds.length === 0}
                  />
                  <button
                    onClick={() => verifyProjectCode(joinCodeInput)}
                    disabled={isVerifyingCode || joinCodeInput.trim().length < 3}
                    className="btn-primary shrink-0"
                  >
                    {isVerifyingCode ? <span className="ui-spinner" /> : null}
                    {isVerifyingCode ? 'Verifying...' : 'Verify Code'}
                  </button>
                </div>
              </div>
            </Surface>
          )}
        </section>
      </div>

      {deleteProjectTarget && (
        <ModalShell title="Delete Project" onClose={() => setDeleteProjectTarget(null)}>
          <div className="space-y-4">
            <div className="rounded-lg border border-red-200 bg-red-50 p-3.5 dark:border-red-500/20 dark:bg-red-500/10">
              <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-red-600 dark:text-red-300">Permanent Deletion</p>
              <p className="mt-1 text-sm font-semibold text-zinc-900 dark:text-white">{deleteProjectTarget.name}</p>
              <p className="mt-1.5 text-[13px] leading-relaxed text-zinc-600 dark:text-zinc-300">
                Permanently remove this project from the workspace? This action cannot be undone.
              </p>
            </div>
            <div className="flex flex-wrap justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setDeleteProjectTarget(null)}
                className="btn-ghost"
                disabled={projectAction === `project-delete-${deleteProjectTarget.id}`}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmDeleteProject}
                className="btn-danger"
                disabled={projectAction === `project-delete-${deleteProjectTarget.id}`}
              >
                {projectAction === `project-delete-${deleteProjectTarget.id}` ? <span className="ui-spinner" /> : null}
                {projectAction === `project-delete-${deleteProjectTarget.id}` ? 'Deleting...' : 'Delete Project'}
              </button>
            </div>
          </div>
        </ModalShell>
      )}

      {showJoinModal && previewProject && (
        <ModalShell title={`Join ${previewProject.name}`} onClose={() => setShowJoinModal(false)}>
          <div className="space-y-4">
            <div className="border-b border-zinc-200/80 pb-3 dark:border-zinc-800">
              <p className="text-sm font-semibold text-zinc-900 dark:text-white">{previewProject.name}</p>
              <p className="mt-0.5 text-[13px] text-zinc-500 dark:text-zinc-400">{previewProject.location || 'Location pending'} · {previewProject.status}</p>
            </div>

            <label className="grid gap-1.5">
              <span className="text-[11px] font-medium uppercase tracking-[0.14em] text-zinc-500 dark:text-zinc-400">Department</span>
              <select
                value={joinDepartment}
                onChange={event => {
                  const dept = event.target.value as ProjectDepartment
                  setJoinDepartment(dept)
                  setJoinRole(getRoleOptionsForDepartment(dept)[0].id)
                }}
                className="project-modal-select"
              >
                {DEPARTMENTS.map(dept => (
                  <option key={dept.id} value={dept.id}>{dept.label}</option>
                ))}
              </select>
            </label>

            <label className="grid gap-1.5">
              <span className="text-[11px] font-medium uppercase tracking-[0.14em] text-zinc-500 dark:text-zinc-400">Role</span>
              <select value={joinRole} onChange={event => setJoinRole(event.target.value as ProjectRequestedRole)} className="project-modal-select">
                {joinRoleOptions.map(role => (
                  <option key={role} value={role}>{role}</option>
                ))}
              </select>
            </label>
          </div>

          <div className="mt-6 flex flex-wrap justify-end gap-2.5">
            <button onClick={() => setShowJoinModal(false)} className="btn-ghost" disabled={projectAction === 'project-join'}>Cancel</button>
            <button onClick={performJoin} className="btn-primary" disabled={projectAction === 'project-join'}>
              {projectAction === 'project-join' ? <span className="ui-spinner" /> : null}
              {projectAction === 'project-join' ? 'Joining...' : 'Confirm Join'}
            </button>
          </div>
        </ModalShell>
      )}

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

function ProjectCard({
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
  onSettings: () => void
  onPlanning?: () => void
  onDelete?: () => void
}) {
  const planningLabel = project.projectPhase !== 'planning' || project.progressPercent >= 100
    ? 'Edit Planning'
    : project.progressPercent > 0
      ? 'Continue Planning'
      : 'Start Planning'

  const progressWidth = Math.max(0, Math.min(project.progressPercent, 100))

  return (
    <Surface
      variant="raised"
      padding="none"
      className={cn(
        'flex flex-col justify-between p-5 transition-colors',
        isActive && 'border-orange-500/40 dark:border-orange-500/35',
      )}
    >
      <div>
        {/* Top Row: Eyebrow + Status/Switch */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] font-medium uppercase tracking-[0.14em] text-zinc-500 dark:text-zinc-400">
            {formatProjectPhase(project.projectPhase)} · {project.currency}
          </span>

          <div className="flex items-center gap-1.5">
            {membershipLabel && (
              <span className="rounded-md bg-zinc-100 px-2 py-0.5 text-[11px] font-medium text-zinc-600 dark:bg-white/[0.06] dark:text-zinc-300">
                {membershipLabel}
              </span>
            )}
            {isActive ? (
              <span className="rounded-md bg-orange-500/15 px-2 py-0.5 text-[11px] font-semibold text-orange-600 dark:text-orange-400">
                Active
              </span>
            ) : (
              <button
                type="button"
                onClick={onActivate}
                className="rounded-md border border-zinc-200 px-2 py-0.5 text-[11px] font-medium text-zinc-600 transition-colors hover:border-zinc-300 hover:text-zinc-900 dark:border-zinc-800 dark:text-zinc-400 dark:hover:border-zinc-700 dark:hover:text-white"
              >
                Switch
              </button>
            )}
          </div>
        </div>

        {/* Title Row */}
        <div className="mt-2.5 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="truncate text-base font-semibold tracking-tight text-zinc-900 dark:text-white">
              {project.name}
            </h3>
            <p className="mt-0.5 truncate text-[13px] text-zinc-500 dark:text-zinc-400">
              {project.location?.trim() ? project.location : 'Location pending'} · {formatDate(project.startDate)} – {formatDate(project.endDate)}
            </p>
          </div>
          {onDelete && (
            <button
              type="button"
              onClick={onDelete}
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-zinc-400 transition-colors hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-500/10 dark:hover:text-red-400"
              aria-label={`Delete ${project.name}`}
              title="Delete project"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <TaperedDivider className="my-3.5" />

        {/* Inline Key Metrics Strip */}
        <div className={cn('grid gap-3 divide-x divide-zinc-200/70 dark:divide-zinc-800/80', project.budgetHidden ? 'grid-cols-2' : 'grid-cols-3')}>
          {!project.budgetHidden && (
            <div className="flex min-w-0 flex-col justify-between pr-2">
              <span className="truncate text-[11px] font-medium uppercase tracking-[0.12em] text-zinc-500 dark:text-zinc-400">
                Budget
              </span>
              <span className="mt-1 truncate text-sm font-semibold text-zinc-900 tabular-nums dark:text-white">
                {formatCurrency(project.budgetUSD, project.currency)}
              </span>
            </div>
          )}

          <div className={cn('flex min-w-0 flex-col justify-between', !project.budgetHidden && 'px-3')}>
            <span className="truncate text-[11px] font-medium uppercase tracking-[0.12em] text-zinc-500 dark:text-zinc-400">
              Crew
            </span>
            <span className="mt-1 truncate text-sm font-semibold text-zinc-900 tabular-nums dark:text-white">
              {project.activeCrew} {project.activeCrew === 1 ? 'member' : 'members'}
            </span>
          </div>

          <div className="flex min-w-0 flex-col justify-between pl-3">
            <div className="flex items-center justify-between gap-1">
              <span className="truncate text-[11px] font-medium uppercase tracking-[0.12em] text-zinc-500 dark:text-zinc-400">
                Progress
              </span>
              <span className={cn('text-xs font-semibold tabular-nums', project.isOverBudget ? 'text-red-500' : 'text-zinc-900 dark:text-white')}>
                {project.progressPercent}%
              </span>
            </div>
            <div className="mt-2 h-[3px] w-full overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-800">
              <div
                className={cn('h-full rounded-full transition-[width] duration-200', project.isOverBudget ? 'bg-red-500' : 'bg-orange-500')}
                style={{ width: `${progressWidth}%` }}
              />
            </div>
          </div>
        </div>

        {/* Inline Phase Selector */}
        <div className="mt-3.5">
          <ProjectPhaseControl project={project} compact />
        </div>
      </div>

      <div>
        <TaperedDivider className="my-3.5" />

        {/* Bottom Quick-Action Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={onOpen}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-orange-500 px-3 text-xs font-semibold text-black transition-colors hover:bg-orange-600"
            >
              Open Dashboard
              <ArrowUpRight className="h-3.5 w-3.5" />
            </button>
            {onBudget && (
              <button
                type="button"
                onClick={onBudget}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-zinc-200 px-2.5 text-xs font-medium text-zinc-700 transition-colors hover:border-zinc-300 hover:bg-zinc-100 dark:border-zinc-800 dark:text-zinc-300 dark:hover:border-zinc-700 dark:hover:bg-zinc-800"
              >
                <Wallet className="h-3.5 w-3.5" />
                Budget
              </button>
            )}
            <button
              type="button"
              onClick={onSettings}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-zinc-200 px-2.5 text-xs font-medium text-zinc-700 transition-colors hover:border-zinc-300 hover:bg-zinc-100 dark:border-zinc-800 dark:text-zinc-300 dark:hover:border-zinc-700 dark:hover:bg-zinc-800"
            >
              <Settings2 className="h-3.5 w-3.5" />
              Settings
            </button>
          </div>
          {onPlanning && (
            <button
              type="button"
              onClick={onPlanning}
              className="inline-flex h-8 items-center rounded-lg px-2 text-xs font-medium text-zinc-500 transition-colors hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-white"
            >
              {planningLabel}
            </button>
          )}
        </div>
      </div>
    </Surface>
  )
}

function JoinRequestRow({
  request,
  projectName,
  onApprove,
  onReject,
  isBusy = false,
}: {
  request: ProjectJoinRequest
  projectName: string
  onApprove: () => void
  onReject: () => void
  isBusy?: boolean
}) {
  return (
    <div className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        <p className="text-[13.5px] font-medium text-zinc-900 dark:text-white">{request.userName} requested {request.roleRequested}</p>
        <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">{projectName} · {timeAgo(new Date(request.createdAt))}</p>
        {request.message && <p className="mt-1.5 text-xs leading-5 text-zinc-600 dark:text-zinc-300">{request.message}</p>}
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <button onClick={onReject} className="btn-danger h-8 px-3 text-xs" disabled={isBusy}>
          {isBusy ? 'Working...' : 'Reject'}
        </button>
        <button onClick={onApprove} className="btn-approve h-8 px-3 text-xs" disabled={isBusy}>
          {isBusy ? 'Working...' : 'Approve'}
        </button>
      </div>
    </div>
  )
}

function ModalShell({ title, children, onClose }: { title: string; children: ReactNode; onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/50 px-4 py-6 backdrop-blur-sm">
      <div className="w-full max-w-lg rounded-xl border border-zinc-200 bg-white p-5 shadow-xl dark:border-zinc-800 dark:bg-zinc-950">
        <div className="flex items-center justify-between gap-4 border-b border-zinc-200/80 pb-3 dark:border-zinc-800">
          <h2 className="text-[15px] font-semibold text-zinc-900 dark:text-white">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-zinc-500 transition-colors hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-900 dark:hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="mt-4">{children}</div>
      </div>
    </div>
  )
}

function ProjectPreviewCard({
  preview,
  onJoin,
  onCancel,
}: {
  preview: ProjectPreview
  onJoin: () => void
  onCancel: () => void
}) {
  return (
    <Surface variant="raised" padding="md">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <span className={cn('inline-flex rounded-md px-2 py-0.5 text-[11px] font-medium uppercase tracking-[0.14em]', statusTone[preview.status])}>
            {preview.status}
          </span>
          <h3 className="mt-2 text-base font-semibold tracking-tight text-zinc-900 dark:text-white">{preview.name}</h3>
          <p className="mt-0.5 text-[13px] text-zinc-500 dark:text-zinc-400">
            {preview.location || 'Location pending'} · {formatDate(preview.startDate)} – {formatDate(preview.endDate)}
          </p>
        </div>

        <div className="flex items-center gap-6 text-right">
          <div>
            <span className="text-[11px] font-medium uppercase tracking-[0.12em] text-zinc-500 dark:text-zinc-400">Active Crew</span>
            <p className="mt-0.5 text-sm font-semibold text-zinc-900 tabular-nums dark:text-white">{preview.activeCrew}</p>
          </div>
          <div>
            <span className="text-[11px] font-medium uppercase tracking-[0.12em] text-zinc-500 dark:text-zinc-400">Progress</span>
            <p className="mt-0.5 text-sm font-semibold text-zinc-900 tabular-nums dark:text-white">{preview.progressPercent}%</p>
          </div>
        </div>
      </div>

      <TaperedDivider className="my-3.5" />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {preview.enabledDepartments.map(department => (
            <span key={department} className="rounded-md bg-zinc-100 px-2 py-0.5 text-xs text-zinc-600 dark:bg-white/[0.06] dark:text-zinc-300">{department}</span>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <button onClick={onCancel} className="btn-ghost h-8 px-3 text-xs">
            Cancel
          </button>
          <button onClick={onJoin} className="btn-primary h-8 px-3 text-xs">
            Join Project
          </button>
        </div>
      </div>
    </Surface>
  )
}
