import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { invalidateProjectData } from '@/context/project-sync'
import { toProjectUser } from '@/features/auth/access-rules'
import { useAuthStore } from '@/features/auth/auth.store'
import { useResolvedProjectContext } from '@/features/projects/useResolvedProjectContext'
import { canManageProjectWorkflowClient, formatProjectPhase, PROJECT_PHASE_OPTIONS } from '@/features/workflow/projectWorkflow'
import { resolveErrorMessage, showError, showLoading, showSuccess } from '@/lib/toast'
import { projectsService } from '@/services/projects.service'
import { cn, formatDate } from '@/utils'
import type { ProjectPhase, ProjectRecord } from '@/types'

interface ProjectPhaseControlProps {
  project: ProjectRecord
  showHistory?: boolean
  compact?: boolean
}

export function ProjectPhaseControl({ project, showHistory = false, compact = false }: ProjectPhaseControlProps) {
  const queryClient = useQueryClient()
  const user = useAuthStore(state => state.user)
  const { projectMembers } = useResolvedProjectContext()
  // This card can belong to any project, not just the active one, so use that project's membership.
  const projectUser = toProjectUser(user, projectMembers.find(member => member.projectId === project.id))
  const canManagePhase = canManageProjectWorkflowClient(projectUser) || project.ownerId === user?.id

  const historyQ = useQuery({
    queryKey: ['project-phase-history', project.id],
    queryFn: () => projectsService.getProjectPhaseHistory(project.id),
    enabled: showHistory,
    staleTime: 30_000,
  })

  const updatePhaseMutation = useMutation({
    mutationFn: (projectPhase: ProjectPhase) => projectsService.updateProjectPhase(project.id, projectPhase),
    onSuccess: async updatedProject => {
      await invalidateProjectData(queryClient, {
        projectId: project.id,
        userId: user?.id,
      })
      showSuccess(`Project phase updated to ${formatProjectPhase(updatedProject?.projectPhase ?? project.projectPhase)}.`, { id: `project-phase-${project.id}` })
    },
    onError: error => {
      showError(resolveErrorMessage(error, 'Project phase could not be updated.'), { id: `project-phase-${project.id}` })
    },
  })

  function handlePhaseChange(nextPhase: ProjectPhase) {
    if (nextPhase === project.projectPhase || !canManagePhase) return
    showLoading('Updating project phase...', { id: `project-phase-${project.id}` })
    updatePhaseMutation.mutate(nextPhase)
  }

  return (
    <div className={cn('space-y-3', compact && 'space-y-0')}>
      {compact ? (
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-medium uppercase tracking-[0.14em] text-zinc-500 dark:text-zinc-400">
            Phase
          </span>
          <select
            value={project.projectPhase}
            onChange={event => handlePhaseChange(event.target.value as ProjectPhase)}
            disabled={!canManagePhase || updatePhaseMutation.isPending}
            className="h-8 rounded-lg border border-zinc-200 bg-zinc-50 px-2.5 text-xs font-medium text-zinc-900 outline-none transition-colors focus:border-orange-500 disabled:cursor-not-allowed disabled:opacity-60 dark:border-zinc-800 dark:bg-zinc-900 dark:text-white"
            aria-label="Project phase"
          >
            {PROJECT_PHASE_OPTIONS.map(option => (
              <option key={option.value} value={option.value}>{option.label}</option>
            ))}
          </select>
        </div>
      ) : (
        <div className="rounded-xl border border-zinc-200 bg-zinc-50/70 p-4 dark:border-zinc-800 dark:bg-zinc-900/70">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-[13px] font-medium text-zinc-700 dark:text-zinc-300">Current Phase</p>
            <select
              value={project.projectPhase}
              onChange={event => handlePhaseChange(event.target.value as ProjectPhase)}
              disabled={!canManagePhase || updatePhaseMutation.isPending}
              className="h-9 min-w-[190px] rounded-lg border border-zinc-200 bg-white px-3 text-[13.5px] font-medium text-zinc-900 outline-none transition-colors focus:border-orange-500 disabled:cursor-not-allowed disabled:opacity-60 dark:border-zinc-800 dark:bg-zinc-950 dark:text-white"
              aria-label="Project phase"
            >
              {PROJECT_PHASE_OPTIONS.map(option => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
            </select>
          </div>
          {!canManagePhase && (
            <p className="mt-2.5 text-xs text-zinc-500 dark:text-zinc-400">Phase changes are limited to Executive Producers.</p>
          )}
        </div>
      )}

      {showHistory && (
        <div className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-950">
          <p className="text-[11px] font-medium uppercase tracking-[0.16em] text-zinc-500 dark:text-zinc-400">Phase History</p>
          <div className="mt-3 max-h-[420px] divide-y divide-zinc-200/70 overflow-y-auto settings-scrollbar dark:divide-zinc-800/80">
            {(historyQ.data ?? []).length === 0 ? (
              <p className="py-4 text-[13px] text-zinc-500 dark:text-zinc-400">No phase changes recorded yet.</p>
            ) : (
              historyQ.data?.map(item => (
                <div key={item.id} className="py-3 first:pt-1 last:pb-1">
                  <p className="text-[13.5px] font-medium text-zinc-900 dark:text-white">
                    {item.previousPhase ? `${formatProjectPhase(item.previousPhase)} → ` : ''}{formatProjectPhase(item.newPhase)}
                  </p>
                  <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                    {formatDate(item.changedAt)} · by {item.changedByName}
                  </p>
                  {item.notes && <p className="mt-1.5 text-xs leading-5 text-zinc-600 dark:text-zinc-300">{item.notes}</p>}
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  )
}
